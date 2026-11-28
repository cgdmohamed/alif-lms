import {
  GlobalRole,
  Prisma,
  type CourseRunStatus,
  type LiveSessionStatus,
  type MembershipRole,
} from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Paginated } from '../../utils/pagination.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import { normalizeGlobalRoles } from '../../utils/roles.js';
import { createStaffInTx, deactivateStaff } from '../staff/staff.service.js';
import {
  availabilitySchema,
  type CreateInstructorInput,
  type ListInstructorAssignmentsQuery,
  type ListInstructorsQuery,
  type UpdateInstructorContextInput,
  type WeeklyAvailability,
} from './instructor.schemas.js';

const instructorSelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  globalRole: true,
  staffDeactivatedAt: true,
  instructorDeactivatedAt: true,
  instructorSpecializations: true,
  instructorAvailability: true,
  instructorBlackoutDates: true,
  createdAt: true,
  updatedAt: true,
  globalRoles: { select: { role: true }, orderBy: { createdAt: 'asc' } },
});

type InstructorRow = Prisma.UserGetPayload<{ select: typeof instructorSelect }>;

type InstructorContext = {
  specializations: string[];
  availability: WeeklyAvailability[];
  blackoutDates: string[];
};

const EMPTY_CONTEXT: InstructorContext = {
  specializations: [],
  availability: [],
  blackoutDates: [],
};

export type InstructorDto = InstructorContext & {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  globalRole: GlobalRole;
  globalRoles: GlobalRole[];
  active: boolean;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Reads the stored JSON defensively; writes are validated by the Zod schema. */
function toContext(row: InstructorRow): InstructorContext {
  const parsed = availabilitySchema.safeParse(row.instructorAvailability);
  return {
    specializations: [...row.instructorSpecializations],
    availability: parsed.success ? parsed.data : [],
    blackoutDates: [...row.instructorBlackoutDates],
  };
}

function toDto(row: InstructorRow): InstructorDto {
  const roles = normalizeGlobalRoles(row.globalRoles.map((link) => link.role));
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatarUrl,
    globalRole: row.globalRole,
    globalRoles: roles,
    active: row.staffDeactivatedAt === null && roles.includes(GlobalRole.PLATFORM_INSTRUCTOR),
    deactivatedAt: row.staffDeactivatedAt?.toISOString() ?? null,
    ...toContext(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findInstructor(tx: Tx, userId: string): Promise<InstructorRow> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: instructorSelect });
  if (!user) throw notFound('المحاضر غير موجود');
  const roles = normalizeGlobalRoles(user.globalRoles.map((link) => link.role));
  const isInstructor = roles.includes(GlobalRole.PLATFORM_INSTRUCTOR);
  const wasInstructor =
    user.staffDeactivatedAt !== null && user.instructorDeactivatedAt !== null;
  if (!isInstructor && !wasInstructor) throw notFound('المحاضر غير موجود');
  return user;
}

type InstructorAccess = { schoolId?: string };

/**
 * 360 data is limited to platform staff, the instructor themselves, or school
 * staff whose school actually has a session taught by that instructor.
 */
async function resolveAccess(
  tx: Tx,
  actor: AuthContext,
  instructorId: string,
  requestedSchoolId?: string,
): Promise<InstructorAccess> {
  if (hasPlatformPermission(actor, 'STAFF_READ') || actor.userId === instructorId) {
    return { ...(requestedSchoolId ? { schoolId: requestedSchoolId } : {}) };
  }

  const schoolRole: MembershipRole | undefined = actor.schoolRole;
  if (
    actor.schoolId &&
    (schoolRole === 'SCHOOL_ADMIN' || schoolRole === 'SCHOOL_TEACHER')
  ) {
    if (requestedSchoolId && requestedSchoolId !== actor.schoolId) {
      throw forbidden('لا توجد صلاحية على هذه المدرسة');
    }
    const [session, run] = await Promise.all([
      tx.liveSession.findFirst({
        where: { instructorId, schoolId: actor.schoolId },
        select: { id: true },
      }),
      tx.courseRun.findFirst({
        where: {
          schoolId: actor.schoolId,
          OR: [
            { leadInstructorId: instructorId },
            { instructors: { some: { userId: instructorId } } },
          ],
        },
        select: { id: true },
      }),
    ]);
    if (!session && !run) throw forbidden('لا توجد صلاحية على ملف هذا المحاضر');
    return { schoolId: actor.schoolId };
  }

  throw forbidden('لا توجد صلاحية على ملف هذا المحاضر');
}

