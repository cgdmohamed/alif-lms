import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let ownerId: string;
let adminId: string;
let studentAId: string;
let studentBId: string;
let schoolAId: string;
let schoolBId: string;
let publishedCourseId: string;
let unlicensedCourseId: string;
let draftCourseId: string;
let schoolBCourseId: string;
let unassignedCourseId: string;
let expiredCourseId: string;
let createdCourseId: string;
let categoryAId: string;
let categoryBId: string;
let accessRequestId: string;
let ownerToken: string;
let adminToken: string;
let studentAToken: string;
let studentBToken: string;
const createdCoverKeys: string[] = [];

const emails = {
  owner: `catalog-owner-${unique}@test.local`,
  admin: `catalog-admin-${unique}@test.local`,
  studentA: `catalog-student-a-${unique}@test.local`,
  studentB: `catalog-student-b-${unique}@test.local`,
};

const coverFile = {
  filename: 'catalog-cover.png',
  contentType: 'image/png',
  body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function removeStoredFile(coverUrl: string) {
  const key = coverUrl.split('/').pop();
  if (!key) return;
  await unlink(path.join(mediaDirPath, path.basename(key))).catch(() => undefined);
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const owner = await tx.user.create({
      data: {
        email: emails.owner,
        name: 'Catalog Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    ownerId = owner.id;
    const admin = await tx.user.create({
      data: { email: emails.admin, name: 'Catalog Admin', passwordHash: hash },
    });
    adminId = admin.id;
    const studentA = await tx.user.create({
      data: { email: emails.studentA, name: 'Catalog Student A', passwordHash: hash },
    });
    studentAId = studentA.id;
    const studentB = await tx.user.create({
      data: { email: emails.studentB, name: 'Catalog Student B', passwordHash: hash },
    });
    studentBId = studentB.id;

    const schoolA = await tx.school.create({ data: { name: 'Catalog School A', code: `CA${unique}` } });
    const schoolB = await tx.school.create({ data: { name: 'Catalog School B', code: `CB${unique}` } });
    schoolAId = schoolA.id;
    schoolBId = schoolB.id;
    await tx.schoolMembership.create({
      data: { userId: adminId, schoolId: schoolAId, role: 'SCHOOL_ADMIN' },
    });
    await tx.schoolMembership.createMany({
      data: [
        { userId: studentAId, schoolId: schoolAId, role: 'STUDENT' },
        { userId: studentBId, schoolId: schoolBId, role: 'STUDENT' },
      ],
    });

    const categoryA = await tx.courseCategory.create({ data: { name: `البرمجة ${unique}` } });
    const categoryB = await tx.courseCategory.create({ data: { name: `التصميم ${unique}` } });
    categoryAId = categoryA.id;
    categoryBId = categoryB.id;

    const published = await tx.course.create({
      data: {
        title: `Catalog Published ${unique}`,
        description: 'دورة منشورة للكتالوج',
        status: 'PUBLISHED',
        targetAudience: 'طلاب المدارس',
        lengthLabel: '12 ساعة',
        coverKey: `${randomUUID()}.png`,
        coverType: 'IMAGE',
      },
    });
    publishedCourseId = published.id;
    await tx.courseCategoryLink.create({
      data: { courseId: publishedCourseId, categoryId: categoryAId },
    });
    const expiresAt = new Date(Date.now() + 30 * 86_400_000);
    await tx.license.createMany({
      data: [
        { schoolId: schoolAId, courseId: publishedCourseId, seats: 7, status: 'ACTIVE', expiresAt },
        { schoolId: schoolBId, courseId: publishedCourseId, seats: 11, status: 'ACTIVE', expiresAt },
        { schoolId: schoolAId, courseId: publishedCourseId, seats: 99, status: 'PENDING', expiresAt },
      ],
    });

    const unlicensed = await tx.course.create({
      data: { title: `Catalog Unlicensed ${unique}`, status: 'PUBLISHED' },
    });
    unlicensedCourseId = unlicensed.id;
    const draft = await tx.course.create({
      data: { title: `Catalog Draft ${unique}`, status: 'DRAFT' },
    });
    draftCourseId = draft.id;

    const schoolBCourse = await tx.course.create({
      data: { title: `Catalog School B ${unique}`, status: 'PUBLISHED' },
    });
    schoolBCourseId = schoolBCourse.id;
    await tx.license.create({
      data: {
        schoolId: schoolBId,
        courseId: schoolBCourseId,
        seats: 3,
        status: 'ACTIVE',
        expiresAt,
      },
    });

    const expired = await tx.course.create({
      data: { title: `Catalog Expired ${unique}`, status: 'PUBLISHED' },
    });
    expiredCourseId = expired.id;
    await tx.license.create({
      data: {
        schoolId: schoolAId,
        courseId: expiredCourseId,
        seats: 2,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 86_400_000),
      },
    });

    const unassigned = await tx.course.create({
      data: { title: `Catalog Unassigned ${unique}`, status: 'PUBLISHED' },
    });
    unassignedCourseId = unassigned.id;
    await tx.license.create({
      data: {
        schoolId: schoolAId,
        courseId: unassignedCourseId,
        seats: 4,
        status: 'ACTIVE',
        expiresAt,
      },
    });

    // Student A gets the shared course; student B gets only their own course.
    // The expired course is assigned too, proving an active license is still required.
    await tx.assignment.createMany({
      data: [
        {
          schoolId: schoolAId,
          courseId: publishedCourseId,
          target: 'STUDENT',
          studentId: studentAId,
        },
        {
          schoolId: schoolAId,
          courseId: expiredCourseId,
          target: 'STUDENT',
          studentId: studentAId,
        },
        {
          schoolId: schoolBId,
          courseId: schoolBCourseId,
          target: 'STUDENT',
          studentId: studentBId,
        },
      ],
    });
  });
  ownerToken = await loginUser(app, emails.owner, password);
  adminToken = await loginUser(app, emails.admin, password);
  studentAToken = await loginUser(app, emails.studentA, password);
  studentBToken = await loginUser(app, emails.studentB, password);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    const courseIds = [
      publishedCourseId,
      unlicensedCourseId,
      draftCourseId,
      schoolBCourseId,
      unassignedCourseId,
      expiredCourseId,
      createdCourseId,
    ].filter(Boolean);
    await tx.courseAccessRequest.deleteMany({ where: { schoolId: { in: [schoolAId, schoolBId] } } });
    await tx.assignment.deleteMany({ where: { schoolId: { in: [schoolAId, schoolBId] } } });
    await tx.courseCategoryLink.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.license.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.courseCategory.deleteMany({ where: { id: { in: [categoryAId, categoryBId] } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolAId, schoolBId] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolAId, schoolBId] } } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: [ownerId, adminId, studentAId, studentBId] } },
    });
    await tx.user.deleteMany({
      where: { id: { in: [ownerId, adminId, studentAId, studentBId] } },
    });
  });
  await Promise.all(createdCoverKeys.map((key) => removeStoredFile(`/media/${key}`)));
  await prisma.$disconnect();
});

