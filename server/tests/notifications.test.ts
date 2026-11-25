import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { realtime } from '../src/modules/realtime/realtime.js';
import { notifyUsers } from '../src/modules/notifications/notification.service.js';
import { scanNotificationWindows } from '../src/modules/notifications/notification.scheduler.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const emails = {
  adminA: `notify-a-${unique}@test.local`,
  adminB: `notify-b-${unique}@test.local`,
};

let schoolId: string;
let userAId: string;
let userBId: string;
let tokenA: string;
let tokenB: string;
let notificationA1: string;
let notificationA2: string;
let notificationB: string;
let courseId: string;
const liveSessionIds: string[] = [];
let wsServer: Server | null = null;

type SocketFrame = {
  id?: string;
  type?: string;
  data?: Record<string, unknown> & { title?: string; id?: string; readAt?: string | null };
  createdAt?: string;
};

function waitForOpen(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
}

function waitForClose(socket: WebSocket): Promise<number> {
  return new Promise((resolve) => {
    socket.once('close', (code) => resolve(code));
  });
}

function waitForFrame(
  socket: WebSocket,
  matches: (frame: SocketFrame) => boolean,
): Promise<SocketFrame> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error('Timed out waiting for WebSocket frame'));
    }, 5000);
    function onMessage(raw: WebSocket.RawData) {
      let frame: SocketFrame;
      try {
        frame = JSON.parse(String(raw)) as SocketFrame;
      } catch {
        return;
      }
      if (!matches(frame)) return;
      clearTimeout(timeout);
      socket.off('message', onMessage);
      resolve(frame);
    }
    socket.on('message', onMessage);
  });
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const [adminA, adminB] = await Promise.all([
      tx.user.create({ data: { email: emails.adminA, name: `Notify A ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.adminB, name: `Notify B ${unique}`, passwordHash: hash } }),
    ]);
    userAId = adminA.id;
    userBId = adminB.id;

    const school = await tx.school.create({ data: { name: `Notify School ${unique}`, code: `N${unique}` } });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: userAId, schoolId, role: 'SCHOOL_ADMIN' },
        { userId: userBId, schoolId, role: 'SCHOOL_ADMIN' },
      ],
    });

    const [a1, a2, b] = await Promise.all([
      tx.notification.create({
        data: {
          userId: userAId,
          schoolId,
          type: 'LIVE_SCHEDULED',
          category: 'LIVE',
          title: `A1 ${unique}`,
          body: 'إشعار اختبار أول',
          dedupeKey: `notify:${unique}:a1`,
          createdAt: new Date(Date.now() - 3 * 60 * 1000),
        },
      }),
      tx.notification.create({
        data: {
          userId: userAId,
          schoolId,
          type: 'ASSIGNMENT_CREATED',
          category: 'LEARNING',
          title: `A2 ${unique}`,
          body: 'إشعار اختبار ثانٍ',
          dedupeKey: `notify:${unique}:a2`,
          createdAt: new Date(Date.now() - 2 * 60 * 1000),
        },
      }),
      tx.notification.create({
        data: {
          userId: userBId,
          schoolId,
          type: 'INVOICE_ISSUED',
          category: 'BILLING',
          title: `B ${unique}`,
          body: 'إشعار مستخدم آخر',
          dedupeKey: `notify:${unique}:b`,
        },
      }),
    ]);
    notificationA1 = a1.id;
    notificationA2 = a2.id;
    notificationB = b.id;

    const course = await tx.course.create({
      data: { title: `Notify Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
  });

  tokenA = await loginUser(app, emails.adminA, password);
  tokenB = await loginUser(app, emails.adminB, password);
});

afterAll(async () => {
  if (wsServer) {
    realtime.close();
    await new Promise<void>((resolve) => wsServer!.close(() => resolve()));
  }
  await withSystem(async (tx) => {
    await tx.notification.deleteMany({ where: { userId: { in: [userAId, userBId] } } });
    await tx.pushSubscription.deleteMany({ where: { userId: { in: [userAId, userBId] } } });
    await tx.liveSession.deleteMany({ where: { id: { in: liveSessionIds } } });
    await tx.course.deleteMany({ where: { id: courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: [userAId, userBId] } } });
    await tx.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
    await tx.school.deleteMany({ where: { id: schoolId } });
  });
  await prisma.$disconnect();
});

