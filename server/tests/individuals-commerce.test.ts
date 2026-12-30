import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import {
  buildZatcaQrPayload,
  buildDirectInvoicePdf,
} from '../src/modules/commerce/direct-invoice.service.js';
import { isRevenueOrder, sumRevenue } from '../src/modules/commerce/direct-orders.service.js';
import { ensureDirectSchool } from '../src/modules/individuals/direct-school.js';
import { setIndividualsEnabledForTests } from '../src/modules/individuals/individuals.constants.js';
import { createLesson, updateLesson } from '../src/modules/library/library.service.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';
import { comparePassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();
const day = 24 * 60 * 60 * 1000;

let directId: string;
let courseId: string;
let courseTitle: string;
let unitPriceHalalas = 50_000; // 500.00 SAR
let periodMonths = 3;
let financeEmail = `finance-${unique}@test.local`;
let financeToken = '';
let customerEmail = `buy-${unique}@test.local`;
let customerId = '';
let customerToken = '';
let customerProfileA = '';
let customerProfileB = '';
let orderId = '';
let orderNumber = '';

async function signupCustomer(email: string): Promise<string> {
  const signup = await request(app).post('/api/v1/storefront/auth/signup').send({
    email,
    password: 'Password123!',
    name: 'مشترٍ نقدي',
    policyVersion: '2026-12-11',
  });
  expect(signup.status).toBe(201);
  const verifyToken = 'pending'; // Email capture only; we verify directly below.
  // Test-mode mailer capture gives us the raw token via __getSentEmailsForTests
  // — but for simplicity in commerce tests we verify via the DB hash route.
  return signup.body.accessToken as string;
}

async function loginCustomer(email: string): Promise<string> {
  const login = await request(app).post('/api/v1/auth/individual/login').send({
    email,
    password: 'Password123!',
  });
  expect(login.status).toBe(200);
  return login.body.session.accessToken as string;
}

async function loginStaff(email: string, password: string): Promise<string> {
  const login = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(login.status).toBe(200);
  return login.body.accessToken as string;
}

async function createVerifiedCustomer(email: string): Promise<string> {
  // Direct DB fixture: verified customer with a hashed password.
  await withSystem(async (tx) => {
    await tx.directCustomer.create({
      data: {
        email,
        name: 'مشترٍ نقدي',
        passwordHash: await hashPassword('Password123!'),
        emailVerifiedAt: new Date(),
        policyVersion: '2026-12-11',
        policyAcceptedAt: new Date(),
      },
    });
  });
  return email;
}

beforeAll(async () => {
  await withSystem(async (tx) => {
    const direct = await ensureDirectSchool(tx);
    directId = direct.id;

    // A purchasable course.
    const course = await tx.course.create({
      data: {
        title: `دورة البيع النقدي ${unique}`,
        description: 'دورة تجارية للاختبار',
        targetAudience: 'الجميع',
        lengthLabel: '3 أشهر',
        status: 'PUBLISHED',
        directPurchaseEnabled: true,
        directPriceHalalas: unitPriceHalalas,
        directPeriodMonths: periodMonths,
        modules: {
          create: {
            title: 'الوحدة الأولى',
            order: 0,
            lessons: { create: { title: 'الدرس الأول', order: 0, type: 'VIDEO', kind: 'LESSON' } },
          },
        },
      },
    });
    courseId = course.id;
    courseTitle = course.title;

    // A finance staff member with INDIVIDUALS_* permissions.
    const financeUser = await tx.user.create({
      data: {
        email: financeEmail,
        name: 'المالية',
        passwordHash: await hashPassword('Finance123!'),
        globalRole: 'PLATFORM_FINANCE',
        globalRoles: { create: { role: 'PLATFORM_FINANCE' } },
      },
    });

    // The buyer + two learner profiles.
    const customer = await tx.directCustomer.create({
      data: {
        email: customerEmail,
        name: 'مشترٍ نقدي',
        passwordHash: await hashPassword('Password123!'),
        emailVerifiedAt: new Date(),
        policyVersion: '2026-12-11',
        policyAcceptedAt: new Date(),
      },
    });
    customerId = customer.id;
  });

  financeToken = await loginStaff(financeEmail, 'Finance123!');
  customerToken = await loginCustomer(customerEmail);

  // Create two learner profiles for the buyer.
  for (let i = 0; i < 2; i += 1) {
    const res = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ name: `متعلم ${i + 1}`, grade: 'الخامس' });
    expect(res.status).toBe(201);
    if (i === 0) customerProfileA = res.body.id;
    if (i === 1) customerProfileB = res.body.id;
  }
});

