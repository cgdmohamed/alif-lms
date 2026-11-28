import { randomUUID } from 'node:crypto';
import type { LiveSession, Prisma } from '@prisma/client';
import {
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  EncodingOptions,
  S3Upload,
} from 'livekit-server-sdk';
import { withDb, withSystem, type Tx } from '../../db.js';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import {
  badRequest,
  conflict,
  forbidden,
  HttpError,
  notFound,
} from '../../utils/http-error.js';
import { notifyRecordingReady } from '../notifications/notification.events.js';
import { liveDbContext } from './live.service.js';
import { livekitConfigured } from './livekit.service.js';
import { mergeRecordingSegments, recordingMergeConfigured } from './recording-merge.service.js';

const CONTROL_EVENT_TYPE = 'recording:control';
const LIVE_RECORDINGS_MODULE = 'تسجيلات الللايف';
const RETRY_AFTER_SECONDS = String(env.LIVEKIT_EGRESS_RETRY_AFTER_SECONDS);

const STATUS_NAMES = [
  'EGRESS_STARTING',
  'EGRESS_ACTIVE',
  'EGRESS_ENDING',
  'EGRESS_COMPLETE',
  'EGRESS_FAILED',
  'EGRESS_ABORTED',
  'EGRESS_LIMIT_REACHED',
] as const;

type EgressStatusName = (typeof STATUS_NAMES)[number];

export const RECORDING_PHASES = [
  'IDLE',
  'RECORDING',
  'PAUSED',
  'FINALIZING',
  'FINALIZED',
  'FAILED',
] as const;

export type RecordingPhase = (typeof RECORDING_PHASES)[number];

export type RecordingSegment = {
  egressId: string;
  ordinal: number;
  status: EgressStatusName;
  startedAt: string;
  recordingKey?: string;
  endedAt?: string;
  error?: string;
};

/**
 * One control row per session. Pause closes a segment but keeps the row open;
 * only the final stop starts a merge, so every segment ends up in one MP4.
 */
export type RecordingControlState = {
  schemaVersion: 2;
  phase: RecordingPhase;
  generation: number;
  segments: RecordingSegment[];
  egressId: string;
  status: EgressStatusName;
  startedAt: string;
  stoppedAt?: string;
  requestId?: string;
  finalKey?: string;
  lessonId?: string;
  finalizeRequestedAt?: string;
  mergedAt?: string;
  error?: string;
};

export type RecordingViewStatus = EgressStatusName | 'NO_RECORDING';

export type PublicRecordingState = {
  status: RecordingViewStatus;
  phase: RecordingPhase;
  startedAt: string;
  segmentCount: number;
  generation: number;
  stoppedAt?: string;
  finalKey?: string;
};

export type RecordingStartResult = {
  status: 'started' | 'resumed' | 'already_active';
  state: PublicRecordingState;
  requestId: string;
};

export type RecordingPauseResult = {
  status: 'paused' | 'already_paused';
  state: PublicRecordingState;
  requestId: string;
};

export type RecordingStopResult = {
  status: 'stopped' | 'finalizing' | 'already_stopped';
  state: PublicRecordingState;
  requestId: string;
};

export type RecordingStatusResult = {
  status: RecordingViewStatus | 'no_recording';
  state: PublicRecordingState;
  requestId: string;
  credentialsConfigured: boolean;
};

export type RecordingAutomationStatus =
  | 'started'
  | 'already_active'
  | 'stopped'
  | 'already_stopped'
  | 'no_recording'
  | 'skipped'
  | 'failed';

export type RecordingAutomationResult = {
  status: RecordingAutomationStatus;
  /** Short, non-sensitive reason for `skipped` / `failed`. */
  reason?: string;
  requestId?: string;
  error?: { code: string; retryable: boolean };
};

/** One transition lock covers start/pause/resume/stop so they cannot interleave. */
const transitionLocks = new Map<string, Promise<unknown>>();
/**
 * Finalization runs ffmpeg, so it gets its own serial queue and is never awaited
 * inline. Each queued call re-reads state instead of reusing an older "waiting".
 */
const finalizeChains = new Map<string, Promise<unknown>>();

function controlKey(sessionId: string): string {
  return `recording:control:${sessionId}`;
}

/** One in-process lock per session; the unique DB event key covers other processes. */
function withLock<T>(
  locks: Map<string, Promise<T>>,
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  const pending = locks.get(key);
  if (pending) return pending;
  const created = task();
  locks.set(key, created);
  const release = () => {
    if (locks.get(key) === created) locks.delete(key);
  };
  created.then(release, release);
  return created;
}

export function statusName(status: number | string | undefined): EgressStatusName {
  if (typeof status === 'number' && STATUS_NAMES[status]) return STATUS_NAMES[status];
  if (typeof status === 'string') {
    const upper = status.toUpperCase().replace(/^EGRESS_/, '');
    const found = STATUS_NAMES.find((name) => name === `EGRESS_${upper}`);
    if (found) return found;
  }
  return 'EGRESS_UNKNOWN' as EgressStatusName;
}

