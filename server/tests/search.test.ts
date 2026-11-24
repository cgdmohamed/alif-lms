import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const capUnique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const emails = {
  owner: `search-owner-${unique}@test.local`,
  admin: `search-admin-${unique}@test.local`,
  teacher: `search-teacher-${unique}@test.local`,
  student: `search-student-${unique}@test.local`,
  instructor: `search-instructor-${unique}@test.local`,
  otherStudent: `search-other-student-${unique}@test.local`,
  otherTrainer: `search-other-trainer-${unique}@test.local`,
};

let ownerToken: string;
let adminToken: string;
let teacherToken: string;
let instructorToken: string;
let schoolAId: string;
let schoolBId: string;
let courseId: string;
let draftCourseId: string;
const capCourseIds: string[] = [];
const userIds: string[] = [];

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const [owner, admin, teacher, student, instructor, otherStudent, otherTrainer] =
      await Promise.all([
        tx.user.create({
          data: {
            email: emails.owner,
            name: `Search Owner ${unique}`,
            passwordHash: hash,
            globalRole: 'PLATFORM_OWNER',
          },
        }),
        tx.user.create({ data: { email: emails.admin, name: `Search Admin ${unique}`, passwordHash: hash } }),
        tx.user.create({
          data: { email: emails.teacher, name: `Search Teacher ${unique}`, passwordHash: hash },
        }),
        tx.user.create({
          data: { email: emails.student, name: `Search Student A ${unique}`, passwordHash: hash },
        }),
        tx.user.create({
          data: {
            email: emails.instructor,
            name: `Search Instructor ${unique}`,
            passwordHash: hash,
            globalRole: 'PLATFORM_INSTRUCTOR',
          },
        }),
        tx.user.create({
          data: {
            email: emails.otherStudent,
            name: `Search Student B ${unique}`,
            passwordHash: hash,
          },
        }),
        tx.user.create({
          data: {
            email: emails.otherTrainer,
            name: `Search Trainer B ${unique}`,
            passwordHash: hash,
          },
        }),
      ]);
    userIds.push(
      owner.id,
      admin.id,
      teacher.id,
      student.id,
      instructor.id,
      otherStudent.id,
      otherTrainer.id,
    );

    const schoolA = await tx.school.create({
      data: { name: `Search School A ${unique}`, code: `SA${unique}` },
    });
    const schoolB = await tx.school.create({
      data: { name: `Search School B ${unique}`, code: `SB${unique}` },
    });
    schoolAId = schoolA.id;
    schoolBId = schoolB.id;

    await tx.schoolMembership.createMany({
      data: [
        { userId: admin.id, schoolId: schoolA.id, role: 'SCHOOL_ADMIN' },
        { userId: teacher.id, schoolId: schoolA.id, role: 'SCHOOL_TEACHER' },
        {
          userId: student.id,
          schoolId: schoolA.id,
          role: 'STUDENT',
          studentCode: generateStudentCode(),
        },
        {
          userId: otherStudent.id,
          schoolId: schoolB.id,
          role: 'STUDENT',
          studentCode: generateStudentCode(),
        },
        { userId: otherTrainer.id, schoolId: schoolB.id, role: 'SCHOOL_TEACHER' },
      ],
    });

    const course = await tx.course.create({
      data: {
        title: `Search Course ${unique}`,
        description: 'دورة للبحث العام',
        targetAudience: 'الجميع',
        status: 'PUBLISHED',
      },
    });
    courseId = course.id;
    const draft = await tx.course.create({
      data: { title: `Search Draft ${unique}`, status: 'DRAFT' },
    });
    draftCourseId = draft.id;
    for (let index = 0; index < 9; index += 1) {
      const capped = await tx.course.create({
        data: { title: `Search Cap ${capUnique} ${index}`, status: 'PUBLISHED' },
      });
      capCourseIds.push(capped.id);
    }

    await tx.invoice.createMany({
      data: [
        {
          schoolId: schoolA.id,
          number: `SI-${unique}-A`,
          status: 'AWAITING_TRANSFER',
          subtotalHalalas: 10_000,
          vatAmountHalalas: 1_500,
          totalHalalas: 11_500,
          bankAccountRef: 'test-account',
          paymentReference: `pay-search-a-${unique}`,
        },
        {
          schoolId: schoolB.id,
          number: `SI-${unique}-B`,
          status: 'AWAITING_TRANSFER',
          subtotalHalalas: 20_000,
          vatAmountHalalas: 3_000,
          totalHalalas: 23_000,
          bankAccountRef: 'test-account',
          paymentReference: `pay-search-b-${unique}`,
        },
      ],
    });
  });

  ownerToken = await loginUser(app, emails.owner, password);
  adminToken = await loginUser(app, emails.admin, password);
  teacherToken = await loginUser(app, emails.teacher, password);
  instructorToken = await loginUser(app, emails.instructor, password);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.invoice.deleteMany({ where: { schoolId: { in: [schoolAId, schoolBId] } } });
    await tx.course.deleteMany({ where: { id: { in: [courseId, draftCourseId, ...capCourseIds] } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolAId, schoolBId] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolAId, schoolBId] } } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

