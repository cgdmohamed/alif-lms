import { CourseStatus, LessonKind, LessonType, type Lesson } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { assertCourseContentAccess } from '../billing/license-access.service.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { createSessionInTx } from '../live/live.service.js';
import type { AuthContext } from '../../types/auth.js';
import type {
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

export function listCourses(ctx: DbContext, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    const where = ctx.isPlatform ? undefined : { status: CourseStatus.PUBLISHED };
    const [rows, total] = await Promise.all([
      tx.course.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { modules: true } } },
      }),
      tx.course.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export async function getCourse(courseId: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: {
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
    return {
      ...course,
      modules: course.modules.map((module) => ({
        ...module,
        lessons: module.lessons.map(toPublicLesson),
      })),
    };
  });
}

/**
 * Grades a lesson quiz on the server so correct answers are never shipped to clients.
 * The course must be published and the caller's school must hold an active license.
 */
export async function submitQuiz(lessonId: string, input: SubmitQuizInput, ctx: DbContext) {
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

    const results = lesson.questions.map((question, index) => ({
      questionId: question.id,
      correct: input.answers[index] === question.correctIndex,
    }));
    const correctAnswers = results.filter((result) => result.correct).length;
    const totalQuestions = results.length;
    const totalPoints = lesson.questions.reduce((sum, question) => sum + question.points, 0);
    const earnedPoints = lesson.questions.reduce(
      (sum, question, index) => sum + (results[index]?.correct ? question.points : 0),
      0,
    );
    return {
      totalQuestions,
      correctAnswers,
      totalPoints,
      earnedPoints,
      scorePercent: totalPoints === 0 ? 100 : Math.round((earnedPoints / totalPoints) * 100),
      results: results.map((result) => result.correct),
    };
  });
}

export function createCourse(input: CreateCourseInput, actorId: string) {
  return withSystem(async (tx) => {
    const course = await tx.course.create({
      data: {
        title: input.title,
        description: input.description,
        coverUrl: input.coverUrl,
        status: input.status,
        createdById: actorId,
      },
    });
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_CREATED',
      targetType: 'Course',
      targetId: course.id,
      metadata: { title: course.title },
    });
    return course;
  });
}

export async function updateCourse(courseId: string, input: UpdateCourseInput) {
  return withSystem(async (tx) => {
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw notFound('الدورة غير موجودة');
    return tx.course.update({ where: { id: courseId }, data: input });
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
export function createLiveLesson(
  moduleId: string,
  input: CreateLessonInput,
  auth: AuthContext,
) {
  return withSystem(async (tx: Tx) => {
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
    return toPublicLesson(lesson);
  });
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
