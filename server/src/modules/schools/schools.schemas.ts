import { LiveDeliveryMode } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

export const createSchoolSchema = z.object({
  name: z.string().min(2).max(120),
  code: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'الكود يجب أن يحتوي على حروف أو أرقام أو _ أو - فقط'),
  vatNumber: z.string().max(30).optional(),
  address: z.string().max(300).optional(),
  liveDeliveryMode: z.nativeEnum(LiveDeliveryMode).default(LiveDeliveryMode.BOTH),
});

export const updateSchoolSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    vatNumber: z.string().trim().max(30).optional(),
    address: z.string().trim().max(300).optional(),
    liveDeliveryMode: z.nativeEnum(LiveDeliveryMode).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'لا توجد بيانات لتعديلها');

export const listSchoolsQuerySchema = z.object(paginationQuery);

export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;
export type UpdateSchoolInput = z.infer<typeof updateSchoolSchema>;
