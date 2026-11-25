import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  LiveParticipantRole,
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
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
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

/**
 * Transaction-local context for RLS-protected live reads. Development keeps the
 * relaxed platform view; owners are platform actors; platform instructors get a
 * user-only context and rely on the instructor-read policy for their sessions.
 */
function liveDbContext(auth: AuthContext): DbContext {
  if (isDevelopment || auth.globalRole === 'PLATFORM_OWNER') return { isPlatform: true };
  if (auth.globalRole === 'PLATFORM_INSTRUCTOR') return { userId: auth.userId };
  return { userId: auth.userId, schoolId: auth.schoolId, isPlatform: false };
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

export async function listSessions(filters: ListLiveSessionsInput, auth: AuthContext) {
  // RLS confines the page and its count to the caller's tenant/teaching scope.
  // Labels are hydrated with a trusted read so unrelated users (e.g. a platform
  // instructor teaching another school's course) remain visible in the picker.
  const { rows, total } = await withDb(liveDbContext(auth), async (tx) => {
    const where: Prisma.LiveSessionWhereInput = {
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...visibilityWhere(auth),
    };
    const [page, count] = await Promise.all([
      tx.liveSession.findMany({
        where,
        ...pageSkipTake(filters),
        orderBy: { scheduledAt: 'desc' },
      }),
      tx.liveSession.count({ where }),
    ]);
    return { rows: page, total: count };
  });

  return withSystem(async (tx) => {
    const relations = await tx.liveSession.findMany({
      where: { id: { in: rows.map((row) => row.id) } },
      select: {
        id: true,
        course: { select: { id: true, title: true } },
        instructor: { select: { id: true, name: true } },
        school: { select: { id: true, name: true } },
      },
    });
    const byId = new Map(relations.map((relation) => [relation.id, relation]));
    const decorated = rows.map((row) => toPublicLiveSession({ ...row, ...byId.get(row.id) }));
    return paginate(decorated, total, filters);
  });
}

export async function getSession(id: string, auth: AuthContext) {
  // The protected row is read under RLS; display-only relations use a trusted
  // read so the caller can see the instructor's name on shared sessions.
  const session = await withDb(liveDbContext(auth), (tx) =>
    tx.liveSession.findUnique({ where: { id } }),
  );
  if (!session) throw notFound('الجلسة غير موجودة');
  assertCanView(auth, session);
  const detailed = await withSystem((tx) =>
    tx.liveSession.findUnique({
      where: { id },
      include: {
        course: { select: { id: true, title: true } },
        instructor: { select: { id: true, name: true } },
        school: { select: { id: true, name: true } },
      },
    }),
  );
  if (!detailed) throw notFound('الجلسة غير موجودة');
  return detailed;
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
 * Token issuance doubles as a join/heartbeat for every participant. The unique
 * (sessionId, userId) index keeps renewals from creating duplicates.
 */
export async function markParticipantJoined(
  tx: Tx,
  sessionId: string,
  userId: string,
  schoolId: string,
  role: LiveParticipantRole,
): Promise<void> {
  await tx.liveAttendance.upsert({
    where: { sessionId_userId: { sessionId, userId } },
    create: { sessionId, userId, schoolId, role, lastSeenAt: new Date() },
    update: { lastSeenAt: new Date(), leftAt: null, role },
  });
}

/** Called when any participant leaves the live room. Idempotent. */
export function leaveLiveParticipant(sessionId: string, auth: AuthContext) {
  return withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({
      where: { id: sessionId },
      select: { schoolId: true },
    });
    if (!session) throw notFound('الجلسة غير موجودة');
    return tx.liveAttendance.updateMany({
      where: { sessionId, userId: auth.userId, schoolId: session.schoolId, leftAt: null },
      data: { leftAt: new Date() },
    });
  });
}

