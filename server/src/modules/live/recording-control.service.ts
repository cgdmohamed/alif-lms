import { randomUUID } from 'node:crypto';
import type { LiveSession, Prisma } from '@prisma/client';
// agora-token is CommonJS: a default import avoids Node's named-export detection
// failing under tsx / ESM (the same pattern is used by the live service).
import agoraToken from 'agora-token';
import { withSystem, type Tx } from '../../db.js';
import { env, isDevelopment } from '../../env.js';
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
import { agoraUid } from './live.service.js';

const { RtcRole, RtcTokenBuilder } = agoraToken;

const CONTROL_EVENT_TYPE = 'recording:control';
const PLACEHOLDER_AGORA_ID = '00000000000000000000000000000000';
const PLACEHOLDER_CUSTOMER_ID = 'change-me-recording-customer-id';
const PLACEHOLDER_CUSTOMER_SECRET = 'change-me-recording-customer-secret';
const REQUEST_TIMEOUT_MS = 15_000;
const ALLOCATION_RETRY_LIMIT = 4;
const ACQUIRE_BASE_DELAY_MS = 3_000;
const ACQUIRE_MAX_DELAY_MS = 12_000;
const RETRY_AFTER_SECONDS = '15';

export type RecordingControlState = {
  resourceId: string;
  sid: string;
  startedAt: string;
  stoppedAt?: string;
  serverResponse?: unknown;
};

export type RecordingStartResult = {
  status: 'started' | 'already_active';
  state: RecordingControlState;
  requestId?: string;
};

export type RecordingStopResult = {
  status: 'stopped' | 'already_stopped';
  state: RecordingControlState;
  requestId?: string;
};

export type RecordingStatusResult = {
  status: 'ACTIVE' | 'STOPPED';
  state: RecordingControlState;
  agora: Record<string, unknown>;
  requestId: string;
  credentialsConfigured: boolean;
};

/** Result of the automatic start/stop tied to the live-session lifecycle. */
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
  /** Correlation ID sent to Agora in `x-request-id`; safe for support tickets. */
  requestId?: string;
  /** Agora's own request ID from the response body, when provided. */
  agoraRequestId?: string;
  /** Explicit machine-readable error for retryable Agora failures. */
  error?: { code: string; retryable: boolean };
};

export type StartRecordingOptions = {
  /** Absolute URL of the existing /live/recordings/callback webhook. */
  callbackUrl?: string;
};

const startLocks = new Map<string, Promise<RecordingStartResult>>();
const stopLocks = new Map<string, Promise<RecordingStopResult>>();

function controlKey(sessionId: string): string {
  return `recording:control:${sessionId}`;
}

/** One in-process lock per caller/session; the unique DB event key covers other processes. */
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

function parseState(payload: Prisma.JsonValue): RecordingControlState | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const value = payload as unknown as Record<string, unknown>;
  if (
    typeof value.resourceId !== 'string' ||
    typeof value.sid !== 'string' ||
    typeof value.startedAt !== 'string'
  ) {
    return null;
  }
  return {
    resourceId: value.resourceId,
    sid: value.sid,
    startedAt: value.startedAt,
    ...(typeof value.stoppedAt === 'string' ? { stoppedAt: value.stoppedAt } : {}),
    ...('serverResponse' in value ? { serverResponse: value.serverResponse } : {}),
  };
}

function toJsonPayload(state: RecordingControlState): Prisma.InputJsonValue {
  // The state is built from strings and JSON.parse output only.
  return state as unknown as Prisma.InputJsonValue;
}

function readControlRow(tx: Tx, sessionId: string) {
  return tx.liveRecordingEvent.findUnique({ where: { eventKey: controlKey(sessionId) } });
}