function isPendingStatus(status: EgressStatusName): boolean {
  // Only STARTING means the worker has not accepted the job yet. ACTIVE and
  // ENDING are already accepted; waiting for them made healthy starts time out.
  return status === 'EGRESS_STARTING' || status === ('EGRESS_UNKNOWN' as EgressStatusName);
}

export function isRecordingTerminalStatus(status: EgressStatusName): boolean {
  return (
    status === 'EGRESS_COMPLETE' ||
    status === 'EGRESS_FAILED' ||
    status === 'EGRESS_ABORTED' ||
    status === 'EGRESS_LIMIT_REACHED'
  );
}

function publicState(state: RecordingControlState): PublicRecordingState {
  return {
    status: state.status,
    phase: state.phase,
    startedAt: state.startedAt,
    segmentCount: state.segments.length,
    generation: state.generation,
    ...(state.stoppedAt ? { stoppedAt: state.stoppedAt } : {}),
    ...(state.finalKey ? { finalKey: state.finalKey } : {}),
  };
}

function idleState(): PublicRecordingState {
  return {
    status: 'NO_RECORDING',
    phase: 'IDLE',
    startedAt: new Date().toISOString(),
    segmentCount: 0,
    generation: 0,
  };
}

/**
 * Reads both the current v2 shape and legacy single-Egress rows. Legacy rows
 * are promoted to a finalized one-segment state so existing sessions keep their
 * stop/restart semantics after deployment.
 */
export function parseState(payload: Prisma.JsonValue): RecordingControlState | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const value = payload as Record<string, unknown>;
  if (typeof value.startedAt !== 'string' || typeof value.status !== 'string') return null;

  if (value.schemaVersion === 2) {
    if (typeof value.egressId !== 'string' || !Array.isArray(value.segments)) return null;
    const segments: RecordingSegment[] = value.segments.flatMap((raw, index) => {
      const item = raw as Record<string, unknown>;
      if (typeof item?.egressId !== 'string' || typeof item.status !== 'string') return [];
      return [{
        egressId: item.egressId,
        ordinal: typeof item.ordinal === 'number' ? item.ordinal : index + 1,
        status: statusName(item.status),
        startedAt: typeof item.startedAt === 'string' ? item.startedAt : String(value.startedAt),
        ...(typeof item.recordingKey === 'string' ? { recordingKey: item.recordingKey } : {}),
        ...(typeof item.endedAt === 'string' ? { endedAt: item.endedAt } : {}),
        ...(typeof item.error === 'string' ? { error: item.error } : {}),
      }];
    });
    return {
      schemaVersion: 2,
      phase: RECORDING_PHASES.includes(value.phase as RecordingPhase)
        ? (value.phase as RecordingPhase)
        : 'RECORDING',
      generation: typeof value.generation === 'number' ? value.generation : segments.length,
      segments,
      egressId: value.egressId,
      status: statusName(value.status),
      startedAt: value.startedAt,
      ...(typeof value.stoppedAt === 'string' ? { stoppedAt: value.stoppedAt } : {}),
      ...(typeof value.requestId === 'string' ? { requestId: value.requestId } : {}),
      ...(typeof value.finalKey === 'string' ? { finalKey: value.finalKey } : {}),
      ...(typeof value.lessonId === 'string' ? { lessonId: value.lessonId } : {}),
      ...(typeof value.finalizeRequestedAt === 'string' ? { finalizeRequestedAt: value.finalizeRequestedAt } : {}),
      ...(typeof value.mergedAt === 'string' ? { mergedAt: value.mergedAt } : {}),
      ...(typeof value.error === 'string' ? { error: value.error } : {}),
    };
  }

  if (typeof value.egressId !== 'string') return null;
  const legacyStoppedAt = typeof value.stoppedAt === 'string' ? value.stoppedAt : undefined;
  return {
    schemaVersion: 2,
    phase: legacyStoppedAt ? 'FINALIZED' : 'RECORDING',
    generation: 1,
    segments: [{
      egressId: value.egressId,
      ordinal: 1,
      status: statusName(value.status),
      startedAt: value.startedAt,
      ...(legacyStoppedAt ? { endedAt: legacyStoppedAt } : {}),
    }],
    egressId: value.egressId,
    status: statusName(value.status),
    startedAt: value.startedAt,
    ...(legacyStoppedAt ? { stoppedAt: legacyStoppedAt } : {}),
    ...(typeof value.requestId === 'string' ? { requestId: value.requestId } : {}),
  };
}

function toJsonPayload(state: RecordingControlState): Prisma.InputJsonValue {
  return state as unknown as Prisma.InputJsonValue;
}

function readControlRow(tx: Tx, sessionId: string) {
  return tx.liveRecordingEvent.findUnique({ where: { eventKey: controlKey(sessionId) } });
}

async function readStateOrThrow(sessionId: string): Promise<RecordingControlState> {
  return withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    if (!row) throw notFound('لم يتم بدء تسجيل لهذه الجلسة');
    const parsed = parseState(row.payload);
    if (!parsed) throw badRequest('حالة التحكم بالتسجيل غير صالحة');
    return parsed;
  });
}

