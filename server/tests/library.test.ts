import { randomUUID } from 'node:crypto';
import { ActivityResultStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem, type DbContext } from '../src/db.js';
import { gradeActivityRun } from '../src/modules/library/attempt-run.service.js';
import {
  activityContextKey,
  createQuestion,
  getLatestQuizResult,
  reorderLessons,
  reorderModules,
  submitQuiz,
  updateQuestion,
} from '../src/modules/library/library.service.js';
import { submitQuizSchema } from '../src/modules/library/library.schemas.js';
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

  it('grades on the server and discloses the review only with the submitted result', async () => {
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
    expect(result.attemptNumber).toBeGreaterThan(0);
    expect(result.questionResults?.map((item) => item.correctAnswer)).toEqual(['ب', 'أ']);
    expect(JSON.stringify(result)).not.toContain('answerSpec');

    const reopened = await getLatestQuizResult(lessonId, studentAuth());
    expect(reopened?.runId).toBe(result.runId);
    expect(reopened?.questionResults?.map((item) => item.selectedAnswer)).toEqual(['ب', 'ب']);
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

  it('records a supplied quiz startedAt separately from the submission time', async () => {
    const startedAt = new Date(Date.now() - 90_000).toISOString();
    expect(
      submitQuizSchema.safeParse({
        answers: [1, 0],
        startedAt: new Date(Date.now() + 90_000).toISOString(),
      }).success,
    ).toBe(false);
    const result = await submitQuiz(
      lessonId,
      { answers: [1, 0], startedAt, idempotencyKey: `clock-${unique}` },
      studentAuth(),
    );
    expect(new Date(result.startedAt).toISOString()).toBe(startedAt);
    expect(result.completedAt).not.toBeNull();
    expect(result.completedAt!.getTime()).toBeGreaterThan(new Date(startedAt).getTime());
    const row = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({ where: { id: result.runId! } }),
    );
    expect(row.startedAt.toISOString()).toBe(startedAt);
    expect(row.completedAt!.getTime()).toBeGreaterThan(row.startedAt.getTime());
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

  it('splits a manual grade across attempts without duplicating the run score', async () => {
    const platformAuth: DbContext = { userId: studentId, isPlatform: true };
    const createPendingRun = (key: string, weights: Array<number | null>) =>
      withSystem(async (tx) => {
        const run = await tx.attemptRun.create({
          data: {
            schoolId,
            studentId,
            courseId,
            lessonId,
            mode: 'PRACTICE',
            contextKey: `manual|${key}`,
            idempotencyKey: key,
            definitionSnapshot: { schemaVersion: 1, questions: [] },
            answerSpecSnapshot: { schemaVersion: 1, questions: [] },
            maxScore: 6,
            resultStatus: ActivityResultStatus.PENDING,
          },
          select: { id: true },
        });
        await tx.attempt.createMany({
          data: weights.map((pointsPossible, ordinal) => ({
            schoolId,
            studentId,
            lessonId,
            runId: run.id,
            ordinal,
            answerIndex: -1,
            isCorrect: false,
            score: 0,
            pointsPossible,
            resultStatus: ActivityResultStatus.PENDING,
          })),
        });
        return run.id;
      });

    const weightedId = await createPendingRun(`weighted-${unique}`, [3, 2, 1]);
    const weightedGrade = await gradeActivityRun(
      weightedId,
      { points: 4, status: ActivityResultStatus.GRADED },
      platformAuth,
    );
    expect(weightedGrade.score).toBe(4);
    const weighted = await withSystem((tx) =>
      tx.attempt.findMany({ where: { runId: weightedId }, orderBy: { ordinal: 'asc' } }),
    );
    expect(weighted.map((attempt) => attempt.pointsEarned)).toEqual([2, 1, 1]);
    expect(weighted.map((attempt) => attempt.score)).toEqual([2, 1, 1]);
    expect(weighted.reduce((sum, attempt) => sum + (attempt.pointsEarned ?? 0), 0)).toBe(4);
    expect(weighted.every((attempt) => attempt.resultStatus === 'GRADED')).toBe(true);
    // Only the item that earned all of its possible points is correct.
    expect(weighted.map((attempt) => attempt.isCorrect)).toEqual([false, false, true]);

    const evenId = await createPendingRun(`even-${unique}`, [null, null]);
    const evenGrade = await gradeActivityRun(
      evenId,
      { points: 5, status: ActivityResultStatus.GRADED },
      platformAuth,
    );
    expect(evenGrade.score).toBe(5);
    const even = await withSystem((tx) =>
      tx.attempt.findMany({ where: { runId: evenId }, orderBy: { ordinal: 'asc' } }),
    );
    expect(even.map((attempt) => attempt.pointsEarned)).toEqual([3, 2]);
    expect(even.reduce((sum, attempt) => sum + (attempt.pointsEarned ?? 0), 0)).toBe(5);
  });

  it('grades heterogeneous quiz questions from frozen definitions', async () => {
    const mixedLessonId = await withSystem(async (tx) => {
      const lesson = await tx.lesson.create({
        data: { moduleId: firstModuleId, title: 'اختبار مختلط', kind: 'QUIZ', order: 5 },
      });
      await tx.question.create({
        data: {
          lessonId: lesson.id,
          prompt: 'سؤال تقليدي',
          options: ['أ', 'ب'],
          correctIndex: 1,
          points: 2,
          order: 0,
        },
      });
      await tx.question.create({
        data: {
          lessonId: lesson.id,
          prompt: 'نشاط متعدد الإجابات',
          options: [],
          correctIndex: -1,
          points: 3,
          order: 1,
          activityKind: 'MULTIPLE_CHOICE',
          activityConfig: {
            skillCodes: [],
            participantMode: 'INDIVIDUAL',
            kind: 'MULTIPLE_CHOICE',
            options: ['أ', 'ب', 'ج'],
          },
          answerSpec: {
            kind: 'MULTIPLE_CHOICE',
            options: ['أ', 'ب', 'ج'],
            correctIndexes: [0, 2],
          },
        },
      });
      return lesson.id;
    });

    try {
      const result = await submitQuiz(
        mixedLessonId,
        {
          answers: [1, { kind: 'MULTIPLE_CHOICE', choiceIndexes: [2, 0] }],
          idempotencyKey: `mixed-${unique}`,
        },
        studentAuth(),
      );
      expect(result).toMatchObject({
        totalQuestions: 2,
        correctAnswers: 2,
        earnedPoints: 5,
        totalPoints: 5,
      });
      const run = await withSystem((tx) =>
        tx.attemptRun.findUniqueOrThrow({
          where: { id: result.runId! },
          include: { attempts: { orderBy: { ordinal: 'asc' } } },
        }),
      );
      const definition = run.definitionSnapshot as { questions: Array<Record<string, unknown>> };
      const spec = run.answerSpecSnapshot as { questions: Array<Record<string, unknown>> };
      expect(definition.questions[1]).toMatchObject({ kind: 'MULTIPLE_CHOICE' });
      expect(spec.questions[1]).toMatchObject({ correctIndexes: [0, 2] });
      expect(run.attempts.map((attempt) => attempt.isCorrect)).toEqual([true, true]);
      expect(JSON.stringify(run.definitionSnapshot)).not.toContain('correctIndexes');

      await expect(
        submitQuiz(
          mixedLessonId,
          {
            answers: [1, { kind: 'MULTIPLE_CHOICE', choiceIndexes: [0, 0] }],
            idempotencyKey: `mixed-invalid-${unique}`,
          },
          studentAuth(),
        ),
      ).rejects.toThrow(/إجابة/);
    } finally {
      await withSystem(async (tx) => {
        await tx.lessonCompletion.deleteMany({ where: { lessonId: mixedLessonId } });
        await tx.attemptRun.deleteMany({ where: { lessonId: mixedLessonId } });
        await tx.question.deleteMany({ where: { lessonId: mixedLessonId } });
        await tx.lesson.delete({ where: { id: mixedLessonId } });
      });
    }
  });

  it('allows activity questions only inside quiz items and hides their answer specs', async () => {
    const activityFields = {
      prompt: 'نشاط سؤال',
      activityKind: 'MULTIPLE_CHOICE' as const,
      activityConfig: {
        skillCodes: [],
        participantMode: 'INDIVIDUAL' as const,
        kind: 'MULTIPLE_CHOICE' as const,
        options: ['أ', 'ب'],
      },
      answerSpec: {
        kind: 'MULTIPLE_CHOICE' as const,
        options: ['أ', 'ب'],
        correctIndexes: [0],
      },
    };
    await expect(createQuestion(lessonId, activityFields)).rejects.toThrow(/الاختبار/);

    const quizLessonId = await withSystem(async (tx) => {
      const lesson = await tx.lesson.create({
        data: { moduleId: firstModuleId, title: 'اختبار الأسئلة', kind: 'QUIZ', order: 6 },
      });
      return lesson.id;
    });
    try {
      const created = await createQuestion(quizLessonId, activityFields);
      expect(created).not.toHaveProperty('answerSpec');
      await expect(updateQuestion(created.id, { options: ['أ', 'ب'] })).rejects.toThrow(/الخيارات/);
    } finally {
      await withSystem(async (tx) => {
        await tx.question.deleteMany({ where: { lessonId: quizLessonId } });
        await tx.lesson.delete({ where: { id: quizLessonId } });
      });
    }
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
