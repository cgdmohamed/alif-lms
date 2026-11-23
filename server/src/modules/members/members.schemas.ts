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

export const createClassSchema = z.object({
  name: z.string().min(2).max(120),
  grade: z.string().max(50).optional(),
});

export const importStudentsSchema = z.object({
  csv: z.string().min(1).max(1_000_000),
  defaultClassId: z.string().uuid().optional(),
});

export const listClassesQuerySchema = z.object(paginationQuery);

export const listMembersQuerySchema = z.object({
  ...paginationQuery,
  role: z.nativeEnum(MembershipRole).optional(),
});

export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type ImportStudentsInput = z.infer<typeof importStudentsSchema>;