/**
 * Protected session reads stay in an RLS-scoped transaction. Authorization is
 * checked before any Egress call so one caller cannot ride another's request.
 */
async function authorizeSession(sessionId: string, auth: AuthContext): Promise<LiveSession> {
  const session = await withDb(liveDbContext(auth), async (tx) =>
    tx.liveSession.findUnique({ where: { id: sessionId } }),
  );
  if (!session) throw notFound('الجلسة غير موجودة');

  const allowed =
    auth.globalRole === 'PLATFORM_OWNER' ||
    auth.userId === session.instructorId ||
    (auth.schoolId === session.schoolId && auth.schoolRole === 'SCHOOL_ADMIN');
  if (!allowed) {
    throw forbidden('فقط المحاضر المُسند أو أدمن المدرسة أو مدير المنصة يمكنه التحكم بالتسجيل');
  }
  return session;
}

function egressClient(): EgressClient {
  return new EgressClient(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    requestTimeout: Math.max(5, Math.ceil(env.LIVEKIT_EGRESS_STATUS_TIMEOUT_MS / 1000)),
  });
}

/** Default S3 upload comes from the Egress worker (IAM role preferred in production). */
function s3Upload(): S3Upload | undefined {
  const accessKey = env.EGRESS_S3_ACCESS_KEY;
  const secret = env.EGRESS_S3_SECRET_ACCESS_KEY;
  if (!accessKey || !secret) return undefined;
  if (env.EGRESS_S3_BUCKET.startsWith('change-me')) {
    throw badRequest('EGRESS_S3_BUCKET must be configured when S3 keys are provided');
  }
  return new S3Upload({
    accessKey,
    secret,
    bucket: env.EGRESS_S3_BUCKET,
    region: env.EGRESS_S3_REGION,
    ...(env.EGRESS_S3_ENDPOINT
      ? { endpoint: env.EGRESS_S3_ENDPOINT, forcePathStyle: true }
      : {}),
  });
}

function fileOutput(sessionId: string): EncodedFileOutput {
  const prefix = env.EGRESS_S3_KEY_PREFIX.replace(/^\/+|\/+$/g, '');
  const extension = env.LIVE_EGRESS_FORMAT.toLowerCase();
  const filepath = `${prefix ? `${prefix}/` : ''}${sessionId}/${randomUUID()}.${extension}`;
  const upload = s3Upload();
  return new EncodedFileOutput({
    filepath,
    fileType: EncodedFileType.MP4,
    ...(upload ? { output: { case: 's3' as const, value: upload } } : {}),
  });
}

/** Env-driven Room Composite encoding; audio, video and screen shares stay enabled. */
function encodingOptions(): EncodingOptions {
  const [width, height] = env.LIVE_EGRESS_RESOLUTION.toLowerCase().split('x').map(Number);
  return new EncodingOptions({
    width,
    height,
    framerate: env.LIVE_EGRESS_FPS,
    videoBitrate: env.LIVE_EGRESS_VIDEO_BITRATE_KBPS,
    audioBitrate: env.LIVE_EGRESS_AUDIO_BITRATE_KBPS,
  });
}

