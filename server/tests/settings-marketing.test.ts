import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { DEFAULT_MARKETING_CONFIG } from '../src/modules/settings/settings.service.js';

const app: Express = createApp();
const unique = randomUUID().slice(0, 8);
const ownerEmail = `settings-owner-${unique}@test.local`;
const opsEmail = `settings-ops-${unique}@test.local`;
let ownerToken = '';
let opsToken = '';
let ownerId = '';
let opsId = '';

async function login(email: string): Promise<string> {
  const result = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'Settings123!' });
  expect(result.status).toBe(200);
  return result.body.accessToken as string;
}

beforeAll(async () => {
  const passwordHash = await hashPassword('Settings123!');
  await withSystem(async (tx) => {
    const owner = await tx.user.create({
      data: {
        email: ownerEmail,
        name: 'مالك الإعدادات',
        passwordHash,
        globalRole: 'PLATFORM_OWNER',
        globalRoles: { create: { role: 'PLATFORM_OWNER' } },
      },
      select: { id: true },
    });
    ownerId = owner.id;
    const ops = await tx.user.create({
      data: {
        email: opsEmail,
        name: 'عمليات الإعدادات',
        passwordHash,
        globalRole: 'PLATFORM_OPERATIONS',
        globalRoles: { create: { role: 'PLATFORM_OPERATIONS' } },
      },
      select: { id: true },
    });
    opsId = ops.id;
    await tx.platformSetting.deleteMany({ where: { key: 'marketing' } });
  });
  ownerToken = await login(ownerEmail);
  opsToken = await login(opsEmail);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.platformSetting.deleteMany({ where: { key: 'marketing' } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: [ownerId, opsId] } } });
    await tx.user.deleteMany({ where: { id: { in: [ownerId, opsId] } } });
  });
});

describe('public marketing page settings', () => {
  it('exposes defaults publicly, saves owner edits, and blocks non-owner writes', async () => {
    const initial = await request(app).get('/api/v1/settings/marketing');
    expect(initial.status).toBe(200);
    expect(initial.body.config).toEqual(DEFAULT_MARKETING_CONFIG);
    expect(initial.body.updatedAt).toBeNull();

    const config = {
      ...DEFAULT_MARKETING_CONFIG,
      hero: {
        ...DEFAULT_MARKETING_CONFIG.hero,
        title: 'ألف — تجربة مخصصة',
        imageUrl: '/marketing/hero.png',
      },
      whyAlif: {
        ...DEFAULT_MARKETING_CONFIG.whyAlif,
        items: [{ title: 'سبب مخصص', body: 'وصف', imageUrl: null }],
      },
    };

    const forbidden = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${opsToken}`)
      .send(config);
    expect(forbidden.status).toBe(403);

    const invalid = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...config, hero: { ...config.hero, imageUrl: 'javascript:alert(1)' } });
    expect(invalid.status).toBe(400);

    const saved = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(config);
    expect(saved.status).toBe(200);
    expect(saved.body.config.hero.title).toBe('ألف — تجربة مخصصة');
    expect(saved.body.config.hero.imageUrl).toBe('/marketing/hero.png');
    expect(saved.body.updatedAt).not.toBeNull();

    const publicAfterSave = await request(app).get('/api/v1/settings/marketing');
    expect(publicAfterSave.status).toBe(200);
    expect(publicAfterSave.body.config.hero.title).toBe('ألف — تجربة مخصصة');

    const reset = await request(app)
      .post('/api/v1/settings/marketing/reset')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(reset.status).toBe(200);
    expect(reset.body.config).toEqual(DEFAULT_MARKETING_CONFIG);
    expect(reset.body.updatedAt).toBeNull();
  });
});
