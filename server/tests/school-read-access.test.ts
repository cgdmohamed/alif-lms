import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const emails = {
  admin: `read-admin-${unique}@test.local`,
  teacher: `read-teacher-${unique}@test.local`,
  student: `read-student-${unique}@test.local`,
  classmate: `read-classmate-${unique}@test.local`,
};
const classmateCode = generateStudentCode();

let schoolId: string;
let classmateMembershipId: string;
const userIds: string[] = [];
const tokens = {} as Record<keyof typeof emails, string>;

const get = (who: keyof typeof emails, path: string) =>
  request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${tokens[who]}`);

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Read School', code: `RD${unique}` } });
    schoolId = school.id;
    const roles = {
      admin: MembershipRole.SCHOOL_ADMIN,
      teacher: MembershipRole.SCHOOL_TEACHER,
      student: MembershipRole.STUDENT,
      classmate: MembershipRole.STUDENT,
    };
    for (const key of Object.keys(roles) as Array<keyof typeof roles>) {
      const user = await tx.user.create({
        data: { email: emails[key], name: `Read ${key} ${unique}`, passwordHash },
      });
      userIds.push(user.id);
      const membership = await tx.schoolMembership.create({
        data: {
          userId: user.id,
          schoolId,
          role: roles[key],
          studentCode:
            key === 'classmate' ? classmateCode : key === 'student' ? generateStudentCode() : null,
        },
      });
      if (key === 'classmate') classmateMembershipId = membership.id;
    }
  });
  for (const key of Object.keys(emails) as Array<keyof typeof emails>) {
    tokens[key] = await loginUser(app, emails[key], password);
  }
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

describe('school lists are for school staff', () => {
  const paths = [
    (id: string) => `/schools/${id}/members`,
    (id: string) => `/schools/${id}/classes`,
    (id: string) => `/exports/schools/${id}/members.csv`,
    (id: string) => `/exports/schools/${id}/classes.csv`,
    (id: string) => `/schools/${id}/assignments`,
    (id: string) => `/schools/${id}/assignments/seats?courseId=${randomUUID()}`,
  ];

  it.each(paths.map((path) => [path('{school}'), path] as const))(
    'refuses a student: %s',
    async (_label, path) => {
      expect((await get('student', path(schoolId))).status).toBe(403);
    },
  );

  it('keeps the member list for teachers, without student login codes', async () => {
    const res = await get('teacher', `/schools/${schoolId}/members`).expect(200);
    expect(res.body.items.length).toBe(4);
    expect(JSON.stringify(res.body)).not.toContain(classmateCode);
  });

  it('shows login codes to the school admin', async () => {
    const res = await get('admin', `/schools/${schoolId}/members`).expect(200);
    expect(JSON.stringify(res.body)).toContain(classmateCode);
  });

  it('hides login codes from teachers on the student profile', async () => {
    const path = `/schools/${schoolId}/profiles/students/${classmateMembershipId}`;
    expect(JSON.stringify((await get('teacher', path).expect(200)).body)).not.toContain(classmateCode);
    expect(JSON.stringify((await get('admin', path).expect(200)).body)).toContain(classmateCode);
  });

  it('hides login codes from teachers in search', async () => {
    const path = `/search?q=${encodeURIComponent(`classmate ${unique}`)}`;
    const teacher = await get('teacher', path).expect(200);
    expect(teacher.body.groups.students).toHaveLength(1);
    expect(JSON.stringify(teacher.body)).not.toContain(classmateCode);
    expect(JSON.stringify((await get('admin', path).expect(200)).body)).toContain(classmateCode);
  });
});
