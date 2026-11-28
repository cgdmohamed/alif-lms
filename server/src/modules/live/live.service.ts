import { createHash, randomBytes } from 'node:crypto';
import {
  GlobalRole,
  LiveParticipantRole,
  MembershipRole,
  Prisma,
  type LiveDeliveryMode,
  type LiveDeliverySource,
  type LiveSession,
  type LiveSessionStatus,
} from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { env, isDevLiveOpen } from '../../env.js';
import {
  courseAccessDenialMessage,
  evaluateCourseAccess,
  findActiveLicense,
} from '../billing/license-access.service.js';
import { assertCourseRunForSession } from '../course-runs/course-runs.service.js';
import {
  availabilitySchema,
  availabilityWindowContains,
} from '../instructor/instructor.schemas.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from '../../utils/http-error.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import type {
  CreateLiveSessionInput,
  ListLiveSessionsInput,
} from './live.schemas.js';
import { createParticipantToken, livekitConfigured, participantIdentity } from './livekit.service.js';
import {
  isRecordingWithinRetention,
  presignRecordingUrl,
  stableSignedPlaybackUrl,
} from './live-playback.service.js';
import { paginate, pageSkipTake } from '../../utils/pagination.js';
import {
  notifyLiveSessionCreated,
  notifyLiveSessionStarting,
  notifyRecordingReady,
} from '../notifications/notification.events.js';

const LIVE_RECORDINGS_MODULE = 'تسجيلات الللايف';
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

function visibleTo(auth: AuthContext, session: LiveSession): boolean {
  // Explicit local opt-in only. RLS still confines the actual rows, so this
  // never grants cross-school database visibility to a non-owner.
  if (isDevLiveOpen) return true;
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
  if (isDevLiveOpen || auth.globalRole === 'PLATFORM_OWNER') return {};
  const or: Prisma.LiveSessionWhereInput[] = [{ instructorId: auth.userId }];
  if (auth.schoolId) {
    or.push({ schoolId: auth.schoolId });
    or.push({ visibleSchoolIds: { path: [], array_contains: auth.schoolId } });
  }
  return { OR: or };
}

/**
 * Transaction-local context for RLS-protected live reads. Only the platform owner
 * is a platform actor: the explicit local live relaxation never broadens DB
 * context. Platform instructors get a user-only context and rely on the
 * instructor-read policy for their sessions.
 */
export function liveDbContext(auth: AuthContext): DbContext {
  if (auth.globalRole === 'PLATFORM_OWNER') return { isPlatform: true };
  if (auth.globalRole === 'PLATFORM_INSTRUCTOR') return { userId: auth.userId };
  return { userId: auth.userId, schoolId: auth.schoolId, isPlatform: false };
}

export function canManageLive(auth: AuthContext, session: LiveSession): boolean {
  return (
    auth.globalRole === 'PLATFORM_OWNER' ||
    auth.userId === session.instructorId ||
    (auth.schoolId === session.schoolId && auth.schoolRole === 'SCHOOL_ADMIN')
  );
}

