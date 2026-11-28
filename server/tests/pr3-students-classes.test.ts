import { randomUUID } from 'node:crypto';
import {
  AssignmentTarget,
  GlobalRole,
  LicenseStatus,
  MembershipRole,
  MembershipStatus,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const createdUserIds: string[] = [];
let schoolId: string;
let adminId: string;
let teacherId: string;
let studentIds: string[] = [];
let membershipIds: string[] = [];
let studentCodes: string[] = [];
let sourceClassId: string;
let targetClassId: string;
let courseId: string;
let sourceCourseId: string;
const extraCourseIds: string[] = [];

const adminEmail = `pr3-admin-${unique}@test.local`;
const teacherEmail = `pr3-teacher-${unique}@test.local`;

async function createUser(name: string, email: string, roles: GlobalRole[] = []) {
  const user = await withSystem(async (tx) =>
    tx.user.create({
      data: {
        name,
        email,
        passwordHash: await hashPassword(password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: { id: true },
    }),
  );
  createdUserIds.push(user.id);
  return user.id;
}

async function login(email: string) {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function studentLogin(code: string) {
  const response = await request(api)
    .post('/api/v1/auth/student-login')
    .send({ code });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createStudentMember(
  label: string,
  classGroupId: string | null = null,
  status: MembershipStatus = MembershipStatus.ACTIVE,
) {
  const suffix = randomUUID().slice(0, 8);
  const userId = await createUser(`${label} ${suffix}`, `${label.toLowerCase()}-${suffix}@test.local`);
  const code = `ALF-${suffix.toUpperCase()}`;
  const membership = await withSystem((tx) =>
    tx.schoolMembership.create({
      data: { userId, schoolId, role: MembershipRole.STUDENT, status, classGroupId, studentCode: code },
      select: { id: true },
    }),
  );
  return { userId, membershipId: membership.id, code };
}

async function createLicensedCourse(
  label: string,
  seats: number,
  assignment?: { classGroupId?: string; studentId?: string },
) {
  const course = await withSystem(async (tx) => {
    const created = await tx.course.create({
      data: { title: `${label} ${unique}`, status: 'PUBLISHED' },
      select: { id: true },
    });
    await tx.license.create({
      data: {
        schoolId,
        courseId: created.id,
        seats,
        periodMonths: 1,
        status: LicenseStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    if (assignment) {
      await tx.assignment.create({
        data: {
          schoolId,
          courseId: created.id,
          target: assignment.studentId ? AssignmentTarget.STUDENT : AssignmentTarget.CLASS,
          ...(assignment.classGroupId ? { classGroupId: assignment.classGroupId } : {}),
          ...(assignment.studentId ? { studentId: assignment.studentId } : {}),
        },
      });
    }
    return created;
  });
  extraCourseIds.push(course.id);
  return course.id;
}

beforeAll(async () => {
  adminId = await createUser('PR3 Admin', adminEmail);
  teacherId = await createUser('PR3 Teacher', teacherEmail);
  studentIds = await Promise.all(
    [1, 2, 3, 4].map((index) => createUser(`PR3 Student ${index}`, `pr3-s${index}-${unique}@test.local`)),
  );
  studentCodes = [1, 2, 3, 4].map(
    (index) => `ALF-${unique.slice(0, 4).toUpperCase()}-${index}${unique.slice(4, 7).toUpperCase()}`,
  );

  await withSystem(async (tx) => {
    const school = await tx.school.create({
      data: { name: `PR3 School ${unique}`, code: `P3${unique.toUpperCase()}` },
    });
    schoolId = school.id;
    const source = await tx.classGroup.create({
      data: { schoolId, name: 'أول متوسط', grade: '1م' },
    });
    const target = await tx.classGroup.create({
      data: { schoolId, name: 'ثاني متوسط', grade: '2م' },
    });
    sourceClassId = source.id;
    targetClassId = target.id;

    await tx.schoolMembership.create({
      data: { userId: adminId, schoolId, role: MembershipRole.SCHOOL_ADMIN },
    });
    await tx.schoolMembership.create({
      data: { userId: teacherId, schoolId, role: MembershipRole.SCHOOL_TEACHER },
    });
    membershipIds = [];
    for (let index = 0; index < studentIds.length; index += 1) {
      const membership = await tx.schoolMembership.create({
        data: {
          userId: studentIds[index],
          schoolId,
          role: MembershipRole.STUDENT,
          classGroupId: sourceClassId,
          studentCode: studentCodes[index],
        },
      });
      membershipIds.push(membership.id);
    }

    const expiresAt = new Date(Date.now() + 86_400_000);
    const course = await tx.course.create({
      data: { title: `PR3 Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    await tx.license.create({
      data: { schoolId, courseId, seats: 1, periodMonths: 1, status: LicenseStatus.ACTIVE, expiresAt },
    });
    const sourceCourse = await tx.course.create({
      data: { title: `PR3 Source Course ${unique}`, status: 'PUBLISHED' },
    });
    sourceCourseId = sourceCourse.id;
    await tx.license.create({
      data: { schoolId, courseId: sourceCourseId, seats: 10, periodMonths: 1, status: LicenseStatus.ACTIVE, expiresAt },
    });
    await tx.assignment.create({
      data: {
        schoolId,
        courseId,
        target: AssignmentTarget.CLASS,
        classGroupId: targetClassId,
      },
    });
    await tx.assignment.create({
      data: {
        schoolId,
        courseId: sourceCourseId,
        target: AssignmentTarget.CLASS,
        classGroupId: sourceClassId,
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await tx.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.assignment.deleteMany({ where: { schoolId } });
    await tx.license.deleteMany({ where: { schoolId } });
    await tx.course.deleteMany({ where: { id: { in: [courseId, sourceCourseId, ...extraCourseIds] } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.classGroup.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-3 student, class, bulk and promotion administration', () => {
  it('deactivates and reactivates a student, revoking sessions and keeping history', async () => {
    const adminToken = await login(adminEmail);
    const teacherToken = await login(teacherEmail);
    const studentToken = await studentLogin(studentCodes[0]);
    expect((await request(api).get('/api/v1/auth/me').set('Authorization', `Bearer ${studentToken}`)).status).toBe(200);

    const teacherDenied = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${membershipIds[0]}/status`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ status: MembershipStatus.INACTIVE });
    expect(teacherDenied.status).toBe(403);

    const deactivated = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${membershipIds[0]}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: MembershipStatus.INACTIVE, reason: 'إيقاف مؤقت' });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.status).toBe(MembershipStatus.INACTIVE);
    expect(deactivated.body.sessionsEnded).toBeGreaterThanOrEqual(1);

    expect((await request(api).get('/api/v1/auth/me').set('Authorization', `Bearer ${studentToken}`)).status).toBe(401);
    const blockedLogin = await request(api)
      .post('/api/v1/auth/student-login')
      .send({ code: studentCodes[0] });
    expect(blockedLogin.status).toBe(401);

    const profile = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/students/${membershipIds[0]}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(profile.status).toBe(200);

    const reactivated = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${membershipIds[0]}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: MembershipStatus.ACTIVE });
    expect(reactivated.status).toBe(200);
    expect((await studentLogin(studentCodes[0])).length).toBeGreaterThan(0);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          schoolId,
          action: 'STUDENT_STATUS_CHANGED',
          metadata: { path: ['to'], equals: MembershipStatus.INACTIVE },
        },
      }),
    );
    expect(audit).not.toBeNull();
    const membership = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: membershipIds[0] } }),
    );
    expect(membership?.status).toBe(MembershipStatus.ACTIVE);
    expect(membership?.statusReason).toBeNull();
    expect(membership?.deactivatedAt).toBeNull();
  });

  it('changes a student role with audit, session revocation and a fresh student code', async () => {
    const adminToken = await login(adminEmail);
    const studentToken = await studentLogin(studentCodes[1]);

    const promoted = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${membershipIds[1]}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: MembershipRole.SCHOOL_TEACHER });
    expect(promoted.status).toBe(200);
    expect(promoted.body.role).toBe(MembershipRole.SCHOOL_TEACHER);
    expect(promoted.body.studentCode).toBeNull();
    expect(promoted.body.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect((await request(api).get('/api/v1/auth/me').set('Authorization', `Bearer ${studentToken}`)).status).toBe(401);

    const demoted = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${membershipIds[1]}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: MembershipRole.STUDENT });
    expect(demoted.status).toBe(200);
    expect(demoted.body.studentCode).toMatch(/^ALF-/);

    const membership = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: membershipIds[1] } }),
    );
    expect(membership?.role).toBe(MembershipRole.STUDENT);
    expect(membership?.previousRole).toBe(MembershipRole.SCHOOL_TEACHER);
    expect(membership?.studentCode).toBe(demoted.body.studentCode);
    expect(membership?.previousRole).toBe(MembershipRole.SCHOOL_TEACHER);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          schoolId,
          action: 'MEMBER_ROLE_CHANGED',
          metadata: { path: ['from'], equals: MembershipRole.STUDENT },
        },
      }),
    );
    expect(audit).not.toBeNull();
  });

  it('previews bulk changes without writing, then applies them with per-row results', async () => {
    const adminToken = await login(adminEmail);
    const unknownId = randomUUID();
    const body = {
      items: [
        { action: 'SET_CLASS', membershipId: membershipIds[2], classGroupId: targetClassId },
        { action: 'DEACTIVATE', membershipId: membershipIds[3], reason: 'إيقاف جماعي' },
        { action: 'SET_CLASS', membershipId: unknownId, classGroupId: targetClassId },
      ],
    };

    const preview = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...body, dryRun: true });
    expect(preview.status).toBe(200);
    expect(preview.body.dryRun).toBe(true);
    expect(preview.body.succeeded).toBe(2);
    expect(preview.body.failed).toBe(1);
    expect(preview.body.results[2].ok).toBe(false);

    const before = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: membershipIds[2] }, select: { classGroupId: true } }),
    );
    expect(before?.classGroupId).toBe(sourceClassId);

    const applied = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(applied.status).toBe(200);
    expect(applied.body.succeeded).toBe(2);
    expect(applied.body.failed).toBe(1);
    expect(applied.body.results[1].status).toBe(MembershipStatus.INACTIVE);
    expect(applied.body.results[2].error).toBeTruthy();

    const after = await withSystem(async (tx) => {
      const moved = await tx.schoolMembership.findUnique({ where: { id: membershipIds[2] } });
      const deactivated = await tx.schoolMembership.findUnique({ where: { id: membershipIds[3] } });
      return { moved, deactivated };
    });
    expect(after.moved?.classGroupId).toBe(targetClassId);
    expect(after.moved?.previousClassGroupId).toBe(sourceClassId);
    expect(after.deactivated?.status).toBe(MembershipStatus.INACTIVE);
  });

  it('re-checks seats before promoting students and records the transition', async () => {
    const adminToken = await login(adminEmail);
    const body = {
      membershipIds: [membershipIds[1]],
      targetClassGroupId: targetClassId,
      period: '1448',
      reason: 'ترقية الفصل',
    };

    const overCapacity = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/promote`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(overCapacity.status).toBe(409);

    const unchanged = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: membershipIds[1] }, select: { classGroupId: true } }),
    );
    expect(unchanged?.classGroupId).toBeNull();

    await withSystem((tx) =>
      tx.license.updateMany({ where: { schoolId, courseId }, data: { seats: 5 } }),
    );
    const promoted = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/promote`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(promoted.status).toBe(200);
    expect(promoted.body.promoted).toBe(1);

    const memberships = await withSystem((tx) =>
      tx.schoolMembership.findMany({
        where: { id: { in: [membershipIds[1]] } },
      }),
    );
    for (const membership of memberships) {
      expect(membership.classGroupId).toBe(targetClassId);
      expect(membership.academicPeriod).toBe('1448');
      expect(membership.promotedAt).not.toBeNull();
    }

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { schoolId, action: 'STUDENTS_PROMOTED', targetId: targetClassId },
      }),
    );
    expect(audit).not.toBeNull();
  });

  it('promotes a class in place, preserving assignments and student snapshots', async () => {
    const adminToken = await login(adminEmail);
    const before = await withSystem((tx) =>
      tx.assignment.findFirst({
        where: { schoolId, target: AssignmentTarget.CLASS, classGroupId: sourceClassId },
        select: { id: true },
      }),
    );

    const promoted = await request(api)
      .post(`/api/v1/schools/${schoolId}/classes/${sourceClassId}/promote`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'أول متوسط محدث', grade: '2م', period: '1448' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.name).toBe('أول متوسط محدث');
    expect(promoted.body.grade).toBe('2م');

    const { cls, assignment, members } = await withSystem(async (tx) => {
      const cls = await tx.classGroup.findUnique({ where: { id: sourceClassId } });
      const assignment = await tx.assignment.findFirst({
        where: { schoolId, target: AssignmentTarget.CLASS, classGroupId: sourceClassId },
        select: { classGroupId: true },
      });
      const members = await tx.schoolMembership.findMany({
        where: {
          classGroupId: sourceClassId,
          status: MembershipStatus.ACTIVE,
          role: MembershipRole.STUDENT,
        },
      });
      return { cls, assignment, members };
    });
    expect(cls?.previousName).toBe('أول متوسط');
    expect(cls?.previousGrade).toBe('1م');
    expect(cls?.academicPeriod).toBe('1448');
    expect(before?.id).toBeTruthy();
    expect(assignment?.classGroupId).toBe(sourceClassId);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { schoolId, action: 'CLASS_PROMOTED', targetId: sourceClassId },
      }),
    );
    expect(audit).not.toBeNull();
    expect(members.length).toBeGreaterThan(0);
    expect(members.every((member) => member.academicPeriod === '1448')).toBe(true);
    expect(members.every((member) => member.previousGrade === '1م')).toBe(true);
  });

  it('blocks reactivation when the released licensed seat was taken by another student', async () => {
    const adminToken = await login(adminEmail);
    const classGroup = await withSystem((tx) =>
      tx.classGroup.create({ data: { schoolId, name: `Seat ${unique}`, grade: '1م' }, select: { id: true } }),
    );
    await createLicensedCourse('Reactivation', 1, { classGroupId: classGroup.id });
    const first = await createStudentMember('ReactivationFirst', classGroup.id);
    const second = await createStudentMember('ReactivationSecond', classGroup.id, MembershipStatus.INACTIVE);

    const deactivated = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${first.membershipId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: MembershipStatus.INACTIVE });
    expect(deactivated.status).toBe(200);

    const activated = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${second.membershipId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: MembershipStatus.ACTIVE });
    expect(activated.status).toBe(200);

    const blocked = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${first.membershipId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: MembershipStatus.ACTIVE });
    expect(blocked.status).toBe(409);

    const membership = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: first.membershipId }, select: { status: true } }),
    );
    expect(membership?.status).toBe(MembershipStatus.INACTIVE);
  });

  it('blocks role restoration when retained direct assignments exceed licensed seats', async () => {
    const adminToken = await login(adminEmail);
    const keeper = await createStudentMember('RoleKeeper');
    const restorer = await createStudentMember('RoleRestorer');
    const courseIdForRole = await createLicensedCourse('RoleRestore', 1);
    await withSystem((tx) =>
      tx.assignment.createMany({
        data: [keeper.userId, restorer.userId].map((studentId) => ({
          schoolId,
          courseId: courseIdForRole,
          target: AssignmentTarget.STUDENT,
          studentId,
        })),
      }),
    );

    const toTeacher = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${restorer.membershipId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: MembershipRole.SCHOOL_TEACHER });
    expect(toTeacher.status).toBe(200);

    const toStudent = await request(api)
      .patch(`/api/v1/schools/${schoolId}/members/${restorer.membershipId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: MembershipRole.STUDENT });
    expect(toStudent.status).toBe(409);

    const membership = await withSystem((tx) =>
      tx.schoolMembership.findUnique({ where: { id: restorer.membershipId }, select: { role: true } }),
    );
    expect(membership?.role).toBe(MembershipRole.SCHOOL_TEACHER);
  });

  it('makes bulk dryRun match sequential execution for a shared licensed seat', async () => {
    const adminToken = await login(adminEmail);
    const classGroup = await withSystem((tx) =>
      tx.classGroup.create({ data: { schoolId, name: `Bulk ${unique}`, grade: '2م' }, select: { id: true } }),
    );
    await createLicensedCourse('BulkSeat', 1, { classGroupId: classGroup.id });
    const first = await createStudentMember('BulkFirst');
    const second = await createStudentMember('BulkSecond');
    const body = {
      items: [first, second].map((member) => ({
        action: 'SET_CLASS',
        membershipId: member.membershipId,
        classGroupId: classGroup.id,
      })),
    };

    const preview = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...body, dryRun: true });
    expect(preview.status).toBe(200);
    expect(preview.body.results.map((row: { ok: boolean }) => row.ok)).toEqual([true, false]);

    const unchanged = await withSystem((tx) =>
      tx.schoolMembership.findMany({
        where: { id: { in: [first.membershipId, second.membershipId] } },
        select: { classGroupId: true },
      }),
    );
    expect(unchanged.every((member) => member.classGroupId === null)).toBe(true);

    const applied = await request(api)
      .post(`/api/v1/schools/${schoolId}/members/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(applied.status).toBe(200);
    expect(applied.body.results.map((row: { ok: boolean }) => row.ok)).toEqual([true, false]);

    const final = await withSystem((tx) =>
      tx.schoolMembership.findMany({
        where: { id: { in: [first.membershipId, second.membershipId] } },
        select: { id: true, classGroupId: true },
      }),
    );
    expect(final.find((member) => member.id === first.membershipId)?.classGroupId).toBe(classGroup.id);
    expect(final.find((member) => member.id === second.membershipId)?.classGroupId).toBeNull();
  });
});