/** RTC tokens are generated only on the server — credentials never reach the client. */
export async function issueRtcToken(sessionId: string, auth: AuthContext) {
  // RLS-scoped read and application authorization happen before any token is minted.
  const session = await getSession(sessionId, auth);
  const removed = await withSystem((tx) =>
    tx.liveAttendance.findUnique({
      where: { sessionId_userId: { sessionId, userId: auth.userId } },
      select: { removedAt: true },
    }),
  );
  if (removed?.removedAt) throw forbidden('تمت إزالتك من اللقاء');
  return withSystem(async (tx) => {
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
    // Every token request is a join or renewal. The role comes from identity,
    // never from the client, and is persisted for the session roster/360 views.
    const participantRole = isInstructor
      ? LiveParticipantRole.HOST
      : auth.schoolRole === MembershipRole.SCHOOL_ADMIN ||
          auth.schoolRole === MembershipRole.SCHOOL_TEACHER
        ? LiveParticipantRole.COHOST
        : LiveParticipantRole.LEARNER;
    await markParticipantJoined(
      tx,
      session.id,
      auth.userId,
      session.schoolId,
      participantRole,
    );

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
      participantRole,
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

type CallbackRecord = Record<string, unknown>;

function asRecord(value: unknown): CallbackRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as CallbackRecord)
    : undefined;
}

function asRecordArray(value: unknown): CallbackRecord[] {
  return Array.isArray(value)
    ? value
        .map((item) => asRecord(item))
        .filter((item): item is CallbackRecord => Boolean(item))
    : [];
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function signatureMatches(provided: string, expected: Buffer, allowBase64 = false): boolean {
  const hex = Buffer.from(provided, 'hex');
  if (hex.length === expected.length && timingSafeEqual(hex, expected)) return true;
  if (!allowBase64) return false;
  const base64 = Buffer.from(provided, 'base64');
  return base64.length === expected.length && timingSafeEqual(base64, expected);
}

function verifyAgoraSignature(ctx: CallbackContext): void {
  const payload = ctx.rawBody ?? Buffer.from(JSON.stringify(ctx.body));

  // Agora Notifications sends Agora-Signature-V2 (HMAC-SHA256, hex).
  const v2 = header(ctx.headers, 'agora-signature-v2');
  // Older/custom senders used a flat callback with this header (base64 or hex).
  const legacy = header(ctx.headers, 'x-agora-callback-signature');
  const v1 = header(ctx.headers, 'agora-signature');
  if (!v2 && !legacy && !v1) throw unauthorized('توقيع الـ webhook مفقود');

  // Each Agora Console webhook has its own Signing Secret. RTC product test
  // events are signed with a different secret than Cloud Recording events.
  const secrets = [
    env.AGORA_RECORDING_CALLBACK_SECRET,
    ...(env.AGORA_RTC_CALLBACK_SECRET ? [env.AGORA_RTC_CALLBACK_SECRET] : []),
  ];
  for (const secret of secrets) {
    const sha256 = createHmac('sha256', secret).update(payload).digest();
    if (v2 && signatureMatches(v2, sha256, true)) return;
    if (legacy && signatureMatches(legacy, sha256, true)) return;
    if (v1) {
      const sha1 = createHmac('sha1', secret).update(payload).digest();
      if (signatureMatches(v1, sha1)) return;
    }
  }
  throw unauthorized('توقيع الـ webhook غير صالح');
}

type NormalizedCallback = {
  channelName?: string;
  sid?: string;
  uid?: string;
  eventType?: string;
  code?: number;
  filename?: string;
  noticeId?: string;
};

/** Accepts both Agora's Notifications envelope and the legacy flat callback. */
function normalizeRecordingCallback(body: RecordingCallbackPayload): NormalizedCallback {
  const nested = asRecord(body.payload);
  const details = asRecord(nested?.details);
  const files = body.fileList ?? asRecordArray(details?.fileList);
  const filenames = files
    .map((file) => asText(file.filename ?? file.fileName))
    .filter((value): value is string => Boolean(value));

  return {
    channelName: body.channelName ?? asText(nested?.cname),
    sid: body.sid ?? asText(nested?.sid),
    uid: asText(body.uid ?? nested?.uid),
    eventType: asText(body.eventType),
    code: body.code ?? asNumber(details?.status),
    // Prefer an MP4 when Agora reports both MP4 and M3U8 files.
    filename: filenames.find((name) => /\.mp4$/i.test(name)) ?? filenames[0],
    noticeId: body.noticeId ?? asText(nested?.sequence),
  };
}

/** Verified Agora callback → idempotent LiveRecordingEvent → Lesson(LIVE_RECORDING). */
export async function handleRecordingCallback(ctx: CallbackContext) {
  verifyAgoraSignature(ctx);

  const normalized = normalizeRecordingCallback(ctx.body);
  const eventKey = createHash('sha256')
    .update(
      [
        header(ctx.headers, 'x-agora-callback-stream-id') ?? '',
        normalized.noticeId ?? '',
        normalized.channelName ?? '',
        normalized.sid ?? '',
        normalized.uid ?? '',
        normalized.eventType ?? '',
        normalized.code ?? '',
        normalized.filename ?? '',
      ].join('|'),
    )
    .digest('hex');

  const result = await withSystem(async (tx) => {
    const seen = await tx.liveRecordingEvent.findUnique({ where: { eventKey } });
    if (seen) return { status: 'duplicate' as const, eventId: seen.id };

    const event = await tx.liveRecordingEvent.create({
      data: {
        eventKey,
        sid: normalized.sid,
        channel: normalized.channelName,
        eventType: normalized.eventType,
        payload: ctx.body as unknown as Prisma.InputJsonValue,
      },
    });

    const type = normalized.eventType ?? '';
    const isComplete =
      type === 'file_list' ||
      type === '31' ||
      ((type === 'recording_status' || type === '3') && normalized.code === 2);
    if (!isComplete || !normalized.filename || !normalized.channelName) {
      return { status: 'ignored' as const, eventId: event.id };
    }

    const session = await tx.liveSession.findFirst({
      where: { agoraChannel: normalized.channelName },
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
      where: { moduleId: module.id, videoKey: normalized.filename },
    });
    if (duplicateLesson) return { status: 'duplicate' as const, lessonId: duplicateLesson.id };

    const lessonCount = await tx.lesson.count({ where: { moduleId: module.id } });
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: `تسجيل الجلسة ${session.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        type: 'LIVE_RECORDING',
        videoKey: normalized.filename,
        liveSessionId: session.id,
        order: lessonCount,
      },
    });

    await tx.liveSession.update({
      where: { id: session.id },
      data: { recordingKey: normalized.filename },
    });
    await writeAudit(tx, {
      actorId: session.instructorId,
      schoolId: session.schoolId,
      action: 'LIVE_RECORDING_ATTACHED',
      targetType: 'Lesson',
      targetId: lesson.id,
      metadata: { videoKey: normalized.filename },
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
