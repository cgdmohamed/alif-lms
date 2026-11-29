import { CourseStatus, LessonKind, MembershipRole } from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';
import { evaluateCourseAccess } from '../billing/license-access.service.js';

export type MyQuiz = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  questionCount: number;
  activityKind?: string | null;
  latestResult?: { resultStatus: string; scorePercent: number | null } | null;
};

/**
 * Quiz lessons the current user may open. School users only see quizzes from
 * published courses that hold an active license and include them in their seats;
 * the platform owner sees every published quiz.
 */
export function listMyQuizzes(ctx: DbContext): Promise<MyQuiz[]> {
  if (!ctx.isPlatform && (!ctx.userId || !ctx.schoolId)) return Promise.resolve([]);

  return withDb(ctx, async (tx) => {
    const courses = await tx.course.findMany({
      where: ctx.isPlatform ? undefined : { status: CourseStatus.PUBLISHED },
      select: { id: true, title: true },
    });

    const accessible: Array<{ id: string; title: string }> = [];
    for (const course of courses) {
      if (ctx.isPlatform) {
        accessible.push(course);
        continue;
      }
      const access = await evaluateCourseAccess(tx, {
        schoolId: ctx.schoolId as string,
        courseId: course.id,
        userId: ctx.userId,
        schoolRole: ctx.schoolRole,
      });
      if (access.allowed) accessible.push(course);
    }
    if (accessible.length === 0) return [];

    const courseTitles = new Map(accessible.map((course) => [course.id, course.title]));
    const lessons = await tx.lesson.findMany({
      where: {
        module: { courseId: { in: [...courseTitles.keys()] } },
        OR: [
          { kind: LessonKind.QUIZ },
          { questions: { some: {} } },
          { activityKind: { not: null } },
        ],
      },
      select: {
        id: true,
        title: true,
        activityKind: true,
        module: { select: { id: true, title: true, courseId: true } },
        _count: { select: { questions: true } },
      },
    });

    const isStudent = ctx.schoolRole === MembershipRole.STUDENT && Boolean(ctx.schoolId && ctx.userId);
    const latestResults = isStudent ? await tx.attemptRun.findMany({
      where: { schoolId: ctx.schoolId, studentId: ctx.userId, lessonId: { in: lessons.map(lesson => lesson.id) } },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      distinct: ['lessonId'],
      select: { lessonId: true, scorePercent: true, resultStatus: true },
    }) : [];
    const resultByLesson = new Map(latestResults.map(({ lessonId, ...result }) => [lessonId, result]));

    return lessons
      .map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        courseId: lesson.module.courseId,
        courseTitle: courseTitles.get(lesson.module.courseId) ?? '',
        moduleId: lesson.module.id,
        moduleTitle: lesson.module.title,
        questionCount: lesson._count.questions,
        activityKind: lesson.activityKind,
        ...(isStudent ? { latestResult: resultByLesson.get(lesson.id) ?? null } : {}),
      }))
      .sort(
        (a, b) =>
          a.courseTitle.localeCompare(b.courseTitle) ||
          a.moduleTitle.localeCompare(b.moduleTitle) ||
          a.title.localeCompare(b.title),
      );
  });
}
