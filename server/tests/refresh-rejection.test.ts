import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';

const app = createApp();
const secret = process.env.JWT_REFRESH_SECRET as string;
const expired = (claims: object) =>
  jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 }, secret);

afterAll(async () => {
  await prisma.$disconnect();
});

// Clients sign out on 401 and keep the session on 5xx, so a dead token must be 401.
describe('refresh with a token that can no longer be used', () => {
  it.each([
    ['/auth/refresh', { userId: randomUUID(), type: 'refresh' }],
    ['/storefront/auth/refresh', { customerId: randomUUID(), type: 'customer-refresh' }],
  ])('%s answers 401 for expired, forged and wrong-type tokens', async (path, claims) => {
    const tokens = [
      expired(claims),
      jwt.sign(claims, 'some-other-secret-of-enough-length'),
      jwt.sign({ type: 'access' }, secret),
      'not-a-token',
    ];
    for (const refreshToken of tokens) {
      const res = await request(app).post(`/api/v1${path}`).send({ refreshToken });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });
});
