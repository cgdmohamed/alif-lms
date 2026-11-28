import { randomUUID } from 'node:crypto';
import { GlobalRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withDb, withSystem } from '../src/db.js';
import { permissionsForRoles } from '../src/utils/permissions.js';
import { primaryGlobalRole } from '../src/utils/roles.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const createdIds: string[] = [];

const ownerEmail = `pr1-owner-${unique}@test.local`;
const operationsEmail = `pr1-operations-${unique}@test.local`;
const contentEmail = `pr1-content-${unique}@test.local`;
const targetEmail = `pr1-target-${unique}@test.local`;
const secondEmail = `pr1-second-${unique}@test.local`;

async function createActor(
  email: string,
  name: string,
  roles: GlobalRole[],
): Promise<string> {
  const id = await withSystem(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: { id: true },
    });
    return user.id;
  });
  createdIds.push(id);
  return id;
}

async function login(email: string): Promise<string> {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

beforeAll(async () => {
  await createActor(ownerEmail, 'PR1 Owner', [GlobalRole.PLATFORM_OWNER]);
  await createActor(operationsEmail, 'PR1 Operations', [GlobalRole.PLATFORM_OPERATIONS]);
  await createActor(contentEmail, 'PR1 Content Manager', [GlobalRole.PLATFORM_CONTENT_MANAGER]);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: createdIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-1 platform staff roles', () => {
  it('denies permissions by default and grants staff actions only to owner/operations', () => {
    expect(permissionsForRoles([GlobalRole.PLATFORM_OWNER])).toContain('STAFF_CREATE');
    expect(permissionsForRoles([GlobalRole.PLATFORM_OPERATIONS])).toContain('STAFF_READ');
    expect(permissionsForRoles([GlobalRole.PLATFORM_CONTENT_MANAGER])).toEqual([]);
    expect(permissionsForRoles([GlobalRole.PLATFORM_FINANCE])).toEqual([]);
    expect(permissionsForRoles([GlobalRole.PLATFORM_INSTRUCTOR])).toEqual([]);
    expect(permissionsForRoles([GlobalRole.NONE])).toEqual([]);
  });

  it('creates multi-role staff without exposing secrets and exposes roles/permissions via /me', async () => {
    const token = await login(ownerEmail);
    const created = await request(api)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${token}`)
      .send({
        email: targetEmail,
        name: 'PR1 Target',
        password,
        roles: [GlobalRole.PLATFORM_OPERATIONS, GlobalRole.PLATFORM_INSTRUCTOR],
      });
    expect(created.status).toBe(201);
    expect(created.body.globalRoles).toEqual([
      GlobalRole.PLATFORM_OPERATIONS,
      GlobalRole.PLATFORM_INSTRUCTOR,
    ]);
    expect(created.body.globalRole).toBe(GlobalRole.PLATFORM_OPERATIONS);
    expect(created.body.passwordHash).toBeUndefined();
    expect(JSON.stringify(created.body)).not.toContain(password);
    createdIds.push(created.body.id as string);

    const targetToken = await login(targetEmail);
    const me = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${targetToken}`);
    expect(me.status).toBe(200);
    expect(me.body.globalRoles).toEqual([
      GlobalRole.PLATFORM_OPERATIONS,
      GlobalRole.PLATFORM_INSTRUCTOR,
    ]);
    expect(me.body.permissions).toContain('STAFF_READ');

    const stored = await withSystem((tx) =>
      tx.userRole.findMany({ where: { userId: created.body.id }, select: { role: true } }),
    );
    expect(stored.map((row) => row.role).sort()).toEqual(
      [GlobalRole.PLATFORM_OPERATIONS, GlobalRole.PLATFORM_INSTRUCTOR].sort(),
    );
  });

  it('blocks other platform roles and prevents non-owners from assigning the owner role', async () => {
    const contentToken = await login(contentEmail);
    const denied = await request(api)
      .get('/api/v1/staff')
      .set('Authorization', `Bearer ${contentToken}`);
    expect(denied.status).toBe(403);

    const operationsToken = await login(operationsEmail);
    const allowed = await request(api)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({
        email: secondEmail,
        name: 'PR1 Second',
        password,
        roles: [GlobalRole.PLATFORM_FINANCE],
      });
    expect(allowed.status).toBe(201);
    createdIds.push(allowed.body.id as string);

    const escalated = await request(api)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({
        email: `pr1-escalation-${unique}@test.local`,
        name: 'PR1 Escalation',
        password,
        roles: [GlobalRole.PLATFORM_OWNER],
      });
    expect(escalated.status).toBe(403);
  });

  it('revokes sessions on role change and applies the new matrix on the next request', async () => {
    const ownerToken = await login(ownerEmail);
    const target = await withSystem((tx) =>
      tx.user.findUnique({ where: { email: targetEmail }, select: { id: true } }),
    );
    const oldToken = await login(targetEmail);

    const changed = await request(api)
      .patch(`/api/v1/staff/${target?.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roles: [GlobalRole.PLATFORM_FINANCE] });
    expect(changed.status).toBe(200);
    expect(changed.body.globalRoles).toEqual([GlobalRole.PLATFORM_FINANCE]);
    expect(changed.body.sessionsEnded).toBeGreaterThan(0);

    const stale = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(stale.status).toBe(401);

    const freshToken = await login(targetEmail);
    const freshMe = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(freshMe.status).toBe(200);
    expect(freshMe.body.globalRoles).toEqual([GlobalRole.PLATFORM_FINANCE]);
    expect(freshMe.body.permissions).toEqual([]);
    const denied = await request(api)
      .get('/api/v1/staff')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(denied.status).toBe(403);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { targetId: target?.id, action: 'STAFF_ROLES_CHANGED' },
        orderBy: { createdAt: 'desc' },
      }),
    );
    const metadata = audit?.metadata as { from?: string[]; to?: string[] } | null;
    expect(metadata?.from).toContain(GlobalRole.PLATFORM_OPERATIONS);
    expect(metadata?.to).toEqual([GlobalRole.PLATFORM_FINANCE]);
  });

  it('deactivates staff, keeps them listable, and blocks scoped role writes', async () => {
    const ownerToken = await login(ownerEmail);
    const target = await withSystem((tx) =>
      tx.user.findUnique({ where: { email: secondEmail }, select: { id: true } }),
    );
    const oldToken = await login(secondEmail);

    const deactivated = await request(api)
      .post(`/api/v1/staff/${target?.id}/deactivate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.active).toBe(false);
    expect(deactivated.body.globalRole).toBe(GlobalRole.NONE);
    expect(deactivated.body.globalRoles).toEqual([]);
    expect(deactivated.body.deactivatedAt).not.toBeNull();

    const stale = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(stale.status).toBe(401);

    const inactive = await request(api)
      .get('/api/v1/staff?status=INACTIVE')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(inactive.status).toBe(200);
    expect(inactive.body.items.some((item: { id: string }) => item.id === target?.id)).toBe(true);

    const selfDeactivate = await request(api)
      .post(`/api/v1/staff/${createdIds[0]}/deactivate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(selfDeactivate.status).toBe(409);

    // RLS lets a user read only their own role links and rejects scoped writes.
    const ownLinks = await withDb({ userId: target?.id ?? '', isPlatform: false }, (tx) =>
      tx.userRole.findMany({ select: { role: true } }),
    );
    expect(ownLinks).toEqual([]);
    await expect(
      withDb({ userId: target?.id ?? '', isPlatform: false }, (tx) =>
        tx.userRole.create({
          data: { userId: target?.id ?? '', role: GlobalRole.PLATFORM_FINANCE },
        }),
      ),
    ).rejects.toThrow();

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { targetId: target?.id, action: 'STAFF_DEACTIVATED' },
      }),
    );
    expect(audit).not.toBeNull();
  });
});
