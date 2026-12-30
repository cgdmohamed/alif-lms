import { ActivityResultStatus } from '@prisma/client';
import { withDb, type DbContext, type Tx } from '../../db.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import type { GradeActivityRunInput } from './library.schemas.js';
import { assertGradeWithinMax, assertGrader } from './grading.js';
import { distributePoints } from '../activities/activity-engine.js';
import { pageSkipTake, paginate, type Pagination } from '../../utils/pagination.js';

/** Weighted integer split with largest remainders; zeroes get no points. */
function distributeManualPoints(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (weightSum <= 0) return distributePoints(total, weights.length);
  const shares = weights.map((weight) => (total * weight) / weightSum);
  const points = shares.map((share) => Math.floor(share));
  let remaining = total - points.reduce((sum, point) => sum + point, 0);
  const byFraction = shares
    .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (const { index } of byFraction) {
    if (remaining <= 0) break;
    points[index] += 1;
    remaining -= 1;
  }
  return points;
}

const textOf = (value: unknown, key: string): string => {
  const field = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : null;
  return typeof field === 'string' ? field : '';
};

const questionAt = (snapshot: unknown, ordinal: number): unknown =>
  (snapshot as { questions?: unknown[] } | null)?.questions?.[ordinal];

/** Activity answers waiting for a teacher, oldest first. Row security limits them to the school. */
export async function listPendingActivityRuns(ctx: DbContext, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    assertGrader(ctx);
    const where = {
      resultStatus: ActivityResultStatus.PENDING,
      OR: ['OPEN', 'QUIZ_LESSON'].map((kind) => ({ definitionSnapshot: { path: ['kind'], equals: kind } })),
    };
    const [rows, total] = await Promise.all([
      tx.attemptRun.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          maxScore: true,
          completedAt: true,
          answerSnapshot: true,
          answerSpecSnapshot: true,
          definitionSnapshot: true,
          attempts: {
            where: { resultStatus: ActivityResultStatus.PENDING },
            orderBy: { ordinal: 'asc' },
            select: { id: true, ordinal: true, answer: true, pointsPossible: true },
          },
          student: { select: { name: true, email: true } },
          course: { select: { title: true } },
          lesson: { select: { title: true, instructions: true } },
        },
      }),
      tx.attemptRun.count({ where }),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      studentName: row.student.name,
      studentEmail: row.student.email,
      courseTitle: row.course.title,
      lessonTitle: row.lesson?.title ?? '',
      instructions: row.lesson?.instructions ?? '',
      // What is left to grade: the whole answer of an activity, or each open quiz question.
      parts:
        textOf(row.definitionSnapshot, 'kind') === 'QUIZ_LESSON'
          ? row.attempts.map((attempt) => ({
              attemptId: attempt.id,
              prompt: textOf(questionAt(row.definitionSnapshot, attempt.ordinal ?? 0), 'prompt'),
              guidance: textOf(questionAt(row.answerSpecSnapshot, attempt.ordinal ?? 0), 'guidance'),
              answer: textOf(attempt.answer, 'text'),
              maxScore: attempt.pointsPossible ?? 0,
            }))
          : [{
              attemptId: null,
              prompt: '',
              guidance: textOf(row.answerSpecSnapshot, 'guidance'),
              answer: textOf(row.answerSnapshot, 'text'),
              maxScore: row.maxScore,
            }],
      completedAt: row.completedAt?.toISOString() ?? null,
    }));
    return paginate(items, total, paging);
  });
}

/**
 * Grades open/non-auto-graded activity runs with the same teacher checks and
 * score limits used by assignment submissions. Auto-graded runs stay untouched.
 */
