import { randomUUID } from 'node:crypto';
import {
  ActivityResultStatus,
  CourseStatus,
  ExecutionMode,
  LessonKind,
  LessonType,
  LicenseStatus,
  MembershipRole,
  type CourseCoverType,
  type Lesson,
  type Prisma,
} from '@prisma/client';
import type { ActivityAnswer } from '@alif/activities';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import {
  assertCourseContentAccess,
  evaluateCourseAccess,
} from '../billing/license-access.service.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { createSessionInTx } from '../live/live.service.js';
import { notifyLiveSessionCreated } from '../notifications/notification.events.js';
import type { AuthContext } from '../../types/auth.js';
import { publicMediaUrl } from './video-upload.js';
import { removeStoredCover } from './cover-upload.js';
import type {
  CreateCategoryInput,
  CreateCourseInput,
  CreateLessonInput,
  CreateModuleInput,
  CreateQuestionInput,
  SubmitQuizInput,
  UpdateCourseInput,
  UpdateLessonInput,
  UpdateQuestionInput,
} from './library.schemas.js';
import { sanitizeLessonContent } from './lesson-content.js';
import { toPublicLesson } from './lesson-public.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';

type CourseCoverInput = {
  key: string;
  type: CourseCoverType;
};

type CatalogCourse = {
  id: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
  coverKey: string | null;
  coverType: CourseCoverType;
  targetAudience: string;
  lengthLabel: string;
  status: CourseStatus;
  createdAt: Date;
  categories: Array<{ category: { id: string; name: string } }>;
};

const categoryInclude = {
  categories: {
    include: { category: { select: { id: true, name: true } } },
  },
} as const;

async function activeSeatTotals(tx: Tx, courseId: string, schoolId?: string) {
  const [global, school] = await Promise.all([
    tx.license.aggregate({
      where: { courseId, status: LicenseStatus.ACTIVE },
      _sum: { seats: true },
    }),
    schoolId
      ? tx.license.aggregate({
          where: { courseId, schoolId, status: LicenseStatus.ACTIVE },
          _sum: { seats: true },
        })
      : null,
  ]);
  return {
    totalStudents: global._sum.seats ?? 0,
    schoolStudents: school?._sum.seats ?? 0,
  };
}

/** Seat totals are global: run them with platform context so RLS cannot scope them to one school. */
function courseSeats(courseId: string, schoolId?: string) {
  return withSystem((tx) => activeSeatTotals(tx, courseId, schoolId));
}

function toCatalogCourse(
  course: CatalogCourse,
  seats: { totalStudents: number; schoolStudents: number },
) {
  const { coverKey, coverUrl, categories, ...rest } = course;
  return {
    ...rest,
    coverUrl: coverKey ? publicMediaUrl(coverKey) : coverUrl,
    categories: categories.map((link) => link.category),
    ...seats,
  };
}

export async function listCourses(ctx: DbContext, paging: Pagination, categoryId?: string) {
  const isStudent = !ctx.isPlatform && ctx.schoolRole === MembershipRole.STUDENT;
  const studentSchoolId = isStudent ? ctx.schoolId : undefined;
  // A signed-in student with no school must never fall back to the public catalog.
  if (isStudent && !studentSchoolId) return paginate([], 0, paging);

  const now = new Date();
  const result = await withDb(ctx, async (tx) => {
    const where = {
      ...(ctx.isPlatform ? {} : { status: CourseStatus.PUBLISHED }),
      ...(categoryId ? { categories: { some: { categoryId } } } : {}),
      // Students only browse courses their school licenses; the assignment check
      // below narrows this further to courses actually opened to that student.
      ...(studentSchoolId
        ? {
            licenses: {
              some: {
                schoolId: studentSchoolId,
                status: LicenseStatus.ACTIVE,
                expiresAt: { gt: now },
              },
            },
          }
        : {}),
    };
    const findOptions = {
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { modules: true } },
        ...categoryInclude,
      },
    } as const;

    if (!studentSchoolId) {
      const [rows, total] = await Promise.all([
        tx.course.findMany({ ...findOptions, ...pageSkipTake(paging) }),
        tx.course.count({ where }),
      ]);
      return { rows, total };
    }

    // Use the same access evaluator as the content endpoint so the catalog never
    // advertises a course the student cannot actually open (missing assignment,
    // over-capacity license, etc.). Paging happens after that filter.
    const candidates = await tx.course.findMany(findOptions);
    const accessible: typeof candidates = [];
    for (const row of candidates) {
      const access = await evaluateCourseAccess(tx, {
        schoolId: studentSchoolId,
        courseId: row.id,
        userId: ctx.userId,
        schoolRole: ctx.schoolRole,
        requireAssignment: true,
      });
      if (access.allowed) accessible.push(row);
    }
    const { skip, take } = pageSkipTake(paging);
    return {
      rows: accessible.slice(skip, skip + take),
      total: accessible.length,
    };
  });
  const items = await Promise.all(
    result.rows.map(async (row) =>
      toCatalogCourse(row, await courseSeats(row.id, ctx.schoolId)),
    ),
  );
  return paginate(items, result.total, paging);
}

