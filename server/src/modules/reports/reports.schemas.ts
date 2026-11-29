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

/** Keep the raw input shape so the service can tell a date-only `to` from a timestamp. */
const dateInputSchema = z.union([
  z.date(),
  z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date'),
]);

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
    from: dateInputSchema.optional(),
    to: dateInputSchema.optional(),
  })
  .strict();

export type ReportQuery = z.infer<typeof reportQuerySchema>;