function egressFailure(error: unknown, requestId: string): HttpError {
  if (error instanceof HttpError) return error;
  const record =
    error && typeof error === 'object' ? (error as { name?: unknown; message?: unknown }) : {};
  // Provider errors can echo room names; only stable signal words are surfaced.
  const signal = `${typeof record.name === 'string' ? record.name : ''} ${
    typeof record.message === 'string' ? record.message : ''
  }`.toLowerCase();

  if (/limit|capacity|no.*worker|exhausted/.test(signal)) {
    return new HttpError(
      503,
      'EGRESS_LIMIT_REACHED',
      'Egress capacity is unavailable; retry shortly',
      { requestId, retryable: true },
      { 'Retry-After': RETRY_AFTER_SECONDS },
    );
  }
  if (/timeout|timed.?out|deadline/.test(signal)) {
    return new HttpError(504, 'EGRESS_REQUEST_TIMEOUT', 'Egress request timed out', {
      requestId,
      retryable: true,
    });
  }
  return new HttpError(502, 'EGRESS_UNAVAILABLE', 'Egress service is unavailable', {
    requestId,
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type EgressInfoLike = {
  egressId?: string;
  status?: number | string;
};

/**
 * A start request is only accepted once Egress moves past STARTING. Failures and
 * capacity limits are mapped to stable API errors; a stuck STARTING hits our deadline.
 */
async function waitForAcceptance(
  client: EgressClient,
  egressId: string,
  initial: EgressInfoLike,
  requestId: string,
  deadline: number,
): Promise<EgressInfoLike> {
  let current = initial;

  while (isPendingStatus(statusName(current.status))) {
    if (Date.now() >= deadline) {
      // LiveKit already issued an egress id. A slow worker may still become
      // ACTIVE later, and signed webhooks remain authoritative for final state.
      return current;
    }
    await sleep(Math.min(500, Math.max(1, deadline - Date.now())));
    const listed = await client.listEgress({ egressId }).catch((error) => {
      throw egressFailure(error, requestId);
    });
    const next = listed[0];
    if (!next) {
      throw egressFailure(new Error('Egress request not found'), requestId);
    }
    current = next;
  }

  const status = statusName(current.status);
  if (status === 'EGRESS_FAILED' || status === 'EGRESS_ABORTED') {
    throw new HttpError(502, 'EGRESS_UNAVAILABLE', 'Egress failed to start', { requestId });
  }
  if (status === 'EGRESS_LIMIT_REACHED') {
    throw new HttpError(
      503,
      'EGRESS_LIMIT_REACHED',
      'Egress capacity is unavailable; retry shortly',
      { requestId, retryable: true },
      { 'Retry-After': RETRY_AFTER_SECONDS },
    );
  }
  return current;
}

async function persistState(
  session: LiveSession,
  state: RecordingControlState,
): Promise<void> {
  await withSystem((tx) => {
    const payload = toJsonPayload(state);
    return tx.liveRecordingEvent.upsert({
      where: { eventKey: controlKey(session.id) },
      create: {
        eventKey: controlKey(session.id),
        egressId: state.egressId,
        roomName: session.roomName,
        eventType: CONTROL_EVENT_TYPE,
        status: state.status,
        payload,
      },
      update: {
        egressId: state.egressId,
        roomName: session.roomName,
        eventType: CONTROL_EVENT_TYPE,
        status: state.status,
        payload,
      },
    });
  });
}

/**
 * Applies a signed Egress webhook to a segmented (v2) control row. Unknown or
 * stale Egress IDs never touch the current state, so overlapping segments and
 * late webhooks cannot rewrite each other's position in the final MP4.
 */
export function applyEgressEvent(
  payload: Prisma.JsonValue,
  input: {
    egressId: string;
    status: EgressStatusName;
    recordingKey?: string;
    startedAt?: string;
    endedAt?: string;
    error?: string;
  },
): { state: RecordingControlState; updated: boolean } | null {
  const state = parseState(payload);
  if (!state || state.schemaVersion !== 2) return null;
  const index = state.segments.findIndex((segment) => segment.egressId === input.egressId);
  if (index < 0) return null;

  const segment = state.segments[index];
  const terminalNow = isRecordingTerminalStatus(input.status);
  if (isRecordingTerminalStatus(segment.status) && !terminalNow) return { state, updated: false };

  const nextSegment: RecordingSegment = {
    ...segment,
    status: input.status,
    ...(input.recordingKey ? { recordingKey: input.recordingKey } : {}),
    ...(input.endedAt || (terminalNow && !segment.endedAt)
      ? { endedAt: input.endedAt ?? new Date().toISOString() }
      : {}),
    ...(input.error ? { error: input.error.slice(0, 300) } : {}),
  };
  const segments = [...state.segments];
  segments[index] = nextSegment;
  const isCurrent = state.egressId === input.egressId;
  const next: RecordingControlState = {
    ...state,
    segments,
    status: isCurrent ? input.status : state.status,
    ...(isCurrent && terminalNow && !state.stoppedAt
      ? { stoppedAt: input.endedAt ?? new Date().toISOString() }
      : {}),
    ...(isCurrent && input.error ? { error: input.error.slice(0, 300) } : {}),
  };
  const updated =
    nextSegment.status !== segment.status ||
    Boolean(input.recordingKey && input.recordingKey !== segment.recordingKey) ||
    Boolean(input.error && input.error !== segment.error) ||
    Boolean(next.stoppedAt && next.stoppedAt !== state.stoppedAt);
  return { state: next, updated };
}

async function performStart(
  sessionId: string,
  auth: AuthContext,
  requestId: string,
): Promise<RecordingStartResult> {
  const session = await authorizeSession(sessionId, auth);
  if (session.status === 'ENDED' || session.status === 'CANCELLED') {
    throw conflict('لا يمكن بدء تسجيل لجلسة منتهية أو ملغية');
  }
  if (!livekitConfigured()) {
    throw badRequest('LiveKit/Egress credentials are not configured');
  }

  const existing = await withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    return row ? parseState(row.payload) : null;
  });
  if (existing?.phase === 'FINALIZING') {
    throw conflict('جارٍ تجهيز التسجيل النهائي، انتظر قليلاً');
  }
  if (existing?.phase === 'RECORDING') {
    return { status: 'already_active', state: publicState(existing), requestId };
  }

  const resuming = existing?.phase === 'PAUSED';
  const client = egressClient();
  const deadline = Date.now() + env.LIVEKIT_EGRESS_STATUS_TIMEOUT_MS;
  let started: EgressInfoLike;
  try {
    // Room Composite captures every published track (camera, microphone and
    // screen share) without audioOnly/videoOnly filters.
    started = await client.startRoomCompositeEgress(
      session.roomName,
      fileOutput(sessionId),
      { layout: env.LIVE_EGRESS_LAYOUT, encodingOptions: encodingOptions() },
    );
  } catch (error) {
    throw egressFailure(error, requestId);
  }
  if (!started.egressId) {
    throw new HttpError(502, 'EGRESS_UNAVAILABLE', 'Egress did not return an ID', { requestId });
  }
  const accepted = await waitForAcceptance(
    client,
    started.egressId,
    started,
    requestId,
    deadline,
  );

  const startedAt = new Date().toISOString();
  const nextState: RecordingControlState = {
    schemaVersion: 2,
    phase: 'RECORDING',
    generation: (existing?.generation ?? 0) + 1,
    segments: [
      ...(existing?.segments ?? []),
      {
        egressId: started.egressId,
        ordinal: (existing?.segments.length ?? 0) + 1,
        status: statusName(accepted.status),
        startedAt,
      },
    ],
    egressId: started.egressId,
    status: statusName(accepted.status),
    startedAt,
    requestId,
  };
  await persistState(session, nextState);
  return { status: resuming ? 'resumed' : 'started', state: publicState(nextState), requestId };
}

function markSegmentEnding(
  state: RecordingControlState,
  egressId: string,
  endedAt: string,
): RecordingSegment[] {
  return state.segments.map((segment) =>
    segment.egressId === egressId && !isRecordingTerminalStatus(segment.status)
      ? { ...segment, status: 'EGRESS_ENDING' as EgressStatusName, endedAt }
      : segment,
  );
}

async function performPause(
  sessionId: string,
  auth: AuthContext,
  requestId: string,
): Promise<RecordingPauseResult> {
  const session = await authorizeSession(sessionId, auth);
  const state = await readStateOrThrow(sessionId);

  if (state.phase === 'PAUSED') {
    return { status: 'already_paused', state: publicState(state), requestId };
  }
  if (state.phase !== 'RECORDING') {
    throw conflict('لا يوجد تسجيل نشط لإيقافه مؤقتاً');
  }

  try {
    await egressClient().stopEgress(state.egressId);
  } catch (error) {
    throw egressFailure(error, requestId);
  }

  // A signed webhook can arrive before stopEgress returns; re-read so its
  // recording key and terminal status are not overwritten by a stale snapshot.
  const latest = await readStateOrThrow(sessionId);
  const endedAt = new Date().toISOString();
  const segments = markSegmentEnding(latest, state.egressId, endedAt);
  const current = segments.find((segment) => segment.egressId === state.egressId);
  const paused: RecordingControlState = {
    ...latest,
    phase: 'PAUSED',
    status: current && isRecordingTerminalStatus(current.status) ? current.status : 'EGRESS_ENDING',
    segments,
    stoppedAt: latest.stoppedAt ?? endedAt,
    requestId,
  };
  await persistState(session, paused);
  return { status: 'paused', state: publicState(paused), requestId };
}

async function performStop(
  sessionId: string,
  auth: AuthContext,
  requestId: string,
): Promise<RecordingStopResult> {
  const session = await authorizeSession(sessionId, auth);
  const state = await readStateOrThrow(sessionId);

  if (state.phase === 'FINALIZING') {
    return { status: 'finalizing', state: publicState(state), requestId };
  }
  if (state.phase === 'FINALIZED' || state.phase === 'FAILED') {
    return { status: 'already_stopped', state: publicState(state), requestId };
  }

  if (state.phase === 'RECORDING') {
    try {
      await egressClient().stopEgress(state.egressId);
    } catch (error) {
      throw egressFailure(error, requestId);
    }
  }

  const latest = await readStateOrThrow(sessionId);
  const now = new Date().toISOString();
  const segments =
    state.phase === 'RECORDING'
      ? markSegmentEnding(latest, state.egressId, now)
      : latest.segments;
  const current = segments.find((segment) => segment.egressId === state.egressId);
  const stopping: RecordingControlState = {
    ...latest,
    phase: 'FINALIZING',
    status: current && isRecordingTerminalStatus(current.status) ? current.status : 'EGRESS_ENDING',
    segments,
    stoppedAt: latest.stoppedAt ?? now,
    finalizeRequestedAt: now,
    requestId,
  };
  await persistState(session, stopping);
  return { status: 'stopped', state: publicState(stopping), requestId };
}

/** Starts a recording, or resumes a paused one with a new Egress segment. */
export async function startRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStartResult> {
  return withLock(transitionLocks, sessionId, () =>
    performStart(sessionId, auth, randomUUID()),
  ) as Promise<RecordingStartResult>;
}

/** Explicit resume requires a paused recording; plain start also resumes for simplicity. */
export async function resumeRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStartResult> {
  return withLock(transitionLocks, sessionId, async () => {
    const existing = await readStateOrThrow(sessionId);
    if (existing.phase !== 'PAUSED') {
      throw conflict('لا يوجد تسجيل موقف مؤقتاً لاستئنافه');
    }
    return performStart(sessionId, auth, randomUUID());
  }) as Promise<RecordingStartResult>;
}

/** Pause closes the segment but keeps the session ready for another one. */
export async function pauseRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingPauseResult> {
  return withLock(transitionLocks, sessionId, () =>
    performPause(sessionId, auth, randomUUID()),
  ) as Promise<RecordingPauseResult>;
}

/**
 * Final stop: closes the segment and merges every segment into one MP4. The
 * merge runs in the background because ffmpeg must outlive the HTTP request.
 */
export async function stopRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStopResult> {
  const result = (await withLock(transitionLocks, sessionId, () =>
    performStop(sessionId, auth, randomUUID()),
  )) as RecordingStopResult;
  if (result.status === 'stopped') await scheduleFinalization(sessionId);
  return result;
}

export async function queryRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStatusResult> {
  const requestId = randomUUID();
  await authorizeSession(sessionId, auth);
  const state = await withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    return row ? parseState(row.payload) : null;
  });

  if (!state) {
    return {
      status: 'no_recording',
      state: idleState(),
      requestId,
      credentialsConfigured: livekitConfigured(),
    };
  }

  let status = state.status;
  // Only a live segment is refreshed from LiveKit. Paused/finalized states are
  // authoritative locally so a late Egress listing cannot rewrite them.
  if (state.phase === 'RECORDING' && state.egressId) {
    try {
      const listed = await egressClient().listEgress({ egressId: state.egressId });
      if (listed[0]) status = statusName(listed[0].status);
    } catch {
      // The persisted state remains the source of truth when LiveKit is unreachable.
    }
  }

  return {
    status,
    state: { ...publicState(state), status },
    requestId,
    credentialsConfigured: livekitConfigured(),
  };
}

