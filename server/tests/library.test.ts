import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import {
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

    const result = await submitQuiz(lessonId, { answers: [1, 1] }, studentAuth());
    expect(result.totalQuestions).toBe(2);
    expect(result.correctAnswers).toBe(1);
    expect(result.earnedPoints).toBe(2);
    expect(result.totalPoints).toBe(3);
    expect(result.scorePercent).toBe(67);
    expect(result.results).toEqual([true, false]);
    expect(result).not.toHaveProperty('correctIndex');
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
