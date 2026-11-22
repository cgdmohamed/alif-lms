import { CourseStatus, LessonType } from '@prisma/client';
import { z } from 'zod';

export const createCourseSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional(),
  coverUrl: z.string().url().optional(),
  status: z.nativeEnum(CourseStatus).default(CourseStatus.DRAFT),
});

export const updateCourseSchema = createCourseSchema.partial();

export const createModuleSchema = z.object({
  title: z.string().min(2).max(200),
  order: z.number().int().min(0).default(0),
});

const LESSON_VIDEO_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|m4v|webm|mov|ogv|ogg)$/i;

export const createLessonSchema = z.object({
  title: z.string().min(2).max(200),
  content: z.string().max(50000).optional(),
  order: z.number().int().min(0).default(0),
  type: z.nativeEnum(LessonType).default(LessonType.VIDEO),
  videoKey: z
    .string()
    .max(1000)
    .optional()
    .refine(
      (value) =>
        !value || /^https?:\/\//i.test(value) || LESSON_VIDEO_KEY_PATTERN.test(value),
      'أدخل رابط فيديو صحيحاً أو ارفع ملف فيديو',
    ),
  durationSeconds: z.number().int().positive().optional(),
});

export const updateLessonSchema = createLessonSchema
  .partial()
  .extend({ content: z.string().max(50000).nullable().optional() });

const questionFields = z.object({
  prompt: z.string().min(2).max(1000),
  options: z.array(z.string().min(1).max(500)).min(2).max(6),
  correctIndex: z.number().int().min(0),
  points: z.number().int().positive().default(1),
  order: z.number().int().min(0).default(0),
});

const correctIndexInRange = (data: { options?: string[]; correctIndex?: number }) =>
  data.correctIndex === undefined ||
  data.options === undefined ||
  data.correctIndex < data.options.length;

const correctIndexIssue = {
  message: 'رقم الإجابة الصحيحة خارج نطاق الخيارات',
  path: ['correctIndex'] as ['correctIndex'],
};

export const createQuestionSchema = questionFields.refine(correctIndexInRange, correctIndexIssue);

/** Partial so omitted fields keep their current value; range check applies when both are sent. */
export const updateQuestionSchema = questionFields.partial().refine(correctIndexInRange, correctIndexIssue);

export const reorderModulesSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(500),
});

export const reorderLessonsSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(500),
});

export const submitQuizSchema = z.object({
  answers: z.array(z.number().int().nonnegative()).max(200),
});

export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;
export type CreateModuleInput = z.infer<typeof createModuleSchema>;
export type CreateLessonInput = z.infer<typeof createLessonSchema>;
export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;
export type ReorderModulesInput = z.infer<typeof reorderModulesSchema>;
export type ReorderLessonsInput = z.infer<typeof reorderLessonsSchema>;
export type SubmitQuizInput = z.infer<typeof submitQuizSchema>;