// ---------------------------------------------------------------------------
// Finalization: once the last segment's webhook arrives, concatenate all
// segments into one MP4 and publish a single LIVE_RECORDING lesson.
// ---------------------------------------------------------------------------

export type FinalizeRecordingResult = {
  status: 'finalized' | 'waiting' | 'failed' | 'not_finalizing';
  reason?: string;
};

async function markFinalizationFailed(
  sessionId: string,
  state: RecordingControlState,
  reason: string,
): Promise<void> {
  const failed: RecordingControlState = {
    ...state,
    phase: 'FAILED',
    status: state.status === 'EGRESS_ENDING' ? 'EGRESS_ABORTED' : state.status,
    error: reason.slice(0, 300),
    mergedAt: new Date().toISOString(),
  };
  await persistStateForSessionId(sessionId, failed);
  await withSystem(async (tx) => {
    // AuditLog.actorId is a UUID with a User FK, so attribute system-triggered
    // failures to the session instructor instead of the literal 'system'.
    const session = await tx.liveSession.findUnique({
      where: { id: sessionId },
      select: { instructorId: true, schoolId: true },
    });
    if (!session) return;
    await writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action: 'LIVE_RECORDING_MERGE_FAILED',
      targetType: 'LiveSession',
      targetId: sessionId,
      metadata: { reason: failed.error, segments: state.segments.length },
    });
  });
}

