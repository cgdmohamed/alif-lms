import { randomUUID } from 'node:crypto';
import { ActivityResultStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem, type DbContext } from '../src/db.js';
import { gradeActivityRun } from '../src/modules/library/attempt-run.service.js';
import {
  activityContextKey,
  reorderLessons,
  reorderModules,
  submitQuiz,
} from '../src/modules/library/library.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
let schoolId: string;
let courseId: string;
let firstModuleId: string;
let secondModuleId: string;
let lessonId: string;
let secondLessonId: string;
let studentId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const student = await tx.user.create({
      data: {
        email: `quiz-student-${unique}@test.local`,
        name: 'Quiz Student',
        passwordHash: await hashPassword('Password123!'),
      },
    });
    studentId = student.id;
    const school = await tx.school.create({ data: { name: 'Quiz School', code: `QZ${unique}` } });
    schoolId = school.id;
    await tx.schoolMembership.create({
      data: { userId: studentId, schoolId, role: 'STUDENT' },
    });
    const course = await tx.course.create({
      data: { title: `Quiz Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({
      data: { courseId, title: 'الوحدة الأولى', order: 0 },
    });
    firstModuleId = module.id;
    const secondModule = await tx.module.create({
      data: { courseId, title: 'الوحدة الثانية', order: 1 },
    });
    secondModuleId = secondModule.id;
    const lesson = await tx.lesson.create({
      data: { moduleId: module.id, title: 'الدرس الأول', order: 0 },
    });
    lessonId = lesson.id;
    const secondLesson = await tx.lesson.create({
      data: { moduleId: module.id, title: 'الدرس الثاني', order: 1 },
    });
    secondLessonId = secondLesson.id;
    await tx.question.createMany({
      data: [
        { lessonId, prompt: 'س1', options: ['أ', 'ب'], correctIndex: 1, points: 2, order: 0 },
        { lessonId, prompt: 'س2', options: ['أ', 'ب'], correctIndex: 0, points: 1, order: 1 },
      ],
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.question.deleteMany({ where: { lessonId } });
    await tx.lesson.deleteMany({ where: { moduleId: { in: [firstModuleId, secondModuleId] } } });
    await tx.module.deleteMany({ where: { courseId } });
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.delete({ where: { id: studentId } });
  });
  await prisma.$disconnect();
});

describe('lesson quizzes', () => {
  // Built at call time: describe bodies run before beforeAll assigns these ids.
  const studentAuth = (): AuthContext => ({
    userId: studentId,
    globalRole: 'NONE',
    schoolId,
    schoolRole: 'STUDENT',
  });

  it('requires an active course license', async () => {
    await expect(submitQuiz(lessonId, { answers: [1, 0] }, studentAuth())).rejects.toThrow();
  });

  it('grades answers on the server without exposing correctIndex', async () => {
    await withSystem(async (tx) => {
      await tx.license.create({
        data: {
          schoolId,
          courseId,
          seats: 5,
          periodMonths: 1,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await tx.assignment.create({
        data: { schoolId, courseId, target: 'STUDENT', studentId },
      });
    });

    const result = await submitQuiz(
      lessonId,
      { answers: [1, 1], idempotencyKey: `grade-${unique}` },
      studentAuth(),
    );
    expect(result.totalQuestions).toBe(2);
    expect(result.correctAnswers).toBe(1);
    expect(result.earnedPoints).toBe(2);
    expect(result.totalPoints).toBe(3);
    expect(result.scorePercent).toBe(67);
    expect(result.results).toEqual([true, false]);
    expect(result.runId).toBeTruthy();
    expect(result.mode).toBe('PRACTICE');
    expect(JSON.stringify(result)).not.toContain('correctIndex');
  });

  it('freezes private answer specs on one run and per-answer results on Attempt rows', async () => {
    const result = await submitQuiz(
      lessonId,
      { answers: [1, 0], idempotencyKey: `snapshot-${unique}` },
      studentAuth(),
    );
    const run = await withSystem((tx) =>
      tx.attemptRun.findUnique({
        where: { id: result.runId! },
        include: { attempts: { orderBy: { ordinal: 'asc' } } },
      }),
    );
    expect(run).not.toBeNull();
    expect(run!.mode).toBe('PRACTICE');
    expect(run!.score).toBe(3);
    expect(run!.maxScore).toBe(3);
    expect(run!.attempts).toHaveLength(2);
    expect(run!.attempts.map((attempt) => attempt.answerIndex)).toEqual([1, 0]);
    expect(run!.attempts.every((attempt) => attempt.runId === run!.id)).toBe(true);

    const definition = run!.definitionSnapshot as { questions: Array<Record<string, unknown>> };
    const answerSpec = run!.answerSpecSnapshot as { questions: Array<Record<string, unknown>> };
    expect(definition.questions[0]).not.toHaveProperty('correctIndex');
    expect(answerSpec.questions[0]).toMatchObject({ correctIndex: 1 });
    expect(JSON.stringify(run!.definitionSnapshot)).not.toContain('correctIndex');

    const completion = await withSystem((tx) =>
      tx.lessonCompletion.findUnique({
        where: {
          schoolId_studentId_lessonId: { schoolId, studentId, lessonId },
        },
      }),
    );
    expect(completion?.sourceRunId).toBe(run!.id);
    const progress = await withSystem((tx) =>
      tx.progress.findUnique({
        where: { schoolId_studentId_courseId: { schoolId, studentId, courseId } },
      }),
    );
    expect(progress).toMatchObject({ completedLessons: 1, totalLessons: 2, pct: 50 });
  });

  it('makes retries idempotent for the same student, lesson and execution mode', async () => {
    const idempotencyKey = `retry-${unique}`;
    const first = await submitQuiz(lessonId, { answers: [1, 0], idempotencyKey }, studentAuth());
    const second = await submitQuiz(lessonId, { answers: [0, 1], idempotencyKey }, studentAuth());

    expect(second.runId).toBe(first.runId);
    expect(second.results).toEqual(first.results);
    const count = await withSystem((tx) =>
      tx.attemptRun.count({ where: { schoolId, studentId, idempotencyKey } }),
    );
    expect(count).toBe(1);
    expect(
      activityContextKey({ lessonId, mode: 'PRACTICE' }),
    ).toBe(`${lessonId}|PRACTICE||`);
  });

  it('accepts -1 as unanswered without treating it as a correct answer', async () => {
    const result = await submitQuiz(
      lessonId,
      { answers: [1, -1], idempotencyKey: `unanswered-${unique}` },
      studentAuth(),
    );
    expect(result.results).toEqual([true, false]);
    const attempts = await withSystem((tx) =>
      tx.attempt.findMany({ where: { runId: result.runId! }, orderBy: { ordinal: 'asc' } }),
    );
    expect(attempts[1]).toMatchObject({ answerIndex: -1, resultStatus: 'UNANSWERED' });
    expect(attempts[1].answer).toEqual({ kind: 'SINGLE_CHOICE', choiceIndex: null });
  });

  it('rejects an answer count that does not match the frozen definition', async () => {
    await expect(
      submitQuiz(
        lessonId,
        { answers: [1], idempotencyKey: `bad-count-${unique}` },
        studentAuth(),
      ),
    ).rejects.toThrow(/عدد الإجابات/);
  });

  it('grades pending activity runs with the shared grading controls', async () => {
    const runId = await withSystem(async (tx) => {
      const run = await tx.attemptRun.create({
        data: {
          schoolId,
          studentId,
          courseId,
          lessonId,
          mode: 'PRACTICE',
          contextKey: `open|${unique}`,
          idempotencyKey: `open-${unique}`,
          definitionSnapshot: { schemaVersion: 1, questions: [] },
          answerSpecSnapshot: { schemaVersion: 1, questions: [] },
          maxScore: 10,
          resultStatus: ActivityResultStatus.PENDING,
        },
        select: { id: true },
      });
      return run.id;
    });
    const platformAuth: DbContext = {
      userId: studentId,
      isPlatform: true,
    };
    const graded = await gradeActivityRun(
      runId,
      { points: 8, status: ActivityResultStatus.GRADED },
      platformAuth,
    );
    expect(graded).toMatchObject({ score: 8, maxScore: 10, scorePercent: 80, resultStatus: 'GRADED' });
    await expect(
      gradeActivityRun(
        runId,
        { points: 11, status: ActivityResultStatus.GRADED },
        platformAuth,
      ),
    ).rejects.toThrow(/الحد الأعلى/);

    const foreignTeacher: DbContext = {
      userId: `foreign-${unique}`,
      schoolId: randomUUID(),
      schoolRole: 'SCHOOL_TEACHER',
    };
    await expect(
      gradeActivityRun(
        runId,
        { points: 5, status: ActivityResultStatus.GRADED },
        foreignTeacher,
      ),
    ).rejects.toThrow(/غير موجودة/);
  });
});

describe('course structure ordering', () => {
  it('persists full module and lesson orders sequentially', async () => {
    const modules = await reorderModules(courseId, [secondModuleId, firstModuleId]);
    expect(modules.map((module) => module.id)).toEqual([secondModuleId, firstModuleId]);
    expect(modules.map((module) => module.order)).toEqual([0, 1]);

    const lessons = await reorderLessons(firstModuleId, [secondLessonId, lessonId]);
    expect(lessons.map((lesson) => lesson.id)).toEqual([secondLessonId, lessonId]);
    expect(lessons.map((lesson) => lesson.order)).toEqual([0, 1]);
  });

  it('rejects incomplete or foreign reorder lists', async () => {
    await expect(reorderModules(courseId, [firstModuleId])).rejects.toThrow();
    await expect(reorderLessons(firstModuleId, [lessonId, randomUUID()])).rejects.toThrow();
  });
});
