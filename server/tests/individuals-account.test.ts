import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { withSystem } from '../src/db.js';
import { ensureDirectSchool } from '../src/modules/individuals/direct-school.js';
import { __getSentEmailsForTests } from '../src/modules/individuals/mailer.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();
const PASSWORD = 'Account-pass-1';
const base = '/api/v1/storefront';

async function makeCustomer(suffix: string) {
  const email = `account-${suffix}-${unique}@test.local`;
  const customer = await withSystem(async (tx) => tx.directCustomer.create({
    data: { email, name: 'عميل الحساب', passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date() },
  }));
  return { id: customer.id, email };
}

async function signIn(email: string, password = PASSWORD) {
  const login = await request(app).post(`${base}/auth/login`).send({ email, password }).expect(200);
  const { accessToken, refreshToken } = login.body.session as { accessToken: string; refreshToken: string };
  return { auth: { Authorization: `Bearer ${accessToken}` }, refreshToken };
}

function linkToken(to: string): string {
  const sent = __getSentEmailsForTests().filter((item) => item.to === to && item.url).pop();
  return new URL(sent!.url as string).searchParams.get('token') as string;
}

beforeAll(async () => {
  await withSystem((tx) => ensureDirectSchool(tx));
});

describe('customer account', () => {
  it('requires a signed-in customer', async () => {
    await request(app).get(`${base}/me/account`).expect(401);
    await request(app).patch(`${base}/me`).send({ name: 'بدون دخول' }).expect(401);
    await request(app).post(`${base}/me/deletion-request`).expect(401);
  });

  it('updates the name and phone and rejects an invalid number', async () => {
    const me = await makeCustomer('details');
    const { auth } = await signIn(me.email);
    await request(app).patch(`${base}/me`).set(auth).send({ phone: '+96612' }).expect(400);
    await request(app).patch(`${base}/me`).set(auth).send({}).expect(400);
    await request(app).patch(`${base}/me`).set(auth).send({ name: 'اسم جديد', phone: '+966 50 000 0000' }).expect(204);
    const account = await request(app).get(`${base}/me/account`).set(auth).expect(200);
    expect(account.body.customer).toMatchObject({ name: 'اسم جديد', phone: '+966500000000' });
    expect(account.body.customer).not.toHaveProperty('passwordHash');
  });

  it('lists only the customer\'s own learners with their course access', async () => {
    const me = await makeCustomer('courses');
    const other = await makeCustomer('courses-other');
    const expiresAt = new Date(Date.now() + 86_400_000);
    await withSystem(async (tx) => {
      const course = await tx.course.create({ data: { title: `دورة الحساب ${unique}` } });
      for (const [ownerId, name] of [[me.id, 'ابني'], [other.id, 'غريب']] as const) {
        const learner = await tx.learnerProfile.create({ data: { ownerId, name } });
        await tx.courseEntitlement.create({
          data: { grantKey: `test:${randomUUID()}`, learnerProfileId: learner.id, courseId: course.id, source: 'MANUAL', expiresAt },
        });
      }
    });
    const { auth } = await signIn(me.email);
    const account = await request(app).get(`${base}/me/account`).set(auth).expect(200);
    expect(account.body.learners).toHaveLength(1);
    // A draft course has no public page, so no slug is offered.
    expect(account.body.learners[0]).toMatchObject({ name: 'ابني', courses: [{ status: 'ACTIVE', slug: null }] });
  });

  it('changes the password, keeping this session and ending the others', async () => {
    const me = await makeCustomer('password');
    const here = await signIn(me.email);
    const elsewhere = await signIn(me.email);
    await request(app).post(`${base}/me/password`).set(here.auth)
      .send({ currentPassword: 'wrong-password', newPassword: 'Changed-pass-2' }).expect(400);
    await request(app).post(`${base}/me/password`).set(here.auth)
      .send({ currentPassword: PASSWORD, newPassword: 'Changed-pass-2' }).expect(204);
    await request(app).get(`${base}/me/account`).set(here.auth).expect(200);
    await request(app).get(`${base}/me/account`).set(elsewhere.auth).expect(401);
    await signIn(me.email, 'Changed-pass-2');
  });

  it('changes the email only after the link sent to the new address is confirmed, once', async () => {
    const me = await makeCustomer('email');
    const taken = await makeCustomer('email-taken');
    const newEmail = `account-new-${unique}@test.local`;
    const { auth } = await signIn(me.email);
    const change = (body: object) => request(app).post(`${base}/me/email-change`).set(auth).send(body);
    await change({ newEmail, password: 'wrong-password' }).expect(400);
    await change({ newEmail: taken.email, password: PASSWORD }).expect(409);
    await change({ newEmail, password: PASSWORD }).expect(204);
    const pending = await request(app).get(`${base}/me/account`).set(auth).expect(200);
    expect(pending.body).toMatchObject({ pendingEmail: newEmail, customer: { email: me.email } });

    // A reset link already sent to the old address must stop working with the change.
    await request(app).post(`${base}/auth/forgot-password`).send({ email: me.email }).expect(200);
    await expect.poll(() => __getSentEmailsForTests().some((item) => item.to === me.email && item.url?.includes('reset-password'))).toBe(true);
    const resetToken = linkToken(me.email);

    const token = linkToken(newEmail);
    await request(app).post(`${base}/auth/confirm-email-change`).send({ token }).expect(200);
    await request(app).post(`${base}/auth/confirm-email-change`).send({ token }).expect(400);
    await request(app).post(`${base}/auth/reset-password`).send({ token: resetToken, newPassword: 'Stolen-pass-3' }).expect(400);
    await signIn(newEmail);
  });

  it('rejects an expired email link', async () => {
    const me = await makeCustomer('expired');
    const newEmail = `account-late-${unique}@test.local`;
    const { auth } = await signIn(me.email);
    await request(app).post(`${base}/me/email-change`).set(auth).send({ newEmail, password: PASSWORD }).expect(204);
    await withSystem((tx) => tx.customerEmailToken.updateMany({
      where: { customerId: me.id, purpose: 'CHANGE_EMAIL' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    }));
    await request(app).post(`${base}/auth/confirm-email-change`).send({ token: linkToken(newEmail) }).expect(400);
  });

  it('records and cancels a deletion request without deleting anything', async () => {
    const me = await makeCustomer('delete');
    const { auth } = await signIn(me.email);
    const read = () => withSystem((tx) => tx.directCustomer.findUniqueOrThrow({ where: { id: me.id } }));
    await request(app).post(`${base}/me/deletion-request`).set(auth).expect(204);
    const first = (await read()).deletionRequestedAt;
    expect(first).not.toBeNull();
    await request(app).post(`${base}/me/deletion-request`).set(auth).expect(204);
    expect((await read()).deletionRequestedAt).toEqual(first);
    await request(app).delete(`${base}/me/deletion-request`).set(auth).expect(204);
    expect((await read()).deletionRequestedAt).toBeNull();
  });
});
