import { CourseRunStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const memberSelectionSchema = z
  .object({
    classGroupIds: z.array(z.string().uuid()).max(50).default([]),
    studentIds: z.array(z.string().uuid()).max(200).default([]),
  })
  .strict();

export const listCourseRunsQuerySchema = z.object({
  ...paginationQuery,
  courseId: z.string().uuid().optional(),
  status: z.nativeEnum(CourseRunStatus).optional(),
  instructorId: z.string().uuid().optional(),
  q: z.string().trim().max(80).optional(),
});

export const eligibleInstructorQuerySchema = z.object({
  ...paginationQuery,
  q: z.string().trim().max(80).optional(),
});

export const createCourseRunSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    courseId: z.string().uuid(),
    period: z.string().trim().max(50).optional(),
    status: z.nativeEnum(CourseRunStatus).default(CourseRunStatus.DRAFT),
    leadInstructorId: z.string().uuid(),
    additionalInstructorIds: z.array(z.string().uuid()).max(20).default([]),
    members: memberSelectionSchema.optional(),
  })
  .strict();

export const updateCourseRunSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    period: z.string().trim().max(50).nullable().optional(),
    status: z.nativeEnum(CourseRunStatus).optional(),
    leadInstructorId: z.string().uuid().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'يجب إدخال حقل واحد على الأقل للتعديل',
  });

export const addRunMembersSchema = memberSelectionSchema.refine(
  (value) => value.classGroupIds.length + value.studentIds.length > 0,
  { message: 'اختر صفاً أو طالباً واحداً على الأقل' },
);

export const addRunInstructorsSchema = z
  .object({
    userIds: z.array(z.string().uuid()).min(1).max(20),
  })
  .strict();

/** Corrects only the stored attendance times; interval history stays immutable. */
export const correctRunAttendanceSchema = z
  .object({
    joinedAt: z.coerce.date().optional(),
    leftAt: z.coerce.date().nullable().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((value) => value.joinedAt !== undefined || value.leftAt !== undefined, {
    message: 'يجب إدخال وقت واحد على الأقل للتصحيح',
  });

export type ListCourseRunsQuery = z.infer<typeof listCourseRunsQuerySchema>;
export type EligibleInstructorQuery = z.infer<typeof eligibleInstructorQuerySchema>;
export type CreateCourseRunInput = z.infer<typeof createCourseRunSchema>;
export type UpdateCourseRunInput = z.infer<typeof updateCourseRunSchema>;
export type AddRunMembersInput = z.infer<typeof addRunMembersSchema>;
export type AddRunInstructorsInput = z.infer<typeof addRunInstructorsSchema>;
export type CorrectRunAttendanceInput = z.infer<typeof correctRunAttendanceSchema>;
