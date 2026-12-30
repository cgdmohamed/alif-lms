import { CourseStatus, LessonKind, MembershipRole, SubmissionStatus, SubmissionType } from '@prisma/client';
import { withDb } from '../../db.js';
import type { DbContext, Tx } from '../../db.js';
import { assertCourseContentAccess } from '../billing/license-access.service.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/http-error.js';
import type { CreateSubmissionInput, GradeSubmissionInput } from './library.schemas.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import {
  notifySubmissionGraded,
  notifySubmissionSubmitted,
} from '../notifications/notification.events.js';
import { markLessonComplete } from './library.service.js';
import { assertGrader, assertGradeWithinMax } from './grading.js';

function requireStudentContext(ctx: DbContext): { userId: string; schoolId: string } {
  if (!ctx.userId || !ctx.schoolId) {
    throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  }
  return { userId: ctx.userId, schoolId: ctx.schoolId };
}

function isTeacher(ctx: DbContext): boolean {
  return (
    ctx.isPlatform ||
    ctx.schoolRole === MembershipRole.SCHOOL_ADMIN ||
    ctx.schoolRole === MembershipRole.SCHOOL_TEACHER
  );
}

async function findAssignment(tx: Tx, lessonId: string) {
  const lesson = await tx.lesson.findUnique({
    where: { id: lessonId },
    include: {
      module: {
        include: { course: { select: { id: true, status: true } } },
      },
    },
  });
  if (!lesson) throw notFound('التكليف غير موجود');
  if (lesson.kind !== LessonKind.ASSIGNMENT) throw badRequest('هذا العنصر ليس تكليفاً');
  return lesson;
}

async function assertOpenAssignment(tx: Tx, lessonId: string, ctx: DbContext) {
  const lesson = await findAssignment(tx, lessonId);
  if (!ctx.isPlatform && lesson.module.course.status !== CourseStatus.PUBLISHED) {
    throw forbidden('هذا التكليف غير متاح');
  }
  await assertCourseContentAccess(tx, ctx, lesson.module.course.id);
  return lesson;
}

/** Students see only their own hand-in; teachers/platform see the whole class list. */
export function listAssignmentSubmissions(lessonId: string, ctx: DbContext, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    await assertOpenAssignment(tx, lessonId, ctx);
    const where = isTeacher(ctx) ? { lessonId } : { lessonId, studentId: ctx.userId };
    const [rows, total] = await Promise.all([
      tx.submission.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          lessonId: true,
          studentId: true,
          text: true,
          fileName: true,
          status: true,

          isLate: true,
          points: true,
          feedback: true,
          submittedAt: true,
          gradedAt: true,
          student: { select: { id: true, name: true, email: true } },
        },
      }),
      tx.submission.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function getMySubmission(lessonId: string, ctx: DbContext) {
  const { userId } = requireStudentContext(ctx);
  return withDb(ctx, async (tx) => {
    await assertOpenAssignment(tx, lessonId, ctx);
    return tx.submission.findUnique({
      where: { lessonId_studentId: { lessonId, studentId: userId } },
      select: {
        id: true,
        lessonId: true,
        text: true,
        fileName: true,
        status: true,

        isLate: true,
        points: true,
        feedback: true,
        submittedAt: true,
        gradedAt: true,
      },
    });
  });
}

/**
 * Creates or replaces the caller's hand-in. `fileKey` is supplied by the upload
 * route after multer writes the file; the previous file is removed afterwards.
 */
