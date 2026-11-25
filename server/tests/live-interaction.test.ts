import { randomUUID } from 'node:crypto';
import type { Course, License, LiveSession, School, User } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withDb, withSystem } from '../src/db.js';
import {
  createSession,
  getSession,
  issueRtcToken,
  leaveLiveParticipant,
} from '../src/modules/live/live.service.js';
import {
  askQuestion,
  clearHand,
  listHands,
  listQuestions,
  moderateQuestion,
  removeParticipant,
  sessionSummary,
  setHandRaised,
} from '../src/modules/live/live-interaction.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { loginUser } from './auth-helpers.js';
import { hashPassword } from '../src/utils/password.js';
import { generateStudentCode } from '../src/utils/student-code.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const futureAt = (days: number) => new Date(Date.now() + days * 86_400_000);

let owner: User;
let instructor: User;
let teacher: User;
let student: User;
let outsider: User;
let schoolA: School;
let schoolB: School;
let schoolC: School;
let course: Course;
let license: License;
let session: LiveSession;
let sharedSession: LiveSession;

const sessionIds: string[] = [];

const userIds = () => [owner.id, instructor.id, teacher.id, student.id, outsider.id];
const schoolIds = () => [schoolA.id, schoolB.id, schoolC.id];

const authOf = (user: User, overrides: Partial<AuthContext> = {}): AuthContext => ({
  userId: user.id,
  globalRole: user.globalRole,
  ...overrides,
});

const studentAuth = (): AuthContext =>
  authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' });

beforeAll(async () => {
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    owner = await tx.user.create({
      data: {
        email: `live-int-owner-${unique}@test.local`,
        name: 'Interaction Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    instructor = await tx.user.create({
      data: {
        email: `live-int-instructor-${unique}@test.local`,
        name: 'Interaction Instructor',
        passwordHash: hash,
        globalRole: 'PLATFORM_INSTRUCTOR',
      },
    });
    teacher = await tx.user.create({
      data: {
        email: `live-int-teacher-${unique}@test.local`,
        name: 'Interaction Teacher',
        passwordHash: hash,
      },
    });
    student = await tx.user.create({
      data: {
        email: `live-int-student-${unique}@test.local`,
        name: 'Interaction Student',
        passwordHash: hash,
      },
    });
    outsider = await tx.user.create({
      data: {
        email: `live-int-outsider-${unique}@test.local`,
        name: 'Interaction Outsider',
        passwordHash: hash,
      },
    });

    schoolA = await tx.school.create({
      data: { name: 'Interaction School A', code: `IA${unique}`, liveDeliveryMode: 'BOTH' },
    });
    schoolB = await tx.school.create({
      data: { name: 'Interaction School B', code: `IB${unique}`, liveDeliveryMode: 'BOTH' },
    });
    schoolC = await tx.school.create({
      data: { name: 'Interaction School C', code: `IC${unique}`, liveDeliveryMode: 'BOTH' },
    });

    await tx.schoolMembership.createMany({
      data: [
        { userId: teacher.id, schoolId: schoolA.id, role: 'SCHOOL_TEACHER' },
        {
          userId: student.id,
          schoolId: schoolA.id,
          role: 'STUDENT',
          studentCode: generateStudentCode(),
        },
        {
          userId: outsider.id,
          schoolId: schoolC.id,
          role: 'STUDENT',
          studentCode: generateStudentCode(),
        },
      ],
    });

    course = await tx.course.create({ data: { title: `Interaction Course ${unique}` } });
    license = await tx.license.create({
      data: {
        schoolId: schoolA.id,
        courseId: course.id,
        seats: 10,
        status: 'ACTIVE',
        activatedAt: new Date(),
        expiresAt: futureAt(1),
      },
    });
    await tx.assignment.create({
      data: {
        schoolId: schoolA.id,
        courseId: course.id,
        target: 'STUDENT',
        studentId: student.id,
      },
    });
  });

  expect(license.seats).toBe(10);
  session = await createSession(
    {
      schoolId: schoolA.id,
      courseId: course.id,
      instructorId: instructor.id,
      scheduledAt: futureAt(30),
      deliverySource: 'PLATFORM',
      deliveryException: false,
      visibleSchoolIds: [],
    },
    authOf(owner),
  );
  sharedSession = await createSession(
    {
      schoolId: schoolA.id,
      courseId: course.id,
      instructorId: instructor.id,
      scheduledAt: futureAt(32),
      deliverySource: 'PLATFORM',
      deliveryException: false,
      visibleSchoolIds: [schoolB.id],
    },
    authOf(owner),
  );
  sessionIds.push(session.id, sharedSession.id);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.liveModerationAction.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveQuestion.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveHandRaise.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveAttendance.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    await tx.assignment.deleteMany({ where: { schoolId: { in: schoolIds() } } });
    await tx.license.deleteMany({ where: { schoolId: { in: schoolIds() } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds() } } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds() } } });
    await tx.course.delete({ where: { id: course.id } });
    await tx.user.deleteMany({ where: { id: { in: userIds() } } });
  });
  await prisma.$disconnect();
});

