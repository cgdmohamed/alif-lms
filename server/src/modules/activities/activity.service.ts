import { randomUUID } from 'node:crypto';
import {
  ACTIVITY_CAPABILITIES,
  type ActivityAnswer,
  type ActivityAnswerSpec,
  type ActivityConfig,
} from '@alif/activities';
import {
  ActivityResultStatus,
  CourseStatus,
  ExecutionMode,
  LessonKind,
  Prisma,
} from '@prisma/client';
import { withDb, withSystem, type DbContext } from '../../db.js';
import { assertCourseContentAccess } from '../billing/license-access.service.js';
import { findAttemptCourseRunId } from '../course-runs/course-runs.service.js';
import { activityContextKey, markLessonComplete } from '../library/library.service.js';
import { toPublicLesson } from '../library/lesson-public.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import {
  activityAnswerSchema,
  activityAnswerSpecSchema,
  activityConfigSchema,
  assertConfigSpecMatch,
  type ActivityDefinitionInput,
  type ActivitySubmitInput,
} from './activity.schemas.js';
import {
  AnswerKindMismatchError,
  gradableItemCount,
  gradeActivity,
  InvalidActivityAnswerError,
} from './activity-engine.js';
import {
  assertLiveParticipant,
  broadcastLiveActivitySummary,
  getLiveLaunchForSubmission,
} from '../live/live-activity.service.js';

/** A concurrent retry won the idempotency race; this transaction is now aborted. */
class IdempotentRunCollision extends Error {
  constructor(
    readonly lookup: {
      schoolId: string;
      studentId: string;
      contextKey: string;
      idempotencyKey: string;
    },
  ) {
    super('Activity run already committed');
  }
}

/** Authoring is platform-owned; answer specs are only ever returned to this path. */
export function saveActivityDefinition(lessonId: string, input: ActivityDefinitionInput) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    // Interactive definitions belong only to standalone ACTIVITY content items.
    if (lesson.kind !== LessonKind.ACTIVITY) {
      throw badRequest('الأنشطة التفاعلية متاحة فقط لعناصر النشاط المستقلة');
    }
    const config = activityConfigSchema.parse(input.config);
    const spec = activityAnswerSpecSchema.parse(input.answerSpec);
    assertConfigSpecMatch(config, spec);
    const updated = await tx.lesson.update({
      where: { id: lessonId },
      data: {
        activityKind: config.kind,
        activityConfig: config as unknown as Prisma.InputJsonValue,
        answerSpec: spec as unknown as Prisma.InputJsonValue,
      },
    });
    return toPublicLesson(updated);
  });
}

export function getActivityDefinition(lessonId: string) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, activityKind: true, activityConfig: true, answerSpec: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    if (!lesson.activityKind || !lesson.activityConfig || !lesson.answerSpec) {
      throw notFound('لم يُعرّف هذا النشاط بعد');
    }
    return {
      lessonId: lesson.id,
      kind: lesson.activityKind,
      config: lesson.activityConfig,
      answerSpec: lesson.answerSpec,
    };
  });
}

function toActivityResult(run: {
  id: string;
  mode: ExecutionMode;
  resultStatus: ActivityResultStatus;
  score: number;
  maxScore: number;
  scorePercent: number | null;
  startedAt: Date;
  completedAt: Date | null;
  attempts: Array<{
    ordinal: number | null;
    isCorrect: boolean;
    pointsEarned: number | null;
    pointsPossible: number | null;
    resultStatus: ActivityResultStatus;
  }>;
}) {
  const answered = run.attempts.filter(
    (attempt) => attempt.resultStatus !== ActivityResultStatus.UNANSWERED,
  ).length;
  return {
    runId: run.id,
    mode: run.mode,
    resultStatus: run.resultStatus,
    score: run.score,
    maxScore: run.maxScore,
    scorePercent: run.scorePercent,
    totalItems: run.attempts.length,
    answeredItems: answered,
    correctItems: run.attempts.filter((attempt) => attempt.isCorrect).length,
    items: run.attempts.map((attempt) => ({
      ordinal: attempt.ordinal ?? 0,
      correct: attempt.isCorrect,
      pointsEarned: attempt.pointsEarned ?? 0,
      pointsPossible: attempt.pointsPossible ?? 0,
      status: attempt.resultStatus,
    })),
    startedAt: run.startedAt,
    completedAt: run.completedAt,
  };
}

/**
 * Grades and persists one reusable activity run. All definitions and answer
 * specs are frozen into the run at launch, so later author edits cannot change
 * historical results.
 */
