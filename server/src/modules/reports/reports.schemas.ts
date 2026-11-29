import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

/** Ten read-only report kinds defined by R49–R58; dashboards are the R59 UI. */
export const REPORT_KINDS = [
  'students',
  'schools',
  'classes',
  'courses',
  'instructors',
  'sessions',
  'activities',
  'groups',
  'financial',
  'licensing',
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

export const reportParamsSchema = z
  .object({ kind: z.enum(REPORT_KINDS) })
  .strict();

/**
 * One common filter set for every report. Each report applies only the filters
 * that are meaningful for its records; unknown query keys are rejected.
 */
export const reportQuerySchema = z
  .object({
    ...paginationQuery,
    schoolId: z.string().uuid().optional(),
    classGroupId: z.string().uuid().optional(),
    courseRunId: z.string().uuid().optional(),
    courseId: z.string().uuid().optional(),
    instructorId: z.string().uuid().optional(),
    studentId: z.string().uuid().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict();

export type ReportQuery = z.infer<typeof reportQuerySchema>;
