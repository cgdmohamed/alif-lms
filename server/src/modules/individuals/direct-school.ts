import type { Tx } from '../../db.js';
import { DIRECT_SCHOOL_CODE, DIRECT_SCHOOL_NAME } from './individuals.constants.js';

/**
 * The virtual school is a strict internal compatibility layer: it exists so
 * school-scoped learning tables and RLS keep working for individual learners.
 * It never issues student codes, licenses, assignments, or seats, and it is
 * never managed like a real school (plan v3.2, ADR-004).
 */
export async function ensureDirectSchool(tx: Tx): Promise<{ id: string }> {
  const existing = await tx.school.findFirst({
    where: { isDirectTenant: true },
    select: { id: true },
  });
  if (existing) return existing;
  return tx.school.create({
    data: {
      name: DIRECT_SCHOOL_NAME,
      code: DIRECT_SCHOOL_CODE,
      isDirectTenant: true,
      liveDeliveryMode: 'BOTH',
    },
    select: { id: true },
  });
}
