import { createHash, randomUUID } from 'node:crypto';
import {
  CourseStatus,
  GlobalRole,
  LiveDeliveryMode,
  type LiveSession,
  NotificationType,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const futureAt = (days: number) => new Date(Date.now() + days * 86_400_000);

function utcAt(days: number, hour: number, minute = 0): Date {
  const day = futureAt(days);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute));
}

const createdUserIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];
const sessionIds: string[] = [];

let ownerId: string;
let instructorId: string;
let schoolId: string;
let sharedSchoolId: string;
let courseId: string;
let ownerToken: string;
let schoolAdminToken: string;

async function createUser(email: string, name: string, roles: GlobalRole[] = []): Promise<string> {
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
  createdUserIds.push(id);
  return id;
}

async function login(email: string): Promise<string> {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

function postSession(token: string, body: Record<string, unknown>) {
  return request(api)
    .post('/api/v1/live/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function sessionBody(scheduledAt: Date, durationMinutes?: number) {
  return {
    schoolId,
    courseId,
    instructorId,
    deliverySource: 'PLATFORM',
    scheduledAt: scheduledAt.toISOString(),
    ...(durationMinutes === undefined ? {} : { durationMinutes }),
  };
}

/** Matches scheduleLockPair('session', id) in live.service.ts, to stage interleavings. */
function holdSessionLock(id: string) {
  const digest = createHash('sha256').update(`session:${id}`).digest();
  const first = digest.readInt32BE(0);
  const second = digest.readInt32BE(4);
  let markAcquired!: () => void;
  let release!: () => void;
  const acquired = new Promise<void>((resolve) => {
    markAcquired = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const done = withSystem(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${first}::int, ${second}::int)`;
    markAcquired();
    await gate;
  });
  return { acquired, release: () => release(), done };
}

function patchSession(token: string, id: string, body: Record<string, unknown>) {
  return request(api)
    .patch(`/api/v1/live/sessions/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body)
    .then((response) => response);
}

function remember(response: request.Response): LiveSession {
  expect(response.status).toBe(201);
  const session = response.body as LiveSession;
  sessionIds.push(session.id);
  return session;
}

const ownerAuth = (): AuthContext => ({
  userId: ownerId,
  globalRole: GlobalRole.PLATFORM_OWNER,
});

beforeAll(async () => {
  ownerId = await createUser(`pr6-owner-${unique}@test.local`, 'PR6 Owner', [
    GlobalRole.PLATFORM_OWNER,
  ]);
  instructorId = await createUser(`pr6-instructor-${unique}@test.local`, 'PR6 Instructor', [
    GlobalRole.PLATFORM_INSTRUCTOR,
  ]);

  const school = await withSystem((tx) =>
    tx.school.create({
      data: {
        name: `PR6 School ${unique}`,
        code: `P6${unique}`,
        liveDeliveryMode: LiveDeliveryMode.PLATFORM_ONLY,
      },
      select: { id: true },
    }),
  );
  schoolId = school.id;
  schoolIds.push(schoolId);

  const shared = await withSystem((tx) =>
    tx.school.create({
      data: {
        name: `PR6 Shared School ${unique}`,
        code: `P6S${unique}`,
        liveDeliveryMode: LiveDeliveryMode.PLATFORM_ONLY,
      },
      select: { id: true },
    }),
  );
  sharedSchoolId = shared.id;
  schoolIds.push(sharedSchoolId);

  const schoolAdminId = await createUser(`pr6-admin-${unique}@test.local`, 'PR6 School Admin');
  await withSystem((tx) =>
    tx.schoolMembership.create({
      data: { userId: schoolAdminId, schoolId, role: 'SCHOOL_ADMIN' },
    }),
  );

  const course = await withSystem((tx) =>
    tx.course.create({
      data: { title: `PR6 Course ${unique}`, status: CourseStatus.PUBLISHED },
      select: { id: true },
    }),
  );
  courseId = course.id;
  courseIds.push(courseId);

  ownerToken = await login(`pr6-owner-${unique}@test.local`);
  schoolAdminToken = await login(`pr6-admin-${unique}@test.local`);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({
      where: {
        OR: [
          { actorId: { in: createdUserIds } },
          { targetId: { in: [...createdUserIds, ...sessionIds] } },
        ],
      },
    });
    await tx.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.liveSession.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-6 scheduling and bulk scheduling', () => {
  it('persists an explicit duration and uses it for conflict detection', async () => {
    const start = utcAt(20, 10);
    const first = remember(
      await postSession(ownerToken, sessionBody(start, 120)),
    );
    expect(first.durationMinutes).toBe(120);

    const overlap = await postSession(ownerToken, sessionBody(utcAt(20, 11), 60));
    expect(overlap.status).toBe(409);

    const backToBack = remember(
      await postSession(ownerToken, sessionBody(utcAt(20, 12), 60)),
    );
    expect(backToBack.durationMinutes).toBe(60);

    const legacyDefault = remember(await postSession(ownerToken, sessionBody(utcAt(20, 14))));
    expect(legacyDefault.durationMinutes).toBe(60);
  });

  it('checks the whole duration against instructor availability', async () => {
    const at = utcAt(25, 9);
    await withSystem((tx) =>
      tx.user.update({
        where: { id: instructorId },
        data: {
          instructorAvailability: [
            { day: at.getUTCDay(), start: '09:00', end: '10:30' },
          ],
        },
      }),
    );

    const tooLong = await postSession(ownerToken, sessionBody(at, 120));
    expect(tooLong.status).toBe(409);

    const withinWindow = remember(await postSession(ownerToken, sessionBody(at, 60)));
    expect(withinWindow.durationMinutes).toBe(60);

    // Restore unrestricted availability for the remaining scheduling cases.
    await withSystem((tx) =>
      tx.user.update({ where: { id: instructorId }, data: { instructorAvailability: [] } }),
    );
  });

  it('reschedules with audit and notification, rejecting conflicting updates', async () => {
    const movedAt = utcAt(30, 12);
    const session = remember(await postSession(ownerToken, sessionBody(movedAt, 60)));

    const patched = await request(api)
      .patch(`/api/v1/live/sessions/${session.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ scheduledAt: utcAt(30, 13).toISOString(), durationMinutes: 90 });
    expect(patched.status).toBe(200);
    expect(patched.body.durationMinutes).toBe(90);

    // A back-to-back neighbour is allowed; moving the first session onto it is not.
    const neighbour = await postSession(ownerToken, sessionBody(utcAt(30, 14, 30), 60));
    expect(neighbour.status).toBe(201);

    const conflictPatch = await request(api)
      .patch(`/api/v1/live/sessions/${session.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ scheduledAt: utcAt(30, 15).toISOString() });
    expect(conflictPatch.status).toBe(409);

    const stored = await withSystem(async (tx) => {
      const [audit, notification] = await Promise.all([
        tx.auditLog.findFirst({
          where: { action: 'LIVE_SESSION_UPDATED', targetId: session.id },
        }),
        tx.notification.findFirst({
          where: { userId: instructorId, type: NotificationType.LIVE_UPDATED },
        }),
      ]);
      return { audit, notification };
    });
    expect(stored.audit?.metadata).toMatchObject({
      to: { durationMinutes: 90 },
    });
    expect(stored.notification).not.toBeNull();
  });

  it('cancels a scheduled session with audit and notification', async () => {
    const session = remember(await postSession(ownerToken, sessionBody(utcAt(35, 10), 60)));

    const cancelled = await request(api)
      .post(`/api/v1/live/sessions/${session.id}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'جدولة خاطئة' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    const started = await request(api)
      .post(`/api/v1/live/sessions/${session.id}/start`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(started.status).toBe(409);

    const stored = await withSystem(async (tx) => {
      const [audit, notification] = await Promise.all([
        tx.auditLog.findFirst({
          where: { action: 'LIVE_SESSION_CANCELLED', targetId: session.id },
        }),
        tx.notification.findFirst({
          where: { userId: instructorId, type: NotificationType.LIVE_CANCELLED },
        }),
      ]);
      return { audit, notification };
    });
    expect(stored.audit?.metadata).toMatchObject({ reason: 'جدولة خاطئة' });
    expect(stored.notification).not.toBeNull();
  });

  it('rolls back a bulk batch with a conflicting row and reports per-row errors', async () => {
    const at = utcAt(40, 9);
    const rows = [
      sessionBody(at, 60),
      sessionBody(utcAt(40, 9, 30), 60),
      sessionBody(utcAt(40, 12), 60),
    ];

    const response = await request(api)
      .post('/api/v1/live/sessions/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessions: rows });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ committed: false, total: 3, succeeded: 0, failed: 1 });
    expect(response.body.results[1].error.code).toBe('CONFLICT');

    const stored = await withSystem(async (tx) => {
      const [count, batchAudit] = await Promise.all([
        tx.liveSession.count({
          where: { schoolId, scheduledAt: { gte: utcAt(40, 8), lt: utcAt(40, 13) } },
        }),
        tx.auditLog.count({ where: { action: 'LIVE_SESSION_BULK_CREATED' } }),
      ]);
      return { count, batchAudit };
    });
    expect(stored.count).toBe(0);
    expect(stored.batchAudit).toBe(0);
  });

  it('commits a valid bulk batch with one batch audit id', async () => {
    const rows = [sessionBody(utcAt(45, 10), 90), sessionBody(utcAt(45, 12), 60)];
    const response = await request(api)
      .post('/api/v1/live/sessions/bulk')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ sessions: rows });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ committed: true, total: 2, succeeded: 2, failed: 0 });
    const ids = (response.body.results as Array<{ id?: string }>).map((row) => row.id);
    expect(ids.every(Boolean)).toBe(true);
    sessionIds.push(...(ids.filter(Boolean) as string[]));

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { action: 'LIVE_SESSION_BULK_CREATED' },
        orderBy: { createdAt: 'desc' },
      }),
    );
    const metadata = audit?.metadata as { batchId?: string; sessionIds?: string[] } | undefined;
    expect(metadata?.batchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(metadata?.sessionIds).toEqual(ids);
  });

  it('preserves owner-configured sharing when a school admin reschedules', async () => {
    const session = remember(
      await postSession(ownerToken, {
        ...sessionBody(utcAt(60, 9), 60),
        visibleSchoolIds: [sharedSchoolId],
      }),
    );
    expect(session.visibleSchoolIds).toEqual([sharedSchoolId]);

    const timePatch = await patchSession(schoolAdminToken, session.id, {
      scheduledAt: utcAt(60, 10).toISOString(),
    });
    expect(timePatch.status).toBe(200);
    const durationPatch = await patchSession(schoolAdminToken, session.id, { durationMinutes: 90 });
    expect(durationPatch.status).toBe(200);

    const stored = await withSystem((tx) =>
      tx.liveSession.findUniqueOrThrow({ where: { id: session.id } }),
    );
    expect(stored.visibleSchoolIds).toEqual([sharedSchoolId]);
    expect(stored.durationMinutes).toBe(90);
    expect(stored.scheduledAt.toISOString()).toBe(utcAt(60, 10).toISOString());

    // Actually changing visibility is still reserved for the platform owner.
    const sharingPatch = await patchSession(schoolAdminToken, session.id, { visibleSchoolIds: [] });
    expect(sharingPatch.status).toBe(403);
  });

  it('serializes concurrent patches so neither field is lost', async () => {
    const session = remember(await postSession(ownerToken, sessionBody(utcAt(65, 9), 60)));
    const blocker = holdSessionLock(session.id);
    await blocker.acquired;

    try {
      const durationPatch = patchSession(ownerToken, session.id, { durationMinutes: 90 });
      const timePatch = patchSession(ownerToken, session.id, {
        scheduledAt: utcAt(65, 10).toISOString(),
      });
      // Give both requests time to queue on the session lock before releasing it.
      await new Promise((resolve) => setTimeout(resolve, 200));
      blocker.release();
      await blocker.done;
      const [durationResponse, timeResponse] = await Promise.all([durationPatch, timePatch]);
      expect(durationResponse.status).toBe(200);
      expect(timeResponse.status).toBe(200);
    } finally {
      blocker.release();
      await blocker.done;
    }

    const stored = await withSystem((tx) =>
      tx.liveSession.findUniqueOrThrow({ where: { id: session.id } }),
    );
    expect(stored.durationMinutes).toBe(90);
    expect(stored.scheduledAt.toISOString()).toBe(utcAt(65, 10).toISOString());
  });

  it('never lets cancellation and start both succeed', async () => {
    const session = remember(await postSession(ownerToken, sessionBody(utcAt(70, 9), 60)));
    const blocker = holdSessionLock(session.id);
    await blocker.acquired;

    try {
      const cancel = request(api)
        .post(`/api/v1/live/sessions/${session.id}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({})
        .then((response) => response);
      const start = request(api)
        .post(`/api/v1/live/sessions/${session.id}/start`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .then((response) => response);
      await new Promise((resolve) => setTimeout(resolve, 200));
      blocker.release();
      await blocker.done;
      const [cancelResponse, startResponse] = await Promise.all([cancel, start]);
      expect([cancelResponse.status, startResponse.status].sort()).toEqual([200, 409]);
    } finally {
      blocker.release();
      await blocker.done;
    }

    const stored = await withSystem(async (tx) => {
      const [row, audits] = await Promise.all([
        tx.liveSession.findUniqueOrThrow({ where: { id: session.id } }),
        tx.auditLog.findMany({
          where: {
            targetId: session.id,
            action: { in: ['LIVE_SESSION_CANCELLED', 'LIVE_SESSION_STARTED'] },
          },
          select: { action: true },
        }),
      ]);
      return { status: row.status, actions: audits.map((audit) => audit.action) };
    });
    expect(stored.actions).toHaveLength(1);
    expect(stored.status).toBe(
      stored.actions[0] === 'LIVE_SESSION_CANCELLED' ? 'CANCELLED' : 'LIVE',
    );
  });
});
