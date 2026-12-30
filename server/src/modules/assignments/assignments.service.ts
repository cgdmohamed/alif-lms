import { AssignmentTarget, MembershipRole, MembershipStatus } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import {
  assertSeatAvailable,
  getSeatUsage,
  lockSeatSlot,
  type SeatUsage,
} from '../billing/license-access.service.js';
import type { CreateAssignmentInput } from './assignments.schemas.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import {
  notifyAssignmentCreated,
  notifyAssignmentDeleted,
} from '../notifications/notification.events.js';

const include = {
  classGroup: { select: { id: true, name: true } },
  course: { select: { id: true, title: true } },
  student: { select: { id: true, name: true } },
} as const;

export function listAssignments(
  schoolId: string,
  ctx: DbContext,
  courseId: string | undefined,
  paging: Pagination,
) {
  return withDb(ctx, async (tx) => {
    const where = { schoolId, ...(courseId ? { courseId } : {}) };
    const [rows, total] = await Promise.all([
      tx.assignment.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include,
      }),
      tx.assignment.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function getAssignmentSeatUsage(
  schoolId: string,
  courseId: string,
  ctx: DbContext,
): Promise<SeatUsage | null> {
  return withDb(ctx, (tx) => getSeatUsage(tx, schoolId, courseId));
}

async function incomingStudents(
  tx: Tx,
  schoolId: string,
  input: CreateAssignmentInput,
): Promise<string[]> {
  if (input.target === AssignmentTarget.CLASS) {
    const classGroupId = input.classGroupId as string;
    const classGroup = await tx.classGroup.findFirst({
      where: { id: classGroupId, schoolId },
      select: { id: true },
    });
    if (!classGroup) throw badRequest('الصف غير موجود في هذه المدرسة');
    const members = await tx.schoolMembership.findMany({
      where: {
        schoolId,
        classGroupId,
        role: MembershipRole.STUDENT,
        status: MembershipStatus.ACTIVE,
      },
      select: { userId: true },
    });
    return members.map((member) => member.userId);
  }

  const studentId = input.studentId as string;
  const membership = await tx.schoolMembership.findFirst({
    where: {
      schoolId,
      userId: studentId,
      role: MembershipRole.STUDENT,
      status: MembershipStatus.ACTIVE,
    },
    select: { userId: true },
  });
  if (!membership) throw badRequest('الطالب غير موجود في هذه المدرسة');
  return [membership.userId];
}

export async function createAssignment(
  schoolId: string,
  input: CreateAssignmentInput,
  actorId: string,
) {
  const assignment = await withSystem(async (tx) => {
    const course = await tx.course.findUnique({
      where: { id: input.courseId },
      select: { id: true },
    });
    if (!course) throw notFound('الدورة غير موجودة');
    await lockSeatSlot(tx, schoolId, input.courseId);

    const targetKey =
      input.target === AssignmentTarget.CLASS
        ? { classGroupId: input.classGroupId as string }
        : { studentId: input.studentId as string };
    const duplicate = await tx.assignment.findFirst({
      where: { schoolId, courseId: input.courseId, target: input.target, ...targetKey },
      select: { id: true },
    });
    if (duplicate) throw conflict('هذا التعيين موجود بالفعل');

    const incoming = await incomingStudents(tx, schoolId, input);
    await assertSeatAvailable(tx, schoolId, input.courseId, incoming);

    const assignment = await tx.assignment.create({
      data: {
        schoolId,
        courseId: input.courseId,
        target: input.target,
        classGroupId: input.target === AssignmentTarget.CLASS ? input.classGroupId : null,
        studentId: input.target === AssignmentTarget.STUDENT ? input.studentId : null,
        dueAt: input.dueAt,
        createdById: actorId,
      },
      include,
    });

    await writeAudit(tx, {
      actorId,
      action: 'ASSIGNMENT_CREATED',
      targetType: 'Assignment',
      targetId: assignment.id,
      schoolId,
      metadata: { courseId: input.courseId, target: input.target },
    });
    return assignment;
  });
  await notifyAssignmentCreated(assignment).catch(() => undefined);
  return assignment;
}

export async function deleteAssignment(
  schoolId: string,
  assignmentId: string,
  actorId: string,
) {
  const deleted = await withSystem(async (tx) => {
    const assignment = await tx.assignment.findFirst({
      where: { id: assignmentId, schoolId },
      select: { id: true },
    });
    if (!assignment) throw notFound('التعيين غير موجود');

    const deleted = await tx.assignment.delete({ where: { id: assignmentId }, include });

    await writeAudit(tx, {
      actorId,
      action: 'ASSIGNMENT_REMOVED',
      targetType: 'Assignment',
      targetId: assignmentId,
      schoolId,
    });
    return deleted;
  });
  await notifyAssignmentDeleted(deleted).catch(() => undefined);
  return deleted;
}
