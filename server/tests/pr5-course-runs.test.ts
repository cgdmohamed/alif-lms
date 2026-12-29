import { randomUUID } from 'node:crypto';
import {
  CourseStatus,
  GlobalRole,
  LiveDeliveryMode,
  LiveDeliverySource,
  LiveParticipantRole,
  MembershipRole,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSchool, withSystem } from '../src/db.js';
import { submitActivity } from '../src/modules/activities/activity.service.js';
import { createSessionInTx, issueRtcToken } from '../src/modules/live/live.service.js';
import { launchLiveActivity } from '../src/modules/live/live-activity.service.js';
import { recordAttendanceInterval } from '../src/modules/live/livekit-webhook.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';
import { generateStudentCode } from '../src/utils/student-code.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();

const createdUserIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];
const runIds: string[] = [];
const sessionIds: string[] = [];
const lessonIds: string[] = [];
const moduleIds: string[] = [];
const classIds: string[] = [];

let ownerId: string;
let instructorId: string;
let teacherId: string;
let adminId: string;
let operationsId: string;
let studentClassAId: string;
let studentClassBId: string;
let studentDirectId: string;
let activityStudentId: string;
let schoolAId: string;
let schoolBId: string;
let classAId: string;
let classBId: string;
let courseId: string;
let draftCourseId: string;
let unlicensedCourseId: string;
let lessonId: string;
let studentCode: string;
let runId: string;
let otherSchoolRunId: string;
let sessionId: string;
let ownerToken: string;
let adminToken: string;
let teacherToken: string;
let operationsToken: string;
let studentToken: string;

async function createUser(email: string, name: string, roles: GlobalRole[] = []): Promise<string> {
  const id = await withSystem(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: { id: true },
    });
    return user.id;
  });
  createdUserIds.push(id);
  return id;
}