/**
 * Safe catalog detail for school readers: published metadata and seat counts only.
 * This deliberately never includes modules, lessons, raw keys or licensing tokens.
 */
export async function getCatalogCourse(courseId: string, ctx: DbContext) {
  const course = await withDb(ctx, async (tx) => {
    const row = await tx.course.findUnique({
      where: { id: courseId },
      include: categoryInclude,
    });
    if (!row || row.status !== CourseStatus.PUBLISHED) throw notFound('الدورة غير موجودة');
    return row;
  });
  return toCatalogCourse(course, await courseSeats(courseId, ctx.schoolId));
}

export async function getCourse(courseId: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: {
        ...categoryInclude,
        modules: {
          orderBy: { order: 'asc' },
          include: {
            lessons: {
              orderBy: { order: 'asc' },
              include: {
                questions: {
                  orderBy: { order: 'asc' },
                  select: { id: true, prompt: true, options: true, points: true, order: true },
                },
                attachments: {
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    fileName: true,
                    mimeType: true,
                    sizeBytes: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!course) throw notFound('الدورة غير موجودة');
    if (!ctx.isPlatform) {
      if (course.status !== CourseStatus.PUBLISHED) throw forbidden('هذه الدورة غير متاحة');
      // Content is gated here, not only through /billing/access/:courseId.
      await assertCourseContentAccess(tx, ctx, courseId);
    }
    const publicCourse = toCatalogCourse(course, await courseSeats(courseId, ctx.schoolId));
    return {
      ...publicCourse,
      modules: course.modules.map((module) => ({
        ...module,
        lessons: module.lessons.map(toPublicLesson),
      })),
    };
  });
}

/** Stable context for a client retry key; live/group executions add their own scope. */
export function activityContextKey(input: {
  lessonId: string;
  mode: ExecutionMode;
  liveSessionId?: string;
  launchId?: string;
  groupKey?: string;
}): string {
  const parts = [input.lessonId, input.mode, input.liveSessionId ?? ''];
  // Older keys stay byte-identical when no launch is supplied.
  if (input.launchId) parts.push(input.launchId);
  parts.push(input.groupKey ?? '');
  return parts.join('|');
}

/** Shared by quiz and activity submissions so completion is computed in one place. */
export async function markLessonComplete(
  tx: Tx,
  input: {
    schoolId: string;
    studentId: string;
    courseId: string;
    lessonId: string;
    runId: string;
    mode: ExecutionMode;
  },
) {
  await tx.lessonCompletion.upsert({
    where: {
      schoolId_studentId_lessonId: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        lessonId: input.lessonId,
      },
    },
    create: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      courseId: input.courseId,
      lessonId: input.lessonId,
      sourceRunId: input.runId,
      mode: input.mode,
    },
    // The first completion timestamp is historical data and is never rewritten.
    update: { sourceRunId: input.runId, mode: input.mode },
  });

  const [totalLessons, completedLessons] = await Promise.all([
    tx.lesson.count({ where: { module: { courseId: input.courseId } } }),
    tx.lessonCompletion.count({
      where: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        courseId: input.courseId,
      },
    }),
  ]);
  await tx.progress.upsert({
    where: {
      schoolId_studentId_courseId: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        courseId: input.courseId,
      },
    },
    create: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      courseId: input.courseId,
      totalLessons,
      completedLessons,
      pct: totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0,
    },
    update: {
      totalLessons,
      completedLessons,
      pct: totalLessons ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0,
    },
  });
}

