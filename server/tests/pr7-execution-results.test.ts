import { randomUUID } from 'node:crypto';
import { CourseStatus, GlobalRole, LiveDeliverySource, MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { submitQuiz } from '../src/modules/library/library.service.js';
import { createSessionInTx } from '../src/modules/live/live.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();

const createdUserIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];
const runIds: string[] = [];
const sessionIds: string[] = [];
const moduleIds: string[] = [];
const lessonIds: string[] = [];
const attendanceIds: string[] = [];
const classIds: string[] = [];

let ownerId: string;
let adminAId: string;
let adminBId: string;
let operationsId: string;
let teacherId: string;
let instructorId: string;
let studentAId: string;
let studentBId: string;
let schoolAId: string;
let schoolBId: string;
let classAId: string;
let courseId: string;
let moduleId: string;
let preLessonId: string;
let postLessonId: string;
let plainLessonId: string;
let authoringLessonId: string;
let runAId: string;
let runBId: string;
let sessionAId: string;
let sessionBId: string;
let attendanceAId: string;
let attendanceBId: string;
let preRunId: string;
let postRunId: string;
let ownerToken: string;
let adminAToken: string;
let adminBToken: string;
let operationsToken: string;
let teacherToken: string;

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

function authOf(userId: string, globalRole: GlobalRole, schoolId: string, schoolRole: MembershipRole) {
  return { userId, globalRole, schoolId, schoolRole } satisfies AuthContext;
}

async function createLesson(title: string, phase?: 'PRE' | 'POST') {
  const lesson = await withSystem((tx) =>
    tx.lesson.create({
      data: {
        moduleId,
        title,
        order: lessonIds.length,
        kind: 'QUIZ',
        ...(phase ? { assessmentPhase: phase } : {}),
      },
      select: { id: true },
    }),
  );
  lessonIds.push(lesson.id);
  return lesson.id;
}

async function addQuestions(lessonId: string, correctIndexes: number[]) {
  await withSystem((tx) =>
    tx.question.createMany({
      data: correctIndexes.map((correctIndex, order) => ({
        lessonId,
        prompt: `س${order + 1}`,
        options: ['أ', 'ب'],
        correctIndex,
        points: 1,
        order,
      })),
    }),
  );
}

