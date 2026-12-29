import {
  CourseStatus,
  GlobalRole,
  MembershipRole,
  MembershipStatus,
  Prisma,
} from '@prisma/client';
import { assertSeatAvailable, findActiveLicense, getSeatUsage, lockSeatSlot } from '../billing/license-access.service.js';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Paginated } from '../../utils/pagination.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import { notifyAssignmentCreated } from '../notifications/notification.events.js';
import type {
  AddRunInstructorsInput,
  AddRunMembersInput,
  CreateCourseRunInput,
  EligibleInstructorQuery,
  ListCourseRunsQuery,
  UpdateCourseRunInput,
} from './course-runs.schemas.js';

type Selection = { classGroupIds: string[]; studentIds: string[] };
type StudentSnapshot = { studentId: string; sourceClassGroupId: string | null };

const TEACHING_GLOBAL_ROLES: GlobalRole[] = [
  GlobalRole.PLATFORM_INSTRUCTOR,
  GlobalRole.PLATFORM_OWNER,
];
const TEACHING_SCHOOL_ROLES: MembershipRole[] = [
  MembershipRole.SCHOOL_TEACHER,
  MembershipRole.SCHOOL_ADMIN,
];

const summarySelect = Prisma.validator<Prisma.CourseRunSelect>()({
  id: true,
  schoolId: true,
  courseId: true,
  name: true,
  period: true,
  status: true,
  leadInstructorId: true,
  createdAt: true,
  updatedAt: true,
  school: { select: { id: true, name: true } },
  course: { select: { id: true, title: true } },
  leadInstructor: { select: { id: true, name: true } },
  _count: { select: { members: true, instructors: true } },
});

const detailSelect = Prisma.validator<Prisma.CourseRunSelect>()({
  ...summarySelect,
  members: {
    orderBy: { joinedAt: 'asc' },
    select: {
      id: true,
      studentId: true,
      sourceClassGroupId: true,
      joinedAt: true,
      student: { select: { id: true, name: true, email: true } },
    },
  },
  instructors: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      userId: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
  },
});

type SummaryRow = Prisma.CourseRunGetPayload<{ select: typeof summarySelect }>;
type DetailRow = Prisma.CourseRunGetPayload<{ select: typeof detailSelect }>;

