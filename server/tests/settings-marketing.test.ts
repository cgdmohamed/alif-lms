import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { DEFAULT_FOOTER_BIO, DEFAULT_FOOTER_CONTACT } from '../src/modules/settings/settings.schemas.js';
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

    const uploadForbidden = await request(app)
      .post('/api/v1/settings/marketing/upload')
      .set('Authorization', `Bearer ${opsToken}`)
      .attach('file', Buffer.from('not an image'), 'hero.txt');
    expect(uploadForbidden.status).toBe(403);

    const badUpload = await request(app)
      .post('/api/v1/settings/marketing/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not an image'), { filename: 'hero.txt', contentType: 'text/plain' });
    expect(badUpload.status).toBe(400);

    const pngUpload = await request(app)
      .post('/api/v1/settings/marketing/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), { filename: 'hero.png', contentType: 'image/png' });
    expect(pngUpload.status).toBe(201);
    expect(pngUpload.body.url).toMatch(/^\/media\/[0-9a-f-]+\.png$/);
    expect(pngUpload.body.type).toBe('IMAGE');

    const videoUpload = await request(app)
      .post('/api/v1/settings/marketing/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('000000186674797069736f6d'), { filename: 'hero.mp4', contentType: 'video/mp4' });
    expect(videoUpload.status).toBe(201);
    expect(videoUpload.body.type).toBe('VIDEO');

    const config = {
      ...DEFAULT_MARKETING_CONFIG,
      partners: {
        title: 'شركاؤنا',
        logos: [{ name: 'شريك تجريبي', imageUrl: pngUpload.body.url as string, href: '/for-schools' }],
      },
      showcaseSections: [
        { title: 'قسم أول', body: '<p>محتوى <strong>تفاعلي</strong></p>', imageUrl: pngUpload.body.url as string, imageSide: 'left', ctaLabel: 'ابدأ', ctaHref: '/individuals' },
        { title: 'قسم ثانٍ', body: 'متابعة التقدم', imageUrl: pngUpload.body.url as string, imageSide: 'right', ctaLabel: '', ctaHref: '' },
      ],
      hero: {
        ...DEFAULT_MARKETING_CONFIG.hero,
        title: 'ألف — تجربة مخصصة',
        imageUrl: pngUpload.body.url as string,
        videoUrl: videoUpload.body.url as string,
      },
      whyAlif: {
        ...DEFAULT_MARKETING_CONFIG.whyAlif,
        items: [{ title: 'سبب مخصص', body: 'وصف', imageUrl: null }],
      },
      footer: {
        bio: 'نبذة مخصصة لمنصة ألف.',
        contact: {
          phone: '+966 50 441 3346',
          email: 'contact@aliffuture.com',
          address: 'ش. العليا - حي الياسمين - الرياض',
        },
        linkedinUrl: 'https://www.linkedin.com/company/alif',
        xUrl: 'https://x.com/alif',
        instagramUrl: 'https://www.instagram.com/alif',
        linkGroups: DEFAULT_MARKETING_CONFIG.footer.linkGroups,
      },
      legal: {
        terms: 'شروط تجريبية',
        privacy: 'سياسة تجريبية',
        refundPolicy: 'استرداد تجريبي',
        registrationPolicy: '',
        recordingPolicy: '',
        digitalConduct: '',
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

    const invalidSocial = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...config, footer: { ...config.footer, xUrl: 'javascript:alert(1)' } });
    expect(invalidSocial.status).toBe(400);

    const invalidContact = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...config, footer: {
        ...config.footer, contact: { ...config.footer.contact, email: 'not-an-email' },
      } });
    expect(invalidContact.status).toBe(400);

    const invalidPartnerLink = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...config, partners: { ...config.partners, logos: [{ ...config.partners.logos[0], href: 'javascript:alert(1)' }] } });
    expect(invalidPartnerLink.status).toBe(400);

    const saved = await request(app)
      .put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(config);
    expect(saved.status).toBe(200);
    expect(saved.body.config.hero.title).toBe('ألف — تجربة مخصصة');
    expect(saved.body.config.hero.imageUrl).toBe(config.hero.imageUrl);
    expect(saved.body.config.hero.videoUrl).toBe(config.hero.videoUrl);
    expect(saved.body.config.footer).toEqual(config.footer);
    expect(saved.body.config.partners).toEqual(config.partners);
    expect(saved.body.config.showcaseSections).toEqual(config.showcaseSections);
    expect(saved.body.updatedAt).not.toBeNull();

    const publicAfterSave = await request(app).get('/api/v1/settings/marketing');
    expect(publicAfterSave.status).toBe(200);
    expect(publicAfterSave.body.config.hero.title).toBe('ألف — تجربة مخصصة');
    expect(publicAfterSave.body.config.footer.bio).toBe(config.footer.bio);
    expect(publicAfterSave.body.config.footer.contact).toEqual(config.footer.contact);
    expect(publicAfterSave.body.config.footer.linkedinUrl).toBe(config.footer.linkedinUrl);
    expect(publicAfterSave.body.config.legal).toEqual(config.legal);
    expect(publicAfterSave.body.config.partners).toEqual(config.partners);
    expect(publicAfterSave.body.config.showcaseSections.map((section: { imageSide: string }) => section.imageSide)).toEqual(['left', 'right']);

    // Configurations saved before later marketing sections were introduced keep their links.
    const { legal: _legal, about: _about, faq: _faq, partners: _partners, showcaseSections: _showcase, ...legacyConfig } = config;
    await withSystem((tx) =>
      tx.platformSetting.update({
        where: { key: 'marketing' },
        data: { value: {
          ...legacyConfig,
          footer: { linkedinUrl: config.footer.linkedinUrl, xUrl: '', instagramUrl: '' },
        } },
      }),
    );
    const legacy = await request(app).get('/api/v1/settings/marketing');
    expect(legacy.body.config.footer.bio).toBe(DEFAULT_FOOTER_BIO);
    expect(legacy.body.config.footer.contact).toEqual(DEFAULT_FOOTER_CONTACT);
    expect(legacy.body.config.footer.linkedinUrl).toBe(config.footer.linkedinUrl);
    expect(legacy.body.config.legal).toEqual({
      terms: '',
      privacy: '',
      refundPolicy: '',
      registrationPolicy: '',
      recordingPolicy: '',
      digitalConduct: '',
    });
    expect(legacy.body.config.about).toEqual(DEFAULT_MARKETING_CONFIG.about);
    expect(legacy.body.config.faq).toEqual(DEFAULT_MARKETING_CONFIG.faq);
    expect(legacy.body.config.partners).toEqual(DEFAULT_MARKETING_CONFIG.partners);
    expect(legacy.body.config.showcaseSections).toEqual([]);

    const reset = await request(app)
      .post('/api/v1/settings/marketing/reset')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(reset.status).toBe(200);
    expect(reset.body.config).toEqual(DEFAULT_MARKETING_CONFIG);
    expect(reset.body.updatedAt).toBeNull();
  });

  it('sanitizes rich text before it is saved or publicly read', async () => {
    const rich = {
      ...DEFAULT_MARKETING_CONFIG,
      legal: {
        terms: '<h2>شروط</h2><p><strong>نص</strong><a href="javascript:alert(1)">رابط</a><img src=x onerror=alert(1)></p>',
        privacy: '',
      },
      about: { ...DEFAULT_MARKETING_CONFIG.about, body: '<p>نبذة <em>منسقة</em></p>' },
    };
    const saved = await request(app).put('/api/v1/settings/marketing')
      .set('Authorization', `Bearer ${ownerToken}`).send(rich);
    expect(saved.status).toBe(200);
    expect(saved.body.config.legal.terms).toContain('<h2>شروط</h2>');
    expect(saved.body.config.legal.terms).not.toMatch(/javascript:|onerror=|<img/i);
    expect(saved.body.config.about.body).toContain('<em>منسقة</em>');

    await withSystem((tx) => tx.platformSetting.update({
      where: { key: 'marketing' },
      data: { value: { ...rich, legal: { terms: '<p onclick="alert(1)">نص</p><script>alert(1)</script>', privacy: '' } } },
    }));
    const publicRead = await request(app).get('/api/v1/settings/marketing');
    expect(publicRead.status).toBe(200);
    expect(publicRead.body.config.legal.terms).toBe('<p>نص</p>');
  });
});