/**
 * Grades a lesson quiz on the server and persists one immutable AttemptRun plus
 * one Attempt per answer. Correct answers are frozen in the run snapshot, not
 * in every answer row, and are never shipped to clients.
 */
export async function submitQuiz(lessonId: string, input: SubmitQuizInput, ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const mode = input.mode ?? ExecutionMode.PRACTICE;
  if (mode === ExecutionMode.LIVE) {
    throw badRequest('تنفيذ نشاط الللايف يتم من جلسة البث المباشر');
  }
  const schoolId = ctx.schoolId;
  const studentId = ctx.userId;
  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const contextKey = activityContextKey({ lessonId, mode });

  return withDb(ctx, async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: { include: { course: { select: { id: true, status: true } } } },
        questions: { orderBy: { order: 'asc' } },
      },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    if (!ctx.isPlatform && lesson.module.course.status !== CourseStatus.PUBLISHED) {
      throw forbidden('هذا الدرس غير متاح');
    }
    await assertCourseContentAccess(tx, ctx, lesson.module.course.id);
    if (input.answers.length !== lesson.questions.length) {
      throw badRequest('عدد الإجابات لا يطابق عدد الأسئلة');
    }

    const existing = await tx.attemptRun.findUnique({
      where: {
        schoolId_studentId_contextKey_idempotencyKey: { schoolId, studentId, contextKey, idempotencyKey },
      },
      include: { attempts: { orderBy: { ordinal: 'asc' } } },
    });
    if (existing) {
      return {
        runId: existing.id,
        mode: existing.mode,
        totalQuestions: existing.attempts.length,
        correctAnswers: existing.attempts.filter((attempt) => attempt.isCorrect).length,
        totalPoints: existing.maxScore,
        earnedPoints: existing.score,
        scorePercent: existing.scorePercent ?? 0,
        results: existing.attempts.map((attempt) => attempt.isCorrect),
        resultStatus: existing.resultStatus,
        completedAt: existing.completedAt,
      };
    }

    const definitionSnapshot = {
      schemaVersion: 1,
      lessonId,
      title: lesson.title,
      kind: 'QUIZ_LESSON',
      questions: lesson.questions.map((question) => ({
        id: question.id,
        order: question.order,
        prompt: question.prompt,
        options: question.options,
        points: question.points,
        activityKind: 'SINGLE_CHOICE',
        // Optional skill mapping; populated when question definitions carry it.
        skillCodes: [],
      })),
    } as unknown as Prisma.InputJsonValue;
    const answerSpecSnapshot = {
      schemaVersion: 1,
      questions: lesson.questions.map((question) => ({
        id: question.id,
        activityKind: 'SINGLE_CHOICE',
        correctIndex: question.correctIndex,
        points: question.points,
      })),
    } as unknown as Prisma.InputJsonValue;

    const results = lesson.questions.map((question, index) => {
      const choice = input.answers[index];
      return {
        question,
        choice,
        correct: choice >= 0 && choice === question.correctIndex,
      };
    });
    const totalPoints = lesson.questions.reduce((sum, question) => sum + question.points, 0);
    const earnedPoints = results.reduce(
      (sum, result) => sum + (result.correct ? result.question.points : 0),
      0,
    );
    const completedAt = new Date();

    const run = await tx.attemptRun.create({
      data: {
        schoolId,
        studentId,
        courseId: lesson.module.course.id,
        lessonId,
        mode,
        contextKey,
        idempotencyKey,
        definitionSnapshot,
        answerSpecSnapshot,
        score: earnedPoints,
        maxScore: totalPoints,
        scorePercent: totalPoints === 0 ? 100 : Math.round((earnedPoints / totalPoints) * 100),
        resultStatus: ActivityResultStatus.GRADED,
        completedAt,
      },
      select: { id: true },
    });

    await tx.attempt.createMany({
      data: results.map((result, ordinal) => {
        const answer: ActivityAnswer = {
          kind: 'SINGLE_CHOICE',
          choiceIndex: result.choice < 0 ? null : result.choice,
        };
        const points = result.correct ? result.question.points : 0;
        return {
          schoolId,
          studentId,
          lessonId,
          questionId: result.question.id,
          runId: run.id,
          ordinal,
          answer: answer as unknown as Prisma.InputJsonValue,
          answerIndex: result.choice,
          isCorrect: result.correct,
          score: points,
          pointsEarned: points,
          pointsPossible: result.question.points,
          resultStatus:
            result.choice < 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      }),
    });

    await markLessonComplete(tx, {
      schoolId,
      studentId,
      courseId: lesson.module.course.id,
      lessonId,
      runId: run.id,
      mode,
    });

    return {
      runId: run.id,
      mode,
      totalQuestions: lesson.questions.length,
      correctAnswers: results.filter((result) => result.correct).length,
      totalPoints,
      earnedPoints,
      scorePercent: totalPoints === 0 ? 100 : Math.round((earnedPoints / totalPoints) * 100),
      results: results.map((result) => result.correct),
      resultStatus: ActivityResultStatus.GRADED,
      completedAt,
    };
  });
}

