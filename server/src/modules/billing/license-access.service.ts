import { AssignmentTarget, GlobalRole, LicenseStatus, MembershipRole, MembershipStatus } from '@prisma/client';
import type { License } from '@prisma/client';
import type { DbContext, Tx } from '../../db.js';
import { conflict, forbidden } from '../../utils/http-error.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import { getDirectSchoolId } from '../individuals/direct-school.js';
import { individualCourseAccess } from '../individuals/individual-access.provider.js';

type ActiveLicense = License | null;

export type SeatUsage = {
  license: ActiveLicense;
  seats: number;
  used: number;
  remaining: number;
  studentIds: string[];
};

export type CourseAccess = {
  allowed: boolean;
  reason?: 'NO_LICENSE' | 'OVER_CAPACITY' | 'NOT_ASSIGNED' | 'NO_ENTITLEMENT';
  license: ActiveLicense;
  seats: number;
  used: number;
  remaining: number;
  assigned: boolean;
};

export function findActiveLicense(tx: Tx, schoolId: string, courseId: string) {
  return tx.license.findFirst({
    where: {
      schoolId,
      courseId,
      status: LicenseStatus.ACTIVE,
      expiresAt: { gt: new Date() },
    },
    orderBy: { expiresAt: 'desc' },
  });
}

/**
 * Effective students are the union of directly assigned students and active
 * STUDENT members of assigned classes. Duplicates consume a single seat.
 */
export async function listEffectiveStudentIds(
  tx: Tx,
  schoolId: string,
  courseId: string,
): Promise<string[]> {
  const assignments = await tx.assignment.findMany({
    where: { schoolId, courseId },
    select: { target: true, classGroupId: true, studentId: true },
  });

  const classIds = assignments
    .filter((assignment) => assignment.target === AssignmentTarget.CLASS && assignment.classGroupId)
    .map((assignment) => assignment.classGroupId as string);
  const directIds = assignments
    .filter((assignment) => assignment.target === AssignmentTarget.STUDENT && assignment.studentId)
    .map((assignment) => assignment.studentId as string);

  const [classMembers, directMembers] = await Promise.all([
    classIds.length
      ? tx.schoolMembership.findMany({
          where: {
            schoolId,
            classGroupId: { in: classIds },
            role: MembershipRole.STUDENT,
            status: MembershipStatus.ACTIVE,
          },
          select: { userId: true },
        })
      : Promise.resolve([]),
    directIds.length
      ? tx.schoolMembership.findMany({
          where: {
            schoolId,
            userId: { in: directIds },
            role: MembershipRole.STUDENT,
            status: MembershipStatus.ACTIVE,
          },
          select: { userId: true },
        })
      : Promise.resolve([]),
  ]);

  return [
    ...new Set([...classMembers, ...directMembers].map((membership) => membership.userId)),
  ];
}

export async function getSeatUsage(
  tx: Tx,
  schoolId: string,
  courseId: string,
): Promise<SeatUsage | null> {
  const license = await findActiveLicense(tx, schoolId, courseId);
  if (!license) return null;
  const studentIds = await listEffectiveStudentIds(tx, schoolId, courseId);
  return {
    license,
    seats: license.seats,
    used: studentIds.length,
    remaining: Math.max(0, license.seats - studentIds.length),
    studentIds,
  };
}

/** Serializes seat checks for the same school + course across concurrent writes. */
export async function lockSeatSlot(tx: Tx, schoolId: string, courseId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:seats:${schoolId}:${courseId}`}, 0))`;
}

/** Must be called inside a transaction that also performs the seat-consuming write. */
export async function assertSeatAvailable(
  tx: Tx,
  schoolId: string,
  courseId: string,
  incomingStudentIds: Iterable<string> = [],
): Promise<SeatUsage> {
  await lockSeatSlot(tx, schoolId, courseId);
  const usage = await getSeatUsage(tx, schoolId, courseId);
  if (!usage) throw conflict('لا يوجد ترخيص فعّال لهذه الدورة');

  const projected = new Set([...usage.studentIds, ...incomingStudentIds]);
  if (projected.size > usage.seats) {
    throw conflict('لا توجد مقاعد كافية في ترخيص هذه الدورة');
  }
  return { ...usage, used: projected.size, remaining: usage.seats - projected.size };
}

/** Guards class membership changes, which can also consume licensed seats. */
export async function assertClassSeatCapacity(
  tx: Tx,
  schoolId: string,
  classGroupId: string,
  incomingStudentIds: Iterable<string>,
) {
  const assignments = await tx.assignment.findMany({
    where: { schoolId, target: AssignmentTarget.CLASS, classGroupId },
    select: { courseId: true },
  });
  const courseIds = [...new Set(assignments.map((assignment) => assignment.courseId))];
  for (const courseId of courseIds) {
    await assertSeatAvailable(tx, schoolId, courseId, incomingStudentIds);
  }
}