async function persistStateForSessionId(
  sessionId: string,
  state: RecordingControlState,
): Promise<void> {
  await withSystem((tx) => {
    const payload = toJsonPayload(state);
    return tx.liveRecordingEvent.upsert({
      where: { eventKey: controlKey(sessionId) },
      create: {
        eventKey: controlKey(sessionId),
        egressId: state.egressId,
        eventType: CONTROL_EVENT_TYPE,
        status: state.status,
        payload,
      },
      update: {
        egressId: state.egressId,
        eventType: CONTROL_EVENT_TYPE,
        status: state.status,
        payload,
      },
    });
  });
}

async function performFinalize(sessionId: string): Promise<FinalizeRecordingResult> {
  const state = await readStateOrThrow(sessionId);
  if (state.phase !== 'FINALIZING') return { status: 'not_finalizing' };
  if (state.segments.some((segment) => !isRecordingTerminalStatus(segment.status))) {
    return { status: 'waiting' };
  }

  // Never publish a partial MP4. A missing key or a failed segment means the
  // recording is incomplete, even when other segments succeeded.
  const incomplete = state.segments.some(
    (segment) => segment.status !== 'EGRESS_COMPLETE' || !segment.recordingKey,
  );
  if (incomplete || !state.segments.length) {
    await markFinalizationFailed(sessionId, state, 'INCOMPLETE_SEGMENTS');
    return { status: 'failed', reason: 'INCOMPLETE_SEGMENTS' };
  }

  const keys = [...state.segments]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((segment) => segment.recordingKey!);
  if (!recordingMergeConfigured()) {
    await markFinalizationFailed(sessionId, state, 'MERGE_S3_NOT_CONFIGURED');
    return { status: 'failed', reason: 'MERGE_S3_NOT_CONFIGURED' };
  }

  let merged;
  try {
    merged = await mergeRecordingSegments(sessionId, state.generation, keys);
  } catch (error) {
    const reason = `MERGE_FAILED: ${(error as Error).message}`.slice(0, 300);
    await markFinalizationFailed(sessionId, state, reason);
    return { status: 'failed', reason };
  }

  const finalState: RecordingControlState = {
    ...state,
    phase: 'FINALIZED',
    status: 'EGRESS_COMPLETE',
    finalKey: merged.recordingKey,
    mergedAt: new Date().toISOString(),
  };

  await withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({ where: { id: sessionId } });
    if (!session) throw notFound('الجلسة غير موجودة');

    let module = await tx.module.findFirst({
      where: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE },
    });
    if (!module) {
      module = await tx.module.create({
        data: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE, order: 9999 },
      });
    }

    const title = `تسجيل الجلسة ${session.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}`;
    const existing = await tx.lesson.findFirst({
      where: { liveSessionId: sessionId, type: 'LIVE_RECORDING' },
      select: { id: true },
    });
    const lesson = existing
      ? await tx.lesson.update({
          where: { id: existing.id },
          data: {
            moduleId: module.id,
            title,
            videoKey: merged.recordingKey,
            ...(merged.durationSeconds ? { durationSeconds: merged.durationSeconds } : {}),
          },
        })
      : await tx.lesson.create({
          data: {
            moduleId: module.id,
            title,
            type: 'LIVE_RECORDING',
            videoKey: merged.recordingKey,
            ...(merged.durationSeconds ? { durationSeconds: merged.durationSeconds } : {}),
            liveSessionId: sessionId,
            order: await tx.lesson.count({ where: { moduleId: module.id } }),
          },
        });

    await tx.liveSession.update({
      where: { id: sessionId },
      data: { recordingKey: merged.recordingKey },
    });
    await tx.liveRecordingEvent.upsert({
      where: { eventKey: controlKey(sessionId) },
      create: {
        eventKey: controlKey(sessionId),
        egressId: state.egressId,
        eventType: CONTROL_EVENT_TYPE,
        status: finalState.status,
        payload: toJsonPayload({ ...finalState, lessonId: lesson.id }),
      },
      update: {
        egressId: state.egressId,
        eventType: CONTROL_EVENT_TYPE,
        status: finalState.status,
        payload: toJsonPayload({ ...finalState, lessonId: lesson.id }),
      },
    });
    await writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action: 'LIVE_RECORDING_ATTACHED',
      targetType: 'Lesson',
      targetId: lesson.id,
      metadata: {
        hasRecording: true,
        lessonId: lesson.id,
        merged: true,
        segments: state.segments.length,
      },
    });
    return lesson.id;
  });

  await notifyRecordingReady(sessionId).catch(() => undefined);
  return { status: 'finalized' };
}