export async function gradeActivityRun(
  runId: string,
  input: GradeActivityRunInput,
  ctx: DbContext,
) {
  return withDb(ctx, async (tx) => {
    assertGrader(ctx);
    const run = await tx.attemptRun.findUnique({
      where: { id: runId },
      select: { maxScore: true, resultStatus: true, definitionSnapshot: true, feedback: true },
    });
    if (!run) throw notFound('محاولة النشاط غير موجودة');
    if (run.resultStatus === ActivityResultStatus.POLL) {
      throw notFound('استطلاع الرأي لا يُصحّح');
    }
    if (textOf(run.definitionSnapshot, 'kind') === 'QUIZ_LESSON') {
      // One run-level score would be spread over every question, replacing auto-graded ones.
      if (!input.attemptId) throw forbidden('صحّح أسئلة الاختبار المفتوحة سؤالاً سؤالاً');
      return gradeQuizQuestion(tx, runId, input.attemptId, input, ctx.userId);
    }
    // Score bounds are checked for every run, including already graded ones,
    // before the auto-graded guard reports an invalid manual edit.
    assertGradeWithinMax(input.points, run.maxScore);
    if (
      run.resultStatus !== ActivityResultStatus.PENDING &&
      run.resultStatus !== ActivityResultStatus.UNANSWERED
    ) {
      throw forbidden('نتيجة هذا النشاط مُصحّحة تلقائياً ولا يمكن تعديلها يدوياً');
    }

    const attempts = await tx.attempt.findMany({
      where: { runId },
      select: { id: true, pointsPossible: true },
      orderBy: { ordinal: 'asc' },
    });
    const earned = distributeManualPoints(
      input.points,
      attempts.map((attempt) => attempt.pointsPossible ?? 0),
    );
    const fallbackPossible = distributePoints(run.maxScore, attempts.length);

    const updated = await tx.attemptRun.update({
      where: { id: runId },
      data: {
        score: input.points,
        scorePercent: run.maxScore > 0 ? Math.round((input.points / run.maxScore) * 100) : null,
        resultStatus: input.status,
        feedback: input.feedback?.trim() || null,
        gradedById: ctx.userId,
        gradedAt: new Date(),
      },
      select: {
        id: true,
        lessonId: true,
        mode: true,
        score: true,
        maxScore: true,
        scorePercent: true,
        resultStatus: true,
        feedback: true,
        gradedAt: true,
      },
    });
    // Per-attempt points add up to the run score; each row keeps its own status.
    for (const [index, attempt] of attempts.entries()) {
      const possible = attempt.pointsPossible ?? fallbackPossible[index];
      await tx.attempt.update({
        where: { id: attempt.id },
        data: {
          isCorrect:
            input.status === ActivityResultStatus.GRADED &&
            possible > 0 &&
            earned[index] === possible,
          score: earned[index],
          pointsEarned: earned[index],
          resultStatus: input.status,
        },
      });
    }
    return updated;
  });
}

async function gradeQuizQuestion(
  tx: Tx,
  runId: string,
  attemptId: string,
  input: GradeActivityRunInput,
  graderId: string | undefined,
) {
  // Two teachers grading different questions must not overwrite each other's total.
  await tx.$queryRaw`SELECT id FROM "AttemptRun" WHERE id = ${runId}::uuid FOR UPDATE`;
  const attempt = await tx.attempt.findFirst({ where: { id: attemptId, runId } });
  if (!attempt) throw notFound('السؤال غير موجود في هذه المحاولة');
  if (attempt.resultStatus !== ActivityResultStatus.PENDING) {
    throw forbidden('هذا السؤال لا ينتظر التصحيح');
  }
  // A question leaves the grading list for good, so it must leave it with a grade.
  if (input.status !== ActivityResultStatus.GRADED) {
    throw badRequest('سؤال الاختبار يقبل الدرجة فقط');
  }
  const possible = attempt.pointsPossible ?? 0;
  assertGradeWithinMax(input.points, possible);
  await tx.attempt.update({
    where: { id: attemptId },
    data: {
      isCorrect: possible > 0 && input.points === possible,
      score: input.points,
      pointsEarned: input.points,
      resultStatus: input.status,
      gradedById: graderId,
      gradedAt: new Date(),
    },
  });

  const all = await tx.attempt.findMany({
    where: { runId },
    select: { score: true, pointsEarned: true, resultStatus: true },
  });
  const run = await tx.attemptRun.findUniqueOrThrow({
    where: { id: runId },
    select: { maxScore: true, feedback: true },
  });
  const score = all.reduce((sum, item) => sum + (item.pointsEarned ?? item.score), 0);
  const waiting = all.some((item) => item.resultStatus === ActivityResultStatus.PENDING);
  return tx.attemptRun.update({
    where: { id: runId },
    data: {
      score,
      scorePercent: run.maxScore > 0 ? Math.round((score / run.maxScore) * 100) : null,
      resultStatus: waiting ? ActivityResultStatus.PENDING : ActivityResultStatus.GRADED,
      feedback: [run.feedback, input.feedback?.trim()].filter(Boolean).join('\n') || null,
      gradedById: graderId,
      gradedAt: new Date(),
    },
    select: {
      id: true,
      lessonId: true,
      mode: true,
      score: true,
      maxScore: true,
      scorePercent: true,
      resultStatus: true,
      feedback: true,
      gradedAt: true,
    },
  });
}
