import type { Lesson, LessonAttachment } from '@prisma/client';
import { toPublicActivityConfig } from '../activities/activity-public.js';
import { LESSON_VIDEO_KEY_PATTERN } from './library.schemas.js';

export type PublicLessonAttachment = Pick<
  LessonAttachment,
  'id' | 'fileName' | 'mimeType' | 'sizeBytes' | 'createdAt'
>;

type AttachmentRow = PublicLessonAttachment;

/**
 * Only external http(s) URLs and locally uploaded video keys are playable.
 * Recording storage keys stay internal and are resolved through /live/playback.
 */
export function resolvePublicLessonVideoUrl(videoKey?: string | null): string | null {
  if (!videoKey) return null;
  if (/^https?:\/\//i.test(videoKey)) return videoKey;
  if (!LESSON_VIDEO_KEY_PATTERN.test(videoKey)) return null;
  return `/media/${encodeURIComponent(videoKey)}`;
}

export function toPublicAttachment(attachment: AttachmentRow): PublicLessonAttachment {
  return {
    id: attachment.id,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    createdAt: attachment.createdAt,
  };
}

/** Strips raw storage keys from every lesson response. */
export function toPublicLesson<T extends Lesson & { attachments?: AttachmentRow[] }>(
  lesson: T,
): Omit<T, 'videoKey' | 'attachments' | 'answerSpec' | 'activityConfig'> & {
  activityConfig: Lesson['activityConfig'];
  videoUrl: string | null;
  attachments: PublicLessonAttachment[];
} {
  const { videoKey, attachments, answerSpec, activityConfig, ...rest } = lesson;
  return {
    ...rest,
    activityConfig: toPublicActivityConfig(activityConfig, answerSpec),
    videoUrl: resolvePublicLessonVideoUrl(videoKey),
    attachments: (attachments ?? []).map(toPublicAttachment),
  };
}
