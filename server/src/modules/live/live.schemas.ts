import { LiveDeliverySource, LiveSessionStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

export const createLiveSessionSchema = z.object({
  /** Only the platform owner may create a session for another school. */
  schoolId: z.string().uuid().optional(),
  courseId: z.string().uuid(),
  /** Optional training-run attribution; validated against the school and course. */
  courseRunId: z.string().uuid().optional(),
  instructorId: z.string().uuid(),
  scheduledAt: z.coerce.date(),
  /** Derived from the school's liveDeliveryMode when omitted. */
  deliverySource: z.nativeEnum(LiveDeliverySource).optional(),
  /** Explicit per-session exception to the school's default delivery mode. */
  deliveryException: z.boolean().default(false),
  /** Schools allowed to watch a platform-delivered session. */
  visibleSchoolIds: z.array(z.string().uuid()).max(50).default([]),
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

export type CreateLiveSessionInput = z.infer<typeof createLiveSessionSchema>;
export type ListLiveSessionsInput = z.infer<typeof listLiveSessionsSchema>;
export type AskQuestionInput = z.infer<typeof askQuestionSchema>;
export type ListQuestionsInput = z.infer<typeof listQuestionsSchema>;
export type ModerateQuestionInput = z.infer<typeof moderateQuestionSchema>;
export type RemoveParticipantInput = z.infer<typeof removeParticipantSchema>;
export type TokenRequestInput = z.infer<typeof tokenRequestSchema>;
export type LaunchLiveActivityInput = z.infer<typeof launchLiveActivitySchema>;