async function assertCategoriesExist(tx: Tx, categoryIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(categoryIds)];
  const count = await tx.courseCategory.count({ where: { id: { in: uniqueIds } } });
  if (count !== uniqueIds.length) throw badRequest('بعض التصنيفات المختارة غير موجودة');
  return uniqueIds;
}

async function replaceCourseCategories(tx: Tx, courseId: string, categoryIds?: string[]) {
  if (!categoryIds) return;
  const uniqueIds = await assertCategoriesExist(tx, categoryIds);
  await tx.courseCategoryLink.deleteMany({ where: { courseId } });
  if (uniqueIds.length > 0) {
    await tx.courseCategoryLink.createMany({
      data: uniqueIds.map((categoryId) => ({ courseId, categoryId })),
    });
  }
}

async function savedCourse(tx: Tx, courseId: string) {
  const course = await tx.course.findUnique({
    where: { id: courseId },
    include: categoryInclude,
  });
  if (!course) throw notFound('الدورة غير موجودة');
  return toCatalogCourse(course, await activeSeatTotals(tx, courseId));
}

export function createCourse(
  input: CreateCourseInput,
  actorId: string,
  cover: CourseCoverInput,
) {
  return withSystem(async (tx) => {
    if (!cover?.key) throw badRequest('ارفع غلاف الدورة أولاً');
    const course = await tx.course.create({
      data: {
        title: input.title,
        description: input.description,
        targetAudience: input.targetAudience,
        lengthLabel: input.lengthLabel,
        coverKey: cover.key,
        coverType: cover.type,
        status: input.status,
        createdById: actorId,
      },
    });
    await replaceCourseCategories(tx, course.id, input.categoryIds);
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_CREATED',
      targetType: 'Course',
      targetId: course.id,
      metadata: { title: course.title },
    });
    return savedCourse(tx, course.id);
  });
}

export async function updateCourse(courseId: string, input: UpdateCourseInput) {
  return withSystem(async (tx) => {
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw notFound('الدورة غير موجودة');
    const { categoryIds, ...data } = input;
    await tx.course.update({ where: { id: courseId }, data });
    await replaceCourseCategories(tx, courseId, categoryIds);
    return savedCourse(tx, courseId);
  });
}