export type CourseRunSummaryDto = {
  id: string;
  schoolId: string;
  courseId: string;
  name: string;
  period: string | null;
  status: SummaryRow['status'];
  leadInstructorId: string;
  school: { id: string; name: string };
  course: { id: string; title: string };
  leadInstructor: { id: string; name: string };
  memberCount: number;
  instructorCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CourseRunDetailDto = CourseRunSummaryDto & {
  members: Array<{
    id: string;
    studentId: string;
    sourceClassGroupId: string | null;
    joinedAt: string;
    courseAccess: 'GRANTED' | 'UNASSIGNED' | 'UNAVAILABLE' | 'INACTIVE';
    student: { id: string; name: string; email: string };
  }>;
  instructors: Array<{
    id: string;
    userId: string;
    createdAt: string;
    user: { id: string; name: string; email: string };
  }>;
};

export type EligibleInstructorDto = {
  userId: string;
  name: string;
  source: 'PLATFORM' | 'SCHOOL';
  role: 'PLATFORM_OWNER' | 'PLATFORM_INSTRUCTOR' | 'SCHOOL_ADMIN' | 'SCHOOL_TEACHER';
};

function toSummary(row: SummaryRow): CourseRunSummaryDto {
  return {
    id: row.id,
    schoolId: row.schoolId,
    courseId: row.courseId,
    name: row.name,
    period: row.period,
    status: row.status,
    leadInstructorId: row.leadInstructorId,
    school: row.school,
    course: row.course,
    leadInstructor: row.leadInstructor,
    memberCount: row._count.members,
    // The lead is stored on CourseRun; links hold only additional instructors.
    instructorCount: row._count.instructors + 1,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function toDetail(tx: Tx, row: DetailRow): Promise<CourseRunDetailDto> {
  const [usage, active] = await Promise.all([
    getSeatUsage(tx, row.schoolId, row.courseId),
    activeRunStudents(tx, row.schoolId, row.members.map(({ studentId }) => studentId)),
  ]);
  const assigned = new Set(usage?.studentIds);
  return {
    ...toSummary(row),
    members: row.members.map((member) => ({
      ...member,
      joinedAt: member.joinedAt.toISOString(),
      courseAccess: !active.has(member.studentId) ? 'INACTIVE'
        : !usage || usage.used > usage.seats ? 'UNAVAILABLE'
          : assigned.has(member.studentId) ? 'GRANTED' : 'UNASSIGNED',
    })),
    instructors: row.instructors.map((instructor) => ({
      ...instructor,
      createdAt: instructor.createdAt.toISOString(),
    })),
  };
}

async function activeRunStudents(tx: Tx, schoolId: string, userIds: string[]) {
  const memberships = await tx.schoolMembership.findMany({
    where: { schoolId, userId: { in: userIds }, role: MembershipRole.STUDENT, status: MembershipStatus.ACTIVE },
    select: { userId: true },
  });
  return new Set(memberships.map(({ userId }) => userId));
}

export async function assignRunCourse(schoolId: string, runId: string, actor: AuthContext) {
  const assignments = await withSystem(async (tx) => {
    const run = await tx.courseRun.findFirst({
      where: { id: runId, schoolId },
      select: { courseId: true, members: { select: { studentId: true } } },
    });
    if (!run) throw notFound('المجموعة التدريبية غير موجودة');
    await lockSeatSlot(tx, schoolId, run.courseId);
    const usage = await assertSeatAvailable(tx, schoolId, run.courseId);
    const active = await activeRunStudents(tx, schoolId, run.members.map(({ studentId }) => studentId));
    const assigned = new Set(usage.studentIds);
    const pending = [...active].filter((id) => !assigned.has(id));
    if (pending.length === 0) return [];
    await assertSeatAvailable(tx, schoolId, run.courseId, pending);
    const rows = await tx.assignment.createManyAndReturn({
      data: pending.map((studentId) => ({
        schoolId, courseId: run.courseId, studentId, target: 'STUDENT', createdById: actor.userId,
      })),
    });
    await writeAudit(tx, {
      actorId: actor.userId, schoolId, action: 'COURSE_RUN_COURSE_ASSIGNED',
      targetType: 'CourseRun', targetId: runId, metadata: { courseId: run.courseId, assigned: rows.length },
    });
    return rows;
  });
  for (const assignment of assignments) await notifyAssignmentCreated(assignment).catch(() => undefined);
  return { assigned: assignments.length };
}

/**
 * Route guards enforce the school scope before this trusted read. Platform
 * instructors are hidden by User RLS, so relation hydration uses withSystem;
 * direct RLS isolation is covered separately in tenant-isolation tests.
 */
function readInContext<T>(_schoolId: string, _ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withSystem(fn);
}

async function assertSchool(tx: Tx, schoolId: string) {
  const school = await tx.school.findUnique({
    where: { id: schoolId },
    select: { id: true },
  });
  if (!school) throw notFound('المدرسة غير موجودة');
}

async function assertCourseUsable(tx: Tx, schoolId: string, courseId: string, actor: AuthContext) {
  const course = await tx.course.findUnique({
    where: { id: courseId },
    select: { id: true, status: true },
  });
  if (!course) throw notFound('الدورة غير موجودة');
  if (effectiveGlobalRoles(actor).includes(GlobalRole.PLATFORM_OWNER)) return;
  if (course.status !== CourseStatus.PUBLISHED) throw forbidden('الدورة غير منشورة');
  if (!(await findActiveLicense(tx, schoolId, courseId))) {
    throw forbidden('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
  }
}

type InstructorCandidateRow = Prisma.UserGetPayload<{
  select: {
    id: true;
    name: true;
    globalRole: true;
    globalRoles: { select: { role: true } };
    memberships: { select: { role: true } };
  };
}>;

function instructorCandidateSelect(schoolId: string) {
  return Prisma.validator<Prisma.UserSelect>()({
    id: true,
    name: true,
    globalRole: true,
    globalRoles: { select: { role: true } },
    memberships: {
      where: { schoolId, status: MembershipStatus.ACTIVE },
      select: { role: true },
    },
  });
}

/** Shared by assignment validation and the school-authorized instructor lookup. */
function instructorQualification(user: InstructorCandidateRow) {
  const roles = effectiveGlobalRoles({
    globalRole: user.globalRole,
    globalRoles: user.globalRoles.map((link) => link.role),
  });
  return {
    platformRole: roles.find((role) => TEACHING_GLOBAL_ROLES.includes(role)) ?? null,
    schoolRole:
      user.memberships.find((membership) => TEACHING_SCHOOL_ROLES.includes(membership.role))?.role ??
      null,
  };
}

function eligibleInstructorWhere(schoolId: string, q?: string): Prisma.UserWhereInput {
  const qualified: Prisma.UserWhereInput = {
    OR: [
      { globalRoles: { some: { role: { in: TEACHING_GLOBAL_ROLES } } } },
      // Legacy users without role links still resolve from the scalar role.
      { globalRoles: { none: {} }, globalRole: { in: TEACHING_GLOBAL_ROLES } },
      {
        memberships: {
          some: {
            schoolId,
            status: MembershipStatus.ACTIVE,
            role: { in: TEACHING_SCHOOL_ROLES },
          },
        },
      },
    ],
  };
  if (!q) return qualified;
  return {
    AND: [
      qualified,
      {
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
        ],
      },
    ],
  };
}

function toEligibleInstructor(row: InstructorCandidateRow): EligibleInstructorDto {
  const { platformRole, schoolRole } = instructorQualification(row);
  if (platformRole) {
    return {
      userId: row.id,
      name: row.name,
      source: 'PLATFORM',
      role:
        platformRole === GlobalRole.PLATFORM_OWNER ? 'PLATFORM_OWNER' : 'PLATFORM_INSTRUCTOR',
    };
  }
  if (schoolRole) {
    return {
      userId: row.id,
      name: row.name,
      source: 'SCHOOL',
      role: schoolRole === MembershipRole.SCHOOL_ADMIN ? 'SCHOOL_ADMIN' : 'SCHOOL_TEACHER',
    };
  }
  throw badRequest('المحاضر غير مؤهل للتدريس في هذه المدرسة');
}

/**
 * Both platform instructors/owners and active school teachers/admins can teach
 * a run, matching the two live-session sources. Deactivated staff have no
 * effective platform role and are rejected.
 */
async function assertQualifiedInstructor(tx: Tx, schoolId: string, userId: string, label: string) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: instructorCandidateSelect(schoolId),
  });
  if (!user) throw notFound(`${label} غير موجود`);
  const { platformRole, schoolRole } = instructorQualification(user);
  if (!platformRole && !schoolRole) {
    throw badRequest(`${label} غير مؤهل للتدريس في هذه المدرسة`);
  }
}

