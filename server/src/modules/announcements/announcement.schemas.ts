import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const globalRoles = [
  'PLATFORM_OWNER',
  'PLATFORM_INSTRUCTOR',
  'PLATFORM_OPERATIONS',
  'PLATFORM_CONTENT_MANAGER',
  'PLATFORM_FINANCE',
] as const;

const schoolRoles = ['SCHOOL_ADMIN', 'SCHOOL_TEACHER', 'STUDENT'] as const;

const audienceShape = {
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(5000).optional(),
  audience: z.enum([
    'PLATFORM_ALL',
    'PLATFORM_ROLE',
    'SCHOOL_ALL',
    'SCHOOL_ROLE',
    'CLASS_GROUP',
    'COURSE_RUN',
  ]),
  schoolId: z.string().uuid().optional(),
  platformRole: z.enum(globalRoles).optional(),
  schoolRole: z.enum(schoolRoles).optional(),
  classGroupId: z.string().uuid().optional(),
  courseRunId: z.string().uuid().optional(),
  scheduledAt: z.coerce.date().optional(),
};

type AudienceValues = {
  audience:
    | 'PLATFORM_ALL'
    | 'PLATFORM_ROLE'
    | 'SCHOOL_ALL'
    | 'SCHOOL_ROLE'
    | 'CLASS_GROUP'
    | 'COURSE_RUN';
  schoolId?: string;
  platformRole?: (typeof globalRoles)[number];
  schoolRole?: (typeof schoolRoles)[number];
  classGroupId?: string;
  courseRunId?: string;
};

function withAudienceRules<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return schema.superRefine((raw, ctx) => {
    const value = raw as AudienceValues;
    const issue = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: ['audience'] });

    if (value.audience === 'PLATFORM_ALL' || value.audience === 'PLATFORM_ROLE') {
      if (value.schoolId || value.schoolRole || value.classGroupId || value.courseRunId) {
        issue('الجمهور العام للمنصة لا يقبل مدرسة أو دوراً مدرسياً أو صفاً');
      }
      if (value.audience === 'PLATFORM_ROLE' && !value.platformRole) {
        issue('اختر دور المنصة عند اختيار جمهور حسب الدور');
      }
      if (value.audience === 'PLATFORM_ALL' && value.platformRole) {
        issue('جمهور المنصة الكامل لا يقبل دوراً');
      }
    }
    if (
      value.audience === 'SCHOOL_ALL' ||
      value.audience === 'SCHOOL_ROLE' ||
      value.audience === 'CLASS_GROUP' ||
      value.audience === 'COURSE_RUN'
    ) {
      if (!value.schoolId) issue('حدد المدرسة لهذا الجمهور');
      if (value.platformRole) issue('دور المنصة غير مسموح في جمهور مدرسي');
    }
    if (value.audience === 'SCHOOL_ROLE' && !value.schoolRole) {
      issue('اختر دور المدرسة عند اختيار جمهور حسب الدور');
    }
    if (value.audience !== 'SCHOOL_ROLE' && value.schoolRole) {
      issue('دور المدرسة مسموح فقط مع جمهور حسب الدور المدرسي');
    }
    if (value.audience === 'CLASS_GROUP' && !value.classGroupId) {
      issue('اختر الصف');
    }
    if (value.audience !== 'CLASS_GROUP' && value.classGroupId) {
      issue('الصف مسموح فقط مع جمهور الصف');
    }
    if (value.audience === 'COURSE_RUN' && !value.courseRunId) {
      issue('اختر المجموعة التدريبية');
    }
    if (value.audience !== 'COURSE_RUN' && value.courseRunId) {
      issue('المجموعة التدريبية مسموحة فقط مع جمهور المجموعة');
    }
  });
}

/** One shape for preview, create and edit; delivered snapshots are never edited. */
export const announcementAudienceSchema = withAudienceRules(z.object(audienceShape));

export const createAnnouncementSchema = withAudienceRules(
  z.object({
    ...audienceShape,
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(5000),
  }),
);

/** A scheduled announcement is edited as a full replacement before it is sent. */
export const updateAnnouncementSchema = createAnnouncementSchema;

export const announcementIdSchema = z.object({
  id: z.string().uuid(),
});

export const announcementListQuerySchema = z.object({
  schoolId: z.string().uuid().optional(),
  status: z.enum(['SCHEDULED', 'SENDING', 'SENT', 'CANCELLED']).optional(),
  ...paginationQuery,
});

export type AnnouncementAudienceInput = z.infer<typeof announcementAudienceSchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type AnnouncementListQuery = z.infer<typeof announcementListQuerySchema>;
