import { randomUUID } from 'node:crypto';
import {
  ActivityResultStatus,
  ExecutionMode,
  GlobalRole,
  LicenseStatus,
  LiveDeliveryMode,
  LiveDeliverySource,
  LiveParticipantRole,
  MembershipRole,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { createSessionInTx } from '../src/modules/live/live.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { primaryGlobalRole } from '../src/utils/roles.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();

const createdUserIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];
const sessionIds: string[] = [];

const ownerEmail = `pr4-owner-${unique}@test.local`;
const operationsEmail = `pr4-operations-${unique}@test.local`;
const contentEmail = `pr4-content-${unique}@test.local`;
const relatedTeacherEmail = `pr4-teacher-related-${unique}@test.local`;
const unrelatedTeacherEmail = `pr4-teacher-unrelated-${unique}@test.local`;
const studentEmail = `pr4-student-${unique}@test.local`;
const profileInstructorEmail = `pr4-profile-instructor-${unique}@test.local`;
const limitedInstructorEmail = `pr4-limited-instructor-${unique}@test.local`;

let ownerId: string;
let profileInstructorId: string;
let limitedInstructorId: string;
let relatedSchoolId: string;
let unrelatedSchoolId: string;
let outsideSchoolId: string;
let courseId: string;
let otherCourseId: string;
let firstSessionId: string;

async function createUser(
  email: string,
  name: string,
  roles: GlobalRole[] = [],
): Promise<string> {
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
      data: {
        name,
        code,
        liveDeliveryMode: LiveDeliveryMode.PLATFORM_ONLY,
      },
      select: { id: true },
    }),
  );
  schoolIds.push(school.id);
  return school.id;
}