/** Resolves active students once; class provenance wins over a direct duplicate. */
async function resolveStudentSnapshots(
  tx: Tx,
  schoolId: string,
  selection: Selection,
): Promise<StudentSnapshot[]> {
  const classIds = [...new Set(selection.classGroupIds)];
  const studentIds = [...new Set(selection.studentIds)];
  if (classIds.length) {
    const found = await tx.classGroup.count({ where: { id: { in: classIds }, schoolId } });
    if (found !== classIds.length) throw badRequest('أحد الصفوف غير تابع لهذه المدرسة');
  }
  if (studentIds.length) {
    const found = await tx.schoolMembership.count({
      where: {
        schoolId,
        userId: { in: studentIds },
        role: MembershipRole.STUDENT,
        status: MembershipStatus.ACTIVE,
      },
    });
    if (found !== studentIds.length) throw badRequest('أحد الطلاب غير نشط في هذه المدرسة');
  }

  const snapshots = new Map<string, StudentSnapshot>();
  if (classIds.length) {
    const members = await tx.schoolMembership.findMany({
      where: {
        schoolId,
        classGroupId: { in: classIds },
        role: MembershipRole.STUDENT,
        status: MembershipStatus.ACTIVE,
      },
      select: { userId: true, classGroupId: true },
    });
    for (const member of members) {
      if (!snapshots.has(member.userId)) {
        snapshots.set(member.userId, {
          studentId: member.userId,
          sourceClassGroupId: member.classGroupId ?? null,
        });
      }
    }
  }
  for (const studentId of studentIds) {
    if (!snapshots.has(studentId)) {
      snapshots.set(studentId, { studentId, sourceClassGroupId: null });
    }
  }
  return [...snapshots.values()];
}

