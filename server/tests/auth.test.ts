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
let profileUser: User;
let profileEmail = `profile-${unique}@test.local`;
const profilePassword = 'Profile123!';
const nextProfilePassword = 'Profile456!';
let currentPassword = profilePassword;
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
    profileUser = await tx.user.create({
      data: {
        email: profileEmail,
        name: 'Profile User',
        passwordHash: await hashPassword(profilePassword),
      },
    });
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
    await tx.auditLog.deleteMany({
      where: { actorId: { in: [owner.id, profileUser.id, studentId] } },
    });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.user.delete({ where: { id: studentId } });
    await tx.user.delete({ where: { id: profileUser.id } });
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

describe('account profile endpoints', () => {
  const loginProfile = (password = currentPassword, email = profileEmail) =>
    request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password });

  const profileRequest = (token: string) =>
    request(createApp()).get('/api/v1/auth/profile').set('Authorization', `Bearer ${token}`);

  it('records login metadata and returns the current account session', async () => {
    const login = await loginProfile()
      .set('X-Forwarded-For', '203.0.113.9')
      .set('User-Agent', 'Profile Test Agent');
    expect(login.status).toBe(200);

    const res = await profileRequest(login.body.accessToken as string);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(profileEmail);
    expect(res.body.sessions.some((session: { current: boolean }) => session.current)).toBe(true);
    expect(res.body.loginHistory[0]).toMatchObject({
      method: 'PASSWORD',
      ip: '203.0.113.9',
      userAgent: 'Profile Test Agent',
    });
    expect(JSON.stringify(res.body)).not.toContain('tokenHash');
  });

  it('requires the current password to change the account name', async () => {
    const login = await loginProfile();
    const token = login.body.accessToken as string;

    const wrong = await request(createApp())
      .patch('/api/v1/auth/profile/name')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Wrong Name', currentPassword: 'WrongPassword123!' });
    expect(wrong.status).toBe(401);

    const changed = await request(createApp())
      .patch('/api/v1/auth/profile/name')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Profile User Renamed', currentPassword });
    expect(changed.status).toBe(200);
    expect(changed.body.name).toBe('Profile User Renamed');

    const me = await request(createApp())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.body.name).toBe('Profile User Renamed');
    expect((await profileRequest(token)).status).toBe(200);
  });

  it('requires the current password to change email and keeps the active session', async () => {
    const login = await loginProfile();
    const token = login.body.accessToken as string;
    const oldEmail = profileEmail;
    const nextEmail = `profile-changed-${unique}@test.local`;

    const wrong = await request(createApp())
      .patch('/api/v1/auth/profile/email')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: nextEmail, currentPassword: 'WrongPassword123!' });
    expect(wrong.status).toBe(401);

    const changed = await request(createApp())
      .patch('/api/v1/auth/profile/email')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: nextEmail, currentPassword });
    expect(changed.status).toBe(200);
    expect(changed.body.email).toBe(nextEmail);
    profileEmail = nextEmail;

    const me = await request(createApp())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(nextEmail);

    const oldLogin = await loginProfile(currentPassword, oldEmail);
    expect(oldLogin.status).toBe(401);
    expect((await loginProfile(currentPassword)).status).toBe(200);
  });

  it('changes the password while keeping the current session and revoking others', async () => {
    const keepLogin = await loginProfile();
    const otherLogin = await loginProfile();
    const keepToken = keepLogin.body.accessToken as string;
    const otherToken = otherLogin.body.accessToken as string;

    const wrong = await request(createApp())
      .post('/api/v1/auth/profile/password')
      .set('Authorization', `Bearer ${keepToken}`)
      .send({ currentPassword: 'WrongPassword123!', newPassword: nextProfilePassword });
    expect(wrong.status).toBe(401);

    const changed = await request(createApp())
      .post('/api/v1/auth/profile/password')
      .set('Authorization', `Bearer ${keepToken}`)
      .send({ currentPassword, newPassword: nextProfilePassword });
    expect(changed.status).toBe(204);
    currentPassword = nextProfilePassword;

    expect((await profileRequest(keepToken)).status).toBe(200);
    expect((await profileRequest(otherToken)).status).toBe(401);
    expect((await loginProfile(profilePassword)).status).toBe(401);
    expect((await loginProfile(currentPassword)).status).toBe(200);
  });

  it('revokes one open session but refuses to end the current session', async () => {
    const keepLogin = await loginProfile();
    const otherLogin = await loginProfile();
    const keepToken = keepLogin.body.accessToken as string;
    const otherToken = otherLogin.body.accessToken as string;

    const profile = await profileRequest(keepToken);
    const current = profile.body.sessions.find((session: { current: boolean }) => session.current);
    const other = profile.body.sessions.find((session: { id: string }) => session.id !== current?.id);
    expect(current).toBeTruthy();
    expect(other).toBeTruthy();

    const rejectCurrent = await request(createApp())
      .post('/api/v1/auth/profile/sessions/revoke')
      .set('Authorization', `Bearer ${keepToken}`)
      .send({ sessionId: current.id });
    expect(rejectCurrent.status).toBe(400);

    const revoke = await request(createApp())
      .post('/api/v1/auth/profile/sessions/revoke')
      .set('Authorization', `Bearer ${keepToken}`)
      .send({ sessionId: other.id });
    expect(revoke.status).toBe(204);
    expect((await profileRequest(otherToken)).status).toBe(401);
    expect((await profileRequest(keepToken)).status).toBe(200);
  });

  it('ends every other open session in one action', async () => {
    const keepLogin = await loginProfile();
    const otherLogin = await loginProfile();
    const keepToken = keepLogin.body.accessToken as string;
    const otherToken = otherLogin.body.accessToken as string;

    const res = await request(createApp())
      .post('/api/v1/auth/profile/sessions/revoke-others')
      .set('Authorization', `Bearer ${keepToken}`);
    expect(res.status).toBe(200);
    expect(res.body.revoked).toBeGreaterThanOrEqual(1);

    expect((await profileRequest(otherToken)).status).toBe(401);
    const profile = await profileRequest(keepToken);
    expect(profile.status).toBe(200);
    expect(profile.body.sessions.filter((session: { current: boolean }) => !session.current)).toHaveLength(0);
  });
});
