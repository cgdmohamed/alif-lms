import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  withSystem: vi.fn(),
  withDb: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  list: vi.fn(),
  merge: vi.fn(),
  notify: vi.fn(),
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

vi.mock('../src/modules/notifications/notification.events.js', () => ({
  notifyRecordingReady: mocks.notify,
}));

vi.mock('../src/modules/live/recording-merge.service.js', () => ({
  recordingMergeConfigured: () => true,
  mergeRecordingSegments: mocks.merge,
}));

vi.mock('livekit-server-sdk', async () => {
  const actual = await vi.importActual<typeof import('livekit-server-sdk')>('livekit-server-sdk');
  return {
    ...actual,
    EgressClient: vi.fn().mockImplementation(function () {
    return {
      startRoomCompositeEgress: mocks.start,
      stopEgress: mocks.stop,
      listEgress: mocks.list,
    };
  }),
  };
});

import type { AuthContext } from '../src/types/auth.js';
import { writeAudit } from '../src/utils/audit.js';
import {
  applyEgressEvent,
  pauseRecording,
  recoverPendingRecordingFinalizations,
  resumeRecording,
  retryRecordingFinalization,
  startRecording,
  stopRecording,
  tryFinalizeRecording,
} from '../src/modules/live/recording-control.service.js';

const auth: AuthContext = { userId: 'owner', globalRole: 'PLATFORM_OWNER' };
const session = {
  id: '11111111-1111-4111-8111-111111111111',
  instructorId: '22222222-2222-4222-8222-222222222222',
  schoolId: '33333333-3333-4333-8333-333333333333',
  courseId: '44444444-4444-4444-8444-444444444444',
  roomName: 'alif-pause-room',
  status: 'LIVE',
  scheduledAt: new Date('2026-11-27T10:00:00.000Z'),
};

type Row = { payload: any; status?: string; egressId?: string };
let controlRow: Row | null = null;
let lessons: any[] = [];
let modules: any[] = [];
let sessionRow: typeof session;

const fakeTx = {
  liveSession: {
    findUnique: async () => sessionRow,
    update: async ({ data }: { data: Record<string, unknown> }) => {
      sessionRow = { ...sessionRow, ...data } as typeof session;
      return sessionRow;
    },
  },
  liveRecordingEvent: {
    findUnique: async ({ where }: { where: { eventKey: string } }) =>
      where.eventKey.startsWith('recording:control:') ? controlRow : null,
    findMany: async () =>
      controlRow
        ? [{ eventKey: `recording:control:${session.id}`, payload: controlRow.payload }]
        : [],
    upsert: async (args: {
      create: Row;
      update: Row;
    }) => {
      controlRow = { ...args.create, ...args.update };
      return controlRow;
    },
  },
  module: {
    findFirst: async () => modules[0],
    create: async ({ data }: { data: any }) => {
      const created = { id: 'module-1', ...data };
      modules.push(created);
      return created;
    },
  },
  lesson: {
    findFirst: async () => lessons.find((lesson) => lesson.liveSessionId === session.id),
    count: async () => lessons.length,
    create: async ({ data }: { data: any }) => {
      const created = { id: `lesson-${lessons.length + 1}`, ...data };
      lessons.push(created);
      return created;
    },
    update: async ({ where, data }: { where: { id: string }; data: any }) => {
      const lesson = lessons.find((item) => item.id === where.id)!;
      Object.assign(lesson, data);
      return lesson;
    },
  },
  auditLog: { create: async (args: unknown) => args },
};

beforeEach(() => {
  controlRow = null;
  lessons = [];
  modules = [];
  sessionRow = { ...session } as typeof session;
  mocks.withSystem.mockImplementation((fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx));
  mocks.withDb.mockImplementation((_ctx: unknown, fn: (tx: typeof fakeTx) => Promise<unknown>) =>
    fn(fakeTx),
  );
  mocks.start.mockReset();
  mocks.stop.mockReset();
  mocks.list.mockReset();
  mocks.merge.mockReset();
  mocks.notify.mockReset();
  vi.mocked(writeAudit).mockClear();
  mocks.start.mockResolvedValue({ egressId: 'eg-1', status: 1 });
  mocks.merge.mockResolvedValue({ recordingKey: 'live-recordings/final.mp4', durationSeconds: 42 });
  mocks.notify.mockResolvedValue(undefined);
});

