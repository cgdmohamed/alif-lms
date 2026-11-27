import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/env.js';
import {
  isRecordingWithinRetention,
  presignRecordingUrl,
  recordingRetentionCutoff,
  recordingRetentionExpiry,
  s3PresigningConfigured,
  signPlaybackUrl,
  stableSignedPlaybackUrl,
  verifyPlaybackSignature,
} from '../src/modules/live/live-playback.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);

const original = {
  signingSecret: env.LIVE_PLAYBACK_SIGNING_SECRET,
  ttl: env.LIVE_PLAYBACK_URL_TTL_SECONDS,
  retentionDays: env.LIVE_RECORDING_RETENTION_DAYS,
  accessKey: env.EGRESS_S3_ACCESS_KEY,
  secretKey: env.EGRESS_S3_SECRET_ACCESS_KEY,
  bucket: env.EGRESS_S3_BUCKET,
  region: env.EGRESS_S3_REGION,
  endpoint: env.EGRESS_S3_ENDPOINT,
};

beforeEach(() => {
  env.LIVE_PLAYBACK_SIGNING_SECRET = 'playback-signing-secret-for-tests';
  env.LIVE_PLAYBACK_URL_TTL_SECONDS = 3600;
  env.LIVE_RECORDING_RETENTION_DAYS = 30;
  env.EGRESS_S3_ACCESS_KEY = undefined;
  env.EGRESS_S3_SECRET_ACCESS_KEY = undefined;
  env.EGRESS_S3_BUCKET = 'test-recordings';
  env.EGRESS_S3_REGION = 'us-east-1';
  env.EGRESS_S3_ENDPOINT = undefined;
});

afterEach(() => {
  env.LIVE_PLAYBACK_SIGNING_SECRET = original.signingSecret;
  env.LIVE_PLAYBACK_URL_TTL_SECONDS = original.ttl;
  env.LIVE_RECORDING_RETENTION_DAYS = original.retentionDays;
  env.EGRESS_S3_ACCESS_KEY = original.accessKey;
  env.EGRESS_S3_SECRET_ACCESS_KEY = original.secretKey;
  env.EGRESS_S3_BUCKET = original.bucket;
  env.EGRESS_S3_REGION = original.region;
  env.EGRESS_S3_ENDPOINT = original.endpoint;
});

describe('signed playback URLs', () => {
  it('adds a short-lived signature that verifies for the same scope', () => {
    const url = signPlaybackUrl(
      'https://cdn.example.invalid/recordings/key.mp4?variant=high',
      NOW,
    );
    const parsed = new URL(url);

    expect(parsed.searchParams.get('expires')).toBe(String(Math.floor(NOW / 1000) + 3600));
    expect(parsed.searchParams.get('signature')).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyPlaybackSignature(url, NOW)).toBe(true);
  });

  it('rejects a URL changed after signing', () => {
    const url = signPlaybackUrl('https://cdn.example.invalid/live/room.m3u8', NOW);
    const tampered = new URL(url);
    tampered.searchParams.set('variant', 'low');

    expect(verifyPlaybackSignature(url, NOW)).toBe(true);
    expect(verifyPlaybackSignature(tampered.toString(), NOW)).toBe(false);
  });

  it('rejects an expired or malformed signature', () => {
    const url = signPlaybackUrl('https://cdn.example.invalid/live/room.m3u8', NOW);
    const expiredAt = NOW + (3600 + 1) * 1000;

    expect(verifyPlaybackSignature(url, expiredAt)).toBe(false);
    expect(
      verifyPlaybackSignature(
        'https://cdn.example.invalid/live/room.m3u8?expires=abc&signature=x',
        NOW,
      ),
    ).toBe(false);
  });

  it('reuses one signed URL for repeated reads of the same source', () => {
    const source = 'https://cdn.example.invalid/live/stable-room.m3u8';

    expect(stableSignedPlaybackUrl(source)).toBe(stableSignedPlaybackUrl(source));
  });

  it('replaces the cached URL when retry explicitly requests a refresh', () => {
    const source = 'https://cdn.example.invalid/live/retry-room.m3u8';
    const first = stableSignedPlaybackUrl(source, NOW);
    const refreshed = stableSignedPlaybackUrl(source, NOW + 60_000, true);

    expect(refreshed).not.toBe(first);
    expect(stableSignedPlaybackUrl(source, NOW + 120_000)).toBe(refreshed);
  });
});

describe('S3 presigned playback URLs', () => {
  it('is disabled until read credentials and a real bucket are configured', async () => {
    expect(s3PresigningConfigured()).toBe(false);
    await expect(presignRecordingUrl('live-recordings/session/clip.mp4')).resolves.toBeNull();

    env.EGRESS_S3_ACCESS_KEY = 'test-access-key';
    expect(s3PresigningConfigured()).toBe(false);
    env.EGRESS_S3_SECRET_ACCESS_KEY = 'test-secret-key';
    expect(s3PresigningConfigured()).toBe(true);
  });

  it('signs a short-lived GET for the stored recording key', async () => {
    env.EGRESS_S3_ACCESS_KEY = 'test-access-key';
    env.EGRESS_S3_SECRET_ACCESS_KEY = 'test-secret-key';
    const key = 'live-recordings/session/clip.mp4';

    const url = new URL((await presignRecordingUrl(key))!);

    expect(url.hostname).toContain('test-recordings');
    expect(url.pathname).toContain(`/${key}`);
    expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
    expect(url.search).not.toContain('test-secret-key');
  });

  it('uses path-style addressing for S3-compatible endpoints', async () => {
    env.EGRESS_S3_ACCESS_KEY = 'test-access-key';
    env.EGRESS_S3_SECRET_ACCESS_KEY = 'test-secret-key';
    env.EGRESS_S3_ENDPOINT = 'https://s3.example.invalid';

    const url = new URL((await presignRecordingUrl('live-recordings/clip.mp4'))!);

    expect(url.origin).toBe('https://s3.example.invalid');
    expect(url.pathname).toContain('/test-recordings/live-recordings/clip.mp4');
  });

  it('keeps the same presigned URL until it is close to expiry', async () => {
    env.EGRESS_S3_ACCESS_KEY = 'test-access-key';
    env.EGRESS_S3_SECRET_ACCESS_KEY = 'test-secret-key';
    env.EGRESS_S3_ENDPOINT = undefined;
    const key = 'live-recordings/session/stable-clip.mp4';

    const first = await presignRecordingUrl(key);
    const second = await presignRecordingUrl(key);

    expect(first).toBeTruthy();
    expect(second).toBe(first);
  });
});

describe('recording retention helpers', () => {
  it('uses the configured retention window from both directions', () => {
    expect(recordingRetentionCutoff(NOW).getTime()).toBe(NOW - 30 * DAY_MS);
    expect(recordingRetentionExpiry(NOW).getTime()).toBe(NOW + 30 * DAY_MS);
  });

  it('allows recordings inside the window and blocks older ones', () => {
    expect(isRecordingWithinRetention(new Date(NOW - 29 * DAY_MS), NOW)).toBe(true);
    expect(isRecordingWithinRetention(new Date(NOW - 31 * DAY_MS), NOW)).toBe(false);
    expect(isRecordingWithinRetention('not-a-date', NOW)).toBe(false);
  });
});
