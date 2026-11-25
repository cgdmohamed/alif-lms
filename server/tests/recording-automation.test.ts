import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  withSystem: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  prisma: {},
  withSystem: mocks.withSystem,
}));

type FakeSession = {
  id: string;
  instructorId: string;
  schoolId: string;
  agoraChannel: string;
  status: string;
};

let session: FakeSession;
let controlRow: { payload: unknown } | null;
let auditActions: string[];

const fakeTx = {
  liveSession: {
    findUnique: async () => session,
  },
  liveRecordingEvent: {
    findUnique: async () => controlRow,
    upsert: async (args: { update: { payload: unknown } }) => {
      controlRow = { payload: args.update.payload };
      return controlRow;
    },
  },
  auditLog: {
    create: async (args: { data: { action: string } }) => {
      auditActions.push(args.data.action);
      return args;
    },
  },
};

function okResponse(data: unknown): Response {
  return { ok: true, status: 200, text: async () => JSON.stringify(data) } as unknown as Response;
}

function failResponse(status: number, body: unknown): Response {
  return { ok: false, status, text: async () => JSON.stringify(body) } as unknown as Response;
}

/** Re-import after env stubs so the env module picks up the test values. */
async function loadService() {
  vi.resetModules();
  mocks.withSystem.mockImplementation(async (fn: (tx: typeof fakeTx) => unknown) => fn(fakeTx));
  return import('../src/modules/live/recording-control.service.js');
}

function activeControlRow() {
  controlRow = {
    payload: {
      resourceId: 'resource-1',
      sid: 'sid-1',
      startedAt: new Date().toISOString(),
    },
  };
}

