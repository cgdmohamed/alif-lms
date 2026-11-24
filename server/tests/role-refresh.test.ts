import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { requireAuth } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/error.js';
import { membersRouter } from '../src/modules/members/members.routes.js';
import { signAccessToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const adminEmail = `role-refresh-admin-${unique}@test.local`;
const ownerEmail = `role-refresh-owner-${unique}@test.local`;
const api = createApp();

// The full app's schoolsRouter requires PLATFORM_OWNER on every /schools/*
// path, so mount the real school-admin-only router in isolation here.
const schoolApi = express();
schoolApi.use(express.json());
schoolApi.use('/api/v1/schools', membersRouter);
schoolApi.use(errorHandler);

const authInspector = express();
authInspector.get('/auth', requireAuth, (req, res) => res.json(req.auth));
authInspector.use(errorHandler);

let schoolId: string;
let adminId: string;
let ownerId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const admin = await tx.user.create({
      data: { email: adminEmail, name: 'Role Refresh Admin', passwordHash: hash },
    });
    adminId = admin.id;
    const owner = await tx.user.create({
      data: {
        email: ownerEmail,
        name: 'Role Refresh Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    ownerId = owner.id;
    const school = await tx.school.create({
      data: { name: `Role Refresh School ${unique}`, code: `RR${unique}` },
    });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: adminId, schoolId, role: 'SCHOOL_ADMIN' },
        { userId: ownerId, schoolId, role: 'SCHOOL_ADMIN' },
      ],
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.classGroup.deleteMany({ where: { schoolId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    const emails = [adminEmail, ownerEmail];
    const users = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
    await tx.school.delete({ where: { id: schoolId } });
  });
  await prisma.$disconnect();
});

describe('per-request school role refresh', () => {
  it('uses the active role for admin-only routes and revokes stale tokens after demotion or removal', async () => {
    const login = await request(api)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    expect(login.status).toBe(200);
    const token = login.body.accessToken as string;

    const allowed = await request(schoolApi)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `Role Refresh Class ${unique}` });
    expect(allowed.status).toBe(201);

    await withSystem((tx) =>
      tx.schoolMembership.update({
        where: { userId_schoolId: { userId: adminId, schoolId } },
        data: { role: 'STUDENT' },
      }),
    );
    const demoted = await request(schoolApi)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `Demoted Class ${unique}` });
    expect(demoted.status).toBe(403);

    await withSystem((tx) =>
      tx.schoolMembership.update({
        where: { userId_schoolId: { userId: adminId, schoolId } },
        data: { role: 'SCHOOL_ADMIN', status: 'INACTIVE' },
      }),
    );
    const removed = await request(schoolApi)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `Removed Class ${unique}` });
    expect(removed.status).toBe(403);

    const inspected = await request(authInspector)
      .get('/auth')
      .set('Authorization', `Bearer ${token}`);
    expect(inspected.status).toBe(200);
    expect(inspected.body.schoolId).toBeUndefined();
    expect(inspected.body.schoolRole).toBeUndefined();
  });

  it('keeps schoolId but clears schoolRole for a platform owner without an active membership', async () => {
    const token = signAccessToken({
      userId: ownerId,
      globalRole: 'PLATFORM_OWNER',
      schoolId,
      schoolRole: 'SCHOOL_ADMIN',
    });
    await withSystem((tx) =>
      tx.schoolMembership.update({
        where: { userId_schoolId: { userId: ownerId, schoolId } },
        data: { status: 'INACTIVE' },
      }),
    );

    const res = await request(authInspector).get('/auth').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.schoolId).toBe(schoolId);
    expect(res.body.schoolRole).toBeUndefined();
  });
});
