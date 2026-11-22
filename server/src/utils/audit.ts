import { Prisma } from '@prisma/client';
import type { Tx } from '../db.js';

type AuditInput = {
  actorId: string;
  action: string;
  targetType: string;
  targetId?: string;
  schoolId?: string;
  metadata?: Prisma.InputJsonValue;
};

export async function writeAudit(tx: Tx, input: AuditInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      schoolId: input.schoolId,
      metadata: input.metadata ?? {},
    },
  });
}
