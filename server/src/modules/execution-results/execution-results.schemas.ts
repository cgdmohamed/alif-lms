import {
  ActivityResultStatus,
  AssessmentPhase,
  ExecutionMode,
} from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const scopeFilters = {
  schoolId: z.string().uuid().optional(),
  courseRunId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  /** Frozen run-membership provenance, not a live class relation. */
  classGroupId: z.string().uuid().optional(),
  period: z.string().trim().max(50).optional(),
  studentId: z.string().uuid().optional(),
};

const completedBetween = {
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};

export const executionResultsQuerySchema = z
  .object({
    ...paginationQuery,
    ...scopeFilters,
    phase: z.nativeEnum(AssessmentPhase).optional(),
    mode: z.nativeEnum(ExecutionMode).optional(),
    resultStatus: z.nativeEnum(ActivityResultStatus).optional(),
    ...completedBetween,
  })
  .strict();

export const prePostQuerySchema = z
  .object({
    ...scopeFilters,
    ...completedBetween,
  })
  .strict();

export type ExecutionResultsQuery = z.infer<typeof executionResultsQuerySchema>;
export type PrePostQuery = z.infer<typeof prePostQuerySchema>;
