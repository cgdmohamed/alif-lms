import type { Request } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Keep this test pure: the route module imports DB/service code, but no query or
// outbound request should ever run here.
vi.mock('../src/db.js', () => ({ prisma: {}, withSystem: vi.fn() }));
vi.mock('../src/modules/live/recording-control.service.js', () => ({
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
  queryRecording: vi.fn(),
}));

import { envSchema } from '../src/env.js';
import { callbackUrlFor } from '../src/modules/live/recording-control.routes.js';

function fakeRequest(
  options: { host?: string; protocol?: string; baseUrl?: string } = {},
): Request {
  const { host = 'api.alif.test', protocol = 'https', baseUrl = '/live' } = options;
  return {
    protocol,
    baseUrl,
    get: (header: string) => (header.toLowerCase() === 'host' ? host : undefined),
  } as unknown as Request;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('callbackUrlFor', () => {
  it('derives the callback from host, protocol and baseUrl when no override is set', () => {
    expect(callbackUrlFor(fakeRequest())).toBe('https://api.alif.test/live/recordings/callback');
  });

  it('uses the request protocol and baseUrl verbatim', () => {
    expect(callbackUrlFor(fakeRequest({ protocol: 'http', baseUrl: '/api/v1' }))).toBe(
      'http://api.alif.test/api/v1/recordings/callback',
    );
  });

  it('prefers an explicit override over the request-derived URL', () => {
    const override = 'https://callbacks.example.invalid/agora/recordings/callback';
    expect(callbackUrlFor(fakeRequest(), override)).toBe(override);
    expect(callbackUrlFor(fakeRequest({ host: 'not a host!' }), override)).toBe(override);
  });

  it('returns undefined for an invalid host when no override is present', () => {
    expect(callbackUrlFor(fakeRequest({ host: 'not a host!/path' }))).toBeUndefined();
    expect(callbackUrlFor(fakeRequest({ host: '' }))).toBeUndefined();
  });

  it('treats a blank override as unset', () => {
    expect(callbackUrlFor(fakeRequest(), '   ')).toBe(
      'https://api.alif.test/live/recordings/callback',
    );
  });
});

describe('AGORA_RECORDING_CALLBACK_URL env schema', () => {
  it('accepts a valid https URL', () => {
    const url = 'https://api.example.invalid/live/recordings/callback';
    const parsed = envSchema.parse({
      ...process.env,
      AGORA_RECORDING_CALLBACK_URL: url,
    });
    expect(parsed.AGORA_RECORDING_CALLBACK_URL).toBe(url);
  });

  it('rejects a malformed URL', () => {
    expect(() =>
      envSchema.parse({ ...process.env, AGORA_RECORDING_CALLBACK_URL: 'not-a-url' }),
    ).toThrow();
  });

  it('rejects non-http(s) URLs', () => {
    expect(() =>
      envSchema.parse({ ...process.env, AGORA_RECORDING_CALLBACK_URL: 'ftp://example.invalid/cb' }),
    ).toThrow();
  });

  it('requires https when NODE_ENV is production', () => {
    expect(() =>
      envSchema.parse({
        ...process.env,
        NODE_ENV: 'production',
        AGORA_RECORDING_CALLBACK_URL: 'http://api.example.invalid/live/recordings/callback',
      }),
    ).toThrow(/https/);
  });

  it('remains optional when unset', () => {
    const parsed = envSchema.parse({
      ...process.env,
      AGORA_RECORDING_CALLBACK_URL: undefined,
    });
    expect(parsed.AGORA_RECORDING_CALLBACK_URL).toBeUndefined();
  });
});
