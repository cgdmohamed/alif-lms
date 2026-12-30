import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
import { entitledCourseFilter } from '../individuals/individual-access.provider.js';
import {
  availabilitySchema,
  availabilityWindowCovers,
} from '../instructor/instructor.schemas.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import {
  badRequest,
  conflict,
  forbidden,
  HttpError,
  notFound,
} from '../../utils/http-error.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import type {
  BulkCreateLiveSessionsInput,
  CancelLiveSessionInput,
  CreateLiveSessionInput,
  ListLiveSessionsInput,
  UpdateLiveSessionInput,
} from './live.schemas.js';
import { createParticipantToken, livekitConfigured, participantIdentity } from './livekit.service.js';
import {
  isRecordingWithinRetention,
  presignRecordingUrl,
  stableSignedPlaybackUrl,
} from './live-playback.service.js';
import { paginate, pageSkipTake } from '../../utils/pagination.js';
import {
  notifyLiveSessionCancelled,
  notifyLiveSessionCreated,
  notifyLiveSessionStarting,
  notifyLiveSessionUpdated,
  notifyRecordingReady,
} from '../notifications/notification.events.js';

const LIVE_RECORDINGS_MODULE = 'تسجيلات الللايف';
const MINUTE_MS = 60 * 1000;
const DEFAULT_DURATION_MINUTES = 60;
const MAX_DURATION_MINUTES = 480;

function sessionEnd(startsAt: Date, durationMinutes: number): Date {
  return new Date(startsAt.getTime() + durationMinutes * MINUTE_MS);
}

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

export function individualVisibility(auth: Pick<AuthContext, 'userId'>): Prisma.LiveSessionWhereInput {
  return {
    courseRunId: null,
    course: entitledCourseFilter(auth.userId),
    OR: [
      { visibleToIndividuals: true },
      // Preserve discovery of recordings already hosted in the individual tenant.
      { status: 'ENDED', recordingKey: { not: null }, school: { isDirectTenant: true } },
    ],
  };
}

function isSchoolLearner(auth: AuthContext, instructorId?: string) {
  return auth.globalRole !== 'PLATFORM_OWNER' && auth.schoolRole === 'STUDENT' && auth.userId !== instructorId;
}

