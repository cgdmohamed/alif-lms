import { ACTIVITY_KINDS } from '@alif/activities';
import {
  activityAnswerSchema,
  activityAnswerSpecSchema,
  activityConfigSchema,
  assertConfigSpecMatch,
  startedAtSchema,
} from '../activities/activity.schemas.js';
import {
  ActivityResultStatus,
  AssessmentPhase,
  CourseAccessRequestStatus,
  CourseStatus,
  ExecutionMode,
  LessonKind,
  LessonType,
  SubmissionStatus,
  SubmissionType,
} from '@prisma/client';
import { z } from 'zod';
import { createLiveSessionSchema } from '../live/live.schemas.js';
import { paginationQuery } from '../../utils/pagination.js';

const categoryIdsSchema = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  },
  z.array(z.string().uuid()).min(1, 'اختر تصنيفاً واحداً على الأقل'),
);

export const createCourseSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional(),
  targetAudience: z.string().trim().min(2).max(200),
  lengthLabel: z.string().trim().min(1).max(120),
  categoryIds: categoryIdsSchema,
  status: z.nativeEnum(CourseStatus).default(CourseStatus.DRAFT),
  /// Individuals channel pricing (plan v3.2 PR-3); enabling requires both.
  directPurchaseEnabled: z.boolean().default(false),
  directPriceHalalas: z.number().int().min(0).optional(),
  directPeriodMonths: z.number().int().min(1).max(36).optional(),
});

export const updateCourseSchema = createCourseSchema.partial();

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(60),
});

export const createModuleSchema = z.object({
  title: z.string().min(2).max(200),
  order: z.number().int().min(0).default(0),
});

export const LESSON_VIDEO_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|m4v|webm|mov|ogv|ogg)$/i;

/** Course is derived from the lesson's module, so callers only schedule the session. */
export const liveLessonFields = createLiveSessionSchema.omit({ courseId: true });

const lessonFields = z.object({
  title: z.string().min(2).max(200),
  content: z.string().max(50000).optional(),
  order: z.number().int().min(0).default(0),
  type: z.nativeEnum(LessonType).default(LessonType.VIDEO),
  /** Distinguishes regular lessons from quiz and assignment content items. */
  kind: z.nativeEnum(LessonKind).default(LessonKind.LESSON),
  /** Optional PRE/POST measurement role for historical assessment comparison. */
  assessmentPhase: z.nativeEnum(AssessmentPhase).optional(),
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
  publicPreview: z.boolean().optional(),
  /** Assignment-only fields; ignored for other content kinds. */
  instructions: z.string().max(20000).optional(),
  dueAt: z.coerce.date().optional(),
  submissionType: z.nativeEnum(SubmissionType).default(SubmissionType.BOTH),
  maxPoints: z.number().int().positive().max(1000).optional(),
  timeLimitMinutes: z.number().int().positive().max(1440).optional(),
  /** Required only for LIVE lessons; the course comes from the parent module. */
  live: liveLessonFields.optional(),
});

/** TEXT lessons are editor-only; live recordings are created by the webhook. */
export const createLessonSchema = lessonFields
  .refine(
    (data) =>
      data.type !== LessonType.TEXT ||
      (data.videoKey === undefined && data.durationSeconds === undefined),
    { message: 'درس النص لا يقبل رابط أو ملف فيديو', path: ['type'] },
  )
  .refine((data) => data.type !== LessonType.LIVE_RECORDING, {
    message: 'تسجيلات الللايف تُنشأ تلقائياً عند انتهاء الجلسة',
    path: ['type'],
  })
  .refine(
    (data) => !data.publicPreview || (data.kind === LessonKind.LESSON &&
      (data.type === LessonType.VIDEO || data.type === LessonType.TEXT)),
    { message: 'المعاينة المجانية متاحة للدروس النصية والفيديو فقط', path: ['publicPreview'] },
  )
  .refine(
    (data) =>
      data.type !== LessonType.LIVE ||
      (data.kind === LessonKind.LESSON &&
        data.live !== undefined &&
        data.videoKey === undefined &&
        data.durationSeconds === undefined),
    {
      message: 'الدرس المباشر يحتاج بيانات الجلسة ولا يقبل حقول فيديو',
      path: ['live'],
    },
  )
  .refine((data) => data.type === LessonType.LIVE || data.live === undefined, {
    message: 'بيانات الجلسة المباشرة مسموحة للدروس المباشرة فقط',
    path: ['live'],
  })
  .refine(
    (data) =>
      data.kind !== LessonKind.ACTIVITY ||
      (data.videoKey === undefined && data.durationSeconds === undefined),
    { message: 'عنصر النشاط لا يقبل حقول الفيديو', path: ['kind'] },
  )
  .refine(
    (data) =>
      data.kind === LessonKind.ASSIGNMENT ||
      (data.instructions === undefined && data.dueAt === undefined),
    { message: 'حقول التسليم مسموحة للمهام فقط', path: ['kind'] },
  );

/** Content kind and delivery type are fixed at creation time. */
export const updateLessonSchema = lessonFields
  .partial()
  .omit({ kind: true, type: true, live: true })
  .extend({
    // `partial()` keeps the create default; PATCH must distinguish "absent"
    // from an explicit attempt to attach assignment-only submission settings.
    submissionType: z.nativeEnum(SubmissionType).optional(),
    content: z.string().max(50000).nullable().optional(),
  });

