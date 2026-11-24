import { randomUUID } from 'node:crypto';
import { AssignmentTarget, LicenseStatus, MembershipRole } from '@prisma/client';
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
let courseId: string;
let moduleId: string;
let lessonId: string;
let assignedEmail: string;
let unassignedEmail: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  assignedEmail = `quiz-assigned-${unique}@test.local`;
  unassignedEmail = `quiz-unassigned-${unique}@test.local`;
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const assigned = await tx.user.create({
      data: { email: assignedEmail, name: 'Quiz Student', passwordHash: hash },
    });
    const unassigned = await tx.user.create({
      data: { email: unassignedEmail, name: 'Quiz Outsider', passwordHash: hash },
    });
    const school = await tx.school.create({
      data: { name: 'Quiz School', code: `QZ${unique}` },
    });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: assigned.id, schoolId, role: MembershipRole.STUDENT },
        { userId: unassigned.id, schoolId, role: MembershipRole.STUDENT },
      ],
    });
    const course = await tx.course.create({
      data: { title: `Quiz Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({
      data: { courseId, title: 'الوحدة الأولى', order: 0 },
    });
    moduleId = module.id;
    const lesson = await tx.lesson.create({
      data: { moduleId, title: 'درس باختبار', order: 0, type: 'VIDEO' },
    });
    lessonId = lesson.id;
    await tx.question.createMany({
      data: [
        { lessonId, prompt: 'س١', options: ['أ', 'ب'], correctIndex: 0, order: 0 },
        { lessonId, prompt: 'س٢', options: ['أ', 'ب'], correctIndex: 1, order: 1 },
      ],
    });
    await tx.license.create({
      data: {
        schoolId,
        courseId,
        seats: 1,
        status: LicenseStatus.ACTIVE,
        activatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await tx.assignment.create({
      data: {
        schoolId,
        courseId,
        target: AssignmentTarget.STUDENT,
        studentId: assigned.id,
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.question.deleteMany({ where: { lessonId } });
    await tx.lesson.delete({ where: { id: lessonId } });
    await tx.module.delete({ where: { id: moduleId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.course.delete({ where: { id: courseId } });
    const emails = [assignedEmail, unassignedEmail];
    const users = await tx.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: emails } } });
  });
  await prisma.$disconnect();
});

describe('my quizzes endpoint', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/library/quizzes/me');
    expect(res.status).toBe(401);
  });

  it('lists quiz lessons for an assigned student with course and module labels', async () => {
    const token = await login(assignedEmail);
    const res = await request(app)
      .get('/api/v1/library/quizzes/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const rows = res.body as Array<{
      id: string;
      courseId: string;
      moduleId: string;
      questionCount: number;
    }>;
    const quiz = rows.find((row) => row.id === lessonId);
    expect(quiz).toBeTruthy();
    expect(quiz?.courseId).toBe(courseId);
    expect(quiz?.moduleId).toBe(moduleId);
    expect(quiz?.questionCount).toBe(2);
  });

  it('hides quizzes from students who are not assigned to the licensed course', async () => {
    const token = await login(unassignedEmail);
    const res = await request(app)
      .get('/api/v1/library/quizzes/me')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const ids = (res.body as Array<{ id: string }>).map((row) => row.id);
    expect(ids).not.toContain(lessonId);
  });
});