export function assertCanManage(auth: AuthContext, session: LiveSession): void {
  if (!canManageLive(auth, session)) {
    throw forbidden('فقط المحاضر المُسند أو أدمن المدرسة يمكنه إدارة الجلسة');
  }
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

/**
 * Applies the instructor's optional weekly windows and blackout dates. Empty
 * weekly availability means unrestricted, preserving behaviour for instructors
 * who have not set a schedule. Both checks use UTC to match scheduledAt.
 */
function assertInstructorAvailable(
  instructor: {
    instructorAvailability: Prisma.JsonValue;
    instructorBlackoutDates: string[];
  },
  scheduledAt: Date,
): void {
  const blackoutDates = new Set(instructor.instructorBlackoutDates);
  if (blackoutDates.has(scheduledAt.toISOString().slice(0, 10))) {
    throw conflict('المحاضر وقّت إجازة في هذا التاريخ. اختر موعداً آخر.');
  }

  const parsed = availabilitySchema.safeParse(instructor.instructorAvailability);
  if (!parsed.success || parsed.data.length === 0) return;
  if (!parsed.data.some((window) => availabilityWindowContains(window, scheduledAt))) {
    throw conflict('الموعد خارج أوقات متاحة المحاضر. اختر موعداً آخر.');
  }
}

/** Creates a session inside an existing transaction so lesson creation stays atomic. */
export async function createSessionInTx(tx: Tx, input: CreateLiveSessionInput, auth: AuthContext) {
  const authRoles = effectiveGlobalRoles(auth);
  const canCreate =
    authRoles.includes(GlobalRole.PLATFORM_OWNER) ||
    authRoles.includes(GlobalRole.PLATFORM_INSTRUCTOR) ||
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

  // Delivery-mode/source constraints are relaxed only with the explicit local opt-in.
  const source =
    input.deliverySource ??
    (isDevLiveOpen && school.liveDeliveryMode === 'BOTH'
      ? 'PLATFORM'
      : defaultSource(school.liveDeliveryMode));
  if (
    !isDevLiveOpen &&
    !sourceAllowed(school.liveDeliveryMode, source) &&
    !input.deliveryException
  ) {
    throw forbidden(`نمط التسليم لهذه المدرسة لا يسمح بمصدر ${source}`);
  }
  if (
    !isDevLiveOpen &&
    input.deliveryException &&
    auth.globalRole !== 'PLATFORM_OWNER' &&
    auth.schoolRole !== 'SCHOOL_ADMIN'
  ) {
    throw forbidden('استثناء نمط التسليم مسموح لمدير المنصة أو أدمن المدرسة فقط');
  }

  const instructor = await tx.user.findUnique({
    where: { id: input.instructorId },
    select: {
      globalRole: true,
      globalRoles: { select: { role: true } },
      instructorAvailability: true,
      instructorBlackoutDates: true,
    },
  });
  if (!instructor) throw notFound('المحاضر غير موجود');
  if (!isDevLiveOpen) {
    if (source === 'PLATFORM') {
      // A second role raises the compatibility scalar role, so read the
      // instructor link as well; otherwise teaching capability is lost.
      const instructorRoles = effectiveGlobalRoles({
        globalRole: instructor.globalRole,
        globalRoles: instructor.globalRoles.map((link) => link.role),
      });
      if (
        !instructorRoles.includes(GlobalRole.PLATFORM_INSTRUCTOR) &&
        !instructorRoles.includes(GlobalRole.PLATFORM_OWNER)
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

  assertInstructorAvailable(instructor, input.scheduledAt);

  // The platform owner bypasses licensing, consistent with the library gate.
  // Instructors and school staff may schedule only for a licensed course.
  if (
    auth.globalRole !== 'PLATFORM_OWNER' &&
    !(await findActiveLicense(tx, schoolId, input.courseId))
  ) {
    throw forbidden('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
  }

  const courseRunId = await assertCourseRunForSession(tx, {
    schoolId,
    courseId: input.courseId,
    instructorId: input.instructorId,
    courseRunId: input.courseRunId,
  });

  await lockScheduleSlots(tx, schoolId, input.instructorId);
  await assertNoScheduleConflict(tx, schoolId, input);

  const session = await tx.liveSession.create({
    data: {
      schoolId,
      courseId: input.courseId,
      courseRunId,
      instructorId: input.instructorId,
      deliverySource: source,
      deliveryException: input.deliveryException,
      scheduledAt: input.scheduledAt,
      visibleSchoolIds: input.visibleSchoolIds,
      roomName: `alif-${randomBytes(10).toString('hex')}`,
      status: 'SCHEDULED',
    },
  });

  await writeAudit(tx, {
    actorId: auth.userId,
    schoolId,
    action: 'LIVE_SESSION_CREATED',
    targetType: 'LiveSession',
    targetId: session.id,
    metadata: {
      instructorId: input.instructorId,
      courseRunId,
      deliverySource: source,
      deliveryException: input.deliveryException,
    },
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
      where: {
        OR: [
          { globalRole: { in: [GlobalRole.PLATFORM_INSTRUCTOR, GlobalRole.PLATFORM_OWNER] } },
          {
            globalRoles: {
              some: {
                role: { in: [GlobalRole.PLATFORM_INSTRUCTOR, GlobalRole.PLATFORM_OWNER] },
              },
            },
          },
        ],
      },
      select: { id: true, name: true, email: true, globalRole: true },
      orderBy: { name: 'asc' },
    }),
  );
}

/** Live responses carry state only; channels and recording keys remain server-side. */
export function toPublicLiveSession<T extends LiveSession>(
  session: T,
): Omit<T, 'roomName' | 'recordingKey'> & { hasRecording: boolean } {
  const { roomName: _roomName, recordingKey, ...rest } = session;
  return { ...rest, hasRecording: Boolean(recordingKey) };
}

/** Keeps the stored column name out of API DTOs while sharing the display labels. */
function toLiveInstructorLabel(instructor: {
  id: string;
  name: string;
  instructorSpecializations: string[];
}) {
  const { instructorSpecializations, ...identity } = instructor;
  return { ...identity, specializations: instructorSpecializations };
}

export async function listSessions(filters: ListLiveSessionsInput, auth: AuthContext) {
  // RLS confines the page and its count to the caller's tenant/teaching scope.
  // Labels are hydrated with a trusted read so unrelated users (e.g. a platform
  // instructor teaching another school's course) remain visible in the picker.
  const { rows, total } = await withDb(liveDbContext(auth), async (tx) => {
    const where: Prisma.LiveSessionWhereInput = {
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
      ...(filters.courseRunId ? { courseRunId: filters.courseRunId } : {}),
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
        instructor: {
          select: { id: true, name: true, instructorSpecializations: true },
        },
        school: { select: { id: true, name: true } },
      },
    });
    const byId = new Map(
      relations.map(({ instructor, ...relation }) => [
        relation.id,
        { ...relation, instructor: toLiveInstructorLabel(instructor) },
      ]),
    );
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
        instructor: {
          select: { id: true, name: true, instructorSpecializations: true },
        },
        school: { select: { id: true, name: true } },
      },
    }),
  );
  if (!detailed) throw notFound('الجلسة غير موجودة');
  const { instructor, ...sessionDetails } = detailed;
  return { ...sessionDetails, instructor: toLiveInstructorLabel(instructor) };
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
  forceRefresh = false,
): Promise<LivePlaybackSource> {
  const session = await getSession(id, auth);
  const empty: LivePlaybackSource = { url: null, kind: null, mimeType: null };

  if (session.status === 'LIVE') {
    if (!env.LIVE_PLAYBACK_URL_TEMPLATE) return empty;
    const url = env.LIVE_PLAYBACK_URL_TEMPLATE.replaceAll(
      '{roomName}',
      encodeURIComponent(session.roomName),
    );
    const signed = stableSignedPlaybackUrl(url, Date.now(), forceRefresh);
    return { url: signed, kind: 'LIVE', mimeType: playbackMimeType(signed) };
  }

  if (!session.recordingKey) return empty;
  const recordingAt = session.endedAt ?? session.startedAt ?? session.scheduledAt;
  if (!isRecordingWithinRetention(recordingAt)) return empty;

  // Presigned S3 access is the primary path when the app owns read credentials.
  // A signing failure must not break playback if an edge template is configured.
  const presigned = await presignRecordingUrl(session.recordingKey, forceRefresh).catch(() => null);
  if (presigned) {
    return { url: presigned, kind: 'RECORDING', mimeType: playbackMimeType(presigned) };
  }

  if (!env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE) return empty;
  const url = env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE.replaceAll(
    '{recordingKey}',
    encodeURIComponent(session.recordingKey),
  );
  const signed = stableSignedPlaybackUrl(url, Date.now(), forceRefresh);
  return { url: signed, kind: 'RECORDING', mimeType: playbackMimeType(signed) };
}

