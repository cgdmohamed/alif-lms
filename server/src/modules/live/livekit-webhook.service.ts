import { createHash } from 'node:crypto';
import { LiveParticipantRole, Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { logger } from '../../middleware/logger.js';
import { notifyRecordingReady } from '../notifications/notification.events.js';
import { badRequest, unauthorized } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { recordingRetentionExpiry } from './live-playback.service.js';
import { webhookReceiver } from './livekit.service.js';
import {
  applyEgressEvent,
  isRecordingTerminalStatus,
  statusName as egressStatusName,
  tryFinalizeRecording,
} from './recording-control.service.js';

const LIVE_RECORDINGS_MODULE = 'تسجيلات الللايف';
const CONTROL_PREFIX = 'recording:control:';
const EGRESS_STATUS_NAMES = [
  'EGRESS_STARTING',
  'EGRESS_ACTIVE',
  'EGRESS_ENDING',
  'EGRESS_COMPLETE',
  'EGRESS_FAILED',
  'EGRESS_ABORTED',
  'EGRESS_LIMIT_REACHED',
] as const;

type CallbackRecord = Record<string, unknown>;

type EgressResult = {
  filename?: string;
  location?: string;
  uri?: string;
};

type EgressInfo = {
  egressId?: string;
  roomName?: string;
  status?: string | number;
  error?: string;
  startedAt?: string;
  endedAt?: string;
  fileResults?: EgressResult[];
  file?: EgressResult;
};

type ParticipantInfo = {
  identity?: string;
  name?: string;
  attributes?: Record<string, string>;
};

type WebhookPayload = {
  event?: string;
  egressInfo?: EgressInfo;
  participant?: ParticipantInfo;
  room?: unknown;
};

type WebhookResult = {
  status: 'processed' | 'duplicate' | 'ignored';
  event?: string;
  egressId?: string;
  eventId?: string;
  reason?: string;
};

function asRecord(value: unknown): CallbackRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as CallbackRecord)
    : undefined;
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function egressInfoFrom(payload: WebhookPayload): EgressInfo | undefined {
  const info = asRecord(payload.egressInfo);
  if (!info) return undefined;
  return {
    egressId: asText(info.egressId),
    roomName: asText(info.roomName),
    status: typeof info.status === 'string' || typeof info.status === 'number' ? info.status : undefined,
    error: asText(info.error),
    startedAt: asText(info.startedAt),
    endedAt: asText(info.endedAt),
    fileResults: Array.isArray(info.fileResults)
      ? info.fileResults.map((item) => {
          const result = asRecord(item);
          return {
            filename: result ? asText(result.filename) : undefined,
            location: result ? asText(result.location) : undefined,
            uri: result ? asText(result.uri) : undefined,
          };
        })
      : undefined,
    file: (() => {
      const file = asRecord(info.file);
      return file
        ? {
            filename: asText(file.filename),
            location: asText(file.location),
            uri: asText(file.uri),
          }
        : undefined;
    })(),
  };
}

function participantFrom(payload: WebhookPayload): ParticipantInfo | undefined {
  const participant = asRecord(payload.participant);
  if (!participant) return undefined;
  const attributes = asRecord(participant.attributes);
  const cleanAttributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (typeof value === 'string') cleanAttributes[key] = value;
  }
  return {
    identity: asText(participant.identity),
    name: asText(participant.name),
    attributes: cleanAttributes,
  };
}

function normalizeStatus(value: string | number | undefined): string {
  if (typeof value === 'string') {
    const upper = value.toUpperCase();
    return upper.startsWith('EGRESS_') ? upper : `EGRESS_${upper}`;
  }
  if (typeof value === 'number' && EGRESS_STATUS_NAMES[value]) return EGRESS_STATUS_NAMES[value];
  return 'EGRESS_UNKNOWN';
}

function statusRank(status: string): number {
  const index = EGRESS_STATUS_NAMES.indexOf(status as (typeof EGRESS_STATUS_NAMES)[number]);
  return index < 0 ? -1 : index;
}

function controlEventKey(sessionId: string): string {
  return `${CONTROL_PREFIX}${sessionId}`;
}

