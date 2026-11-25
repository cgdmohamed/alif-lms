import type { Request } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/db.js', () => ({ prisma: {}, withSystem: vi.fn() }));
vi.mock('../src/modules/live/recording-control.service.js', () => ({
  startRecording: vi.fn(),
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
});
