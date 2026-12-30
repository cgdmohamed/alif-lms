import type { CourseEntitlement, EntitlementSource } from '@prisma/client';
import type { Tx } from '../../db.js';

export type GrantEntitlementInput = {
  learnerProfileId: string;
  courseId: string;
  source: EntitlementSource;
  /**
   * Stable idempotency key — one row per grant operation (seat:<seatId> for
   * purchases, manual:<uuid> for staff grants). Replays return the existing
   * row instead of creating a second one.
   */
  grantKey: string;
  /// ORDER grants: the exact seat of origin — refunds revoke only these rows.
  sourceSeatId?: string;
  /// MANUAL provenance note (actor/reference).
  sourceRef?: string;
  startsAt?: Date;
  expiresAt: Date;
};

/**
 * ONE ROW PER GRANT (plan v3.2 corrections 1–2): every purchase, renewal, or
 * manual grant creates its own entitlement row; revocation is always targeted
 * at the originating source so unrelated grants survive.
 */
export async function grantCourseEntitlement(
  tx: Tx,
  input: GrantEntitlementInput,
): Promise<CourseEntitlement> {
  const existing = await tx.courseEntitlement.findUnique({
    where: { grantKey: input.grantKey },
  });
  if (existing) return existing;
  return tx.courseEntitlement.create({
    data: {
      grantKey: input.grantKey,
      learnerProfileId: input.learnerProfileId,
      courseId: input.courseId,
      source: input.source,
      ...(input.sourceSeatId ? { sourceSeatId: input.sourceSeatId } : {}),
      ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
      startsAt: input.startsAt ?? new Date(),
      expiresAt: input.expiresAt,
    },
  });
}

/** Targeted revocation: only the grants created by this order die. */
export async function revokeOrderEntitlements(
  tx: Tx,
  sourceSeatIds: string[],
  reason: string,
): Promise<number> {
  if (sourceSeatIds.length === 0) return 0;
  const result = await tx.courseEntitlement.updateMany({
    where: { sourceSeatId: { in: sourceSeatIds }, revokedAt: null },
    data: { status: 'REVOKED', revokedAt: new Date(), revocationReason: reason },
  });
  return result.count;
}

/** Staff revocation of a single entitlement row. */
export async function revokeCourseEntitlement(
  tx: Tx,
  entitlementId: string,
  reason: string,
): Promise<void> {
  await tx.courseEntitlement.updateMany({
    where: { id: entitlementId, revokedAt: null },
    data: { status: 'REVOKED', revokedAt: new Date(), revocationReason: reason },
  });
}