describe('live participant roles', () => {
  it('persists server-derived host, cohost and learner roles on token issuance', async () => {
    const lecturer = await issueRtcToken(session.id, authOf(instructor));
    expect(lecturer.role).toBe('publisher');
    expect(lecturer.participantRole).toBe('HOST');

    const viewer = await issueRtcToken(session.id, studentAuth());
    expect(viewer.role).toBe('subscriber');
    expect(viewer.participantRole).toBe('LEARNER');

    const staff = await issueRtcToken(
      session.id,
      authOf(teacher, { schoolId: schoolA.id, schoolRole: 'SCHOOL_TEACHER' }),
    );
    expect(staff.role).toBe('subscriber');
    expect(staff.participantRole).toBe('COHOST');

    const rows = await withSystem((tx) =>
      tx.liveAttendance.findMany({ where: { sessionId: session.id } }),
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: instructor.id, role: 'HOST' }),
        expect.objectContaining({ userId: student.id, role: 'LEARNER' }),
        expect.objectContaining({ userId: teacher.id, role: 'COHOST' }),
      ]),
    );
  });

  it('stamps leave time for every role and is idempotent', async () => {
    const first = await leaveLiveParticipant(session.id, studentAuth());
    expect(first.count).toBe(1);
    const second = await leaveLiveParticipant(session.id, studentAuth());
    expect(second.count).toBe(0);

    const row = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: { sessionId_userId: { sessionId: session.id, userId: student.id } },
      }),
    );
    expect(row?.leftAt).not.toBeNull();
    expect(row?.removedAt).toBeNull();
  });
});