/** Called after final stop and by the last Egress webhook; safe to call repeatedly. */
export async function tryFinalizeRecording(sessionId: string): Promise<FinalizeRecordingResult> {
  const previous = finalizeChains.get(sessionId) ?? Promise.resolve();
  const created = previous.catch(() => undefined).then(() => performFinalize(sessionId));
  finalizeChains.set(sessionId, created);
  void created
    .finally(() => {
      if (finalizeChains.get(sessionId) === created) finalizeChains.delete(sessionId);
    })
    .catch(() => undefined);
  return created;
}

/**
 * Restart recovery: persisted control rows are the source of truth. Any session
 * left in FINALIZING is submitted through the same guarded finalization path.
 */
export async function recoverPendingRecordingFinalizations(): Promise<void> {
  const rows = await withSystem((tx) =>
    tx.liveRecordingEvent.findMany({
      where: { eventType: CONTROL_EVENT_TYPE },
      select: { eventKey: true, payload: true },
    }),
  );
  const pending = rows.flatMap((row) => {
    const state = parseState(row.payload);
    if (state?.phase !== 'FINALIZING') return [];
    const prefix = `${controlKey('')}`;
    if (!row.eventKey.startsWith(prefix)) return [];
    const sessionId = row.eventKey.slice(prefix.length);
    return sessionId ? [sessionId] : [];
  });

  for (const sessionId of pending) {
    try {
      const result = await tryFinalizeRecording(sessionId);
      logger.info(
        { event: 'recording_finalization_recovery', sessionId, status: result.status },
        'Recovered pending recording finalization',
      );
    } catch (error) {
      logger.warn(
        { event: 'recording_finalization_recovery_failed', sessionId, message: (error as Error).message },
        'Could not recover recording finalization',
      );
    }
  }
}

export type RecordingRetryResult = {
  status: 'retrying' | 'not_failed';
  state: PublicRecordingState;
  requestId: string;
};