describe('notification REST API and RLS', () => {
  it('requires authentication and validates pagination', async () => {
    await request(app).get('/api/v1/notifications').expect(401);
    await request(app).get('/api/v1/notifications?limit=101').set(auth(tokenA)).expect(400);
    await request(app).patch('/api/v1/notifications/not-a-uuid/read').set(auth(tokenA)).expect(400);
  });

  it('lists only the caller’s notifications', async () => {
    const response = await request(app)
      .get('/api/v1/notifications?limit=50')
      .set(auth(tokenA))
      .expect(200);
    const ids = (response.body.items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([notificationA1, notificationA2]));
    expect(ids).not.toContain(notificationB);
  });

  it('hides another user’s rows from read and delete behind RLS', async () => {
    await request(app).patch(`/api/v1/notifications/${notificationB}/read`).set(auth(tokenA)).expect(404);
    const response = await request(app)
      .delete(`/api/v1/notifications/${notificationB}`)
      .set(auth(tokenA))
      .expect(200);
    expect(response.body.deleted).toBe(false);

    const stillThere = await withSystem((tx) =>
      tx.notification.findUnique({ where: { id: notificationB }, select: { id: true } }),
    );
    expect(stillThere?.id).toBe(notificationB);
  });

  it('counts, filters, marks read and deletes only owned rows', async () => {
    const count = await request(app).get('/api/v1/notifications/unread-count').set(auth(tokenA)).expect(200);
    expect(count.body.count).toBe(2);

    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const catchup = await request(app)
      .get(`/api/v1/notifications/since?after=${encodeURIComponent(since)}`)
      .set(auth(tokenA))
      .expect(200);
    const sinceIds = (catchup.body.items as Array<{ id: string }>).map((item) => item.id);
    expect(sinceIds).toEqual(expect.arrayContaining([notificationA1, notificationA2]));

    const read = await request(app)
      .patch(`/api/v1/notifications/${notificationA1}/read`)
      .set(auth(tokenA))
      .expect(200);
    expect(read.body.readAt).toBeTruthy();

    const unread = await request(app)
      .get('/api/v1/notifications?unreadOnly=true')
      .set(auth(tokenA))
      .expect(200);
    const unreadIds = (unread.body.items as Array<{ id: string }>).map((item) => item.id);
    expect(unreadIds).toContain(notificationA2);
    expect(unreadIds).not.toContain(notificationA1);

    const afterCount = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set(auth(tokenA))
      .expect(200);
    expect(afterCount.body.count).toBe(1);

    const all = await request(app).post('/api/v1/notifications/read-all').set(auth(tokenA)).expect(200);
    expect(all.body.updated).toBeGreaterThanOrEqual(1);
    const zero = await request(app).get('/api/v1/notifications/unread-count').set(auth(tokenA)).expect(200);
    expect(zero.body.count).toBe(0);

    const deleted = await request(app)
      .delete(`/api/v1/notifications/${notificationA1}`)
      .set(auth(tokenA))
      .expect(200);
    expect(deleted.body.deleted).toBe(true);
  });
});

describe('push subscriptions', () => {
  it('exposes web push config safely', async () => {
    const response = await request(app)
      .get('/api/v1/notifications/push/web-config')
      .set(auth(tokenA))
      .expect(200);
    expect(typeof response.body.enabled).toBe('boolean');
    expect(response.body.enabled).toBe(Boolean(response.body.publicKey));
  });

  it('validates platform-specific subscription tokens', async () => {
    await request(app)
      .post('/api/v1/notifications/push/subscribe')
      .set(auth(tokenA))
      .send({ platform: 'WEB', token: 'https://example.invalid/push' })
      .expect(400);
    await request(app)
      .post('/api/v1/notifications/push/subscribe')
      .set(auth(tokenA))
      .send({ platform: 'EXPO', token: 'short' })
      .expect(400);
  });

  it('registers and revokes an Expo token without exposing it to other users', async () => {
    const token = `ExpoPushToken[test-${unique}]`;
    const created = await request(app)
      .post('/api/v1/notifications/push/subscribe')
      .set(auth(tokenA))
      .send({ platform: 'EXPO', token })
      .expect(201);
    expect(created.body.platform).toBe('EXPO');

    const foreignRevoke = await request(app)
      .delete('/api/v1/notifications/push/subscribe')
      .set(auth(tokenB))
      .send({ token })
      .expect(200);
    expect(foreignRevoke.body.revoked).toBe(false);

    const revoke = await request(app)
      .delete('/api/v1/notifications/push/subscribe')
      .set(auth(tokenA))
      .send({ token })
      .expect(200);
    expect(revoke.body.revoked).toBe(true);
  });
});

