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
const roles = {
  admin: MembershipRole.SCHOOL_ADMIN,
  teacher: MembershipRole.SCHOOL_TEACHER,
  student: MembershipRole.STUDENT,
};
type Who = keyof typeof roles;

let schoolId: string;
const userIds: string[] = [];
const tokens = {} as Record<Who, string>;

const get = (who: Who, path: string) =>
  request(app).get(`/api/v1/billing${path}`).set('Authorization', `Bearer ${tokens[who]}`);

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Bill School', code: `BR${unique}` } });
    schoolId = school.id;
    for (const who of Object.keys(roles) as Who[]) {
      const user = await tx.user.create({
        data: { email: `bill-${who}-${unique}@test.local`, name: `Bill ${who}`, passwordHash },
      });
      userIds.push(user.id);
      await tx.schoolMembership.create({
        data: {
          userId: user.id,
          schoolId,
          role: roles[who],
          studentCode: who === 'student' ? generateStudentCode() : null,
        },
      });
    }
  });
  for (const who of Object.keys(roles) as Who[]) {
    tokens[who] = await loginUser(app, `bill-${who}-${unique}@test.local`, password);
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

const id = randomUUID();
const financePaths = [
  '/invoices',
  `/invoices/${id}`,
  `/invoices/${id}/pdf`,
  '/statements',
  '/statements/export.csv',
  '/contracts',
  `/contracts/${id}`,
  '/seats',
  '/licenses',
];

describe('school billing reads', () => {
  it.each(financePaths)('refuses teachers and students: %s', async (path) => {
    expect((await get('teacher', path)).status).toBe(403);
    expect((await get('student', path)).status).toBe(403);
  });

  it.each(['/invoices', '/statements', '/contracts', '/seats', '/licenses'])(
    'stays open to the school admin: %s',
    async (path) => {
      expect((await get('admin', path)).status).toBe(200);
    },
  );

  it('keeps the per-course access check open to students', async () => {
    expect((await get('student', `/access/${id}`)).status).not.toBe(403);
  });
});
