import { CourseStatus } from '@prisma/client';
import { withDb, withSystem } from '../../db.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import type { DbContext } from '../../db.js';
import type {
  CreateCourseInput,
  CreateLessonInput,
  CreateModuleInput,
  CreateQuestionInput,
  SubmitQuizInput,
  UpdateCourseInput,
} from './library.schemas.js';

export function listCourses(ctx: DbContext) {
  return withDb(ctx, (tx) =>
    tx.course.findMany({
      where: ctx.isPlatform ? undefined : { status: CourseStatus.PUBLISHED },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { modules: true } } },
    }),
  );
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
      if (ctx.schoolId) {
        const license = await tx.license.findFirst({
          where: {
            schoolId: ctx.schoolId,
            courseId,
            status: 'ACTIVE',
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!license) throw forbidden('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
      }
    }
    return course;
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
    if (ctx.schoolId) {
      const license = await tx.license.findFirst({
        where: {
          schoolId: ctx.schoolId,
          courseId: lesson.module.course.id,
          status: 'ACTIVE',
          expiresAt: { gt: new Date() },
        },
      });
      if (!license) throw forbidden('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
    }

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

export function createLesson(moduleId: string, input: CreateLessonInput) {
  return withSystem(async (tx) => {
    const module = await tx.module.findUnique({ where: { id: moduleId } });
    if (!module) throw notFound('الوحدة غير موجودة');
    return tx.lesson.create({
      data: {
        moduleId,
        title: input.title,
        order: input.order,
        type: input.type,
        videoKey: input.videoKey,
        durationSeconds: input.durationSeconds,
      },
    });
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