const publicSessionSelect = Prisma.validator<Prisma.LiveSessionSelect>()({
  id: true,
  schoolId: true,
  courseId: true,
  courseRunId: true,
  scheduledAt: true,
  startedAt: true,
  endedAt: true,
  status: true,
  deliverySource: true,
  deliveryException: true,
  recordingKey: true,
  createdAt: true,
  school: { select: { id: true, name: true } },
  course: { select: { id: true, title: true } },
  _count: { select: { attendance: true } },
});

type PublicSessionRow = Prisma.LiveSessionGetPayload<{ select: typeof publicSessionSelect }>;

function toSessionView(row: PublicSessionRow) {
  const { recordingKey, ...safe } = row;
  return { ...safe, hasRecording: Boolean(recordingKey) };
}

/** Assignment history keeps sessions and run-level links in one paginated stream. */
export type InstructorAssignmentDto = {
  id: string;
  kind: 'SESSION' | 'COURSE_RUN';
  schoolId: string;
  courseId: string;
  school: { id: string; name: string };
  course: { id: string; title: string };
  assignedAt: string;
  scheduledAt: string | null;
  status: LiveSessionStatus | CourseRunStatus;
  attendanceCount?: number;
  hasRecording?: boolean;
  deliverySource?: string | null;
  deliveryException?: boolean;
  startedAt?: string | null;
  endedAt?: string | null;
  courseRunId?: string | null;
  runName?: string | null;
  runRole?: 'LEAD' | 'ADDITIONAL' | null;
  createdAt: string;
};

function toSessionAssignment(row: PublicSessionRow): InstructorAssignmentDto {
  const view = toSessionView(row);
  return {
    id: row.id,
    kind: 'SESSION',
    schoolId: row.schoolId,
    courseId: row.courseId,
    school: row.school,
    course: row.course,
    assignedAt: row.createdAt.toISOString(),
    scheduledAt: row.scheduledAt.toISOString(),
    status: row.status,
    attendanceCount: row._count.attendance,
    hasRecording: view.hasRecording,
    deliverySource: row.deliverySource,
    deliveryException: row.deliveryException,
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    courseRunId: row.courseRunId,
    createdAt: row.createdAt.toISOString(),
  };
}

const publicRunSelect = Prisma.validator<Prisma.CourseRunSelect>()({
  id: true,
  schoolId: true,
  courseId: true,
  name: true,
  status: true,
  leadInstructorId: true,
  createdAt: true,
  school: { select: { id: true, name: true } },
  course: { select: { id: true, title: true } },
});

type PublicRunRow = Prisma.CourseRunGetPayload<{ select: typeof publicRunSelect }>;

function toRunAssignment(row: PublicRunRow, instructorId: string): InstructorAssignmentDto {
  return {
    id: row.id,
    kind: 'COURSE_RUN',
    schoolId: row.schoolId,
    courseId: row.courseId,
    school: row.school,
    course: row.course,
    assignedAt: row.createdAt.toISOString(),
    scheduledAt: null,
    status: row.status,
    courseRunId: row.id,
    runName: row.name,
    runRole: row.leadInstructorId === instructorId ? 'LEAD' : 'ADDITIONAL',
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listInstructors(query: ListInstructorsQuery): Promise<Paginated<InstructorDto>> {
  const conditions: Prisma.UserWhereInput[] = [];
  if (query.q) {
    conditions.push({
      OR: [
        { name: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
      ],
    });
  }
  if (query.specialization) {
    conditions.push({ instructorSpecializations: { has: query.specialization } });
  }
  const instructorRole: Prisma.UserWhereInput = {
    OR: [
      { globalRole: GlobalRole.PLATFORM_INSTRUCTOR },
      { globalRoles: { some: { role: GlobalRole.PLATFORM_INSTRUCTOR } } },
    ],
  };
  // Deactivation clears role links, so former instructors are identified by the
  // durable marker instead of by staffDeactivatedAt alone.
  const formerInstructor: Prisma.UserWhereInput = {
    staffDeactivatedAt: { not: null },
    instructorDeactivatedAt: { not: null },
  };
  if (query.status === 'INACTIVE') {
    conditions.push(formerInstructor);
  } else if (query.status === 'ACTIVE') {
    conditions.push(instructorRole, { staffDeactivatedAt: null });
  } else {
    conditions.push({ OR: [instructorRole, formerInstructor] });
  }

  const where: Prisma.UserWhereInput = { AND: conditions };
  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.user.findMany({
        where,
        select: instructorSelect,
        orderBy: [{ createdAt: 'desc' }, { email: 'asc' }],
        ...pageSkipTake(query),
      }),
      tx.user.count({ where }),
    ]);
    return paginate(rows.map(toDto), total, query);
  });
}

