import { randomUUID } from 'node:crypto';
import {
  AssignmentTarget,
  GlobalRole,
  LicenseStatus,
  LiveDeliverySource,
  MembershipRole,
} from '@prisma/client';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withDb, withSystem } from '../src/db.js';
import { requireAuth } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/error.js';
import { liveDbContext } from '../src/modules/live/live.service.js';
import { scanNotificationWindows } from '../src/modules/notifications/notification.scheduler.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const email = {
  admin: `pr0-admin-${unique}@test.local`,
  tokenA: `pr0-token-a-${unique}@test.local`,
  tokenB: `pr0-token-b-${unique}@test.local`,
  role: `pr0-role-${unique}@test.local`,
};

let schoolId: string;
let otherSchoolId: string;
let classAId: string;
let classBId: string;
let seatClassId: string;
let courseId: string;
let expiredCourseId: string;
let seatCourseId: string;
let expiredLicenseId: string;
let expiredLicenseExpiresAt: string;
let ownSessionId: string;
let foreignSessionId: string;
let categoryId: string;
let webhookEventKey: string;
let adminId: string;
let tokenAId: string;
let tokenBId: string;
let roleUserId: string;
let adminToken: string;
let tokenA: string;
let tokenB: string;
const importedEmails: string[] = [];
const createdUserIds: string[] = [];

