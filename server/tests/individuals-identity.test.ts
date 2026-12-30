import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';
import { resetLoginBackoff } from '../src/utils/login-backoff.js';
import {
  __clearSentEmailsForTests,
  __getSentEmailsForTests,
} from '../src/modules/individuals/mailer.js';
import {
  POLICY_VERSION,
  setIndividualsEnabledForTests,
} from '../src/modules/individuals/individuals.constants.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();

/** Creates a signed-up AND email-verified customer; returns the email. */
async function verifiedCustomer(password = 'Password123!'): Promise<string> {
  const email = `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`;
  const signup = await request(app).post('/api/v1/storefront/auth/signup').send({
    email,
    password,
    name: 'مشترٍ تجريبي',
    policyVersion: POLICY_VERSION,
  });
  expect(signup.status).toBe(201);
  const emails = __getSentEmailsForTests();
  const last = emails[emails.length - 1];
  expect(last?.url).toContain('/individuals/verify-email?token=');
  const token = new URL(last.url as string).searchParams.get('token') as string;
  const verify = await request(app).post('/api/v1/storefront/auth/verify-email').send({ token });
  expect(verify.status).toBe(204);
  return email;
}

async function loginCustomer(email: string, password = 'Password123!') {
  const res = await request(app).post('/api/v1/auth/individual/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body as {
    session: { accessToken: string; refreshToken: string };
    profiles: Array<{ id: string; name: string; userId: string | null }>;
  };
}

let customerA = '';
let customerB = '';
let staffEmail = '';

beforeAll(async () => {
  resetLoginBackoff();
  __clearSentEmailsForTests();
  customerA = await verifiedCustomer();
  customerB = await verifiedCustomer('OtherPass123!');
  staffEmail = `staff-${unique}@test.local`;
  await withSystem(async (tx) => {
    await tx.user.create({
      data: {
        email: staffEmail,
        name: 'موظف تجريبي',
        passwordHash: await hashPassword('StaffPass123!'),
        globalRole: 'NONE',
      },
    });
  });
});

afterAll(async () => {
  setIndividualsEnabledForTests(true);
  await withSystem(async (tx) => {
    const customers = await tx.directCustomer.findMany({
      where: { email: { startsWith: `buyer-${unique}` } },
      select: { id: true },
    });
    const ids = customers.map((customer) => customer.id);
    if (ids.length > 0) {
      // Profiles first (owner FK is RESTRICT); their learner sessions cascade away.
      await tx.learnerProfile.deleteMany({ where: { ownerId: { in: ids } } });
      await tx.auditLog.deleteMany({ where: { actorCustomerId: { in: ids } } });
      await tx.directCustomer.deleteMany({ where: { id: { in: ids } } });
    }
    // Compatibility learner identities + staff and backoff fixtures. Audit
    // rows reference actors with RESTRICT, so they are removed first.
    const fixtureUsers = await tx.user.findMany({
      where: {
        OR: [
          { email: { startsWith: 'direct.', endsWith: '@direct.alif.internal' } },
          { email: staffEmail },
          { email: { startsWith: `locked-student-${unique}` } },
          { email: { startsWith: `switch-student-${unique}` } },
        ],
      },
      select: { id: true },
    });
    const fixtureUserIds = fixtureUsers.map((user) => user.id);
    if (fixtureUserIds.length > 0) {
      await tx.auditLog.deleteMany({ where: { actorId: { in: fixtureUserIds } } });
      await tx.user.deleteMany({ where: { id: { in: fixtureUserIds } } });
    }
    await tx.school.deleteMany({ where: { code: { startsWith: `BKO${unique}` } } });
  });
  await prisma.$disconnect();
});

