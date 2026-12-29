import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { withSystem } from '../src/db.js';
import { assignCourseSlug, slugifyCourseTitle } from '../src/modules/commerce/course-slug.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();
const courseIds: string[] = [];
const title = `أساسيات البرمجة ${unique}`;

async function createPurchasableCourse(courseTitle: string) {
  return withSystem(async (tx) => {
    const course = await tx.course.create({
      data: {
        title: courseTitle,
        targetAudience: 'الجميع',
        lengthLabel: '3 أشهر',
        status: 'PUBLISHED',
        directPurchaseEnabled: true,
        directPriceHalalas: 50_000,
        directPeriodMonths: 3,
      },
    });
    courseIds.push(course.id);
    await assignCourseSlug(tx, course.id, courseTitle);
    return tx.course.findUniqueOrThrow({ where: { id: course.id } });
  });
}

beforeAll(async () => {
  // Two identical titles verify deterministic collision handling.
  await createPurchasableCourse(title);
  await createPurchasableCourse(title);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.courseSlug.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
  });
});

describe('course slug generation', () => {
  it('produces a clean Arabic/ASCII slug', () => {
    expect(slugifyCourseTitle('  أساسياتُ البرمجة!  ')).toBe('اساسيات-البرمجة');
    expect(slugifyCourseTitle('ألف إتقان آلى ٱللغة')).toBe('الف-اتقان-الي-اللغة');
    expect(slugifyCourseTitle('HTML & CSS — Level 1')).toBe('html-css-level-1');
    expect(slugifyCourseTitle('!!!')).toBe('course');
  });

  it('gives duplicate titles distinct slugs and resolves both public URLs', async () => {
    const rows = await withSystem((tx) =>
      tx.course.findMany({ where: { id: { in: courseIds } }, orderBy: { createdAt: 'asc' } }),
    );
    const [first, second] = rows;
    expect(first.slug).toBe(slugifyCourseTitle(title));
    expect(second.slug).toMatch(new RegExp(`^${first.slug}-${second.id.replace(/-/g, '').slice(0, 8)}$`));

    for (const row of rows) {
      const bySlug = await request(app).get(`/api/v1/storefront/catalog/courses/${row.slug}`);
      expect(bySlug.status).toBe(200);
      expect(bySlug.body.id).toBe(row.id);
      expect(bySlug.body.slug).toBe(row.slug);

      const byUuid = await request(app).get(`/api/v1/storefront/catalog/courses/${row.id}`);
      expect(byUuid.status).toBe(200);
      expect(byUuid.body.slug).toBe(row.slug);
    }
  });

  it('keeps the old slug as an alias when a title changes', async () => {
    const course = await createPurchasableCourse(`دورة مؤقتة ${unique}`);
    const oldSlug = course.slug;
    expect(oldSlug).toBe(slugifyCourseTitle(`دورة مؤقتة ${unique}`));

    // Update through the same service used by the admin course editor.
    const { updateCourse } = await import('../src/modules/library/library.service.js');
    const updated = await updateCourse(course.id, { title: `عنوان جديد ${unique}` });
    expect(updated.slug).toBe(slugifyCourseTitle(`عنوان جديد ${unique}`));
    expect(updated.slug).not.toBe(oldSlug);

    const viaOldSlug = await request(app).get(`/api/v1/storefront/catalog/courses/${oldSlug}`);
    expect(viaOldSlug.status).toBe(200);
    expect(viaOldSlug.body.id).toBe(course.id);
    expect(viaOldSlug.body.slug).toBe(updated.slug);

    const viaNewSlug = await request(app).get(`/api/v1/storefront/catalog/courses/${updated.slug}`);
    expect(viaNewSlug.status).toBe(200);
    expect(viaNewSlug.body.id).toBe(course.id);
  });
});