export async function setSessionStatus(id: string, status: LiveSessionStatus, auth: AuthContext) {
  const updated = await withSystem(async (tx) => {
    const session = await tx.liveSession.findUnique({ where: { id } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanManage(auth, session);

    if (status === 'LIVE') {
      if (
        !isDevLiveOpen &&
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

/** LiveKit tokens are generated only on the server — secrets never reach clients. */
export async function issueRtcToken(sessionId: string, auth: AuthContext, rawDeviceId = 'web') {
  // RLS-scoped read and application authorization happen before any token is minted.
  const session = await getSession(sessionId, auth);
  const removed = await withSystem((tx) =>
    tx.liveAttendance.findUnique({
      where: { sessionId_userId: { sessionId, userId: auth.userId } },
      select: { removedAt: true },
    }),
  );
  if (removed?.removedAt) throw forbidden('تمت إزالتك من اللقاء');

  const deviceId = rawDeviceId.trim() || 'web';
  return withSystem(async (tx) => {
    if (!isDevLiveOpen && (session.status === 'ENDED' || session.status === 'CANCELLED')) {
      throw conflict('الجلسة منتهية أو ملغية');
    }

    const isInstructor = auth.userId === session.instructorId;
    const canPublish = isInstructor;
    const role = canPublish ? ('publisher' as const) : ('subscriber' as const);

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

    const participantRole = isInstructor
      ? LiveParticipantRole.HOST
      : auth.schoolRole === MembershipRole.SCHOOL_ADMIN ||
          auth.schoolRole === MembershipRole.SCHOOL_TEACHER
        ? LiveParticipantRole.COHOST
        : LiveParticipantRole.LEARNER;

    const identity = participantIdentity(session.id, auth.userId, deviceId);
    // Every token request is a join or renewal. Store the device-scoped mapping
    // so attendance and moderation never trust a client-supplied identity.
    await tx.liveAttendance.upsert({
      where: { sessionId_userId: { sessionId: session.id, userId: auth.userId } },
      create: {
        sessionId: session.id,
        schoolId: session.schoolId,
        courseRunId: session.courseRunId,
        userId: auth.userId,
        role: participantRole,
        identity,
        deviceId,
        lastSeenAt: new Date(),
      },
      update: {
        courseRunId: session.courseRunId,
        role: participantRole,
        identity,
        deviceId,
        lastSeenAt: new Date(),
        leftAt: null,
      },
    });

    const token = await createParticipantToken({
      roomName: session.roomName,
      identity,
      displayName: 'Alif participant',
      userId: auth.userId,
      courseId: session.courseId,
      sessionId: session.id,
      deviceId,
      participantRole,
      canPublish,
    });

    return {
      serverUrl: env.LIVEKIT_URL,
      token,
      role,
      participantRole,
      canPublish,
      canSubscribe: true,
      expiresAt: new Date(Date.now() + env.LIVEKIT_TOKEN_TTL * 1000).toISOString(),
      credentialsConfigured: livekitConfigured(),
    };
  });
}
