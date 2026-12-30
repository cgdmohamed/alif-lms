import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { __getSentEmailsForTests } from '../src/modules/individuals/mailer.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp();
const email = `buyer-throttle-${randomUUID().slice(0, 8)}@test.local`;
let customerId: string;

beforeAll(async () => {
  const passwordHash = await hashPassword('Password123!');
  customerId = await withSystem(async (tx) =>
    (await tx.directCustomer.create({
      data: { email, name: 'Buyer', passwordHash, emailVerifiedAt: new Date() },
    })).id,
  );
});

afterAll(async () => {
  await withSystem((tx) => tx.directCustomer.delete({ where: { id: customerId } }));
  await prisma.$disconnect();
});

const forgot = () => request(app).post('/api/v1/storefront/auth/forgot-password').send({ email });
const sent = () => __getSentEmailsForTests().filter((item) => item.to === email).length;
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('buyer password reset emails', () => {
  it('sends one email for a burst, and another only after the waiting period', async () => {
    const replies = await Promise.all(Array.from({ length: 6 }, forgot));
    expect(replies.map((reply) => reply.status)).toEqual(Array(6).fill(200));
    await expect.poll(sent).toBe(1);
    await forgot();
    await settle();
    expect(sent()).toBe(1);

    await withSystem((tx) =>
      tx.customerEmailToken.updateMany({
        where: { customerId },
        data: { createdAt: new Date(Date.now() - 3 * 60_000) },
      }),
    );
    await forgot();
    await expect.poll(sent).toBe(2);
  });
});
