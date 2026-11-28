import { ActivityResultStatus } from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import type { GradeActivityRunInput } from './library.schemas.js';
import { assertGradeWithinMax, assertGrader } from './grading.js';
import { distributePoints } from '../activities/activity-engine.js';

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
      select: { maxScore: true, resultStatus: true },
    });
    if (!run) throw notFound('محاولة النشاط غير موجودة');
    if (run.resultStatus === ActivityResultStatus.POLL) {
      throw notFound('استطلاع الرأي لا يُصحّح');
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
