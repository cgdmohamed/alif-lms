import {
  ACTIVITY_CAPABILITIES,
  LIVE_ACTIVITY_EVENT,
  type LiveActivityGroupSummary,
  type LiveActivityInfo,
  type LiveActivityLaunchView,
  type LiveActivitySummary,
} from '@alif/activities';
import {
  ActivityResultStatus,
  LessonKind,
  LiveSessionStatus,
  Prisma,
  type LiveSession,
} from '@prisma/client';
import { withSystem } from '../../db.js';
import { realtime } from '../realtime/realtime.js';
import type { AuthContext } from '../../types/auth.js';
import { badRequest, forbidden } from '../../utils/http-error.js';
import { toPublicActivityConfig } from '../activities/activity-public.js';
import {
  activityAnswerSpecSchema,
  activityConfigSchema,
  assertConfigSpecMatch,
} from '../activities/activity.schemas.js';
import { gradableItemCount } from '../activities/activity-engine.js';
import { assertCanManage, canManageLive, getSession } from './live.service.js';

export type LaunchLiveActivityInput = { lessonId: string; groupKey?: string };

type LaunchRow = {
  id: string;
  schoolId: string;
  sessionId: string;
  lessonId: string;
  config: Prisma.JsonValue;
  answerSpec: Prisma.JsonValue;
  participantMode: 'INDIVIDUAL' | 'GROUP';
  groupContext: Prisma.JsonValue;
  maxScore: number;
  attemptLimit: number;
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
    config: activityConfigSchema.parse(toPublicActivityConfig(launch.config, launch.answerSpec)),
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
  schoolId: string;
}) {
  const launch = await withSystem((tx) =>
    tx.liveActivityLaunch.findUnique({
      where: { id: input.launchId },
      include: { session: { select: { status: true, schoolId: true, courseId: true } } },
    }),
  );
  if (
    !launch ||
    launch.schoolId !== input.schoolId ||
    launch.session.schoolId !== input.schoolId ||
    launch.session.status !== LiveSessionStatus.LIVE ||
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

type RunForSummary = {
  studentId: string;
  score: number;
  maxScore: number;
  resultStatus: ActivityResultStatus;
  participantMode: 'INDIVIDUAL' | 'GROUP';
  groupContext: Prisma.JsonValue;
};

function groupKeyOfRun(run: RunForSummary): string | undefined {
  if (run.participantMode !== 'GROUP' || !run.groupContext) return undefined;
  const key = (run.groupContext as { groupKey?: unknown }).groupKey;
  return typeof key === 'string' ? key : undefined;
}

/** Aggregate, answer-free counts. Never exposes individual answers or specs. */
export async function buildLiveActivitySummary(launchId: string): Promise<LiveActivitySummary> {
  const { launch, runs } = await withSystem(async (tx) => {
    const [launchRow, runRows] = await Promise.all([
      tx.liveActivityLaunch.findUniqueOrThrow({ where: { id: launchId } }),
      tx.attemptRun.findMany({
        where: { liveLaunchId: launchId },
        select: {
          studentId: true,
          score: true,
          maxScore: true,
          resultStatus: true,
          participantMode: true,
          groupContext: true,
        },
      }),
    ]);
    return { launch: launchRow, runs: runRows as RunForSummary[] };
  });

  const identities = new Set<string>();
  const groups = new Map<string, LiveActivityGroupSummary & { students: Set<string> }>();
  let graded = 0;
  let correct = 0;
  let fullCorrect = 0;
  let partial = 0;
  let incorrect = 0;
  let unanswered = 0;
  let pending = 0;

  for (const run of runs) {
    const groupKey = groupKeyOfRun(run);
    const identity = groupKey ? `group:${groupKey}` : `student:${run.studentId}`;
    identities.add(identity);
    if (groupKey) {
      const group = groups.get(groupKey) ?? {
        groupKey,
        participantCount: 0,
        submissionCount: 0,
        correctCount: 0,
        students: new Set<string>(),
      };
      group.students.add(run.studentId);
      group.submissionCount += 1;
      if (run.resultStatus === ActivityResultStatus.GRADED && run.score > 0) {
        group.correctCount += 1;
      }
      groups.set(groupKey, group);
    }

    if (run.resultStatus === ActivityResultStatus.GRADED) {
      graded += 1;
      if (run.score > 0) correct += 1;
      if (run.maxScore > 0 && run.score >= run.maxScore) fullCorrect += 1;
      else if (run.score > 0) partial += 1;
      else incorrect += 1;
    } else if (run.resultStatus === ActivityResultStatus.UNANSWERED) {
      unanswered += 1;
    } else if (run.resultStatus === ActivityResultStatus.INVALID) {
      incorrect += 1;
    } else {
      pending += 1;
    }
  }

  return {
    ...toInfo(launch),
    participantCount: identities.size,
    submissionCount: runs.length,
    gradedCount: graded,
    correctCount: correct,
    fullCorrectCount: fullCorrect,
    partialCount: partial,
    incorrectCount: incorrect,
    unansweredCount: unanswered,
    pendingCount: pending,
    groups: [...groups.values()]
      .map(({ students, ...group }) => ({ ...group, participantCount: students.size }))
      .sort((left, right) => left.groupKey.localeCompare(right.groupKey)),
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
        kind: true,
        maxPoints: true,
        activityKind: true,
        activityConfig: true,
        answerSpec: true,
      },
    });
    if (!lesson || lesson.module.courseId !== session.courseId) {
      throw badRequest('النشاط ليس جزءاً من مادة هذا اللقاء');
    }
    // A live session launches reusable activity items; it never becomes one.
    if (lesson.kind !== LessonKind.ACTIVITY) {
      throw badRequest('يمكن إطلاق عناصر النشاط المستقلة فقط في البث المباشر');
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
    const maxScore =
      lesson.maxPoints ??
      (ACTIVITY_CAPABILITIES[config.kind].autoGradable
        ? gradableItemCount(config, answerSpec)
        : config.kind === 'OPEN'
          ? 1
          : 0);
    let launch;
    try {
      launch = await tx.liveActivityLaunch.create({
        data: {
          schoolId: session.schoolId,
          sessionId,
          lessonId: input.lessonId,
          launchedById: auth.userId,
          config: asJson(config),
          answerSpec: asJson(answerSpec),
          participantMode: config.participantMode,
          groupContext: input.groupKey ? { groupKey: input.groupKey } : undefined,
          maxScore,
          attemptLimit: config.attemptLimit ?? 1,
        },
      });
    } catch (error) {
      // Partial unique index guarantees one open launch even under concurrent calls.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw badRequest('هناك نشاط مباشر بالفعل');
      }
      throw error;
    }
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
): Promise<(LiveActivityLaunchView & { summary?: LiveActivitySummary }) | null> {
  const session = await getSession(sessionId, auth);
  const found = await withSystem((tx) =>
    tx.liveActivityLaunch.findFirst({
      where: { sessionId, closedAt: null },
      include: { lesson: { select: { title: true } } },
      orderBy: { launchedAt: 'desc' },
    }),
  );
  if (!found) return null;
  const { lesson, ...launch } = found;
  const view = toView(launch, lesson.title);
  // Aggregate results are author/host-only; learners receive content and state.
  if (!canManageLive(auth, session)) return view;
  return { ...view, summary: await buildLiveActivitySummary(launch.id) };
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
): Promise<Array<{ lessonId: string; title: string; kind: string; participantMode: string }>> {
  return withSystem((tx) =>
    tx.lesson.findMany({
      where: {
        module: { courseId: session.courseId },
        kind: LessonKind.ACTIVITY,
        activityKind: { not: null },
      },
      select: { id: true, title: true, activityKind: true, activityConfig: true },
      orderBy: { title: 'asc' },
      take: 200,
    }),
  ).then((rows) =>
    rows.map((row) => ({
      lessonId: row.id,
      title: row.title,
      kind: row.activityKind as string,
      participantMode: String(
        (row.activityConfig as { participantMode?: unknown } | null)?.participantMode ?? 'INDIVIDUAL',
      ),
    })),
  );
}