async function loadSession(tx: Tx, sessionId: string, auth: AuthContext): Promise<LiveSession> {
  const session = await tx.liveSession.findUnique({ where: { id: sessionId } });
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

function apiBaseUrl(): string {
  const region = env.AGORA_RECORDING_REGION?.trim();
  if (!region) return 'https://api.agora.io';
  const host = region.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `https://${host}`;
}

function basicAuthValue(): string {
  // Built locally and never logged: the secret must not appear in errors or responses.
  return Buffer.from(
    `${env.AGORA_RECORDING_CUSTOMER_ID}:${env.AGORA_RECORDING_CUSTOMER_SECRET}`,
  ).toString('base64');
}

type AgoraErrorBody = { reason?: string; agoraRequestId?: string };

function safeAgoraError(text: string): AgoraErrorBody {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    let reason: string | undefined;
    for (const key of ['reason', 'message', 'error'] as const) {
      const value = record[key];
      if (typeof value === 'string') {
        reason = value.slice(0, 300);
        break;
      }
    }
    const responseRequestId = record.requestId;
    return {
      ...(reason ? { reason } : {}),
      ...(typeof responseRequestId === 'string' ? { agoraRequestId: responseRequestId } : {}),
    };
  } catch {
    return {};
  }
}

async function callAgora<T extends Record<string, unknown>>(
  method: 'GET' | 'POST',
  path: string,
  requestId: string,
  body?: Record<string, unknown>,
): Promise<{ data: T; requestId: string }> {
  let response: Awaited<ReturnType<typeof fetch>>;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${basicAuthValue()}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-request-id': requestId,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    throw new HttpError(
      timedOut ? 504 : 502,
      timedOut ? 'CLOUD_RECORDING_REQUEST_TIMEOUT' : 'AGORA_RECORDING_UNAVAILABLE',
      timedOut ? 'Agora Cloud Recording request timed out' : 'Agora Cloud Recording request failed',
      { requestId, correlationId: requestId },
    );
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    throw new HttpError(502, 'AGORA_RECORDING_UNAVAILABLE', 'Could not read Agora response', {
      requestId,
    });
  }

  if (!response.ok) {
    const errorBody = safeAgoraError(text);
    throw new HttpError(
      502,
      'AGORA_RECORDING_ERROR',
      `Agora Cloud Recording ${method} ${path} failed (${response.status})`,
      {
        requestId,
        correlationId: requestId,
        status: response.status,
        ...errorBody,
      },
    );
  }

  let parsed: unknown = {};
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new HttpError(502, 'AGORA_RECORDING_ERROR', 'Agora returned invalid JSON', {
        requestId,
      });
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(502, 'AGORA_RECORDING_ERROR', 'Agora returned an unexpected response', {
      requestId,
    });
  }
  return { data: parsed as T, requestId };
}

/** Agora documents these as transient acquire failures; retry with bounded jittered backoff. */
const ACQUIRE_RETRY_REASONS = new Set(['allocate_timeout', 'Failed to allocate worker']);

type AcquireLogContext = {
  channel: string;
  uid: string;
  host: string;
  region?: string;
};

function agoraFailureDetails(error: unknown): Record<string, unknown> {
  if (!(error instanceof HttpError)) return {};
  const details: unknown = error.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return {};
  return { ...(details as Record<string, unknown>) };
}

function allocationUnavailable(details: Record<string, unknown>): HttpError {
  return new HttpError(
    503,
    'CLOUD_RECORDING_ALLOCATION_TIMEOUT',
    'Cloud recording allocation unavailable',
    { ...details, retryable: true },
    { 'Retry-After': RETRY_AFTER_SECONDS },
  );
}

function retryDelay(attempt: number): number {
  const ceiling = Math.min(ACQUIRE_BASE_DELAY_MS * 2 ** attempt, ACQUIRE_MAX_DELAY_MS);
  // 50–100% jitter avoids synchronized retry storms while keeping a bounded wait.
  return Math.round(ceiling * (0.5 + Math.random() * 0.5));
}