describe('notification fanout and scheduler', () => {
  it('dedupes stable notification keys', async () => {
    const dedupeKey = `notify:${unique}:dedupe`;
    const input = {
      type: 'SECURITY_CHANGED' as const,
      category: 'ACCOUNT' as const,
      title: `Dedupe ${unique}`,
      body: 'تنبيه أمني للاختبار',
      dedupeKey,
      payload: { route: { tab: 'overview' }, probe: 'no-secret' },
    };
    const first = await notifyUsers([userAId], input);
    const second = await notifyUsers([userAId], input);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);

    const rows = await withSystem((tx) =>
      tx.notification.findMany({ where: { userId: userAId, dedupeKey }, select: { payload: true } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload).toMatchObject({ route: { tab: 'overview' } });
  });

  it('notifies only sessions inside the starting window and never duplicates them', async () => {
    const scheduledAt = new Date(Date.now() + 5 * 60 * 1000);
    const farAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const [soon, far] = await withSystem(async (tx) => {
      const soon = await tx.liveSession.create({
        data: {
          schoolId,
          courseId,
          instructorId: userAId,
          deliverySource: 'SCHOOL',
          scheduledAt,
          agoraChannel: `notify-soon-${unique}`,
        },
      });
      const far = await tx.liveSession.create({
        data: {
          schoolId,
          courseId,
          instructorId: userAId,
          deliverySource: 'SCHOOL',
          scheduledAt: farAt,
          agoraChannel: `notify-far-${unique}`,
        },
      });
      return [soon, far];
    });
    liveSessionIds.push(soon.id, far.id);

    const soonKey = `live:${soon.id}:starting:${scheduledAt.toISOString()}`;
    const farKey = `live:${far.id}:starting:${farAt.toISOString()}`;
    const countKey = (dedupeKey: string) =>
      withSystem((tx) => tx.notification.count({ where: { userId: userAId, dedupeKey } }));

    await scanNotificationWindows();
    expect(await countKey(soonKey)).toBe(1);
    expect(await countKey(farKey)).toBe(0);

    await scanNotificationWindows();
    expect(await countKey(soonKey)).toBe(1);
  });

  it('authenticates the shared socket and delivers a notification envelope', async () => {
    wsServer = createServer(createApp());
    await new Promise<void>((resolve) => wsServer!.listen(0, '127.0.0.1', resolve));
    realtime.attach(wsServer);
    const { port } = wsServer.address() as AddressInfo;
    const url = `ws://127.0.0.1:${port}/ws`;

    const invalidSocket = new WebSocket(url);
    await waitForOpen(invalidSocket);
    const rejected = waitForClose(invalidSocket);
    invalidSocket.send(JSON.stringify({ type: 'auth', token: 'invalid-token' }));
    expect(await rejected).toBe(4001);

    const socket = new WebSocket(url);
    await waitForOpen(socket);
    const authenticated = waitForFrame(socket, (frame) => frame.type === 'auth:ok');
    socket.send(JSON.stringify({ type: 'auth', token: tokenA }));
    const authFrame = await authenticated;
    expect(authFrame.data?.userId).toBe(userAId);

    const delivered = waitForFrame(
      socket,
      (frame) => frame.type === 'notification:new' && frame.data?.title === `Socket ${unique}`,
    );
    await notifyUsers([userAId], {
      type: 'MESSAGE_NEW',
      category: 'MESSAGE',
      title: `Socket ${unique}`,
      body: 'تحديث فوري للاختبار',
      dedupeKey: `notify:${unique}:socket`,
      payload: { route: { tab: 'overview' } },
    });
    const event = await delivered;
    expect(event.id).toBeTruthy();
    expect(event.createdAt).toBeTruthy();
    expect(event.data?.payload).toMatchObject({ route: { tab: 'overview' } });

    socket.close();
    await waitForClose(socket);
  });
});
