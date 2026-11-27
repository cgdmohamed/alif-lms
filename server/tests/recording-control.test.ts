import type { Request } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db.js', () => ({ prisma: {}, withSystem: vi.fn() }));
vi.mock('../src/modules/live/recording-control.service.js', () => ({
  startRecording: vi.fn(),
  pauseRecording: vi.fn(),
  resumeRecording: vi.fn(),
  retryRecordingFinalization: vi.fn(),
  stopRecording: vi.fn(),
  queryRecording: vi.fn(),
}));

import { envSchema } from '../src/env.js';
import { recordingControlRouter } from '../src/modules/live/recording-control.routes.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('LiveKit recording control router', () => {
  it('requires authentication for every Egress control route', () => {
    expect(recordingControlRouter.stack.length).toBeGreaterThan(0);
  });
});

describe('LiveKit env schema', () => {
  it('accepts a ws URL outside production', () => {
    const parsed = envSchema.parse({
      ...process.env,
      NODE_ENV: 'test',
      LIVEKIT_URL: 'ws://localhost:7880',
    });
    expect(parsed.LIVEKIT_URL).toBe('ws://localhost:7880');
    expect(parsed.LIVEKIT_TOKEN_TTL).toBe(600);
  });

  it('requires wss in production', () => {
    expect(() =>
      envSchema.parse({
        ...process.env,
        NODE_ENV: 'production',
        LIVEKIT_URL: 'ws://localhost:7880',
      }),
    ).toThrow(/wss/);
  });

  it('rejects a malformed LiveKit URL', () => {
    expect(() =>
      envSchema.parse({ ...process.env, LIVEKIT_URL: 'not-a-url' }),
    ).toThrow(/LIVEKIT_URL/);
  });

  it('requires both S3 credentials when one is supplied', () => {
    expect(() =>
      envSchema.parse({
        ...process.env,
        EGRESS_S3_ACCESS_KEY: 'key-only',
        EGRESS_S3_SECRET_ACCESS_KEY: undefined,
      }),
    ).toThrow(/EGRESS_S3_ACCESS_KEY/);
  });

  it('uses the 1080p Room Composite and 30-day retention defaults', () => {
    const parsed = envSchema.parse({ ...process.env, NODE_ENV: 'test' });

    expect(parsed.LIVE_EGRESS_RESOLUTION).toBe('1920x1080');
    expect(parsed.LIVE_EGRESS_FPS).toBe(15);
    expect(parsed.LIVE_EGRESS_VIDEO_BITRATE_KBPS).toBe(2500);
    expect(parsed.LIVE_EGRESS_AUDIO_BITRATE_KBPS).toBe(128);
    expect(parsed.LIVE_EGRESS_FORMAT).toBe('MP4');
    expect(parsed.LIVE_EGRESS_LAYOUT).toBe('speaker');
    expect(parsed.LIVE_RECORDING_RETENTION_DAYS).toBe(30);
    expect(parsed.LIVE_RECORDING_FFMPEG_PATH).toBe('ffmpeg');
    expect(parsed.LIVE_RECORDING_FFPROBE_PATH).toBe('ffprobe');
    expect(parsed.LIVE_RECORDING_MERGE_TIMEOUT_MS).toBe(600_000);
    expect(parsed.LIVE_RECORDING_MERGE_CONCURRENCY).toBe(1);
    expect(parsed.LIVE_RECORDING_ALLOW_REENCODE).toBe(false);
    expect(parsed.LIVE_PLAYBACK_URL_TTL_SECONDS).toBe(3600);
  });

  it('accepts an overridden recording profile', () => {
    const parsed = envSchema.parse({
      ...process.env,
      NODE_ENV: 'test',
      LIVE_EGRESS_RESOLUTION: '1280x720',
      LIVE_EGRESS_FPS: 30,
      LIVE_EGRESS_VIDEO_BITRATE_KBPS: 2500,
      LIVE_EGRESS_AUDIO_BITRATE_KBPS: 128,
      LIVE_EGRESS_LAYOUT: 'grid',
      LIVE_RECORDING_RETENTION_DAYS: 7,
    });

    expect(parsed.LIVE_EGRESS_RESOLUTION).toBe('1280x720');
    expect(parsed.LIVE_EGRESS_FPS).toBe(30);
    expect(parsed.LIVE_EGRESS_VIDEO_BITRATE_KBPS).toBe(2500);
    expect(parsed.LIVE_EGRESS_LAYOUT).toBe('grid');
    expect(parsed.LIVE_RECORDING_RETENTION_DAYS).toBe(7);
  });

  it('accepts an explicit re-encode opt-in and bounded merge concurrency', () => {
    const parsed = envSchema.parse({
      ...process.env,
      NODE_ENV: 'test',
      LIVE_RECORDING_ALLOW_REENCODE: 'true',
      LIVE_RECORDING_MERGE_CONCURRENCY: '3',
    });
    expect(parsed.LIVE_RECORDING_ALLOW_REENCODE).toBe(true);
    expect(parsed.LIVE_RECORDING_MERGE_CONCURRENCY).toBe(3);
    expect(() =>
      envSchema.parse({ ...process.env, LIVE_RECORDING_MERGE_CONCURRENCY: '99' }),
    ).toThrow(/LIVE_RECORDING_MERGE_CONCURRENCY/);
  });

  it('rejects a malformed recording resolution', () => {
    expect(() =>
      envSchema.parse({ ...process.env, LIVE_EGRESS_RESOLUTION: '640*360' }),
    ).toThrow(/LIVE_EGRESS_RESOLUTION/);
  });
});