/**
 * Guards restoring an active student whose old assignments remain in place.
 * Both class and direct assignments can consume licensed seats, and another
 * student may have taken a seat while this student was inactive or a teacher.
 */
export async function assertStudentAssignmentsSeatCapacity(
  tx: Tx,
  schoolId: string,
  userId: string,
  classGroupId?: string | null,
) {
  const assignments = await tx.assignment.findMany({
    where: {
      schoolId,
      OR: [
        { target: AssignmentTarget.STUDENT, studentId: userId },
        ...(classGroupId
          ? [{ target: AssignmentTarget.CLASS, classGroupId }]
          : []),
      ],
    },
    select: { courseId: true },
  });
  const courseIds = [...new Set(assignments.map((assignment) => assignment.courseId))];
  for (const courseId of courseIds) {
    await assertSeatAvailable(tx, schoolId, courseId, [userId]);
  }
}

export async function evaluateCourseAccess(
  tx: Tx,
  params: {
    schoolId: string;
    courseId: string;
    userId?: string;
    schoolRole?: MembershipRole;
    requireAssignment?: boolean;
  },
): Promise<CourseAccess> {
  const { schoolId, courseId, userId, schoolRole } = params;
  const requireAssignment = params.requireAssignment ?? schoolRole === MembershipRole.STUDENT;

  // Unified plan ADR-003: the direct compatibility tenant dispatches to the
  // IndividualAccessProvider — entitlements are the authority, and the
  // assignment requirement never applies to them. Every school tenant keeps
  // the license + assignment logic below byte-for-byte (pinned by
  // tests/access-golden.test.ts).
  const directSchoolId = await getDirectSchoolId();
  if (schoolId && directSchoolId && schoolId === directSchoolId) {
    return individualCourseAccess(tx, userId, courseId);
  }

  const license = await findActiveLicense(tx, schoolId, courseId);
  const studentIds = license
    ? await listEffectiveStudentIds(tx, schoolId, courseId)
    : [];
  const seats = license?.seats ?? 0;
  const used = studentIds.length;
  const remaining = Math.max(0, seats - used);
  const assigned = Boolean(userId && studentIds.includes(userId));

  if (!license) {
    return { allowed: false, reason: 'NO_LICENSE', license, seats, used, remaining, assigned };
  }
  if (used > seats) {
    return { allowed: false, reason: 'OVER_CAPACITY', license, seats, used, remaining, assigned };
  }
  if (requireAssignment && !assigned) {
    return { allowed: false, reason: 'NOT_ASSIGNED', license, seats, used, remaining, assigned };
  }
  return { allowed: true, license, seats, used, remaining, assigned };
}

const ACCESS_MESSAGES: Record<NonNullable<CourseAccess['reason']>, string> = {
  NO_LICENSE: 'المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة',
  OVER_CAPACITY: 'تم تجاوز عدد المقاعد المرخصة لهذه الدورة',
  NOT_ASSIGNED: 'لم يتم تعيينك لهذه الدورة',
  NO_ENTITLEMENT: 'لا توجد صلاحية فعّالة لهذه الدورة',
};

/** Single source of truth for Arabic denial messages across library, billing and live. */
export function courseAccessDenialMessage(reason: CourseAccess['reason']): string {
  return ACCESS_MESSAGES[reason ?? 'NO_LICENSE'];
}

/** Platform roles that read the library without belonging to a school. */
const LIBRARY_ROLES: GlobalRole[] = [GlobalRole.PLATFORM_CONTENT_MANAGER, GlobalRole.PLATFORM_INSTRUCTOR];

async function isLibraryStaff(tx: Tx, userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { globalRole: true, globalRoles: { select: { role: true } } },
  });
  if (!user) return false;
  const roles = effectiveGlobalRoles({
    globalRole: user.globalRole,
    globalRoles: user.globalRoles.map((link) => link.role),
  });
  return roles.some((role) => LIBRARY_ROLES.includes(role));
}

/** Used by library service so content cannot be read through an alternate route. */
export async function assertCourseContentAccess(
  tx: Tx,
  ctx: DbContext,
  courseId: string,
): Promise<void> {
  if (ctx.isPlatform) return;
  if (!ctx.schoolId) {
    // No active school: a former member must not fall through to open access.
    if (await isLibraryStaff(tx, ctx.userId)) return;
    throw forbidden('لا توجد صلاحية لمحتوى هذه الدورة');
  }
  const school = await tx.school.findUnique({ where: { id: ctx.schoolId }, select: { status: true } });
  if (school && school.status !== 'ACTIVE') throw forbidden('المدرسة موقوفة حالياً');
  const access = await evaluateCourseAccess(tx, {
    schoolId: ctx.schoolId,
    courseId,
    userId: ctx.userId,
    schoolRole: ctx.schoolRole,
  });
  if (!access.allowed) {
    throw forbidden(courseAccessDenialMessage(access.reason));
  }
}