/** Text is always accepted; file uploads are optional and validated separately. */
export const createSubmissionSchema = z.object({
  text: z.string().max(50000).optional(),
});

export const gradeSubmissionSchema = z.object({
  points: z.number().int().min(0).max(1000),
  feedback: z.string().max(20000).optional(),
  status: z.nativeEnum(SubmissionStatus).default(SubmissionStatus.GRADED),
});

/**
 * A quiz question is either a legacy choice question or one reusable activity
 * definition. Activity fields are private to the server and only valid on QUIZ
 * items (enforced in the service).
 */
const questionShape = z.object({
  prompt: z.string().min(2).max(1000),
  options: z.array(z.string().min(1).max(500)).min(2).max(6).optional(),
  correctIndex: z.number().int().min(0).optional(),
  activityKind: z.enum(ACTIVITY_KINDS).optional(),
  activityConfig: activityConfigSchema.optional(),
  answerSpec: activityAnswerSpecSchema.optional(),
  points: z.number().int().positive().default(1),
  order: z.number().int().min(0).default(0),
});

const validateQuestion = (
  data: z.infer<typeof questionShape>,
  ctx: z.RefinementCtx,
  requireLegacy: boolean,
) => {
  const config = data.activityConfig;
  const spec = data.answerSpec;
  if (data.activityKind !== undefined && config && spec) {
    if (config.kind !== data.activityKind) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'نوع النشاط لا يطابق تعريفه',
        path: ['activityKind'],
      });
    }
    try {
      assertConfigSpecMatch(config, spec);
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: (error as Error).message,
        path: ['answerSpec'],
      });
    }
    return;
  }
  if (data.activityKind || config || spec) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'تعريف النشاط غير مكتمل',
      path: ['activityConfig'],
    });
    return;
  }
  if (requireLegacy && (data.options === undefined || data.correctIndex === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'السؤال يحتاج خيارات وإجابة صحيحة',
      path: ['options'],
    });
    return;
  }
  if (
    data.correctIndex !== undefined &&
    data.options !== undefined &&
    data.correctIndex >= data.options.length
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'رقم الإجابة الصحيحة خارج نطاق الخيارات',
      path: ['correctIndex'],
    });
  }
};

export const createQuestionSchema = questionShape.superRefine((data, ctx) =>
  validateQuestion(data, ctx, true),
);

/** Partial so omitted fields keep their current value; service merges before grading. */
export const updateQuestionSchema = questionShape
  .partial()
  .superRefine((data, ctx) => validateQuestion(data as z.infer<typeof questionShape>, ctx, false));

export const reorderModulesSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(500),
});

export const reorderLessonsSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(500),
});

/**
 * -1 means unanswered. The server still requires one entry per question and
 * checks every index against the frozen definition, never against client data.
 */
export const submitQuizSchema = z.object({
  /** Legacy choice index per question, or a full answer for an activity question. */
  answers: z
    .array(z.union([z.number().int().min(-1).max(999), activityAnswerSchema]))
    .max(200),
  /** Client-generated retry key, scoped by the server to student + lesson + mode. */
  idempotencyKey: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/, 'مفتاح محاولة غير صالح')
    .optional(),
  mode: z.nativeEnum(ExecutionMode).optional(),
  /** Optional run attribution, validated against the student's frozen membership. */
  courseRunId: z.string().uuid().optional(),
  startedAt: startedAtSchema.optional(),
});

/** Grading for open/non-auto-graded activity runs reuses assignment grade limits. */
export const gradeActivityRunSchema = gradeSubmissionSchema.omit({ status: true }).extend({
  status: z.nativeEnum(ActivityResultStatus).default(ActivityResultStatus.GRADED),
  /** The open question being graded; required for quiz attempts. */
  attemptId: z.string().uuid().optional(),
});

/** Shared paging query for list responses (courses, submissions, attachments). */
export const listQuerySchema = z.object(paginationQuery);

/** Catalog list query: paging plus an optional server-side category filter. */
export const listCoursesQuerySchema = z.object({
  ...paginationQuery,
  categoryId: z.string().uuid().optional(),
});

export const courseAccessRequestSchema = z.object({
  seats: z.number().int().min(1).max(100000).optional(),
  note: z.string().trim().max(500).optional(),
});

export const accessRequestQuerySchema = z.object({
  ...paginationQuery,
  status: z.nativeEnum(CourseAccessRequestStatus).optional(),
  schoolId: z.string().uuid().optional(),
});

/** Owners can only resolve a pending request; PENDING stays a server-owned state. */
export const resolveAccessRequestSchema = z.object({
  status: z.enum([CourseAccessRequestStatus.FULFILLED, CourseAccessRequestStatus.DISMISSED]),
});

export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type CreateModuleInput = z.infer<typeof createModuleSchema>;
export type CreateLessonInput = z.infer<typeof createLessonSchema>;
export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;
export type ReorderModulesInput = z.infer<typeof reorderModulesSchema>;
export type ReorderLessonsInput = z.infer<typeof reorderLessonsSchema>;
export type SubmitQuizInput = z.infer<typeof submitQuizSchema>;
export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;
export type GradeSubmissionInput = z.infer<typeof gradeSubmissionSchema>;
export type GradeActivityRunInput = z.infer<typeof gradeActivityRunSchema>;
export type CourseAccessRequestInput = z.infer<typeof courseAccessRequestSchema>;
export type ResolveAccessRequestInput = z.infer<typeof resolveAccessRequestSchema>;
