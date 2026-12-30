import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';
const email = (name: string) => `grading-${name}-${unique}@test.local`;
const users: Record<string, string> = {};
const schoolIds: string[] = [];
let courseId: string;
let runId: string;
let quizRunId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const course = await tx.course.create({
      data: { title: `Grading ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({ data: { courseId, title: 'Unit', order: 0 } });
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: 'Open question',
        instructions: 'Explain your idea',
        kind: 'ACTIVITY',
      },
    });
    for (const [suffix, names] of [
      ['A', ['teacher', 'student']],
      ['B', ['outsider']],
    ] as const) {
      const school = await tx.school.create({
        data: { name: `Grading ${suffix}`, code: `G${suffix}${unique}` },
      });
      schoolIds.push(school.id);
      for (const name of names) {
        const user = await tx.user.create({ data: { email: email(name), name, passwordHash } });
        users[name] = user.id;
        await tx.schoolMembership.create({
          data: {
            userId: user.id,
            schoolId: school.id,
            role: name === 'student' ? MembershipRole.STUDENT : MembershipRole.SCHOOL_TEACHER,
          },
        });
      }
    }
    const run = (resultStatus: 'PENDING' | 'GRADED') =>
      tx.attemptRun.create({
        data: {
          schoolId: schoolIds[0],
          studentId: users.student,
          courseId,
          lessonId: lesson.id,
          mode: 'PRACTICE',
          contextKey: lesson.id,
          idempotencyKey: randomUUID(),
          definitionSnapshot: { kind: 'OPEN', config: { kind: 'OPEN' } },
          answerSpecSnapshot: { kind: 'OPEN', guidance: 'Look for a reason' },
          answerSnapshot: { kind: 'OPEN', text: `${resultStatus} answer` },
          maxScore: 10,
          resultStatus,
          completedAt: new Date(),
        },
      });
    runId = (await run('PENDING')).id;
    await run('GRADED');
    // A quiz with an open question: one auto-graded answer already scored, one waiting.
    quizRunId = (
      await tx.attemptRun.create({
        data: {
          schoolId: schoolIds[0],
          studentId: users.student,
          courseId,
          lessonId: lesson.id,
          mode: 'PRACTICE',
          contextKey: lesson.id,
          idempotencyKey: randomUUID(),
          definitionSnapshot: { kind: 'QUIZ_LESSON', questions: [{ prompt: 'Choose' }, { prompt: 'Explain' }] },
          answerSpecSnapshot: { questions: [{}, { guidance: 'Mention both reasons' }] },
          answerSnapshot: { answers: [] },
          score: 5,
          maxScore: 10,
          resultStatus: 'PENDING',
          completedAt: new Date(),
          attempts: {
            create: [
              { schoolId: schoolIds[0], studentId: users.student, ordinal: 0, answerIndex: 0, isCorrect: true, score: 5, pointsEarned: 5, pointsPossible: 5 },
              { schoolId: schoolIds[0], studentId: users.student, ordinal: 1, answer: { kind: 'OPEN', text: 'Because' }, answerIndex: -1, isCorrect: false, score: 0, pointsEarned: 0, pointsPossible: 5, resultStatus: 'PENDING' },
            ],
          },
        },
      })
    ).id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: Object.values(users) } } });
    await tx.attemptRun.deleteMany({ where: { courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  });
  await prisma.$disconnect();
});

const as = async (name: string) => ({
  Authorization: `Bearer ${await loginUser(app, email(name), password)}`,
});
const pending = async (name: string) =>
  request(app).get('/api/v1/library/attempt-runs/pending').set(await as(name));
const grade = async (name: string) =>
  request(app)
    .patch(`/api/v1/library/attempt-runs/${runId}/grade`)
    .set(await as(name))
    .send({ points: 8, feedback: 'Good' });

describe('grading open activities', () => {
  it('is closed to students and to other schools', async () => {
    expect((await pending('student')).status).toBe(403);
    const other = await pending('outsider');
    expect(other.status).toBe(200);
    expect(other.body.items).toEqual([]);
    expect((await grade('outsider')).status).toBe(404);
  });

  it('lists what waits for the teacher and drops it once graded', async () => {
    const before = await pending('teacher');
    expect(before.status).toBe(200);
    expect(before.body.total).toBe(2);
    expect(before.body.items.find((item: { id: string }) => item.id === runId)).toMatchObject({
      studentName: 'student',
      lessonTitle: 'Open question',
      instructions: 'Explain your idea',
      parts: [{ attemptId: null, guidance: 'Look for a reason', answer: 'PENDING answer', maxScore: 10 }],
    });

    expect((await grade('teacher')).status).toBe(200);
    expect((await pending('teacher')).body.items.map((item: { id: string }) => item.id)).toEqual([quizRunId]);
  });

  it('grades a quiz one open question at a time and keeps the earned scores', async () => {
    const list = await pending('teacher');
    const quiz = list.body.items.find((item: { id: string }) => item.id === quizRunId);
    expect(quiz.parts).toEqual([
      expect.objectContaining({ prompt: 'Explain', guidance: 'Mention both reasons', answer: 'Because', maxScore: 5 }),
    ]);
    const attempts = () =>
      withSystem((tx) => tx.attempt.findMany({ where: { runId: quizRunId }, orderBy: { ordinal: 'asc' } }));
    const [auto, open] = await attempts();
    const grade = async (body: object) =>
      request(app)
        .patch(`/api/v1/library/attempt-runs/${quizRunId}/grade`)
        .set(await as('teacher'))
        .send(body);

    // Neither one score for the whole quiz, nor a change to an auto-graded answer.
    expect((await grade({ points: 2 })).status).toBe(403);
    expect((await grade({ points: 2, attemptId: auto.id })).status).toBe(403);
    expect((await grade({ points: 6, attemptId: open.id })).status).toBe(400);

    // Any other status would close the quiz without the question having a grade.
    for (const status of ['UNANSWERED', 'INVALID', 'PENDING', 'POLL']) {
      expect((await grade({ points: 3, attemptId: open.id, status })).status).toBe(400);
    }

    const graded = await grade({ points: 3, attemptId: open.id });
    expect(graded.status).toBe(200);
    expect(graded.body).toMatchObject({ score: 8, scorePercent: 80, resultStatus: 'GRADED' });
    expect((await attempts()).map((attempt) => attempt.score)).toEqual([5, 3]);
  });

});