describe('RLS-protected live reads', () => {
  it('hides other tenants, allows instructor-owned sessions and honours shared schools', async () => {
    const hidden = await withDb(
      { userId: outsider.id, schoolId: schoolC.id, isPlatform: false },
      (tx) => tx.liveSession.findUnique({ where: { id: session.id } }),
    );
    expect(hidden).toBeNull();

    const own = await withDb({ userId: instructor.id }, (tx) =>
      tx.liveSession.findUnique({ where: { id: session.id } }),
    );
    expect(own?.id).toBe(session.id);

    const shared = await withDb(
      { userId: student.id, schoolId: schoolB.id, isPlatform: false },
      (tx) => tx.liveSession.findUnique({ where: { id: sharedSession.id } }),
    );
    expect(shared?.id).toBe(sharedSession.id);

    const sharedHiddenFromOutsider = await withDb(
      { userId: outsider.id, schoolId: schoolC.id, isPlatform: false },
      (tx) => tx.liveSession.findUnique({ where: { id: sharedSession.id } }),
    );
    expect(sharedHiddenFromOutsider).toBeNull();

    await expect(
      getSession(session.id, authOf(outsider, { schoolId: schoolC.id, schoolRole: 'STUDENT' })),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('classroom Q&A, hands and moderation', () => {
  it('requires auth and validates question bodies over HTTP', async () => {
    const path = `/api/v1/live/sessions/${session.id}/questions`;
    const anonymous = await request(app).post(path).send({ body: 'سؤال' });
    expect(anonymous.status).toBe(401);

    const token = await loginUser(app, teacher.email, password);
    const invalid = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: '   ' });
    expect(invalid.status).toBe(400);

    const created = await request(app)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'سؤال عبر الواجهة' });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ status: 'PENDING', isMine: true });
    expect(created.body).not.toHaveProperty('userId');
    expect(created.body).not.toHaveProperty('schoolId');
  });

  it('lets learners ask and moderators answer, hide and remove questions', async () => {
    const question = await askQuestion(session.id, studentAuth(), { body: 'سؤال الطالب' });
    expect(question.status).toBe('PENDING');
    expect(question.isMine).toBe(true);
    expect(question).not.toHaveProperty('userId');

    const modAuth = authOf(instructor);
    const answered = await moderateQuestion(session.id, question.id, modAuth, {
      action: 'ANSWER',
      answer: 'الإجابة المفيدة',
    });
    expect(answered.status).toBe('ANSWERED');
    expect(answered.answer).toBe('الإجابة المفيدة');

    const learnerView = await listQuestions(session.id, studentAuth(), { limit: 50 });
    expect(learnerView.map((row) => row.id)).toContain(question.id);
    expect(learnerView.find((row) => row.id === question.id)?.answer).toBe('الإجابة المفيدة');

    await moderateQuestion(session.id, question.id, modAuth, { action: 'HIDE' });
    const hiddenForLearner = await listQuestions(session.id, studentAuth(), { limit: 50 });
    expect(hiddenForLearner.map((row) => row.id)).not.toContain(question.id);
    const hiddenForModerator = await listQuestions(session.id, modAuth, { limit: 50 });
    expect(hiddenForModerator.find((row) => row.id === question.id)?.status).toBe('HIDDEN');

    await moderateQuestion(session.id, question.id, modAuth, { action: 'REMOVE' });
    const removed = await withSystem((tx) =>
      tx.liveModerationAction.findMany({
        where: { sessionId: session.id, action: 'QUESTION_REMOVED' },
      }),
    );
    expect(removed).toHaveLength(1);
  });

  it('tracks raised hands for moderators and audits clearing', async () => {
    await expect(setHandRaised(session.id, studentAuth(), true)).resolves.toEqual({ raised: true });
    await expect(listHands(session.id, studentAuth())).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    const modAuth = authOf(instructor);
    const hands = await listHands(session.id, modAuth);
    expect(hands).toEqual([
      expect.objectContaining({ userId: student.id, name: student.name }),
    ]);

    const cleared = await clearHand(session.id, student.id, modAuth);
    expect(cleared.count).toBe(1);
    expect(await listHands(session.id, modAuth)).toEqual([]);

    const actions = await withSystem((tx) =>
      tx.liveModerationAction.findMany({
        where: { sessionId: session.id, action: 'HAND_CLEARED' },
      }),
    );
    expect(actions).toHaveLength(1);
  });

  it('removes a participant, blocks token renewal and stops REST interaction', async () => {
    await issueRtcToken(session.id, studentAuth());
    const removed = await removeParticipant(session.id, student.id, authOf(instructor), {
      reason: 'إزالة تجريبية',
    });
    expect(removed.count).toBe(1);

    const row = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: { sessionId_userId: { sessionId: session.id, userId: student.id } },
      }),
    );
    expect(row?.removedAt).not.toBeNull();
    expect(row?.leftAt).not.toBeNull();

    await expect(issueRtcToken(session.id, studentAuth())).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(listQuestions(session.id, studentAuth(), { limit: 50 })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(setHandRaised(session.id, studentAuth(), true)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    await expect(
      removeParticipant(session.id, instructor.id, authOf(instructor), {}),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const actions = await withSystem((tx) =>
      tx.liveModerationAction.findMany({
        where: { sessionId: session.id, action: 'PARTICIPANT_REMOVED' },
      }),
    );
    expect(actions).toHaveLength(1);
    expect(actions[0]?.reason).toBe('إزالة تجريبية');
  });

  it('builds a bounded session summary for moderators only', async () => {
    await expect(sessionSummary(session.id, studentAuth())).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    const summary = await sessionSummary(session.id, authOf(instructor));
    expect(summary.participants).toEqual(
      expect.arrayContaining([
        { role: 'HOST', count: 1 },
        { role: 'COHOST', count: 1 },
        { role: 'LEARNER', count: 1 },
      ]),
    );
    expect(summary.questions).toEqual(
      expect.arrayContaining([expect.objectContaining({ count: expect.any(Number) })]),
    );
    expect(summary.openHands).toBe(0);
  });
});
