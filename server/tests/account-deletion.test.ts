import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LessonKind, MembershipRole, MembershipStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { ensureDirectSchool } from '../src/modules/individuals/direct-school.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { purgeDueAccounts } from '../src/modules/privacy/account-deletion.service.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const fileKey = `erase-${randomUUID()}.png`;
const filePath = path.join(mediaDirPath, fileKey);
const app = createApp();
const password = 'Password123!';
const email = (name: string) => `erase-${name}-${unique}@test.local`;
const users: Record<string, string> = {};
const members: Record<string, string> = {};
let schoolId: string;
let otherSchoolId: string;
let lessonId: string;
let courseId: string;
let customerId: string;
let learnerId: string;
let orderId: string;

const days = (count: number) => new Date(Date.now() + count * 86_400_000);

beforeAll(async () => {
  // A directory where the upload should be, so deleting it fails like a real storage error.
  await mkdir(filePath, { recursive: true });
  await withSystem(async (tx) => {
    await ensureDirectSchool(tx);
    const passwordHash = await hashPassword(password);
    schoolId = (await tx.school.create({ data: { name: 'Erasure', code: `ER${unique}` } })).id;
    otherSchoolId = (await tx.school.create({ data: { name: 'Elsewhere', code: `EW${unique}` } })).id;
    for (const [name, role] of [
      ['admin', MembershipRole.SCHOOL_ADMIN],
      ['student', MembershipRole.STUDENT],
      ['returning', MembershipRole.STUDENT],
      ['shared', MembershipRole.SCHOOL_TEACHER],
    ] as const) {
      const user = await tx.user.create({ data: { email: email(name), name, passwordHash } });
      users[name] = user.id;
      members[name] = (await tx.schoolMembership.create({ data: { userId: user.id, schoolId, role } })).id;
    }
    await tx.schoolMembership.create({
      data: { userId: users.shared, schoolId: otherSchoolId, role: MembershipRole.SCHOOL_TEACHER },
    });

    const course = await tx.course.create({
      data: {
        title: `Erasure ${unique}`,
        status: 'PUBLISHED',
        modules: { create: { title: 'M', order: 0, lessons: { create: { title: 'L', order: 0, kind: LessonKind.ASSIGNMENT } } } },
      },
      include: { modules: { include: { lessons: true } } },
    });
    courseId = course.id;
    lessonId = course.modules[0].lessons[0].id;
    await tx.submission.create({
      data: { schoolId, lessonId, studentId: users.student, text: 'my own words', fileKey, fileName: 'me.png', points: 7, status: 'GRADED' },
    });

    const customer = await tx.directCustomer.create({
      data: { email: email('buyer'), name: 'Buyer Name', phone: '+966500000000', passwordHash, emailVerifiedAt: new Date() },
    });
    customerId = customer.id;
    learnerId = (await tx.learnerProfile.create({ data: { ownerId: customerId, name: 'Child Name', grade: '5' } })).id;
    await tx.courseEntitlement.create({
      data: { grantKey: `erase:${unique}`, learnerProfileId: learnerId, courseId, source: 'MANUAL', expiresAt: days(90) },
    });
    orderId = (await tx.directOrder.create({
      data: {
        number: `ER-${unique}`, customerId, courseId, quantity: 1, unitPriceHalalas: 1000,
        vatAmountHalalas: 130, totalHalalas: 1000, periodMonths: 3, status: 'PAID',
        invoiceNumber: `INV-${unique}`, paidAt: new Date(),
      },
    })).id;
  });
});

afterAll(async () => {
  await rm(filePath, { recursive: true, force: true });
  await withSystem(async (tx) => {
    const learnerUsers = await tx.learnerProfile.findMany({ where: { ownerId: customerId }, select: { userId: true } });
    const ids = [...Object.values(users), ...learnerUsers.flatMap((l) => (l.userId ? [l.userId] : []))];
    await tx.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: [...ids, customerId] } }, { schoolId }] } });
    await tx.directOrder.deleteMany({ where: { customerId } });
    await tx.courseEntitlement.deleteMany({ where: { learnerProfileId: learnerId } });
    await tx.learnerProfile.deleteMany({ where: { ownerId: customerId } });
    await tx.directCustomer.delete({ where: { id: customerId } });
    await tx.submission.deleteMany({ where: { lessonId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolId, otherSchoolId] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
    await tx.user.deleteMany({ where: { id: { in: ids } } });
  });
  await prisma.$disconnect();
});