export function setCourseCover(courseId: string, cover: CourseCoverInput, actorId: string) {
  return withSystem(async (tx) => {
    if (!cover?.key) throw badRequest('ارفع غلاف الدورة أولاً');
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw notFound('الدورة غير موجودة');
    await tx.course.update({
      where: { id: courseId },
      data: { coverKey: cover.key, coverType: cover.type, coverUrl: null },
    });
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_COVER_UPDATED',
      targetType: 'Course',
      targetId: courseId,
      metadata: { title: existing.title },
    });
    const result = await savedCourse(tx, courseId);
    await removeStoredCover(existing.coverKey);
    return result;
  });
}

export function listCategories() {
  return withSystem((tx) =>
    tx.courseCategory.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
  );
}

export function createCategory(input: CreateCategoryInput, actorId: string) {
  return withSystem(async (tx) => {
    const existing = await tx.courseCategory.findUnique({ where: { name: input.name } });
    if (existing) return existing;
    const category = await tx.courseCategory.create({ data: { name: input.name } });
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_CATEGORY_CREATED',
      targetType: 'CourseCategory',
      targetId: category.id,
      metadata: { name: category.name },
    });
    return category;
  });
}

export function createModule(courseId: string, input: CreateModuleInput) {
  return withSystem(async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (!course) throw notFound('الدورة غير موجودة');
    return tx.module.create({
      data: { courseId, title: input.title, order: input.order },
    });
  });
}

function assertVideoFieldsAllowed(
  lesson: Pick<Lesson, 'kind' | 'type'>,
  input: { videoKey?: unknown; durationSeconds?: unknown },
) {
  if (input.videoKey === undefined && input.durationSeconds === undefined) return;
  if (
    lesson.kind !== LessonKind.LESSON ||
    lesson.type === LessonType.TEXT ||
    lesson.type === LessonType.LIVE
  ) {
    throw badRequest('هذا العنصر لا يقبل حقول الفيديو');
  }
}

export function createLesson(moduleId: string, input: CreateLessonInput) {
  return withSystem(async (tx) => {
    const module = await tx.module.findUnique({ where: { id: moduleId } });
    if (!module) throw notFound('الوحدة غير موجودة');
    assertVideoFieldsAllowed({ kind: input.kind, type: input.type }, input);
    const lesson = await tx.lesson.create({
      data: {
        moduleId,
        title: input.title,
        content: sanitizeLessonContent(input.content),
        order: input.order,
        type: input.type,
        kind: input.kind,
        videoKey: input.videoKey,
        durationSeconds: input.durationSeconds,
        instructions: sanitizeLessonContent(input.instructions),
        dueAt: input.dueAt,
        submissionType: input.submissionType,
        maxPoints: input.maxPoints,
        timeLimitMinutes: input.timeLimitMinutes,
      },
    });
    return toPublicLesson(lesson);
  });
}

/** Creates a scheduled live session and its course lesson in one atomic transaction. */
export async function createLiveLesson(
  moduleId: string,
  input: CreateLessonInput,
  auth: AuthContext,
) {
  const { lesson, session } = await withSystem(async (tx: Tx) => {
    const module = await tx.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });
    if (!module) throw notFound('الوحدة غير موجودة');
    if (!input.live) throw badRequest('بيانات الجلسة المباشرة مطلوبة');
    assertVideoFieldsAllowed({ kind: input.kind, type: input.type }, input);

    const session = await createSessionInTx(
      tx,
      { ...input.live, courseId: module.courseId },
      auth,
    );
    const lesson = await tx.lesson.create({
      data: {
        moduleId,
        title: input.title,
        content: sanitizeLessonContent(input.content),
        order: input.order,
        type: LessonType.LIVE,
        kind: input.kind,
        liveSessionId: session.id,
        instructions: sanitizeLessonContent(input.instructions),
      },
    });
    return { lesson: toPublicLesson(lesson), session };
  });
  await notifyLiveSessionCreated(session).catch(() => undefined);
  return lesson;
}

