import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import {
  __clearSentEmailsForTests,
  __getSentEmailsForTests,
} from '../src/modules/individuals/mailer.js';
import { hashPassword } from '../src/utils/password.js';

// The real hashing, wrapped so the tests can see when the expensive step runs.
vi.mock('../src/utils/password.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/password.js')>();
  return { ...actual, hashPassword: vi.fn(actual.hashPassword) };
});

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const next = 'NewPass456!';
const email = (name: string) => `reset-${name}-${unique}@test.local`;
const users: Record<string, string> = {};
const members: Record<string, string> = {};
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
      ['boss', MembershipRole.SCHOOL_ADMIN, 'NONE'],
      ['self', MembershipRole.SCHOOL_TEACHER, 'NONE'],
      ['managed', MembershipRole.SCHOOL_TEACHER, 'NONE'],
      ['burst', MembershipRole.SCHOOL_TEACHER, 'NONE'],
      ['platform', MembershipRole.SCHOOL_TEACHER, 'PLATFORM_OWNER'],
    ] as const) {
      const user = await tx.user.create({
        data: { email: email(name), name, passwordHash, globalRole },
      });
      users[name] = user.id;
      const membership = await tx.schoolMembership.create({
        data: { userId: user.id, schoolId, role },
      });
      members[name] = membership.id;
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

  it.each([
    ['self', async () => {
      const session = await login('self', password);
      await request(app)
        .post('/api/v1/auth/profile/password')
        .set('Authorization', `Bearer ${session.body.accessToken}`)
        .send({ currentPassword: password, newPassword: 'Changed789!' })
        .expect(204);
    }],
    ['managed', async () => {
      const admin = await login('boss', password);
      await request(app)
        .patch(`/api/v1/schools/${schoolId}/members/${members.managed}`)
        .set('Authorization', `Bearer ${admin.body.accessToken}`)
        .send({ password: 'Changed789!' })
        .expect(200);
    }],
  ])('voids the link when the password of %s is changed another way', async (name, change) => {
    __clearSentEmailsForTests();
    await forgot(name);
    const token = tokenFor(name);
    await change();
    expect((await reset(token)).status).toBe(400);
    expect((await login(name, 'Changed789!')).status).toBe(200);
  });

  it('sends one email for a burst of simultaneous requests', async () => {
    __clearSentEmailsForTests();
    await Promise.all(Array.from({ length: 6 }, () => forgot('burst')));
    expect(linksTo('burst')).toHaveLength(1);
  });

  it('does not hash a password for a link that cannot work', async () => {
    __clearSentEmailsForTests();
    vi.mocked(hashPassword).mockClear();
    expect((await reset('0'.repeat(64))).status).toBe(400);
    expect(hashPassword).not.toHaveBeenCalled();
  });
});
