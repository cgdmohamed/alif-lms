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
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import {
  badRequest,
  conflict,
  forbidden,
  HttpError,
  notFound,
} from '../../utils/http-error.js';
import { liveDbContext } from './live.service.js';
import { livekitConfigured } from './livekit.service.js';

const CONTROL_EVENT_TYPE = 'recording:control';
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

export type RecordingControlState = {
  egressId: string;
  status: EgressStatusName;
  startedAt: string;
  stoppedAt?: string;
  requestId?: string;
};

export type PublicRecordingState = {
  status: EgressStatusName;
  startedAt: string;
  stoppedAt?: string;
};

export type RecordingStartResult = {
  status: 'started' | 'already_active';
  state: PublicRecordingState;
  requestId: string;
};

export type RecordingStopResult = {
  status: 'stopped' | 'already_stopped';
  state: PublicRecordingState;
  requestId: string;
};

export type RecordingStatusResult = {
  status: EgressStatusName;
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

const startLocks = new Map<string, Promise<RecordingStartResult>>();
const stopLocks = new Map<string, Promise<RecordingStopResult>>();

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

function statusName(status: number | string | undefined): EgressStatusName {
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

function publicState(state: RecordingControlState): PublicRecordingState {
  return {
    status: state.status,
    startedAt: state.startedAt,
    ...(state.stoppedAt ? { stoppedAt: state.stoppedAt } : {}),
  };
}

function parseState(payload: Prisma.JsonValue): RecordingControlState | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const value = payload as Record<string, unknown>;
  if (
    typeof value.egressId !== 'string' ||
    typeof value.startedAt !== 'string' ||
    typeof value.status !== 'string'
  ) {
    return null;
  }
  return {
    egressId: value.egressId,
    status: statusName(value.status),
    startedAt: value.startedAt,
    ...(typeof value.stoppedAt === 'string' ? { stoppedAt: value.stoppedAt } : {}),
    ...(typeof value.requestId === 'string' ? { requestId: value.requestId } : {}),
  };
}

function toJsonPayload(state: RecordingControlState): Prisma.InputJsonValue {
  return state as unknown as Prisma.InputJsonValue;
}

function readControlRow(tx: Tx, sessionId: string) {
  return tx.liveRecordingEvent.findUnique({ where: { eventKey: controlKey(sessionId) } });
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
  // Any unfinished control record blocks a second request. An explicit stop
  // stamps stoppedAt and closes the segment; a later start creates a new
  // Egress job and a new MP4 rather than resuming or overwriting the old file.
  if (existing && !existing.stoppedAt) {
    return { status: 'already_active', state: publicState(existing), requestId };
  }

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

  const state: RecordingControlState = {
    egressId: started.egressId,
    status: statusName(accepted.status),
    startedAt: new Date().toISOString(),
    requestId,
  };
  await persistState(session, state);
  return { status: 'started', state: publicState(state), requestId };
}

async function performStop(
  sessionId: string,
  auth: AuthContext,
  requestId: string,
): Promise<RecordingStopResult> {
  const session = await authorizeSession(sessionId, auth);
  const state = await withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    if (!row) throw notFound('لم يتم بدء تسجيل لهذه الجلسة');
    const parsed = parseState(row.payload);
    if (!parsed) throw badRequest('حالة التحكم بالتسجيل غير صالحة');
    return parsed;
  });

  if (state.stoppedAt) {
    return { status: 'already_stopped', state: publicState(state), requestId };
  }

  try {
    await egressClient().stopEgress(state.egressId);
  } catch (error) {
    throw egressFailure(error, requestId);
  }

  const stopped: RecordingControlState = {
    ...state,
    status: 'EGRESS_ENDING',
    stoppedAt: new Date().toISOString(),
    requestId,
  };
  await persistState(session, stopped);
  return { status: 'stopped', state: publicState(stopped), requestId };
}

/** Idempotent start; an active Egress is returned without creating a second one. */
export async function startRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStartResult> {
  return withLock(startLocks, sessionId, () => performStart(sessionId, auth, randomUUID()));
}

/** Idempotent stop; a missing state is a 404, an already-stopped state is returned as-is. */
export async function stopRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStopResult> {
  return withLock(stopLocks, sessionId, () => performStop(sessionId, auth, randomUUID()));
}

export async function queryRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStatusResult> {
  const requestId = randomUUID();
  const state = await withSystem(async (tx) => {
    const row = await readControlRow(tx, sessionId);
    if (!row) throw notFound('لم يتم بدء تسجيل لهذه الجلسة');
    const parsed = parseState(row.payload);
    if (!parsed) throw badRequest('حالة التحكم بالتسجيل غير صالحة');
    return parsed;
  });
  await authorizeSession(sessionId, auth);

  let status = state.status;
  try {
    const listed = await egressClient().listEgress({ egressId: state.egressId });
    if (listed[0]) status = statusName(listed[0].status);
  } catch {
    // The persisted state remains the source of truth when LiveKit is unreachable.
  }

  return {
    status,
    state: { ...publicState(state), status },
    requestId,
    credentialsConfigured: livekitConfigured(),
  };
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
    const started = await withLock(startLocks, sessionId, () =>
      performStart(sessionId, SYSTEM_AUTOMATION_AUTH, randomUUID()),
    );
    const result: RecordingAutomationResult = {
      status: started.status,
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
  if (!existing || existing.stoppedAt) return { status: 'no_recording' };

  try {
    const stopped = await withLock(stopLocks, sessionId, () =>
      performStop(sessionId, SYSTEM_AUTOMATION_AUTH, randomUUID()),
    );
    const result: RecordingAutomationResult = {
      status: stopped.status,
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
