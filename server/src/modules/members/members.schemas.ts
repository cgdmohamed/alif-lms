import { MembershipRole, MembershipStatus } from '@prisma/client';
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
  name: z.string().trim().min(2).max(120),
  grade: z.string().trim().max(50).optional(),
});

/** `null` clears the optional grade; omitting it leaves the current value. */
export const updateClassSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    grade: z.union([z.string().trim().max(50), z.null()]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'يجب إدخال حقل واحد على الأقل للتعديل',
  });

export const mappedStudentsSchema = z.object({
    rows: z.array(z.object({
      line: z.number().int().positive(),
      name: z.string().trim(),
      email: z.string().trim(),
      className: z.string().trim(),
    })).min(1),
    classChoices: z.array(z.object({
      name: z.string().trim().min(1),
      classId: z.string().uuid().nullable(),
    })).optional(),
    defaultClassId: z.string().uuid().optional(),
});

export const importStudentsSchema = z.union([
  z.object({ csv: z.string().min(1).max(1_000_000), defaultClassId: z.string().uuid().optional() }),
  mappedStudentsSchema,
]);

const transitionReason = z.string().trim().min(3).max(500).optional();

export const setMemberStatusSchema = z
  .object({ status: z.nativeEnum(MembershipStatus), reason: transitionReason })
  .strict();

const bulkActionBase = { membershipId: z.string().uuid() };
export const bulkMembersSchema = z
  .object({
    items: z
      .array(
        z.discriminatedUnion('action', [
          z.object({ ...bulkActionBase, action: z.literal('DEACTIVATE'), reason: transitionReason }),
          z.object({ ...bulkActionBase, action: z.literal('ACTIVATE') }),
          z.object({
            ...bulkActionBase,
            action: z.literal('SET_CLASS'),
            classGroupId: z.string().uuid().nullable(),
          }),
        ]),
      )
      .min(1)
      .max(200),
    dryRun: z.boolean().optional(),
  })
  .strict();

export const promoteStudentsSchema = z
  .object({
    membershipIds: z.array(z.string().uuid()).min(1).max(200),
    targetClassGroupId: z.string().uuid(),
    period: z.string().trim().min(2).max(50),
    reason: transitionReason,
  })
  .strict();

export const promoteClassSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    grade: z.union([z.string().trim().max(50), z.null()]).optional(),
    period: z.string().trim().min(2).max(50),
    reason: transitionReason,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.grade !== undefined, {
    message: 'يجب إدخال اسم أو مرحلة واحدة على الأقل',
  });

export const listClassesQuerySchema = z.object({
  ...paginationQuery,
  q: z.string().trim().max(120).optional(),
});

/** `STAFF` is a UI-side grouping of both school admin and teacher roles. */
export const listMemberRoleSchema = z.union([z.nativeEnum(MembershipRole), z.literal('STAFF')]);

export const listMembersQuerySchema = z.object({
  ...paginationQuery,
  role: listMemberRoleSchema.optional(),
  classGroupId: z.string().uuid().optional(),
});

export type ListMembersRole = z.infer<typeof listMemberRoleSchema>;

export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type UpdateClassInput = z.infer<typeof updateClassSchema>;
export type ImportStudentsInput = z.infer<typeof importStudentsSchema>;
export type SetMemberStatusInput = z.infer<typeof setMemberStatusSchema>;
export type BulkMembersInput = z.infer<typeof bulkMembersSchema>;
export type PromoteStudentsInput = z.infer<typeof promoteStudentsSchema>;
export type PromoteClassInput = z.infer<typeof promoteClassSchema>;