const authInspector = express();
authInspector.get('/auth', requireAuth, (req, res) => res.json(req.auth));
authInspector.use(errorHandler);

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const [admin, tokenAUser, tokenBUser, roleUser] = await Promise.all([
      tx.user.create({ data: { email: email.admin, name: 'PR0 Admin', passwordHash: hash } }),
      tx.user.create({ data: { email: email.tokenA, name: 'PR0 Token A', passwordHash: hash } }),
      tx.user.create({ data: { email: email.tokenB, name: 'PR0 Token B', passwordHash: hash } }),
      tx.user.create({
        data: {
          email: email.role,
          name: 'PR0 Role User',
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_INSTRUCTOR,
        },
      }),
    ]);
    adminId = admin.id;
    tokenAId = tokenAUser.id;
    tokenBId = tokenBUser.id;
    roleUserId = roleUser.id;
    createdUserIds.push(adminId, tokenAId, tokenBId, roleUserId);

    const school = await tx.school.create({
      data: { name: `PR0 School ${unique}`, code: `P0${unique}` },
    });
    schoolId = school.id;

    const otherSchool = await tx.school.create({
      data: { name: `PR0 Other School ${unique}`, code: `P0O${unique}` },
    });
    otherSchoolId = otherSchool.id;

    const [classA, classB, seatClass] = await Promise.all([
      tx.classGroup.create({ data: { schoolId, name: `Class A ${unique}` } }),
      tx.classGroup.create({ data: { schoolId, name: `Class B ${unique}` } }),
      tx.classGroup.create({ data: { schoolId, name: `Seat Class ${unique}` } }),
    ]);
    classAId = classA.id;
    classBId = classB.id;
    seatClassId = seatClass.id;

    await tx.schoolMembership.createMany({
      data: [
        { userId: adminId, schoolId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: tokenAId, schoolId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: tokenBId, schoolId, role: MembershipRole.SCHOOL_ADMIN },
      ],
    });

    const [course, expiredCourse, seatCourse] = await Promise.all([
      tx.course.create({ data: { title: `PR0 Course ${unique}`, status: 'PUBLISHED' } }),
      tx.course.create({ data: { title: `PR0 Expired Course ${unique}`, status: 'PUBLISHED' } }),
      tx.course.create({ data: { title: `PR0 Seat Course ${unique}`, status: 'PUBLISHED' } }),
    ]);
    courseId = course.id;
    expiredCourseId = expiredCourse.id;
    seatCourseId = seatCourse.id;

    await tx.license.create({
      data: {
        schoolId,
        courseId,
        seats: 1,
        status: LicenseStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await tx.assignment.create({
      data: { schoolId, courseId, target: AssignmentTarget.CLASS, classGroupId: classAId },
    });
    await tx.license.create({
      data: {
        schoolId,
        courseId: seatCourseId,
        seats: 1,
        status: LicenseStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await tx.assignment.create({
      data: {
        schoolId,
        courseId: seatCourseId,
        target: AssignmentTarget.CLASS,
        classGroupId: seatClassId,
      },
    });
    const expiredLicense = await tx.license.create({
      data: {
        schoolId,
        courseId: expiredCourseId,
        seats: 2,
        status: LicenseStatus.ACTIVE,
        expiresAt: new Date(Date.now() - 86_400_000),
      },
    });
    expiredLicenseId = expiredLicense.id;
    expiredLicenseExpiresAt = expiredLicense.expiresAt.toISOString();

    const category = await tx.courseCategory.create({
      data: { name: `PR0 Category ${unique}` },
    });
    categoryId = category.id;
    webhookEventKey = `pr0-webhook-${unique}`;
    await tx.liveRecordingEvent.create({
      data: { eventKey: webhookEventKey, eventType: 'egress_started', payload: {} },
    });

    // Own session belongs to the caller's school; the foreign session belongs to
    // another school AND another instructor, so no pre-existing RLS policy grants it.
    const ownSession = await tx.liveSession.create({
      data: {
        schoolId,
        courseId,
        instructorId: tokenAId,
        deliverySource: LiveDeliverySource.SCHOOL,
        scheduledAt: new Date(Date.now() + 3_600_000),
        roomName: `pr0-own-${unique}`,
      },
    });
    ownSessionId = ownSession.id;
    const foreignSession = await tx.liveSession.create({
      data: {
        schoolId: otherSchoolId,
        courseId,
        instructorId: roleUserId,
        deliverySource: LiveDeliverySource.SCHOOL,
        scheduledAt: new Date(Date.now() + 3_600_000),
        roomName: `pr0-foreign-${unique}`,
      },
    });
    foreignSessionId = foreignSession.id;
  });

  adminToken = await loginUser(app, email.admin, password);
  tokenA = await loginUser(app, email.tokenA, password);
  tokenB = await loginUser(app, email.tokenB, password);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    const emailsToRemove = [...Object.values(email), ...importedEmails];
    const users = await tx.user.findMany({
      where: { email: { in: emailsToRemove } },
      select: { id: true },
    });
    const userIds = [...new Set([...createdUserIds, ...users.map((user) => user.id)])];
    await tx.notification.deleteMany({ where: { userId: { in: userIds } } });
    await tx.notificationOutbox.deleteMany({ where: { schoolId } });
    await tx.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
    await tx.liveSession.deleteMany({ where: { id: { in: [ownSessionId, foreignSessionId] } } });
    await tx.assignment.deleteMany({ where: { schoolId } });
    await tx.license.deleteMany({ where: { schoolId } });
    await tx.classGroup.deleteMany({ where: { schoolId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.liveRecordingEvent.deleteMany({ where: { eventKey: webhookEventKey } });
    await tx.courseCategory.deleteMany({ where: { id: categoryId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.course.deleteMany({
      where: { id: { in: [courseId, expiredCourseId, seatCourseId] } },
    });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
  });
  await prisma.$disconnect();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('PR-0 security hardening', () => {
  it('re-reads the global role on every request so demotion and promotion are immediate', async () => {
    const { signAccessToken } = await import('../src/utils/jwt.js');
    const staleOwnerToken = signAccessToken({
      userId: roleUserId,
      globalRole: GlobalRole.PLATFORM_OWNER,
    });
    const staleLowToken = signAccessToken({
      userId: roleUserId,
      globalRole: GlobalRole.NONE,
    });

    const stale = await request(authInspector).get('/auth').set(auth(staleOwnerToken));
    expect(stale.status).toBe(200);
    expect(stale.body.globalRole).toBe(GlobalRole.PLATFORM_INSTRUCTOR);

    // Real owner-only route, not just the inspector: a token claiming owner must
    // not grant access while the database role is lower.
    await request(app).get('/api/v1/schools').set(auth(staleOwnerToken)).expect(403);
    await request(app).get('/api/v1/schools').set(auth(staleLowToken)).expect(403);

    await withSystem((tx) =>
      tx.user.update({
        where: { id: roleUserId },
        data: { globalRole: GlobalRole.PLATFORM_OWNER },
      }),
    );
    const promoted = await request(authInspector).get('/auth').set(auth(staleOwnerToken));
    expect(promoted.status).toBe(200);
    expect(promoted.body.globalRole).toBe(GlobalRole.PLATFORM_OWNER);
    // The unchanged low-privilege token gains access only because the DB changed.
    await request(app).get('/api/v1/schools').set(auth(staleLowToken)).expect(200);

    await withSystem((tx) =>
      tx.user.update({
        where: { id: roleUserId },
        data: { globalRole: GlobalRole.PLATFORM_INSTRUCTOR },
      }),
    );
    await request(app).get('/api/v1/schools').set(auth(staleOwnerToken)).expect(403);
  });

  it('requires both NODE_ENV=development and ALIF_DEV_OPEN_LIVE for live relaxation', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALIF_DEV_OPEN_LIVE', 'true');
    const open = await import('../src/env.js');
    expect(open.isDevLiveOpen).toBe(true);

    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'test');
    const gatedByEnv = await import('../src/env.js');
    expect(gatedByEnv.isDevLiveOpen).toBe(false);

    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALIF_DEV_OPEN_LIVE', 'false');
    const gatedByFlag = await import('../src/env.js');
    expect(gatedByFlag.isDevLiveOpen).toBe(false);
  });

  it('never gives non-owners platform DB context from the dev gate', () => {
    expect(
      liveDbContext({
        userId: tokenAId,
        globalRole: GlobalRole.NONE,
        schoolId,
        schoolRole: MembershipRole.SCHOOL_ADMIN,
      }),
    ).toEqual({ userId: tokenAId, schoolId, isPlatform: false });
    expect(
      liveDbContext({ userId: roleUserId, globalRole: GlobalRole.PLATFORM_INSTRUCTOR }),
    ).toEqual({ userId: roleUserId });
  });

  it('cannot bypass tenant isolation even when ALIF_DEV_OPEN_LIVE is explicitly enabled', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALIF_DEV_OPEN_LIVE', 'true');

    // Import a fresh module graph so the live service sees the enabled flag.
    const { liveDbContext: gatedContext } = await import('../src/modules/live/live.service.js');
    const context = gatedContext({
      userId: tokenAId,
      globalRole: GlobalRole.NONE,
      schoolId,
      schoolRole: MembershipRole.SCHOOL_ADMIN,
    });
    expect(context).toEqual({ userId: tokenAId, schoolId, isPlatform: false });

    // getSession() reads the protected row through withDb(liveDbContext(auth))
    // before any app-level relaxation applies. RLS still hides other tenants.
    const own = await withDb(context, (tx) =>
      tx.liveSession.findUnique({ where: { id: ownSessionId } }),
    );
    expect(own?.id).toBe(ownSessionId);
    const foreign = await withDb(context, (tx) =>
      tx.liveSession.findUnique({ where: { id: foreignSessionId } }),
    );
    expect(foreign).toBeNull();
  });

  it('refuses to move a push token from its owning user to another user', async () => {
    const token = `ExpoPushToken[pr0-${unique}]`;
    const register = (bearer: string) =>
      request(app)
        .post('/api/v1/notifications/push/subscribe')
        .set(auth(bearer))
        .send({ platform: 'EXPO', token });

    const first = await register(tokenA);
    expect(first.status).toBe(201);

    const stolen = await register(tokenB);
    expect(stolen.status).toBe(403);
    expect(stolen.body.error.code).toBe('FORBIDDEN');

    const ownerAgain = await register(tokenA);
    expect(ownerAgain.status).toBe(201);
    expect(ownerAgain.body.platform).toBe('EXPO');

    const owner = await withSystem((tx) =>
      tx.pushSubscription.findUniqueOrThrow({ where: { token } }),
    );
    expect(owner.userId).toBe(tokenAId);
  });

  it('transfers a device token to the next account only after the owner revokes it', async () => {
    const token = `ExpoPushToken[pr0-switch-${unique}]`;
    const register = (bearer: string) =>
      request(app)
        .post('/api/v1/notifications/push/subscribe')
        .set(auth(bearer))
        .send({ platform: 'EXPO', token });

    expect((await register(tokenA)).status).toBe(201);
    expect((await register(tokenB)).status).toBe(403);

    const revoked = await request(app)
      .delete('/api/v1/notifications/push/subscribe')
      .set(auth(tokenA))
      .send({ token });
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(true);

    expect((await register(tokenB)).status).toBe(201);
    const owner = await withSystem((tx) =>
      tx.pushSubscription.findUniqueOrThrow({ where: { token } }),
    );
    expect(owner.userId).toBe(tokenBId);
    expect((await register(tokenA)).status).toBe(403);
  });

  it('imports mapped student rows, reports unknown classes, and uses the default class', async () => {
    const firstEmail = `pr0-import-a-${unique}@test.local`;
    const unknownEmail = `pr0-import-unknown-${unique}@test.local`;
    const defaultEmail = `pr0-import-default-${unique}@test.local`;
    importedEmails.push(firstEmail, unknownEmail, defaultEmail);

    const res = await request(app)
      .post(`/api/v1/schools/${schoolId}/members/import`)
      .set(auth(adminToken))
      .send({
        defaultClassId: classBId,
        rows: [
          { line: 2, name: 'طالب, أول', email: firstEmail, className: `Class A ${unique}` },
          { line: 4, name: 'طالب', email: unknownEmail, className: `Class Missing ${unique}` },
          { line: 5, name: 'طالب', email: defaultEmail, className: '' },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: 2, failed: 1 });
    expect(res.body.errors).toEqual([
      { line: 4, reason: 'الصف غير موجود في هذه المدرسة' },
    ]);

    const memberships = await withSystem((tx) =>
      tx.schoolMembership.findMany({
        where: { user: { email: { in: [firstEmail, defaultEmail] } } },
        select: { classGroupId: true, user: { select: { email: true, name: true } } },
      }),
    );
    expect(memberships.find((item) => item.user.email === firstEmail)?.user.name).toBe('طالب, أول');
    const byEmail = new Map(
      memberships.map((membership) => [membership.user.email, membership.classGroupId]),
    );
    expect(byEmail.get(firstEmail)).toBe(classAId);
    expect(byEmail.get(defaultEmail)).toBe(classBId);
    expect(
      await withSystem((tx) => tx.user.count({ where: { email: unknownEmail } })),
    ).toBe(0);

    const duplicateClass = await withSystem((tx) => tx.classGroup.create({
      data: { schoolId, name: `Class A ${unique}`, grade: '2' },
    }));
    try {
      const endpoint = `/api/v1/schools/${schoolId}/members/import`;
      const rows = [
        { line: 2, name: 'طالب, أول', email: firstEmail, className: `Class A ${unique}` },
        { line: 3, name: 'طالب', email: unknownEmail, className: `Class A ${unique}` },
        { line: 4, name: 'طالب', email: unknownEmail.toUpperCase(), className: `Class A ${unique}` },
      ];
      const preview = await request(app).post(`${endpoint}/preview`).set(auth(adminToken)).send({ rows });
      expect(preview.status).toBe(200);
      expect(preview.body).toMatchObject({
        ready: 0,
        classIssues: [{ name: `Class A ${unique}`, ambiguous: true }],
        errors: [{ line: 3 }],
        skipped: [{ line: 2 }, { line: 4 }],
      });
      const resolved = await request(app).post(endpoint).set(auth(adminToken))
        .send({ rows, classChoices: [{ name: `Class A ${unique}`, classId: null }] });
      expect(resolved.status).toBe(200);
      expect(resolved.body).toMatchObject({ created: 1, failed: 0, skipped: [{ line: 2 }, { line: 4 }] });
      const unassigned = await withSystem((tx) => tx.schoolMembership.findFirst({
        where: { schoolId, user: { email: unknownEmail } },
      }));
      expect(unassigned?.classGroupId).toBeNull();
    } finally {
      await withSystem((tx) => tx.classGroup.delete({ where: { id: duplicateClass.id } }));
    }
  });

  it('seat-checks the class resolved from the CSV row', async () => {
    const blockedEmail = `pr0-seat-blocked-${unique}@test.local`;
    const otherClassEmail = `pr0-seat-other-${unique}@test.local`;
    importedEmails.push(blockedEmail, otherClassEmail);

    const blocked = await request(app)
      .post(`/api/v1/schools/${schoolId}/members/import`)
      .set(auth(adminToken))
      .send({ csv: `طالب,${blockedEmail},Class A ${unique}` });
    expect(blocked.status).toBe(200);
    expect(blocked.body).toMatchObject({ created: 0, failed: 1 });

    const otherClass = await request(app)
      .post(`/api/v1/schools/${schoolId}/members/import`)
      .set(auth(adminToken))
      .send({ csv: `طالب,${otherClassEmail},Class B ${unique}` });
    expect(otherClass.status).toBe(200);
    expect(otherClass.body).toMatchObject({ created: 1, failed: 0 });
  });

  it('serializes concurrent CSV imports so a one-seat licence is never exceeded', async () => {
    const firstEmail = `pr0-concurrent-a-${unique}@test.local`;
    const secondEmail = `pr0-concurrent-b-${unique}@test.local`;
    importedEmails.push(firstEmail, secondEmail);

    const importOne = (email: string) =>
      request(app)
        .post(`/api/v1/schools/${schoolId}/members/import`)
        .set(auth(adminToken))
        .send({ csv: `طالب,${email},Seat Class ${unique}` });

    const results = await Promise.all([importOne(firstEmail), importOne(secondEmail)]);
    expect(results.map((result) => result.body)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ created: 1, failed: 0 }),
        expect.objectContaining({ created: 0, failed: 1 }),
      ]),
    );
    expect(
      await withSystem((tx) =>
        tx.schoolMembership.count({ where: { schoolId, classGroupId: seatClassId } }),
      ),
    ).toBe(1);
  });

  it('commits the expiry transition and its retryable notification work together', async () => {
    const dedupeKey = `license:${expiredLicenseId}:EXPIRED:${expiredLicenseExpiresAt}`;
    await scanNotificationWindows();

    const snapshot = await withSystem(async (tx) => {
      const expired = await tx.license.findUniqueOrThrow({ where: { id: expiredLicenseId } });
      const active = await tx.license.findFirst({ where: { schoolId, courseId } });
      const outbox = await tx.notificationOutbox.findMany({ where: { dedupeKey } });
      const notificationCount = await tx.notification.count({ where: { dedupeKey } });
      return { expired, active, outbox, notificationCount };
    });

    expect(snapshot.expired.status).toBe(LicenseStatus.EXPIRED);
    expect(snapshot.active?.status).toBe(LicenseStatus.ACTIVE);
    expect(snapshot.outbox).toHaveLength(1);
    expect(snapshot.outbox[0]).toMatchObject({ schoolId, dedupeKey });
    // The status transition must not be mistaken for successful delivery.
    expect(snapshot.notificationCount).toBe(0);
  });

  it('drains the expiry outbox into the canonical inbox without duplicates on retry', async () => {
    const dedupeKey = `license:${expiredLicenseId}:EXPIRED:${expiredLicenseExpiresAt}`;
    await scanNotificationWindows();

    const first = await withSystem(async (tx) => {
      const notifications = await tx.notification.findMany({
        where: { dedupeKey },
        select: { userId: true },
      });
      const outboxCount = await tx.notificationOutbox.count({ where: { dedupeKey } });
      return { notifications, outboxCount };
    });
    expect(first.notifications).toHaveLength(3);
    expect(first.notifications.map((row) => row.userId).sort()).toEqual(
      [adminId, tokenAId, tokenBId].sort(),
    );
    expect(first.outboxCount).toBe(0);

    await scanNotificationWindows();
    const retriedCount = await withSystem((tx) =>
      tx.notification.count({ where: { dedupeKey } }),
    );
    expect(retriedCount).toBe(3);
  });

  it('does not expire or enqueue a renewed licence whose extension moved the expiry forward', async () => {
    const renewedExpiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await withSystem((tx) =>
      tx.license.update({
        where: { id: expiredLicenseId },
        data: {
          status: LicenseStatus.ACTIVE,
          expiresAt: new Date(renewedExpiresAt),
        },
      }),
    );
    await scanNotificationWindows();

    const snapshot = await withSystem(async (tx) => {
      const renewed = await tx.license.findUniqueOrThrow({ where: { id: expiredLicenseId } });
      const outbox = await tx.notificationOutbox.findMany({
        where: { dedupeKey: `license:${expiredLicenseId}:EXPIRED:${renewedExpiresAt}` },
      });
      return { renewed, outbox };
    });
    expect(snapshot.renewed.status).toBe(LicenseStatus.ACTIVE);
    expect(snapshot.outbox).toHaveLength(0);
  });

  it('exposes school role in DB context and scopes shared catalog and webhook ledger rows', async () => {
    const role = await withDb(
      { userId: tokenAId, schoolId, schoolRole: MembershipRole.SCHOOL_ADMIN },
      (tx) => tx.$queryRaw<Array<{ role: string }>>`SELECT app_current_school_role()::text AS role`,
    );
    expect(role[0]?.role).toBe(MembershipRole.SCHOOL_ADMIN);

    const readable = await withDb({ userId: tokenAId }, (tx) =>
      tx.courseCategory.findMany({ where: { id: categoryId } }),
    );
    expect(readable).toHaveLength(1);

    await expect(
      withDb({ userId: tokenAId }, (tx) =>
        tx.courseCategory.create({ data: { name: `PR0 Forbidden ${unique}` } }),
      ),
    ).rejects.toThrow();

    const hidden = await withDb({ userId: tokenAId }, (tx) =>
      tx.liveRecordingEvent.findMany({ where: { eventKey: webhookEventKey } }),
    );
    expect(hidden).toHaveLength(0);
    const systemRows = await withSystem((tx) =>
      tx.liveRecordingEvent.findMany({ where: { eventKey: webhookEventKey } }),
    );
    expect(systemRows).toHaveLength(1);
  });
});
