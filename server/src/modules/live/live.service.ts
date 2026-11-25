import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  MembershipRole,
  Prisma,
  type LiveDeliveryMode,
  type LiveDeliverySource,
  type LiveSession,
  type LiveSessionStatus,
} from '@prisma/client';
// agora-token is CommonJS: a default import avoids Node's named-export detection
// failing under tsx / ESM (vitest works either way).
import agoraToken from 'agora-token';

const { RtcRole, RtcTokenBuilder } = agoraToken;
import { withSystem, type Tx } from '../../db.js';
import { env, isDevelopment } from '../../env.js';
import {
  courseAccessDenialMessage,
  evaluateCourseAccess,
  findActiveLicense,
} from '../billing/license-access.service.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
} from '../../utils/http-error.js';
import type {
  CreateLiveSessionInput,
  ListLiveSessionsInput,
  RecordingCallbackPayload,
} from './live.schemas.js';
import { paginate, pageSkipTake } from '../../utils/pagination.js';
import {
  notifyLiveSessionCreated,
  notifyLiveSessionStarting,
  notifyRecordingReady,
} from '../notifications/notification.events.js';

const LIVE_RECORDINGS_MODULE = 'تسجيلات الللايف';
const PLACEHOLDER_AGORA_ID = '00000000000000000000000000000000';
/** LiveSession has no duration field; every meeting reserves a one-hour slot. */
const LIVE_SLOT_MS = 60 * 60 * 1000;

function defaultSource(mode: LiveDeliveryMode): LiveDeliverySource {
  switch (mode) {
    case 'PLATFORM_ONLY':
      return 'PLATFORM';
    case 'SCHOOL_ONLY':
      return 'SCHOOL';
    case 'BOTH':
      throw badRequest('نمط التسليم "كلاهما" يتطلب تحديد مصدر الجلسة');
  }
}

function sourceAllowed(mode: LiveDeliveryMode, source: LiveDeliverySource): boolean {
  if (mode === 'BOTH') return true;
  return mode === 'PLATFORM_ONLY' ? source === 'PLATFORM' : source === 'SCHOOL';
}

/** Deterministic numeric RTC uid derived from the app user id, so the client can join with it. */
export function agoraUid(userId: string): number {
  const hex = userId.replace(/-/g, '').slice(0, 8);
  const value = Number.parseInt(hex, 16) & 0x7fffffff;
  return value === 0 ? 1 : value;
}

function visibleTo(auth: AuthContext, session: LiveSession): boolean {
  // Local development only: every signed-in user can see every session so the
  // web flow can be exercised without seeding cross-school visibility.
  if (isDevelopment) return true;
  if (auth.globalRole === 'PLATFORM_OWNER') return true;
  if (auth.userId === session.instructorId) return true;
  if (auth.schoolId === session.schoolId) return true;
  const visible: unknown = session.visibleSchoolIds;
  return Array.isArray(visible) && Boolean(auth.schoolId) && visible.includes(auth.schoolId);
}

function assertCanView(auth: AuthContext, session: LiveSession): void {
  if (!visibleTo(auth, session)) throw forbidden('لا توجد صلاحية على هذه الجلسة');
}

/** Same rules as visibleTo(), expressed as SQL so count/skip/take stay correct. */
function visibilityWhere(auth: AuthContext): Prisma.LiveSessionWhereInput {
  if (isDevelopment || auth.globalRole === 'PLATFORM_OWNER') return {};
  const or: Prisma.LiveSessionWhereInput[] = [{ instructorId: auth.userId }];
  if (auth.schoolId) {
    or.push({ schoolId: auth.schoolId });
    or.push({ visibleSchoolIds: { path: [], array_contains: auth.schoolId } });
  }
  return { OR: or };
}

function assertCanManage(auth: AuthContext, session: LiveSession): void {
  if (auth.globalRole === 'PLATFORM_OWNER' || auth.userId === session.instructorId) return;
  if (auth.schoolId === session.schoolId && auth.schoolRole === 'SCHOOL_ADMIN') return;
  throw forbidden('فقط المحاضر المُسند أو أدمن المدرسة يمكنه إدارة الجلسة');
}

