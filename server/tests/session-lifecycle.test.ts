import { randomUUID } from 'node:crypto';
import { LicenseStatus, MembershipRole, SchoolStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { generateStudentCode } from '../src/utils/student-code.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const email = (name: string) => `life-${name}-${unique}@test.local`;
const users: Record<string, string> = {};
const members: Record<string, string> = {};
let schoolId: string;
let code = generateStudentCode();

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Lifecycle', code: `LC${unique}` } });
    schoolId = school.id;
    for (const [name, role] of [
      ['admin', MembershipRole.SCHOOL_ADMIN],
      ['teacher', MembershipRole.SCHOOL_TEACHER],
      ['student', MembershipRole.STUDENT],
    ] as const) {
      const user = await tx.user.create({ data: { email: email(name), name, passwordHash } });
      users[name] = user.id;
      const membership = await tx.schoolMembership.create({
        data: { userId: user.id, schoolId, role, studentCode: name === 'student' ? code : null },
      });
      members[name] = membership.id;
    }
    const owner = await tx.user.create({
      data: { email: email('owner'), name: 'owner', passwordHash, globalRole: 'PLATFORM_OWNER' },
    });
    users.owner = owner.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: Object.values(users) } } });
    await tx.auditLog.deleteMany({ where: { schoolId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  });
  await prisma.$disconnect();
});

const login = (name: string) =>
  request(app).post('/api/v1/auth/login').send({ email: email(name), password });
const studentLogin = () => request(app).post('/api/v1/auth/student-login').send({ code });
const me = (token: string) =>
  request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
const refresh = (refreshToken: string) =>
  request(app).post('/api/v1/auth/refresh').send({ refreshToken });
const setSchool = async (status: SchoolStatus) =>
  request(app)
    .patch(`/api/v1/schools/${schoolId}/status`)
    .set('Authorization', `Bearer ${(await login('owner')).body.accessToken}`)
    .send({ status, reason: 'lifecycle test' });

describe('session lifecycle', () => {
  it('signs a student out when their code is regenerated', async () => {
    const before = await studentLogin();
    expect(before.status).toBe(200);
    const admin = await login('admin');
    const regenerated = await request(app)
      .post(`/api/v1/schools/${schoolId}/members/${members.student}/student-code`)
      .set('Authorization', `Bearer ${admin.body.accessToken}`);
    expect(regenerated.status).toBe(200);

    expect((await me(before.body.accessToken)).status).toBe(401);
    expect((await refresh(before.body.refreshToken)).status).toBe(401);
    code = regenerated.body.studentCode;
    expect((await studentLogin()).status).toBe(200);
  });

  it('blocks students and teachers of a suspended school until it is reactivated', async () => {
    const teacher = await login('teacher');
    const student = await studentLogin();
    expect((await setSchool(SchoolStatus.SUSPENDED)).status).toBe(200);

    for (const session of [teacher, student]) {
      expect((await me(session.body.accessToken)).status).toBe(401);
      expect((await refresh(session.body.refreshToken)).status).toBe(401);
    }
    expect((await login('teacher')).status).toBe(403);
    expect((await studentLogin()).status).toBe(403);
    // The admin keeps access to records and invoices.
    expect((await login('admin')).status).toBe(200);

    expect((await setSchool(SchoolStatus.ACTIVE)).status).toBe(200);
    expect((await login('teacher')).status).toBe(200);
    expect((await studentLogin()).status).toBe(200);
  });

  it('refuses course content to everyone in a suspended school', async () => {
    const course = await withSystem(async (tx) => {
      const created = await tx.course.create({
        data: { title: `Lifecycle ${unique}`, status: 'PUBLISHED' },
      });
      await tx.license.create({
        data: {
          schoolId,
          courseId: created.id,
          seats: 5,
          status: LicenseStatus.ACTIVE,
          activatedAt: new Date(),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      return created;
    });
    const open = async () =>
      request(app)
        .get(`/api/v1/library/courses/${course.id}`)
        .set('Authorization', `Bearer ${(await login('admin')).body.accessToken}`);
    expect((await open()).status).toBe(200);
    await setSchool(SchoolStatus.SUSPENDED);
    expect((await open()).status).toBe(403);
    await setSchool(SchoolStatus.ACTIVE);
    await withSystem(async (tx) => {
      await tx.license.deleteMany({ where: { courseId: course.id } });
      await tx.course.delete({ where: { id: course.id } });
    });
  });
});
