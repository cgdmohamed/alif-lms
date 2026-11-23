import { LiveDeliverySource, LiveSessionStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

export const createLiveSessionSchema = z.object({
  /** Only the platform owner may create a session for another school. */
  schoolId: z.string().uuid().optional(),
  courseId: z.string().uuid(),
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
  status: z.nativeEnum(LiveSessionStatus).optional(),
});

export const recordingCallbackSchema = z
  .object({
    eventType: z.string().optional(),
    channelName: z.string().optional(),
    sid: z.string().optional(),
    uid: z.string().optional(),
    code: z.number().optional(),
    fileList: z
      .array(z.object({ filename: z.string().optional() }).passthrough())
      .optional(),
    serverResponse: z.number().optional(),
  })
  .passthrough();

export type CreateLiveSessionInput = z.infer<typeof createLiveSessionSchema>;
export type ListLiveSessionsInput = z.infer<typeof listLiveSessionsSchema>;
export type RecordingCallbackPayload = z.infer<typeof recordingCallbackSchema>;
