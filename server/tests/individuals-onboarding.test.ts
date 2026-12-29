import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { ensureDirectSchool } from '../src/modules/individuals/direct-school.js';
import { hashPassword, comparePassword } from '../src/utils/password.js';
import { __clearSentEmailsForTests, __getSentEmailsForTests } from '../src/modules/individuals/mailer.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();

let directId: string;
let courseId: string;
let financeEmail = `onb-finance-${unique}@test.local`;
let financeToken = '';
let outsiderEmail = `onb-outsider-${unique}@test.local`;
let outsiderToken = '';

async function loginStaff(email: string, password: string): Promise<string> {
  const login = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(login.status).toBe(200);
  return login.body.accessToken as string;
}

beforeAll(async () => {
  __clearSentEmailsForTests();
  await withSystem(async (tx) => {
    const direct = await ensureDirectSchool(tx);
    directId = direct.id;

    // A purchasable course for the cash order path.
    const course = await tx.course.create({
      data: {
        title: `دورة تهيئة العملاء ${unique}`,
        status: 'PUBLISHED',
        directPurchaseEnabled: true,
        directPriceHalalas: 50_000,
        directPeriodMonths: 3,
      },
    });
    courseId = course.id;

    // Finance staff with INDIVIDUALS_* permissions.
    await tx.user.create({
      data: {
        email: financeEmail,
        name: 'المالية',
        passwordHash: await hashPassword('Finance123!'),
        globalRole: 'PLATFORM_FINANCE',
        globalRoles: { create: { role: 'PLATFORM_FINANCE' } },
      },
    });
    // Staff without INDIVIDUALS permissions.
    await tx.user.create({
      data: {
        email: outsiderEmail,
        name: 'بدون صلاحيات',
        passwordHash: await hashPassword('NoPerm123!'),
        globalRole: 'NONE',
      },
    });
  });
  financeToken = await loginStaff(financeEmail, 'Finance123!');
  outsiderToken = await loginStaff(outsiderEmail, 'NoPerm123!');
});

afterAll(async () => {
  await withSystem(async (tx) => {
    // Clean onboarding customers by email prefix.
    const customers = await tx.directCustomer.findMany({
      where: { email: { contains: `onb-${unique}` } },
      select: { id: true },
    });
    for (const customer of customers) {
      // FK RESTRICT ordering: seats and entitlements reference profiles.
      await tx.directOrderSeat.deleteMany({ where: { order: { customerId: customer.id } } });
      await tx.directOrder.deleteMany({ where: { customerId: customer.id } });
      await tx.courseEntitlement.deleteMany({
        where: { learnerProfile: { ownerId: customer.id } },
      });
      await tx.learnerProfile.deleteMany({ where: { ownerId: customer.id } });
      await tx.customerEmailToken.deleteMany({ where: { customerId: customer.id } });
      await tx.customerRefreshToken.deleteMany({ where: { customerId: customer.id } });
      await tx.auditLog.deleteMany({ where: { actorCustomerId: customer.id } });
      await tx.directCustomer.delete({ where: { id: customer.id } });
    }
    // Compatibility users.
    await tx.user.deleteMany({
      where: { email: { startsWith: 'direct.', endsWith: '@direct.alif.internal' } },
    });
    await tx.course.deleteMany({ where: { id: courseId } });
    // Staff cleanup.
    for (const email of [financeEmail, outsiderEmail]) {
      const user = await tx.user.findUnique({ where: { email } });
      if (user) {
        await tx.auditLog.deleteMany({ where: { actorId: user.id } });
        await tx.user.delete({ where: { id: user.id } });
      }
    }
  });
  await prisma.$disconnect();
});