beforeEach(() => {
  session = {
    id: 'session-1',
    instructorId: 'instructor-1',
    schoolId: 'school-1',
    agoraChannel: 'alif-test-channel',
    status: 'LIVE',
  };
  controlRow = null;
  auditActions = [];
  mocks.fetch.mockReset();
  vi.stubGlobal('fetch', mocks.fetch);
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('AGORA_APP_ID', 'a'.repeat(32));
  vi.stubEnv('AGORA_APP_CERTIFICATE', 'b'.repeat(32));
  vi.stubEnv('AGORA_RECORDING_CUSTOMER_ID', 'customer');
  vi.stubEnv('AGORA_RECORDING_CUSTOMER_SECRET', 'secret');
  vi.stubEnv(
    'AGORA_RECORDING_STORAGE_CONFIG',
    '{"vendor":0,"region":0,"bucket":"bucket","accessKey":"key","secretKey":"secret"}',
  );
  vi.stubEnv(
    'AGORA_RECORDING_CALLBACK_URL',
    'https://callbacks.example.invalid/live/recordings/callback',
  );
  vi.stubEnv('AGORA_RECORDING_SERVICE_REGION', '');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('autoStartRecording', () => {
  it('starts once and reports already_active on a repeated call', async () => {
    mocks.fetch.mockImplementation(async (url: string) => {
      const path = String(url);
      if (path.endsWith('/acquire')) return okResponse({ resourceId: 'resource-1' });
      if (path.endsWith('/start')) return okResponse({ sid: 'sid-1' });
      return okResponse({});
    });
    const { autoStartRecording } = await loadService();
    const callbackUrl = 'https://callbacks.example.invalid/cb';

    expect((await autoStartRecording(session.id, callbackUrl)).status).toBe('started');
    expect((await autoStartRecording(session.id, callbackUrl)).status).toBe('already_active');

    const acquires = mocks.fetch.mock.calls.filter(([url]) => String(url).endsWith('/acquire'));
    expect(acquires).toHaveLength(1);
    expect(String(acquires[0]?.[0])).toMatch(/^https:\/\/api\.agora\.io\/v1\/apps\//);
    const acquireBody = JSON.parse(String((acquires[0]?.[1] as { body?: unknown } | undefined)?.body));
    expect(acquireBody.clientRequest).not.toHaveProperty('region');
    expect(acquireBody.clientRequest.scene).toBe(0);
    expect(acquireBody.clientRequest.startParameter).toBeDefined();
    expect(acquireBody.clientRequest.startParameter.recordingConfig.channelType).toBe(1);
    expect(acquireBody.clientRequest.startParameter.recordingConfig.videoStreamType).toBe(0);
    expect(acquireBody.clientRequest.startParameter.recordingFileConfig).toEqual({
      avFileType: ['hls', 'mp4'],
    });

    const startCall = mocks.fetch.mock.calls.find(([url]) => String(url).endsWith('/start'));
    const startBody = JSON.parse(String((startCall?.[1] as { body?: unknown } | undefined)?.body));
    expect(startBody.clientRequest.token).toBe(
      acquireBody.clientRequest.startParameter.token,
    );
    expect(startBody.clientRequest.storageConfig).toEqual(
      acquireBody.clientRequest.startParameter.storageConfig,
    );
    expect(startBody.clientRequest.recordingConfig).toEqual(
      acquireBody.clientRequest.startParameter.recordingConfig,
    );
    expect(startBody.clientRequest.recordingFileConfig).toEqual(
      acquireBody.clientRequest.startParameter.recordingFileConfig,
    );
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_START');
  });

  it('sends the configured Agora service region on acquire', async () => {
    vi.stubEnv('AGORA_RECORDING_SERVICE_REGION', 'EU');
    mocks.fetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/acquire')) return okResponse({ resourceId: 'resource-1' });
      if (String(url).endsWith('/start')) return okResponse({ sid: 'sid-1' });
      return okResponse({});
    });
    const { autoStartRecording } = await loadService();

    expect((await autoStartRecording(session.id, 'https://callbacks.example.invalid/cb')).status).toBe(
      'started',
    );

    const acquire = mocks.fetch.mock.calls.find(([url]) => String(url).endsWith('/acquire'));
    const acquireBody = JSON.parse(String((acquire?.[1] as { body?: unknown } | undefined)?.body));
    expect(acquireBody.clientRequest.region).toBe('EU');
    expect(acquireBody.clientRequest.startParameter).toBeDefined();
  });

  it('retries allocate_timeout four times with bounded jittered backoff', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    mocks.fetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/acquire')) {
        return failResponse(500, {
          code: 504,
          reason: 'allocate_timeout',
          requestId: 'agora-request-id',
        });
      }
      return okResponse({});
    });
    const { autoStartRecording } = await loadService();

    const resultPromise = autoStartRecording(session.id, 'https://callbacks.example.invalid/cb');
    await vi.advanceTimersByTimeAsync(21_000);
    const result = await resultPromise;

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('CLOUD_RECORDING_ALLOCATION_TIMEOUT');
    expect(result.error).toEqual({ code: 'CLOUD_RECORDING_ALLOCATION_TIMEOUT', retryable: true });
    expect(result.agoraRequestId).toBe('agora-request-id');
    const acquires = mocks.fetch.mock.calls.filter(([url]) => String(url).endsWith('/acquire'));
    expect(acquires).toHaveLength(4);
    const ids = acquires.map(([, init]) => {
      const headers = (init as { headers?: Record<string, string> }).headers ?? {};
      return headers['x-request-id'];
    });
    expect(new Set(ids).size).toBe(4);
  });

  it('throws a retryable 503 from manual recording start on allocation timeout', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    mocks.fetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/acquire')) {
        return failResponse(500, { code: 504, reason: 'allocate_timeout' });
      }
      return okResponse({});
    });
    const { startRecording } = await loadService();
    const auth = { userId: session.instructorId, globalRole: 'PLATFORM_INSTRUCTOR' } as never;

    let caught: unknown;
    const promise = startRecording(session.id, auth).catch((error: unknown) => {
      caught = error;
    });
    await vi.advanceTimersByTimeAsync(21_000);
    await promise;

    expect(caught).toMatchObject({
      status: 503,
      code: 'CLOUD_RECORDING_ALLOCATION_TIMEOUT',
      headers: { 'Retry-After': '15' },
    });
    expect((caught as { details?: { retryable?: boolean } }).details?.retryable).toBe(true);
  });

  it('maps our own request deadline to 504 instead of an allocation timeout', async () => {
    mocks.fetch.mockImplementation(async () => {
      throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    });
    const { autoStartRecording } = await loadService();

    const result = await autoStartRecording(session.id, 'https://callbacks.example.invalid/cb');
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('CLOUD_RECORDING_REQUEST_TIMEOUT');
    expect(result.error).toEqual({ code: 'CLOUD_RECORDING_REQUEST_TIMEOUT', retryable: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('skips when Agora credentials are still placeholders outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AGORA_APP_ID', '00000000000000000000000000000000');
    const { autoStartRecording } = await loadService();

    const result = await autoStartRecording(session.id, 'https://callbacks.example.invalid/cb');
    expect(result).toEqual({ status: 'skipped', reason: 'AGORA_CREDENTIALS_NOT_CONFIGURED' });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_SKIPPED');
  });

  it('attempts Agora with placeholder credentials in development', async () => {
    vi.stubEnv('AGORA_APP_ID', '00000000000000000000000000000000');
    mocks.fetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/acquire')) return okResponse({ resourceId: 'resource-1' });
      if (String(url).endsWith('/start')) return okResponse({ sid: 'sid-1' });
      return okResponse({});
    });
    const { autoStartRecording } = await loadService();

    const result = await autoStartRecording(session.id, 'https://callbacks.example.invalid/cb');
    expect(result.status).toBe('started');
    expect(mocks.fetch).toHaveBeenCalled();
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_START');
  });

  it('skips when no callback URL is available', async () => {
    const { autoStartRecording } = await loadService();
    const result = await autoStartRecording(session.id);
    expect(result).toEqual({ status: 'skipped', reason: 'AGORA_RECORDING_CALLBACK_URL_MISSING' });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('reports an Agora failure instead of throwing', async () => {
    mocks.fetch.mockImplementation(async () => failResponse(502, { reason: 'boom' }));
    const { autoStartRecording } = await loadService();

    const result = await autoStartRecording(session.id, 'https://callbacks.example.invalid/cb');
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('AGORA_RECORDING_ERROR');
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_START_FAILED');
  });
});

describe('autoStopRecording', () => {
  it('is a no-op when the session has no active recording', async () => {
    const { autoStopRecording } = await loadService();
    expect(await autoStopRecording(session.id)).toEqual({ status: 'no_recording' });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('stops an active recording and marks the control state as stopped', async () => {
    activeControlRow();
    mocks.fetch.mockImplementation(async () => okResponse({ serverResponse: 200 }));
    const { autoStopRecording } = await loadService();

    expect((await autoStopRecording(session.id)).status).toBe('stopped');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const payload = controlRow?.payload as { stoppedAt?: string };
    expect(payload.stoppedAt).toBeDefined();
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_STOP');
  });

  it('reports an Agora failure instead of throwing, leaving the state retryable', async () => {
    activeControlRow();
    mocks.fetch.mockImplementation(async () => failResponse(502, { reason: 'boom' }));
    const { autoStopRecording } = await loadService();

    const result = await autoStopRecording(session.id);
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('AGORA_RECORDING_ERROR');
    expect(controlRow?.payload).not.toHaveProperty('stoppedAt');
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_STOP_FAILED');
  });
});