export async function createSubmission(
  lessonId: string,
  input: CreateSubmissionInput,
  file: { key: string; name: string } | undefined,
  ctx: DbContext,
) {
  const { userId, schoolId } = requireStudentContext(ctx);
  const result = await withDb(ctx, async (tx) => {
    const lesson = await assertOpenAssignment(tx, lessonId, ctx);
    const text = input.text?.trim() || null;
    if (lesson.submissionType === SubmissionType.TEXT && file) {
      throw badRequest('هذا التكليف يقبل نصاً فقط');
    }
    if (lesson.submissionType === SubmissionType.FILE && text) {
      throw badRequest('هذا التكليف يقبل ملفاً فقط');
    }
    if (!text && !file) throw badRequest('أدخل إجابة أو أرفق ملفاً');

    // Lock the hand-in so a grade saved at the same moment cannot be overwritten.
    await tx.$queryRaw`SELECT id FROM "Submission" WHERE "lessonId" = ${lessonId}::uuid AND "studentId" = ${userId}::uuid FOR UPDATE`;
    const existing = await tx.submission.findUnique({
      where: { lessonId_studentId: { lessonId, studentId: userId } },
      select: { fileKey: true, status: true },
    });
    if (existing?.status === SubmissionStatus.GRADED) {
      throw conflict('تم تقييم تسليمك. اطلب من المعلم إعادته إليك لتعديله.');
    }
    const isLate = lesson.dueAt !== null && new Date() > lesson.dueAt;
    const submission = await tx.submission.upsert({
      where: { lessonId_studentId: { lessonId, studentId: userId } },
      create: {
        schoolId,
        lessonId,
        studentId: userId,
        text,
        fileKey: file?.key,
        fileName: file?.name,
        status: SubmissionStatus.SUBMITTED,
        isLate,
      },
      update: {
        text,
        fileKey: file?.key ?? null,
        fileName: file?.name ?? null,
        status: SubmissionStatus.SUBMITTED,
        isLate,
        points: null,
        feedback: null,
        gradedById: null,
        gradedAt: null,
        submittedAt: new Date(),
      },
      select: {
        id: true,
        lessonId: true,
        studentId: true,
        text: true,
        fileName: true,
        status: true,

        isLate: true,
        points: true,
        feedback: true,
        submittedAt: true,
        updatedAt: true,
        gradedAt: true,
      },
    });
    const achievements = ctx.schoolRole === MembershipRole.STUDENT
      ? await markLessonComplete(tx, { schoolId, studentId: userId, courseId: lesson.module.course.id, lessonId })
      : [];
    return {
      submission: { ...submission, ...(achievements.length ? { achievements } : {}) },
      previousFileKey: existing?.fileKey !== file?.key ? existing?.fileKey : undefined,
    };
  });
  await notifySubmissionSubmitted({ ...result.submission, schoolId }).catch(() => undefined);
  return result;
}

/** Teachers and platform staff grade submissions from their own tenant scope. */
export async function gradeSubmission(submissionId: string, input: GradeSubmissionInput, ctx: DbContext) {
  const updated = await withDb(ctx, async (tx) => {
    assertGrader(ctx);
    const submission = await tx.submission.findUnique({
      where: { id: submissionId },
      include: { lesson: { select: { maxPoints: true, title: true } } },
    });
    if (!submission) throw notFound('التسليم غير موجود');
    assertGradeWithinMax(input.points, submission.lesson.maxPoints);
    const graded = await tx.submission.update({
      where: { id: submissionId },
      data: {
        points: input.points,
        feedback: input.feedback?.trim() || null,
        status: input.status,
        gradedById: ctx.userId,
        gradedAt: new Date(),
      },
      select: {
        id: true,
        lessonId: true,
        studentId: true,
        text: true,
        fileName: true,
        status: true,

        isLate: true,
        points: true,
        feedback: true,
        submittedAt: true,
        updatedAt: true,
        gradedAt: true,
      },
    });
    return { graded, schoolId: submission.schoolId };
  });
  await notifySubmissionGraded({ ...updated.graded, schoolId: updated.schoolId }).catch(
    () => undefined,
  );
  return updated.graded;
}

/** Returns the file key after verifying that the caller may read this submission. */
export async function getSubmissionFileKey(submissionId: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const submission = await tx.submission.findUnique({
      where: { id: submissionId },
      include: {
        lesson: {
          include: { module: { include: { course: { select: { id: true, status: true } } } } },
        },
      },
    });
    if (!submission) throw notFound('الملف غير موجود');
    if (!submission.fileKey) throw notFound('الملف غير موجود');
    if (!isTeacher(ctx) && submission.studentId !== ctx.userId) throw forbidden('لا توجد صلاحية على هذا الملف');
    if (!ctx.isPlatform) {
      if (submission.lesson.module.course.status !== CourseStatus.PUBLISHED) {
        throw forbidden('هذا التكليف غير متاح');
      }
      await assertCourseContentAccess(tx, ctx, submission.lesson.module.course.id);
    }
    return { key: submission.fileKey, name: submission.fileName ?? 'submission' };
  });
}
