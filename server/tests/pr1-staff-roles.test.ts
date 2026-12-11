import { randomUUID } from 'node:crypto';
import {
  GlobalRole,
  LicenseStatus,
  LiveDeliveryMode,
  LiveDeliverySource,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withDb, withSystem } from '../src/db.js';
import {
  createSessionInTx,
  listPlatformInstructors,
} from '../src/modules/live/live.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { permissionsForRoles } from '../src/utils/permissions.js';
import { primaryGlobalRole } from '../src/utils/roles.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const createdIds: string[] = [];
const liveSessionIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];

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
    await tx.liveSession.deleteMany({ where: { id: { in: liveSessionIds } } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: createdIds } } });
    await tx.license.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-1 platform staff roles', () => {
  it('denies permissions by default and grants staff actions only to owner/operations', () => {
    expect(permissionsForRoles([GlobalRole.PLATFORM_OWNER])).toContain('STAFF_CREATE');
    expect(permissionsForRoles([GlobalRole.PLATFORM_OPERATIONS])).toContain('STAFF_READ');
    // Unified plan PR-1: operations can view the individuals channel but never manage it.
    expect(permissionsForRoles([GlobalRole.PLATFORM_OPERATIONS])).not.toContain('INDIVIDUALS_MANAGE');
    expect(permissionsForRoles([GlobalRole.PLATFORM_CONTENT_MANAGER])).toEqual([]);
    // Finance owns the individuals sales workspace alongside billing (plan v3.2 §3.5).
    expect(permissionsForRoles([GlobalRole.PLATFORM_FINANCE])).toEqual([
      'FINANCE_MANAGE',
      'INDIVIDUALS_READ',
      'INDIVIDUALS_MANAGE',
    ]);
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
    expect(freshMe.body.permissions).toEqual([
      'FINANCE_MANAGE',
      'INDIVIDUALS_READ',
      'INDIVIDUALS_MANAGE',
    ]);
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

  it('rejects non-owner credential changes to an owner account, including a password-only patch', async () => {
    const ownerId = createdIds[0] as string;
    const operationsToken = await login(operationsEmail);
    const ownerToken = await login(ownerEmail);
    const hijackPassword = 'Hijacked123!';
    const hijackEmail = `pr1-hijack-${unique}@test.local`;

    const passwordPatch = await request(api)
      .patch(`/api/v1/staff/${ownerId}`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ password: hijackPassword });
    expect(passwordPatch.status).toBe(403);

    const emailPatch = await request(api)
      .patch(`/api/v1/staff/${ownerId}`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ email: hijackEmail });
    expect(emailPatch.status).toBe(403);

    // Supplying an unchanged role list must not disable the credential guard.
    const unchangedRolesPatch = await request(api)
      .patch(`/api/v1/staff/${ownerId}`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ roles: [GlobalRole.PLATFORM_OWNER], password: hijackPassword });
    expect(unchangedRolesPatch.status).toBe(403);

    const hijackLogin = await request(api)
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password: hijackPassword });
    expect(hijackLogin.status).toBe(401);
    expect(await login(ownerEmail)).toBeTruthy();

    const stored = await withSystem((tx) =>
      tx.user.findUnique({ where: { id: ownerId }, select: { email: true } }),
    );
    expect(stored?.email).toBe(ownerEmail);

    // The owner still cannot remove their own owner role.
    const selfRemoval = await request(api)
      .patch(`/api/v1/staff/${ownerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roles: [GlobalRole.PLATFORM_OPERATIONS] });
    expect(selfRemoval.status).toBe(409);
  });

  it('allows a non-owner to change their own roles when owner is not involved', async () => {
    const operationsId = createdIds[1] as string;
    const token = await login(operationsEmail);

    const added = await request(api)
      .patch(`/api/v1/staff/${operationsId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ roles: [GlobalRole.PLATFORM_OPERATIONS, GlobalRole.PLATFORM_INSTRUCTOR] });
    expect(added.status).toBe(200);
    expect(added.body.globalRoles).toEqual([
      GlobalRole.PLATFORM_OPERATIONS,
      GlobalRole.PLATFORM_INSTRUCTOR,
    ]);

    // The current session is kept and fresh roles are read on the next request.
    const me = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.globalRoles).toContain(GlobalRole.PLATFORM_INSTRUCTOR);
    expect(me.body.permissions).toContain('STAFF_READ');

    const removed = await request(api)
      .patch(`/api/v1/staff/${operationsId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ roles: [GlobalRole.PLATFORM_INSTRUCTOR] });
    expect(removed.status).toBe(200);
    const after = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(200);
    expect(after.body.globalRoles).toEqual([GlobalRole.PLATFORM_INSTRUCTOR]);
    expect(after.body.permissions).toEqual([]);
  });

  it('keeps teaching capability when an instructor gains a higher-priority role', async () => {
    const ownerId = createdIds[0] as string;
    const ownerToken = await login(ownerEmail);
    const instructorEmail = `pr1-instructor-multi-${unique}@test.local`;

    const created = await request(api)
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: instructorEmail,
        name: 'PR1 Multi Instructor',
        password,
        roles: [GlobalRole.PLATFORM_INSTRUCTOR, GlobalRole.PLATFORM_OPERATIONS],
      });
    expect(created.status).toBe(201);
    const instructorId = created.body.id as string;
    createdIds.push(instructorId);
    expect(created.body.globalRole).toBe(GlobalRole.PLATFORM_OPERATIONS);

    const options = await listPlatformInstructors();
    expect(options.some((option) => option.id === instructorId)).toBe(true);

    const school = await withSystem((tx) =>
      tx.school.create({
        data: {
          name: `PR1 Instructor School ${unique}`,
          code: `P1I${unique}`,
          liveDeliveryMode: LiveDeliveryMode.PLATFORM_ONLY,
        },
        select: { id: true },
      }),
    );
    schoolIds.push(school.id);
    const course = await withSystem((tx) =>
      tx.course.create({
        data: { title: `PR1 Instructor Course ${unique}` },
        select: { id: true },
      }),
    );
    courseIds.push(course.id);
    await withSystem((tx) =>
      tx.license.create({
        data: {
          schoolId: school.id,
          courseId: course.id,
          seats: 10,
          status: LicenseStatus.ACTIVE,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      }),
    );

    const ownerAuth: AuthContext = { userId: ownerId, globalRole: GlobalRole.PLATFORM_OWNER };
    const asInstructor = await withSystem((tx) =>
      createSessionInTx(
        tx,
        {
          schoolId: school.id,
          courseId: course.id,
          instructorId,
          scheduledAt: new Date(Date.now() + 2 * 3_600_000),
          deliverySource: LiveDeliverySource.PLATFORM,
          deliveryException: false,
          visibleSchoolIds: [],
        },
        ownerAuth,
      ),
    );
    liveSessionIds.push(asInstructor.id);
    expect(asInstructor.instructorId).toBe(instructorId);

    const selfAuth: AuthContext = {
      userId: instructorId,
      globalRole: GlobalRole.PLATFORM_OPERATIONS,
      globalRoles: [GlobalRole.PLATFORM_OPERATIONS, GlobalRole.PLATFORM_INSTRUCTOR],
      schoolId: school.id,
    };
    const selfCreated = await withSystem((tx) =>
      createSessionInTx(
        tx,
        {
          schoolId: school.id,
          courseId: course.id,
          instructorId,
          scheduledAt: new Date(Date.now() + 4 * 3_600_000),
          deliverySource: LiveDeliverySource.PLATFORM,
          deliveryException: false,
          visibleSchoolIds: [],
        },
        selfAuth,
      ),
    );
    liveSessionIds.push(selfCreated.id);
    expect(selfCreated.instructorId).toBe(instructorId);
  });
});
