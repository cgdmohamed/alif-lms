import { randomUUID } from 'node:crypto';
import type { User } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const email = `login-${unique}@test.local`;
const password = 'Password123!';
let owner: User;

beforeAll(async () => {
  await withSystem(async (tx) => {
    owner = await tx.user.create({
      data: {
        email,
        name: 'Login Owner',
        passwordHash: await hashPassword(password),
        globalRole: 'PLATFORM_OWNER',
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.user.delete({ where: { id: owner.id } });
  });
  await prisma.$disconnect();
});

describe('auth endpoints', () => {
  it('logs in and returns access + refresh tokens', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.refreshToken).toBeTypeOf('string');
    expect(res.body.user.globalRole).toBe('PLATFORM_OWNER');
  });

  it('rejects wrong password', async () => {
    const res = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPassword123!' });
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated school creation', async () => {
    const res = await request(createApp())
      .post('/api/v1/schools')
      .send({ name: 'Test', code: `X${unique}` });
    expect(res.status).toBe(401);
  });
});