export function updateLesson(lessonId: string, input: UpdateLessonInput) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, input);
    const { content, instructions, ...rest } = input;
    const updated = await tx.lesson.update({
      where: { id: lessonId },
      data: {
        ...rest,
        ...(content === undefined ? {} : { content: sanitizeLessonContent(content) }),
        ...(instructions === undefined ? {} : { instructions: sanitizeLessonContent(instructions) }),
      },
    });
    return toPublicLesson(updated);
  });
}

/** Questions and quiz attempts cascade with the lesson through foreign keys. */
export function deleteLesson(lessonId: string) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId }, select: { id: true } });
    if (!lesson) throw notFound('الدرس غير موجود');
    await tx.lesson.delete({ where: { id: lessonId } });
    return { id: lessonId };
  });
}

/** Validated before multer writes a file so missing lessons cannot leave orphaned media. */
export async function requireLessonForVideo(lessonId: string) {
  await withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, { videoKey: 'checked' });
  });
}

/** Attaches the storage key returned by the local video upload endpoint. */
export function setLessonVideo(lessonId: string, videoKey: string) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, { videoKey });
    const updated = await tx.lesson.update({ where: { id: lessonId }, data: { videoKey } });
    return toPublicLesson(updated);
  });
}

export function createQuestion(lessonId: string, input: CreateQuestionInput) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) throw notFound('الدرس غير موجود');
    return tx.question.create({
      data: {
        lessonId,
        prompt: input.prompt,
        options: input.options,
        correctIndex: input.correctIndex,
        points: input.points,
        order: input.order,
      },
    });
  });
}

export function updateQuestion(questionId: string, input: UpdateQuestionInput) {
  return withSystem(async (tx) => {
    const question = await tx.question.findUnique({
      where: { id: questionId },
      select: { id: true },
    });
    if (!question) throw notFound('السؤال غير موجود');
    return tx.question.update({ where: { id: questionId }, data: input });
  });
}

/** Attempts cascade with the question through the foreign key. */
export function deleteQuestion(questionId: string) {
  return withSystem(async (tx) => {
    const question = await tx.question.findUnique({
      where: { id: questionId },
      select: { id: true },
    });
    if (!question) throw notFound('السؤال غير موجود');
    await tx.question.delete({ where: { id: questionId } });
    return { id: questionId };
  });
}

function assertCompleteOrder(existingIds: string[], orderedIds: string[]) {
  const existing = new Set(existingIds);
  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (!existing.has(id) || seen.has(id)) throw badRequest('قائمة الترتيب غير صحيحة');
    seen.add(id);
  }
  if (seen.size !== existing.size) throw badRequest('قائمة الترتيب غير صحيحة');
}

/** Persists a full module order for a course. The list must contain every module exactly once. */
export function reorderModules(courseId: string, orderedIds: string[]) {
  return withSystem(async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) throw notFound('الدورة غير موجودة');
    const modules = await tx.module.findMany({ where: { courseId }, select: { id: true } });
    assertCompleteOrder(
      modules.map((module) => module.id),
      orderedIds,
    );
    await Promise.all(
      orderedIds.map((id, index) => tx.module.update({ where: { id }, data: { order: index } })),
    );
    return tx.module.findMany({
      where: { courseId },
      orderBy: { order: 'asc' },
      select: { id: true, order: true },
    });
  });
}

/** Persists a full lesson order inside one module. The list must contain every lesson exactly once. */
export function reorderLessons(moduleId: string, orderedIds: string[]) {
  return withSystem(async (tx) => {
    const module = await tx.module.findUnique({ where: { id: moduleId }, select: { id: true } });
    if (!module) throw notFound('الوحدة غير موجودة');
    const lessons = await tx.lesson.findMany({ where: { moduleId }, select: { id: true } });
    assertCompleteOrder(
      lessons.map((lesson) => lesson.id),
      orderedIds,
    );
    await Promise.all(
      orderedIds.map((id, index) => tx.lesson.update({ where: { id }, data: { order: index } })),
    );
    return tx.lesson.findMany({
      where: { moduleId },
      orderBy: { order: 'asc' },
      select: { id: true, order: true },
    });
  });
}
