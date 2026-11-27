import {
  LIVE_ACTIVITY_EVENT,
  type ActivityConfig,
  type LiveActivityInfo,
  type LiveActivityLaunchView,
  type LiveActivitySummary,
} from '@alif/activities';
import {
  ActivityResultStatus,
  LiveSessionStatus,
  Prisma,
  type LiveSession,
} from '@prisma/client';
import { withSystem } from '../../db.js';
import { realtime } from '../realtime/realtime.js';
import type { AuthContext } from '../../types/auth.js';
import { badRequest, forbidden } from '../../utils/http-error.js';
import {
  activityAnswerSpecSchema,
  activityConfigSchema,
  assertConfigSpecMatch,
} from '../activities/activity.schemas.js';
import { assertCanManage, getSession } from './live.service.js';

export type LaunchLiveActivityInput = { lessonId: string; groupKey?: string };

type LaunchRow = {
  id: string;
  schoolId: string;
  sessionId: string;
  lessonId: string;
  config: Prisma.JsonValue;
  participantMode: 'INDIVIDUAL' | 'GROUP';
  groupContext: Prisma.JsonValue;
  launchedAt: Date;
  closedAt: Date | null;
};

function groupKeyOf(launch: LaunchRow): string | undefined {
  if (!launch.groupContext || typeof launch.groupContext !== 'object') return undefined;
  const value = (launch.groupContext as { groupKey?: unknown }).groupKey;
  return typeof value === 'string' ? value : undefined;
}

function toInfo(launch: LaunchRow): LiveActivityInfo {
  const config = activityConfigSchema.parse(launch.config);
  const groupKey = groupKeyOf(launch);
  return {
    sessionId: launch.sessionId,
    lessonId: launch.lessonId,
    launchId: launch.id,
    kind: config.kind,
    mode: 'LIVE',
    participantMode: launch.participantMode,
    ...(groupKey ? { groupKey } : {}),
    launchedAt: launch.launchedAt.toISOString(),
  };
}

function toView(launch: LaunchRow, title: string): LiveActivityLaunchView {
  return {
    ...toInfo(launch),
    title,
    config: activityConfigSchema.parse(launch.config) as ActivityConfig,
    closedAt: launch.closedAt?.toISOString() ?? null,
  };
}

/** Only attendees of this session receive live-activity signaling. */
async function sessionAudience(sessionId: string): Promise<string[]> {
  const rows = await withSystem((tx) =>
    tx.liveAttendance.findMany({
      where: { sessionId, removedAt: null },
      select: { userId: true },
    }),
  );
  return rows.map((row) => row.userId);
}

async function notifySession(
  sessionId: string,
  type: string,
  data: unknown,
  id: string,
): Promise<void> {
  const userIds = await sessionAudience(sessionId);
  if (userIds.length) realtime.publishAll(userIds, { id, type, data });
}

function asJson(value: Prisma.JsonValue | object): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** Loads the launch snapshot used for one LIVE submission. Never returns it to clients. */
export async function getLiveLaunchForSubmission(input: {
  launchId: string;
  lessonId: string;
  sessionId: string;
}) {
  const launch = await withSystem((tx) =>
    tx.liveActivityLaunch.findUnique({ where: { id: input.launchId } }),
  );
  if (
    !launch ||
    launch.sessionId !== input.sessionId ||
    launch.lessonId !== input.lessonId ||
    launch.closedAt
  ) {
    throw badRequest('نشاط البث المباشر غير متاح');
  }
  const config = activityConfigSchema.parse(launch.config);
  const answerSpec = activityAnswerSpecSchema.parse(launch.answerSpec);
  assertConfigSpecMatch(config, answerSpec);
  return { launch, config, answerSpec };
}

/** Verifies the learner is a current, non-removed participant of the session. */
export async function assertLiveParticipant(sessionId: string, userId: string): Promise<void> {
  const attendance = await withSystem((tx) =>
    tx.liveAttendance.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
      select: { removedAt: true },
    }),
  );
  if (!attendance || attendance.removedAt) throw forbidden('لست مشاركاً في هذا اللقاء');
}

export async function buildLiveActivitySummary(launchId: string): Promise<LiveActivitySummary> {
  const summary = await withSystem(async (tx) => {
    const [launch, submissions, graded, correct] = await Promise.all([
      tx.liveActivityLaunch.findUniqueOrThrow({ where: { id: launchId } }),
      tx.attemptRun.count({ where: { liveLaunchId: launchId } }),
      tx.attemptRun.count({
        where: { liveLaunchId: launchId, resultStatus: ActivityResultStatus.GRADED },
      }),
      tx.attemptRun.count({
        where: { liveLaunchId: launchId, resultStatus: ActivityResultStatus.GRADED, score: { gt: 0 } },
      }),
    ]);
    return { launch, submissions, graded, correct };
  });
  return {
    ...toInfo(summary.launch),
    submissionCount: summary.submissions,
    gradedCount: summary.graded,
    correctCount: summary.correct,
  };
}