async function createLicensedCourse(schoolId: string, title: string): Promise<string> {
  const course = await withSystem((tx) =>
    tx.course.create({ data: { title }, select: { id: true } }),
  );
  courseIds.push(course.id);
  await withSystem((tx) =>
    tx.license.create({
      data: {
        schoolId,
        courseId: course.id,
        seats: 20,
        status: LicenseStatus.ACTIVE,
        activatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    }),
  );
  return course.id;
}

async function createInstructor(
  token: string,
  body: Record<string, unknown>,
): Promise<Record<string, any>> {
  const response = await request(api)
    .post('/api/v1/instructors')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
  expect(response.status).toBe(201);
  const created = response.body as Record<string, any>;
  createdUserIds.push(created.id as string);
  return created;
}

async function schedule(
  instructorId: string,
  schoolId: string,
  targetCourseId: string,
  scheduledAt: Date,
): Promise<{ id: string }> {
  const auth: AuthContext = { userId: ownerId, globalRole: GlobalRole.PLATFORM_OWNER };
  const session = await withSystem((tx) =>
    createSessionInTx(
      tx,
      {
        schoolId,
        courseId: targetCourseId,
        instructorId,
        scheduledAt,
        deliverySource: LiveDeliverySource.PLATFORM,
        deliveryException: false,
        visibleSchoolIds: [],
      },
      auth,
    ),
  );
  sessionIds.push(session.id);
  return session;
}

beforeAll(async () => {
  ownerId = await createUser(ownerEmail, 'PR4 Owner', [GlobalRole.PLATFORM_OWNER]);
  await createUser(operationsEmail, 'PR4 Operations', [GlobalRole.PLATFORM_OPERATIONS]);
  await createUser(contentEmail, 'PR4 Content', [GlobalRole.PLATFORM_CONTENT_MANAGER]);

  relatedSchoolId = await createSchool(`PR4 Related ${unique}`, `P4R${unique}`);
  unrelatedSchoolId = await createSchool(`PR4 Unrelated ${unique}`, `P4U${unique}`);
  outsideSchoolId = await createSchool(`PR4 Outside ${unique}`, `P4O${unique}`);
  courseId = await createLicensedCourse(relatedSchoolId, `PR4 Course ${unique}`);
  otherCourseId = await createLicensedCourse(unrelatedSchoolId, `PR4 Other Course ${unique}`);

  const teacherId = await createUser(relatedTeacherEmail, 'PR4 Related Teacher');
  const unrelatedTeacherId = await createUser(unrelatedTeacherEmail, 'PR4 Unrelated Teacher');
  const studentId = await createUser(studentEmail, 'PR4 Student');
  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: teacherId, schoolId: relatedSchoolId, role: MembershipRole.SCHOOL_TEACHER },
        {
          userId: unrelatedTeacherId,
          schoolId: outsideSchoolId,
          role: MembershipRole.SCHOOL_TEACHER,
        },
        { userId: studentId, schoolId: relatedSchoolId, role: MembershipRole.STUDENT },
      ],
    }),
  );

  const ownerToken = await login(ownerEmail);
  const profileInstructor = await createInstructor(ownerToken, {
    email: profileInstructorEmail,
    name: 'PR4 Profile Instructor',
    password,
    specializations: ['رياضيات', 'رياضيات', 'فيزياء'],
    availability: [],
    blackoutDates: [],
  });
  profileInstructorId = profileInstructor.id as string;

  const limitedInstructor = await createInstructor(ownerToken, {
    email: limitedInstructorEmail,
    name: 'PR4 Limited Instructor',
    password,
    specializations: ['لغة عربية'],
    availability: [{ day: 1, start: '09:00', end: '12:00' }],
    blackoutDates: ['2030-01-01'],
  });
  limitedInstructorId = limitedInstructor.id as string;

  const firstSession = await schedule(
    profileInstructorId,
    relatedSchoolId,
    courseId,
    new Date('2030-02-04T10:00:00.000Z'),
  );
  firstSessionId = firstSession.id;
  await schedule(
    profileInstructorId,
    unrelatedSchoolId,
    otherCourseId,
    new Date('2030-02-11T10:00:00.000Z'),
  );

  await withSystem(async (tx) => {
    await tx.liveAttendance.create({
      data: {
        schoolId: relatedSchoolId,
        sessionId: firstSession.id,
        userId: studentId,
        role: LiveParticipantRole.LEARNER,
        leftAt: new Date('2030-02-04T11:00:00.000Z'),
      },
    });
    await tx.attemptRun.create({
      data: {
        schoolId: relatedSchoolId,
        studentId,
        courseId,
        liveSessionId: firstSession.id,
        mode: ExecutionMode.LIVE,
        contextKey: `pr4-${unique}`,
        idempotencyKey: `pr4-run-${unique}`,
        definitionSnapshot: {},
        answerSpecSnapshot: {},
        score: 8,
        maxScore: 10,
        scorePercent: 80,
        resultStatus: ActivityResultStatus.GRADED,
        completedAt: new Date('2030-02-04T11:00:00.000Z'),
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    const userIds = createdUserIds;
    await tx.auditLog.deleteMany({
      where: {
        OR: [{ actorId: { in: userIds } }, { targetId: { in: userIds } }],
      },
    });
    await tx.attemptRun.deleteMany({ where: { studentId: { in: userIds } } });
    await tx.liveAttendance.deleteMany({ where: { userId: { in: userIds } } });
    await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    await tx.schoolMembership.deleteMany({ where: { userId: { in: userIds } } });
    await tx.license.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-4 instructor management', () => {
  it('denies unauthenticated and static-matrix-unauthorized access', async () => {
    const anonymous = await request(api).get('/api/v1/instructors');
    expect(anonymous.status).toBe(401);

    const contentToken = await login(contentEmail);
    const contentList = await request(api)
      .get('/api/v1/instructors')
      .set('Authorization', `Bearer ${contentToken}`);
    expect(contentList.status).toBe(403);
    const contentCreate = await request(api)
      .post('/api/v1/instructors')
      .set('Authorization', `Bearer ${contentToken}`)
      .send({ email: `pr4-denied-${unique}@test.local`, name: 'PR4 Denied', password });
    expect(contentCreate.status).toBe(403);

    const instructorToken = await login(profileInstructorEmail);
    const instructorList = await request(api)
      .get('/api/v1/instructors')
      .set('Authorization', `Bearer ${instructorToken}`);
    expect(instructorList.status).toBe(403);
    const instructorPatch = await request(api)
      .patch(`/api/v1/instructors/${profileInstructorId}/context`)
      .set('Authorization', `Bearer ${instructorToken}`)
      .send({ specializations: ['اختبار'] });
    expect(instructorPatch.status).toBe(403);

    const operationsToken = await login(operationsEmail);
    const allowed = await request(api)
      .get('/api/v1/instructors')
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(allowed.status).toBe(200);
  });

  it('validates instructor context, normalizes it, and never returns secrets', async () => {
    const token = await login(ownerEmail);
    const base = {
      email: `pr4-created-${unique}@test.local`,
      name: 'PR4 Created Instructor',
      password,
    };

    const overlapping = await request(api)
      .post('/api/v1/instructors')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...base,
        availability: [
          { day: 2, start: '09:00', end: '11:00' },
          { day: 2, start: '10:00', end: '12:00' },
        ],
      });
    expect(overlapping.status).toBe(400);

    const badDate = await request(api)
      .post('/api/v1/instructors')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...base, blackoutDates: ['2030-02-30'] });
    expect(badDate.status).toBe(400);

    const extraField = await request(api)
      .post('/api/v1/instructors')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...base, globalRole: 'PLATFORM_OWNER' });
    expect(extraField.status).toBe(400);

    const created = await request(api)
      .post('/api/v1/instructors')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...base,
        specializations: ['كيمياء', 'كيمياء', 'أحياء'],
        availability: [{ day: 3, start: '08:30', end: '10:30' }],
        blackoutDates: ['2030-03-02', '2030-03-01', '2030-03-01'],
      });
    expect(created.status).toBe(201);
    expect(created.body.specializations).toEqual(['كيمياء', 'أحياء']);
    expect(created.body.blackoutDates).toEqual(['2030-03-01', '2030-03-02']);
    expect(created.body.availability).toEqual([
      { day: 3, start: '08:30', end: '10:30' },
    ]);
    expect(created.body.globalRoles).toEqual([GlobalRole.PLATFORM_INSTRUCTOR]);
    expect(created.body.passwordHash).toBeUndefined();
    expect(JSON.stringify(created.body)).not.toContain(password);
    createdUserIds.push(created.body.id as string);

    const stored = await withSystem((tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: created.body.id },
        select: {
          instructorSpecializations: true,
          instructorAvailability: true,
          instructorBlackoutDates: true,
        },
      }),
    );
    expect(stored.instructorSpecializations).toEqual(['كيمياء', 'أحياء']);
    expect(stored.instructorBlackoutDates).toEqual(['2030-03-01', '2030-03-02']);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          targetId: created.body.id,
          action: 'INSTRUCTOR_CONTEXT_UPDATED',
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.metadata)).not.toContain(password);
  });

  it('filters and paginates the directory and audits context updates', async () => {
    const token = await login(ownerEmail);
    const list = await request(api)
      .get('/api/v1/instructors?q=PR4%20Profile&specialization=%D8%B1%D9%8A%D8%A7%D8%B6%D9%8A%D8%A7%D8%AA&status=ACTIVE&page=1&pageSize=1')
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBeGreaterThanOrEqual(1);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].id).toBe(profileInstructorId);
    expect(list.body.items[0].specializations).toContain('رياضيات');
    expect(list.body.items[0].passwordHash).toBeUndefined();

    const emptyPatch = await request(api)
      .patch(`/api/v1/instructors/${profileInstructorId}/context`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyPatch.status).toBe(400);
    const badDay = await request(api)
      .patch(`/api/v1/instructors/${profileInstructorId}/context`)
      .set('Authorization', `Bearer ${token}`)
      .send({ availability: [{ day: 7, start: '09:00', end: '10:00' }] });
    expect(badDay.status).toBe(400);

    const updated = await request(api)
      .patch(`/api/v1/instructors/${profileInstructorId}/context`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        specializations: ['رياضيات', 'إحصاء'],
        blackoutDates: ['2030-05-01'],
      });
    expect(updated.status).toBe(200);
    expect(updated.body.specializations).toEqual(['رياضيات', 'إحصاء']);
    expect(updated.body.availability).toEqual([]);
    expect(updated.body.blackoutDates).toEqual(['2030-05-01']);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { targetId: profileInstructorId, action: 'INSTRUCTOR_CONTEXT_UPDATED' },
        orderBy: { createdAt: 'desc' },
      }),
    );
    const metadata = audit?.metadata as { fields?: string[]; from?: unknown; to?: unknown };
    expect(metadata.fields?.sort()).toEqual(['blackoutDates', 'specializations']);
    expect(metadata.from).toBeDefined();
    expect(metadata.to).toBeDefined();
  });

  it('exposes instructor specializations in live session labels without raw columns', async () => {
    const token = await login(ownerEmail);
    const session = await request(api)
      .get(`/api/v1/live/sessions/${firstSessionId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(session.status).toBe(200);
    expect(session.body.instructor.id).toBe(profileInstructorId);
    expect(session.body.instructor.specializations).toContain('رياضيات');
    expect(session.body.instructor.instructorSpecializations).toBeUndefined();
    expect(JSON.stringify(session.body)).not.toContain('recordingKey');
    expect(JSON.stringify(session.body)).not.toContain('roomName');
  });

  it('deactivates instructors through the shared staff path and keeps them listable', async () => {
    const ownerToken = await login(ownerEmail);
    const email = `pr4-deactivated-${unique}@test.local`;
    const created = await createInstructor(ownerToken, {
      email,
      name: 'PR4 Deactivated Instructor',
      password,
    });
    const instructorId = created.id as string;
    const instructorToken = await login(email);

    const deactivated = await request(api)
      .post(`/api/v1/instructors/${instructorId}/deactivate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.active).toBe(false);
    expect(deactivated.body.globalRole).toBe(GlobalRole.NONE);
    expect(deactivated.body.globalRoles).toEqual([]);

    const stale = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${instructorToken}`);
    expect(stale.status).toBe(401);

    const inactive = await request(api)
      .get('/api/v1/instructors?status=INACTIVE')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(inactive.status).toBe(200);
    expect(inactive.body.items.some((item: { id: string }) => item.id === instructorId)).toBe(true);

    const profile = await request(api)
      .get(`/api/v1/instructors/${instructorId}/360`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.identity.active).toBe(false);
    expect(profile.body.identity.deactivatedAt).not.toBeNull();

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { targetId: instructorId, action: 'STAFF_DEACTIVATED' },
      }),
    );
    expect(audit).not.toBeNull();
  });

  it('keeps deactivated non-instructors out of the instructor directory and guard', async () => {
    const token = await login(ownerEmail);
    const financeEmail = `pr4-finance-${unique}@test.local`;
    const finance = await request(api)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: financeEmail,
        name: `PR4 Finance ${unique}`,
        password,
        roles: [GlobalRole.PLATFORM_FINANCE],
      });
    expect(finance.status).toBe(201);
    const financeId = finance.body.id as string;
    createdUserIds.push(financeId);

    const deactivated = await request(api)
      .post(`/api/v1/staff/${financeId}/deactivate`)
      .set('Authorization', `Bearer ${token}`);
    expect(deactivated.status).toBe(200);

    const inactive = await request(api)
      .get(`/api/v1/instructors?status=INACTIVE&q=${encodeURIComponent(financeEmail)}`)
      .set('Authorization', `Bearer ${token}`);
    expect(inactive.status).toBe(200);
    expect(inactive.body.items).toHaveLength(0);

    const directory = await request(api)
      .get(`/api/v1/instructors?q=${encodeURIComponent(financeEmail)}`)
      .set('Authorization', `Bearer ${token}`);
    expect(directory.status).toBe(200);
    expect(directory.body.items).toHaveLength(0);

    const profile = await request(api)
      .get(`/api/v1/instructors/${financeId}/360`)
      .set('Authorization', `Bearer ${token}`);
    expect(profile.status).toBe(404);
    const patch = await request(api)
      .patch(`/api/v1/instructors/${financeId}/context`)
      .set('Authorization', `Bearer ${token}`)
      .send({ specializations: ['اختبار'] });
    expect(patch.status).toBe(404);

    // A former instructor reactivated as another staff role must not keep the marker.
    const switchedEmail = `pr4-switched-${unique}@test.local`;
    const switched = await createInstructor(token, {
      email: switchedEmail,
      name: `PR4 Switched ${unique}`,
      password,
    });
    await request(api)
      .post(`/api/v1/instructors/${switched.id}/deactivate`)
      .set('Authorization', `Bearer ${token}`);
    const reactivated = await request(api)
      .patch(`/api/v1/staff/${switched.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ roles: [GlobalRole.PLATFORM_FINANCE] });
    expect(reactivated.status).toBe(200);
    await request(api)
      .post(`/api/v1/staff/${switched.id}/deactivate`)
      .set('Authorization', `Bearer ${token}`);

    const marker = await withSystem((tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: switched.id as string },
        select: { instructorDeactivatedAt: true },
      }),
    );
    expect(marker.instructorDeactivatedAt).toBeNull();
    const switchedList = await request(api)
      .get(`/api/v1/instructors?status=INACTIVE&q=${encodeURIComponent(switchedEmail)}`)
      .set('Authorization', `Bearer ${token}`);
    expect(switchedList.body.items).toHaveLength(0);
  });

  it('authorizes 360 profiles by platform staff, self, and related school staff', async () => {
    const ownerToken = await login(ownerEmail);
    const instructorToken = await login(profileInstructorEmail);
    const relatedTeacherToken = await login(relatedTeacherEmail);
    const unrelatedTeacherToken = await login(unrelatedTeacherEmail);

    const ownerView = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/360`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerView.status).toBe(200);
    expect(ownerView.body.summary.sessions).toBe(2);
    expect(ownerView.body.summary.attendanceRecords).toBe(1);
    expect(ownerView.body.summary.activityRuns).toBe(1);
    expect(ownerView.body.summary.averageScorePercent).toBe(80);
    expect(ownerView.body.courses).toHaveLength(2);
    expect(JSON.stringify(ownerView.body)).not.toContain('recordingKey');
    expect(JSON.stringify(ownerView.body)).not.toContain('roomName');
    expect(JSON.stringify(ownerView.body)).not.toContain(password);

    const selfView = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/360`)
      .set('Authorization', `Bearer ${instructorToken}`);
    expect(selfView.status).toBe(200);

    const relatedView = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/360`)
      .set('Authorization', `Bearer ${relatedTeacherToken}`);
    expect(relatedView.status).toBe(200);
    expect(relatedView.body.summary.sessions).toBe(1);
    expect(relatedView.body.sessions.every((session: { schoolId: string }) => session.schoolId === relatedSchoolId)).toBe(true);

    const unrelatedView = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/360`)
      .set('Authorization', `Bearer ${unrelatedTeacherToken}`);
    expect(unrelatedView.status).toBe(403);
  });

  it('scopes paginated assignment history and hides raw session keys', async () => {
    const ownerToken = await login(ownerEmail);
    const relatedTeacherToken = await login(relatedTeacherEmail);
    const unrelatedTeacherToken = await login(unrelatedTeacherEmail);
    const contentToken = await login(contentEmail);

    const history = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments?page=1&pageSize=1`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(history.status).toBe(200);
    expect(history.body.total).toBe(2);
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items[0].assignedAt).toBeTruthy();
    expect(JSON.stringify(history.body)).not.toContain('recordingKey');
    expect(JSON.stringify(history.body)).not.toContain('roomName');

    const filtered = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments?schoolId=${unrelatedSchoolId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].schoolId).toBe(unrelatedSchoolId);

    const schoolView = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments`)
      .set('Authorization', `Bearer ${relatedTeacherToken}`);
    expect(schoolView.status).toBe(200);
    expect(schoolView.body.total).toBe(1);
    expect(schoolView.body.items[0].schoolId).toBe(relatedSchoolId);

    const crossSchool = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments?schoolId=${unrelatedSchoolId}`)
      .set('Authorization', `Bearer ${relatedTeacherToken}`);
    expect(crossSchool.status).toBe(403);

    const unrelated = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments`)
      .set('Authorization', `Bearer ${unrelatedTeacherToken}`);
    expect(unrelated.status).toBe(403);

    const content = await request(api)
      .get(`/api/v1/instructors/${profileInstructorId}/assignments`)
      .set('Authorization', `Bearer ${contentToken}`);
    expect(content.status).toBe(403);
  });

  it('computes 360 aggregates over the full scoped sessions, not the recent 50', async () => {
    const token = await login(ownerEmail);
    const bulkEmail = `pr4-bulk-${unique}@test.local`;
    const bulk = await createInstructor(token, {
      email: bulkEmail,
      name: `PR4 Bulk Instructor ${unique}`,
      password,
    });
    const bulkId = bulk.id as string;
    const bulkStudentId = await createUser(`pr4-bulk-student-${unique}@test.local`, 'PR4 Bulk Student');

    const bulkSessions: { id: string }[] = [];
    for (let day = 0; day < 55; day += 1) {
      bulkSessions.push(
        await schedule(
          bulkId,
          relatedSchoolId,
          courseId,
          new Date(Date.UTC(2031, 0, 1 + day, 10, 0, 0)),
        ),
      );
    }
    const oldest = bulkSessions[0] as { id: string };
    await withSystem(async (tx) => {
      await tx.liveAttendance.create({
        data: {
          schoolId: relatedSchoolId,
          sessionId: oldest.id,
          userId: bulkStudentId,
          role: LiveParticipantRole.LEARNER,
          leftAt: new Date('2031-01-01T11:00:00.000Z'),
        },
      });
      await tx.attemptRun.create({
        data: {
          schoolId: relatedSchoolId,
          studentId: bulkStudentId,
          courseId,
          liveSessionId: oldest.id,
          mode: ExecutionMode.LIVE,
          contextKey: `pr4-bulk-${unique}`,
          idempotencyKey: `pr4-bulk-run-${unique}`,
          definitionSnapshot: {},
          answerSpecSnapshot: {},
          score: 9,
          maxScore: 10,
          scorePercent: 90,
          resultStatus: ActivityResultStatus.GRADED,
          completedAt: new Date('2031-01-01T11:00:00.000Z'),
        },
      });
    });

    const profile = await request(api)
      .get(`/api/v1/instructors/${bulkId}/360`)
      .set('Authorization', `Bearer ${token}`);
    expect(profile.status).toBe(200);
    expect(profile.body.summary.sessions).toBe(55);
    expect(profile.body.summary.attendanceRecords).toBe(1);
    expect(profile.body.summary.activityRuns).toBe(1);
    expect(profile.body.summary.averageScorePercent).toBe(90);
    expect(profile.body.courses).toHaveLength(1);
    expect(profile.body.courses[0].sessions).toBe(55);
    expect(profile.body.courses[0].attendedLearners).toBe(1);
    expect(profile.body.sessions).toHaveLength(50);
    expect(profile.body.sessions.some((session: { id: string }) => session.id === oldest.id)).toBe(false);

    const history = await request(api)
      .get(`/api/v1/instructors/${bulkId}/assignments?page=1&pageSize=20`)
      .set('Authorization', `Bearer ${token}`);
    expect(history.status).toBe(200);
    expect(history.body.total).toBe(55);
  });

  it('enforces weekly availability and blackout dates and audits instructorId', async () => {
    const ownerToken = await login(ownerEmail);
    const allowed = await schedule(
      limitedInstructorId,
      relatedSchoolId,
      courseId,
      new Date('2030-01-07T10:00:00.000Z'),
    );

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { action: 'LIVE_SESSION_CREATED', targetId: allowed.id },
      }),
    );
    expect((audit?.metadata as { instructorId?: string } | null)?.instructorId).toBe(
      limitedInstructorId,
    );

    await expect(
      withSystem((tx) =>
        createSessionInTx(
          tx,
          {
            schoolId: relatedSchoolId,
            courseId,
            instructorId: limitedInstructorId,
            scheduledAt: new Date('2030-01-07T15:00:00.000Z'),
            deliverySource: LiveDeliverySource.PLATFORM,
            deliveryException: false,
            visibleSchoolIds: [],
          },
          { userId: ownerId, globalRole: GlobalRole.PLATFORM_OWNER },
        ),
      ),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      withSystem((tx) =>
        createSessionInTx(
          tx,
          {
            schoolId: relatedSchoolId,
            courseId,
            instructorId: limitedInstructorId,
            scheduledAt: new Date('2030-01-01T10:00:00.000Z'),
            deliverySource: LiveDeliverySource.PLATFORM,
            deliveryException: false,
            visibleSchoolIds: [],
          },
          { userId: ownerId, globalRole: GlobalRole.PLATFORM_OWNER },
        ),
      ),
    ).rejects.toMatchObject({ status: 409 });

    const invalidPatch = await request(api)
      .patch(`/api/v1/instructors/${limitedInstructorId}/context`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        availability: [
          { day: 1, start: '09:00', end: '11:00' },
          { day: 1, start: '10:00', end: '12:00' },
        ],
      });
    expect(invalidPatch.status).toBe(400);

    const cleared = await request(api)
      .patch(`/api/v1/instructors/${limitedInstructorId}/context`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ availability: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.availability).toEqual([]);

    const unrestricted = await schedule(
      limitedInstructorId,
      relatedSchoolId,
      courseId,
      new Date('2030-01-07T15:00:00.000Z'),
    );
    expect(unrestricted.instructorId).toBe(limitedInstructorId);
  });
});
