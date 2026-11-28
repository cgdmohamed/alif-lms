import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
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
let lessonId: string;

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  ownerEmail = `question-owner-${unique}@test.local`;
  studentEmail = `question-student-${unique}@test.local`;
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    await tx.user.create({
      data: {
        email: ownerEmail,
        name: 'Question Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    await tx.user.create({
      data: { email: studentEmail, name: 'Question Student', passwordHash: hash },
    });
    const course = await tx.course.create({ data: { title: `Question Course ${unique}` } });
    courseId = course.id;
    const module = await tx.module.create({ data: { courseId, title: 'وحدة الأسئلة', order: 0 } });
    moduleId = module.id;
    const lesson = await tx.lesson.create({
      data: { moduleId, title: 'درس الأسئلة', order: 0, type: 'VIDEO', kind: 'QUIZ' },
    });
    lessonId = lesson.id;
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

async function createQuestion(options: string[] = ['أ', 'ب']) {
  const res = await request(app)
    .post(`/api/v1/library/lessons/${lessonId}/questions`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ prompt: 'السؤال الأصلي', options, correctIndex: 0, points: 1 });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('question editor endpoints', () => {
  it('lets only the platform owner edit and delete questions', async () => {
    const questionId = await createQuestion();
    const path = `/api/v1/library/questions/${questionId}`;
    expect(
      (await request(app).patch(path).set('Authorization', `Bearer ${studentToken}`).send({ prompt: 'محاولة' }))
        .status,
    ).toBe(403);
    expect((await request(app).delete(path).set('Authorization', `Bearer ${studentToken}`)).status).toBe(403);

    const updated = await request(app)
      .patch(path)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ prompt: 'سؤال معدّل' });
    expect(updated.status).toBe(200);
    expect(updated.body.prompt).toBe('سؤال معدّل');
    expect(updated.body.options).toEqual(['أ', 'ب']);

    expect((await request(app).delete(path).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);
    expect((await request(app).delete(path).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(404);
  });

  it('updates options, correct answer and points together', async () => {
    const questionId = await createQuestion();
    const res = await request(app)
      .patch(`/api/v1/library/questions/${questionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ options: ['واحد', 'اثنان', 'ثلاثة'], correctIndex: 2, points: 3 });
    expect(res.status).toBe(200);
    expect(res.body.options).toEqual(['واحد', 'اثنان', 'ثلاثة']);
    expect(res.body.correctIndex).toBe(2);
    expect(res.body.points).toBe(3);

    await request(app)
      .delete(`/api/v1/library/questions/${questionId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
  });

  it('rejects a correct answer outside the new options range', async () => {
    const questionId = await createQuestion();
    const res = await request(app)
      .patch(`/api/v1/library/questions/${questionId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ options: ['أ', 'ب'], correctIndex: 5 });
    expect(res.status).toBe(400);

    await request(app)
      .delete(`/api/v1/library/questions/${questionId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
  });

  it('reopens activity question definitions for the owner only', async () => {
    const created = await request(app)
      .post(`/api/v1/library/lessons/${lessonId}/questions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        prompt: 'سؤال نشاط تفاعلي',
        points: 1,
        activityKind: 'FILL_IN_THE_BLANKS',
        activityConfig: {
          skillCodes: [],
          participantMode: 'INDIVIDUAL',
          kind: 'FILL_IN_THE_BLANKS',
          blankIds: ['b1'],
          text: 'المدرسة {{b1}}',
        },
        answerSpec: {
          kind: 'FILL_IN_THE_BLANKS',
          blanks: [{ id: 'b1', acceptedAnswers: ['نور'] }],
        },
      });
    expect(created.status).toBe(201);
    const questionId = created.body.id as string;
    const path = `/api/v1/library/questions/${questionId}/definition`;

    expect((await request(app).get(path).set('Authorization', `Bearer ${studentToken}`)).status).toBe(403);
    const definition = await request(app).get(path).set('Authorization', `Bearer ${ownerToken}`);
    expect(definition.status).toBe(200);
    expect(definition.body.config).toMatchObject({
      kind: 'FILL_IN_THE_BLANKS',
      text: 'المدرسة {{b1}}',
    });
    expect(definition.body.answerSpec).toMatchObject({
      blanks: [{ id: 'b1', acceptedAnswers: ['نور'] }],
    });

    const legacyId = await createQuestion();
    expect(
      (
        await request(app)
          .get(`/api/v1/library/questions/${legacyId}/definition`)
          .set('Authorization', `Bearer ${ownerToken}`)
      ).status,
    ).toBe(404);

    await request(app)
      .delete(`/api/v1/library/questions/${questionId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    await request(app)
      .delete(`/api/v1/library/questions/${legacyId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
  });
});
