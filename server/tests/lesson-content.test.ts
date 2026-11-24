import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
import { sanitizeLessonContent } from '../src/modules/library/lesson-content.js';
import {
  createLesson,
  deleteLesson,
  updateLesson,
} from '../src/modules/library/library.service.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let ownerEmail: string;
let studentEmail: string;
let ownerToken: string;
let studentToken: string;
let courseId: string;
let moduleId: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

function newLesson(title: string) {
  return createLesson(moduleId, { title, order: 0, type: 'VIDEO' });
}

beforeAll(async () => {
  ownerEmail = `content-owner-${unique}@test.local`;
  studentEmail = `content-student-${unique}@test.local`;
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    await tx.user.create({
      data: {
        email: ownerEmail,
        name: 'Content Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    await tx.user.create({ data: { email: studentEmail, name: 'Content Student', passwordHash: hash } });
    const course = await tx.course.create({ data: { title: `Content Course ${unique}` } });
    courseId = course.id;
    const module = await tx.module.create({ data: { courseId, title: 'وحدة المحتوى', order: 0 } });
    moduleId = module.id;
  });
  ownerToken = await login(ownerEmail);
  studentToken = await login(studentEmail);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.lesson.deleteMany({ where: { moduleId } });
    await tx.module.deleteMany({ where: { id: moduleId } });
    await tx.course.delete({ where: { id: courseId } });
    const emails = [ownerEmail, studentEmail];
    const users = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
  });
  await prisma.$disconnect();
});

describe('lesson content sanitization', () => {
  it('keeps supported formatting and forces safe link attributes', () => {
    const html = sanitizeLessonContent(
      '<h2>عنوان</h2><p>نص <strong>عريض</strong> و<a href="javascript:alert(1)" onclick="bad()">رابط</a></p>',
    );
    expect(html).toContain('<h2>عنوان</h2>');
    expect(html).toContain('<strong>عريض</strong>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('onclick');
  });

  it('strips scripts, images and inline styles', () => {
    expect(
      sanitizeLessonContent('<script>alert(1)</script><img src=x onerror=alert(1)><p style="color:red">مرحبا</p>'),
    ).toBe('<p>مرحبا</p>');
  });

  it('stores blank content as null', () => {
    expect(sanitizeLessonContent('   ')).toBeNull();
    expect(sanitizeLessonContent(null)).toBeNull();
  });
});

describe('lesson content service', () => {
  it('sanitizes content when creating a lesson', async () => {
    const lesson = await createLesson(moduleId, {
      title: 'درس المحتوى',
      content: '<p>أهلا</p><script>evil()</script>',
      order: 0,
      type: 'VIDEO',
    });
    expect(lesson.content).toBe('<p>أهلا</p>');
  });

  it('updates title and content and can clear the content', async () => {
    const lesson = await newLesson('درس للتعديل');
    const updated = await updateLesson(lesson.id, {
      title: 'درس معدل',
      content: '<ul><li>أول</li></ul>',
    });
    expect(updated.title).toBe('درس معدل');
    expect(updated.content).toBe('<ul><li>أول</li></ul>');

    const cleared = await updateLesson(lesson.id, { content: null });
    expect(cleared.content).toBeNull();
    await deleteLesson(lesson.id);
  });

  it('rejects updating a missing lesson', async () => {
    await expect(updateLesson(randomUUID(), { title: 'درس غير موجود' })).rejects.toThrow();
  });

  it('deletes a lesson and cascades its questions', async () => {
    const lesson = await newLesson('درس للحذف');
    await withSystem(async (tx) => {
      await tx.question.create({
        data: {
          lessonId: lesson.id,
          prompt: 'سؤال',
          options: ['أ', 'ب'],
          correctIndex: 0,
          points: 1,
          order: 0,
        },
      });
    });
    expect(await deleteLesson(lesson.id)).toEqual({ id: lesson.id });
    await withSystem(async (tx) => {
      expect(await tx.lesson.count({ where: { id: lesson.id } })).toBe(0);
      expect(await tx.question.count({ where: { lessonId: lesson.id } })).toBe(0);
    });
    await expect(deleteLesson(lesson.id)).rejects.toThrow();
  });
});

describe('lesson content endpoints', () => {
  it('lets only the platform owner patch lesson content', async () => {
    const lesson = await newLesson('درس للواجهة');
    const path = `/api/v1/library/lessons/${lesson.id}`;

    const denied = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ content: '<p>ممنوع</p>' });
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'درس من الواجهة', content: '<p>محتوى <em>جديد</em></p><script>bad()</script>' });
    expect(allowed.status).toBe(200);
    expect(allowed.body.title).toBe('درس من الواجهة');
    expect(allowed.body.content).toBe('<p>محتوى <em>جديد</em></p>');

    const tooLarge = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'x'.repeat(50_001) });
    expect(tooLarge.status).toBe(400);

    await deleteLesson(lesson.id);
  });

  it('lets the platform owner replace a lesson video URL via PATCH', async () => {
    const lesson = await newLesson('درس رابط فيديو');
    const path = `/api/v1/library/lessons/${lesson.id}`;
    const url = 'https://example.com/lesson.mp4';

    const denied = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ videoKey: url });
    expect(denied.status).toBe(403);

    const invalid = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ videoKey: 'ftp://example.com/lesson.mp4' });
    expect(invalid.status).toBe(400);

    const allowed = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ videoKey: url });
    expect(allowed.status).toBe(200);
    expect(allowed.body.videoUrl).toBe(url);
    expect(allowed.body).not.toHaveProperty('videoKey');

    await deleteLesson(lesson.id);
  });

  it('lets only the platform owner delete a lesson', async () => {
    const lesson = await newLesson('درس حذف عبر الواجهة');
    const path = `/api/v1/library/lessons/${lesson.id}`;

    const denied = await request(app).delete(path).set('Authorization', `Bearer ${studentToken}`);
    expect(denied.status).toBe(403);

    const allowed = await request(app).delete(path).set('Authorization', `Bearer ${ownerToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ id: lesson.id });

    const missing = await request(app).delete(path).set('Authorization', `Bearer ${ownerToken}`);
    expect(missing.status).toBe(404);
  });
});
