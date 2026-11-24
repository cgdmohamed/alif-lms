import { randomUUID } from 'node:crypto';
import type { User } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const email = `login-${unique}@test.local`;
const password = 'Password123!';
let owner: User;
let schoolId: string;
let studentId: string;
let studentMembershipId: string;
let studentCode: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    owner = await tx.user.create({
      data: {
        email,
        name: 'Login Owner',
        passwordHash: await hashPassword(password),
        globalRole: 'PLATFORM_OWNER',
      },
    });

    studentCode = generateStudentCode();
    const student = await tx.user.create({
      data: {
        email: `login-student-${unique}@test.local`,
        name: 'Login Student',
        passwordHash: await hashPassword(password),
      },
    });
    studentId = student.id;
    const school = await tx.school.create({
      data: { name: 'Login School', code: `LS${unique}` },
    });
    schoolId = school.id;
    const membership = await tx.schoolMembership.create({
      data: {
        userId: student.id,
        schoolId: school.id,
        role: 'STUDENT',
        studentCode,
      },
    });
    studentMembershipId = membership.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: owner.id } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.user.delete({ where: { id: studentId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.delete({ where: { id: owner.id } });
  });
  await prisma.$disconnect();
});

describe('auth endpoints', () => {
  it('logs in and returns access + refresh tokens', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.refreshToken).toBeTypeOf('string');
    expect(res.body.user.globalRole).toBe('PLATFORM_OWNER');
  });

  it('rejects wrong password', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPassword123!' });
    expect(res.status).toBe(401);
  });

  it('logs in a student with the generated code only', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/student-login')
      .send({ code: studentCode.toLowerCase().replace('-', ' ') });

    expect(res.status).toBe(200);
    expect(res.body.user.schoolRole).toBe('STUDENT');
    expect(res.body.user.schoolId).toBe(schoolId);
  });

  it('rejects an invalid student code', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/student-login')
      .send({ code: 'ALF-AAAA-AAAA' });
    expect(res.status).toBe(401);
  });

  it('does not allow students to log in with email and password', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email: `login-student-${unique}@test.local`, password });
    expect(res.status).toBe(401);
  });

  it('regenerates a student code and invalidates the old one', async () => {
    const ownerLogin = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password });
    const token = ownerLogin.body.accessToken as string;

    const res = await request(createApp())
      .post(`/api/v1/schools/${schoolId}/members/${studentMembershipId}/student-code`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.studentCode).toMatch(/^ALF-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(res.body.studentCode).not.toBe(studentCode);

    const oldCode = await request(createApp())
      .post('/api/v1/auth/student-login')
      .send({ code: studentCode });
    expect(oldCode.status).toBe(401);

    const newCode = await request(createApp())
      .post('/api/v1/auth/student-login')
      .send({ code: res.body.studentCode });
    expect(newCode.status).toBe(200);
  });

  it('rejects unauthenticated school creation', async () => {
    const res = await request(createApp())
      .post('/api/v1/schools')
      .send({ name: 'Test', code: `X${unique}` });
    expect(res.status).toBe(401);
  });
});