describe('recording pause/resume segments', () => {
  it('pauses an active segment without closing the recording session', async () => {
    await startRecording(session.id, auth);
    const paused = await pauseRecording(session.id, auth);

    expect(mocks.stop).toHaveBeenCalledWith('eg-1');
    expect(paused.status).toBe('paused');
    expect(paused.state.phase).toBe('PAUSED');
    expect(paused.state.segmentCount).toBe(1);
    expect(controlRow!.payload.segments[0].status).toBe('EGRESS_ENDING');
  });

  it('resumes with a second segment instead of overwriting the first', async () => {
    await startRecording(session.id, auth);
    await pauseRecording(session.id, auth);
    mocks.start.mockResolvedValueOnce({ egressId: 'eg-2', status: 1 });

    const resumed = await resumeRecording(session.id, auth);

    expect(resumed.status).toBe('resumed');
    expect(resumed.state.phase).toBe('RECORDING');
    expect(resumed.state.generation).toBe(2);
    expect(resumed.state.segmentCount).toBe(2);
    expect(controlRow!.payload.segments.map((segment: any) => segment.egressId)).toEqual([
      'eg-1',
      'eg-2',
    ]);
  });

  it('finalizes all segments into one lesson and one MP4 key', async () => {
    await startRecording(session.id, auth);
    await pauseRecording(session.id, auth);
    mocks.start.mockResolvedValueOnce({ egressId: 'eg-2', status: 1 });
    await resumeRecording(session.id, auth);
    await stopRecording(session.id, auth);

    expect(controlRow!.payload.phase).toBe('FINALIZING');
    expect(lessons).toHaveLength(0);
    expect(sessionRow.recordingKey).toBeUndefined();

    const complete = (egressId: string, recordingKey: string) =>
      applyEgressEvent(controlRow!.payload, {
        egressId,
        status: 'EGRESS_COMPLETE',
        recordingKey,
      })!;
    const first = complete('eg-1', 'live-recordings/segment-1.mp4');
    controlRow = { ...controlRow!, payload: first.state };
    const second = complete('eg-2', 'live-recordings/segment-2.mp4');
    controlRow = { ...controlRow!, payload: second.state };

    const finalized = await tryFinalizeRecording(session.id);

    expect(finalized.status).toBe('finalized');
    expect(mocks.merge).toHaveBeenCalledWith(session.id, 2, [
      'live-recordings/segment-1.mp4',
      'live-recordings/segment-2.mp4',
    ]);
    expect(lessons).toHaveLength(1);
    expect(lessons[0].videoKey).toBe('live-recordings/final.mp4');
    expect(sessionRow.recordingKey).toBe('live-recordings/final.mp4');
    expect(controlRow!.payload.phase).toBe('FINALIZED');
  });

  it('marks a failed merge without publishing a lesson', async () => {
    await startRecording(session.id, auth);
    await pauseRecording(session.id, auth);
    mocks.start.mockResolvedValueOnce({ egressId: 'eg-2', status: 1 });
    await resumeRecording(session.id, auth);
    await stopRecording(session.id, auth);

    for (const [egressId, key] of [
      ['eg-1', 'live-recordings/segment-1.mp4'],
      ['eg-2', 'live-recordings/segment-2.mp4'],
    ]) {
      const applied = applyEgressEvent(controlRow!.payload, {
        egressId,
        status: 'EGRESS_COMPLETE',
        recordingKey: key,
      })!;
      controlRow = { ...controlRow!, payload: applied.state };
    }

    mocks.merge.mockRejectedValueOnce(new Error('ffmpeg missing'));
    const failed = await tryFinalizeRecording(session.id);

    expect(failed.status).toBe('failed');
    expect(failed.reason).toContain('ffmpeg missing');
    expect(controlRow!.payload.phase).toBe('FAILED');
    expect(lessons).toHaveLength(0);
    expect(sessionRow.recordingKey).toBeUndefined();
    expect(writeAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: session.instructorId,
        schoolId: session.schoolId,
        action: 'LIVE_RECORDING_MERGE_FAILED',
      }),
    );
  });

  it('ignores stale egress ids in webhook events', () => {
    const state = {
      schemaVersion: 2,
      phase: 'RECORDING',
      generation: 1,
      egressId: 'eg-current',
      status: 'EGRESS_ACTIVE',
      startedAt: new Date().toISOString(),
      segments: [
        {
          egressId: 'eg-current',
          ordinal: 1,
          status: 'EGRESS_ACTIVE',
          startedAt: new Date().toISOString(),
        },
      ],
    };
    expect(
      applyEgressEvent(state, {
        egressId: 'eg-old',
        status: 'EGRESS_COMPLETE',
        recordingKey: 'old.mp4',
      }),
    ).toBeNull();
  });

  it('refuses to publish when any segment failed instead of merging only the good ones', async () => {
    await startRecording(session.id, auth);
    await pauseRecording(session.id, auth);
    mocks.start.mockResolvedValueOnce({ egressId: 'eg-2', status: 1 });
    await resumeRecording(session.id, auth);
    await stopRecording(session.id, auth);

    const first = applyEgressEvent(controlRow!.payload, {
      egressId: 'eg-1',
      status: 'EGRESS_COMPLETE',
      recordingKey: 'live-recordings/segment-1.mp4',
    })!;
    controlRow = { ...controlRow!, payload: first.state };
    const second = applyEgressEvent(controlRow!.payload, {
      egressId: 'eg-2',
      status: 'EGRESS_FAILED',
    })!;
    controlRow = { ...controlRow!, payload: second.state };

    const finalized = await tryFinalizeRecording(session.id);

    expect(finalized).toMatchObject({ status: 'failed', reason: 'INCOMPLETE_SEGMENTS' });
    expect(mocks.merge).not.toHaveBeenCalled();
    expect(lessons).toHaveLength(0);
    expect(sessionRow.recordingKey).toBeUndefined();
  });

  it('requeues a failed merge without starting a new Egress segment', async () => {
    await startRecording(session.id, auth);
    await stopRecording(session.id, auth);
    const applied = applyEgressEvent(controlRow!.payload, {
      egressId: 'eg-1',
      status: 'EGRESS_COMPLETE',
      recordingKey: 'live-recordings/segment-1.mp4',
    })!;
    controlRow = { ...controlRow!, payload: applied.state };

    mocks.merge.mockRejectedValueOnce(new Error('transient S3 error'));
    expect((await tryFinalizeRecording(session.id)).status).toBe('failed');
    const retried = await retryRecordingFinalization(session.id, auth);
    expect(retried.status).toBe('retrying');
    expect(controlRow!.payload.phase).toBe('FINALIZING');
    expect(mocks.start).toHaveBeenCalledTimes(1);

    // Retry schedules finalization in the background; the chained call waits for it.
    await tryFinalizeRecording(session.id);
    expect(controlRow!.payload.phase).toBe('FINALIZED');
    expect(lessons).toHaveLength(1);
    expect(sessionRow.recordingKey).toBe('live-recordings/final.mp4');
  });

  it('recovers a finalization left pending by a restart', async () => {
    await startRecording(session.id, auth);
    await stopRecording(session.id, auth);
    const applied = applyEgressEvent(controlRow!.payload, {
      egressId: 'eg-1',
      status: 'EGRESS_COMPLETE',
      recordingKey: 'live-recordings/segment-1.mp4',
    })!;
    controlRow = { ...controlRow!, payload: applied.state };
    expect(controlRow!.payload.phase).toBe('FINALIZING');

    await recoverPendingRecordingFinalizations();

    expect(mocks.merge).toHaveBeenCalledTimes(1);
    expect(lessons).toHaveLength(1);
    expect(controlRow!.payload.phase).toBe('FINALIZED');
  });
});