describe('global search authorization', () => {
  it('requires authentication', async () => {
    await request(app).get('/api/v1/search?q=test').expect(401);
  });

  it('validates the query length', async () => {
    await request(app).get('/api/v1/search?q=a').set(auth(ownerToken)).expect(400);
    await request(app).get('/api/v1/search').set(auth(ownerToken)).expect(400);
    await request(app).get(`/api/v1/search?q=${'x'.repeat(81)}`).set(auth(ownerToken)).expect(400);
  });

  it('gives the owner all five groups across schools', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${unique}`)
      .set(auth(ownerToken))
      .expect(200);

    const groups = response.body.groups;
    expect(groups.courses.map((row: { id: string }) => row.id)).toEqual(
      expect.arrayContaining([courseId, draftCourseId]),
    );
    expect(groups.students).toHaveLength(2);
    expect(groups.trainers).toHaveLength(3);
    expect(groups.invoices).toHaveLength(2);
    expect(groups.schools).toHaveLength(2);
    expect(response.body.query).toBe(unique);
  });

  it('gives school admins all five groups but scopes school-owned data to their school', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${unique}`)
      .set(auth(adminToken))
      .expect(200);

    const groups = response.body.groups;
    expect(groups.courses.map((row: { id: string }) => row.id)).toContain(courseId);
    expect(groups.courses.map((row: { id: string }) => row.id)).not.toContain(draftCourseId);
    expect(groups.students.every((row: { schoolId: string }) => row.schoolId === schoolAId)).toBe(true);
    expect(groups.trainers.every((row: { schoolId: string }) => row.schoolId === schoolAId)).toBe(true);
    expect(groups.invoices.every((row: { number: string }) => row.number.endsWith('-A'))).toBe(true);
    expect(groups.schools.every((row: { id: string }) => row.id === schoolAId)).toBe(true);
  });

  it('gives teachers courses, students and trainers, without billing or school records', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${unique}`)
      .set(auth(teacherToken))
      .expect(200);

    const groups = response.body.groups;
    expect(groups.courses.length).toBeGreaterThan(0);
    expect(groups.students.length).toBeGreaterThan(0);
    expect(groups.trainers.length).toBeGreaterThan(0);
    expect(groups.invoices).toEqual([]);
    expect(groups.schools).toEqual([]);
  });

  it('gives platform instructors courses only', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${unique}`)
      .set(auth(instructorToken))
      .expect(200);

    const groups = response.body.groups;
    expect(groups.courses.map((row: { id: string }) => row.id)).toContain(courseId);
    expect(groups.courses.map((row: { id: string }) => row.id)).not.toContain(draftCourseId);
    expect(groups.students).toEqual([]);
    expect(groups.trainers).toEqual([]);
    expect(groups.invoices).toEqual([]);
    expect(groups.schools).toEqual([]);
  });
});

describe('global search results', () => {
  it('matches case-insensitively and returns only safe metadata', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${unique.toUpperCase()}`)
      .set(auth(ownerToken))
      .expect(200);

    const trainer = response.body.groups.trainers.find(
      (row: { email: string }) => row.email === emails.admin,
    );
    expect(trainer).toMatchObject({
      name: `Search Admin ${unique}`,
      role: 'SCHOOL_ADMIN',
      schoolName: `Search School A ${unique}`,
    });
    expect(trainer).not.toHaveProperty('passwordHash');

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('coverKey');
    expect(serialized).not.toContain('refreshToken');
    expect(serialized).not.toContain('agora');
    expect(serialized).not.toContain('channelName');
  });

  it('caps each group at eight results', async () => {
    const response = await request(app)
      .get(`/api/v1/search?q=${encodeURIComponent(`search cap ${capUnique}`)}`)
      .set(auth(ownerToken))
      .expect(200);

    expect(response.body.groups.courses).toHaveLength(8);
    expect(response.body.groups.students).toEqual([]);
  });
});