/** Re-queues a failed merge for the same host; no new Egress segment is started. */
export async function retryRecordingFinalization(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingRetryResult> {
  const requestId = randomUUID();
  const result = (await withLock(transitionLocks, sessionId, async () => {
    const session = await authorizeSession(sessionId, auth);
    const state = await readStateOrThrow(sessionId);
    if (state.phase !== 'FAILED') {
      return { status: 'not_failed' as const, state: publicState(state), requestId };
    }
    const now = new Date().toISOString();
    const retried: RecordingControlState = {
      ...state,
      phase: 'FINALIZING',
      finalizeRequestedAt: now,
      requestId,
      error: undefined,
    };
    await persistState(session, retried);
    return { status: 'retrying' as const, state: publicState(retried), requestId };
  })) as RecordingRetryResult;

  if (result.status === 'retrying') await scheduleFinalization(sessionId);
  return result;
}

/**
 * Only start a merge when every segment is already terminal. Otherwise the
 * terminal Egress webhook calls tryFinalizeRecording directly.
 */
async function scheduleFinalization(sessionId: string): Promise<void> {
  const state = await readStateOrThrow(sessionId).catch(() => null);
  if (!state || state.phase !== 'FINALIZING') return;
  if (!state.segments.every((segment) => isRecordingTerminalStatus(segment.status))) return;
  void tryFinalizeRecording(sessionId).catch((error: unknown) => {
    logger.warn(
      { event: 'recording_finalize_failed', message: (error as Error).message },
      'Recording finalization failed',
    );
  });
}

// ---------------------------------------------------------------------------
// Automatic recording tied to the live-session lifecycle. These helpers are
// called after the status change commits and must never throw into that flow.
// ---------------------------------------------------------------------------

const SYSTEM_AUTOMATION_AUTH: AuthContext = {
  userId: 'system',
  globalRole: 'PLATFORM_OWNER',
};

const RETRYABLE_AUTOMATION_ERRORS = new Set([
  'EGRESS_LIMIT_REACHED',
  'EGRESS_REQUEST_TIMEOUT',
]);

function safeAutomationFailure(error: unknown): RecordingAutomationResult {
  if (error instanceof HttpError) {
    const details =
      error.details && typeof error.details === 'object' && !Array.isArray(error.details)
        ? (error.details as Record<string, unknown>)
        : {};
    const retryable = RETRYABLE_AUTOMATION_ERRORS.has(error.code);
    return {
      status: 'failed',
      reason: `${error.code}: ${error.message}`.slice(0, 300),
      ...(typeof details.requestId === 'string' ? { requestId: details.requestId } : {}),
      ...(retryable ? { error: { code: error.code, retryable: true } } : {}),
    };
  }
  return { status: 'failed', reason: 'UNEXPECTED_ERROR' };
}

async function auditAutomation(
  session: LiveSession,
  action: string,
  result: RecordingAutomationResult,
): Promise<void> {
  await withSystem((tx) =>
    writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action,
      targetType: 'LiveSession',
      targetId: session.id,
      metadata: {
        status: result.status,
        ...(result.reason ? { reason: result.reason } : {}),
        ...(result.requestId ? { requestId: result.requestId } : {}),
        ...(result.error ? { errorCode: result.error.code } : {}),
      },
    }),
  );
}

async function skippedAutomation(
  session: LiveSession,
  action: string,
  reason: string,
): Promise<RecordingAutomationResult> {
  const result: RecordingAutomationResult = { status: 'skipped', reason };
  await auditAutomation(session, action, result);
  return result;
}

async function automationSession(sessionId: string): Promise<LiveSession | null> {
  return withSystem((tx) => tx.liveSession.findUnique({ where: { id: sessionId } }));
}

/** Starts recording when a session goes LIVE. Idempotent; never throws. */
export async function autoStartRecording(sessionId: string): Promise<RecordingAutomationResult> {
  const session = await automationSession(sessionId);
  if (!session) return { status: 'skipped', reason: 'SESSION_NOT_FOUND' };
  if (!livekitConfigured()) {
    return skippedAutomation(
      session,
      'LIVE_RECORDING_AUTO_SKIPPED',
      'LIVEKIT_CREDENTIALS_NOT_CONFIGURED',
    );
  }

  try {
    const started = (await withLock(transitionLocks, sessionId, () =>
      performStart(sessionId, SYSTEM_AUTOMATION_AUTH, randomUUID()),
    )) as RecordingStartResult;
    const result: RecordingAutomationResult = {
      status: started.status === 'resumed' ? 'started' : started.status,
      requestId: started.requestId,
    };
    await auditAutomation(session, 'LIVE_RECORDING_AUTO_START', result);
    return result;
  } catch (error) {
    const result = safeAutomationFailure(error);
    await auditAutomation(session, 'LIVE_RECORDING_AUTO_START_FAILED', result);
    return result;
  }
}

/** Stops an active recording when a session ends. Missing state is a no-op. */
export async function autoStopRecording(sessionId: string): Promise<RecordingAutomationResult> {
  const session = await automationSession(sessionId);
  if (!session) return { status: 'skipped', reason: 'SESSION_NOT_FOUND' };
  const existing = await withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    return row ? parseState(row.payload) : null;
  });
  // A paused recording still owns segments that must be merged on session end.
  if (
    !existing ||
    existing.phase === 'FINALIZED' ||
    existing.phase === 'FAILED' ||
    existing.phase === 'FINALIZING'
  ) {
    return { status: 'no_recording' };
  }

  try {
    const stopped = (await withLock(transitionLocks, sessionId, () =>
      performStop(sessionId, SYSTEM_AUTOMATION_AUTH, randomUUID()),
    )) as RecordingStopResult;
    if (stopped.status === 'stopped') await scheduleFinalization(sessionId);
    const result: RecordingAutomationResult = {
      status: stopped.status === 'finalizing' ? 'stopped' : stopped.status,
      requestId: stopped.requestId,
    };
    await auditAutomation(session, 'LIVE_RECORDING_AUTO_STOP', result);
    return result;
  } catch (error) {
    const result = safeAutomationFailure(error);
    await auditAutomation(session, 'LIVE_RECORDING_AUTO_STOP_FAILED', result);
    return result;
  }
}
