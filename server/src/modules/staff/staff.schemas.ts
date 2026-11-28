import { GlobalRole } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

/** `NONE` is a placeholder, not a role that can be assigned to staff. */
export const assignableRoleSchema = z
  .nativeEnum(GlobalRole)
  .refine((role) => role !== GlobalRole.NONE, 'لا يمكن إسناد دور فارغ');

export const staffRolesSchema = z
  .array(assignableRoleSchema)
  .min(1, 'يجب اختيار دور واحد على الأقل')
  .max(5)
  .transform((roles) => [...new Set(roles)]);

export const createStaffSchema = z.object({
  email: z.string().trim().email().max(190),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(72),
  roles: staffRolesSchema,
});

export const updateStaffSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().email().max(190).optional(),
    password: z.string().min(8).max(72).optional(),
    roles: staffRolesSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'يجب إدخال حقل واحد على الأقل للتعديل',
  });

export const listStaffQuerySchema = z.object({
  ...paginationQuery,
  q: z.string().trim().max(120).optional(),
  role: assignableRoleSchema.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;
