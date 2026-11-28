import { LiveDeliveryMode, SchoolStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const contactPhone = z
  .string()
  .trim()
  .max(30)
  .refine(
    (value) => value === '' || /^[+0-9()\-\s]+$/.test(value),
    'رقم الهاتف غير صالح',
  )
  .optional();

const contactEmail = z
  .string()
  .trim()
  .max(160)
  .refine((value) => value === '' || z.string().email().safeParse(value).success, 'الإيميل غير صالح')
  .optional();

export const createSchoolSchema = z.object({
  name: z.string().min(2).max(120),
  code: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'الكود يجب أن يحتوي على حروف أو أرقام أو _ أو - فقط'),
  vatNumber: z.string().max(30).optional(),
  address: z.string().max(300).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPhone,
  contactEmail,
  liveDeliveryMode: z.nativeEnum(LiveDeliveryMode).default(LiveDeliveryMode.BOTH),
});

export const updateSchoolSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    vatNumber: z.string().trim().max(30).optional(),
    address: z.string().trim().max(300).optional(),
    contactName: z.string().trim().max(120).optional(),
    contactPhone,
    contactEmail,
    liveDeliveryMode: z.nativeEnum(LiveDeliveryMode).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'لا توجد بيانات لتعديلها');

export const setSchoolStatusSchema = z.object({
  status: z.nativeEnum(SchoolStatus),
  reason: z.string().trim().min(3).max(500),
});

export const createSchoolInternalNoteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export const replaceSchoolAdminSchema = z.object({
  membershipId: z.string().uuid(),
});

export const listSchoolsQuerySchema = z.object(paginationQuery);
export const schoolPagingQuerySchema = z.object(paginationQuery);

export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;
export type UpdateSchoolInput = z.infer<typeof updateSchoolSchema>;
export type SetSchoolStatusInput = z.infer<typeof setSchoolStatusSchema>;
export type CreateSchoolInternalNoteInput = z.infer<typeof createSchoolInternalNoteSchema>;
export type ReplaceSchoolAdminInput = z.infer<typeof replaceSchoolAdminSchema>;
