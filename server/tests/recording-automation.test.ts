import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  withSystem: vi.fn(),
  withDb: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  list: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  prisma: {},
  withSystem: mocks.withSystem,
  withDb: mocks.withDb,
}));

vi.mock('../src/modules/live/live.service.js', () => ({
  liveDbContext: () => ({ isPlatform: true }),
}));

vi.mock('../src/modules/live/livekit.service.js', () => ({
  livekitConfigured: () => true,
}));

vi.mock('../src/utils/audit.js', () => ({ writeAudit: vi.fn() }));

vi.mock('livekit-server-sdk', async () => {
  const actual = await vi.importActual<typeof import('livekit-server-sdk')>('livekit-server-sdk');
  return {
    ...actual,
    EgressClient: vi.fn().mockImplementation(() => ({
      startRoomCompositeEgress: mocks.start,
      stopEgress: mocks.stop,
      listEgress: mocks.list,
    })),
  };
});

import type { AuthContext } from '../src/types/auth.js';
import {
  autoStartRecording,
  autoStopRecording,
  startRecording,
} from '../src/modules/live/recording-control.service.js';

const auth: AuthContext = { userId: 'owner', globalRole: 'PLATFORM_OWNER' };
const session = {
  id: '11111111-1111-4111-8111-111111111111',
  instructorId: '22222222-2222-4222-8222-222222222222',
  schoolId: '33333333-3333-4333-8333-333333333333',
  roomName: 'alif-test-room',
  status: 'LIVE',
  scheduledAt: new Date(),
};

let controlRow: { payload: unknown } | null;

const fakeTx = {
  liveSession: {
    findUnique: async () => session,
  },
  liveRecordingEvent: {
    findUnique: async () => controlRow,
    upsert: async (args: { create: { payload: unknown }; update: { payload: unknown } }) => {
      controlRow = { payload: args.update.payload };
      return controlRow;
    },
  },
  auditLog: {
    create: async (args: unknown) => args,
  },
};

beforeEach(() => {
  controlRow = null;
  mocks.withSystem.mockImplementation((fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx));
  mocks.withDb.mockImplementation((_ctx: unknown, fn: (tx: typeof fakeTx) => Promise<unknown>) =>
    fn(fakeTx),
  );
  mocks.start.mockReset();
  mocks.stop.mockReset();
  mocks.list.mockReset();
});

describe('LiveKit Egress control', () => {
  it('starts an Egress and returns only safe state', async () => {
    mocks.start.mockResolvedValue({ egressId: 'eg-1', status: 3 });

    const result = await startRecording(session.id, auth);

    expect(result.status).toBe('started');
    expect(result.state.status).toBe('EGRESS_COMPLETE');
    expect(result).not.toHaveProperty('egressId');
    expect(JSON.stringify(result)).not.toContain(session.roomName);
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it('maps Egress capacity failures to a retryable 503', async () => {
    mocks.start.mockRejectedValue(new Error('EGRESS_LIMIT_REACHED'));

    await expect(startRecording(session.id, auth)).rejects.toMatchObject({
      status: 503,
      code: 'EGRESS_LIMIT_REACHED',
      headers: { 'Retry-After': expect.any(String) },
    });
  });

  it('keeps automatic recording best-effort when Egress is unavailable', async () => {
    mocks.start.mockRejectedValue(new Error('egress unavailable'));

    const result = await autoStartRecording(session.id);

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('EGRESS_UNAVAILABLE');
  });

  it('treats a missing recording as a no-op on session end', async () => {
    expect(await autoStopRecording(session.id)).toEqual({ status: 'no_recording' });
    expect(mocks.stop).not.toHaveBeenCalled();
  });
});
