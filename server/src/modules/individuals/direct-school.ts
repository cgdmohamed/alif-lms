import { withSystem, type Tx } from '../../db.js';
import { DIRECT_SCHOOL_CODE, DIRECT_SCHOOL_NAME } from './individuals.constants.js';

/**
 * The virtual school is a strict internal compatibility layer: it exists so
 * school-scoped learning tables and RLS keep working for individual learners.
 * It never issues student codes, licenses, assignments, or seats, and it is
 * never managed like a real school (plan v3.2, ADR-004).
 */

/** Process-local cache; the tenant id never changes after creation. */
let cachedDirectSchoolId: string | null | undefined;

/**
 * Resolves the direct tenant's school id (null before it exists). Used by
 * the Course Access Resolver dispatch and by the direct-tenant branches in
 * discovery; cached because every access evaluation depends on it.
 *
 * The lookup MUST run with platform context: the application client runs
 * under RLS, and an unscoped query sees no school at all — caching null and
 * silently disabling the resolver dispatch on any process (or replica) that
 * did not run ensureDirectSchool itself.
 */
export async function getDirectSchoolId(): Promise<string | null> {
  if (cachedDirectSchoolId === undefined) {
    const school = await withSystem((tx) =>
      tx.school.findFirst({ where: { isDirectTenant: true }, select: { id: true } }),
    );
    cachedDirectSchoolId = school?.id ?? null;
  }
  return cachedDirectSchoolId;
}

/** Idempotently ensures the compatibility tenant exists. */
export async function ensureDirectSchool(tx: Tx): Promise<{ id: string }> {
  const existing = await tx.school.findFirst({
    where: { isDirectTenant: true },
    select: { id: true },
  });
  if (existing) {
    cachedDirectSchoolId = existing.id;
    return existing;
  }
  const created = await tx.school.create({
    data: {
      name: DIRECT_SCHOOL_NAME,
      code: DIRECT_SCHOOL_CODE,
      isDirectTenant: true,
      liveDeliveryMode: 'BOTH',
    },
    select: { id: true },
  });
  cachedDirectSchoolId = created.id;
  return created;
}

/** Test-only hook: simulates a freshly started process (cold cache). */
export function __resetDirectSchoolCacheForTests(): void {
  cachedDirectSchoolId = undefined;
}