let adminToken: string;
const admin = async () => {
  adminToken ??= (await request(app).post('/api/v1/auth/login').send({ email: email('admin'), password })).body.accessToken;
  return { Authorization: `Bearer ${adminToken}` };
};
const member = (name: string) => `/api/v1/schools/${schoolId}/members/${members[name]}`;
const setStatus = async (name: string, status: MembershipStatus) =>
  request(app).patch(`${member(name)}/status`).set(await admin()).send({ status });
const askDeletion = async (name: string) => request(app).post(`${member(name)}/deletion-request`).set(await admin());
const user = (name: string) => withSystem((tx) => tx.user.findUniqueOrThrow({ where: { id: users[name] } }));

describe('account deletion', () => {
  it('is only for deactivated members of this school alone', async () => {
    expect((await askDeletion('student')).status).toBe(400); // still active
    expect((await askDeletion('admin')).status).toBe(400); // self
    await setStatus('shared', MembershipStatus.INACTIVE);
    expect((await askDeletion('shared')).status).toBe(403); // also works elsewhere
  });

  it('waits 90 days, and reactivating someone cancels it', async () => {
    for (const name of ['student', 'returning']) {
      expect((await setStatus(name, MembershipStatus.INACTIVE)).status).toBe(200);
      const asked = await askDeletion(name);
      expect(asked.status).toBe(200);
      const wait = Date.parse(asked.body.deletionDueAt) - Date.parse(asked.body.deletionRequestedAt);
      expect(wait).toBe(90 * 86_400_000);
    }
    expect((await setStatus('returning', MembershipStatus.ACTIVE)).status).toBe(200);
    expect((await user('returning')).deletionRequestedAt).toBeNull();

    await purgeDueAccounts(days(89));
    expect((await user('student')).email).toBe(email('student'));
  });

  it('removes a student\'s details and own work, keeping the grade', async () => {
    await purgeDueAccounts(days(91));
    const gone = await user('student');
    expect(gone).toMatchObject({ name: 'مستخدم محذوف', email: `deleted-${users.student}@deleted.alif.internal` });
    expect(gone.anonymisedAt).not.toBeNull();
    const work = await withSystem((tx) => tx.submission.findFirstOrThrow({ where: { studentId: users.student } }));
    expect(work).toMatchObject({ text: null, points: 7, status: 'GRADED' });
    expect((await user('returning')).email).toBe(email('returning'));
    expect((await setStatus('student', MembershipStatus.ACTIVE)).status).toBe(400);
  });

  it('keeps retrying an uploaded file until it is really deleted', async () => {
    const pending = () => withSystem((tx) => tx.pendingFileRemoval.count({ where: { key: fileKey } }));
    // The account was anonymised above, but the delete failed, so it is still owed.
    expect(await pending()).toBe(1);

    await rm(filePath, { recursive: true });
    await writeFile(filePath, 'picture');
    await purgeDueAccounts(days(92));
    expect(existsSync(filePath)).toBe(false);
    expect(await pending()).toBe(0);

    // A file that is already gone counts as deleted.
    await withSystem((tx) => tx.pendingFileRemoval.create({ data: { key: fileKey } }));
    await purgeDueAccounts(days(92));
    expect(await pending()).toBe(0);
  });

  it('removes a buyer and their children after 90 days, keeping the invoice', async () => {
    const login = () => request(app).post('/api/v1/storefront/auth/login').send({ email: email('buyer'), password });
    const token = (await login()).body.session.accessToken;
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).post('/api/v1/storefront/me/deletion-request').set(auth).expect(204);

    await purgeDueAccounts(days(89));
    expect((await login()).status).toBe(200);

    await purgeDueAccounts(days(91));
    expect((await login()).status).toBe(401);
    const saved = await withSystem((tx) =>
      tx.directCustomer.findUniqueOrThrow({
        where: { id: customerId },
        include: { learnerProfiles: { include: { entitlements: true } }, orders: true },
      }),
    );
    expect(saved).toMatchObject({ name: 'مستخدم محذوف', phone: null, deletionRequestedAt: null });
    expect(saved.learnerProfiles[0]).toMatchObject({ name: 'مستخدم محذوف', grade: null });
    expect(saved.learnerProfiles[0].entitlements[0].status).toBe('REVOKED');
    expect(saved.orders[0]).toMatchObject({ id: orderId, billingName: 'Buyer Name', totalHalalas: 1000, status: 'PAID' });
  });
});