describe('staff-assisted account onboarding (PR-9)', () => {
  it('creates a customer with learners, optional order, and activation email', async () => {
    const email = `onb-${unique}-a@test.local`;
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        name: 'أم أحمد',
        email,
        learners: [
          { name: 'أحمد', grade: 'الخامس' },
          { name: 'سارة', grade: 'الثالث' },
        ],
        order: { courseId, seats: [{ learnerIndex: 0 }] },
      });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe(email);
    expect(res.body.learners).toHaveLength(2);
    expect(res.body.orderId).toBeTruthy();

    // The order is PENDING_PAYMENT.
    const order = await withSystem((tx) =>
      tx.directOrder.findUnique({ where: { id: res.body.orderId } }),
    );
    expect(order?.status).toBe('PENDING_PAYMENT');

    // The customer is NOT verified (staff never marks verified).
    const customer = await withSystem((tx) =>
      tx.directCustomer.findUnique({ where: { email } }),
    );
    expect(customer?.emailVerifiedAt).toBeNull();

    // Activation email was sent.
    const emails = __getSentEmailsForTests();
    const activationEmail = emails.find((e) => e.to === email);
    expect(activationEmail).toBeTruthy();
    expect(activationEmail?.url).toContain('/individuals/activate?token=');

    // Learner profiles exist.
    const profiles = await withSystem((tx) =>
      tx.learnerProfile.findMany({ where: { owner: { email } } }),
    );
    expect(profiles).toHaveLength(2);
  });

  it('rejects duplicate email and enforces the learner profile cap', async () => {
    const email = `onb-${unique}-b@test.local`;
    // Create first.
    const first = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'أول', email, learners: [{ name: 'ابن' }] });
    expect(first.status).toBe(201);

    // Duplicate.
    const dup = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'ثاني', email, learners: [{ name: 'ابن' }] });
    expect(dup.status).toBe(409);

    // Cap: 11 learners.
    const over = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        name: 'كثير',
        email: `onb-${unique}-c@test.local`,
        learners: Array.from({ length: 11 }, (_, i) => ({ name: `متعلّم ${i + 1}` })),
      });
    expect(over.status).toBe(400);
  });

  it('rejects staff without INDIVIDUALS_MANAGE', async () => {
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ name: 'غير مصرح', email: `onb-${unique}-x@test.local`, learners: [{ name: 'ابن' }] });
    expect(res.status).toBe(403);
  });

  it('activates the account through the emailed token (public, no staff auth)', async () => {
    const email = `onb-${unique}-d@test.local`;
    const create = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'قابل للتفعيل', email, learners: [{ name: 'المتعلم' }] });
    expect(create.status).toBe(201);

    // Extract the token from the captured email URL.
    const emails = __getSentEmailsForTests();
    const activationEmail = emails.filter((e) => e.to === email).pop();
    expect(activationEmail?.url).toBeTruthy();
    const token = new URL(activationEmail!.url as string).searchParams.get('token') as string;

    // The buyer sets their password through the public activation endpoint.
    const activate = await request(app)
      .post('/api/v1/storefront/onboarding/activate')
      .send({ token, newPassword: 'NewPassword123!' });
    expect(activate.status).toBe(204);

    // The customer is now verified with a real password.
    const customer = await withSystem(async (tx) =>
      tx.directCustomer.findUnique({ where: { email } }),
    );
    expect(customer?.emailVerifiedAt).toBeTruthy();
    expect(await comparePassword('NewPassword123!', customer!.passwordHash)).toBe(true);

    // Token is single-use.
    const replay = await request(app)
      .post('/api/v1/storefront/onboarding/activate')
      .send({ token, newPassword: 'Another123!' });
    expect(replay.status).toBe(400);

    // The buyer can now log in.
    const login = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'NewPassword123!' });
    expect(login.status).toBe(200);
  });

  it('asks the buyer for their details on activation and saves only their own learners', async () => {
    const auth = { Authorization: `Bearer ${financeToken}` };
    const invite = async (suffix: string) => {
      const email = `details-${suffix}-${unique}@test.local`;
      const created = await request(app)
        .post('/api/v1/storefront/admin/onboarding/create-customer')
        .set(auth)
        .send({ name: 'ولي الأمر', email, learners: [{ name: 'طالب' }] })
        .expect(201);
      const sent = __getSentEmailsForTests().filter((item) => item.to === email).pop();
      const token = new URL(sent!.url as string).searchParams.get('token') as string;
      return { email, token, learnerId: created.body.learners[0].id as string };
    };
    const first = await invite('a');
    const other = await invite('b');
    const activate = '/api/v1/storefront/onboarding/activate';

    const details = await request(app)
      .post('/api/v1/storefront/onboarding/activation-details')
      .send({ token: first.token })
      .expect(200);
    expect(details.body).toMatchObject({ email: first.email, phone: null, learners: [{ id: first.learnerId, grade: null }] });

    const filled = { token: first.token, newPassword: 'NewPassword123!', name: 'اسم محدث', phone: '+966 50 000 0000' };
    // Wrong digit count, wrong prefix and a missing country code are all rejected.
    for (const phone of ['+96650000000', '+966400000000', '0500000000']) {
      await request(app).post(activate).send({ ...filled, phone }).expect(400);
    }
    // Another customer's learner is rejected, and the whole activation rolls back.
    await request(app).post(activate)
      .send({ ...filled, learners: [{ id: other.learnerId, name: 'دخيل', grade: '5' }] })
      .expect(404);
    await request(app).post(activate)
      .send({ ...filled, learners: [{ id: first.learnerId, name: 'طالب محدث', grade: 'الرابع' }] })
      .expect(204);

    const saved = await withSystem((tx) => tx.directCustomer.findUniqueOrThrow({
      where: { email: first.email }, include: { learnerProfiles: true },
    }));
    expect(saved).toMatchObject({ name: 'اسم محدث', phone: '+966500000000' });
    expect(saved.learnerProfiles[0]).toMatchObject({ name: 'طالب محدث', grade: 'الرابع' });
    await request(app).post('/api/v1/storefront/onboarding/activation-details').send({ token: first.token }).expect(400);
  });

  it('emails the setup link when a customer without a password asks to sign in', async () => {
    const auth = { Authorization: `Bearer ${financeToken}` };
    const email = `firstlogin-${unique}@test.local`;
    const created = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set(auth)
      .send({ name: 'أول دخول', email, learners: [{ name: 'طالب' }] })
      .expect(201);
    // Manual approval confirms the email but leaves the account without a password.
    await request(app)
      .post('/api/v1/storefront/admin/onboarding/approve-customer')
      .set(auth)
      .send({ customerId: created.body.customerId })
      .expect(204);

    const count = () => __getSentEmailsForTests().filter((item) => item.to === email).length;
    const before = count();
    await request(app).post('/api/v1/storefront/auth/forgot-password').send({ email }).expect(200);
    await expect.poll(count).toBe(before + 1);
    const link = __getSentEmailsForTests().filter((item) => item.to === email).pop()!.url as string;
    expect(link).toContain('/individuals/activate');

    await request(app)
      .post('/api/v1/storefront/onboarding/activate')
      .send({ token: new URL(link).searchParams.get('token'), newPassword: 'NewPassword123!' })
      .expect(204);
    await request(app).post('/api/v1/auth/individual/login').send({ email, password: 'NewPassword123!' }).expect(200);
    const customer = await withSystem((tx) => tx.directCustomer.findUniqueOrThrow({ where: { email } }));
    expect(customer.needsSetup).toBe(false);
  });

  it('bulk imports customers from CSV with grouping, grants, and duplicate detection', async () => {
    const csv = [
      'customer_name,customer_email,learner_name,grade,course_id,period_months',
      `أحمد, onb-${unique}-e@test.local, ابن الأول, الخامس, ${courseId}, 3`,
      `أحمد, onb-${unique}-e@test.local, ابنة الثانية, الثالث, ${courseId}, 3`,
      `فاطمة, onb-${unique}-f@test.local, نفسها, , , 6`,
      `مكرر, onb-${unique}-a@test.local, ابن, , , 3`,
    ].join('\n');

    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(2);
    expect(res.body.failed).toBe(0);
    expect(res.body.errors).toHaveLength(0);
    expect(res.body.skipped[0].reason).toContain('موجود');

    // The grouped customer has 2 learner profiles.
    const grouped = await withSystem(async (tx) => {
      const customer = await tx.directCustomer.findUnique({
        where: { email: `onb-${unique}-e@test.local` },
      });
      return customer
        ? {
            profiles: await tx.learnerProfile.count({ where: { ownerId: customer.id } }),
            entitlements: await tx.courseEntitlement.count({
              where: { learnerProfile: { ownerId: customer.id }, courseId },
            }),
          }
        : null;
    });
    expect(grouped?.profiles).toBe(2);
    // Both learners got grants from the course_id column.
    expect(grouped?.entitlements).toBe(2);

    // The no-course customer has no entitlements.
    const noCourse = await withSystem(async (tx) => {
      const customer = await tx.directCustomer.findUnique({
        where: { email: `onb-${unique}-f@test.local` },
      });
      return customer
        ? await tx.courseEntitlement.count({ where: { learnerProfile: { ownerId: customer.id } } })
        : -1;
    });
    expect(noCourse).toBe(0);
  });

  it('resends the activation email for an unverified customer only', async () => {
    const email = `onb-${unique}-g@test.local`;
    const create = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'إعادة إرسال', email, learners: [{ name: 'المتعلم' }] });
    expect(create.status).toBe(201);

    // Resend for unverified works.
    const resend = await request(app)
      .post('/api/v1/storefront/admin/onboarding/resend-activation')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ customerId: create.body.customerId });
    expect(resend.status).toBe(204);

    // Now verify the customer and try to resend again.
    await withSystem((tx) =>
      tx.directCustomer.update({
        where: { email },
        data: { emailVerifiedAt: new Date() },
      }),
    );
    const resendAgain = await request(app)
      .post('/api/v1/storefront/admin/onboarding/resend-activation')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ customerId: create.body.customerId });
    expect(resendAgain.status).toBe(400);
  });

  it('lets staff approve an unverified customer once, without setting a password', async () => {
    const email = `approve-${unique}@test.local`;
    const auth = { Authorization: `Bearer ${financeToken}` };
    const created = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set(auth)
      .send({ email, name: 'اعتماد يدوي', learners: [{ name: 'طالب' }] });
    expect(created.status).toBe(201);
    const body = { customerId: created.body.customerId };
    const path = '/api/v1/storefront/admin/onboarding/approve-customer';

    await request(app).post(path).set('Authorization', `Bearer ${outsiderToken}`).send(body).expect(403);
    await request(app).post(path).set(auth).send(body).expect(204);
    await request(app).post(path).set(auth).send(body).expect(400);

    const customer = await withSystem((tx) => tx.directCustomer.findUniqueOrThrow({ where: { email } }));
    expect(customer.emailVerifiedAt).not.toBeNull();
  });

  it('lists ALL customers (including no-order) with real verification status', async () => {
    const email = `onb-${unique}-h@test.local`;
    const create = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'بدون طلب', email, learners: [{ name: 'المتعلم' }] });
    expect(create.status).toBe(201);

    const list = await request(app)
      .get('/api/v1/storefront/admin/onboarding/customers?page=1&pageSize=100')
      .set('Authorization', `Bearer ${financeToken}`);
    expect(list.status).toBe(200);
    const items = list.body.items as Array<{ id: string; email: string; emailVerifiedAt: string | null; learnerCount: number }>;
    const noOrder = items.find((c) => c.email === email);
    expect(noOrder).toBeTruthy();
    expect(noOrder?.emailVerifiedAt).toBeNull();
    expect(noOrder?.learnerCount).toBe(1);

    const verified = items.find((c) => c.email === `onb-${unique}-g@test.local`);
    expect(verified).toBeTruthy();
    expect(verified?.emailVerifiedAt).toBeTruthy();
  });

  it('creates a manual grant from the grants array (not silently ignored)', async () => {
    const email = `onb-${unique}-i@test.local`;
    const create = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        name: 'منح مجانية',
        email,
        learners: [{ name: 'المتعلم' }],
        grants: [{ courseId, learnerIndex: 0, periodMonths: 2 }],
      });
    expect(create.status).toBe(201);
    expect(create.body.grantCount).toBe(1);
    const entitlements = await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { learnerProfile: { owner: { email } }, courseId, source: 'MANUAL' } }),
    );
    expect(entitlements).toBe(1);
  });

  it('reviews conflicting grant periods, skips identical grants and rejects >10 learners', async () => {
    const rows = ['3', '6'].map((periodMonths, index) => ({
      line: index + 2, name: 'متعدد, مثال', email: `onb-${unique}-j@test.local`,
      learnerName: 'نفس المتعلم', grade: 'الخامس', courseId, periodMonths,
    }));
    const preview = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers/preview')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ rows });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ ready: 0, errors: [{ line: 2 }, { line: 3 }] });

    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ rows: rows.map((row) => ({ ...row, periodMonths: '3' })) });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(1);
    expect(res.body.skipped).toEqual([{ line: 3, reason: 'صف مطابق مكرّر في الملف' }]);
    const state = await withSystem(async (tx) => {
      const customer = await tx.directCustomer.findUnique({ where: { email: `onb-${unique}-j@test.local` } });
      if (!customer) return null;
      return {
        name: customer.name,
        profiles: await tx.learnerProfile.count({ where: { ownerId: customer.id } }),
        entitlements: await tx.courseEntitlement.count({ where: { learnerProfile: { ownerId: customer.id } } }),
      };
    });
    expect(state?.name).toBe('متعدد, مثال');
    expect(state?.profiles).toBe(1);
    expect(state?.entitlements).toBe(1);

    const big = ['customer_name,customer_email,learner_name,grade,course_id,period_months'];
    for (let i = 0; i < 11; i++) big.push(`كبير, onb-${unique}-k@test.local, متعلم ${i}, , , 3`);
    const over = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv: big.join('\n') });
    expect(over.status).toBe(200);
    expect(over.body.created).toBe(0);
    expect(over.body.failed).toBe(1);
    expect(over.body.errors[0].reason).toContain('الحد');
    const created = await withSystem((tx) => tx.directCustomer.findUnique({ where: { email: `onb-${unique}-k@test.local` } }));
    expect(created).toBeNull();
  });

  it('rejects creating an order for a draft course (purchasability guard)', async () => {
    await withSystem((tx) => tx.course.update({ where: { id: courseId }, data: { status: 'DRAFT' } }));
    try {
      const res = await request(app)
        .post('/api/v1/storefront/admin/onboarding/create-customer')
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ name: 'مسودة', email: `onb-${unique}-draft@test.local`, learners: [{ name: 'متعلم' }], order: { courseId, seats: [{ learnerIndex: 0 }] } });
      expect(res.status).toBe(400);
      const created = await withSystem((tx) => tx.directCustomer.findUnique({ where: { email: `onb-${unique}-draft@test.local` } }));
      expect(created).toBeNull();
    } finally {
      await withSystem((tx) => tx.course.update({ where: { id: courseId }, data: { status: 'PUBLISHED' } }));
    }
  });

  it('manual grants: two grants for the same learnerIndex succeed (identity reused)', async () => {
    const email = `onb-${unique}-m@test.local`;
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        name: 'Duplicate grants',
        email,
        learners: [{ name: 'Learner One' }],
        grants: [
          { courseId, learnerIndex: 0, periodMonths: 2 },
          { courseId, learnerIndex: 0, periodMonths: 3 },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.grantCount).toBe(2);
    const count = await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { learnerProfile: { owner: { email } }, courseId, source: 'MANUAL' } }),
    );
    expect(count).toBe(2);
  });

  it('does not create accounts with invalid grant periods', async () => {
    const csv = [
      'customer_name,customer_email,learner_name,grade,course_id,period_months',
      `BadNeg, onb-${unique}-n@test.local, Learner, , ${courseId}, -1`,
      `BadTxt, onb-${unique}-o@test.local, Learner, , ${courseId}, abc`,
    ].join('\n');
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: 0, failed: 2 });
    expect(res.body.errors.every((error: { reason: string }) => error.reason.includes('مدة الاشتراك'))).toBe(true);
    const customers = await withSystem((tx) => tx.directCustomer.count({
      where: { email: { in: [`onb-${unique}-n@test.local`, `onb-${unique}-o@test.local`] } },
    }));
    expect(customers).toBe(0);
  });

  it('activation rejects a stale/resent token after account is already verified', async () => {
    const email = `onb-${unique}-p@test.local`;
    const create = await request(app)
      .post('/api/v1/storefront/admin/onboarding/create-customer')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ name: 'Stale token', email, learners: [{ name: 'Learner' }] });
    expect(create.status).toBe(201);

    const firstEmail = __getSentEmailsForTests().filter((e) => e.to === email).pop();
    const firstToken = new URL(firstEmail!.url as string).searchParams.get('token') as string;

    // Resend to generate a second token.
    const resend = await request(app)
      .post('/api/v1/storefront/admin/onboarding/resend-activation')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ customerId: create.body.customerId });
    expect(resend.status).toBe(204);
    const secondEmail = __getSentEmailsForTests().filter((e) => e.to === email).pop();
    const secondToken = new URL(secondEmail!.url as string).searchParams.get('token') as string;
    expect(secondToken).not.toBe(firstToken);

    // Activate with the newer token.
    const activate = await request(app)
      .post('/api/v1/storefront/onboarding/activate')
      .send({ token: secondToken, newPassword: 'NewPassword123!' });
    expect(activate.status).toBe(204);

    // The stale first token must NOT overwrite the activated password.
    const stale = await request(app)
      .post('/api/v1/storefront/onboarding/activate')
      .send({ token: firstToken, newPassword: 'Hacked123!' });
    expect(stale.status).toBe(400);

    const login = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'NewPassword123!' });
    expect(login.status).toBe(200);
    const bad = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'Hacked123!' });
    expect(bad.status).toBe(401);
  });

  it('bulk import reports malformed course_id as row error without aborting valid rows', async () => {
    const csv = [
      'customer_name,customer_email,learner_name,grade,course_id,period_months',
      `BadCourse, onb-${unique}-q@test.local, Learner, , not-a-uuid, 3`,
      `Good, onb-${unique}-r@test.local, Learner, , , 3`,
    ].join('\n');
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv });
    expect(res.status).toBe(200);
    // malformed course_id is a row-level error
    expect(res.body.errors.some((e) => String(e.reason).includes('معرّف الدورة غير صالح'))).toBe(true);
    // unrelated valid customer still created
    const good = await withSystem((tx) => tx.directCustomer.findUnique({ where: { email: `onb-${unique}-r@test.local` } }));
    expect(good).toBeTruthy();
  });

  it('bulk import accepts mixed-case course UUIDs for grants', async () => {
    const csv = [
      'customer_name,customer_email,learner_name,grade,course_id,period_months',
      `Case, onb-${unique}-s@test.local, Learner, , ${courseId.toUpperCase()}, 3`,
    ].join('\n');
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(1);
    expect(res.body.errors).toHaveLength(0);
    const entitlements = await withSystem(async (tx) => {
      const c = await tx.directCustomer.findUnique({ where: { email: `onb-${unique}-s@test.local` } });
      return c ? tx.courseEntitlement.count({ where: { learnerProfile: { ownerId: c.id }, courseId } }) : -1;
    });
    expect(entitlements).toBe(1);
  });

  it('bulk import does not skip a headerless row whose email contains "email"', async () => {
    const csv = `Buyer Name, buyer.email-${unique}@test.local, Learner One, , , 3`;
    const res = await request(app)
      .post('/api/v1/storefront/admin/onboarding/import-customers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send({ csv });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(1);
    expect(res.body.failed).toBe(0);
    const created = await withSystem((tx) => tx.directCustomer.findUnique({ where: { email: `buyer.email-${unique}@test.local` } }));
    expect(created).toBeTruthy();
  });
});