export function recordingKeyFrom(results: EgressResult[]): string | undefined {
  for (const result of results) {
    // Egress owns the S3 key prefix. `filename` is the request filepath and can
    // omit it; `location`/`uri` is the actual stored object URL and must win.
    for (const raw of [result.location, result.uri, result.filename]) {
      if (!raw) continue;
      let value = raw;
      if (/^s3:\/\//i.test(value)) {
        value = value.replace(/^s3:\/\/[^/]+\/?/i, '');
      } else if (/^https?:\/\//i.test(value)) {
        try {
          value = new URL(value).pathname.replace(/^\/+/, '');
        } catch {
          continue;
        }
      }
      value = value.replace(/^\/+/, '');
      try {
        value = decodeURIComponent(value);
      } catch {
        // Keep the raw path when it contains malformed escapes.
      }
      if (value) return value;
    }
  }
  return undefined;
}

function parseState(payload: Prisma.JsonValue): CallbackRecord | undefined {
  return asRecord(payload);
}

function eventHash(...parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function roleFromText(value: string | undefined): LiveParticipantRole {
  if (value === 'HOST' || value === 'COHOST') return value as LiveParticipantRole;
  return 'LEARNER';
}

/** Device-scoped connection periods; the LiveAttendance summary stays one row per user. */
export async function recordAttendanceInterval(
  tx: Tx,
  event: 'joined' | 'left',
  input: {
    sessionId: string;
    schoolId: string;
    courseRunId?: string | null;
    userId: string;
    identity: string;
    role: LiveParticipantRole;
    deviceId?: string;
  },
): Promise<void> {
  const now = new Date();
  if (event === 'joined') {
    const open = await tx.liveAttendanceInterval.findFirst({
      where: { sessionId: input.sessionId, identity: input.identity, leftAt: null },
      select: { id: true },
    });
    if (open) {
      await tx.liveAttendanceInterval.update({
        where: { id: open.id },
        data: {
          courseRunId: input.courseRunId,
          lastSeenAt: now,
          role: input.role,
          deviceId: input.deviceId,
        },
      });
      return;
    }
    await tx.liveAttendanceInterval.create({
      data: {
        schoolId: input.schoolId,
        sessionId: input.sessionId,
        courseRunId: input.courseRunId,
        userId: input.userId,
        identity: input.identity,
        role: input.role,
        deviceId: input.deviceId,
        joinedAt: now,
        lastSeenAt: now,
      },
    });
    return;
  }
  await tx.liveAttendanceInterval.updateMany({
    where: { sessionId: input.sessionId, identity: input.identity, leftAt: null },
    data: { leftAt: now, lastSeenAt: now },
  });
}

async function processParticipantEvent(
  event: string,
  participant: ParticipantInfo | undefined,
  payload: WebhookPayload,
): Promise<WebhookResult> {
  const attributes = participant?.attributes ?? {};
  const userId = attributes.userId;
  if (!userId || !participant?.identity) {
    return { status: 'ignored', event, reason: 'NO_USER_ATTRIBUTE' };
  }

  const roomName = asText(asRecord(payload.room)?.name);
  const sessionId = attributes.sessionId;
  if (!sessionId && !roomName) return { status: 'ignored', event, reason: 'NO_SESSION' };

  await withSystem(async (tx) => {
    const session = await tx.liveSession.findFirst({
      where: sessionId ? { id: sessionId } : { roomName: roomName! },
      select: { id: true, schoolId: true, courseRunId: true },
    });
    if (!session) return;
    const role = roleFromText(attributes.participantRole);

    if (event === 'participant_joined') {
      await tx.liveAttendance.upsert({
        where: { sessionId_userId: { sessionId: session.id, userId } },
        create: {
          sessionId: session.id,
          schoolId: session.schoolId,
          courseRunId: session.courseRunId,
          userId,
          role,
          identity: participant.identity!,
          deviceId: attributes.deviceId,
          lastSeenAt: new Date(),
          leftAt: null,
        },
        update: {
          courseRunId: session.courseRunId,
          lastSeenAt: new Date(),
          leftAt: null,
          identity: participant.identity!,
          deviceId: attributes.deviceId,
          role,
        },
      });
      await recordAttendanceInterval(tx, 'joined', {
        sessionId: session.id,
        schoolId: session.schoolId,
        courseRunId: session.courseRunId,
        userId,
        identity: participant.identity!,
        role,
        deviceId: attributes.deviceId,
      });
    } else {
      await tx.liveAttendance.updateMany({
        where: { sessionId: session.id, userId, leftAt: null },
        data: { courseRunId: session.courseRunId, leftAt: new Date() },
      });
      await recordAttendanceInterval(tx, 'left', {
        sessionId: session.id,
        schoolId: session.schoolId,
        courseRunId: session.courseRunId,
        userId,
        identity: participant.identity!,
        role,
        deviceId: attributes.deviceId,
      });
    }
  });

  return { status: 'processed', event };
}

async function processEgressEvent(
  event: string,
  info: EgressInfo,
  rawBody: string,
): Promise<WebhookResult> {
  if (!info.egressId) return { status: 'ignored', event, reason: 'NO_EGRESS_ID' };
  const egressId = info.egressId;
  const status = normalizeStatus(info.status);
  const typedStatus = egressStatusName(info.status);
  const key = eventHash('livekit', egressId, status, event);
  let segmentedState = false;
  let finalizeSessionId: string | null = null;

  const result = await withSystem(async (tx) => {
    const seen = await tx.liveRecordingEvent.findUnique({ where: { eventKey: key } });
    if (seen) return { status: 'duplicate' as const, eventId: seen.id };

    const created = await tx.liveRecordingEvent.create({
      data: {
        eventKey: key,
        egressId: info.egressId,
        roomName: info.roomName,
        eventType: event,
        status,
        payload: JSON.parse(rawBody) as Prisma.InputJsonValue,
      },
    });
    const eventId = created.id;

    const session = info.roomName
      ? await tx.liveSession.findUnique({ where: { roomName: info.roomName } })
      : undefined;

    if (session) {
      const controlKey = controlEventKey(session.id);
      const controlRow = await tx.liveRecordingEvent.findUnique({ where: { eventKey: controlKey } });
      const currentPayload =
        controlRow?.payload &&
        typeof controlRow.payload === 'object' &&
        !Array.isArray(controlRow.payload)
          ? (controlRow.payload as Record<string, unknown>)
          : undefined;
      const results = [...(info.fileResults ?? []), ...(info.file ? [info.file] : [])];
      const recordingKey = recordingKeyFrom(results);

      if (currentPayload?.schemaVersion === 2) {
        segmentedState = true;
        const applied = applyEgressEvent(controlRow!.payload, {
          egressId,
          status: typedStatus,
          ...(recordingKey ? { recordingKey } : {}),
          ...(info.startedAt ? { startedAt: info.startedAt } : {}),
          ...(info.endedAt ? { endedAt: info.endedAt } : {}),
          ...(info.error ? { error: info.error } : {}),
        });
        const shouldFinish =
          applied?.state.phase === 'FINALIZING' && isRecordingTerminalStatus(typedStatus);
        if (applied && (applied.updated || shouldFinish)) {
          const payload = applied.state as unknown as Prisma.InputJsonValue;
          await tx.liveRecordingEvent.upsert({
            where: { eventKey: controlKey },
            create: {
              eventKey: controlKey,
              egressId,
              roomName: info.roomName,
              eventType: 'recording:control',
              status: applied.state.status,
              payload,
            },
            update: {
              egressId,
              roomName: info.roomName,
              eventType: 'recording:control',
              status: applied.state.status,
              payload,
            },
          });
        }
        if (shouldFinish) finalizeSessionId = session.id;
      } else {
        const current = currentPayload;
        const currentStatus = normalizeStatus(asText(current?.status));
        if (statusRank(status) >= statusRank(currentStatus)) {
          const state: CallbackRecord = {
            ...(current ?? {}),
            egressId,
            roomName: info.roomName,
            status,
            // Association chain: egress -> session -> school/course group -> lesson.
            sessionId: session.id,
            schoolId: session.schoolId,
            courseId: session.courseId,
            startedAt: info.startedAt ?? current?.startedAt ?? new Date().toISOString(),
            ...(statusRank(status) >= statusRank('EGRESS_ENDING')
              ? { stoppedAt: info.endedAt ?? new Date().toISOString() }
              : {}),
            ...(recordingKey ? { recordingKey } : {}),
            ...(info.error ? { error: info.error.slice(0, 300) } : {}),
            ...(recordingKey
              ? { retentionUntil: recordingRetentionExpiry().toISOString() }
              : {}),
          };
        await tx.liveRecordingEvent.upsert({
          where: { eventKey: controlKey },
          create: {
            eventKey: controlKey,
            egressId,
            roomName: info.roomName,
            eventType: 'recording:control',
            status,
            payload: state as Prisma.InputJsonValue,
          },
          update: {
            egressId,
            roomName: info.roomName,
            eventType: 'recording:control',
            status,
            payload: state as Prisma.InputJsonValue,
          },
        });
        }
      }
    }

    if (status !== 'EGRESS_COMPLETE' || !session || segmentedState) {
      return { status: 'ignored' as const, eventId };
    }

    const results = [...(info.fileResults ?? []), ...(info.file ? [info.file] : [])];
    const recordingKey = recordingKeyFrom(results);
    if (!recordingKey) return { status: 'ignored' as const, eventId, reason: 'NO_FILE' };

    const duplicateLesson = await tx.lesson.findFirst({
      where: { module: { courseId: session.courseId }, videoKey: recordingKey },
    });
    if (duplicateLesson) return { status: 'duplicate' as const, eventId };

    let module = await tx.module.findFirst({
      where: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE },
    });
    if (!module) {
      module = await tx.module.create({
        data: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE, order: 9999 },
      });
    }

    const lessonCount = await tx.lesson.count({ where: { moduleId: module.id } });
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: `تسجيل الجلسة ${session.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        type: 'LIVE_RECORDING',
        videoKey: recordingKey,
        liveSessionId: session.id,
        order: lessonCount,
      },
    });

    await tx.liveSession.update({
      where: { id: session.id },
      data: { recordingKey },
    });
    await writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action: 'LIVE_RECORDING_ATTACHED',
      targetType: 'Lesson',
      targetId: lesson.id,
      metadata: { hasRecording: true, eventId, lessonId: lesson.id },
    });

    return {
      status: 'processed' as const,
      eventId,
      sessionId: session.id,
      lessonId: lesson.id,
    };
  });

  if (result.status === 'processed' && 'sessionId' in result && result.sessionId) {
    await notifyRecordingReady(result.sessionId).catch(() => undefined);
  }
  if (finalizeSessionId) {
    void tryFinalizeRecording(finalizeSessionId).catch(() => undefined);
  }
  return { status: result.status, event, egressId, eventId: result.eventId };
}

/** Verifies the signed LiveKit webhook and applies it idempotently. */
export async function handleLiveKitWebhook(
  rawBody: string,
  authorization: string | undefined,
): Promise<WebhookResult> {
  const token = authorization?.replace(/^Bearer\s+/i, '').trim();
  try {
    await webhookReceiver().receive(rawBody, token ?? '');
  } catch {
    throw unauthorized('توقيع الـ webhook غير صالح');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw badRequest('Invalid webhook payload');
  }
  const payload = (asRecord(parsed) ?? {}) as WebhookPayload;
  const event = asText(payload.event) ?? 'unknown';

  try {
    const info = egressInfoFrom(payload);
    if (info) return await processEgressEvent(event, info, rawBody);
    if (event === 'participant_joined' || event === 'participant_left') {
      return await processParticipantEvent(event, participantFrom(payload), payload);
    }
    return { status: 'ignored', event, reason: 'UNSUPPORTED_EVENT' };
  } catch (error) {
    logger.warn(
      { event: 'livekit_webhook_failed', webhookEvent: event, message: (error as Error).message },
      'LiveKit webhook processing failed',
    );
    throw error;
  }
}