async function login(email: string): Promise<string> {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createSchool(name: string, code: string): Promise<string> {
  const school = await withSystem((tx) =>
    tx.school.create({
      data: { name, code, liveDeliveryMode: LiveDeliveryMode.PLATFORM_ONLY },
      select: { id: true },
    }),
  );
  schoolIds.push(school.id);
  return school.id;
}

async function createCourse(
  title: string,
  status: CourseStatus = CourseStatus.PUBLISHED,
): Promise<string> {
  const course = await withSystem((tx) =>
    tx.course.create({ data: { title, status }, select: { id: true } }),
  );
  courseIds.push(course.id);
  return course.id;
}

async function licenseCourse(
  targetSchoolId: string,
  targetCourseId: string,
  studentId?: string,
) {
  await withSystem(async (tx) => {
    await tx.license.create({
      data: {
        schoolId: targetSchoolId,
        courseId: targetCourseId,
        seats: 20,
        status: 'ACTIVE',
        activatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    if (studentId) {
      await tx.assignment.create({
        data: {
          schoolId: targetSchoolId,
          courseId: targetCourseId,
          target: 'STUDENT',
          studentId,
        },
      });
    }
  });
}

async function createClass(name: string): Promise<string> {
  const group = await withSystem((tx) =>
    tx.classGroup.create({ data: { schoolId: schoolAId, name }, select: { id: true } }),
  );
  classIds.push(group.id);
  return group.id;
}

async function postRun(
  token: string,
  targetSchoolId: string,
  body: Record<string, unknown>,
) {
  return request(api)
    .post(`/api/v1/schools/${targetSchoolId}/course-runs`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

beforeAll(async () => {
  ownerId = await createUser(`pr5-owner-${unique}@test.local`, 'PR5 Owner', [
    GlobalRole.PLATFORM_OWNER,
  ]);
  instructorId = await createUser(`pr5-instructor-${unique}@test.local`, 'PR5 Instructor', [
    GlobalRole.PLATFORM_INSTRUCTOR,
  ]);
  teacherId = await createUser(`pr5-teacher-${unique}@test.local`, 'PR5 Teacher');
  adminId = await createUser(`pr5-admin-${unique}@test.local`, 'PR5 Admin');
  operationsId = await createUser(`pr5-ops-${unique}@test.local`, 'PR5 Operations', [
    GlobalRole.PLATFORM_OPERATIONS,
  ]);
  studentClassAId = await createUser(`pr5-student-a-${unique}@test.local`, 'PR5 Student A');
  studentClassBId = await createUser(`pr5-student-b-${unique}@test.local`, 'PR5 Student B');
  studentDirectId = await createUser(`pr5-student-direct-${unique}@test.local`, 'PR5 Student Direct');
  activityStudentId = await createUser(`pr5-student-activity-${unique}@test.local`, 'PR5 Student Activity');

  schoolAId = await createSchool(`PR5 School A ${unique}`, `P5A${unique}`);
  schoolBId = await createSchool(`PR5 School B ${unique}`, `P5B${unique}`);
  classAId = await createClass(`PR5 Class A ${unique}`);
  classBId = await createClass(`PR5 Class B ${unique}`);
  studentCode = generateStudentCode();

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: teacherId, schoolId: schoolAId, role: MembershipRole.SCHOOL_TEACHER },
        { userId: adminId, schoolId: schoolAId, role: MembershipRole.SCHOOL_ADMIN },
        {
          userId: studentClassAId,
          schoolId: schoolAId,
          role: MembershipRole.STUDENT,
          classGroupId: classAId,
          studentCode,
        },
        {
          userId: studentClassBId,
          schoolId: schoolAId,
          role: MembershipRole.STUDENT,
          classGroupId: classBId,
        },
        { userId: studentDirectId, schoolId: schoolAId, role: MembershipRole.STUDENT },
        { userId: activityStudentId, schoolId: schoolAId, role: MembershipRole.STUDENT },
      ],
    }),
  );

  courseId = await createCourse(`PR5 Course ${unique}`);
  draftCourseId = await createCourse(`PR5 Draft Course ${unique}`, CourseStatus.DRAFT);
  unlicensedCourseId = await createCourse(`PR5 Unlicensed Course ${unique}`);
  await licenseCourse(schoolAId, courseId, activityStudentId);

  await withSystem(async (tx) => {
    const module = await tx.module.create({
      data: { courseId, title: 'وحدة النشاط', order: 0 },
    });
    moduleIds.push(module.id);
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: 'نشاط مباشر',
        order: 0,
        kind: 'ACTIVITY',
        activityKind: 'SINGLE_CHOICE',
        activityConfig: {
          skillCodes: [],
          participantMode: 'INDIVIDUAL',
          kind: 'SINGLE_CHOICE',
          options: ['أ', 'ب'],
        },
        answerSpec: {
          kind: 'SINGLE_CHOICE',
          options: ['أ', 'ب'],
          correctIndex: 1,
        },
      },
    });
    lessonIds.push(lesson.id);
    lessonId = lesson.id;
  });

  ownerToken = await login(`pr5-owner-${unique}@test.local`);
  adminToken = await login(`pr5-admin-${unique}@test.local`);
  teacherToken = await login(`pr5-teacher-${unique}@test.local`);
  operationsToken = await login(`pr5-ops-${unique}@test.local`);
  const studentSession = await request(api)
    .post('/api/v1/auth/student-login')
    .send({ code: studentCode });
  expect(studentSession.status).toBe(200);
  studentToken = studentSession.body.accessToken as string;

  const created = await postRun(ownerToken, schoolAId, {
    name: `PR5 Run ${unique}`,
    courseId,
    period: '1448',
    status: 'ACTIVE',
    leadInstructorId: instructorId,
    additionalInstructorIds: [],
    members: {
      classGroupIds: [classAId, classBId],
      studentIds: [studentDirectId, studentClassAId],
    },
  });
  expect(created.status).toBe(201);
  runId = created.body.id as string;
  runIds.push(runId);

  const other = await postRun(ownerToken, schoolBId, {
    name: `PR5 Other Run ${unique}`,
    courseId,
    leadInstructorId: instructorId,
  });
  expect(other.status).toBe(201);
  otherSchoolRunId = other.body.id as string;
  runIds.push(otherSchoolRunId);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({
      where: {
        OR: [
          { actorId: { in: createdUserIds } },
          { targetId: { in: [...createdUserIds, ...runIds, ...sessionIds] } },
        ],
      },
    });
    await tx.attemptRun.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.liveActivityLaunch.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveAttendanceInterval.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveAttendance.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    await tx.lessonCompletion.deleteMany({ where: { lessonId: { in: lessonIds } } });
    await tx.progress.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.lesson.deleteMany({ where: { id: { in: lessonIds } } });
    await tx.module.deleteMany({ where: { id: { in: moduleIds } } });
    await tx.courseRun.deleteMany({ where: { id: { in: runIds } } });
    await tx.assignment.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.license.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.schoolMembership.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.classGroup.deleteMany({ where: { id: { in: classIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-5 course runs and frozen training groups', () => {
  it('freezes multiple-class and individual membership independently of later class changes', async () => {
    const detail = await withSystem((tx) =>
      tx.courseRun.findUniqueOrThrow({
        where: { id: runId },
        include: { members: true },
      }),
    );
    const byStudent = new Map(detail.members.map((member) => [member.studentId, member]));
    expect(detail.members).toHaveLength(3);
    expect(byStudent.get(studentClassAId)?.sourceClassGroupId).toBe(classAId);
    expect(byStudent.get(studentClassBId)?.sourceClassGroupId).toBe(classBId);
    expect(byStudent.get(studentDirectId)?.sourceClassGroupId).toBeNull();

    await withSystem(async (tx) => {
      await tx.schoolMembership.update({
        where: { userId_schoolId: { userId: studentClassAId, schoolId: schoolAId } },
        data: { classGroupId: classBId },
      });
      await tx.classGroup.delete({ where: { id: classAId } });
    });

    const response = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/${runId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    const members = response.body.members as Array<{
      studentId: string;
      sourceClassGroupId: string | null;
    }>;
    expect(members).toHaveLength(3);
    expect(members.find((member) => member.studentId === studentClassAId)?.sourceClassGroupId).toBe(
      classAId,
    );
    expect(
      members.find((member) => member.studentId === studentClassBId)?.sourceClassGroupId,
    ).toBe(classBId);
  });

  it('keeps runs tenant-isolated under RLS and school-param guards', async () => {
    const visible = await withSchool(schoolAId, adminId, (tx) =>
      tx.courseRun.findMany({ where: { id: { in: [runId, otherSchoolRunId] } } }),
    );
    expect(visible.map((run) => run.id)).toEqual([runId]);

    const leaked = await withSchool(schoolAId, adminId, (tx) =>
      tx.courseRun.findUnique({ where: { id: otherSchoolRunId } }),
    );
    expect(leaked).toBeNull();

    const crossSchool = await request(api)
      .get(`/api/v1/schools/${schoolBId}/course-runs`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(crossSchool.status).toBe(403);
  });

  it('lets SCHOOL_MANAGE operations staff work on a school without membership', async () => {
    const memberships = await withSystem((tx) =>
      tx.schoolMembership.count({ where: { userId: operationsId } }),
    );
    expect(memberships).toBe(0);

    const list = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(list.status).toBe(200);

    const detail = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/${runId}`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(detail.status).toBe(200);

    const eligible = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/eligible-instructors`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(eligible.status).toBe(200);

    const created = await postRun(operationsToken, schoolAId, {
      name: `PR5 Operations Run ${unique}`,
      courseId,
      leadInstructorId: instructorId,
    });
    expect(created.status).toBe(201);
    runIds.push(created.body.id as string);
  });

  it('denies students privileged course-run reads', async () => {
    const paths = [
      `/api/v1/schools/${schoolAId}/course-runs`,
      `/api/v1/schools/${schoolAId}/course-runs/${runId}`,
      `/api/v1/schools/${schoolAId}/course-runs/eligible-instructors`,
    ];
    for (const path of paths) {
      const response = await request(api).get(path).set('Authorization', `Bearer ${studentToken}`);
      expect(response.status).toBe(403);
    }
  });

  it('lists eligible instructors for school admins without the staff directory', async () => {
    const response = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/eligible-instructors?page=1&pageSize=100`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    const items = response.body.items as Array<{
      userId: string;
      name: string;
      source: string;
      role: string;
    }>;
    expect(items.find((item) => item.userId === instructorId)).toMatchObject({
      source: 'PLATFORM',
      role: 'PLATFORM_INSTRUCTOR',
    });
    expect(items.find((item) => item.userId === teacherId)).toMatchObject({
      source: 'SCHOOL',
      role: 'SCHOOL_TEACHER',
    });
    expect(items.find((item) => item.userId === adminId)).toMatchObject({
      source: 'SCHOOL',
      role: 'SCHOOL_ADMIN',
    });
    expect(items.some((item) => item.userId === studentDirectId)).toBe(false);
    expect(JSON.stringify(response.body)).not.toContain('@test.local');

    const filtered = await request(api)
      .get(
        `/api/v1/schools/${schoolAId}/course-runs/eligible-instructors?q=${encodeURIComponent('PR5 Instructor')}`,
      )
      .set('Authorization', `Bearer ${adminToken}`);
    expect(filtered.status).toBe(200);
    expect(
      (filtered.body.items as Array<{ userId: string }>).some(
        (item) => item.userId === instructorId,
      ),
    ).toBe(true);
  });

  it('enforces published course, active licence and qualified instructor gates', async () => {
    const unqualified = await postRun(adminToken, schoolAId, {
      name: `PR5 Unqualified ${unique}`,
      courseId,
      leadInstructorId: studentDirectId,
    });
    expect(unqualified.status).toBe(400);

    const draft = await postRun(adminToken, schoolAId, {
      name: `PR5 Draft ${unique}`,
      courseId: draftCourseId,
      leadInstructorId: instructorId,
    });
    expect(draft.status).toBe(403);

    const noLicense = await postRun(adminToken, schoolAId, {
      name: `PR5 No License ${unique}`,
      courseId: unlicensedCourseId,
      leadInstructorId: instructorId,
    });
    expect(noLicense.status).toBe(403);

    const ownerBypass = await postRun(ownerToken, schoolAId, {
      name: `PR5 Owner Bypass ${unique}`,
      courseId: draftCourseId,
      leadInstructorId: instructorId,
    });
    expect(ownerBypass.status).toBe(201);
    runIds.push(ownerBypass.body.id as string);
  });

  it('keeps additional instructors independent of frozen student membership', async () => {
    const add = await request(api)
      .post(`/api/v1/schools/${schoolAId}/course-runs/${runId}/instructors`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userIds: [teacherId] });
    expect(add.status).toBe(201);
    expect(add.body.added).toBe(1);

    const detail = await withSystem((tx) =>
      tx.courseRun.findUniqueOrThrow({
        where: { id: runId },
        include: { members: true, instructors: true },
      }),
    );
    expect(detail.leadInstructorId).toBe(instructorId);
    expect(detail.instructors.map((link) => link.userId)).toEqual([teacherId]);
    expect(detail.members).toHaveLength(3);

    const remove = await request(api)
      .delete(`/api/v1/schools/${schoolAId}/course-runs/${runId}/instructors/${teacherId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(remove.status).toBe(200);
    expect(remove.body.removed).toBe(1);

    const reAdd = await request(api)
      .post(`/api/v1/schools/${schoolAId}/course-runs/${runId}/instructors`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userIds: [teacherId] });
    expect(reAdd.status).toBe(201);
  });

  it('attributes sessions, attendance and live activities to the run', async () => {
    const auth: AuthContext = { userId: ownerId, globalRole: GlobalRole.PLATFORM_OWNER };
    const run = await withSystem((tx) =>
      tx.courseRun.findUniqueOrThrow({ where: { id: runId }, select: { courseId: true } }),
    );
    const session = await withSystem((tx) =>
      createSessionInTx(
        tx,
        {
          schoolId: schoolAId,
          courseId: run.courseId,
          courseRunId: runId,
          instructorId,
          scheduledAt: new Date('2031-03-04T10:00:00.000Z'),
          deliverySource: LiveDeliverySource.PLATFORM,
          deliveryException: false,
          visibleSchoolIds: [],
        },
        auth,
      ),
    );
    sessionIds.push(session.id);
    expect(session.courseRunId).toBe(runId);

    const token = await issueRtcToken(session.id, auth);
    expect(token).toBeTruthy();
    const attendance = await withSystem((tx) =>
      tx.liveAttendance.findUniqueOrThrow({
        where: { sessionId_userId: { sessionId: session.id, userId: ownerId } },
      }),
    );
    expect(attendance.courseRunId).toBe(runId);

    await withSystem((tx) =>
      recordAttendanceInterval(tx, 'joined', {
        sessionId: session.id,
        schoolId: schoolAId,
        courseRunId: runId,
        userId: ownerId,
        identity: `owner-${unique}`,
        role: LiveParticipantRole.HOST,
      }),
    );
    const interval = await withSystem((tx) =>
      tx.liveAttendanceInterval.findFirstOrThrow({ where: { sessionId: session.id } }),
    );
    expect(interval.courseRunId).toBe(runId);

    await withSystem(async (tx) => {
      await tx.liveAttendance.create({
        data: {
          schoolId: schoolAId,
          sessionId: session.id,
          courseRunId: runId,
          userId: activityStudentId,
          identity: `activity-${unique}`,
        },
      });
      await tx.liveSession.update({
        where: { id: session.id },
        data: { status: 'LIVE', startedAt: new Date() },
      });
    });

    const launch = await launchLiveActivity(session.id, { lessonId }, auth);
    const result = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'LIVE',
        liveSessionId: session.id,
        launchId: launch.launchId,
        idempotencyKey: `pr5-${unique}`,
      },
      { userId: activityStudentId, schoolId: schoolAId, schoolRole: 'STUDENT' },
    );

    const attributed = await withSystem(async (tx) => {
      const [attempt, completion, progress] = await Promise.all([
        tx.attemptRun.findUniqueOrThrow({ where: { id: result.runId } }),
        tx.lessonCompletion.findUniqueOrThrow({
          where: {
            schoolId_studentId_lessonId: {
              schoolId: schoolAId,
              studentId: activityStudentId,
              lessonId,
            },
          },
        }),
        tx.progress.findUniqueOrThrow({
          where: {
            schoolId_studentId_courseId: {
              schoolId: schoolAId,
              studentId: activityStudentId,
              courseId,
            },
          },
        }),
      ]);
      return { attempt, completion, progress };
    });
    expect(attributed.attempt.courseRunId).toBe(runId);
    expect(attributed.completion.courseRunId).toBe(runId);
    expect(attributed.progress.courseRunId).toBe(runId);
  });

  it('assigns a group atomically within its seat limit and restricts group live sessions to assigned members', async () => {
    const schedule = await request(api)
      .post('/api/v1/live/sessions/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessions: ['2031-03-05T10:00:00Z', '2031-03-05T12:00:00Z'].map((scheduledAt) => ({
        schoolId: schoolAId, courseId, courseRunId: runId, instructorId, scheduledAt, deliverySource: 'PLATFORM',
      })) });
    expect(schedule.status).toBe(200);
    expect(schedule.body).toMatchObject({ committed: true, succeeded: 2 });
    const scheduledIds = schedule.body.results.map((item: { id: string }) => item.id) as string[];
    sessionIds.push(...scheduledIds);
    const [sessionId] = scheduledIds;
    const tokenPath = `/api/v1/live/sessions/${sessionId}/token`;
    const listPath = `/api/v1/live/sessions?courseRunId=${runId}`;
    const rosterPath = `/api/v1/schools/${schoolAId}/course-runs/${runId}`;
    const roster = await request(api).get(rosterPath).set('Authorization', `Bearer ${adminToken}`);
    expect(roster.body.members.every((member: { courseAccess: string }) => member.courseAccess === 'UNASSIGNED')).toBe(true);
    expect((await request(api).get(listPath).set('Authorization', `Bearer ${studentToken}`)).body.total).toBe(0);
    await request(api).post(tokenPath).set('Authorization', `Bearer ${studentToken}`).send({}).expect(403);
    await expect(issueRtcToken(sessionId!, { userId: activityStudentId, globalRole: 'NONE', schoolId: schoolAId, schoolRole: 'STUDENT' }))
      .rejects.toMatchObject({ status: 403 });

    const setSeats = (seats: number) => withSystem((tx) =>
      tx.license.updateMany({ where: { schoolId: schoolAId, courseId }, data: { seats } }),
    );
    await setSeats(2);
    try {
      await request(api).post(`${rosterPath}/assign-course`).set('Authorization', `Bearer ${adminToken}`).expect(409);
      const existing = await withSystem((tx) => tx.assignment.count({ where: { schoolId: schoolAId, courseId } }));
      expect(existing).toBe(1);
    } finally {
      await setSeats(20);
    }
    await request(api).post(`${rosterPath}/assign-course`).set('Authorization', `Bearer ${studentToken}`).expect(403);
    await request(api).post(`${rosterPath}/assign-course`).set('Authorization', `Bearer ${adminToken}`).expect(200, { assigned: 3 });
    await request(api).post(`${rosterPath}/assign-course`).set('Authorization', `Bearer ${adminToken}`).expect(200, { assigned: 0 });
    const list = await request(api).get(listPath).set('Authorization', `Bearer ${studentToken}`);
    expect(list.body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining(scheduledIds));
    await request(api).post(tokenPath).set('Authorization', `Bearer ${studentToken}`).send({}).expect(200);
  });

  it('includes run links in instructor access and assignment history', async () => {
    const ownerHistory = await request(api)
      .get(`/api/v1/instructors/${instructorId}/assignments?page=1&pageSize=50`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerHistory.status).toBe(200);
    const items = ownerHistory.body.items as Array<{
      kind: string;
      id: string;
      runRole?: string | null;
      historyKey?: string;
    }>;
    expect(items.some((item) => item.kind === 'COURSE_RUN' && item.id === runId)).toBe(true);
    expect(items.some((item) => item.kind === 'SESSION' && sessionIds.includes(item.id))).toBe(true);

    const teacherProfile = await request(api)
      .get(`/api/v1/instructors/${instructorId}/360`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherProfile.status).toBe(200);

    const teacherHistory = await request(api)
      .get(`/api/v1/instructors/${instructorId}/assignments?page=1&pageSize=50`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherHistory.status).toBe(200);
    expect(
      (teacherHistory.body.items as Array<{ id: string; kind: string }>).some(
        (item) => item.kind === 'COURSE_RUN' && item.id === runId,
      ),
    ).toBe(true);
  });
});
