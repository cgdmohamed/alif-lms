import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp();
const unique = randomUUID().slice(0, 8);
const ownerEmail = `inquiry-owner-${unique}@test.local`;
const submitterEmail = `lead-${unique}@test.local`;
let ownerId = '';
let ownerToken = '';

beforeAll(async () => {
  const passwordHash = await hashPassword('Inquiry123!');
  ownerId = (await withSystem((tx) => tx.user.create({
    data: {
      email: ownerEmail,
      name: 'مالك الطلبات',
      passwordHash,
      globalRole: 'PLATFORM_OWNER',
      globalRoles: { create: { role: 'PLATFORM_OWNER' } },
    },
    select: { id: true },
  }))).id;
  const login = await request(app).post('/api/v1/auth/login').send({ email: ownerEmail, password: 'Inquiry123!' });
  expect(login.status).toBe(200);
  ownerToken = login.body.accessToken as string;
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.marketingInquiry.deleteMany({ where: { email: submitterEmail } });
    await tx.auditLog.deleteMany({ where: { actorId: ownerId } });
    await tx.user.delete({ where: { id: ownerId } });
  });
});

describe('public marketing enquiries', () => {
  it('accepts valid requests, limits admin access, and allows owner status updates', async () => {
    const invalid = await request(app).post('/api/v1/marketing/inquiries').send({
      audience: 'SCHOOL', name: 'مدرسة', email: 'not-an-email', message: 'أريد عرضاً للمدرسة',
    });
    expect(invalid.status).toBe(400);

    const submitted = await request(app).post('/api/v1/marketing/inquiries').send({
      audience: 'SCHOOL', name: 'مدير المدرسة', email: submitterEmail,
      organization: 'مدرسة اختبار', message: 'أرجو التواصل لعرض الحلول التعليمية.',
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body).toEqual({ received: true });

    const noAuth = await request(app).get('/api/v1/marketing/inquiries');
    expect(noAuth.status).toBe(401);

    const listed = await request(app).get('/api/v1/marketing/inquiries')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listed.status).toBe(200);
    const item = listed.body.items.find((entry: { email: string }) => entry.email === submitterEmail);
    expect(item.status).toBe('NEW');
    expect(item.organization).toBe('مدرسة اختبار');

    const changed = await request(app).patch(`/api/v1/marketing/inquiries/${item.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'REVIEWED' });
    expect(changed.status).toBe(200);
    expect(changed.body.status).toBe('REVIEWED');
  });
});
