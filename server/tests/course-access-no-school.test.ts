import { randomUUID } from 'node:crypto';
import { CourseStatus, GlobalRole, MembershipRole, MembershipStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';

let schoolId: string;
let courseId: string;
let lessonId: string;
const userIds: string[] = [];
const email = (name: string) => `noschool-${name}-${unique}@test.local`;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Gone School', code: `NS${unique}` } });
    schoolId = school.id;
    const create = async (name: string, globalRole?: GlobalRole) => {
      const user = await tx.user.create({
        data: {
          email: email(name),
          name,
          passwordHash,
          ...(globalRole ? { globalRole, globalRoles: { create: { role: globalRole } } } : {}),
        },
      });
      userIds.push(user.id);
      return user;
    };
    const former = await create('former');
    await tx.schoolMembership.create({
      data: {
        userId: former.id,
        schoolId,
        role: MembershipRole.SCHOOL_TEACHER,
        status: MembershipStatus.INACTIVE,
      },
    });
    await create('content', GlobalRole.PLATFORM_CONTENT_MANAGER);
    await create('instructor', GlobalRole.PLATFORM_INSTRUCTOR);
    await create('finance', GlobalRole.PLATFORM_FINANCE);
    const course = await tx.course.create({
      data: {
        title: `No school ${unique}`,
        status: CourseStatus.PUBLISHED,
        modules: {
          create: {
            title: 'M',
            order: 1,
            lessons: { create: { title: 'L', order: 1, type: 'TEXT' } },
          },
        },
      },
      include: { modules: { include: { lessons: true } } },
    });
    courseId = course.id;
    lessonId = course.modules[0]!.lessons[0]!.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

const get = async (who: string, path: string) =>
  request(app)
    .get(`/api/v1/library${path}`)
    .set('Authorization', `Bearer ${await loginUser(app, email(who), password)}`);

describe('course content for accounts with no active school', () => {
  it.each(['former', 'finance'])('is refused to a %s account', async (who) => {
    expect((await get(who, `/courses/${courseId}`)).status).toBe(403);
    expect((await get(who, `/lessons/${lessonId}/attachments`)).status).toBe(403);
  });

  it.each(['content', 'instructor'])('stays readable to platform %s staff', async (who) => {
    expect((await get(who, `/courses/${courseId}`)).status).toBe(200);
    expect((await get(who, `/lessons/${lessonId}/attachments`)).status).toBe(200);
  });
});
