import { randomUUID } from 'node:crypto';
import {
  AssignmentTarget,
  LicenseStatus,
  LiveDeliveryMode,
  LiveDeliverySource,
  LiveSessionStatus,
  MembershipRole,
  SubmissionStatus,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createSubmission } from '../src/modules/library/submission.service.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let schoolId: string;
let otherSchoolId: string;
let courseId: string;
let moduleId: string;
let lessonId: string;
let questionId: string;
let membershipId: string;
let otherMembershipId: string;
let studentId: string;
let studentEmail: string;
let adminEmail: string;
let teacherEmail: string;
let ownerEmail: string;
let outsiderEmail: string;
let sessionId: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  studentEmail = `prof-student-${unique}@test.local`;
  adminEmail = `prof-admin-${unique}@test.local`;
  teacherEmail = `prof-teacher-${unique}@test.local`;
  ownerEmail = `prof-owner-${unique}@test.local`;
  outsiderEmail = `prof-outsider-${unique}@test.local`;

  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const owner = await tx.user.create({
      data: { email: ownerEmail, name: 'Profile Owner', passwordHash: hash, globalRole: 'PLATFORM_OWNER' },
    });
    const student = await tx.user.create({
      data: { email: studentEmail, name: 'Profile Student', passwordHash: hash },
    });
    studentId = student.id;
    const admin = await tx.user.create({
      data: { email: adminEmail, name: 'Profile Admin', passwordHash: hash },
    });
    const teacher = await tx.user.create({
      data: { email: teacherEmail, name: 'Profile Teacher', passwordHash: hash },
    });
    const outsider = await tx.user.create({
      data: { email: outsiderEmail, name: 'Profile Outsider', passwordHash: hash },
    });

    const school = await tx.school.create({ data: { name: 'Profile School', code: `PF${unique}` } });
    schoolId = school.id;
    const otherSchool = await tx.school.create({ data: { name: 'Other School', code: `OT${unique}` } });
    otherSchoolId = otherSchool.id;

    const studentCode = generateStudentCode();
    const membership = await tx.schoolMembership.create({
      data: { userId: student.id, schoolId, role: MembershipRole.STUDENT, studentCode },
    });
    membershipId = membership.id;
    const otherMembership = await tx.schoolMembership.create({
      data: {
        userId: outsider.id,
        schoolId: otherSchoolId,
        role: MembershipRole.STUDENT,
        studentCode: generateStudentCode(),
      },
    });
    otherMembershipId = otherMembership.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: admin.id, schoolId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: teacher.id, schoolId, role: MembershipRole.SCHOOL_TEACHER },
      ],
    });

    const course = await tx.course.create({
      data: { title: `Profile Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({ data: { courseId, title: 'وحدة', order: 0 } });
    moduleId = module.id;
    const lesson = await tx.lesson.create({
      data: { moduleId, title: 'درس', order: 0, type: 'VIDEO' },
    });
    lessonId = lesson.id;
    const question = await tx.question.create({
      data: { lessonId, prompt: 'س١', options: ['أ', 'ب'], correctIndex: 0, order: 0 },
    });
    questionId = question.id;

    // Active license with one seat and an explicit student assignment.
    await tx.license.create({
      data: {
        schoolId,
        courseId,
        seats: 2,
        status: LicenseStatus.ACTIVE,
        activatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await tx.assignment.create({
      data: {
        schoolId,
        courseId,
        target: AssignmentTarget.STUDENT,
        studentId: student.id,
      },
    });
    await tx.progress.create({
      data: { schoolId, studentId: student.id, courseId, completedLessons: 1, totalLessons: 2, pct: 50 },
    });
    await tx.attempt.create({
      data: {
        schoolId,
        studentId: student.id,
        lessonId,
        questionId,
        answerIndex: 0,
        isCorrect: true,
        score: 100,
      },
    });
    await tx.submission.create({
      data: {
        schoolId,
        lessonId,
        studentId: student.id,
        text: 'إجابة',
        status: SubmissionStatus.GRADED,
        points: 90,
        gradedAt: new Date(),
      },
    });

    // A live session with recorded attendance for the student.
    const session = await tx.liveSession.create({
      data: {
        schoolId,
        courseId,
        instructorId: owner.id,
        deliverySource: LiveDeliverySource.PLATFORM,
        scheduledAt: new Date(),
        status: LiveSessionStatus.ENDED,
        endedAt: new Date(),
        roomName: `profile-${unique}`,
        recordingKey: `secret-recording-${unique}`,
      },
    });
    sessionId = session.id;
    await tx.liveAttendance.create({
      data: { schoolId, sessionId, userId: student.id, leftAt: new Date() },
    });

    // Invoice with a known halala total and partial payment.
    await tx.invoice.create({
      data: {
        schoolId,
        number: `PF-${unique}`,
        status: 'PARTIAL',
        subtotalHalalas: 10_000,
        vatAmountHalalas: 1_500,
        totalHalalas: 11_500,
        paidAmountHalalas: 2_000,
        bankAccountRef: 'test',
        paymentReference: `pay-${unique}`,
        issuedAt: new Date(),
      },
    });

    // Ensure the owner user id is available for cleanup via the session above.
    void owner;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.liveAttendance.deleteMany({ where: { schoolId } });
    await tx.liveAttendance.deleteMany({ where: { schoolId: otherSchoolId } });
    await tx.attempt.deleteMany({ where: { schoolId } });
    await tx.submission.deleteMany({ where: { schoolId } });
    await tx.progress.deleteMany({ where: { schoolId } });
    await tx.liveSession.deleteMany({ where: { schoolId } });
    await tx.assignment.deleteMany({ where: { schoolId } });
    await tx.license.deleteMany({ where: { schoolId } });
    await tx.invoice.deleteMany({ where: { schoolId } });
    await tx.question.deleteMany({ where: { lessonId } });
    await tx.lesson.deleteMany({ where: { moduleId } });
    await tx.module.deleteMany({ where: { id: moduleId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolId, otherSchoolId] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
    await tx.course.deleteMany({ where: { id: courseId } });
    const emails = [studentEmail, adminEmail, teacherEmail, ownerEmail, outsiderEmail];
    await tx.auditLog.deleteMany({ where: { actor: { email: { in: emails } } } });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
  });
  await prisma.$disconnect();
});

function expectNoRawKeys(payload: unknown): void {
  const text = JSON.stringify(payload);
  for (const key of ['recordingKey', 'roomName', 'videoKey', 'fileKey', 'token', 'credentials']) {
    expect(text).not.toContain(`"${key}"`);
  }
  expect(text).not.toContain(`secret-recording-${unique}`);
}

describe('profile endpoints', () => {
  it('requires authentication for all profile routes', async () => {
    expect((await request(app).get('/api/v1/profiles/me')).status).toBe(401);
    expect(
      (await request(app).get(`/api/v1/schools/${schoolId}/profiles/students/${membershipId}`)).status,
    ).toBe(401);
    expect((await request(app).get(`/api/v1/schools/${schoolId}/profiles/school`)).status).toBe(401);
  });

  it('gives a student their own 360 profile with code, courses, progress and no raw keys', async () => {
    const token = await login(studentEmail);
    const res = await request(app)
      .get('/api/v1/profiles/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const body = res.body;
    expect(body.identity.studentCode).toMatch(/^ALF-/);
    expect(body.identity.userId).toBe(studentId);
    expect(body.courses).toHaveLength(1);
    expect(body.courses[0].access.allowed).toBe(true);
    expect(body.courses[0].access.assigned).toBe(true);
    expect(body.courses[0].license.remaining).toBe(1);
    expect(body.courses[0].progress.pct).toBe(50);
    expect(body.courses[0].quiz.attempts).toBe(1);
    expect(body.courses[0].quiz.averageScore).toBe(100);
    expect(body.submissions).toHaveLength(1);
    expect(body.liveSessions[0].hasRecording).toBe(true);
    expect(body.liveSessions[0].hasAttendance).toBe(true);
    expect(body.summary.attendedSessions).toBe(1);
    expect(body.activity.length).toBeGreaterThan(0);
    expectNoRawKeys(body);
  });

  it('lets a school admin and a teacher read a student 360 profile', async () => {
    for (const email of [adminEmail, teacherEmail]) {
      const token = await login(email);
      const res = await request(app)
        .get(`/api/v1/schools/${schoolId}/profiles/students/${membershipId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.identity.userId).toBe(studentId);
      expectNoRawKeys(res.body);
    }
  });

  it('blocks cross-school student profile access with 403', async () => {
    const token = await login(adminEmail);
    const res = await request(app)
      .get(`/api/v1/schools/${otherSchoolId}/profiles/students/${otherMembershipId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('lets the platform owner read any student profile', async () => {
    const token = await login(ownerEmail);
    const res = await request(app)
      .get(`/api/v1/schools/${schoolId}/profiles/students/${membershipId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.identity.userId).toBe(studentId);
  });

  it('hides another school student from a student self profile', async () => {
    const token = await login(studentEmail);
    const res = await request(app)
      .get(`/api/v1/schools/${schoolId}/profiles/students/${otherMembershipId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('returns a school 360 profile with counts, licenses, billing in halalas and no raw keys', async () => {
    for (const email of [adminEmail, ownerEmail]) {
      const token = await login(email);
      const res = await request(app)
        .get(`/api/v1/schools/${schoolId}/profiles/school`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const body = res.body;
      expect(body.school.id).toBe(schoolId);
      expect(body.stats.students).toBe(1);
      expect(body.stats.activeLicenses).toBe(1);
      expect(body.stats.seats).toBe(2);
      expect(body.stats.totalInvoicedHalalas).toBe(11_500);
      expect(body.stats.totalPaidHalalas).toBe(2_000);
      expect(body.stats.outstandingHalalas).toBe(9_500);
      expect(body.licenses[0].used).toBe(1);
      expect(body.licenses[0].remaining).toBe(1);
      expect(body.assignments).toHaveLength(1);
      expect(body.liveSessions[0].hasRecording).toBe(true);
      expectNoRawKeys(body);
    }
  });

  it('blocks teachers from the school 360 profile', async () => {
    const token = await login(teacherEmail);
    const res = await request(app)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('lets a school admin edit the school profile without changing code or status', async () => {
    const token = await login(adminEmail);
    const before = await withSystem((tx) => tx.school.findUniqueOrThrow({ where: { id: schoolId } }));
    const res = await request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Profile School Renamed',
        vatNumber: '300000000000999',
        address: 'جدة',
        liveDeliveryMode: LiveDeliveryMode.SCHOOL_ONLY,
      });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Profile School Renamed');
    expect(res.body.code).toBe(before.code);
    expect(res.body.status).toBe(before.status);

    const profile = await request(app)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${token}`);
    expect(profile.status).toBe(200);
    expect(profile.body.school.name).toBe('Profile School Renamed');
    expect(profile.body.school.vatNumber).toBe('300000000000999');
    expect(profile.body.school.address).toBe('جدة');
    expect(profile.body.school.liveDeliveryMode).toBe(LiveDeliveryMode.SCHOOL_ONLY);
    expect(profile.body.school.code).toBe(before.code);
  });

  it('lets the owner edit a school profile and rejects teachers or cross-school edits', async () => {
    const ownerToken = await login(ownerEmail);
    const ownerRes = await request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Profile School Owner Edit', address: '' });
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.name).toBe('Profile School Owner Edit');
    expect(ownerRes.body.address).toBeNull();

    const teacherToken = await login(teacherEmail);
    expect(
      (await request(app)
        .patch(`/api/v1/schools/${schoolId}`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({ name: 'Forbidden' })).status,
    ).toBe(403);

    const adminToken = await login(adminEmail);
    expect(
      (await request(app)
        .patch(`/api/v1/schools/${otherSchoolId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Forbidden' })).status,
    ).toBe(403);
  });

  it('lists school staff separately from students with server-side paging', async () => {
    const token = await login(adminEmail);

    const staff = await request(app)
      .get(`/api/v1/schools/${schoolId}/members?role=STAFF&page=1&pageSize=10`)
      .set('Authorization', `Bearer ${token}`);
    expect(staff.status).toBe(200);
    expect(staff.body.total).toBe(2);
    expect(staff.body.page).toBe(1);
    expect(staff.body.pageSize).toBe(10);
    expect(staff.body.items.map((item: { role: string }) => item.role).sort()).toEqual([
      'SCHOOL_ADMIN',
      'SCHOOL_TEACHER',
    ]);

    const students = await request(app)
      .get(`/api/v1/schools/${schoolId}/members?role=STUDENT&page=1&pageSize=10`)
      .set('Authorization', `Bearer ${token}`);
    expect(students.status).toBe(200);
    expect(students.body.total).toBe(1);
    expect(students.body.items[0].user.id).toBe(studentId);
  });

  it('records real attendance when a student requests a live token', async () => {
    const token = await login(studentEmail);
    const join = await request(app)
      .post(`/api/v1/live/sessions/${sessionId}/token`)
      .set('Authorization', `Bearer ${token}`);
    // The session has ended in this fixture; dev relaxations are off in tests so
    // token issuance is rejected and no attendance is recorded.
    expect(join.status).toBe(409);

    // Use a fresh in-progress session to verify join tracking.
    let activeId = '';
    await withSystem(async (tx) => {
      const active = await tx.liveSession.create({
        data: {
          schoolId,
          courseId,
          instructorId: (await tx.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id,
          deliverySource: LiveDeliverySource.PLATFORM,
          scheduledAt: new Date(),
          status: LiveSessionStatus.LIVE,
          roomName: `profile-active-${unique}`,
        },
      });
      activeId = active.id;
    });
    const joinActive = await request(app)
      .post(`/api/v1/live/sessions/${activeId}/token`)
      .set('Authorization', `Bearer ${token}`);
    expect(joinActive.status).toBe(200);
    const recorded = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: { sessionId_userId: { sessionId: activeId, userId: studentId } },
      }),
    );
    expect(recorded).not.toBeNull();
    expect(recorded?.leftAt).toBeNull();

    const leave = await request(app)
      .post(`/api/v1/live/sessions/${activeId}/attendance/leave`)
      .set('Authorization', `Bearer ${token}`);
    expect(leave.status).toBe(200);
    const left = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: { sessionId_userId: { sessionId: activeId, userId: studentId } },
      }),
    );
    expect(left?.leftAt).not.toBeNull();

    await withSystem((tx) => tx.liveSession.delete({ where: { id: activeId } }));
  });

  it('records real content completion and achievements once across concurrent retries', async () => {
    const lessons = await withSystem(async tx => {
      await tx.lesson.update({ where: { id: lessonId }, data: { type: 'TEXT', content: '<p>محتوى</p>' } });
      return tx.lesson.create({ data: { moduleId, title: 'درس إضافي', order: 1, type: 'TEXT', content: '<p>محتوى آخر</p>' } });
    });
    const student = await login(studentEmail);
    const teacher = await login(teacherEmail);
    const outsider = await login(outsiderEmail);
    const complete = (id: string, token: string) => request(app)
      .post(`/api/v1/library/lessons/${id}/complete`).set('Authorization', `Bearer ${token}`);

    expect((await complete(lessonId, teacher)).status).toBe(403);
    expect((await complete(lessonId, outsider)).status).toBe(403);
    const results = await Promise.all([complete(lessonId, student), complete(lessonId, student), complete(lessons.id, student)]);
    expect(results.map(result => result.status)).toEqual([200, 200, 200]);
    expect(results.flatMap(result => result.body.achievements.map((item: { key: string }) => item.key)).sort())
      .toEqual([`COURSE:${courseId}`, 'FIRST_LESSON'].sort());
    expect((await complete(lessonId, student)).body.achievements).toEqual([]);

    const profile = await request(app).get('/api/v1/profiles/me').set('Authorization', `Bearer ${student}`);
    expect(profile.body.achievements).toHaveLength(2);
    expect(profile.body.completionHistory).toEqual([{ day: profile.body.completionHistoryAsOf, count: 2 }]);
    const course = await request(app).get(`/api/v1/library/courses/${courseId}`).set('Authorization', `Bearer ${student}`);
    expect(course.body.learningProgress.completedLessonIds).toEqual(expect.arrayContaining([lessonId, lessons.id]));
    expect(course.body.learningProgress.progress).toMatchObject({ pct: 100, completedLessons: 2, totalLessons: 2 });
    const separateProfile = await request(app).get('/api/v1/profiles/me').set('Authorization', `Bearer ${outsider}`);
    expect(separateProfile.body.achievements).toEqual([]);
  });

  it('clears old file metadata when a text-only hand-in replaces an attachment', async () => {
    const lesson = await withSystem(tx => tx.lesson.create({
      data: { moduleId, title: 'تكليف', order: 2, kind: 'ASSIGNMENT', submissionType: 'BOTH' },
    }));
    const context = { schoolId, userId: studentId, schoolRole: MembershipRole.STUDENT };
    await createSubmission(lesson.id, {}, { key: 'test-file.txt', name: 'test-file.txt' }, context);
    const saved = await createSubmission(lesson.id, { text: 'إجابة بديلة' }, undefined, context);

    expect(saved.previousFileKey).toBe('test-file.txt');
    expect(saved.submission.fileName).toBeNull();
    const row = await withSystem(tx => tx.submission.findUniqueOrThrow({
      where: { id: saved.submission.id },
      select: { fileKey: true, text: true },
    }));
    expect(row).toEqual({ fileKey: null, text: 'إجابة بديلة' });
  });
});
