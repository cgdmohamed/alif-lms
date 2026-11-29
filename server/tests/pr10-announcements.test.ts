import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { scanNotificationWindows } from '../src/modules/notifications/notification.scheduler.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const emails = {
  owner: `announce-owner-${unique}@test.local`,
  adminA: `announce-admin-a-${unique}@test.local`,
  adminB: `announce-admin-b-${unique}@test.local`,
  teacher: `announce-teacher-${unique}@test.local`,
  student: `announce-student-${unique}@test.local`,
};

let schoolA: string;
let schoolB: string;
let ownerId: string;
let adminAId: string;
let adminBId: string;
let teacherId: string;
let studentId: string;
let classId: string;
let courseRunId: string;
let ownerToken: string;
let adminAToken: string;
let adminBToken: string;
let teacherToken: string;
let studentToken: string;

type AnnouncementPayload = {
  title: string;
  body: string;
  audience: string;
  schoolId?: string;
  platformRole?: string;
  schoolRole?: string;
  classGroupId?: string;
  courseRunId?: string;
  scheduledAt?: string;
};

const schoolPayload = (overrides: Partial<AnnouncementPayload> = {}): AnnouncementPayload => ({
  title: `إعلان ${unique}`,
  body: 'نص الإعلان التجريبي',
  audience: 'SCHOOL_ALL',
  schoolId: schoolA,
  ...overrides,
});

function postAnnouncement(token: string, payload: AnnouncementPayload) {
  return request(app).post('/api/v1/announcements').set(auth(token)).send(payload);
}

async function receiptsFor(id: string) {
  return withSystem((tx) =>
    tx.notification.findMany({
      where: { announcementId: id },
      select: { id: true, userId: true, dedupeKey: true, schoolId: true },
    }),
  );
}

async function forceDue(id: string) {
  await withSystem((tx) =>
    tx.announcement.update({
      where: { id },
      data: { scheduledAt: new Date(Date.now() - 1000) },
    }),
  );
}

