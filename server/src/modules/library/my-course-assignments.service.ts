import { CourseStatus, LessonKind } from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';
import { evaluateCourseAccess } from '../billing/license-access.service.js';

export type MyCourseAssignment = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  dueAt: string | null;
  maxPoints: number | null;
  submissionStatus: 'SUBMITTED' | 'GRADED' | 'RETURNED' | null;
};

/** Assignment content items from courses the signed-in user may open. */
export function listMyCourseAssignments(ctx: DbContext): Promise<MyCourseAssignment[]> {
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
        kind: LessonKind.ASSIGNMENT,
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        maxPoints: true,
        module: { select: { id: true, title: true, courseId: true } },
        submissions: ctx.userId
          ? {
              where: { studentId: ctx.userId },
              select: { status: true },
              take: 1,
            }
          : false,
      },
    });

    return lessons
      .map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        courseId: lesson.module.courseId,
        courseTitle: courseTitles.get(lesson.module.courseId) ?? '',
        moduleId: lesson.module.id,
        moduleTitle: lesson.module.title,
        dueAt: lesson.dueAt ? lesson.dueAt.toISOString() : null,
        maxPoints: lesson.maxPoints,
        submissionStatus:
          lesson.submissions && lesson.submissions.length > 0
            ? lesson.submissions[0].status
            : null,
      }))
      .sort(
        (a, b) =>
          a.courseTitle.localeCompare(b.courseTitle) ||
          a.moduleTitle.localeCompare(b.moduleTitle) ||
          a.title.localeCompare(b.title),
      );
  });
}
