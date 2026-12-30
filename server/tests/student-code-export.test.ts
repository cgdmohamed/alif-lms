import { randomUUID } from 'node:crypto';
import { MembershipRole, MembershipStatus } from '@prisma/client';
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
const email = (name: string) => `codes-${name}-${unique}@test.local`;
const activeCodes = Array.from({ length: 25 }, () => generateStudentCode());
const inactiveCode = generateStudentCode();

let schoolId: string;
const userIds: string[] = [];

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const school = await tx.school.create({ data: { name: 'Codes School', code: `CD${unique}` } });
    schoolId = school.id;
    const add = async (name: string, role: MembershipRole, studentCode?: string, status?: MembershipStatus) => {
      const user = await tx.user.create({ data: { email: email(name), name, passwordHash } });
      userIds.push(user.id);
      await tx.schoolMembership.create({
        data: { userId: user.id, schoolId, role, studentCode, status },
      });
    };
    await add('admin', MembershipRole.SCHOOL_ADMIN);
    await add('teacher', MembershipRole.SCHOOL_TEACHER);
    for (const [index, code] of activeCodes.entries()) {
      await add(`student${index}`, MembershipRole.STUDENT, code);
    }
    await add('left', MembershipRole.STUDENT, inactiveCode, MembershipStatus.INACTIVE);
  });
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

const download = async (name: string) =>
  request(app)
    .get(`/api/v1/exports/schools/${schoolId}/student-codes.csv`)
    .set('Authorization', `Bearer ${await loginUser(app, email(name), password)}`);

describe('student code export', () => {
  it('gives the school admin every active student code and records the download', async () => {
    const res = await download('admin');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    for (const code of activeCodes) expect(res.text).toContain(code);
    expect(res.text).not.toContain(inactiveCode);
    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({ where: { schoolId, action: 'ADMIN_EXPORTED' } }),
    );
    expect(audit?.metadata).toMatchObject({ kind: 'STUDENT_CODES', rows: activeCodes.length });
  });

  it.each(['teacher', 'student0'])('is refused to a %s', async (name) => {
    expect((await download(name)).status).toBe(403);
  });
});
