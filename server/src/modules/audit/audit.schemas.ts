import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

/** Date range, actor, action, target and tenant filters for the audit view. */
export const auditLogQuerySchema = z
  .object({
    ...paginationQuery,
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    actorId: z.string().uuid().optional(),
    action: z.string().trim().max(120).optional(),
    targetType: z.string().trim().max(80).optional(),
    targetId: z.string().trim().max(120).optional(),
    schoolId: z.string().uuid().optional(),
  })
  .refine((value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to), {
    message: 'تاريخ البداية يجب أن يسبق تاريخ النهاية',
  });

export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