async function assertSchoolGroupAccess(tx: Tx, session: LiveSession, auth: AuthContext) {
  if (!session.courseRunId || !isSchoolLearner(auth, session.instructorId)) return;
  const member = auth.schoolId === session.schoolId && await tx.courseRunMember.findFirst({
    where: { courseRunId: session.courseRunId, studentId: auth.userId },
    select: { id: true },
  });
  if (!member) throw forbidden('هذا اللقاء مخصص لطلاب المجموعة التدريبية');
  const access = await evaluateCourseAccess(tx, {
    schoolId: session.schoolId, courseId: session.courseId, userId: auth.userId, schoolRole: 'STUDENT',
  });
  if (!access.allowed) throw forbidden(courseAccessDenialMessage(access.reason));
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

/** Stable Postgres advisory-lock pair, scoped so different objects cannot collide. */
function scheduleLockPair(scope: 'school' | 'instructor' | 'session', id: string): [number, number] {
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

/**
 * Serializes every mutation of one session. Must be taken before reading the
 * row so merged updates and status transitions never use a stale snapshot.
 * Transaction-scoped, so the lock is released on commit or rollback.
 */
async function lockSession(tx: Tx, id: string): Promise<void> {
  const [first, second] = scheduleLockPair('session', id);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${first}::int, ${second}::int)`;
}

function sameSchoolIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Rejects overlapping scheduled/live meetings using each row's explicit duration. */
async function assertNoScheduleConflict(
  tx: Tx,
  schoolId: string,
  input: { instructorId: string; scheduledAt: Date; durationMinutes?: number },
  excludeId?: string,
): Promise<void> {
  const startsAt = input.scheduledAt.getTime();
  const durationMinutes = input.durationMinutes ?? DEFAULT_DURATION_MINUTES;
  const endsAt = startsAt + durationMinutes * MINUTE_MS;
  const candidates = await tx.liveSession.findMany({
    where: {
      ...(excludeId ? { id: { not: excludeId } } : {}),
      status: { in: ['SCHEDULED', 'LIVE'] },
      scheduledAt: {
        gte: new Date(startsAt - MAX_DURATION_MINUTES * MINUTE_MS),
        lt: new Date(endsAt),
      },
      OR: [{ schoolId }, { instructorId: input.instructorId }],
    },
    select: { scheduledAt: true, durationMinutes: true },
  });
  const overlaps = candidates.some(({ scheduledAt, durationMinutes: existingDuration }) => {
    const existingStart = scheduledAt.getTime();
    return existingStart < endsAt && existingStart + existingDuration * MINUTE_MS > startsAt;
  });
  if (overlaps) {
    throw conflict(
      'يوجد تعارض في الموعد: للمحاضر أو للمدرسة لقاء آخر متداخل مع هذا الوقت. اختر موعداً مختلفاً.',
    );
  }
}

/**
 * Applies the instructor's optional weekly windows and blackout dates to the
 * whole reserved interval. Empty weekly availability means unrestricted,
 * preserving behaviour for instructors who have not set a schedule.
 */
function assertInstructorAvailable(
  instructor: {
    instructorAvailability: Prisma.JsonValue;
    instructorBlackoutDates: string[];
  },
  scheduledAt: Date,
  durationMinutes: number,
): void {
  const endsAt = sessionEnd(scheduledAt, durationMinutes);
  const lastMoment = new Date(endsAt.getTime() - 1);
  const dates = [scheduledAt.toISOString().slice(0, 10)];
  const lastDate = lastMoment.toISOString().slice(0, 10);
  if (lastDate !== dates[0]) dates.push(lastDate);
  const blackoutDates = new Set(instructor.instructorBlackoutDates);
  if (dates.some((date) => blackoutDates.has(date))) {
    throw conflict('المحاضر وقّت إجازة في هذا التاريخ. اختر موعداً آخر.');
  }

  const parsed = availabilitySchema.safeParse(instructor.instructorAvailability);
  if (!parsed.success || parsed.data.length === 0) return;
  if (!parsed.data.some((window) => availabilityWindowCovers(window, scheduledAt, endsAt))) {
    throw conflict('الموعد خارج أوقات متاحة المحاضر. اختر موعداً آخر.');
  }
}

type SessionInstructor = {
  instructorAvailability: Prisma.JsonValue;
  instructorBlackoutDates: string[];
};

/** Platform source requires staff; school source requires an active school teacher/admin. */
async function assertSessionInstructor(
  tx: Tx,
  schoolId: string,
  instructorId: string,
  source: LiveDeliverySource,
): Promise<SessionInstructor> {
  const instructor = await tx.user.findUnique({
    where: { id: instructorId },
    select: {
      globalRole: true,
      globalRoles: { select: { role: true } },
      instructorAvailability: true,
      instructorBlackoutDates: true,
    },
  });
  if (!instructor) throw notFound('المحاضر غير موجود');

  if (source === 'PLATFORM') {
    // A second role raises the compatibility scalar role, so read the link too.
    const roles = effectiveGlobalRoles({
      globalRole: instructor.globalRole,
      globalRoles: instructor.globalRoles.map((link) => link.role),
    });
    if (
      !roles.includes(GlobalRole.PLATFORM_INSTRUCTOR) &&
      !roles.includes(GlobalRole.PLATFORM_OWNER)
    ) {
      throw badRequest('مصدر المنصة يتطلب مدرساً من مدرسي المنصة');
    }
  } else {
    const membership = await tx.schoolMembership.findUnique({
      where: { userId_schoolId: { userId: instructorId, schoolId } },
    });
    if (
      !membership ||
      membership.status !== 'ACTIVE' ||
      (membership.role !== 'SCHOOL_TEACHER' && membership.role !== 'SCHOOL_ADMIN')
    ) {
      throw badRequest('مصدر المدرسة يتطلب معلماً نشطاً في هذه المدرسة');
    }
  }
  return instructor;
}

/** Creates a session inside an existing transaction so lesson creation stays atomic. */
export async function createSessionInTx(tx: Tx, input: CreateLiveSessionInput, auth: AuthContext) {
  const scheduledAt = input.scheduledAt;
  const durationMinutes = input.durationMinutes ?? DEFAULT_DURATION_MINUTES;
  const deliveryException = input.deliveryException ?? false;
  const visibleSchoolIds = input.visibleSchoolIds ?? [];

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
  if (visibleSchoolIds.length && auth.globalRole !== 'PLATFORM_OWNER') {
    throw forbidden('مشاركة الجلسة مع مدارس أخرى مقتصرة على مدير المنصة');
  }

  const school = await tx.school.findUnique({ where: { id: schoolId } });
  if (!school) throw notFound('المدرسة غير موجودة');

  const source = input.deliverySource ?? defaultSource(school.liveDeliveryMode);
  if (!sourceAllowed(school.liveDeliveryMode, source) && !deliveryException) {
    throw forbidden(`نمط التسليم لهذه المدرسة لا يسمح بمصدر ${source}`);
  }
  if (
    deliveryException &&
    auth.globalRole !== 'PLATFORM_OWNER' &&
    auth.schoolRole !== 'SCHOOL_ADMIN'
  ) {
    throw forbidden('استثناء نمط التسليم مسموح لمدير المنصة أو أدمن المدرسة فقط');
  }

  const instructor = await assertSessionInstructor(tx, schoolId, input.instructorId, source);
  assertInstructorAvailable(instructor, scheduledAt, durationMinutes);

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
  const visibleToIndividuals = input.visibleToIndividuals ?? false;
  if (visibleToIndividuals && auth.globalRole !== 'PLATFORM_OWNER') {
    throw forbidden('إتاحة اللقاء للأفراد مقتصرة على مدير المنصة');
  }
  if (visibleToIndividuals && courseRunId) throw badRequest('لا يمكن إتاحة لقاء المجموعة التدريبية للأفراد');

  await lockScheduleSlots(tx, schoolId, input.instructorId);
  await assertNoScheduleConflict(tx, schoolId, {
    instructorId: input.instructorId,
    scheduledAt,
    durationMinutes,
  });

  const session = await tx.liveSession.create({
    data: {
      schoolId,
      courseId: input.courseId,
      courseRunId,
      instructorId: input.instructorId,
      deliverySource: source,
      deliveryException,
      scheduledAt,
      durationMinutes,
      visibleSchoolIds,
      visibleToIndividuals,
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
      deliveryException,
      durationMinutes,
      visibleToIndividuals,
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

function storedVisibleSchoolIds(value: Prisma.JsonValue): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** Reschedules an active session and revalidates duration, instructor and conflicts. */
export async function updateSession(
  id: string,
  input: UpdateLiveSessionInput,
  auth: AuthContext,
) {
  const updated = await withSystem(async (tx) => {
    // Lock before reading: a concurrent patch must not merge into a stale row.
    await lockSession(tx, id);
    const session = await tx.liveSession.findUnique({ where: { id } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanManage(auth, session);
    if (session.status === 'ENDED' || session.status === 'CANCELLED') {
      throw conflict('لا يمكن تعديل جلسة منتهية أو ملغية');
    }

    const storedVisibility = storedVisibleSchoolIds(session.visibleSchoolIds);
    // Only an explicit change to sharing is owner-only. Preserving the owner's
    // visibility while editing the time or duration is allowed for managers.
    const sharingChanged =
      input.visibleSchoolIds !== undefined &&
      !sameSchoolIds(input.visibleSchoolIds, storedVisibility);
    if (sharingChanged && auth.globalRole !== 'PLATFORM_OWNER') {
      throw forbidden('مشاركة الجلسة مع مدارس أخرى مقتصرة على مدير المنصة');
    }
    const audienceChanged = input.visibleToIndividuals !== undefined && input.visibleToIndividuals !== session.visibleToIndividuals;
    if (audienceChanged && auth.globalRole !== 'PLATFORM_OWNER') {
      throw forbidden('إتاحة اللقاء للأفراد مقتصرة على مدير المنصة');
    }
    const groupChanged = input.courseRunId !== undefined && input.courseRunId !== session.courseRunId;
    if ((audienceChanged || groupChanged) && session.status !== 'SCHEDULED') {
      throw conflict('لا يمكن تغيير جمهور اللقاء أو مجموعته بعد بدء اللقاء');
    }

    const next = {
      scheduledAt: input.scheduledAt ?? session.scheduledAt,
      durationMinutes: input.durationMinutes ?? session.durationMinutes,
      instructorId: input.instructorId ?? session.instructorId,
      deliverySource: input.deliverySource ?? session.deliverySource,
      deliveryException: input.deliveryException ?? session.deliveryException,
      visibleSchoolIds: input.visibleSchoolIds ?? storedVisibility,
      visibleToIndividuals: input.visibleToIndividuals ?? session.visibleToIndividuals,
      courseRunId: input.courseRunId === undefined ? session.courseRunId : input.courseRunId,
    };
    if (next.visibleToIndividuals && next.courseRunId) throw badRequest('لا يمكن إتاحة لقاء المجموعة التدريبية للأفراد');

    if (input.deliverySource !== undefined || input.deliveryException !== undefined) {
      const school = await tx.school.findUnique({ where: { id: session.schoolId } });
      if (!school) throw notFound('المدرسة غير موجودة');
      if (!sourceAllowed(school.liveDeliveryMode, next.deliverySource) && !next.deliveryException) {
        throw forbidden(`نمط التسليم لهذه المدرسة لا يسمح بمصدر ${next.deliverySource}`);
      }
      if (
        input.deliveryException === true &&
        auth.globalRole !== 'PLATFORM_OWNER' &&
        auth.schoolRole !== 'SCHOOL_ADMIN'
      ) {
        throw forbidden('استثناء نمط التسليم مسموح لمدير المنصة أو أدمن المدرسة فقط');
      }
    }

    const instructor = await assertSessionInstructor(
      tx,
      session.schoolId,
      next.instructorId,
      next.deliverySource,
    );
    assertInstructorAvailable(instructor, next.scheduledAt, next.durationMinutes);
    await assertCourseRunForSession(tx, {
      schoolId: session.schoolId,
      courseId: session.courseId,
      instructorId: next.instructorId,
      courseRunId: next.courseRunId,
    });

    await lockScheduleSlots(tx, session.schoolId, next.instructorId);
    await assertNoScheduleConflict(
      tx,
      session.schoolId,
      {
        instructorId: next.instructorId,
        scheduledAt: next.scheduledAt,
        durationMinutes: next.durationMinutes,
      },
      session.id,
    );

    const row = await tx.liveSession.update({
      where: { id },
      data: {
        scheduledAt: next.scheduledAt,
        durationMinutes: next.durationMinutes,
        instructorId: next.instructorId,
        deliverySource: next.deliverySource,
        deliveryException: next.deliveryException,
        visibleSchoolIds: next.visibleSchoolIds,
        visibleToIndividuals: next.visibleToIndividuals,
        courseRunId: next.courseRunId,
      },
    });
    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId: session.schoolId,
      action: 'LIVE_SESSION_UPDATED',
      targetType: 'LiveSession',
      targetId: session.id,
      metadata: {
        from: {
          scheduledAt: session.scheduledAt.toISOString(),
          durationMinutes: session.durationMinutes,
          instructorId: session.instructorId,
          visibleToIndividuals: session.visibleToIndividuals,
          courseRunId: session.courseRunId,
        },
        to: {
          scheduledAt: next.scheduledAt.toISOString(),
          durationMinutes: next.durationMinutes,
          instructorId: next.instructorId,
          visibleToIndividuals: next.visibleToIndividuals,
          courseRunId: next.courseRunId,
        },
      },
    });
    return row;
  });
  await notifyLiveSessionUpdated(updated).catch(() => undefined);
  return updated;
}

export async function cancelSession(
  id: string,
  input: CancelLiveSessionInput,
  auth: AuthContext,
) {
  const updated = await withSystem(async (tx) => {
    // Shared with start/end: only one status transition can win per session.
    await lockSession(tx, id);
    const session = await tx.liveSession.findUnique({ where: { id } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanManage(auth, session);
    if (session.status !== 'SCHEDULED') {
      throw conflict('يمكن إلغاء اللقاءات المجدولة فقط');
    }
    // Conditional transition also guards against writers that bypass the lock.
    const claimed = await tx.liveSession.updateMany({
      where: { id, status: 'SCHEDULED' },
      data: { status: 'CANCELLED' },
    });
    if (claimed.count !== 1) throw conflict('تغيّرت حالة اللقاء أثناء الإلغاء');
    const row = await tx.liveSession.findUniqueOrThrow({ where: { id } });
    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId: session.schoolId,
      action: 'LIVE_SESSION_CANCELLED',
      targetType: 'LiveSession',
      targetId: session.id,
      metadata: input.reason ? { reason: input.reason } : {},
    });
    return row;
  });
  await notifyLiveSessionCancelled(updated).catch(() => undefined);
  return updated;
}

export type BulkSessionRowResult = {
  index: number;
  ok: boolean;
  id?: string;
  error?: { code: string; message: string };
};

export type BulkScheduleResult = {
  committed: boolean;
  total: number;
  succeeded: number;
  failed: number;
  results: BulkSessionRowResult[];
};

class BulkSessionRollback extends Error {
  constructor(public readonly results: BulkSessionRowResult[]) {
    super('bulk session scheduling rolled back');
  }
}

/**
 * All-or-nothing batch: each row is attempted in a savepoint so conflicts are
 * reported per row, but any failure rolls the whole batch back. A single audit
 * record carrying one batch id ties the committed rows together.
 */
export async function createSessionsBulk(
  input: BulkCreateLiveSessionsInput,
  auth: AuthContext,
): Promise<BulkScheduleResult> {
  const total = input.sessions.length;
  const outcome = await withSystem(async (tx) => {
    const results: BulkSessionRowResult[] = [];
    const created: LiveSession[] = [];

    for (const [index, row] of input.sessions.entries()) {
      await tx.$executeRawUnsafe(`SAVEPOINT bulk_live_session_${index}`);
      try {
        const session = await createSessionInTx(tx, row, auth);
        created.push(session);
        results.push({ index, ok: true, id: session.id });
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT bulk_live_session_${index}`);
      } catch (error) {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT bulk_live_session_${index}`);
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT bulk_live_session_${index}`);
        if (!(error instanceof HttpError)) throw error;
        results.push({
          index,
          ok: false,
          error: { code: error.code, message: error.message },
        });
      }
    }

    if (results.some((result) => !result.ok)) throw new BulkSessionRollback(results);

    const batchId = randomUUID();
    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId: created[0]?.schoolId,
      action: 'LIVE_SESSION_BULK_CREATED',
      targetType: 'LiveSession',
      targetId: created[0]?.id,
      metadata: { batchId, count: created.length, sessionIds: created.map((session) => session.id) },
    });
    return { results, created };
  })
    .then((value) => ({ rolledBack: false as const, ...value }))
    .catch((error: unknown) => {
      if (error instanceof BulkSessionRollback) {
        return { rolledBack: true as const, results: error.results };
      }
      throw error;
    });

  if (outcome.rolledBack) {
    const failed = outcome.results.filter((result) => !result.ok).length;
    return { committed: false, total, succeeded: 0, failed, results: outcome.results };
  }

  for (const session of outcome.created) {
    await notifyLiveSessionCreated(session).catch(() => undefined);
  }
  return { committed: true, total, succeeded: total, failed: 0, results: outcome.results };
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
  const readPage = async (tx: Tx) => {
    const visibility = auth.isDirectTenant ? individualVisibility(auth) : visibilityWhere(auth);
    let groupVisibility: Prisma.LiveSessionWhereInput = {};
    if (!auth.isDirectTenant && isSchoolLearner(auth)) {
      const groups = auth.schoolId ? await tx.courseRun.findMany({
        where: { schoolId: auth.schoolId, members: { some: { studentId: auth.userId } } },
        select: { id: true, courseId: true },
      }) : [];
      const courses = new Set<string>();
      for (const courseId of new Set(groups.map((group) => group.courseId))) {
        const access = await evaluateCourseAccess(tx, {
          schoolId: auth.schoolId!, courseId, userId: auth.userId, schoolRole: 'STUDENT',
        });
        if (access.allowed) courses.add(courseId);
      }
      groupVisibility = { OR: [
        { instructorId: auth.userId },
        { courseRunId: null },
        { courseRunId: { in: groups.filter((group) => courses.has(group.courseId)).map((group) => group.id) } },
      ] };
    }
    const where: Prisma.LiveSessionWhereInput = {
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
      ...(filters.courseRunId ? { courseRunId: filters.courseRunId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      AND: [visibility, groupVisibility],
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
  };
  const { rows, total } = auth.isDirectTenant ? await withSystem(readPage) : await withDb(liveDbContext(auth), readPage);

  return withSystem(async (tx) => {
    const relations = await tx.liveSession.findMany({
      where: { id: { in: rows.map((row) => row.id) } },
      select: {
        id: true,
        course: { select: { id: true, title: true } },
        courseRun: { select: { id: true, name: true } },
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

async function readVisibleSession(id: string, auth: AuthContext) {
  if (auth.isDirectTenant) {
    const session = await withSystem((tx) => tx.liveSession.findFirst({ where: { id, ...individualVisibility(auth) } }));
    if (!session) throw notFound('الجلسة غير موجودة');
    return session;
  }
  const session = await withDb(liveDbContext(auth), (tx) => tx.liveSession.findUnique({ where: { id } }));
  if (!session) throw notFound('الجلسة غير موجودة');
  assertCanView(auth, session);
  return session;
}

export async function getSession(id: string, auth: AuthContext) {
  const session = await readVisibleSession(id, auth);
  if (!auth.isDirectTenant && session.courseRunId && isSchoolLearner(auth, session.instructorId)) {
    await withSystem((tx) => assertSchoolGroupAccess(tx, session, auth));
  }
  const detailed = await withSystem((tx) =>
    tx.liveSession.findUnique({
      where: { id },
      include: {
        course: { select: { id: true, title: true } },
        courseRun: { select: { id: true, name: true } },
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

/**
 * Live playback uses the session audience rules. Recordings retain the
 * existing school visibility or individual course entitlement rules.
 */
async function resolvePlaybackSession(id: string, auth: AuthContext) {
  if (auth.isDirectTenant !== true) {
    const session = await readVisibleSession(id, auth);
    if (session.status === 'LIVE' && session.courseRunId && isSchoolLearner(auth, session.instructorId)) {
      await withSystem((tx) => assertSchoolGroupAccess(tx, session, auth));
    }
    return session;
  }
  // Entitlement rows are platform-context only; the read is trusted and the
  // authorization is the explicit runtime entitlement check below.
  const row = await withSystem((tx) =>
    tx.liveSession.findUnique({
      where: { id },
      select: {
        id: true,
        courseId: true,
        status: true,
        roomName: true,
        recordingKey: true,
        scheduledAt: true,
        startedAt: true,
        endedAt: true,
      },
    }),
  );
  if (!row) throw notFound('الجلسة غير موجودة');
  if (row.status === 'LIVE') return readVisibleSession(id, auth);
  const access = await withSystem((tx) =>
    evaluateCourseAccess(tx, {
      schoolId: auth.schoolId as string,
      courseId: row.courseId,
      userId: auth.userId,
      schoolRole: 'STUDENT',
    }),
  );
  if (!access.allowed) throw forbidden(courseAccessDenialMessage(access.reason));
  return row;
}

/** Resolves a player URL server-side so no channel, token, or recording key reaches the UI. */
export async function getPlaybackSource(
  id: string,
  auth: AuthContext,
  forceRefresh = false,
): Promise<LivePlaybackSource> {
  const session = await resolvePlaybackSession(id, auth);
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
    // Same session lock as cancellation and rescheduling, so a read-then-write
    // transition cannot overwrite a committed CANCELLED/LIVE state.
    await lockSession(tx, id);
    const session = await tx.liveSession.findUnique({ where: { id } });
    if (!session) throw notFound('الجلسة غير موجودة');
    assertCanManage(auth, session);

    if (status === 'LIVE') {
      if (session.status === 'ENDED' || session.status === 'CANCELLED') {
        throw conflict('لا يمكن بدء جلسة منتهية أو ملغية');
      }
      if (session.status === 'LIVE') return session;
    } else if (session.status === 'ENDED') {
      return session;
    }

    const fromStatus: LiveSessionStatus[] = status === 'LIVE' ? ['SCHEDULED'] : ['SCHEDULED', 'LIVE'];
    const claimed = await tx.liveSession.updateMany({
      where: { id, status: { in: fromStatus } },
      data:
        status === 'LIVE'
          ? { status: 'LIVE', startedAt: new Date() }
          : { status: 'ENDED', endedAt: new Date() },
    });
    if (claimed.count !== 1) throw conflict('تغيّرت حالة اللقاء أثناء تحديثها');
    const row = await tx.liveSession.findUniqueOrThrow({ where: { id } });

    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId: session.schoolId,
      action: status === 'LIVE' ? 'LIVE_SESSION_STARTED' : 'LIVE_SESSION_ENDED',
      targetType: 'LiveSession',
      targetId: session.id,
    });

    return row;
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
