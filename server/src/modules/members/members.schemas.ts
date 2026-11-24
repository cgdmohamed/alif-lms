import { MembershipRole } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

export const createMemberSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(120),
  role: z.nativeEnum(MembershipRole),
  password: z.string().min(8).max(128).optional(),
  classGroupId: z.string().uuid().optional(),
});

/** Staff profile edits never include role or status; those are managed separately. */
export const updateMemberSchema = z
  .object({
    name: z.string().min(2).max(120).optional(),
    email: z.string().email().optional(),
    password: z.string().min(8).max(72).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'يجب إدخال حقل واحد على الأقل للتعديل',
  });

export const createClassSchema = z.object({
  name: z.string().min(2).max(120),
  grade: z.string().max(50).optional(),
});

export const importStudentsSchema = z.object({
  csv: z.string().min(1).max(1_000_000),
  defaultClassId: z.string().uuid().optional(),
});

export const listClassesQuerySchema = z.object(paginationQuery);

/** `STAFF` is a UI-side grouping of both school admin and teacher roles. */
export const listMemberRoleSchema = z.union([z.nativeEnum(MembershipRole), z.literal('STAFF')]);

export const listMembersQuerySchema = z.object({
  ...paginationQuery,
  role: listMemberRoleSchema.optional(),
});

export type ListMembersRole = z.infer<typeof listMemberRoleSchema>;

export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type ImportStudentsInput = z.infer<typeof importStudentsSchema>;