describe('school catalog', () => {
  it('lists published course metadata and active seat totals without raw cover keys', async () => {
    const response = await request(app)
      .get('/api/v1/library/courses')
      .set(auth(adminToken))
      .expect(200);

    const items = response.body.items as Array<Record<string, unknown>>;
    const ids = items.map((item) => item.id);
    expect(ids).toContain(publishedCourseId);
    // School staff still see the whole published catalog so they can request licenses.
    expect(ids).toContain(unlicensedCourseId);
    expect(ids).toContain(schoolBCourseId);
    expect(ids).toContain(expiredCourseId);
    expect(ids).toContain(unassignedCourseId);
    expect(ids).not.toContain(draftCourseId);

    const course = items.find((item) => item.id === publishedCourseId);
    expect(course).toMatchObject({
      targetAudience: 'طلاب المدارس',
      lengthLabel: '12 ساعة',
      coverType: 'IMAGE',
      totalStudents: 18,
      schoolStudents: 7,
    });
    expect(String(course?.coverUrl)).toMatch(/^\/media\/[0-9a-f-]+\.png$/);
    expect(course?.categories).toEqual([{ id: categoryAId, name: `البرمجة ${unique}` }]);
    expect(course).not.toHaveProperty('coverKey');
  });

  it('filters catalog courses server-side by category with an accurate total', async () => {
    const matching = await request(app)
      .get(`/api/v1/library/courses?categoryId=${categoryAId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(matching.body.total).toBe(1);
    expect(matching.body.items.map((item: { id: string }) => item.id)).toEqual([publishedCourseId]);

    const empty = await request(app)
      .get(`/api/v1/library/courses?categoryId=${categoryBId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(empty.body.total).toBe(0);
    expect(empty.body.items).toEqual([]);

    await request(app)
      .get('/api/v1/library/courses?categoryId=not-a-uuid')
      .set(auth(adminToken))
      .expect(400);
  });

  it('shows a student only courses assigned to that student', async () => {
    const response = await request(app)
      .get('/api/v1/library/courses?pageSize=100')
      .set(auth(studentAToken))
      .expect(200);

    const ids = response.body.items.map((item: { id: string }) => item.id);
    expect(ids).toEqual([publishedCourseId]);
    expect(response.body.total).toBe(1);
    expect(response.body.items[0]).toMatchObject({ schoolStudents: 7 });
  });

  it('hides an actively licensed course that is not assigned, and an expired license', async () => {
    const response = await request(app)
      .get('/api/v1/library/courses?pageSize=100')
      .set(auth(studentAToken))
      .expect(200);
    const ids = response.body.items.map((item: { id: string }) => item.id);
    expect(ids).not.toContain(unassignedCourseId);
    expect(ids).not.toContain(expiredCourseId);

    const unassigned = await request(app)
      .get(`/api/v1/library/courses/${unassignedCourseId}`)
      .set(auth(studentAToken))
      .expect(403);
    expect(unassigned.body.error?.code).toBe('FORBIDDEN');

    const expired = await request(app)
      .get(`/api/v1/library/courses/${expiredCourseId}`)
      .set(auth(studentAToken))
      .expect(403);
    expect(expired.body.error?.code).toBe('FORBIDDEN');
  });

  it('never leaks another school course even when its license covers the student school', async () => {
    const schoolA = await request(app)
      .get('/api/v1/library/courses?pageSize=100')
      .set(auth(studentAToken))
      .expect(200);
    expect(schoolA.body.items.map((item: { id: string }) => item.id)).toEqual([publishedCourseId]);

    const schoolB = await request(app)
      .get('/api/v1/library/courses?pageSize=100')
      .set(auth(studentBToken))
      .expect(200);
    const schoolBIds = schoolB.body.items.map((item: { id: string }) => item.id);
    expect(schoolBIds).toEqual([schoolBCourseId]);
    expect(schoolB.body.total).toBe(1);
    expect(schoolB.body.items[0]).toMatchObject({ schoolStudents: 3 });
  });

  it('opens an assigned course but still denies licensed courses without an assignment', async () => {
    const adminDenied = await request(app)
      .get(`/api/v1/library/courses/${unlicensedCourseId}`)
      .set(auth(adminToken))
      .expect(403);
    expect(adminDenied.body.error?.code).toBe('FORBIDDEN');

    const assigned = await request(app)
      .get(`/api/v1/library/courses/${publishedCourseId}`)
      .set(auth(studentAToken))
      .expect(200);
    expect(assigned.body.id).toBe(publishedCourseId);

    const unassigned = await request(app)
      .get(`/api/v1/library/courses/${publishedCourseId}`)
      .set(auth(studentBToken))
      .expect(403);
    expect(unassigned.body.error?.code).toBe('FORBIDDEN');
  });
});

describe('catalog lookup and owner builder', () => {
  it('shares categories with readers but restricts category creation to the owner', async () => {
    const list = await request(app).get('/api/v1/library/categories').set(auth(adminToken)).expect(200);
    expect(list.body.map((category: { id: string }) => category.id)).toContain(categoryAId);

    const denied = await request(app)
      .post('/api/v1/library/categories')
      .set(auth(adminToken))
      .send({ name: `غير مسموح ${unique}` })
      .expect(403);
    expect(denied.body.error?.code).toBe('FORBIDDEN');

    const created = await request(app)
      .post('/api/v1/library/categories')
      .set(auth(ownerToken))
      .send({ name: `مستجد ${unique}` })
      .expect(201);
    expect(created.body.name).toBe(`مستجد ${unique}`);
    categoryBId = created.body.id;
  });

  it('creates a course with multipart cover and category metadata', async () => {
    const response = await request(app)
      .post('/api/v1/library/courses')
      .set(auth(ownerToken))
      .field('title', `Catalog Created ${unique}`)
      .field('description', 'دورة جديدة')
      .field('targetAudience', 'المبتدئون')
      .field('lengthLabel', '8 ساعات')
      .field('categoryIds', JSON.stringify([categoryAId, categoryBId]))
      .field('status', 'PUBLISHED')
      .attach('cover', coverFile.body, {
        filename: coverFile.filename,
        contentType: coverFile.contentType,
      })
      .expect(201);

    createdCourseId = response.body.id;
    createdCoverKeys.push(String(response.body.coverUrl).split('/').pop() ?? '');
    expect(response.body).toMatchObject({
      title: `Catalog Created ${unique}`,
      targetAudience: 'المبتدئون',
      lengthLabel: '8 ساعات',
      coverType: 'IMAGE',
      status: 'PUBLISHED',
    });
    expect(response.body.categories.map((category: { id: string }) => category.id)).toEqual(
      expect.arrayContaining([categoryAId, categoryBId]),
    );
    expect(String(response.body.coverUrl)).toMatch(/^\/media\/[0-9a-f-]+\.png$/);
    expect(response.body).not.toHaveProperty('coverKey');
    expect(response.body).not.toHaveProperty('coverUrl', null);
  });

  it('updates metadata and replaces the cover through separate owner endpoints', async () => {
    const patched = await request(app)
      .patch(`/api/v1/library/courses/${createdCourseId}`)
      .set(auth(ownerToken))
      .send({
        title: `Catalog Updated ${unique}`,
        targetAudience: 'المتقدمون',
        lengthLabel: '10 ساعات',
        categoryIds: [categoryBId],
      })
      .expect(200);
    expect(patched.body.targetAudience).toBe('المتقدمون');
    expect(patched.body.lengthLabel).toBe('10 ساعات');
    expect(patched.body.categories.map((category: { id: string }) => category.id)).toEqual([
      categoryBId,
    ]);

    const previousCover = String(patched.body.coverUrl);
    const replaced = await request(app)
      .post(`/api/v1/library/courses/${createdCourseId}/cover`)
      .set(auth(ownerToken))
      .attach('cover', coverFile.body, {
        filename: coverFile.filename,
        contentType: coverFile.contentType,
      })
      .expect(200);
    createdCoverKeys.push(String(replaced.body.coverUrl).split('/').pop() ?? '');
    expect(replaced.body.coverUrl).not.toBe(previousCover);
    expect(replaced.body).not.toHaveProperty('coverKey');
  });

  it('refuses catalog writes from school admins', async () => {
    await request(app)
      .post('/api/v1/library/courses')
      .set(auth(adminToken))
      .field('title', `Forbidden ${unique}`)
      .field('targetAudience', 'طلاب')
      .field('lengthLabel', '1 ساعة')
      .field('categoryIds', JSON.stringify([categoryAId]))
      .attach('cover', coverFile.body, {
        filename: coverFile.filename,
        contentType: coverFile.contentType,
      })
      .expect(403);

    await request(app)
      .post(`/api/v1/library/courses/${publishedCourseId}/cover`)
      .set(auth(adminToken))
      .attach('cover', coverFile.body, {
        filename: coverFile.filename,
        contentType: coverFile.contentType,
      })
      .expect(403);
  });
});

describe('course access requests', () => {
  it('serves safe catalog details without modules or raw cover keys', async () => {
    const response = await request(app)
      .get(`/api/v1/library/catalog/courses/${publishedCourseId}`)
      .set(auth(adminToken))
      .expect(200);

    expect(response.body).toMatchObject({
      id: publishedCourseId,
      description: 'دورة منشورة للكتالوج',
      targetAudience: 'طلاب المدارس',
      lengthLabel: '12 ساعة',
      totalStudents: 18,
      schoolStudents: 7,
    });
    expect(response.body).not.toHaveProperty('coverKey');
    expect(response.body).not.toHaveProperty('modules');
    expect(response.body).not.toHaveProperty('categories.0.course');

    await request(app)
      .get(`/api/v1/library/catalog/courses/${draftCourseId}`)
      .set(auth(adminToken))
      .expect(404);
  });

  it('refuses a request when the school already has active access', async () => {
    const response = await request(app)
      .post(`/api/v1/library/courses/${publishedCourseId}/access-request`)
      .set(auth(adminToken))
      .send({ seats: 5 })
      .expect(409);
    expect(response.body.error?.code).toBe('CONFLICT');
  });

  it('persists a school request and exposes it only to the owner', async () => {
    const created = await request(app)
      .post(`/api/v1/library/courses/${unlicensedCourseId}/access-request`)
      .set(auth(adminToken))
      .send({ seats: 9, note: 'نحتاج ترخيصاً للصف الأول' })
      .expect(201);
    accessRequestId = created.body.id;
    expect(created.body).toMatchObject({
      schoolId: schoolAId,
      courseId: unlicensedCourseId,
      requestedSeats: 9,
      note: 'نحتاج ترخيصاً للصف الأول',
      status: 'PENDING',
    });
    expect(created.body.course.title).toContain('Catalog Unlicensed');

    const mine = await request(app)
      .get('/api/v1/library/access-requests/mine')
      .set(auth(adminToken))
      .expect(200);
    expect(mine.body.map((item: { id: string }) => item.id)).toContain(accessRequestId);

    const duplicate = await request(app)
      .post(`/api/v1/library/courses/${unlicensedCourseId}/access-request`)
      .set(auth(adminToken))
      .send({ seats: 4 })
      .expect(409);
    expect(duplicate.body.error?.code).toBe('CONFLICT');

    const queue = await request(app)
      .get('/api/v1/library/access-requests')
      .set(auth(ownerToken))
      .expect(200);
    expect(queue.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: accessRequestId, status: 'PENDING' })]),
    );

    await request(app)
      .get('/api/v1/library/access-requests')
      .set(auth(adminToken))
      .expect(403);
    await request(app)
      .patch(`/api/v1/library/access-requests/${accessRequestId}`)
      .set(auth(adminToken))
      .send({ status: 'FULFILLED' })
      .expect(403);
  });

  it('lets the owner dismiss, reopen and fulfil a request', async () => {
    const dismissed = await request(app)
      .patch(`/api/v1/library/access-requests/${accessRequestId}`)
      .set(auth(ownerToken))
      .send({ status: 'DISMISSED' })
      .expect(200);
    expect(dismissed.body.status).toBe('DISMISSED');

    const pending = await request(app)
      .patch(`/api/v1/library/access-requests/${accessRequestId}`)
      .set(auth(ownerToken))
      .send({ status: 'FULFILLED' })
      .expect(409);
    expect(pending.body.error?.code).toBe('CONFLICT');

    const reopened = await request(app)
      .post(`/api/v1/library/courses/${unlicensedCourseId}/access-request`)
      .set(auth(adminToken))
      .send({ seats: 12 })
      .expect(201);
    expect(reopened.body.id).toBe(accessRequestId);
    expect(reopened.body.status).toBe('PENDING');
    expect(reopened.body.requestedSeats).toBe(12);

    const fulfilled = await request(app)
      .patch(`/api/v1/library/access-requests/${accessRequestId}`)
      .set(auth(ownerToken))
      .send({ status: 'FULFILLED' })
      .expect(200);
    expect(fulfilled.body.status).toBe('FULFILLED');

    const mine = await request(app)
      .get('/api/v1/library/access-requests/mine')
      .set(auth(adminToken))
      .expect(200);
    expect(mine.body.find((item: { id: string }) => item.id === accessRequestId).status).toBe(
      'FULFILLED',
    );
  });
});
