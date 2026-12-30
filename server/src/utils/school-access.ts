import { MembershipRole, SchoolStatus } from '@prisma/client';

/**
 * A suspended or closed school shuts out its students and teachers. Its admins can
 * still sign in to read records and invoices; course content is refused separately.
 */
export function isBlockedBySchool(membership: {
  role: MembershipRole;
  school: { status: SchoolStatus };
}): boolean {
  return membership.role !== MembershipRole.SCHOOL_ADMIN && membership.school.status !== SchoolStatus.ACTIVE;
}
