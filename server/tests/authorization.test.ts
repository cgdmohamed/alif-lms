import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
import { MEDIA_KEY_PATTERN, mediaDirPath } from '../src/modules/library/video-upload.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let ownerEmail: string;
let studentEmail: string;
let teacherEmail: string;
let schoolId: string;
let courseId: string;
let moduleId: string;
let lessonId: string;
let uploadedVideoKey: string | undefined;
let studentUserId: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  ownerEmail = `auth-owner-${unique}@test.local`;
  studentEmail = `auth-student-${unique}@test.local`;
  teacherEmail = `auth-teacher-${unique}@test.local`;
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const owner = await tx.user.create({
      data: { email: ownerEmail, name: 'Auth Owner', passwordHash: hash, globalRole: 'PLATFORM_OWNER' },
    });
    const student = await tx.user.create({
      data: { email: studentEmail, name: 'Auth Student', passwordHash: hash },
    });
    studentUserId = student.id;
    const teacher = await tx.user.create({
      data: { email: teacherEmail, name: 'Auth Teacher', passwordHash: hash },
    });
    const school = await tx.school.create({ data: { name: 'Auth School', code: `AU${unique}` } });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: student.id, schoolId, role: 'STUDENT' },
        { userId: teacher.id, schoolId, role: 'SCHOOL_TEACHER' },
      ],
    });
    const course = await tx.course.create({
      data: { title: `Auth Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({
      data: { courseId, title: 'وحدة', order: 0 },
    });
    moduleId = module.id;
    const lesson = await tx.lesson.create({ data: { moduleId, title: 'درس', order: 0 } });
    lessonId = lesson.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.lesson.deleteMany({ where: { moduleId } });
    await tx.module.deleteMany({ where: { id: moduleId } });
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    const emails = [ownerEmail, studentEmail, teacherEmail];
    const users = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.school.delete({ where: { id: schoolId } });
  });
  if (uploadedVideoKey) {
    await unlink(path.join(mediaDirPath, uploadedVideoKey)).catch(() => undefined);
  }
  await prisma.$disconnect();
});

describe('critical authorization', () => {
  it('does not let a student add members or escalate their role', async () => {
    const token = await login(studentEmail);
    const res = await request(app)
      .post(`/api/v1/schools/${schoolId}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: `escalated-${unique}@test.local`, name: 'Escalated', role: 'SCHOOL_ADMIN' });
    expect(res.status).toBe(403);
  });

  it('does not let a student or teacher import students', async () => {
    for (const email of [studentEmail, teacherEmail]) {
      const token = await login(email);
      const res = await request(app)
        .post(`/api/v1/schools/${schoolId}/members/import`)
        .set('Authorization', `Bearer ${token}`)
        .send({ csv: `طالب,import-${unique}@test.local` });
      expect(res.status).toBe(403);
    }
  });

  it('hides course content until the school has an active license', async () => {
    const studentToken = await login(studentEmail);
    const denied = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(denied.status).toBe(403);

    const ownerToken = await login(ownerEmail);
    const ownerRes = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerRes.status).toBe(200);

    await withSystem(async (tx) => {
      await tx.license.create({
        data: {
          schoolId,
          courseId,
          seats: 5,
          periodMonths: 1,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await tx.assignment.create({
        data: { schoolId, courseId, target: 'STUDENT', studentId: studentUserId },
      });
    });
    const allowed = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(allowed.status).toBe(200);
  });

  it('restricts course structure reorder to the platform owner', async () => {
    const reorderPath = `/api/v1/library/courses/${courseId}/modules/reorder`;
    const studentToken = await login(studentEmail);
    const denied = await request(app)
      .patch(reorderPath)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ orderedIds: [moduleId] });
    expect(denied.status).toBe(403);

    const ownerToken = await login(ownerEmail);
    const allowed = await request(app)
      .patch(reorderPath)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderedIds: [moduleId] });
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual([{ id: moduleId, order: 0 }]);
  });

  it('uploads a lesson video and serves it from an unguessable media key', async () => {
    const ownerToken = await login(ownerEmail);
    const invalid = await request(app)
      .post(`/api/v1/library/lessons/${lessonId}/video`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('not a video'), {
        filename: 'malware.exe',
        contentType: 'application/octet-stream',
      });
    expect(invalid.status).toBe(400);

    const uploaded = await request(app)
      .post(`/api/v1/library/lessons/${lessonId}/video`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('fake mp4 content'), {
        filename: 'lesson.mp4',
        contentType: 'video/mp4',
      });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body).not.toHaveProperty('videoKey');
    expect(uploaded.body.videoUrl).toMatch(/^\/media\//);
    uploadedVideoKey = decodeURIComponent(String(uploaded.body.videoUrl).split('/media/')[1]);
    expect(uploadedVideoKey).toMatch(MEDIA_KEY_PATTERN);

    const media = await request(app).get(`/media/${uploadedVideoKey}`);
    expect(media.status).toBe(200);
    expect((media.body as Buffer).toString()).toBe('fake mp4 content');

    const badKey = await request(app).get('/media/../package.json');
    expect(badKey.status).not.toBe(200);
  });
});