async function withAgoraRetry<T>(
  context: AcquireLogContext,
  fn: (correlationId: string) => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= ALLOCATION_RETRY_LIMIT; attempt += 1) {
    const correlationId = randomUUID();
    const startedAt = new Date().toISOString();
    const started = Date.now();
    logger.info(
      {
        event: 'agora_acquire_attempt',
        attempt,
        startedAt,
        channel: context.channel,
        uid: context.uid,
        host: context.host,
        region: context.region,
        correlationId,
      },
      'Agora acquire attempt',
    );

    try {
      const result = await fn(correlationId);
      logger.info(
        {
          event: 'agora_acquire_succeeded',
          attempt,
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          channel: context.channel,
          uid: context.uid,
          host: context.host,
          region: context.region,
          correlationId,
        },
        'Agora acquire succeeded',
      );
      return result;
    } catch (error) {
      lastError = error;
      const details = agoraFailureDetails(error);
      const reason = typeof details.reason === 'string' ? details.reason : undefined;
      logger.warn(
        {
          event: 'agora_acquire_failed',
          attempt,
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          channel: context.channel,
          uid: context.uid,
          host: context.host,
          region: context.region,
          correlationId,
          agoraRequestId: details.agoraRequestId,
          status: details.status,
          reason,
        },
        'Agora acquire failed',
      );

      const retryable = Boolean(reason && ACQUIRE_RETRY_REASONS.has(reason));
      if (!retryable || attempt === ALLOCATION_RETRY_LIMIT) {
        if (retryable) {
          throw allocationUnavailable({
            ...details,
            correlationId,
            attempts: attempt,
            startedAt,
            finishedAt: new Date().toISOString(),
          });
        }
        throw error;
      }

      const delay = retryDelay(attempt - 1);
      logger.info(
        {
          event: 'agora_acquire_retry_scheduled',
          attempt,
          delayMs: delay,
          channel: context.channel,
          uid: context.uid,
          host: context.host,
          region: context.region,
          correlationId,
        },
        'Scheduling Agora acquire retry',
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function requiredString(value: unknown, field: string, requestId: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new HttpError(502, 'AGORA_RECORDING_ERROR', `Agora response is missing ${field}`, {
      requestId,
    });
  }
  return value;
}

function storageConfig(): Prisma.InputJsonValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(env.AGORA_RECORDING_STORAGE_CONFIG);
  } catch {
    throw badRequest('AGORA_RECORDING_STORAGE_CONFIG must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw badRequest('AGORA_RECORDING_STORAGE_CONFIG must be a JSON object');
  }
  return parsed as Prisma.InputJsonValue;
}

function recordingToken(channel: string, uid: number): string | undefined {
  if (env.AGORA_APP_ID === PLACEHOLDER_AGORA_ID) return undefined;
  const expiry = Math.floor(Date.now() / 1000) + env.AGORA_TOKEN_TTL;
  // The recording client publishes with the instructor's deterministic RTC uid.
  return RtcTokenBuilder.buildTokenWithUid(
    env.AGORA_APP_ID,
    env.AGORA_APP_CERTIFICATE,
    channel,
    uid,
    RtcRole.PUBLISHER,
    expiry,
    expiry,
  );
}

function credentialsConfigured(): boolean {
  return (
    env.AGORA_RECORDING_CUSTOMER_ID !== PLACEHOLDER_CUSTOMER_ID &&
    env.AGORA_RECORDING_CUSTOMER_SECRET !== PLACEHOLDER_CUSTOMER_SECRET &&
    env.AGORA_APP_ID !== PLACEHOLDER_AGORA_ID
  );
}

function appPath(): string {
  return `/v1/apps/${encodeURIComponent(env.AGORA_APP_ID)}/cloud_recording`;
}

async function persistState(
  sessionId: string,
  session: LiveSession,
  state: RecordingControlState,
): Promise<void> {
  const eventKey = controlKey(sessionId);
  const payload = toJsonPayload(state);
  await withSystem(async (tx) => {
    await tx.liveRecordingEvent.upsert({
      where: { eventKey },
      create: {
        eventKey,
        sid: state.sid,
        channel: session.agoraChannel,
        eventType: CONTROL_EVENT_TYPE,
        payload,
      },
      update: {
        sid: state.sid,
        channel: session.agoraChannel,
        eventType: CONTROL_EVENT_TYPE,
        payload,
      },
    });
  });
}

async function performStart(
  sessionId: string,
  auth: AuthContext,
  options: StartRecordingOptions,
  requestId: string,
): Promise<RecordingStartResult> {
  const prepared = await withSystem(async (tx) => {
    const session = await loadSession(tx, sessionId, auth);
    if (session.status === 'ENDED' || session.status === 'CANCELLED') {
      throw conflict('لا يمكن بدء تسجيل لجلسة منتهية أو ملغية');
    }
    const row = await readControlRow(tx, sessionId);
    const state = row ? parseState(row.payload) : null;
    return { session, active: state && !state.stoppedAt ? state : null };
  });

  if (prepared.active) return { status: 'already_active', state: prepared.active };

  const uid = agoraUid(prepared.session.instructorId);
  const token = recordingToken(prepared.session.agoraChannel, uid);
  // Agora requires acquire.startParameter and start.clientRequest to carry the
  // same values; sending both also improves availability and load balancing.
  // The clients join in live-broadcasting mode, so channelType must be 1.
  const recordingParameters: Record<string, unknown> = {
    ...(token ? { token } : {}),
    storageConfig: storageConfig(),
    recordingConfig: {
      channelType: 1,
      streamTypes: 2,
      audioProfile: 1,
      videoStreamType: 0,
      maxIdleTime: 30,
    },
    recordingFileConfig: { avFileType: ['hls', 'mp4'] },
  };
  const acquireClientRequest: Record<string, unknown> = {
    scene: 0,
    resourceExpiredHour: 24,
    startParameter: recordingParameters,
  };
  const region = env.AGORA_RECORDING_SERVICE_REGION;
  if (region) acquireClientRequest.region = region;
  const channel = prepared.session.agoraChannel;
  const recordingUid = String(uid);
  const acquire = await withAgoraRetry(
    { channel, uid: recordingUid, host: apiBaseUrl(), ...(region ? { region } : {}) },
    (correlationId) =>
      callAgora<{ resourceId?: unknown }>('POST', `${appPath()}/acquire`, correlationId, {
        cname: channel,
        uid: recordingUid,
        clientRequest: acquireClientRequest,
      }),
  );
  const resourceId = requiredString(acquire.data.resourceId, 'resourceId', acquire.requestId);

  const clientRequest: Record<string, unknown> = { ...recordingParameters };
  if (options.callbackUrl) {
    clientRequest.callback = {
      url: options.callbackUrl,
      method: 'POST',
      successArgs: JSON.stringify({ sessionId }),
      failArgs: JSON.stringify({ sessionId }),
    };
  }

  const started = await callAgora<{ sid?: unknown; serverResponse?: unknown }>(
    'POST',
    `${appPath()}/resourceid/${encodeURIComponent(resourceId)}/mode/mix/start`,
    requestId,
    {
      cname: prepared.session.agoraChannel,
      uid: String(uid),
      clientRequest,
    },
  );
  const sid = requiredString(started.data.sid, 'sid', requestId);
  const state: RecordingControlState = {
    resourceId,
    sid,
    startedAt: new Date().toISOString(),
    serverResponse: started.data.serverResponse ?? null,
  };

  await persistState(sessionId, prepared.session, state);
  return { status: 'started', state, requestId };
}

async function performStop(
  sessionId: string,
  auth: AuthContext,
  requestId: string,
): Promise<RecordingStopResult> {
  const prepared = await withSystem(async (tx) => {
    const session = await loadSession(tx, sessionId, auth);
    const row = await readControlRow(tx, sessionId);
    if (!row) throw notFound('لم يتم بدء تسجيل لهذه الجلسة');
    const state = parseState(row.payload);
    if (!state) throw badRequest('حالة التحكم بالتسجيل غير صالحة');
    return { session, state };
  });

  if (prepared.state.stoppedAt) {
    return { status: 'already_stopped', state: prepared.state };
  }

  const stopped = await callAgora<{ serverResponse?: unknown }>(
    'POST',
    `${appPath()}/resourceid/${encodeURIComponent(prepared.state.resourceId)}/sid/${encodeURIComponent(prepared.state.sid)}/mode/mix/stop`,
    requestId,
    {
      cname: prepared.session.agoraChannel,
      uid: String(agoraUid(prepared.session.instructorId)),
      clientRequest: {},
    },
  );

  const state: RecordingControlState = {
    ...prepared.state,
    stoppedAt: new Date().toISOString(),
    serverResponse: stopped.data.serverResponse ?? prepared.state.serverResponse ?? null,
  };
  await persistState(sessionId, prepared.session, state);
  return { status: 'stopped', state, requestId };
}

/** Idempotent start: an existing un-stopped control state is returned without calling Agora. */
export async function startRecording(
  sessionId: string,
  auth: AuthContext,
  options: StartRecordingOptions = {},
): Promise<RecordingStartResult> {
  // Authorize before joining the session-wide lock so an unauthorized caller can
  // never piggyback on another user's in-flight Agora request.
  await withSystem(async (tx) => {
    await loadSession(tx, sessionId, auth);
  });
  return withLock(startLocks, sessionId, () =>
    performStart(sessionId, auth, options, randomUUID()),
  );
}

/** Idempotent stop: a missing state is a 404, an already-stopped state is returned as-is. */
export async function stopRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStopResult> {
  await withSystem(async (tx) => {
    await loadSession(tx, sessionId, auth);
  });
  return withLock(stopLocks, sessionId, () => performStop(sessionId, auth, randomUUID()));
}

/** Queries Agora using the persisted resourceId/sid; requires an existing control state. */
export async function queryRecording(
  sessionId: string,
  auth: AuthContext,
): Promise<RecordingStatusResult> {
  const requestId = randomUUID();
  const state = await withSystem(async (tx) => {
    await loadSession(tx, sessionId, auth);
    const row = await readControlRow(tx, sessionId);
    if (!row) throw notFound('لم يتم بدء تسجيل لهذه الجلسة');
    const parsed = parseState(row.payload);
    if (!parsed) throw badRequest('حالة التحكم بالتسجيل غير صالحة');
    return parsed;
  });

  const queried = await callAgora<Record<string, unknown>>(
    'GET',
    `${appPath()}/resourceid/${encodeURIComponent(state.resourceId)}/sid/${encodeURIComponent(state.sid)}/mode/mix/query`,
    requestId,
  );
  return {
    status: state.stoppedAt ? 'STOPPED' : 'ACTIVE',
    state,
    agora: queried.data,
    requestId,
    credentialsConfigured: credentialsConfigured(),
  };
}

// ---------------------------------------------------------------------------
// Automatic recording tied to the live-session lifecycle.
//
// These helpers are called only after the start/end endpoint has authorized the
// actor and committed the status change. They must never throw into that flow:
// Agora outages must not prevent a session from starting or ending.
// ---------------------------------------------------------------------------

const SYSTEM_AUTOMATION_AUTH: AuthContext = {
  userId: 'system',
  globalRole: 'PLATFORM_OWNER',
};

async function loadAutomationContext(sessionId: string) {
  return withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({ where: { id: sessionId } });
    if (!session) return null;
    const row = await readControlRow(tx, sessionId);
    return { session, state: row ? parseState(row.payload) : null };
  });
}