export async function createInstructor(
  input: CreateInstructorInput,
  actor: AuthContext,
): Promise<InstructorDto> {
  return withSystem(async (tx) => {
    const staff = await createStaffInTx(
      tx,
      {
        email: input.email,
        name: input.name,
        password: input.password,
        roles: [GlobalRole.PLATFORM_INSTRUCTOR],
      },
      actor,
    );
    const context: InstructorContext = {
      specializations: input.specializations,
      availability: input.availability,
      blackoutDates: input.blackoutDates,
    };
    const row = await tx.user.update({
      where: { id: staff.id },
      data: {
        instructorSpecializations: context.specializations,
        instructorAvailability: context.availability as unknown as Prisma.InputJsonValue,
        instructorBlackoutDates: context.blackoutDates,
      },
      select: instructorSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: 'INSTRUCTOR_CONTEXT_UPDATED',
      targetType: 'User',
      targetId: row.id,
      metadata: { from: EMPTY_CONTEXT, to: context },
    });
    return toDto(row);
  });
}

export async function updateInstructorContext(
  userId: string,
  input: UpdateInstructorContextInput,
  actor: AuthContext,
): Promise<InstructorDto> {
  return withSystem(async (tx) => {
    const current = await findInstructor(tx, userId);
    const before = toContext(current);
    const after: InstructorContext = {
      specializations: input.specializations ?? before.specializations,
      availability: input.availability ?? before.availability,
      blackoutDates: input.blackoutDates ?? before.blackoutDates,
    };
    const fields = Object.keys(input);

    const row = await tx.user.update({
      where: { id: current.id },
      data: {
        ...(input.specializations !== undefined
          ? { instructorSpecializations: input.specializations }
          : {}),
        ...(input.availability !== undefined
          ? { instructorAvailability: input.availability as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.blackoutDates !== undefined
          ? { instructorBlackoutDates: input.blackoutDates }
          : {}),
      },
      select: instructorSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: 'INSTRUCTOR_CONTEXT_UPDATED',
      targetType: 'User',
      targetId: row.id,
      metadata: { from: before, to: after, fields },
    });
    return toDto(row);
  });
}

/** Small identity read for route guards; the 360 view adds the aggregated data. */
export async function getInstructor(userId: string): Promise<InstructorDto> {
  return withSystem(async (tx) => toDto(await findInstructor(tx, userId)));
}

/**
 * Reuses the staff deactivation path (role links, sessions, audits) but only
 * after confirming the target is an instructor, so this route cannot be used
 * to deactivate an unrelated staff account.
 */
export async function deactivateInstructor(userId: string, actor: AuthContext) {
  await withSystem((tx) => findInstructor(tx, userId));
  return deactivateStaff(userId, actor);
}

export async function getInstructorProfile(userId: string, actor: AuthContext) {
  return withSystem(async (tx) => {
    const instructor = await findInstructor(tx, userId);
    const access = await resolveAccess(tx, actor, userId);
    const sessionWhere: Prisma.LiveSessionWhereInput = {
      instructorId: userId,
      ...(access.schoolId ? { schoolId: access.schoolId } : {}),
    };
    // Aggregates cover the full authorized scope; only the display list is capped.
    const sessions = await tx.liveSession.findMany({
      where: sessionWhere,
      select: publicSessionSelect,
      orderBy: { scheduledAt: 'desc' },
    });
    const recentSessions = sessions.slice(0, 50);
    const sessionIds = sessions.map((session) => session.id);
    const schoolIds = [...new Set(sessions.map((session) => session.schoolId))];
    const courseIds = [...new Set(sessions.map((session) => session.courseId))];

    const [attendance, runs, audit] = await Promise.all([
      tx.liveAttendance.groupBy({
        by: ['sessionId'],
        where: { sessionId: { in: sessionIds }, role: 'LEARNER', removedAt: null },
        _count: { _all: true },
      }),
      tx.attemptRun.findMany({
        where: {
          liveSessionId: { in: sessionIds },
          schoolId: { in: schoolIds },
          courseId: { in: courseIds },
        },
        select: { scorePercent: true, resultStatus: true, completedAt: true },
      }),
      tx.auditLog.findMany({
        where: {
          ...(access.schoolId ? { schoolId: access.schoolId } : {}),
          OR: [
            { targetId: userId },
            ...(sessionIds.length ? [{ targetId: { in: sessionIds } }] : []),
          ],
        },
        select: { id: true, action: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);

    const attendanceBySession = new Map(
      attendance.map((row) => [row.sessionId, row._count._all]),
    );
    const sessionViews = recentSessions.map((session) => ({
      ...toSessionView(session),
      attendanceCount: attendanceBySession.get(session.id) ?? 0,
    }));
    const courseViews = courseIds.map((courseId) => {
      const courseSessions = sessions.filter((session) => session.courseId === courseId);
      return {
        courseId,
        title: courseSessions[0]?.course.title ?? '',
        sessions: courseSessions.length,
        attendedLearners: courseSessions.reduce(
          (sum, session) => sum + (attendanceBySession.get(session.id) ?? 0),
          0,
        ),
        lastScheduledAt: courseSessions[0]?.scheduledAt.toISOString() ?? null,
      };
    });
    const scoredRuns = runs.filter((run) => typeof run.scorePercent === 'number');
    const averageScorePercent = scoredRuns.length
      ? Math.round(
          scoredRuns.reduce((sum, run) => sum + (run.scorePercent ?? 0), 0) / scoredRuns.length,
        )
      : 0;

    return {
      identity: toDto(instructor),
      summary: {
        assignedCourses: courseIds.length,
        sessions: sessions.length,
        endedSessions: sessions.filter((session) => session.status === 'ENDED').length,
        attendanceRecords: attendance.reduce((sum, row) => sum + row._count._all, 0),
        activityRuns: runs.length,
        averageScorePercent,
      },
      courses: courseViews,
      sessions: sessionViews,
      results: {
        runs: runs.length,
        graded: runs.filter((run) => run.resultStatus === 'GRADED').length,
        averageScorePercent,
        lastCompletedAt:
          runs
            .map((run) => run.completedAt)
            .filter((value): value is Date => value !== null)
            .sort((a, b) => b.getTime() - a.getTime())[0]?.toISOString() ?? null,
      },
      activity: audit.map((row) => ({
        id: row.id,
        action: row.action,
        at: row.createdAt.toISOString(),
      })),
    };
  });
}

export async function listInstructorAssignments(
  userId: string,
  query: ListInstructorAssignmentsQuery,
  actor: AuthContext,
): Promise<Paginated<InstructorAssignmentDto>> {
  return withSystem(async (tx) => {
    await findInstructor(tx, userId);
    const access = await resolveAccess(tx, actor, userId, query.schoolId);
    const sessionWhere: Prisma.LiveSessionWhereInput = {
      instructorId: userId,
      ...(access.schoolId ? { schoolId: access.schoolId } : {}),
    };
    const runWhere: Prisma.CourseRunWhereInput = {
      ...(access.schoolId ? { schoolId: access.schoolId } : {}),
      OR: [
        { leadInstructorId: userId },
        { instructors: { some: { userId } } },
      ],
    };
    const [sessions, runs] = await Promise.all([
      tx.liveSession.findMany({
        where: sessionWhere,
        select: publicSessionSelect,
        orderBy: { createdAt: 'desc' },
      }),
      tx.courseRun.findMany({
        where: runWhere,
        select: publicRunSelect,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const assignments = [
      ...sessions.map(toSessionAssignment),
      ...runs.map((run) => toRunAssignment(run, userId)),
    ].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt));
    const { skip, take } = pageSkipTake(query);
    return paginate(assignments.slice(skip, skip + take), assignments.length, query);
  });
}