afterAll(async () => {
  await withSystem(async (tx) => {
    // Commerce fixtures: entitlements → seats → orders → profiles → customer.
    await tx.courseEntitlement.deleteMany({
      where: { grantKey: { startsWith: `seat:` }, learnerProfile: { owner: { email: customerEmail } } },
    });
    await tx.courseEntitlement.deleteMany({
      where: { grantKey: { startsWith: 'manual:' }, learnerProfile: { owner: { email: customerEmail } } },
    });
    await tx.courseEntitlement.deleteMany({
      where: { grantKey: { startsWith: 'gift:' }, learnerProfile: { owner: { email: customerEmail } } },
    });
    await tx.directOrderSeat.deleteMany({
      where: { order: { customer: { email: customerEmail } } },
    });
    await tx.directOrder.deleteMany({ where: { customer: { email: customerEmail } } });
    const customer = await tx.directCustomer.findUnique({ where: { email: customerEmail } });
    if (customer) {
      await tx.auditLog.deleteMany({ where: { actorCustomerId: customer.id } });
      await tx.learnerProfile.deleteMany({ where: { ownerId: customer.id } });
      await tx.directCustomer.delete({ where: { id: customer.id } });
    }
    // Compatibility learner identities.
    await tx.user.deleteMany({
      where: { email: { startsWith: 'direct.', endsWith: '@direct.alif.internal' } },
    });
    await tx.course.deleteMany({ where: { id: courseId } });
    // Finance user: clear audit rows (RESTRICT) then the user.
    const financeUser = await tx.user.findUnique({ where: { email: financeEmail } });
    if (financeUser) {
      await tx.auditLog.deleteMany({ where: { actorId: financeUser.id } });
      await tx.user.delete({ where: { id: financeUser.id } });
    }
  });
  await prisma.$disconnect();
});

