import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const email = (name: string) => `staff-${name}-${unique}@test.local`;
const members: Record<string, string> = {};
const userIds: string[] = [];
let schoolId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Staff School', code: `ST${unique}` } });
    schoolId = school.id;
    for (const [name, role] of [
      ['primary', MembershipRole.SCHOOL_ADMIN],
      ['second', MembershipRole.SCHOOL_ADMIN],
      ['teacher', MembershipRole.SCHOOL_TEACHER],
    ] as const) {
      const user = await tx.user.create({ data: { email: email(name), name, passwordHash } });
      userIds.push(user.id);
      const membership = await tx.schoolMembership.create({
        data: { userId: user.id, schoolId, role },
      });
      members[name] = membership.id;
    }
    await tx.school.update({
      where: { id: schoolId },
      data: { primaryAdminMembershipId: members.primary },
    });
    // Platform accounts: the owner, and a staff member who also works for the platform.
    for (const [name, globalRole] of [
      ['owner', 'PLATFORM_OWNER'],
      ['instructor', 'PLATFORM_INSTRUCTOR'],
    ] as const) {
      const user = await tx.user.create({
        data: { email: email(name), name, passwordHash, globalRole },
      });
      userIds.push(user.id);
      if (name === 'instructor') {
        const membership = await tx.schoolMembership.create({
          data: { userId: user.id, schoolId, role: MembershipRole.SCHOOL_TEACHER },
        });
        members[name] = membership.id;
      }
    }
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.school.update({ where: { id: schoolId }, data: { primaryAdminMembershipId: null } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

const login = (name: string) => loginUser(app, email(name), password);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const setStatus = (token: string, target: string, status: 'ACTIVE' | 'INACTIVE') =>
  request(app)
    .patch(`/api/v1/schools/${schoolId}/members/${members[target]}/status`)
    .set(bearer(token))
    .send({ status });
const roster = (token: string) =>
  request(app).get(`/api/v1/schools/${schoolId}/members`).set(bearer(token));

describe('staff deactivation', () => {
  it('ends a teacher session, removes access, and can be undone', async () => {
    const admin = await login('primary');
    const teacher = await login('teacher');
    expect((await roster(teacher)).status).toBe(200);

    expect((await setStatus(admin, 'teacher', 'INACTIVE')).status).toBe(200);
    expect((await roster(teacher)).status).toBe(401);
    expect((await roster(await login('teacher'))).status).toBe(403);

    expect((await setStatus(admin, 'teacher', 'ACTIVE')).status).toBe(200);
    expect((await roster(await login('teacher'))).status).toBe(200);
  });

  it('lets the primary admin deactivate another admin', async () => {
    const admin = await login('primary');
    expect((await setStatus(admin, 'second', 'INACTIVE')).status).toBe(200);
    expect((await setStatus(admin, 'second', 'ACTIVE')).status).toBe(200);
  });

  it('protects the primary admin and your own account', async () => {
    const second = await login('second');
    expect((await setStatus(second, 'primary', 'INACTIVE')).status).toBe(400);
    expect((await setStatus(second, 'second', 'INACTIVE')).status).toBe(400);
  });

  it('keeps at least one admin when no primary admin is recorded', async () => {
    const admin = await login('primary');
    await withSystem((tx) =>
      tx.school.update({ where: { id: schoolId }, data: { primaryAdminMembershipId: null } }),
    );
    expect((await setStatus(admin, 'second', 'INACTIVE')).status).toBe(200);
    const admins = await withSystem((tx) => tx.schoolMembership.count({ where: { schoolId, role: 'SCHOOL_ADMIN', status: 'ACTIVE' } }));
    expect(admins).toBe(1);

    // The last admin cannot go, even when someone else asks.
    expect((await setStatus(admin, 'primary', 'INACTIVE')).status).toBe(400);
  });

  it('leaves platform accounts to the platform owner', async () => {
    const admin = await login('primary');
    expect((await setStatus(admin, 'instructor', 'INACTIVE')).status).toBe(403);
    const bulk = await request(app)
      .post(`/api/v1/schools/${schoolId}/members/bulk`)
      .set(bearer(admin))
      .send({ items: [{ action: 'DEACTIVATE', membershipId: members.instructor }] });
    expect(bulk.body.succeeded).toBe(0);
    const owner = await login('owner');
    expect((await setStatus(owner, 'instructor', 'INACTIVE')).status).toBe(200);
  });

  it('cannot lose both admins to simultaneous requests', async () => {
    const owner = await login('owner');
    await withSystem((tx) =>
      tx.school.update({ where: { id: schoolId }, data: { primaryAdminMembershipId: null } }),
    );
    for (let round = 0; round < 5; round += 1) {
      await withSystem((tx) =>
        tx.schoolMembership.updateMany({
          where: { id: { in: [members.primary, members.second] } },
          data: { status: 'ACTIVE' },
        }),
      );
      const results = await Promise.all([
        setStatus(owner, 'primary', 'INACTIVE'),
        setStatus(owner, 'second', 'INACTIVE'),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
    }
  });
});
