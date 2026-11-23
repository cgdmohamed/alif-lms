import { AssignmentTarget } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const uuid = z.string().uuid();

export const createAssignmentSchema = z
  .object({
    courseId: uuid,
    target: z.nativeEnum(AssignmentTarget),
    classGroupId: uuid.optional(),
    studentId: uuid.optional(),
    dueAt: z.coerce.date().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.target === AssignmentTarget.CLASS) {
      if (!value.classGroupId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['classGroupId'], message: 'الصف مطلوب' });
      }
      if (value.studentId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['studentId'],
          message: 'لا يمكن تعيين صف وطالب معاً',
        });
      }
    } else {
      if (!value.studentId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['studentId'], message: 'الطالب مطلوب' });
      }
      if (value.classGroupId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['classGroupId'],
          message: 'لا يمكن تعيين صف وطالب معاً',
        });
      }
    }
  });

export const assignmentQuerySchema = z.object({
  ...paginationQuery,
  courseId: uuid.optional(),
});

export const seatQuerySchema = z.object({
  courseId: uuid,
});

export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
