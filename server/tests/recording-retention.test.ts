import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ withSystem: vi.fn() }));

vi.mock('../src/db.js', () => ({ withSystem: mocks.withSystem }));

import { env } from '../src/env.js';
import { cleanupExpiredRecordings } from '../src/modules/live/recording-retention.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const daysAgo = (days: number) => new Date(NOW - days * DAY_MS);

const rows = [
  {
    id: 'expired-ended',
    recordingKey: 'live-recordings/expired-ended.mp4',
    scheduledAt: daysAgo(100),
    startedAt: daysAgo(60),
    endedAt: daysAgo(40),
  },
  {
    id: 'expired-started',
    recordingKey: 'live-recordings/expired-started.mp4',
    scheduledAt: daysAgo(100),
    startedAt: daysAgo(31),
    endedAt: null,
  },
  {
    id: 'fresh-ended',
    recordingKey: 'live-recordings/fresh-ended.mp4',
    scheduledAt: daysAgo(100),
    startedAt: daysAgo(50),
    endedAt: daysAgo(5),
  },
  {
    id: 'fresh-started',
    recordingKey: 'live-recordings/fresh-started.mp4',
    scheduledAt: daysAgo(100),
    startedAt: daysAgo(10),
    endedAt: null,
  },
  {
    id: 'boundary',
    recordingKey: 'live-recordings/boundary.mp4',
    scheduledAt: daysAgo(100),
    startedAt: daysAgo(31),
    endedAt: daysAgo(30),
  },
];

const tx = {
  liveSession: { findMany: vi.fn(), updateMany: vi.fn() },
  lesson: { updateMany: vi.fn() },
};

const originalRetention = env.LIVE_RECORDING_RETENTION_DAYS;

afterAll(() => {
  env.LIVE_RECORDING_RETENTION_DAYS = originalRetention;
});

beforeEach(() => {
  env.LIVE_RECORDING_RETENTION_DAYS = 30;
  tx.liveSession.findMany.mockReset().mockResolvedValue(rows);
  tx.liveSession.updateMany.mockReset().mockResolvedValue({ count: 2 });
  tx.lesson.updateMany.mockReset().mockResolvedValue({ count: 2 });
  mocks.withSystem.mockReset().mockImplementation((fn: (tx: typeof tx) => Promise<unknown>) => fn(tx));
});

describe('recording retention cleanup', () => {
  it('clears only recordings past the retention window', async () => {
    const count = await cleanupExpiredRecordings(NOW);

    expect(count).toBe(2);
    expect(tx.liveSession.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['expired-ended', 'expired-started'] } },
      data: { recordingKey: null },
    });
    expect(tx.lesson.updateMany).toHaveBeenCalledWith({
      where: { liveSessionId: { in: ['expired-ended', 'expired-started'] }, type: 'LIVE_RECORDING' },
      data: { videoKey: null },
    });
  });

  it('does no writes when nothing has expired', async () => {
    tx.liveSession.findMany.mockResolvedValue([rows[2]]);

    expect(await cleanupExpiredRecordings(NOW)).toBe(0);
    expect(tx.liveSession.updateMany).not.toHaveBeenCalled();
    expect(tx.lesson.updateMany).not.toHaveBeenCalled();
  });

  it('honors a shortened retention setting', async () => {
    env.LIVE_RECORDING_RETENTION_DAYS = 3;

    expect(await cleanupExpiredRecordings(NOW)).toBe(5);
  });
});
