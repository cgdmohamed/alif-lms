import { randomUUID } from 'node:crypto';
import { AssignmentTarget, MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let schoolId: string;
let classId: string;
let courseId: string;
let studentEmail: string;
let otherStudentEmail: string;
let directAssignmentId: string;
let classAssignmentId: string;
let otherAssignmentId: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  studentEmail = `my-assign-s1-${unique}@test.local`;
  otherStudentEmail = `my-assign-s2-${unique}@test.local`;
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const student = await tx.user.create({
      data: { email: studentEmail, name: 'My Assignments Student', passwordHash: hash },
    });
    const other = await tx.user.create({
      data: { email: otherStudentEmail, name: 'Other Student', passwordHash: hash },
    });
    const school = await tx.school.create({
      data: { name: 'My Assignments School', code: `MA${unique}` },
    });
    schoolId = school.id;
    const classGroup = await tx.classGroup.create({ data: { schoolId, name: 'صف الاختبار' } });
    classId = classGroup.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: student.id, schoolId, classGroupId: classId, role: MembershipRole.STUDENT },
        { userId: other.id, schoolId, role: MembershipRole.STUDENT },
      ],
    });
    const course = await tx.course.create({
      data: { title: `My Assignments Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;

    directAssignmentId = (
      await tx.assignment.create({
        data: {
          schoolId,
          courseId,
          target: AssignmentTarget.STUDENT,
          studentId: student.id,
          dueAt: new Date(Date.now() + 3 * 86_400_000),
        },
      })
    ).id;
    classAssignmentId = (
      await tx.assignment.create({
        data: {
          schoolId,
          courseId,
          target: AssignmentTarget.CLASS,
          classGroupId: classId,
        },
      })
    ).id;
    otherAssignmentId = (
      await tx.assignment.create({
        data: {
          schoolId,
          courseId,
          target: AssignmentTarget.STUDENT,
          studentId: other.id,
        },
      })
    ).id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.assignment.deleteMany({ where: { schoolId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.classGroup.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.course.delete({ where: { id: courseId } });
    const emails = [studentEmail, otherStudentEmail];
    const users = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
  });
  await prisma.$disconnect();
});

describe('my assignments endpoint', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/assignments/me');
    expect(res.status).toBe(401);
  });

  it('returns direct and class assignments for the signed-in student', async () => {
    const token = await login(studentEmail);
    const res = await request(app)
      .get('/api/v1/assignments/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const rows = res.body as Array<{ id: string; course: { title: string }; dueAt: string | null }>;
    expect(rows.map((row) => row.id).sort()).toEqual([classAssignmentId, directAssignmentId].sort());
    const direct = rows.find((row) => row.id === directAssignmentId);
    expect(direct?.course.title).toContain('My Assignments Course');
    expect(direct?.dueAt).toBeTruthy();
  });

  it('does not leak another student\'s assignments', async () => {
    const token = await login(otherStudentEmail);
    const res = await request(app)
      .get('/api/v1/assignments/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const ids = (res.body as Array<{ id: string }>).map((row) => row.id);
    expect(ids).toContain(otherAssignmentId);
    expect(ids).not.toContain(directAssignmentId);
    expect(ids).not.toContain(classAssignmentId);
  });
});