const RETRYABLE_AUTOMATION_ERRORS = new Set([
  'CLOUD_RECORDING_ALLOCATION_TIMEOUT',
  'CLOUD_RECORDING_REQUEST_TIMEOUT',
]);

function safeAutomationFailure(error: unknown): RecordingAutomationResult {
  if (error instanceof HttpError) {
    const details: unknown = error.details;
    const record =
      typeof details === 'object' && details !== null && !Array.isArray(details)
        ? (details as Record<string, unknown>)
        : {};
    const requestId = record.requestId;
    const agoraRequestId = record.agoraRequestId;
    const providerReason = typeof record.reason === 'string' ? record.reason : undefined;
    const retryable = RETRYABLE_AUTOMATION_ERRORS.has(error.code);
    return {
      status: 'failed',
      reason: `${error.code}: ${error.message}${providerReason ? `: ${providerReason}` : ''}`.slice(
        0,
        300,
      ),
      ...(typeof requestId === 'string' ? { requestId } : {}),
      ...(typeof agoraRequestId === 'string' ? { agoraRequestId } : {}),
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
        ...(result.agoraRequestId ? { agoraRequestId: result.agoraRequestId } : {}),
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

/** Starts recording when a session goes LIVE. Idempotent; never throws. */
export async function autoStartRecording(
  sessionId: string,
  callbackUrl?: string,
): Promise<RecordingAutomationResult> {
  const context = await loadAutomationContext(sessionId);
  if (!context) return { status: 'skipped', reason: 'SESSION_NOT_FOUND' };

  // Development bypass: exercise the full Agora path locally even with
  // placeholder credentials (the request will fail at Agora and be reported as
  // `failed`, which is useful for testing the automation flow).
  if (!isDevelopment && !credentialsConfigured()) {
    return skippedAutomation(
      context.session,
      'LIVE_RECORDING_AUTO_SKIPPED',
      'AGORA_CREDENTIALS_NOT_CONFIGURED',
    );
  }
  if (!callbackUrl?.trim()) {
    return skippedAutomation(
      context.session,
      'LIVE_RECORDING_AUTO_SKIPPED',
      'AGORA_RECORDING_CALLBACK_URL_MISSING',
    );
  }

  try {
    const started = await withLock(startLocks, sessionId, () =>
      performStart(sessionId, SYSTEM_AUTOMATION_AUTH, { callbackUrl }, randomUUID()),
    );
    const result: RecordingAutomationResult = {
      status: started.status,
      ...(started.requestId ? { requestId: started.requestId } : {}),
    };
    await auditAutomation(context.session, 'LIVE_RECORDING_AUTO_START', result);
    return result;
  } catch (error) {
    const result = safeAutomationFailure(error);
    await auditAutomation(context.session, 'LIVE_RECORDING_AUTO_START_FAILED', result);
    return result;
  }
}

/** Stops an active recording when a session ends. Missing state is a no-op; never throws. */
export async function autoStopRecording(sessionId: string): Promise<RecordingAutomationResult> {
  const context = await loadAutomationContext(sessionId);
  if (!context) return { status: 'skipped', reason: 'SESSION_NOT_FOUND' };
  if (!context.state || context.state.stoppedAt) return { status: 'no_recording' };

  try {
    const stopped = await withLock(stopLocks, sessionId, () =>
      performStop(sessionId, SYSTEM_AUTOMATION_AUTH, randomUUID()),
    );
    const result: RecordingAutomationResult = {
      status: stopped.status,
      ...(stopped.requestId ? { requestId: stopped.requestId } : {}),
    };
    await auditAutomation(context.session, 'LIVE_RECORDING_AUTO_STOP', result);
    return result;
  } catch (error) {
    const result = safeAutomationFailure(error);
    await auditAutomation(context.session, 'LIVE_RECORDING_AUTO_STOP_FAILED', result);
    return result;
  }
}
