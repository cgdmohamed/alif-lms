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
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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
    expect(auditActions).toContain('LIVE_RECORDING_AUTO_START');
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
