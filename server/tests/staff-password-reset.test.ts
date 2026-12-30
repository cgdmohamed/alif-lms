import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import {
  __clearSentEmailsForTests,
  __getSentEmailsForTests,
} from '../src/modules/individuals/mailer.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const next = 'NewPass456!';
const email = (name: string) => `reset-${name}-${unique}@test.local`;
const users: Record<string, string> = {};
let schoolId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Reset School', code: `RS${unique}` } });
    schoolId = school.id;
    for (const [name, role, globalRole] of [
      ['teacher', MembershipRole.SCHOOL_TEACHER, 'NONE'],
      ['moved', MembershipRole.SCHOOL_ADMIN, 'NONE'],
      ['student', MembershipRole.STUDENT, 'NONE'],
      ['platform', MembershipRole.SCHOOL_TEACHER, 'PLATFORM_OWNER'],
    ] as const) {
      const user = await tx.user.create({
        data: { email: email(name), name, passwordHash, globalRole },
      });
      users[name] = user.id;
      await tx.schoolMembership.create({ data: { userId: user.id, schoolId, role } });
    }
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: Object.values(users) } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  });
  await prisma.$disconnect();
});

const login = (name: string, secret: string) =>
  request(app).post('/api/v1/auth/login').send({ email: email(name), password: secret });
const forgot = (name: string) =>
  request(app).post('/api/v1/auth/forgot-password').send({ email: email(name) });
const reset = (token: string) =>
  request(app).post('/api/v1/auth/reset-password').send({ token, newPassword: next });
const linksTo = (name: string) =>
  __getSentEmailsForTests().filter((item) => item.to === email(name));
const tokenFor = (name: string) =>
  new URL(linksTo(name).at(-1)?.url ?? '').searchParams.get('token') as string;

describe('staff password reset', () => {
  it('lets a teacher set a new password once, and ends old sessions', async () => {
    __clearSentEmailsForTests();
    const before = await login('teacher', password);
    expect((await forgot('teacher')).status).toBe(200);
    expect(linksTo('teacher')[0]?.url).toContain('/admin/reset-password?token=');

    // A second request straight away does not send another email.
    await forgot('teacher');
    expect(linksTo('teacher')).toHaveLength(1);

    const token = tokenFor('teacher');
    expect((await reset(token)).status).toBe(204);
    expect((await login('teacher', password)).status).toBe(401);
    expect((await login('teacher', next)).status).toBe(200);
    const stale = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: before.body.refreshToken });
    expect(stale.status).toBe(401);
    expect((await reset(token)).status).toBe(400);
  });

  it('answers the same but sends nothing to students, platform accounts or strangers', async () => {
    __clearSentEmailsForTests();
    for (const name of ['student', 'platform', 'nobody']) {
      const res = await forgot(name);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ sent: true });
    }
    expect(__getSentEmailsForTests()).toEqual([]);
  });

  it('refuses a link once the account email has changed', async () => {
    __clearSentEmailsForTests();
    await forgot('moved');
    const token = tokenFor('moved');
    await withSystem((tx) =>
      tx.user.update({ where: { id: users.moved }, data: { email: email('moved-on') } }),
    );
    expect((await reset(token)).status).toBe(400);
  });
});