export async function assertRun(tx: Tx, schoolId: string, courseRunId: string) {
  const run = await tx.courseRun.findFirst({
    where: { id: courseRunId, schoolId },
    select: {
      id: true,
      courseId: true,
      name: true,
      period: true,
      status: true,
      leadInstructorId: true,
    },
  });
  if (!run) throw notFound('المجموعة التدريبية غير موجودة');
  return run;
}

export async function listCourseRuns(
  schoolId: string,
  query: ListCourseRunsQuery,
  ctx: DbContext,
): Promise<Paginated<CourseRunSummaryDto>> {
  return readInContext(schoolId, ctx, async (tx) => {
    await assertSchool(tx, schoolId);
    const conditions: Prisma.CourseRunWhereInput[] = [{ schoolId }];
    if (query.courseId) conditions.push({ courseId: query.courseId });
    if (query.status) conditions.push({ status: query.status });
    if (query.instructorId) {
      conditions.push({
        OR: [
          { leadInstructorId: query.instructorId },
          { instructors: { some: { userId: query.instructorId } } },
        ],
      });
    }
    if (query.q) {
      conditions.push({
        OR: [
          { name: { contains: query.q, mode: 'insensitive' } },
          { course: { title: { contains: query.q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.CourseRunWhereInput = { AND: conditions };
    const [rows, total] = await Promise.all([
      tx.courseRun.findMany({
        where,
        select: summarySelect,
        orderBy: { createdAt: 'desc' },
        ...pageSkipTake(query),
      }),
      tx.courseRun.count({ where }),
    ]);
    return paginate(rows.map(toSummary), total, query);
  });
}

export async function getCourseRun(
  schoolId: string,
  courseRunId: string,
  ctx: DbContext,
): Promise<CourseRunDetailDto> {
  return readInContext(schoolId, ctx, async (tx) => {
    const run = await tx.courseRun.findFirst({
      where: { id: courseRunId, schoolId },
      select: detailSelect,
    });
    if (!run) throw notFound('المجموعة التدريبية غير موجودة');
    return toDetail(tx, run);
  });
}

/** School-authorized instructor options; no email addresses are returned. */
export async function listEligibleInstructors(
  schoolId: string,
  query: EligibleInstructorQuery,
  ctx: DbContext,
): Promise<Paginated<EligibleInstructorDto>> {
  return readInContext(schoolId, ctx, async (tx) => {
    await assertSchool(tx, schoolId);
    const where = eligibleInstructorWhere(schoolId, query.q);
    const [rows, total] = await Promise.all([
      tx.user.findMany({
        where,
        select: instructorCandidateSelect(schoolId),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageSkipTake(query),
      }),
      tx.user.count({ where }),
    ]);
    return paginate(rows.map(toEligibleInstructor), total, query);
  });
}

export async function createCourseRun(
  schoolId: string,
  input: CreateCourseRunInput,
  actor: AuthContext,
): Promise<CourseRunDetailDto> {
  return withSystem(async (tx) => {
    await assertSchool(tx, schoolId);
    await assertCourseUsable(tx, schoolId, input.courseId, actor);
    await assertQualifiedInstructor(tx, schoolId, input.leadInstructorId, 'المحاضر الرئيسي');
    const additional = [...new Set(input.additionalInstructorIds)].filter(
      (userId) => userId !== input.leadInstructorId,
    );
    for (const userId of additional) {
      await assertQualifiedInstructor(tx, schoolId, userId, 'المحاضر الإضافي');
    }
    const members = await resolveStudentSnapshots(
      tx,
      schoolId,
      input.members ?? { classGroupIds: [], studentIds: [] },
    );

    const created = await tx.courseRun.create({
      data: {
        schoolId,
        courseId: input.courseId,
        name: input.name,
        period: input.period,
        status: input.status,
        leadInstructorId: input.leadInstructorId,
      },
      select: { id: true },
    });
    await tx.courseRunMember.createMany({
      data: members.map((member) => ({ ...member, schoolId, courseRunId: created.id })),
      skipDuplicates: true,
    });
    await tx.courseRunInstructor.createMany({
      data: additional.map((userId) => ({ schoolId, courseRunId: created.id, userId })),
      skipDuplicates: true,
    });
    const run = await tx.courseRun.findUniqueOrThrow({
      where: { id: created.id },
      select: detailSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_CREATED',
      targetType: 'CourseRun',
      targetId: run.id,
      metadata: {
        courseId: input.courseId,
        name: input.name,
        period: input.period ?? null,
        status: input.status,
        leadInstructorId: input.leadInstructorId,
        memberCount: members.length,
        additionalInstructorCount: additional.length,
      },
    });
    return toDetail(tx, run);
  });
}

export async function updateCourseRun(
  schoolId: string,
  courseRunId: string,
  input: UpdateCourseRunInput,
  actor: AuthContext,
): Promise<CourseRunDetailDto> {
  return withSystem(async (tx) => {
    const before = await assertRun(tx, schoolId, courseRunId);
    if (input.leadInstructorId && input.leadInstructorId !== before.leadInstructorId) {
      await assertQualifiedInstructor(tx, schoolId, input.leadInstructorId, 'المحاضر الرئيسي');
      await tx.courseRunInstructor.deleteMany({
        where: { courseRunId, userId: input.leadInstructorId },
      });
    }
    const updated = await tx.courseRun.update({
      where: { id: before.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.period !== undefined ? { period: input.period } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.leadInstructorId !== undefined
          ? { leadInstructorId: input.leadInstructorId }
          : {}),
      },
      select: detailSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_UPDATED',
      targetType: 'CourseRun',
      targetId: before.id,
      metadata: {
        from: {
          name: before.name,
          period: before.period,
          status: before.status,
          leadInstructorId: before.leadInstructorId,
        },
        to: {
          name: updated.name,
          period: updated.period,
          status: updated.status,
          leadInstructorId: updated.leadInstructorId,
        },
      },
    });
    return toDetail(tx, updated);
  });
}

export async function addRunMembers(
  schoolId: string,
  courseRunId: string,
  input: AddRunMembersInput,
  actor: AuthContext,
) {
  return withSystem(async (tx) => {
    const run = await assertRun(tx, schoolId, courseRunId);
    await assertCourseUsable(tx, schoolId, run.courseId, actor);
    const members = await resolveStudentSnapshots(tx, schoolId, input);
    const created = await tx.courseRunMember.createMany({
      data: members.map((member) => ({ ...member, schoolId, courseRunId })),
      skipDuplicates: true,
    });
    const totalMembers = await tx.courseRunMember.count({ where: { courseRunId } });
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_MEMBERS_ADDED',
      targetType: 'CourseRun',
      targetId: courseRunId,
      metadata: {
        requested: members.length,
        added: created.count,
        classGroupIds: input.classGroupIds,
        studentIds: input.studentIds,
      },
    });
    return { added: created.count, totalMembers };
  });
}

export async function removeRunMember(
  schoolId: string,
  courseRunId: string,
  memberId: string,
  actor: AuthContext,
) {
  return withSystem(async (tx) => {
    await assertRun(tx, schoolId, courseRunId);
    const deleted = await tx.courseRunMember.deleteMany({
      where: { id: memberId, courseRunId, schoolId },
    });
    if (deleted.count === 0) throw notFound('عضو المجموعة غير موجود');
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_MEMBER_REMOVED',
      targetType: 'CourseRunMember',
      targetId: memberId,
      metadata: { courseRunId },
    });
    return { removed: deleted.count };
  });
}

export async function addRunInstructors(
  schoolId: string,
  courseRunId: string,
  input: AddRunInstructorsInput,
  actor: AuthContext,
) {
  return withSystem(async (tx) => {
    const run = await assertRun(tx, schoolId, courseRunId);
    const userIds = [...new Set(input.userIds)].filter((userId) => userId !== run.leadInstructorId);
    for (const userId of userIds) {
      await assertQualifiedInstructor(tx, schoolId, userId, 'المحاضر الإضافي');
    }
    const created = await tx.courseRunInstructor.createMany({
      data: userIds.map((userId) => ({ schoolId, courseRunId, userId })),
      skipDuplicates: true,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_INSTRUCTORS_ADDED',
      targetType: 'CourseRun',
      targetId: courseRunId,
      metadata: { requested: userIds.length, added: created.count, userIds },
    });
    return { added: created.count };
  });
}

export async function removeRunInstructor(
  schoolId: string,
  courseRunId: string,
  userId: string,
  actor: AuthContext,
) {
  return withSystem(async (tx) => {
    const run = await assertRun(tx, schoolId, courseRunId);
    if (run.leadInstructorId === userId) {
      throw badRequest('المحاضر الرئيسي يُغيَّر من تعديل المجموعة ولا يُزال');
    }
    const deleted = await tx.courseRunInstructor.deleteMany({
      where: { courseRunId, userId, schoolId },
    });
    if (deleted.count === 0) throw notFound('المحاضر الإضافي غير موجود في هذه المجموعة');
    await writeAudit(tx, {
      actorId: actor.userId,
      schoolId,
      action: 'COURSE_RUN_INSTRUCTOR_REMOVED',
      targetType: 'CourseRunInstructor',
      targetId: userId,
      metadata: { courseRunId },
    });
    return { removed: deleted.count };
  });
}

/** Used by live-session creation so a run cannot be attributed to a stray session. */
export async function assertCourseRunForSession(
  tx: Tx,
  input: {
    schoolId: string;
    courseId: string;
    instructorId: string;
    courseRunId?: string | null;
  },
): Promise<string | null> {
  if (!input.courseRunId) return null;
  const run = await tx.courseRun.findFirst({
    where: { id: input.courseRunId, schoolId: input.schoolId, courseId: input.courseId },
    select: {
      id: true,
      leadInstructorId: true,
      instructors: { select: { userId: true } },
    },
  });
  if (!run) throw badRequest('المجموعة التدريبية غير موجودة لهذه الدورة في هذه المدرسة');
  const assigned =
    run.leadInstructorId === input.instructorId ||
    run.instructors.some((instructor) => instructor.userId === input.instructorId);
  if (!assigned) throw forbidden('المحاضر غير مسند إلى هذه المجموعة التدريبية');
  return run.id;
}

/** Live activity runs inherit run attribution from their session, never from the client. */
export async function findAttemptCourseRunId(
  tx: Tx,
  input: { schoolId: string; courseId: string; liveSessionId?: string | null },
): Promise<string | null> {
  if (!input.liveSessionId) return null;
  const session = await tx.liveSession.findFirst({
    where: { id: input.liveSessionId, schoolId: input.schoolId, courseId: input.courseId },
    select: { courseRunId: true },
  });
  return session?.courseRunId ?? null;
}