export async function submitActivity(lessonId: string, input: ActivitySubmitInput, ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const schoolId = ctx.schoolId;
  const studentId = ctx.userId;
  // Direct service calls (and existing tests) rely on the schema default too.
  const mode = input.mode ?? ExecutionMode.PRACTICE;
  // Live identifiers are only valid for LIVE runs, even on direct service calls.
  const liveSessionId = mode === ExecutionMode.LIVE ? input.liveSessionId : undefined;
  const launchId = mode === ExecutionMode.LIVE ? input.launchId : undefined;
  if (mode === ExecutionMode.LIVE && (!liveSessionId || !launchId)) {
    throw badRequest('بيانات تنفيذ نشاط البث المباشر غير مكتملة');
  }

  // LIVE grading uses the definition frozen at launch, never the mutable lesson.
  const frozen = mode === ExecutionMode.LIVE
    ? await getLiveLaunchForSubmission({
        launchId: launchId!,
        lessonId,
        sessionId: liveSessionId!,
        schoolId,
      })
    : null;
  if (frozen) await assertLiveParticipant(liveSessionId!, studentId);
  const frozenGroupKey =
    frozen && frozen.launch.groupContext && typeof frozen.launch.groupContext === 'object'
      ? (frozen.launch.groupContext as { groupKey?: string }).groupKey
      : undefined;
  if (frozenGroupKey && input.groupKey !== frozenGroupKey) {
    throw badRequest('مفتاح المجموعة لا يطابق نشاط البث المباشر');
  }

  const contextKey = activityContextKey({
    lessonId,
    mode,
    liveSessionId,
    launchId,
    groupKey: input.groupKey,
  });
  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const answer: ActivityAnswer = activityAnswerSchema.parse(input.answer);
  let broadcastLaunchId: string | null = null;

  const result = await withDb(ctx, async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: { include: { course: { select: { id: true, status: true } } } },
      },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    // Regular lessons, recordings, assignments and videos never carry activities.
    if (lesson.kind !== LessonKind.ACTIVITY) {
      throw badRequest('هذا العنصر ليس نشاطاً تفاعلياً');
    }
    if (!frozen && (!lesson.activityKind || !lesson.activityConfig || !lesson.answerSpec)) {
      throw badRequest('لم يُعرّف هذا النشاط بعد');
    }
    if (!ctx.isPlatform && lesson.module.course.status !== CourseStatus.PUBLISHED) {
      throw forbidden('هذا الدرس غير متاح');
    }
    await assertCourseContentAccess(tx, ctx, lesson.module.course.id);

    // Live activity history follows the session's run; the client never picks it.
    const courseRunId = await findAttemptCourseRunId(tx, {
      schoolId,
      courseId: lesson.module.course.id,
      liveSessionId,
    });

    const config = frozen?.config ?? activityConfigSchema.parse(lesson.activityConfig);
    const spec = frozen?.answerSpec ?? activityAnswerSpecSchema.parse(lesson.answerSpec);
    if (!frozen) assertConfigSpecMatch(config, spec);
    // Existing launches predate the frozen score column and carry 0 as an
    // unset sentinel; a real 0 still resolves to 0 for ungraded kinds.
    const maxScore =
      frozen?.launch.maxScore ||
      lesson.maxPoints ||
      (ACTIVITY_CAPABILITIES[config.kind].autoGradable
        ? gradableItemCount(config, spec)
        : config.kind === 'OPEN'
          ? 1
          : 0);

    const existing = await tx.attemptRun.findUnique({
      where: {
        schoolId_studentId_contextKey_idempotencyKey: { schoolId, studentId, contextKey, idempotencyKey },
      },
      include: { attempts: { orderBy: { ordinal: 'asc' } } },
    });
    if (existing) return toActivityResult(existing);
    if (frozen) {
      // Serialize submissions for this launch so the limit cannot be raced.
      await tx.$queryRaw`SELECT id FROM "LiveActivityLaunch" WHERE id = ${frozen.launch.id}::uuid FOR UPDATE`;
      // The frozen limit is per participant/group, not per distinct participant.
      const prior = await tx.attemptRun.findMany({
        where: { liveLaunchId: frozen.launch.id },
        select: { studentId: true, participantMode: true, groupContext: true },
      });
      const identityOf = (run: (typeof prior)[number]) => {
        if (run.participantMode === 'GROUP' && run.groupContext && typeof run.groupContext === 'object') {
          const key = (run.groupContext as { groupKey?: unknown }).groupKey;
          if (typeof key === 'string') return `group:${key}`;
        }
        return `student:${run.studentId}`;
      };
      const candidate =
        config.participantMode === 'GROUP' && (frozenGroupKey ?? input.groupKey)
          ? `group:${frozenGroupKey ?? input.groupKey}`
          : `student:${studentId}`;
      const priorCount = prior.filter((run) => identityOf(run) === candidate).length;
      if (priorCount >= frozen.launch.attemptLimit) {
        throw badRequest('تم تجاوز عدد محاولات نشاط البث المباشر');
      }
      broadcastLaunchId = frozen.launch.id;
    }

    let grade;
    try {
      grade = gradeActivity(config, spec, answer, maxScore);
    } catch (error) {
      if (error instanceof AnswerKindMismatchError) {
        throw badRequest('نوع الإجابة لا يطابق نوع النشاط');
      }
      if (error instanceof InvalidActivityAnswerError) {
        throw badRequest('قيمة إجابة غير صالحة');
      }
      throw error;
    }

    const completedAt = new Date();
    const startedAt = input.startedAt
      ? new Date(input.startedAt)
      : (frozen?.launch.launchedAt ?? completedAt);
    let run: { id: string };
    try {
      run = await tx.attemptRun.create({
        data: {
          schoolId,
          studentId,
          courseId: lesson.module.course.id,
          lessonId,
          mode,
          liveSessionId,
          liveLaunchId: launchId,
          courseRunId,
          participantMode: config.participantMode,
          groupContext: frozen
            ? {
                launchId,
                groupKey: frozenGroupKey ?? input.groupKey,
                participantMode: config.participantMode,
                frozenAt: frozen.launch.launchedAt.toISOString(),
              }
            : input.groupKey
              ? { groupKey: input.groupKey }
              : undefined,
          contextKey,
          idempotencyKey,
          definitionSnapshot: {
            schemaVersion: 1,
            lessonId,
            kind: config.kind,
            config,
          } as unknown as Prisma.InputJsonValue,
          answerSpecSnapshot: spec as unknown as Prisma.InputJsonValue,
          answerSnapshot: answer as unknown as Prisma.InputJsonValue,
          score: grade.score,
          maxScore: grade.maxScore,
          scorePercent: grade.scorePercent,
          resultStatus: grade.status,
          startedAt,
          completedAt,
        },
        select: { id: true },
      });
    } catch (error) {
      // Following the failed INSERT inside this transaction would hit 25P02;
      // hand the collision to the outer handler, which uses a fresh transaction.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new IdempotentRunCollision({ schoolId, studentId, contextKey, idempotencyKey });
      }
      throw error;
    }

    await tx.attempt.createMany({
      data: grade.items.map((item) => ({
        schoolId,
        studentId,
        lessonId,
        runId: run.id,
        ordinal: item.ordinal,
        answer: item.answer as unknown as Prisma.InputJsonValue,
        answerIndex: item.answerIndex,
        isCorrect: item.correct,
        score: item.pointsEarned,
        pointsEarned: item.pointsEarned,
        pointsPossible: item.pointsPossible,
        resultStatus: item.status,
      })),
    });

    const achievements = await markLessonComplete(tx, {
      schoolId,
      studentId,
      courseId: lesson.module.course.id,
      lessonId,
      runId: run.id,
      mode,
      courseRunId,
    });

    return {
      ...(achievements.length ? { achievements } : {}),
      runId: run.id,
      mode,
      resultStatus: grade.status,
      score: grade.score,
      maxScore: grade.maxScore,
      scorePercent: grade.scorePercent,
      totalItems: grade.items.length,
      answeredItems: grade.items.filter(
        (item) => item.status !== ActivityResultStatus.UNANSWERED,
      ).length,
      correctItems: grade.items.filter((item) => item.correct).length,
      items: grade.items.map((item) => ({
        ordinal: item.ordinal,
        correct: item.correct,
        pointsEarned: item.pointsEarned,
        pointsPossible: item.pointsPossible,
        status: item.status,
      })),
      startedAt,
      completedAt,
    };
  }).catch(async (error: unknown) => {
    if (!(error instanceof IdempotentRunCollision)) throw error;
    // The failed INSERT aborted its transaction, so read the winner in a new one.
    const committed = await withSystem((tx) =>
      tx.attemptRun.findUnique({
        where: {
          schoolId_studentId_contextKey_idempotencyKey: error.lookup,
        },
        include: { attempts: { orderBy: { ordinal: 'asc' } } },
      }),
    );
    if (!committed) throw badRequest('تعذر استرجاع نتيجة المحاولة السابقة');
    return toActivityResult(committed);
  });

  if (broadcastLaunchId) {
    await broadcastLiveActivitySummary(broadcastLaunchId).catch(() => undefined);
  }
  return result;
}
