import type { Prisma } from '@prisma/client';
import type { Tx } from '../../db.js';
import type { CourseAccess } from '../billing/license-access.service.js';

/**
 * The runtime entitlement predicate (plan v3.2 §3.4):
 * startsAt <= now < expiresAt AND revokedAt IS NULL.
 * One shared definition for authorization AND discovery so the two can
 * never drift apart.
 */
export function activeEntitlementWindow(now = new Date()) {
  return {
    revokedAt: null,
    startsAt: { lte: now },
    expiresAt: { gt: now },
  } satisfies Prisma.CourseEntitlementWhereInput;
}

export function activeEntitlementPredicate(userId: string, now = new Date()) {
  return { ...activeEntitlementWindow(now), learnerProfile: { userId } } satisfies Prisma.CourseEntitlementWhereInput;
}

/** Course discovery filter for direct-tenant students: entitlements, not licenses. */
export function entitledCourseFilter(userId: string, now = new Date()) {
  return {
    entitlements: { some: activeEntitlementPredicate(userId, now) },
  } satisfies Prisma.CourseWhereInput;
}

/**
 * IndividualAccessProvider (ADR-003): personal entitlements are the access
 * authority for direct-tenant learners — never student codes, never school
 * licenses. The result shape matches the school provider so every caller
 * keeps a single contract.
 */
export async function individualCourseAccess(
  tx: Tx,
  userId: string | undefined,
  courseId: string,
): Promise<CourseAccess> {
  const now = new Date();
  const allowed = Boolean(
    userId &&
      (await tx.courseEntitlement.findFirst({
        where: { courseId, ...activeEntitlementPredicate(userId, now) },
        select: { id: true },
      })),
  );
  return {
    allowed,
    reason: allowed ? undefined : 'NO_ENTITLEMENT',
    license: null,
    seats: 0,
    used: 0,
    remaining: 0,
    assigned: allowed,
  };
}
