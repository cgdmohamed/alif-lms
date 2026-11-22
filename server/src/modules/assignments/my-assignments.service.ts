import { MembershipRole, MembershipStatus } from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';

/**
 * Assignments visible to the current user: direct student assignments plus
 * assignments to the student's active class in the same school.
 * Platform owners without a school context have no personal assignments.
 */
export function listMyAssignments(ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId) return Promise.resolve([]);
  const { userId, schoolId } = ctx;
  return withDb(ctx, (tx) =>
    tx.assignment.findMany({
      where: {
        schoolId,
        OR: [
          { studentId: userId },
          {
            target: 'CLASS',
            classGroup: {
              memberships: {
                some: {
                  userId,
                  role: MembershipRole.STUDENT,
                  status: MembershipStatus.ACTIVE,
                },
              },
            },
          },
        ],
      },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      include: {
        course: { select: { id: true, title: true, status: true } },
        classGroup: { select: { id: true, name: true } },
      },
    }),
  );
}
