import { LiveDeliverySource, LiveSessionStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const liveDurationSchema = z.number().int().min(5).max(480);

export const createLiveSessionSchema = z.object({
  /** Only the platform owner may create a session for another school. */
  schoolId: z.string().uuid().optional(),
  courseId: z.string().uuid(),
  /** Optional training-run attribution; validated against the school and course. */
  courseRunId: z.string().uuid().optional(),
  instructorId: z.string().uuid(),
  scheduledAt: z.coerce.date(),
  /** Reserved duration in minutes; conflicts are checked against the full slot. */
  durationMinutes: liveDurationSchema.default(60),
  /** Derived from the school's liveDeliveryMode when omitted. */
  deliverySource: z.nativeEnum(LiveDeliverySource).optional(),
  /** Explicit per-session exception to the school's default delivery mode. */
  deliveryException: z.boolean().default(false),
  /** Schools allowed to watch a platform-delivered session. */
  visibleSchoolIds: z.array(z.string().uuid()).max(50).default([]),
  visibleToIndividuals: z.boolean().default(false),
});

export const updateLiveSessionSchema = z
  .object({
    scheduledAt: z.coerce.date().optional(),
    durationMinutes: liveDurationSchema.optional(),
    instructorId: z.string().uuid().optional(),
    deliverySource: z.nativeEnum(LiveDeliverySource).optional(),
    deliveryException: z.boolean().optional(),
    visibleSchoolIds: z.array(z.string().uuid()).max(50).optional(),
    visibleToIndividuals: z.boolean().optional(),
    courseRunId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'receive at least one field to update',
  });

export const cancelLiveSessionSchema = z
  .object({
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

export const bulkCreateLiveSessionsSchema = z.object({
  sessions: z.array(createLiveSessionSchema).min(1).max(50),
});

export const listLiveSessionsSchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  courseRunId: z.string().uuid().optional(),
  status: z.nativeEnum(LiveSessionStatus).optional(),
});

export const askQuestionSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});

export const listQuestionsSchema = z.object({
  after: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
});

export const moderateQuestionSchema = z
  .object({
    action: z.enum(['ANSWER', 'HIDE', 'REMOVE']),
    answer: z.string().trim().min(1).max(2000).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.action !== 'ANSWER' || Boolean(value.answer), {
    message: 'answer is required when answering a question',
    path: ['answer'],
  });

export const removeParticipantSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

/** A stable per-device value; the server combines it with session/user IDs. */
export const launchLiveActivitySchema = z.object({
  lessonId: z.string().uuid(),
  groupKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._:-]+$/, 'مجموعة غير صالحة')
    .optional(),
});

export const tokenRequestSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'deviceId may only contain letters, numbers, _ and -')
    .optional(),
});

/**
 * Service input keeps schema defaults optional but requires a real Date,
 * since `z.coerce.date()` accepts unknown values at the HTTP boundary only.
 */
export type CreateLiveSessionInput = Omit<
  z.input<typeof createLiveSessionSchema>,
  'scheduledAt'
> & { scheduledAt: Date };
export type UpdateLiveSessionInput = z.infer<typeof updateLiveSessionSchema>;
export type CancelLiveSessionInput = z.infer<typeof cancelLiveSessionSchema>;
export type BulkCreateLiveSessionsInput = { sessions: CreateLiveSessionInput[] };
export type ListLiveSessionsInput = z.infer<typeof listLiveSessionsSchema>;
export type AskQuestionInput = z.infer<typeof askQuestionSchema>;
export type ListQuestionsInput = z.infer<typeof listQuestionsSchema>;
export type ModerateQuestionInput = z.infer<typeof moderateQuestionSchema>;
export type RemoveParticipantInput = z.infer<typeof removeParticipantSchema>;
export type TokenRequestInput = z.infer<typeof tokenRequestSchema>;
export type LaunchLiveActivityInput = z.infer<typeof launchLiveActivitySchema>;
