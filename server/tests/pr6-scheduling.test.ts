import { randomUUID } from 'node:crypto';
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
let courseId: string;
let ownerToken: string;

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

  const course = await withSystem((tx) =>
    tx.course.create({
      data: { title: `PR6 Course ${unique}`, status: CourseStatus.PUBLISHED },
      select: { id: true },
    }),
  );
  courseId = course.id;
  courseIds.push(courseId);

  ownerToken = await login(`pr6-owner-${unique}@test.local`);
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
});