describe('individuals commerce (unified plan PR-3)', () => {
  it('public catalog lists only purchasable courses with a safe DTO', async () => {
    const res = await request(app).get('/api/v1/storefront/catalog/courses');
    expect(res.status).toBe(200);
    const found = res.body.find((c: { id: string }) => c.id === courseId);
    expect(found).toBeDefined();
    expect(found.pricing.unitPriceHalalas).toBe(unitPriceHalalas);
    expect(found.pricing.periodMonths).toBe(periodMonths);
    expect(found.pricing.vatBasisPoints).toBe(1500);
    expect(found.pricing.vatAmountHalalas).toBe(6_522);
    expect(found.pricing.subtotalHalalas).toBe(43_478);
    expect(found.pricing.totalHalalas).toBe(50_000);
    // Safe DTO: never content keys.
    expect(found).not.toHaveProperty('modules.lessons');
    expect(JSON.stringify(found)).not.toContain('videoKey');
    expect(JSON.stringify(found)).not.toContain('answerSpec');

    // Detail includes the syllabus, with no private lesson materials.
    const detail = await request(app).get(`/api/v1/storefront/catalog/courses/${courseId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.modules).toHaveLength(1);
    expect(detail.body.modules[0].lessons).toEqual([
      expect.objectContaining({ title: 'الدرس الأول', publicPreview: false }),
    ]);
    expect(detail.body.modules[0].lessons[0]).not.toHaveProperty('content');
    expect(detail.body.modules[0].lessons[0]).not.toHaveProperty('videoUrl');

    // A non-purchasable course stays hidden.
    const hiddenId = await withSystem(async (tx) => {
      const hidden = await tx.course.create({
        data: { title: `غير معروضة ${unique}`, status: 'PUBLISHED' },
      });
      return hidden.id;
    });
    const missing = await request(app).get(`/api/v1/storefront/catalog/courses/${hiddenId}`);
    expect(missing.status).toBe(404);
    await withSystem((tx) => tx.course.delete({ where: { id: hiddenId } }));
  });

  it('serves explicitly enabled text and uploaded video demos without exposing paid lessons', async () => {
    const module = await withSystem((tx) => tx.module.findFirstOrThrow({ where: { courseId }, include: { lessons: true } }));
    const privateLesson = module.lessons[0]!;
    const key = `${randomUUID()}.mp4`;
    const fixturePath = path.join(mediaDirPath, key);
    const text = await createLesson(module.id, {
      title: 'نموذج نصي', order: 1, type: 'TEXT', kind: 'LESSON', submissionType: 'BOTH',
      publicPreview: true, content: '<p>محتوى المعاينة</p><script>invalid</script>',
    });
    const video = await createLesson(module.id, {
      title: 'نموذج فيديو', order: 2, type: 'VIDEO', kind: 'LESSON', submissionType: 'BOTH',
      videoKey: key, publicPreview: true,
    });
    const base = `/api/v1/storefront/catalog/courses/${courseId}`;
    const previewPath = (lessonId: string) => `${base}/lessons/${lessonId}/preview`;
    try {
      await writeFile(fixturePath, Buffer.from('preview-range-fixture'));
      await updateLesson(privateLesson.id, { content: '<p>paid-only-content</p>', videoKey: 'https://example.test/paid.mp4' });
      const syllabus = await request(app).get(base).expect(200);
      expect(syllabus.body.modules[0].lessons).toEqual([
        expect.objectContaining({ id: privateLesson.id, publicPreview: false }),
        expect.objectContaining({ id: text.id, publicPreview: true }),
        expect.objectContaining({ id: video.id, publicPreview: true }),
      ]);
      expect(syllabus.text).not.toContain('paid-only-content');
      expect(syllabus.text).not.toContain('paid.mp4');
      expect(syllabus.text).not.toContain(key);
      await request(app).get(previewPath(privateLesson.id)).expect(404);
      await request(app).get(`${previewPath(privateLesson.id)}/video`).expect(404);
      const textPreview = await request(app).get(previewPath(text.id)).expect(200);
      expect(textPreview.body).toMatchObject({ content: '<p>محتوى المعاينة</p>', videoUrl: null });
      const videoPreview = await request(app).get(previewPath(video.id)).expect(200);
      expect(videoPreview.body.videoUrl).toBe(`/storefront/catalog/courses/${courseId}/lessons/${video.id}/preview/video`);
      await request(app).get(`/api/v1${videoPreview.body.videoUrl}`).set('Range', 'bytes=0-3')
        .expect('Cache-Control', 'no-store').expect(206);
      await updateLesson(video.id, { publicPreview: false });
      await request(app).get(`/api/v1${videoPreview.body.videoUrl}`).expect(404);
      await withSystem((tx) => tx.course.update({ where: { id: courseId }, data: { directPurchaseEnabled: false } }));
      await request(app).get(previewPath(text.id)).expect(404);
    } finally {
      await unlink(fixturePath).catch(() => undefined);
      await withSystem(async (tx) => {
        await tx.course.update({ where: { id: courseId }, data: { directPurchaseEnabled: true } });
        await tx.lesson.update({ where: { id: privateLesson.id }, data: { content: privateLesson.content, videoKey: privateLesson.videoKey } });
        await tx.lesson.deleteMany({ where: { id: { in: [text.id, video.id] } } });
      });
    }
  });

  it('creates a cash order with VAT math and per-seat profiles', async () => {
    const res = await request(app)
      .post('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        courseId,
        seats: [
          { learnerProfileId: customerProfileA },
          { name: 'متعلم جديد من الدفع', grade: 'الأول' },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('PENDING_PAYMENT');
    expect(res.body.quantity).toBe(2);
    expect(res.body.unitPriceHalalas).toBe(unitPriceHalalas);
    // Two seats at 500.00 SAR including VAT: 1000.00 total, of which 130.43 is VAT.
    expect(res.body.vatAmountHalalas).toBe(13_043);
    expect(res.body.totalHalalas).toBe(100_000);
    expect(res.body.number).toMatch(/^DO-\d{4}-\d{6}$/);
    expect(res.body.seats).toHaveLength(2);
    expect(res.body.kind).toBe('PURCHASE');
    orderId = res.body.id;
    orderNumber = res.body.number;

    // quantity invariant: seats.length == quantity.
    const count = await withSystem((tx) => tx.directOrderSeat.count({ where: { orderId } }));
    expect(count).toBe(2);

    // Unverified customer cannot create orders (PR-1 gate still applies via
    // requireCustomer — but the kill-switch guard is the one tested below).
    // Also: unpriced course rejected.
    const unpricedId = await withSystem(async (tx) => {
      const unpriced = await tx.course.create({
        data: { title: `بلا سعر ${unique}`, status: 'PUBLISHED', directPurchaseEnabled: true },
      });
      return unpriced.id;
    });
    const unpriced = await request(app)
      .post('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ courseId: unpricedId, seats: [{ learnerProfileId: customerProfileA }] });
    expect(unpriced.status).toBe(400);
    await withSystem((tx) => tx.course.delete({ where: { id: unpricedId } }));
  });

  it('finance confirms cash payment atomically and provisions exactly once', async () => {
    const confirm = await request(app)
      .post(`/api/v1/storefront/admin/orders/${orderId}/confirm-payment`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ paymentNote: 'استلام نقدي في المقر', receiptRef: 'RCP-001' });
    expect(confirm.status).toBe(200);
    expect(confirm.body.status).toBe('PAID');
    expect(confirm.body.invoiceNumber).toMatch(/^DI-\d{4}-\d{6}$/);
    expect(confirm.body.paidAt).toBeTruthy();

    // Duplicate confirmation is rejected with 409.
    const replay = await request(app)
      .post(`/api/v1/storefront/admin/orders/${orderId}/confirm-payment`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({});
    expect(replay.status).toBe(409);

    // Exactly one entitlement per seat, all ORDER-sourced.
    const entitlements = await withSystem((tx) =>
      tx.courseEntitlement.findMany({
        where: { learnerProfile: { owner: { email: customerEmail } }, courseId },
      }),
    );
    expect(entitlements).toHaveLength(2);
    expect(entitlements.every((e) => e.source === 'ORDER')).toBe(true);
    expect(entitlements.every((e) => e.revokedAt === null)).toBe(true);

    // Every seat links its entitlement.
    const seats = await withSystem((tx) =>
      tx.directOrderSeat.findMany({ where: { orderId }, select: { entitlementId: true } }),
    );
    expect(seats.every((seat) => seat.entitlementId !== null)).toBe(true);

    // The audit trail records both the payment and the grants.
    const audits = await withSystem(async (tx) => {
      const finance = await tx.user.findUnique({ where: { email: financeEmail } });
      return tx.auditLog.findMany({
        where: { actorId: finance?.id, targetId: orderId },
        select: { action: true },
      });
    });
    expect(audits.map((a) => a.action)).toContain('PAYMENT_CONFIRMED');

    // The order appears in the admin list with the customer's identity.
    const adminList = await request(app)
      .get('/api/v1/storefront/admin/orders')
      .query({ status: 'PAID' })
      .set('Authorization', `Bearer ${financeToken}`);
    expect(adminList.status).toBe(200);
    const found = adminList.body.items.find((o: { id: string }) => o.id === orderId);
    expect(found).toBeDefined();
    expect(found.customer.email).toBe(customerEmail);
  });

  it('the confirmed learner can now open the course; others cannot', async () => {
    // Login as the buyer's second learner (the new one created at checkout).
    const profiles = await request(app)
      .get('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(profiles.status).toBe(200);

    // Individual login → select the first profile → access the course.
    const login = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerEmail, password: 'Password123!' });
    expect(login.status).toBe(200);
    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${login.body.session.accessToken}`)
      .send({ learnerProfileId: customerProfileA });
    expect(select.status).toBe(200);
    const learnerToken = select.body.accessToken as string;

    const content = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${learnerToken}`);
    expect(content.status).toBe(200);
    expect(content.body.modules).toHaveLength(1);
  });

  it('renewal orders extend the current effective end, not the raw now', async () => {
    // The first order's entitlement for profile A: expiry = now + 3 months.
    const before = await withSystem((tx) =>
      tx.courseEntitlement.findFirst({
        where: { learnerProfileId: customerProfileA, courseId, revokedAt: null },
        orderBy: { expiresAt: 'desc' },
      }),
    );
    expect(before).toBeTruthy();
    const beforeExpiry = before!.expiresAt.getTime();

    // Create a renewal order for profile A and confirm it.
    const renewal = await request(app)
      .post('/api/v1/storefront/orders/renewal')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ courseId, seats: [{ learnerProfileId: customerProfileA }] });
    expect(renewal.status).toBe(201);
    expect(renewal.body.kind).toBe('RENEWAL');
    expect(renewal.body.quantity).toBe(1);

    const confirm = await request(app)
      .post(`/api/v1/storefront/admin/orders/${renewal.body.id}/confirm-payment`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ paymentNote: 'تجديد نقدي' });
    expect(confirm.status).toBe(200);

    // The renewal created a SECOND independent grant (not an update).
    const grants = await withSystem((tx) =>
      tx.courseEntitlement.findMany({
        where: { learnerProfileId: customerProfileA, courseId, revokedAt: null },
        orderBy: { expiresAt: 'desc' },
      }),
    );
    expect(grants).toHaveLength(2);
    // New expiry ≈ old expiry + period (not now + period).
    const newExpiry = grants[0].expiresAt.getTime();
    expect(newExpiry).toBeGreaterThan(beforeExpiry);
    // The extension is roughly one period beyond the previous end (±1 day).
    const delta = newExpiry - beforeExpiry;
    expect(delta).toBeGreaterThan(periodMonths * 30 * day - day);
    expect(delta).toBeLessThan(periodMonths * 31 * day + day);
    // The original grant is untouched.
    expect(grants[1].expiresAt.getTime()).toBe(beforeExpiry);
  });

  it('refunding the first order revokes only its grants; siblings survive', async () => {
    // Refund the FIRST order (two seats). The renewal order's grant survives.
    const refund = await request(app)
      .post(`/api/v1/storefront/admin/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ refundReason: 'طلب استرجاع نقدي', refundAmountHalalas: 115_000 });
    expect(refund.status).toBe(200);
    expect(refund.body.status).toBe('REFUNDED');
    expect(refund.body.refundAmountHalalas).toBe(115_000);

    // The order's two grants are revoked; the renewal's grant is alive.
    const grants = await withSystem((tx) =>
      tx.courseEntitlement.findMany({
        where: { learnerProfileId: customerProfileA, courseId },
        orderBy: { grantedAt: 'asc' },
      }),
    );
    // Profile A's grants: the refunded order's grant + the renewal's grant.
    expect(grants).toHaveLength(2);
    // The refunded order's grant is revoked but its own expiry is untouched.
    expect(grants[0].revokedAt).not.toBeNull();
    const orderGrantExpiry = grants[0].expiresAt.getTime();
    // The renewal grant (different sourceSeatId) is alive with its extension.
    const alive = grants.filter((g) => g.revokedAt === null);
    expect(alive).toHaveLength(1);
    expect(alive[0].grantKey).toContain('seat:');
    expect(alive[0].expiresAt.getTime()).toBeGreaterThan(orderGrantExpiry);
    expect(alive[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
    // The renewal grant's sourceSeatId differs from the refunded order's seat.
    expect(alive[0].sourceSeatId).not.toBe(grants[0].sourceSeatId);

    // Access still works through the renewal grant.
    const login = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerEmail, password: 'Password123!' });
    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${login.body.session.accessToken}`)
      .send({ learnerProfileId: customerProfileA });
    const content = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${select.body.accessToken}`);
    expect(content.status).toBe(200);

    // The invoice for money that was paid stays downloadable, labelled as refunded.
    for (const [path, token] of [
      [`/api/v1/storefront/orders/${orderId}/invoice.pdf`, login.body.session.accessToken],
      [`/api/v1/storefront/admin/orders/${orderId}/invoice.pdf`, financeToken],
    ]) {
      const invoice = await request(app).get(path).set('Authorization', `Bearer ${token}`);
      expect(invoice.status).toBe(200);
    }

    // Refunding again is rejected (not PAID anymore).
    const replay = await request(app)
      .post(`/api/v1/storefront/admin/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ refundReason: 'محاولة ثانية' });
    expect(replay.status).toBe(409);
  });

  it('manual grants are born ACTIVE and audited; revoke kills targeted access', async () => {
    // Manual grant for profile B.
    const grant = await request(app)
      .post('/api/v1/storefront/admin/entitlements/manual-grant')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        learnerProfileId: customerProfileB,
        courseId,
        periodMonths: 1,
        note: 'تعويض دعم فني',
      });
    expect(grant.status).toBe(201);
    expect(grant.body.status).toBe('ACTIVE');
    expect(new Date(grant.body.expiresAt).getTime()).toBeGreaterThan(Date.now());

    // Profile B now has access.
    const login = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerEmail, password: 'Password123!' });
    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${login.body.session.accessToken}`)
      .send({ learnerProfileId: customerProfileB });
    expect(select.status).toBe(200);
    const content = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${select.body.accessToken}`);
    expect(content.status).toBe(200);

    // Manual grant audit row written by the staff actor.
    const audited = await withSystem(async (tx) => {
      const finance = await tx.user.findUnique({ where: { email: financeEmail } });
      return tx.auditLog.findFirst({
        where: { actorId: finance?.id, action: 'MANUAL_GRANT', targetId: grant.body.id },
      });
    });
    expect(audited).toBeTruthy();
  });

  it('cancel only works on pending orders; kill switch blocks the channel', async () => {
    // A pending order can be cancelled.
    const pending = await request(app)
      .post('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ courseId, seats: [{ learnerProfileId: customerProfileA }] });
    expect(pending.status).toBe(201);
    const cancel = await request(app)
      .post(`/api/v1/storefront/admin/orders/${pending.body.id}/cancel`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ reason: 'طلب مكرر' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('CANCELLED');

    // Cancelling again is rejected.
    const cancelReplay = await request(app)
      .post(`/api/v1/storefront/admin/orders/${pending.body.id}/cancel`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({});
    expect(cancelReplay.status).toBe(409);

    // My Orders: the buyer sees their orders with ownership enforced.
    const mine = await request(app)
      .get('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(mine.status).toBe(200);
    const numbers = mine.body.items.map((o: { number: string }) => o.number);
    expect(numbers).toContain(orderNumber);

    // Staff without INDIVIDUALS permissions is denied on admin routes.
    const outsiderEmail = `outsider-${unique}@test.local`;
    await withSystem(async (tx) => {
      await tx.user.create({
        data: {
          email: outsiderEmail,
          name: 'موظف بلا صلاحيات',
          passwordHash: await hashPassword('NoPerm123!'),
          globalRole: 'NONE',
        },
      });
    });
    const outsiderToken = await loginStaff(outsiderEmail, 'NoPerm123!');
    const denied = await request(app)
      .get('/api/v1/storefront/admin/orders')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(denied.status).toBe(403);
    const deniedConfirm = await request(app)
      .post(`/api/v1/storefront/admin/orders/${orderId}/confirm-payment`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({});
    expect(deniedConfirm.status).toBe(403);
    // Audit rows (login) reference the outsider; clear them before the user.
    await withSystem(async (tx) => {
      const outsider = await tx.user.findUnique({ where: { email: outsiderEmail } });
      if (outsider) {
        await tx.auditLog.deleteMany({ where: { actorId: outsider.id } });
        await tx.user.delete({ where: { id: outsider.id } });
      }
    });
  });

  it('the invoice PDF generates on demand with a correct ZATCA QR payload', async () => {
    // The customer's own PAID order (the renewal) has an invoice.
    const renewal = await withSystem((tx) =>
      tx.directOrder.findFirst({
        where: { customer: { email: customerEmail }, status: 'PAID', invoiceNumber: { not: null } },
        orderBy: { createdAt: 'desc' },
      }),
    );
    expect(renewal).toBeTruthy();

    // Customer download.
    const pdf = await request(app)
      .get(`/api/v1/storefront/orders/${renewal!.id}/invoice.pdf`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).length).toBeGreaterThan(1000);

    // Admin download of the same invoice.
    const adminPdf = await request(app)
      .get(`/api/v1/storefront/admin/orders/${renewal!.id}/invoice.pdf`)
      .set('Authorization', `Bearer ${financeToken}`);
    expect(adminPdf.status).toBe(200);

    // A pending order has no invoice yet.
    const pendingNoInvoice = await request(app)
      .post('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ courseId, seats: [{ learnerProfileId: customerProfileA }] });
    const noInvoice = await request(app)
      .get(`/api/v1/storefront/orders/${pendingNoInvoice.body.id}/invoice.pdf`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(noInvoice.status).toBe(400);

    // Cross-customer access is indistinguishable from a missing order.
    const otherEmail = `other-buyer-${unique}@test.local`;
    await createVerifiedCustomer(otherEmail);
    const otherToken = await loginCustomer(otherEmail);
    const foreign = await request(app)
      .get(`/api/v1/storefront/orders/${renewal!.id}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(foreign.status).toBe(404);
    await withSystem((tx) => tx.directCustomer.delete({ where: { email: otherEmail } }));

    // ZATCA TLV payload: decodes to the four tags with the right values.
    const payload = buildZatcaQrPayload({
      sellerName: 'منصة ألف المستقبل',
      vatNumber: '300000000000003',
      timestamp: new Date('2026-12-11T10:00:00.000Z'),
      totalHalalas: 57_500,
    });
    const decoded = Buffer.from(payload, 'base64');
    expect(decoded[0]).toBe(1); // tag: seller name
    const nameLen = decoded[1];
    const name = decoded.subarray(2, 2 + nameLen).toString('utf8');
    expect(name).toBe('منصة ألف المستقبل');
    let offset = 2 + nameLen;
    expect(decoded[offset]).toBe(2); // tag: VAT number
    const vatLen = decoded[offset + 1];
    expect(decoded.subarray(offset + 2, offset + 2 + vatLen).toString('utf8')).toBe('300000000000003');
    offset += 2 + vatLen;
    expect(decoded[offset]).toBe(3); // tag: timestamp
    const tsLen = decoded[offset + 1];
    expect(decoded.subarray(offset + 2, offset + 2 + tsLen).toString('utf8')).toBe(
      '2026-12-11T10:00:00.000Z',
    );
    offset += 2 + tsLen;
    expect(decoded[offset]).toBe(4); // tag: total with VAT
    const totalLen = decoded[offset + 1];
    expect(decoded.subarray(offset + 2, offset + 2 + totalLen).toString('utf8')).toBe('575.00');

    // The invoice builder runs standalone (for unit coverage of the PDF path).
    const buffer = await buildDirectInvoicePdf({
      orderNumber: 'DO-2026-000001',
      invoiceNumber: 'DI-2026-000001',
      status: 'PAID',
      paidAt: new Date(),
      customerName: 'مشترٍ نقدي',
      customerEmail: 'buyer@test.local',
      courseTitle: 'دورة تجريبية',
      quantity: 2,
      unitPriceHalalas: 50_000,
      vatBasisPoints: 1500,
      subtotalHalalas: 100_000,
      vatAmountHalalas: 15_000,
      totalHalalas: 115_000,
      paymentMethodLabel: 'نقدي',
      paymentNote: 'استلام نقدي',
      receiptRef: 'RCP-001',
    });
    expect(buffer.length).toBeGreaterThan(1000);
  });

  it('financial rows survive customer deletion attempts (RESTRICT FKs)', async () => {
    // Attempting to delete a customer with orders violates RESTRICT.
    const customer = await withSystem((tx) =>
      tx.directCustomer.findUniqueOrThrow({ where: { email: customerEmail } }),
    );
    await expect(
      withSystem((tx) => tx.directCustomer.delete({ where: { id: customer.id } })),
    ).rejects.toThrow();
  });

  it('staff can list a customer learner profiles and record a manual paid sale', async () => {

    const learners = await request(app)
      .get(`/api/v1/storefront/admin/onboarding/customers/${customerId}/learners`)
      .set('Authorization', `Bearer ${financeToken}`);
    expect(learners.status).toBe(200);
    const learnerIds = learners.body.map((row: { id: string }) => row.id);
    expect(learnerIds).toContain(customerProfileA);
    expect(learnerIds).toContain(customerProfileB);
    const missing = await request(app)
      .get(`/api/v1/storefront/admin/onboarding/customers/${randomUUID()}/learners`)
      .set('Authorization', `Bearer ${financeToken}`);
    expect(missing.status).toBe(404);

    // Buyer cannot call staff endpoints.
    const forbidden = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ mode: 'PAID', customerId, courseId, seats: [{ learnerProfileId: customerProfileA }] });
    expect(forbidden.status).toBe(401);

    // Foreign learner profile cannot be sold to this customer.
    const otherEmail = `other-buyer-${unique}@test.local`;
    await createVerifiedCustomer(otherEmail);
    const foreignProfile = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', `Bearer ${await loginCustomer(otherEmail)}`)
      .send({ name: 'طفل آخر' });
    expect(foreignProfile.status).toBe(201);
    const foreign = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ mode: 'PAID', customerId, courseId, seats: [{ learnerProfileId: foreignProfile.body.id }] });
    expect(foreign.status).toBe(404);
    await withSystem(async (tx) => {
      await tx.learnerProfile.deleteMany({ where: { owner: { email: otherEmail } } });
      await tx.directCustomer.delete({ where: { email: otherEmail } });
    });

    // Paid immediately, invoiced, and entitled.
    const sale = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        mode: 'PAID',
        customerId,
        courseId,
        seats: [{ learnerProfileId: customerProfileA }],
        paymentNote: 'نقدي في المقر',
        receiptRef: 'RCP-MANUAL-1',
      });
    expect(sale.status).toBe(201);
    expect(sale.body.status).toBe('PAID');
    expect(sale.body.kind).toBe('PURCHASE');
    expect(sale.body.quantity).toBe(1);
    expect(sale.body.totalHalalas).toBe(unitPriceHalalas);
    expect(sale.body.invoiceNumber).toMatch(/^DI-\d{4}-\d+/);
    expect(sale.body.receiptRef).toBe('RCP-MANUAL-1');
    expect(sale.body.number).toMatch(/^DO-\d{4}-\d+/);

    const invoice = await request(app)
      .get(`/api/v1/storefront/admin/orders/${sale.body.id}/invoice.pdf`)
      .set('Authorization', `Bearer ${financeToken}`);
    expect(invoice.status).toBe(200);

    const entitlement = await withSystem(async (tx) => {
      const seat = await tx.directOrderSeat.findFirstOrThrow({
        where: { orderId: sale.body.id, learnerProfileId: customerProfileA },
      });
      return tx.courseEntitlement.findUnique({ where: { id: seat.entitlementId as string } });
    });
    expect(entitlement).not.toBeNull();
    expect(entitlement?.revokedAt).toBeNull();
    expect(entitlement?.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // Financial record supports the normal refund/revoke workflow.
    const refund = await request(app)
      .post(`/api/v1/storefront/admin/orders/${sale.body.id}/refund`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ refundReason: 'استرجاع مبيعة يدوية' });
    expect(refund.status).toBe(200);
    expect(refund.body.status).toBe('REFUNDED');
  });

  it('manual orders support DRAFT, PENDING_PAYMENT, GIFT and report-safe revenue rules', async () => {
    const auth = { Authorization: `Bearer ${financeToken}` };
    const base = { customerId, courseId, seats: [{ learnerProfileId: customerProfileB }] };

    // 1. DRAFT: priced but unpaid, no access, no invoice.
    const grantsBeforeDraft = await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { learnerProfileId: customerProfileB, courseId } }),
    );
    const draft = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set(auth)
      .send({ ...base, mode: 'DRAFT' });
    expect(draft.status).toBe(201);
    expect(draft.body.status).toBe('DRAFT');
    expect(draft.body.kind).toBe('PURCHASE');
    expect(draft.body.totalHalalas).toBe(unitPriceHalalas);
    expect(draft.body.invoiceNumber).toBeNull();
    const draftNoInvoice = await request(app)
      .get(`/api/v1/storefront/admin/orders/${draft.body.id}/invoice.pdf`)
      .set(auth);
    expect(draftNoInvoice.status).toBe(400);
    expect(await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { learnerProfileId: customerProfileB, courseId } }),
    )).toBe(grantsBeforeDraft);

    const draftList = await request(app)
      .get('/api/v1/storefront/admin/orders?status=DRAFT')
      .set(auth);
    expect(draftList.body.items.map((o: { id: string }) => o.id)).toContain(draft.body.id);

    // A draft can be confirmed into PAID (single transition + invoice + grant).
    const confirmDraft = await request(app)
      .post(`/api/v1/storefront/admin/orders/${draft.body.id}/confirm-payment`)
      .set(auth)
      .send({ paymentNote: 'مسودة مؤكدة' });
    expect(confirmDraft.status).toBe(200);
    expect(confirmDraft.body.status).toBe('PAID');
    expect(confirmDraft.body.invoiceNumber).toMatch(/^DI-\d{4}-\d+/);
    expect(await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { learnerProfileId: customerProfileB, courseId } }),
    )).toBe(grantsBeforeDraft + 1);

    // 2. PENDING_PAYMENT: normal unpaid order that can be cancelled.
    const pending = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set(auth)
      .send({ ...base, mode: 'PENDING_PAYMENT' });
    expect(pending.status).toBe(201);
    expect(pending.body.status).toBe('PENDING_PAYMENT');
    expect(pending.body.invoiceNumber).toBeNull();
    const cancelPending = await request(app)
      .post(`/api/v1/storefront/admin/orders/${pending.body.id}/cancel`)
      .set(auth)
      .send({ reason: 'إلغاء مسودة معلقة' });
    expect(cancelPending.status).toBe(200);
    expect(cancelPending.body.status).toBe('CANCELLED');

    // 3. GIFT: zero-value order record + MANUAL entitlements, no invoice/VAT/email.
    const gift = await request(app)
      .post('/api/v1/storefront/admin/orders/manual')
      .set(auth)
      .send({ ...base, mode: 'GIFT', periodMonths: 2, paymentNote: 'هدية أصحاب المصلحة' });
    expect(gift.status).toBe(201);
    expect(gift.body.status).toBe('PAID');
    expect(gift.body.kind).toBe('GIFT');
    expect(gift.body.paymentMethod).toBe('GIFT');
    expect(gift.body.periodMonths).toBe(2);
    expect(gift.body.unitPriceHalalas).toBe(0);
    expect(gift.body.vatAmountHalalas).toBe(0);
    expect(gift.body.totalHalalas).toBe(0);
    expect(gift.body.invoiceNumber).toBeNull();
    expect(gift.body.paymentNote).toBe('هدية أصحاب المصلحة');
    expect(isRevenueOrder(gift.body)).toBe(false);

    const giftEntitlement = await withSystem(async (tx) => {
      const seat = await tx.directOrderSeat.findFirstOrThrow({ where: { orderId: gift.body.id } });
      return tx.courseEntitlement.findUniqueOrThrow({ where: { id: seat.entitlementId as string } });
    });
    expect(giftEntitlement.source).toBe('MANUAL');
    expect(giftEntitlement.grantKey).toMatch(/^gift:/);
    expect(giftEntitlement.revokedAt).toBeNull();

    const giftNoInvoice = await request(app)
      .get(`/api/v1/storefront/admin/orders/${gift.body.id}/invoice.pdf`)
      .set(auth);
    expect(giftNoInvoice.status).toBe(400);
    const giftNoRefund = await request(app)
      .post(`/api/v1/storefront/admin/orders/${gift.body.id}/refund`)
      .set(auth)
      .send({ refundReason: 'محاولة استرجاع هدية' });
    expect(giftNoRefund.status).toBe(409);

    const giftList = await request(app)
      .get('/api/v1/storefront/admin/orders?kind=GIFT')
      .set(auth);
    expect(giftList.body.items.map((o: { id: string }) => o.id)).toContain(gift.body.id);
    expect(giftList.body.items.every((o: { kind: string }) => o.kind === 'GIFT')).toBe(true);

    // 4. Sales-report predicate: only PAID non-GIFT orders contribute revenue/VAT.
    const all = await request(app)
      .get('/api/v1/storefront/admin/orders?pageSize=100')
      .set(auth);
    expect(all.status).toBe(200);
    const rows = all.body.items as Array<{
      id: string;
      status: 'DRAFT' | 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'REVOKED';
      kind: 'PURCHASE' | 'RENEWAL' | 'GIFT';
      totalHalalas: number;
      vatAmountHalalas: number;
    }>;
    const giftRow = rows.find((r) => r.id === gift.body.id);
    expect(giftRow).toBeTruthy();
    expect(giftRow?.status).toBe('PAID');
    expect(giftRow?.kind).toBe('GIFT');
    expect(isRevenueOrder(giftRow!)).toBe(false);
    expect(isRevenueOrder({ status: 'DRAFT', kind: 'PURCHASE' })).toBe(false);
    expect(isRevenueOrder({ status: 'PENDING_PAYMENT', kind: 'PURCHASE' })).toBe(false);
    expect(isRevenueOrder({ status: 'CANCELLED', kind: 'PURCHASE' })).toBe(false);
    const revenue = sumRevenue(rows);
    const expected = rows.filter((r) => r.status === 'PAID' && r.kind !== 'GIFT');
    expect(revenue.count).toBe(expected.length);
    expect(revenue.revenueHalalas).toBe(expected.reduce((s, r) => s + r.totalHalalas, 0));
    expect(revenue.vatHalalas).toBe(expected.reduce((s, r) => s + r.vatAmountHalalas, 0));
    expect(revenue.netHalalas).toBe(revenue.revenueHalalas - revenue.vatHalalas);

    // Gift access can be revoked without affecting any other grant.
    const revokeGift = await request(app)
      .post(`/api/v1/storefront/admin/orders/${gift.body.id}/revoke-access`)
      .set(auth)
      .send({ reason: 'إيقاف هدية' });
    expect(revokeGift.status).toBe(200);
    expect(revokeGift.body.status).toBe('REVOKED');
    const revokedGiftEntitlement = await withSystem((tx) =>
      tx.courseEntitlement.findUniqueOrThrow({ where: { id: giftEntitlement.id } }),
    );
    expect(revokedGiftEntitlement.revokedAt).not.toBeNull();
  });

  it('admin operations stay available while the channel kill switch is off', async () => {
    // Create a pending order while the channel is enabled.
    const pending = await request(app)
      .post('/api/v1/storefront/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ courseId, seats: [{ learnerProfileId: customerProfileA }] });
    expect(pending.status).toBe(201);

    // Disable the channel: finance must still manage existing orders.
    setIndividualsEnabledForTests(false);
    try {
      // Admin list works.
      const adminList = await request(app)
        .get('/api/v1/storefront/admin/orders')
        .set('Authorization', `Bearer ${financeToken}`);
      expect(adminList.status).toBe(200);
      expect(adminList.body.items.length).toBeGreaterThan(0);

      // Admin confirm works.
      const confirm = await request(app)
        .post(`/api/v1/storefront/admin/orders/${pending.body.id}/confirm-payment`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ paymentNote: 'تأكيد أثناء التعطيل' });
      expect(confirm.status).toBe(200);
      expect(confirm.body.status).toBe('PAID');

      // Admin refund works too.
      const refund = await request(app)
        .post(`/api/v1/storefront/admin/orders/${pending.body.id}/refund`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ refundReason: 'إلغاء أثناء التعطيل' });
      expect(refund.status).toBe(200);
      expect(refund.body.status).toBe('REFUNDED');

      // Customer-facing surfaces stay blocked.
      const catalog = await request(app).get('/api/v1/storefront/catalog/courses');
      expect(catalog.status).toBe(403);
      const newOrder = await request(app)
        .post('/api/v1/storefront/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ courseId, seats: [{ learnerProfileId: customerProfileA }] });
      expect(newOrder.status).toBe(403);
      const login = await request(app)
        .post('/api/v1/auth/individual/login')
        .send({ email: customerEmail, password: 'Password123!' });
      expect(login.status).toBe(403);
    } finally {
      setIndividualsEnabledForTests(true);
    }
    // Everything resumes.
    const restored = await request(app).get('/api/v1/storefront/catalog/courses');
    expect(restored.status).toBe(200);
  });
});