beforeAll(async () => {
  ownerId = await createUser(`pr7-owner-${unique}@test.local`, 'PR7 Owner', [
    GlobalRole.PLATFORM_OWNER,
  ]);
  adminAId = await createUser(`pr7-admin-a-${unique}@test.local`, 'PR7 Admin A');
  adminBId = await createUser(`pr7-admin-b-${unique}@test.local`, 'PR7 Admin B');
  operationsId = await createUser(`pr7-ops-${unique}@test.local`, 'PR7 Operations', [
    GlobalRole.PLATFORM_OPERATIONS,
  ]);
  teacherId = await createUser(`pr7-teacher-${unique}@test.local`, 'PR7 Teacher');
  instructorId = await createUser(`pr7-instructor-${unique}@test.local`, 'PR7 Instructor', [
    GlobalRole.PLATFORM_INSTRUCTOR,
  ]);
  studentAId = await createUser(`pr7-student-a-${unique}@test.local`, 'PR7 Student A');
  studentBId = await createUser(`pr7-student-b-${unique}@test.local`, 'PR7 Student B');

  schoolAId = (
    await withSystem((tx) =>
      tx.school.create({
        data: { name: `PR7 School A ${unique}`, code: `P7A${unique}` },
        select: { id: true },
      }),
    )
  ).id;
  schoolBId = (
    await withSystem((tx) =>
      tx.school.create({
        data: { name: `PR7 School B ${unique}`, code: `P7B${unique}` },
        select: { id: true },
      }),
    )
  ).id;
  schoolIds.push(schoolAId, schoolBId);

  classAId = (
    await withSystem((tx) =>
      tx.classGroup.create({
        data: { schoolId: schoolAId, name: `PR7 Class A ${unique}` },
        select: { id: true },
      }),
    )
  ).id;
  classIds.push(classAId);

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolAId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: adminBId, schoolId: schoolBId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: teacherId, schoolId: schoolAId, role: MembershipRole.SCHOOL_TEACHER },
        {
          userId: studentAId,
          schoolId: schoolAId,
          role: MembershipRole.STUDENT,
          classGroupId: classAId,
        },
        { userId: studentBId, schoolId: schoolAId, role: MembershipRole.STUDENT },
      ],
    }),
  );

  courseId = (
    await withSystem((tx) =>
      tx.course.create({
        data: { title: `PR7 Course ${unique}`, status: CourseStatus.PUBLISHED },
        select: { id: true },
      }),
    )
  ).id;
  courseIds.push(courseId);
  await withSystem(async (tx) => {
    await tx.license.create({
      data: {
        schoolId: schoolAId,
        courseId,
        seats: 20,
        status: 'ACTIVE',
        activatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await tx.assignment.create({
      data: { schoolId: schoolAId, courseId, target: 'STUDENT', studentId: studentAId },
    });
    // Directly added run member: no class provenance, so class-scoped reports
    // must exclude their attempts even though they share the run.
    await tx.assignment.create({
      data: { schoolId: schoolAId, courseId, target: 'STUDENT', studentId: studentBId },
    });
  });

  moduleId = (
    await withSystem((tx) =>
      tx.module.create({
        data: { courseId, title: 'وحدة التقييم', order: 0 },
        select: { id: true },
      }),
    )
  ).id;
  moduleIds.push(moduleId);
  preLessonId = await createLesson('قياس قبلي', 'PRE');
  postLessonId = await createLesson('قياس بعدي', 'POST');
  plainLessonId = await createLesson('درس بدون مرحلة');
  authoringLessonId = await createLesson('درس لاختبار التحديث');
  await addQuestions(preLessonId, [1, 0]);
  await addQuestions(postLessonId, [0, 1]);
  await addQuestions(plainLessonId, [0, 1]);

  const createRun = async (
    schoolId: string,
    name: string,
    members?: { classGroupIds: string[]; studentIds: string[] },
  ) => {
    const response = await request(api)
      .post(`/api/v1/schools/${schoolId}/course-runs`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name,
        courseId,
        period: '1449',
        status: 'ACTIVE',
        leadInstructorId: instructorId,
        ...(members ? { members } : {}),
      });
    expect(response.status).toBe(201);
    runIds.push(response.body.id as string);
    return response.body.id as string;
  };

  ownerToken = await login(`pr7-owner-${unique}@test.local`);
  adminAToken = await login(`pr7-admin-a-${unique}@test.local`);
  adminBToken = await login(`pr7-admin-b-${unique}@test.local`);
  operationsToken = await login(`pr7-ops-${unique}@test.local`);
  teacherToken = await login(`pr7-teacher-${unique}@test.local`);
  runAId = await createRun(schoolAId, `PR7 Run A ${unique}`, {
    classGroupIds: [classAId],
    studentIds: [studentBId],
  });
  runBId = await createRun(schoolBId, `PR7 Run B ${unique}`);

  sessionAId = (
    await withSystem((tx) =>
      createSessionInTx(
        tx,
        {
          schoolId: schoolAId,
          courseId,
          courseRunId: runAId,
          instructorId,
          scheduledAt: new Date(Date.now() + 86_400_000),
          deliverySource: LiveDeliverySource.PLATFORM,
        },
        authOf(ownerId, GlobalRole.PLATFORM_OWNER, schoolAId, MembershipRole.SCHOOL_ADMIN),
      ),
    )
  ).id;
  sessionIds.push(sessionAId);

  // Same learner and run, a different live session: intervals must not bleed
  // across the two attendance rows.
  sessionBId = (
    await withSystem((tx) =>
      createSessionInTx(
        tx,
        {
          schoolId: schoolAId,
          courseId,
          courseRunId: runAId,
          instructorId,
          scheduledAt: new Date(Date.now() + 2 * 86_400_000),
          deliverySource: LiveDeliverySource.PLATFORM,
        },
        authOf(ownerId, GlobalRole.PLATFORM_OWNER, schoolAId, MembershipRole.SCHOOL_ADMIN),
      ),
    )
  ).id;
  sessionIds.push(sessionBId);

  attendanceAId = (
    await withSystem((tx) =>
      tx.liveAttendance.create({
        data: {
          schoolId: schoolAId,
          sessionId: sessionAId,
          courseRunId: runAId,
          userId: studentAId,
          joinedAt: new Date('2026-01-01T10:00:00.000Z'),
          lastSeenAt: new Date('2026-01-01T10:30:00.000Z'),
        },
        select: { id: true },
      }),
    )
  ).id;
  attendanceIds.push(attendanceAId);
  attendanceBId = (
    await withSystem((tx) =>
      tx.liveAttendance.create({
        data: {
          schoolId: schoolAId,
          sessionId: sessionBId,
          courseRunId: runAId,
          userId: studentAId,
          joinedAt: new Date('2026-02-01T10:00:00.000Z'),
          lastSeenAt: new Date('2026-02-01T10:30:00.000Z'),
        },
        select: { id: true },
      }),
    )
  ).id;
  attendanceIds.push(attendanceBId);
  const otherAttendanceId = (
    await withSystem((tx) =>
      tx.liveAttendance.create({
        data: {
          schoolId: schoolBId,
          sessionId: sessionAId,
          courseRunId: runBId,
          userId: studentBId,
          joinedAt: new Date('2026-01-01T11:00:00.000Z'),
          lastSeenAt: new Date('2026-01-01T11:30:00.000Z'),
        },
        select: { id: true },
      }),
    )
  ).id;
  attendanceIds.push(otherAttendanceId);
  await withSystem((tx) =>
    tx.liveAttendanceInterval.createMany({
      data: [
        {
          schoolId: schoolAId,
          sessionId: sessionAId,
          courseRunId: runAId,
          userId: studentAId,
          identity: `pr7-a-${unique}`,
          joinedAt: new Date('2026-01-01T10:00:00.000Z'),
          leftAt: new Date('2026-01-01T10:30:00.000Z'),
        },
        {
          schoolId: schoolAId,
          sessionId: sessionBId,
          courseRunId: runAId,
          userId: studentAId,
          identity: `pr7-a2-${unique}`,
          joinedAt: new Date('2026-02-01T10:00:00.000Z'),
          leftAt: new Date('2026-02-01T10:30:00.000Z'),
        },
        {
          schoolId: schoolBId,
          sessionId: sessionAId,
          courseRunId: runBId,
          userId: studentBId,
          identity: `pr7-b-${unique}`,
          joinedAt: new Date('2026-01-01T11:00:00.000Z'),
          leftAt: new Date('2026-01-01T11:30:00.000Z'),
        },
      ],
    }),
  );

  const studentAuth = authOf(studentAId, GlobalRole.NONE, schoolAId, MembershipRole.STUDENT);
  const pre = await submitQuiz(
    preLessonId,
    { answers: [1, 0], idempotencyKey: `pre-${unique}`, courseRunId: runAId },
    studentAuth,
  );
  const post = await submitQuiz(
    postLessonId,
    { answers: [0, 0], idempotencyKey: `post-${unique}`, courseRunId: runAId },
    studentAuth,
  );
  await submitQuiz(
    plainLessonId,
    { answers: [0, 0], idempotencyKey: `plain-${unique}`, courseRunId: runAId },
    studentAuth,
  );
  preRunId = pre.runId;
  postRunId = post.runId;

  // Directly added member of runA (no class provenance) with both phases.
  const directAuth = authOf(studentBId, GlobalRole.NONE, schoolAId, MembershipRole.STUDENT);
  await submitQuiz(
    preLessonId,
    { answers: [0, 0], idempotencyKey: `pre-direct-${unique}`, courseRunId: runAId },
    directAuth,
  );
  await submitQuiz(
    postLessonId,
    { answers: [0, 0], idempotencyKey: `post-direct-${unique}`, courseRunId: runAId },
    directAuth,
  );
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({
      where: {
        OR: [
          { actorId: { in: createdUserIds } },
          { targetId: { in: [...createdUserIds, ...attendanceIds, ...lessonIds, ...runIds] } },
        ],
      },
    });
    await tx.attemptRun.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.liveAttendanceInterval.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveAttendance.deleteMany({ where: { id: { in: attendanceIds } } });
    await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    await tx.question.deleteMany({ where: { lessonId: { in: lessonIds } } });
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

describe('PR-7 attendance, assessments and historical results', () => {
  it('persists and updates the assessment phase through the lesson API', async () => {
    const created = await request(api)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'اختبار قبلي جديد', kind: 'QUIZ', assessmentPhase: 'PRE' });
    expect(created.status).toBe(201);
    expect(created.body.assessmentPhase).toBe('PRE');
    authoringLessonId = created.body.id as string;
    lessonIds.push(authoringLessonId);

    const updated = await request(api)
      .patch(`/api/v1/library/lessons/${authoringLessonId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ assessmentPhase: 'POST' });
    expect(updated.status).toBe(200);
    expect(updated.body.assessmentPhase).toBe('POST');

    const unchanged = await withSystem((tx) =>
      tx.lesson.findUniqueOrThrow({ where: { id: plainLessonId } }),
    );
    expect(unchanged.assessmentPhase).toBeNull();
  });

  it('shows only run-attributed attendance with its intervals', async () => {
    const response = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(response.status).toBe(200);
    expect(response.body.runId).toBe(runAId);
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items[0]).toMatchObject({
      id: attendanceAId,
      userId: studentAId,
      courseRunId: runAId,
      sessionId: sessionAId,
    });
    expect(response.body.items[0].intervals).toHaveLength(1);

    const crossSchool = await request(api)
      .get(`/api/v1/schools/${schoolBId}/course-runs/${runBId}/attendance`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(crossSchool.status).toBe(403);

    const teacher = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacher.status).toBe(403);
  });

  it('keeps attendance intervals scoped to their own session and user', async () => {
    const response = await request(api)
      .get(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(response.status).toBe(200);
    const byId = new Map(
      (response.body.items as Array<{ id: string; intervals: Array<{ joinedAt: string; leftAt: string | null }> }>).map(
        (row) => [row.id, row],
      ),
    );
    expect(byId.get(attendanceAId)?.intervals).toEqual([
      { joinedAt: '2026-01-01T10:00:00.000Z', leftAt: '2026-01-01T10:30:00.000Z' },
    ]);
    expect(byId.get(attendanceBId)?.intervals).toEqual([
      { joinedAt: '2026-02-01T10:00:00.000Z', leftAt: '2026-02-01T10:30:00.000Z' },
    ]);

    // The correction response uses the same interval helper and must stay isolated.
    const corrected = await request(api)
      .patch(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance/${attendanceBId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ leftAt: '2026-02-01T11:00:00.000Z' });
    expect(corrected.status).toBe(200);
    expect(corrected.body.intervals).toEqual([
      { joinedAt: '2026-02-01T10:00:00.000Z', leftAt: '2026-02-01T10:30:00.000Z' },
    ]);
  });

  it('audits attendance corrections and rejects invalid or out-of-scope edits', async () => {
    const corrected = await request(api)
      .patch(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance/${attendanceAId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        joinedAt: '2026-01-01T09:45:00.000Z',
        leftAt: '2026-01-01T10:45:00.000Z',
        reason: 'تصحيح وقت الدخول',
      });
    expect(corrected.status).toBe(200);
    expect(corrected.body.joinedAt).toBe('2026-01-01T09:45:00.000Z');
    expect(corrected.body.leftAt).toBe('2026-01-01T10:45:00.000Z');

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          action: 'LIVE_ATTENDANCE_CORRECTED',
          targetId: attendanceAId,
        },
      }),
    );
    expect(audit?.actorId).toBe(adminAId);
    expect(audit?.schoolId).toBe(schoolAId);
    expect(audit?.metadata).toMatchObject({
      courseRunId: runAId,
      reason: 'تصحيح وقت الدخول',
    });

    const invalid = await request(api)
      .patch(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance/${attendanceAId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ leftAt: '2026-01-01T08:00:00.000Z' });
    expect(invalid.status).toBe(400);

    const foreign = await request(api)
      .patch(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance/${attendanceAId}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ leftAt: '2026-01-01T11:00:00.000Z' });
    expect(foreign.status).toBe(403);

    const teacher = await request(api)
      .patch(`/api/v1/schools/${schoolAId}/course-runs/${runAId}/attendance/${attendanceAId}`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ leftAt: '2026-01-01T11:00:00.000Z' });
    expect(teacher.status).toBe(403);
  });

  it('attributes quiz attempts to a run only for that run\'s frozen members', async () => {
    const valid = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({ where: { id: preRunId }, select: { courseRunId: true } }),
    );
    expect(valid.courseRunId).toBe(runAId);

    const studentAuth = authOf(studentAId, GlobalRole.NONE, schoolAId, MembershipRole.STUDENT);
    await expect(
      submitQuiz(
        plainLessonId,
        { answers: [0, 0], idempotencyKey: `foreign-${unique}`, courseRunId: runBId },
        studentAuth,
      ),
    ).rejects.toThrow();
  });

  it('filters immutable historical results without exposing private snapshots', async () => {
    const before = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({
        where: { id: preRunId },
        select: { definitionSnapshot: true, answerSpecSnapshot: true },
      }),
    );

    const response = await request(api)
      .get('/api/v1/execution-results')
      .query({
        schoolId: schoolAId,
        courseRunId: runAId,
        courseId,
        period: '1449',
        classGroupId: classAId,
        phase: 'PRE',
      })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.items[0]).toMatchObject({
      id: preRunId,
      studentId: studentAId,
      courseRunId: runAId,
      assessmentPhase: 'PRE',
      period: '1449',
      score: 2,
      maxScore: 2,
    });
    expect(response.body.items[0].snapshot).toMatchObject({
      title: 'قياس قبلي',
      kind: 'QUIZ_LESSON',
      questionCount: 2,
    });
    expect(JSON.stringify(response.body)).not.toContain('answerSpecSnapshot');
    expect(JSON.stringify(response.body)).not.toContain('correctIndex');

    // The same run also holds a directly added student's PRE attempt. The
    // class filter must follow the attempt owner's frozen provenance, not the
    // run as a whole.
    const unscoped = await request(api)
      .get('/api/v1/execution-results')
      .query({ courseRunId: runAId, phase: 'PRE' })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(unscoped.status).toBe(200);
    expect(unscoped.body.total).toBe(2);

    const after = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({
        where: { id: preRunId },
        select: { definitionSnapshot: true, answerSpecSnapshot: true },
      }),
    );
    expect(after).toEqual(before);

    const ownSchool = await request(api)
      .get('/api/v1/execution-results')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(ownSchool.status).toBe(200);
    expect(ownSchool.body.items.every((item: { schoolId: string }) => item.schoolId === schoolAId)).toBe(
      true,
    );

    const crossSchool = await request(api)
      .get('/api/v1/execution-results')
      .query({ schoolId: schoolBId })
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(crossSchool.status).toBe(403);

    const teacher = await request(api)
      .get('/api/v1/execution-results')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacher.status).toBe(403);

    // PLATFORM_OPERATIONS holds the static SCHOOL_MANAGE permission, so it can
    // read historical results across tenants without a school membership.
    const operations = await request(api)
      .get('/api/v1/execution-results')
      .query({ studentId: studentAId })
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(operations.status).toBe(200);
    expect(operations.body.items.length).toBeGreaterThan(0);

    const narrow = await request(api)
      .get('/api/v1/execution-results')
      .query({
        courseRunId: runAId,
        mode: 'PRACTICE',
        resultStatus: 'GRADED',
        from: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(narrow.status).toBe(200);
    expect(narrow.body.total).toBe(0);

    const anonymous = await request(api).get('/api/v1/execution-results');
    expect(anonymous.status).toBe(401);
  });

  it('pairs the latest PRE/POST runs from frozen snapshots', async () => {
    const response = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ courseRunId: runAId, studentId: studentAId })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0]).toMatchObject({
      studentId: studentAId,
      courseRunId: runAId,
      scoreDelta: -1,
      percentDelta: -50,
    });
    expect(response.body.items[0].pre).toMatchObject({
      attemptRunId: preRunId,
      score: 2,
      snapshotTitle: 'قياس قبلي',
    });
    expect(response.body.items[0].post).toMatchObject({ attemptRunId: postRunId, score: 1 });

    await withSystem((tx) =>
      tx.lesson.update({
        where: { id: preLessonId },
        data: { title: 'عنوان معدل بعد التقييم' },
      }),
    );
    const repeated = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ courseRunId: runAId, studentId: studentAId })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(repeated.status).toBe(200);
    expect(repeated.body.items[0].pre.snapshotTitle).toBe('قياس قبلي');
    expect(repeated.body.items[0].pre.lessonTitle).toBe('عنوان معدل بعد التقييم');
    expect(JSON.stringify(repeated.body)).not.toContain('answerSpecSnapshot');

    const plainOnly = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ schoolId: schoolBId })
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(plainOnly.status).toBe(200);
    expect(plainOnly.body.items).toEqual([]);
  });

  it('pairs PRE/POST by the attempt owner\'s frozen class provenance', async () => {
    const all = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ courseRunId: runAId })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(all.status).toBe(200);
    expect(all.body.items).toHaveLength(2);

    const scoped = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ courseRunId: runAId, classGroupId: classAId })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(scoped.status).toBe(200);
    expect(scoped.body.items).toHaveLength(1);
    expect(scoped.body.items[0]).toMatchObject({ studentId: studentAId, courseRunId: runAId });
  });

  it('uses the latest graded run for each phase when pairing', async () => {
    const studentAuth = authOf(studentAId, GlobalRole.NONE, schoolAId, MembershipRole.STUDENT);
    const improved = await submitQuiz(
      postLessonId,
      { answers: [0, 1], idempotencyKey: `post-latest-${unique}`, courseRunId: runAId },
      studentAuth,
    );
    expect(improved.scorePercent).toBe(100);

    const response = await request(api)
      .get('/api/v1/execution-results/pre-post')
      .query({ schoolId: schoolAId, courseRunId: runAId, studentId: studentAId })
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0].post.attemptRunId).toBe(improved.runId);
    expect(response.body.items[0].post.score).toBe(2);
    expect(response.body.items[0].scoreDelta).toBe(0);
  });
});