/** Stable Postgres advisory-lock pair, scoped so schools and instructors cannot collide. */
function scheduleLockPair(scope: 'school' | 'instructor', id: string): [number, number] {
  const digest = createHash('sha256').update(`${scope}:${id}`).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

/**
 * Serialize concurrent creates for the same school or instructor. Locks are
 * always taken in the same order so two cross-booked requests cannot deadlock.
 */
async function lockScheduleSlots(tx: Tx, schoolId: string, instructorId: string): Promise<void> {
  const pairs = [
    scheduleLockPair('school', schoolId),
    scheduleLockPair('instructor', instructorId),
  ].sort(([a1, a2], [b1, b2]) => a1 - b1 || a2 - b2);
  for (const [first, second] of pairs) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${first}::int, ${second}::int)`;
  }
}

/** Rejects overlapping scheduled/live meetings for the same school or presenter. */
async function assertNoScheduleConflict(
  tx: Tx,
  schoolId: string,
  input: CreateLiveSessionInput,
): Promise<void> {
  const startsAt = input.scheduledAt.getTime();
  const endsAt = startsAt + LIVE_SLOT_MS;
  const candidates = await tx.liveSession.findMany({
    where: {
      status: { in: ['SCHEDULED', 'LIVE'] },
      scheduledAt: {
        gte: new Date(startsAt - LIVE_SLOT_MS),
        lt: new Date(endsAt),
      },
      OR: [{ schoolId }, { instructorId: input.instructorId }],
    },
    select: { scheduledAt: true },
  });
  const overlaps = candidates.some(({ scheduledAt }) => {
    const existingStart = scheduledAt.getTime();
    return existingStart < endsAt && existingStart + LIVE_SLOT_MS > startsAt;
  });
  if (overlaps) {
    throw conflict(
      'يوجد تعارض في الموعد: للمحاضر أو للمدرسة لقاء آخر متداخل مع هذا الوقت. اختر موعداً مختلفاً.',
    );
  }
}

/** Creates a session inside an existing transaction so lesson creation stays atomic. */
export async function createSessionInTx(tx: Tx, input: CreateLiveSessionInput, auth: AuthContext) {
  const canCreate =
    auth.globalRole === 'PLATFORM_OWNER' ||
    auth.globalRole === 'PLATFORM_INSTRUCTOR' ||
    auth.schoolRole === 'SCHOOL_ADMIN' ||
    auth.schoolRole === 'SCHOOL_TEACHER';
  if (!canCreate) throw forbidden('إنشاء اللقاءات مقتصر على مدير المنصة أو المدرسين أو أدمن/معلم المدرسة');

  const schoolId =
    auth.globalRole === 'PLATFORM_OWNER' ? (input.schoolId ?? auth.schoolId) : auth.schoolId;
  if (!schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  if (input.schoolId && input.schoolId !== schoolId) {
    throw forbidden('لا توجد صلاحية على هذه المدرسة');
  }
  if (input.visibleSchoolIds?.length && auth.globalRole !== 'PLATFORM_OWNER') {
    throw forbidden('مشاركة الجلسة مع مدارس أخرى مقتصرة على مدير المنصة');
  }

  const school = await tx.school.findUnique({ where: { id: schoolId } });
  if (!school) throw notFound('المدرسة غير موجودة');

  // Delivery-mode/source constraints are relaxed only in local development.
  const source =
    input.deliverySource ??
    (isDevelopment && school.liveDeliveryMode === 'BOTH'
      ? 'PLATFORM'
      : defaultSource(school.liveDeliveryMode));
  if (
    !isDevelopment &&
    !sourceAllowed(school.liveDeliveryMode, source) &&
    !input.deliveryException
  ) {
    throw forbidden(`نمط التسليم لهذه المدرسة لا يسمح بمصدر ${source}`);
  }
  if (
    !isDevelopment &&
    input.deliveryException &&
    auth.globalRole !== 'PLATFORM_OWNER' &&
    auth.schoolRole !== 'SCHOOL_ADMIN'
  ) {
    throw forbidden('استثناء نمط التسليم مسموح لمدير المنصة أو أدمن المدرسة فقط');
  }

  const instructor = await tx.user.findUnique({ where: { id: input.instructorId } });
  if (!instructor) throw notFound('المحاضر غير موجود');
  if (!isDevelopment) {
    if (source === 'PLATFORM') {
      if (
        instructor.globalRole !== 'PLATFORM_INSTRUCTOR' &&
        instructor.globalRole !== 'PLATFORM_OWNER'
      ) {
        throw badRequest('مصدر المنصة يتطلب مدرساً من مدرسي المنصة');
      }
    } else {
      const membership = await tx.schoolMembership.findUnique({
        where: { userId_schoolId: { userId: input.instructorId, schoolId } },
      });
      if (
        !membership ||
        membership.status !== 'ACTIVE' ||
        (membership.role !== 'SCHOOL_TEACHER' && membership.role !== 'SCHOOL_ADMIN')
      ) {
        throw badRequest('مصدر المدرسة يتطلب معلماً نشطاً في هذه المدرسة');
      }
    }
  }

  // The platform owner bypasses licensing, consistent with the library gate.
  // Instructors and school staff may schedule only for a licensed course.
  if (
    auth.globalRole !== 'PLATFORM_OWNER' &&
    !(await findActiveLicense(tx, schoolId, input.courseId))
  ) {
    throw forbidden('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
  }

  await lockScheduleSlots(tx, schoolId, input.instructorId);
  await assertNoScheduleConflict(tx, schoolId, input);

  const session = await tx.liveSession.create({
    data: {
      schoolId,
      courseId: input.courseId,
      instructorId: input.instructorId,
      deliverySource: source,
      deliveryException: input.deliveryException,
      scheduledAt: input.scheduledAt,
      visibleSchoolIds: input.visibleSchoolIds,
      agoraChannel: `alif-${randomBytes(10).toString('hex')}`,
      status: 'SCHEDULED',
    },
  });

  await writeAudit(tx, {
    actorId: auth.userId,
    schoolId,
    action: 'LIVE_SESSION_CREATED',
    targetType: 'LiveSession',
    targetId: session.id,
    metadata: { deliverySource: source, deliveryException: input.deliveryException },
  });

  return session;
}

export async function createSession(input: CreateLiveSessionInput, auth: AuthContext) {
  const session = await withSystem((tx) => createSessionInTx(tx, input, auth));
  // Emit only after the transaction commits so sockets never see a rolled-back session.
  await notifyLiveSessionCreated(session).catch(() => undefined);
  return session;
}

/**
 * Trainer options for the admin live-session form. Only non-sensitive fields
 * are returned so the UI can offer a picker instead of a manual ID field.
 */
export function listPlatformInstructors() {
  return withSystem((tx) =>
    tx.user.findMany({
      where: { globalRole: { in: ['PLATFORM_INSTRUCTOR', 'PLATFORM_OWNER'] } },
      select: { id: true, name: true, email: true, globalRole: true },
      orderBy: { name: 'asc' },
    }),
  );
}

/** Live responses carry state only; channels and recording keys remain server-side. */
export function toPublicLiveSession<T extends LiveSession>(
  session: T,
): Omit<T, 'agoraChannel' | 'recordingKey'> & { hasRecording: boolean } {
  const { agoraChannel: _agoraChannel, recordingKey, ...rest } = session;
  return { ...rest, hasRecording: Boolean(recordingKey) };
}

export function listSessions(filters: ListLiveSessionsInput, auth: AuthContext) {
  // Explicit authorization is needed here because platform instructors can teach
  // sessions that belong to schools other than their own. Applying it in SQL keeps
  // the count and skip/take consistent with what the caller is allowed to see.
  return withSystem(async (tx) => {
    const where: Prisma.LiveSessionWhereInput = {
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...visibilityWhere(auth),
    };
    const [rows, total] = await Promise.all([
      tx.liveSession.findMany({
        where,
        ...pageSkipTake(filters),
        orderBy: { scheduledAt: 'desc' },
        include: {
          course: { select: { id: true, title: true } },
          instructor: { select: { id: true, name: true } },
          school: { select: { id: true, name: true } },
        },
      }),
      tx.liveSession.count({ where }),
    ]);
    return paginate(rows.map(toPublicLiveSession), total, filters);
  });
}

export async function getSession(id: string, auth: AuthContext) {
  return withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({
      where: { id },
      include: {
        course: { select: { id: true, title: true } },
        instructor: { select: { id: true, name: true } },
        school: { select: { id: true, name: true } },
      },
    });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanView(auth, session);
    return session;
  });
}

export type LivePlaybackSource = {
  url: string | null;
  kind: 'LIVE' | 'RECORDING' | null;
  mimeType: string | null;
};

function playbackMimeType(url: string): string {
  const pathname = new URL(url).pathname.toLowerCase();
  if (pathname.endsWith('.m3u8')) return 'application/x-mpegURL';
  if (pathname.endsWith('.mpd')) return 'application/dash+xml';
  if (pathname.endsWith('.webm')) return 'video/webm';
  if (pathname.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
}

/** Resolves a player URL server-side so no channel, token, or recording key reaches the UI. */
export async function getPlaybackSource(
  id: string,
  auth: AuthContext,
): Promise<LivePlaybackSource> {
  const session = await getSession(id, auth);
  const empty: LivePlaybackSource = { url: null, kind: null, mimeType: null };

  if (session.status === 'LIVE') {
    if (!env.LIVE_PLAYBACK_URL_TEMPLATE) return empty;
    const url = env.LIVE_PLAYBACK_URL_TEMPLATE.replaceAll(
      '{channel}',
      encodeURIComponent(session.agoraChannel),
    );
    return { url, kind: 'LIVE', mimeType: playbackMimeType(url) };
  }

  if (!session.recordingKey || !env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE) return empty;
  const url = env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE.replaceAll(
    '{recordingKey}',
    encodeURIComponent(session.recordingKey),
  );
  return { url, kind: 'RECORDING', mimeType: playbackMimeType(url) };
}

export async function setSessionStatus(id: string, status: LiveSessionStatus, auth: AuthContext) {
  const updated = await withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({ where: { id } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanManage(auth, session);

    if (status === 'LIVE') {
      if (
        !isDevelopment &&
        (session.status === 'ENDED' || session.status === 'CANCELLED')
      ) {
        throw conflict('لا يمكن بدء جلسة منتهية أو ملغية');
      }
      if (session.status === 'LIVE') return session;
    } else if (session.status === 'ENDED') {
      return session;
    }

    const updated = await tx.liveSession.update({
      where: { id },
      data:
        status === 'LIVE'
          ? { status: 'LIVE', startedAt: new Date() }
          : { status: 'ENDED', endedAt: new Date() },
    });

    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId: session.schoolId,
      action: status === 'LIVE' ? 'LIVE_SESSION_STARTED' : 'LIVE_SESSION_ENDED',
      targetType: 'LiveSession',
      targetId: session.id,
    });

    return updated;
  });
  if (status === 'LIVE') {
    await notifyLiveSessionStarting(updated).catch(() => undefined);
  }
  return updated;
}

/**
 * Token issuance doubles as an attendance join/heartbeat for students. The
 * unique (sessionId, studentId) index keeps renewals from creating duplicates.
 */
export async function markAttendanceJoined(
  tx: Tx,
  sessionId: string,
  studentId: string,
  schoolId: string,
): Promise<void> {
  await tx.liveAttendance.upsert({
    where: { sessionId_studentId: { sessionId, studentId } },
    create: { sessionId, studentId, schoolId, lastSeenAt: new Date() },
    update: { lastSeenAt: new Date(), leftAt: null },
  });
}

/** Called when a student leaves the live room. Idempotent. */
export function leaveLiveAttendance(sessionId: string, auth: AuthContext) {
  if (auth.schoolRole !== MembershipRole.STUDENT) return Promise.resolve({ count: 0 });
  return withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({
      where: { id: sessionId },
      select: { schoolId: true },
    });
    if (!session) throw notFound('الجلسة غير موجودة');
    return tx.liveAttendance.updateMany({
      where: { sessionId, studentId: auth.userId, schoolId: session.schoolId, leftAt: null },
      data: { leftAt: new Date() },
    });
  });
}

/** RTC tokens are generated only on the server — credentials never reach the client. */
export function issueRtcToken(sessionId: string, auth: AuthContext) {
  return withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({ where: { id: sessionId } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanView(auth, session);
    if (
      !isDevelopment &&
      (session.status === 'ENDED' || session.status === 'CANCELLED')
    ) {
      throw conflict('الجلسة منتهية أو ملغية');
    }

    const isInstructor = auth.userId === session.instructorId;
    const role = isInstructor ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;

    // Live tokens use the same license/seat/assignment gate as course content.
    // The assigned instructor and school staff need a license with available
    // capacity but no personal assignment; students require an assignment.
    // The platform owner bypasses the gate, matching the library policy.
    if (auth.globalRole !== 'PLATFORM_OWNER') {
      const access = await evaluateCourseAccess(tx, {
        schoolId: auth.schoolId ?? session.schoolId,
        courseId: session.courseId,
        userId: auth.userId,
        schoolRole: auth.schoolRole,
        requireAssignment: !isInstructor && auth.schoolRole === MembershipRole.STUDENT,
      });
      if (!access.allowed) throw forbidden(courseAccessDenialMessage(access.reason));
    }
    // A student asking for a token is joining (or renewing) the room.
    if (auth.schoolRole === MembershipRole.STUDENT) {
      await markAttendanceJoined(tx, session.id, auth.userId, session.schoolId);
    }

    const uid = agoraUid(auth.userId);
    // agora-token treats the privilege argument as an absolute Unix timestamp.
    const expiry = Math.floor(Date.now() / 1000) + env.AGORA_TOKEN_TTL;
    const token = RtcTokenBuilder.buildTokenWithUid(
      env.AGORA_APP_ID,
      env.AGORA_APP_CERTIFICATE,
      session.agoraChannel,
      uid,
      role,
      expiry,
      expiry,
    );

    return {
      token,
      uid,
      channel: session.agoraChannel,
      appId: env.AGORA_APP_ID,
      role: isInstructor ? ('publisher' as const) : ('subscriber' as const),
      expiresAt: new Date(expiry * 1000).toISOString(),
      credentialsConfigured: env.AGORA_APP_ID !== PLACEHOLDER_AGORA_ID,
    };
  });
}

type CallbackContext = {
  body: RecordingCallbackPayload;
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer;
};

function header(headers: CallbackContext['headers'], name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function verifyAgoraSignature(ctx: CallbackContext): void {
  const provided = header(ctx.headers, 'x-agora-callback-signature');
  if (!provided) throw unauthorized('توقيع الـ webhook مفقود');

  const payload = ctx.rawBody ?? Buffer.from(JSON.stringify(ctx.body));
  const expected = createHmac('sha256', env.AGORA_RECORDING_CALLBACK_SECRET)
    .update(payload)
    .digest();

  // Agora sends base64; hex is accepted too for dashboard variants.
  const base64 = Buffer.from(provided, 'base64');
  const hex = Buffer.from(provided, 'hex');
  const valid =
    (base64.length === expected.length && timingSafeEqual(base64, expected)) ||
    (hex.length === expected.length && timingSafeEqual(hex, expected));
  if (!valid) throw unauthorized('توقيع الـ webhook غير صالح');
}

/** Verified Agora callback → idempotent LiveRecordingEvent → Lesson(LIVE_RECORDING). */
export async function handleRecordingCallback(ctx: CallbackContext) {
  verifyAgoraSignature(ctx);

  const body = ctx.body;
  const filename = body.fileList?.find((file) => file.filename)?.filename;
  const eventKey = createHash('sha256')
    .update(
      [
        header(ctx.headers, 'x-agora-callback-stream-id') ?? '',
        body.sid ?? '',
        body.uid ?? '',
        body.eventType ?? '',
        body.code ?? '',
        filename ?? '',
      ].join('|'),
    )
    .digest('hex');

  const result = await withSystem(async (tx) => {
    const seen = await tx.liveRecordingEvent.findUnique({ where: { eventKey } });
    if (seen) return { status: 'duplicate' as const, eventId: seen.id };

    const event = await tx.liveRecordingEvent.create({
      data: {
        eventKey,
        sid: body.sid,
        channel: body.channelName,
        eventType: body.eventType,
        payload: body as unknown as Prisma.InputJsonValue,
      },
    });

    const isComplete =
      body.eventType === 'file_list' ||
      (body.eventType === 'recording_status' && body.code === 2);
    if (!isComplete || !filename || !body.channelName) {
      return { status: 'ignored' as const, eventId: event.id };
    }

    const session = await tx.liveSession.findFirst({
      where: { agoraChannel: body.channelName },
    });
    if (!session) return { status: 'ignored' as const, eventId: event.id, reason: 'unknown channel' };

    let module = await tx.module.findFirst({
      where: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE },
    });
    if (!module) {
      module = await tx.module.create({
        data: { courseId: session.courseId, title: LIVE_RECORDINGS_MODULE, order: 9999 },
      });
    }

    const duplicateLesson = await tx.lesson.findFirst({
      where: { moduleId: module.id, videoKey: filename },
    });
    if (duplicateLesson) return { status: 'duplicate' as const, lessonId: duplicateLesson.id };

    const lessonCount = await tx.lesson.count({ where: { moduleId: module.id } });
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: `تسجيل الجلسة ${session.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        type: 'LIVE_RECORDING',
        videoKey: filename,
        liveSessionId: session.id,
        order: lessonCount,
      },
    });

    await tx.liveSession.update({
      where: { id: session.id },
      data: { recordingKey: filename },
    });
    await writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action: 'LIVE_RECORDING_ATTACHED',
      targetType: 'Lesson',
      targetId: lesson.id,
      metadata: { videoKey: filename },
    });

    return {
      status: 'lesson_created' as const,
      eventId: event.id,
      lessonId: lesson.id,
      sessionId: session.id,
    };
  });
  if (result.status === 'lesson_created') {
    await notifyRecordingReady(result.sessionId).catch(() => undefined);
  }
  return result;
}