export async function broadcastLiveActivitySummary(launchId: string): Promise<void> {
  const summary = await buildLiveActivitySummary(launchId);
  await notifySession(
    summary.sessionId,
    LIVE_ACTIVITY_EVENT.SUMMARY,
    summary,
    `summary:${launchId}:${Date.now()}`,
  );
}

/** Author-side launch: closes any prior activity and freezes its definition now. */
export async function launchLiveActivity(
  sessionId: string,
  input: LaunchLiveActivityInput,
  auth: AuthContext,
): Promise<LiveActivityLaunchView> {
  const session = await getSession(sessionId, auth);
  assertCanManage(auth, session);
  if (session.status !== LiveSessionStatus.LIVE) throw badRequest('اللقاء ليس مباشراً حالياً');

  const result = await withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: input.lessonId },
      select: {
        id: true,
        title: true,
        module: { select: { courseId: true } },
        activityKind: true,
        activityConfig: true,
        answerSpec: true,
      },
    });
    if (!lesson || lesson.module.courseId !== session.courseId) {
      throw badRequest('النشاط ليس جزءاً من مادة هذا اللقاء');
    }
    if (!lesson.activityKind || !lesson.activityConfig || !lesson.answerSpec) {
      throw badRequest('لم يُعرّف هذا النشاط بعد');
    }
    const config = activityConfigSchema.parse(lesson.activityConfig);
    const answerSpec = activityAnswerSpecSchema.parse(lesson.answerSpec);
    assertConfigSpecMatch(config, answerSpec);
    if (config.participantMode === 'GROUP' && !input.groupKey) {
      throw badRequest('مفتاح المجموعة مطلوب لهذا النشاط');
    }

    const previous = await tx.liveActivityLaunch.findFirst({
      where: { sessionId, closedAt: null },
    });
    if (previous) {
      await tx.liveActivityLaunch.update({
        where: { id: previous.id },
        data: { closedAt: new Date() },
      });
    }
    const launch = await tx.liveActivityLaunch.create({
      data: {
        schoolId: session.schoolId,
        sessionId,
        lessonId: input.lessonId,
        launchedById: auth.userId,
        config: asJson(config),
        answerSpec: asJson(answerSpec),
        participantMode: config.participantMode,
        groupContext: input.groupKey ? { groupKey: input.groupKey } : undefined,
      },
    });
    return { launch, previous, title: lesson.title };
  });

  if (result.previous) {
    await notifySession(
      sessionId,
      LIVE_ACTIVITY_EVENT.CLOSED,
      toInfo(result.previous),
      `close:${result.previous.id}`,
    );
  }
  await notifySession(
    sessionId,
    LIVE_ACTIVITY_EVENT.LAUNCHED,
    toInfo(result.launch),
    `launch:${result.launch.id}`,
  );
  return toView(result.launch, result.title);
}

export async function getCurrentLiveActivity(
  sessionId: string,
  auth: AuthContext,
): Promise<(LiveActivityLaunchView & { summary: LiveActivitySummary }) | null> {
  await getSession(sessionId, auth);
  const found = await withSystem((tx) =>
    tx.liveActivityLaunch.findFirst({
      where: { sessionId, closedAt: null },
      include: { lesson: { select: { title: true } } },
      orderBy: { launchedAt: 'desc' },
    }),
  );
  if (!found) return null;
  const { lesson, ...launch } = found;
  return {
    ...toView(launch, lesson.title),
    summary: await buildLiveActivitySummary(launch.id),
  };
}

export async function closeLiveActivity(
  sessionId: string,
  auth: AuthContext,
): Promise<LiveActivityInfo | null> {
  const session = await getSession(sessionId, auth);
  assertCanManage(auth, session);
  const closed = await withSystem(async (tx) => {
    const launch = await tx.liveActivityLaunch.findFirst({
      where: { sessionId, closedAt: null },
    });
    if (!launch) return null;
    return tx.liveActivityLaunch.update({
      where: { id: launch.id },
      data: { closedAt: new Date() },
    });
  });
  if (!closed) return null;
  await notifySession(
    sessionId,
    LIVE_ACTIVITY_EVENT.CLOSED,
    toInfo(closed),
    `close:${closed.id}`,
  );
  return toInfo(closed);
}

/** Selectable definitions for the live session's course; answer specs are never listed. */
export async function listLiveActivityLessons(
  session: LiveSession,
): Promise<Array<{ lessonId: string; title: string; kind: string }>> {
  return withSystem((tx) =>
    tx.lesson.findMany({
      where: { module: { courseId: session.courseId }, activityKind: { not: null } },
      select: { id: true, title: true, activityKind: true },
      orderBy: { title: 'asc' },
      take: 200,
    }),
  ).then((rows) =>
    rows.map((row) => ({ lessonId: row.id, title: row.title, kind: row.activityKind as string })),
  );
}
