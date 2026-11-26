import { withSystem } from '../../db.js';
import { recordingRetentionCutoff } from './live-playback.service.js';

type RecordingSessionRow = {
  id: string;
  scheduledAt: Date;
  startedAt: Date | null;
  endedAt: Date | null;
};

/** The recording's own lifecycle, not the original schedule, drives retention. */
function recordingTime(row: RecordingSessionRow): Date {
  return row.endedAt ?? row.startedAt ?? row.scheduledAt;
}

/**
 * Drops database references to recordings past the retention window. The S3
 * lifecycle policy deletes the objects; this keeps playback and course content
 * from pointing at files that no longer exist. Idempotent and best-effort.
 */
export function cleanupExpiredRecordings(now = Date.now()): Promise<number> {
  const cutoff = recordingRetentionCutoff(now);
  return withSystem(async (tx) => {
    const rows = await tx.liveSession.findMany({
      where: { recordingKey: { not: null } },
      select: {
        id: true,
        scheduledAt: true,
        startedAt: true,
        endedAt: true,
      },
    });
    const expiredIds = rows
      .filter((row) => recordingTime(row).getTime() < cutoff.getTime())
      .map((row) => row.id);
    if (expiredIds.length === 0) return 0;

    await tx.liveSession.updateMany({
      where: { id: { in: expiredIds } },
      data: { recordingKey: null },
    });
    await tx.lesson.updateMany({
      where: { liveSessionId: { in: expiredIds }, type: 'LIVE_RECORDING' },
      data: { videoKey: null },
    });
    return expiredIds.length;
  });
}
