import { Prisma } from '@prisma/client';
import type { Tx } from '../db.js';

type AuditInput = {
  /** Staff/student actor; omit (or pass null) for customer-actor events. */
  actorId?: string | null;
  /** DirectCustomer actor for commerce/identity events (unified plan PR-1). */
  actorCustomerId?: string | null;
  action: string;
  targetType: string;
  targetId?: string;
  schoolId?: string;
  metadata?: Prisma.InputJsonValue;
};

export async function writeAudit(tx: Tx, input: AuditInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      actorCustomerId: input.actorCustomerId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      schoolId: input.schoolId,
      metadata: input.metadata ?? {},
    },
  });
}