describe('individuals identity (unified plan PR-1)', () => {
  it('signup captures consent, queues the verification email, and never returns the raw token', async () => {
    __clearSentEmailsForTests();
    const email = `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`;
    const res = await request(app).post('/api/v1/storefront/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'مشترٍ جديد',
      policyVersion: POLICY_VERSION,
    });
    expect(res.status).toBe(201);
    expect(res.body.needsVerification).toBe(true);
    expect(res.body.customer.email).toBe(email.toLowerCase());
    expect(res.body).not.toHaveProperty('token');
    expect(res.body).not.toHaveProperty('verificationToken');

    const emails = __getSentEmailsForTests();
    expect(emails[emails.length - 1]?.to).toBe(email.toLowerCase());
    expect(emails[emails.length - 1]?.url).toContain('/individuals/verify-email?token=');

    const duplicate = await request(app).post('/api/v1/storefront/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'مشترٍ مكرر',
      policyVersion: POLICY_VERSION,
    });
    expect(duplicate.status).toBe(409);

    const stalePolicy = await request(app).post('/api/v1/storefront/auth/signup').send({
      email: `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`,
      password: 'Password123!',
      name: 'نسخة قديمة',
      policyVersion: '1999-01-01',
    });
    expect(stalePolicy.status).toBe(400);
  });

  it('login is gated on verification with uniform credential errors', async () => {
    __clearSentEmailsForTests();
    const email = `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`;
    const signup = await request(app).post('/api/v1/storefront/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'غير مؤكد',
      policyVersion: POLICY_VERSION,
    });
    expect(signup.status).toBe(201);

    const gated = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'Password123!' });
    expect(gated.status).toBe(403);

    const wrongPassword = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'WrongPass123!' });
    expect(wrongPassword.status).toBe(401);

    const unknownEmail = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: `ghost-${unique}@test.local`, password: 'Whatever123!' });
    expect(unknownEmail.status).toBe(401);
    // Enumeration-safe: unknown email and wrong password are indistinguishable.
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);

    const badToken = await request(app)
      .post('/api/v1/storefront/auth/verify-email')
      .send({ token: 'f'.repeat(64) });
    expect(badToken.status).toBe(400);

    // Verifying unlocks login.
    const emails = __getSentEmailsForTests();
    const token = new URL(emails[emails.length - 1]?.url ?? '').searchParams.get('token') as string;
    const verify = await request(app)
      .post('/api/v1/storefront/auth/verify-email')
      .send({ token });
    expect(verify.status).toBe(204);
    const unlocked = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email, password: 'Password123!' });
    expect(unlocked.status).toBe(200);
    const reused = await request(app)
      .post('/api/v1/storefront/auth/verify-email')
      .send({ token });
    expect(reused.status).toBe(400);
  });

  it('customer refresh rotates sessions; logout revokes them', async () => {
    const login = await loginCustomer(customerA);
    const refreshed = await request(app)
      .post('/api/v1/storefront/auth/refresh')
      .send({ refreshToken: login.session.refreshToken });
    expect(refreshed.status).toBe(200);

    const replay = await request(app)
      .post('/api/v1/storefront/auth/refresh')
      .send({ refreshToken: login.session.refreshToken });
    expect(replay.status).toBe(401);

    const me = await request(app)
      .get('/api/v1/storefront/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.customer.email).toBe(customerA);

    const logout = await request(app)
      .post('/api/v1/storefront/auth/logout')
      .send({ refreshToken: refreshed.body.refreshToken });
    expect(logout.status).toBe(204);

    const afterLogout = await request(app)
      .get('/api/v1/storefront/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`);
    expect(afterLogout.status).toBe(401);
  });

  it('token surfaces are isolated in both directions', async () => {
    const customer = await loginCustomer(customerA);

    // Customer token on a staff route.
    const asStaff = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customer.session.accessToken}`);
    expect(asStaff.status).toBe(401);

    // Staff token on a customer route.
    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: staffEmail, password: 'StaffPass123!' });
    expect(staffLogin.status).toBe(200);
    const asCustomer = await request(app)
      .get('/api/v1/storefront/me')
      .set('Authorization', `Bearer ${staffLogin.body.accessToken}`);
    expect(asCustomer.status).toBe(401);

    const anonymous = await request(app).get('/api/v1/storefront/me');
    expect(anonymous.status).toBe(401);
  });

  it('learner profiles are ownership-checked and capped', async () => {
    const customer = await loginCustomer(customerA);
    const auth = `Bearer ${customer.session.accessToken}`;

    const created = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', auth)
      .send({ name: 'ابني الأول', grade: 'الخامس' });
    expect(created.status).toBe(201);
    expect(created.body.userId).toBeNull();

    const updated = await request(app)
      .patch(`/api/v1/storefront/me/learner-profiles/${created.body.id}`)
      .set('Authorization', auth)
      .send({ name: 'ابني الأول المعدل' });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe('ابني الأول المعدل');

    // Cross-customer access is indistinguishable from a missing profile.
    const other = await loginCustomer(customerB, 'OtherPass123!');
    const foreign = await request(app)
      .patch(`/api/v1/storefront/me/learner-profiles/${created.body.id}`)
      .set('Authorization', `Bearer ${other.session.accessToken}`)
      .send({ name: 'محاولة اختراق' });
    expect(foreign.status).toBe(404);

    // The cap matches the checkout seat limit (10); customer B starts empty,
    // so this test is independent of profile creation in the tests above.
    const capOwner = await loginCustomer(customerB, 'OtherPass123!');
    const capAuth = `Bearer ${capOwner.session.accessToken}`;
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post('/api/v1/storefront/me/learner-profiles')
        .set('Authorization', capAuth)
        .send({ name: `ملف إضافي ${i + 1}` });
      expect(res.status).toBe(201);
    }
    const overCap = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', capAuth)
      .send({ name: 'ملف فائض' });
    expect(overCap.status).toBe(409);
  });

  it('select-profile mints a learner session through the compatibility tenant', async () => {
    const customer = await loginCustomer(customerA);
    const auth = `Bearer ${customer.session.accessToken}`;
    const list = await request(app)
      .get('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', auth);
    const profile = list.body[0];

    // Ownership guard on select-profile.
    const other = await loginCustomer(customerB, 'OtherPass123!');
    const foreign = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${other.session.accessToken}`)
      .send({ learnerProfileId: profile.id });
    expect(foreign.status).toBe(404);

    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', auth)
      .send({ learnerProfileId: profile.id });
    expect(select.status).toBe(200);
    expect(select.body.user.schoolRole).toBe('STUDENT');
    expect(select.body.user.scope).toBe('individual');
    expect(select.body.user.learnerProfileId).toBe(profile.id);
    expect(select.body.user.schoolId).toBeDefined();

    // The learner token rides the standard student pipeline unchanged.
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${select.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.memberships[0].school.name).toBe('التعلم الفردي — منصة ألف');
    expect(me.body.memberships[0].studentCode).toBeNull();

    // Compatibility identity invariants: synthetic email, no student code,
    // tenant flagged, code login impossible for this identity.
    const state = await withSystem(async (tx) => {
      const membership = await tx.schoolMembership.findFirst({
        where: { user: { id: select.body.user.id } },
        select: {
          studentCode: true,
          school: { select: { isDirectTenant: true } },
          user: { select: { email: true } },
        },
      });
      return membership;
    });
    expect(state?.studentCode).toBeNull();
    expect(state?.school.isDirectTenant).toBe(true);
    expect(state?.user.email.endsWith('@direct.alif.internal')).toBe(true);

    const emailLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: state?.user.email as string, password: 'anything-123' });
    expect(emailLogin.status).toBe(401);
  });

  it('learner refresh preserves the individual context; profile deletion kills sessions', async () => {
    const customer = await loginCustomer(customerA);
    const auth = `Bearer ${customer.session.accessToken}`;
    const created = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', auth)
      .send({ name: 'قابل للحذف' });
    expect(created.status).toBe(201);

    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', auth)
      .send({ learnerProfileId: created.body.id });
    expect(select.status).toBe(200);

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: select.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.user.scope).toBe('individual');
    expect(refreshed.body.user.learnerProfileId).toBe(created.body.id);

    // Ownership integrity: deleting the profile cascades its sessions away.
    await withSystem((tx) => tx.learnerProfile.delete({ where: { id: created.body.id } }));
    const deadRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: select.body.refreshToken });
    expect(deadRefresh.status).toBe(401);
    const deadAccess = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${select.body.accessToken}`);
    expect(deadAccess.status).toBe(401);
  });

  it('blocks orders until the email is verified, and a password reset verifies it', async () => {
    const email = `buyer-${unique}-unverified@test.local`;
    const signup = await request(app).post('/api/v1/storefront/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'Unverified Buyer',
      policyVersion: '2026-12-11',
    });
    expect(signup.status).toBe(201);
    const order = () =>
      request(app)
        .post('/api/v1/storefront/orders')
        .set('Authorization', `Bearer ${signup.body.accessToken}`)
        .send({});
    expect((await order()).status).toBe(403);

    // The verification link is lost or expired: recovery must not need staff.
    __clearSentEmailsForTests();
    await request(app).post('/api/v1/storefront/auth/forgot-password').send({ email }).expect(200);
    const url = __getSentEmailsForTests().at(-1)?.url ?? '';
    const token = new URL(url).searchParams.get('token') as string;
    await request(app)
      .post('/api/v1/storefront/auth/reset-password')
      .send({ token, newPassword: 'NewPass456!' })
      .expect(204);

    await loginCustomer(email, 'NewPass456!');
  });

  it('password reset revokes sessions and stays enumeration-safe', async () => {
    __clearSentEmailsForTests();
    const forgot = await request(app)
      .post('/api/v1/storefront/auth/forgot-password')
      .send({ email: customerB });
    expect(forgot.status).toBe(200);

    const ghost = await request(app)
      .post('/api/v1/storefront/auth/forgot-password')
      .send({ email: `missing-${unique}@test.local` });
    expect(ghost.status).toBe(200);
    expect(ghost.body).toEqual(forgot.body);

    const emails = __getSentEmailsForTests();
    const resetUrl = emails[emails.length - 1]?.url ?? '';
    expect(resetUrl).toContain('/individuals/reset-password?token=');
    const token = new URL(resetUrl).searchParams.get('token') as string;

    const before = await loginCustomer(customerB, 'OtherPass123!');

    // An attacker holding the old credentials may already own a learner
    // session; password recovery must end that access too (review fix 2).
    const meBefore = await request(app)
      .get('/api/v1/storefront/me')
      .set('Authorization', `Bearer ${before.session.accessToken}`);
    const learnerProfileId = (meBefore.body.profiles as Array<{ id: string }>)[0].id;
    const learner = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${before.session.accessToken}`)
      .send({ learnerProfileId });
    expect(learner.status).toBe(200);

    const reset = await request(app)
      .post('/api/v1/storefront/auth/reset-password')
      .send({ token, newPassword: 'NewPass456!' });
    expect(reset.status).toBe(204);

    // Every open session died with the password change — including the learner
    // sessions living in the separate RefreshToken table.
    const learnerAccess = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${learner.body.accessToken}`);
    expect(learnerAccess.status).toBe(401);
    const learnerRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: learner.body.refreshToken });
    expect(learnerRefresh.status).toBe(401);

    const oldSession = await request(app)
      .get('/api/v1/storefront/me')
      .set('Authorization', `Bearer ${before.session.accessToken}`);
    expect(oldSession.status).toBe(401);

    const oldPassword = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerB, password: 'OtherPass123!' });
    expect(oldPassword.status).toBe(401);

    const newPassword = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerB, password: 'NewPass456!' });
    expect(newPassword.status).toBe(200);

    // Tokens are single-use.
    const replay = await request(app)
      .post('/api/v1/storefront/auth/reset-password')
      .send({ token, newPassword: 'Again789!' });
    expect(replay.status).toBe(400);
  });

  it('select-profile enforces email verification; unverified access only resends', async () => {
    __clearSentEmailsForTests();
    const email = `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`;
    const signup = await request(app).post('/api/v1/storefront/auth/signup').send({
      email,
      password: 'Password123!',
      name: 'غير مؤكد كامل',
      policyVersion: POLICY_VERSION,
    });
    expect(signup.status).toBe(201);
    const auth = `Bearer ${signup.body.accessToken}`;

    // Unverified customer access is retained for identity housekeeping:
    // resending the verification email and preparing learner profiles.
    const resend = await request(app)
      .post('/api/v1/storefront/auth/resend-verification')
      .set('Authorization', auth);
    expect(resend.status).toBe(204);
    const created = await request(app)
      .post('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', auth)
      .send({ name: 'ابن غير المؤكد' });
    expect(created.status).toBe(201);

    // ...but it can never mint a learner session (review fix 1).
    const blocked = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', auth)
      .send({ learnerProfileId: created.body.id });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.message).toBe('يجب تأكيد بريدك الإلكتروني أولاً');

    // Verifying unlocks the exact same flow.
    const emails = __getSentEmailsForTests();
    const token = new URL(emails[emails.length - 1]?.url ?? '').searchParams.get('token') as string;
    const verify = await request(app)
      .post('/api/v1/storefront/auth/verify-email')
      .send({ token });
    expect(verify.status).toBe(204);
    const select = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', auth)
      .send({ learnerProfileId: created.body.id });
    expect(select.status).toBe(200);
    expect(select.body.user.scope).toBe('individual');
  });

  it('student code login gets exponential backoff per code', async () => {
    resetLoginBackoff();
    const wrongCode = 'ALF-AAAA-BBBB';
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/student-login')
        .send({ code: wrongCode });
      expect(res.status).toBe(401);
    }
    const locked = await request(app).post('/api/v1/auth/student-login').send({ code: wrongCode });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS');

    // A valid code is unaffected by failures of a different code.
    const code = generateStudentCode();
    const schoolCode = `BKO${unique}`;
    await withSystem(async (tx) => {
      const school = await tx.school.create({ data: { name: 'مدرسة القفل', code: schoolCode } });
      const student = await tx.user.create({
        data: {
          email: `locked-student-${unique}@test.local`,
          name: 'طالب القفل',
          passwordHash: await hashPassword(randomUUID()),
          globalRole: 'NONE',
        },
      });
      await tx.schoolMembership.create({
        data: {
          userId: student.id,
          schoolId: school.id,
          role: 'STUDENT',
          status: 'ACTIVE',
          studentCode: code,
        },
      });
    });
    const valid = await request(app).post('/api/v1/auth/student-login').send({ code });
    expect(valid.status).toBe(200);
    expect(valid.body.user.schoolRole).toBe('STUDENT');
  });

  it('the kill switch disables the channel without touching data', async () => {
    // Issue a learner session while the channel is enabled.
    const customer = await loginCustomer(customerA);
    const list = await request(app)
      .get('/api/v1/storefront/me/learner-profiles')
      .set('Authorization', `Bearer ${customer.session.accessToken}`);
    const learner = await request(app)
      .post('/api/v1/auth/individual/select-profile')
      .set('Authorization', `Bearer ${customer.session.accessToken}`)
      .send({ learnerProfileId: list.body[0].id });
    expect(learner.status).toBe(200);

    // A school student exists for the unaffected-channel comparison.
    const schoolCode = `BKO${unique}S`;
    const studentCode = generateStudentCode();
    await withSystem(async (tx) => {
      const school = await tx.school.create({ data: { name: 'مدرسة أثناء التعطيل', code: schoolCode } });
      const student = await tx.user.create({
        data: {
          email: `switch-student-${unique}@test.local`,
          name: 'طالب التعطيل',
          passwordHash: await hashPassword(randomUUID()),
          globalRole: 'NONE',
        },
      });
      await tx.schoolMembership.create({
        data: { userId: student.id, schoolId: school.id, role: 'STUDENT', status: 'ACTIVE', studentCode },
      });
    });

    setIndividualsEnabledForTests(false);
    try {
      // Existing individual access dies on authenticated routes (review fix 3)…
      const learnerMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${learner.body.accessToken}`);
      expect(learnerMe.status).toBe(403);
      // …and the shared refresh endpoint refuses to re-issue individual sessions.
      const learnerRefresh = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: learner.body.refreshToken });
      expect(learnerRefresh.status).toBe(403);
      const login = await request(app)
        .post('/api/v1/auth/individual/login')
        .send({ email: customerA, password: 'Password123!' });
      expect(login.status).toBe(403);
      const signup = await request(app)
        .post('/api/v1/storefront/auth/signup')
        .send({
          email: `buyer-${unique}-${randomUUID().slice(0, 6)}@test.local`,
          password: 'Password123!',
          name: 'أثناء التعطيل',
          policyVersion: POLICY_VERSION,
        });
      expect(signup.status).toBe(403);
      // School sessions are completely unaffected by the channel switch.
      const studentLogin = await request(app)
        .post('/api/v1/auth/student-login')
        .send({ code: studentCode });
      expect(studentLogin.status).toBe(200);
      const studentMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${studentLogin.body.accessToken}`);
      expect(studentMe.status).toBe(200);
    } finally {
      setIndividualsEnabledForTests(true);
    }
    // No data was touched: the individual session resumes where it left off.
    const learnerMeAfter = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${learner.body.accessToken}`);
    expect(learnerMeAfter.status).toBe(200);
    const learnerRefreshAfter = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: learner.body.refreshToken });
    expect(learnerRefreshAfter.status).toBe(200);
    const restored = await request(app)
      .post('/api/v1/auth/individual/login')
      .send({ email: customerA, password: 'Password123!' });
    expect(restored.status).toBe(200);
  });

  it('audit rows record customer actors for identity events', async () => {
    const rows = await withSystem(async (tx) => {
      const customer = await tx.directCustomer.findUnique({ where: { email: customerA } });
      const logs = await tx.auditLog.findMany({
        where: { actorCustomerId: customer?.id },
        select: { action: true, actorId: true },
      });
      return logs;
    });
    const actions = new Set(rows.map((row) => row.action));
    expect(actions.has('CUSTOMER_SIGNED_UP')).toBe(true);
    expect(actions.has('CUSTOMER_EMAIL_VERIFIED')).toBe(true);
    expect(actions.has('LEARNER_PROFILE_CREATED')).toBe(true);
    expect(actions.has('INDIVIDUAL_LOGIN')).toBe(true);
    expect(rows.every((row) => row.actorId === null)).toBe(true);
  });
});
