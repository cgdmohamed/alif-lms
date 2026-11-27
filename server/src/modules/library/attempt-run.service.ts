import { ActivityResultStatus } from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';
import { notFound } from '../../utils/http-error.js';
import type { GradeActivityRunInput } from './library.schemas.js';
import { assertGradeWithinMax, assertGrader } from './grading.js';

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
    assertGradeWithinMax(input.points, run.maxScore);

    return tx.attemptRun.update({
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
  });
}