async function setStatus(id: string, status: 'SENDING' | 'SENT') {
  await withSystem((tx) => tx.announcement.update({ where: { id }, data: { status } }));
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const [owner, adminA, adminB, teacher, student] = await Promise.all([
      tx.user.create({
        data: {
          email: emails.owner,
          name: `Announce Owner ${unique}`,
          passwordHash: hash,
          globalRole: 'PLATFORM_OWNER',
        },
      }),
      tx.user.create({ data: { email: emails.adminA, name: `Admin A ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.adminB, name: `Admin B ${unique}`, passwordHash: hash } }),
      tx.user.create({
        data: { email: emails.teacher, name: `Teacher ${unique}`, passwordHash: hash },
      }),
      tx.user.create({
        data: { email: emails.student, name: `Student ${unique}`, passwordHash: hash },
      }),
    ]);
    ownerId = owner.id;
    adminAId = adminA.id;
    adminBId = adminB.id;
    teacherId = teacher.id;
    studentId = student.id;

    const [first, second] = await Promise.all([
      tx.school.create({ data: { name: `Announce A ${unique}`, code: `AA${unique}` } }),
      tx.school.create({ data: { name: `Announce B ${unique}`, code: `AB${unique}` } }),
    ]);
    schoolA = first.id;
    schoolB = second.id;

    const group = await tx.classGroup.create({
      data: { schoolId: schoolA, name: `Announce Class ${unique}` },
    });
    classId = group.id;

    await tx.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolA, role: 'SCHOOL_ADMIN' },
        { userId: adminBId, schoolId: schoolB, role: 'SCHOOL_ADMIN' },
        { userId: teacherId, schoolId: schoolA, role: 'SCHOOL_TEACHER' },
        {
          userId: studentId,
          schoolId: schoolA,
          role: 'STUDENT',
          classGroupId: classId,
        },
      ],
    });

    const course = await tx.course.create({
      data: { title: `Announce Course ${unique}`, status: 'PUBLISHED' },
    });
    const run = await tx.courseRun.create({
      data: {
        schoolId: schoolA,
        courseId: course.id,
        name: `Announce Run ${unique}`,
        status: 'ACTIVE',
        leadInstructorId: teacherId,
      },
    });
    courseRunId = run.id;
    await tx.courseRunMember.create({
      data: { schoolId: schoolA, courseRunId: run.id, studentId },
    });
  });

  [ownerToken, adminAToken, adminBToken, teacherToken, studentToken] = await Promise.all([
    loginUser(app, emails.owner, password),
    loginUser(app, emails.adminA, password),
    loginUser(app, emails.adminB, password),
    loginUser(app, emails.teacher, password),
    loginUser(app, emails.student, password),
  ]);
});

afterAll(async () => {
  const userIds = [ownerId, adminAId, adminBId, teacherId, studentId];
  await withSystem(async (tx) => {
    await tx.notification.deleteMany({ where: { userId: { in: userIds } } });
    await tx.announcement.deleteMany({ where: { authorId: { in: userIds } } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.courseRunMember.deleteMany({ where: { courseRunId } });
    await tx.courseRun.deleteMany({ where: { id: courseRunId } });
    await tx.course.deleteMany({ where: { title: `Announce Course ${unique}` } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.classGroup.deleteMany({ where: { id: classId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolA, schoolB] } } });
  });
  await prisma.$disconnect();
});

describe('PR-10 targeted announcements', () => {
  it('requires auth and limits the API to owner or school admin', async () => {
    await request(app).get('/api/v1/announcements').expect(401);
    await request(app)
      .get('/api/v1/announcements')
      .set(auth(teacherToken))
      .expect(403);
    await request(app)
      .get('/api/v1/announcements')
      .set(auth(studentToken))
      .expect(403);
    await postAnnouncement(adminAToken, { ...schoolPayload(), title: '' }).expect(400);
  });

  it('previews audiences with tenant isolation', async () => {
    const own = await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(adminAToken))
      .send({ audience: 'SCHOOL_ROLE', schoolId: schoolA, schoolRole: 'STUDENT' })
      .expect(200);
    expect(own.body.count).toBe(1);
    expect(own.body.sample[0].name).toContain('Student');

    await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(adminAToken))
      .send({ audience: 'SCHOOL_ALL', schoolId: schoolB })
      .expect(403);
    await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(adminAToken))
      .send({ audience: 'PLATFORM_ROLE', platformRole: 'PLATFORM_OWNER' })
      .expect(403);

    const platform = await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(ownerToken))
      .send({ audience: 'PLATFORM_ROLE', platformRole: 'PLATFORM_OWNER' })
      .expect(200);
    expect(platform.body.count).toBeGreaterThanOrEqual(1);
  });

  it('sends immediately with receipts, read stats and immutable history', async () => {
    const created = await postAnnouncement(
      adminAToken,
      schoolPayload({ audience: 'SCHOOL_ROLE', schoolRole: 'STUDENT' }),
    ).expect(201);
    expect(created.body.status).toBe('SENT');
    expect(created.body.stats.delivered).toBe(1);
    expect(created.body.authorName).toContain('Admin A');

    const rows = await receiptsFor(created.body.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(studentId);
    expect(rows[0].dedupeKey).toBe(`announcement:${created.body.id}`);

    const inbox = await request(app)
      .get('/api/v1/notifications')
      .set(auth(studentToken))
      .expect(200);
    const receipt = inbox.body.items.find(
      (item: { announcementId?: string }) => item.announcementId === created.body.id,
    );
    expect(receipt?.payload.announcementId).toBe(created.body.id);

    await request(app)
      .patch(`/api/v1/notifications/${receipt.id}/read`)
      .set(auth(studentToken))
      .expect(200);
    const detail = await request(app)
      .get(`/api/v1/announcements/${created.body.id}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(detail.body.stats.read).toBe(1);
    expect(detail.body.stats.readRate).toBe(100);

    await request(app)
      .patch(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .send(schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }))
      .expect(409);
    await request(app)
      .delete(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .expect(409);
  });

  it('sends scheduled announcements through the scheduler exactly once', async () => {
    const created = await postAnnouncement(
      ownerToken,
      schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }),
    ).expect(201);
    expect(created.body.status).toBe('SCHEDULED');
    expect(await receiptsFor(created.body.id)).toHaveLength(0);

    const edited = await request(app)
      .patch(`/api/v1/announcements/${created.body.id}`)
      .set(auth(ownerToken))
      .send(
        schoolPayload({
          title: `مجدول معدل ${unique}`,
          scheduledAt: new Date(Date.now() + 180_000).toISOString(),
        }),
      )
      .expect(200);
    expect(edited.body.title).toBe(`مجدول معدل ${unique}`);

    await forceDue(created.body.id);
    await scanNotificationWindows();
    const first = await receiptsFor(created.body.id);
    expect(first.length).toBeGreaterThanOrEqual(1);

    await scanNotificationWindows();
    expect(await receiptsFor(created.body.id)).toHaveLength(first.length);
    const detail = await request(app)
      .get(`/api/v1/announcements/${created.body.id}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(detail.body.status).toBe('SENT');
  });

  it('cancels before send and keeps the cancelled record deletable', async () => {
    const created = await postAnnouncement(
      adminAToken,
      schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }),
    ).expect(201);
    const cancelled = await request(app)
      .post(`/api/v1/announcements/${created.body.id}/cancel`)
      .set(auth(adminAToken))
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    await forceDue(created.body.id);
    await scanNotificationWindows();
    expect(await receiptsFor(created.body.id)).toHaveLength(0);

    await request(app)
      .patch(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .send(
        schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }),
      )
      .expect(409);
    await request(app)
      .delete(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .expect(204);
  });

  it('targets class groups and frozen course-run members', async () => {
    const classPreview = await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(adminAToken))
      .send({ audience: 'CLASS_GROUP', schoolId: schoolA, classGroupId: classId })
      .expect(200);
    expect(classPreview.body.count).toBe(1);

    const classAnnouncement = await postAnnouncement(
      adminAToken,
      schoolPayload({ audience: 'CLASS_GROUP', classGroupId: classId }),
    ).expect(201);
    expect(classAnnouncement.body.stats.delivered).toBe(1);

    const classRows = await receiptsFor(classAnnouncement.body.id);
    expect(classRows.map((row) => row.userId)).toEqual([studentId]);

    const runPreview = await request(app)
      .post('/api/v1/announcements/preview')
      .set(auth(adminAToken))
      .send({ audience: 'COURSE_RUN', schoolId: schoolA, courseRunId })
      .expect(200);
    expect(runPreview.body.count).toBe(1);

    const runAnnouncement = await postAnnouncement(
      adminAToken,
      schoolPayload({ audience: 'COURSE_RUN', courseRunId }),
    ).expect(201);
    const runRows = await receiptsFor(runAnnouncement.body.id);
    expect(runRows.map((row) => row.userId)).toEqual([studentId]);
  });

  it('scopes history to the caller school and cross-school audiences', async () => {
    await postAnnouncement(
      adminBToken,
      schoolPayload({ schoolId: schoolB, title: `School B ${unique}` }),
    ).expect(201);

    const adminAHistory = await request(app)
      .get(`/api/v1/announcements?schoolId=${schoolB}`)
      .set(auth(adminAToken))
      .expect(200);
    // A cross-school filter is ignored for school admins, never broadened.
    expect(adminAHistory.body.items.length).toBeGreaterThan(0);
    expect(
      adminAHistory.body.items.every(
        (item: { schoolId: string | null }) => item.schoolId === schoolA,
      ),
    ).toBe(true);

    const adminBHistory = await request(app)
      .get('/api/v1/announcements')
      .set(auth(adminBToken))
      .expect(200);
    expect(adminBHistory.body.items).toHaveLength(1);
    expect(adminBHistory.body.items[0].schoolId).toBe(schoolB);

    const ownerHistory = await request(app)
      .get(`/api/v1/announcements?schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(ownerHistory.body.items.length).toBeGreaterThan(0);
  });

  it('clears stale audience fields when a scheduled announcement becomes platform-wide', async () => {
    const created = await postAnnouncement(
      ownerToken,
      schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }),
    ).expect(201);

    const updated = await request(app)
      .patch(`/api/v1/announcements/${created.body.id}`)
      .set(auth(ownerToken))
      .send({
        title: `بث عام ${unique}`,
        body: 'إعلان عام لكل المنصة',
        audience: 'PLATFORM_ALL',
        scheduledAt: new Date(Date.now() + 180_000).toISOString(),
      })
      .expect(200);
    expect(updated.body.audience).toBe('PLATFORM_ALL');
    expect(updated.body.schoolId).toBeNull();
    expect(updated.body.classGroupId).toBeNull();
    expect(updated.body.courseRunId).toBeNull();

    await request(app)
      .get(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .expect(403);
    await request(app)
      .post(`/api/v1/announcements/${created.body.id}/cancel`)
      .set(auth(adminAToken))
      .expect(403);

    await forceDue(created.body.id);
    await scanNotificationWindows();
    const rows = await receiptsFor(created.body.id);
    const fixtureIds = new Set([ownerId, adminAId, adminBId, teacherId, studentId]);
    const fixtureReceipts = rows.filter((row) => fixtureIds.has(row.userId));
    expect(fixtureReceipts.length).toBeGreaterThan(0);
    expect(fixtureReceipts.every((row) => row.schoolId === null)).toBe(true);
  });

  it('guards scheduled-only writes with a conditional status predicate', async () => {
    const created = await postAnnouncement(
      adminAToken,
      schoolPayload({ scheduledAt: new Date(Date.now() + 120_000).toISOString() }),
    ).expect(201);
    await setStatus(created.body.id, 'SENDING');

    await request(app)
      .patch(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .send(
        schoolPayload({
          title: `تعديل متأخر ${unique}`,
          scheduledAt: new Date(Date.now() + 180_000).toISOString(),
        }),
      )
      .expect(409);
    await request(app)
      .delete(`/api/v1/announcements/${created.body.id}`)
      .set(auth(adminAToken))
      .expect(409);

    const still = await request(app)
      .get(`/api/v1/announcements/${created.body.id}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(still.body.status).toBe('SENDING');
  });

  it('serves the full message only to recipients with a notification receipt', async () => {
    const fullBody = `سطر أول\nسطر ثانٍ\nسطر ثالث ${unique}`;
    const created = await postAnnouncement(
      adminAToken,
      schoolPayload({ title: `رسالة كاملة ${unique}`, body: fullBody }),
    ).expect(201);

    const message = await request(app)
      .get(`/api/v1/announcements/${created.body.id}/message`)
      .set(auth(studentToken))
      .expect(200);
    expect(message.body.title).toBe(`رسالة كاملة ${unique}`);
    expect(message.body.body).toBe(fullBody);
    expect(message.body.sentAt).not.toBeNull();

    await request(app)
      .get(`/api/v1/announcements/${created.body.id}/message`)
      .expect(401);
    await request(app)
      .get(`/api/v1/announcements/${created.body.id}/message`)
      .set(auth(adminBToken))
      .expect(404);
    await request(app)
      .get(`/api/v1/announcements/${created.body.id}/message`)
      .set(auth(ownerToken))
      .expect(404);
  });
});
