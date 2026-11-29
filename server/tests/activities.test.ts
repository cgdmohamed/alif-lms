import { randomUUID } from 'node:crypto';
import { ActivityResultStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withDb, withSystem, type DbContext } from '../src/db.js';
import {
  gradeActivity,
  distributePoints,
  InvalidActivityAnswerError,
} from '../src/modules/activities/activity-engine.js';
import {
  activityAnswerSchema,
  activityDefinitionSchema,
  activitySubmitSchema,
} from '../src/modules/activities/activity.schemas.js';
import {
  getActivityDefinition,
  saveActivityDefinition,
  submitActivity,
} from '../src/modules/activities/activity.service.js';
import { gradeActivityRun } from '../src/modules/library/attempt-run.service.js';
import { toPublicActivityConfig } from '../src/modules/activities/activity-public.js';
import { toPublicLesson } from '../src/modules/library/lesson-public.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
let schoolId: string;
let otherSchoolId: string;
let courseId: string;
let moduleId: string;
let lessonId: string;
let studentId: string;

const base = { skillCodes: [], participantMode: 'INDIVIDUAL' as const };

beforeAll(async () => {
  await withSystem(async (tx) => {
    const student = await tx.user.create({
      data: {
        email: `activity-student-${unique}@test.local`,
        name: 'Activity Student',
        passwordHash: await hashPassword('Password123!'),
      },
    });
    studentId = student.id;
    const school = await tx.school.create({
      data: { name: 'Activity School', code: `AC${unique}` },
    });
    schoolId = school.id;
    const otherSchool = await tx.school.create({
      data: { name: 'Other School', code: `OT${unique}` },
    });
    otherSchoolId = otherSchool.id;
    await tx.schoolMembership.create({
      data: { userId: studentId, schoolId, role: 'STUDENT' },
    });
    const course = await tx.course.create({
      data: { title: `Activity Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({
      data: { courseId, title: 'وحدة الأنشطة', order: 0 },
    });
    moduleId = module.id;
    const lesson = await tx.lesson.create({
      data: { moduleId: module.id, title: 'نشاط تفاعلي', order: 0, kind: 'ACTIVITY' },
    });
    lessonId = lesson.id;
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
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.lessonCompletion.deleteMany({ where: { schoolId } });
    await tx.progress.deleteMany({ where: { schoolId } });
    await tx.attemptRun.deleteMany({ where: { schoolId } });
    await tx.lesson.deleteMany({ where: { moduleId } });
    await tx.module.delete({ where: { id: moduleId } });
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
    await tx.user.delete({ where: { id: studentId } });
  });
  await prisma.$disconnect();
});

const studentCtx = (): DbContext => ({ userId: studentId, schoolId });
const teacherCtx = (): DbContext => ({ userId: studentId, isPlatform: true });

describe('shared activity engine', () => {
  it('distributes integer points without drift', () => {
    expect(distributePoints(10, 3)).toEqual([4, 3, 3]);
    expect(distributePoints(3, 5)).toEqual([1, 1, 1, 0, 0]);
  });

  it('grades every auto-gradable kind from the private spec only', () => {
    const single = gradeActivity(
      { ...base, kind: 'SINGLE_CHOICE', options: ['أ', 'ب'] },
      { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 1 },
      { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
      1,
    );
    expect(single).toMatchObject({ score: 1, maxScore: 1, status: 'GRADED', scorePercent: 100 });
    expect(single.items[0]).toMatchObject({ correct: true, answerIndex: 1 });

    const multi = gradeActivity(
      { ...base, kind: 'MULTIPLE_CHOICE', options: ['أ', 'ب', 'ج'] },
      { kind: 'MULTIPLE_CHOICE', options: ['أ', 'ب', 'ج'], correctIndexes: [0, 2] },
      { kind: 'MULTIPLE_CHOICE', choiceIndexes: [2, 0] },
      2,
    );
    expect(multi).toMatchObject({ score: 2, status: 'GRADED' });

    const tf = gradeActivity(
      { ...base, kind: 'TRUE_FALSE' },
      { kind: 'TRUE_FALSE', correctValue: true },
      { kind: 'TRUE_FALSE', value: false },
      1,
    );
    expect(tf).toMatchObject({ score: 0, status: 'GRADED' });

    const grid = [
      ['a', 'b', 'c'],
      ['x', 'y', 'z'],
    ];
    const crossword = gradeActivity(
      {
        ...base,
        kind: 'CROSSWORD',
        grid,
        clues: [{ id: 'e1', clue: 'كلمة', length: 3 }],
      },
      {
        kind: 'CROSSWORD',
        entries: [{ id: 'e1', answer: 'abc', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
      },
      { kind: 'CROSSWORD', entries: { e1: 'abc' } },
      1,
    );
    expect(crossword.items[0]).toMatchObject({ itemId: 'e1', correct: true });

    const wordSearch = gradeActivity(
      {
        ...base,
        kind: 'WORD_SEARCH',
        grid,
        targets: [{ id: 'w1', label: 'abc' }],
      },
      {
        kind: 'WORD_SEARCH',
        words: [{ id: 'w1', value: 'abc', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
      },
      { kind: 'WORD_SEARCH', paths: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 2 } }] },
      1,
    );
    expect(wordSearch).toMatchObject({ score: 1, status: 'GRADED' });

    const matching = gradeActivity(
      { ...base, kind: 'MATCHING', left: ['a', 'b'], right: ['1', '2'] },
      { kind: 'MATCHING', correctPairs: { a: '1', b: '2' } },
      { kind: 'MATCHING', pairs: { a: '1', b: '2' } },
      2,
    );
    expect(matching.items.map((item) => item.correct)).toEqual([true, true]);

    const ordering = gradeActivity(
      { ...base, kind: 'ORDERING', items: ['a', 'b'] },
      { kind: 'ORDERING', correctOrderIds: ['a', 'b'] },
      { kind: 'ORDERING', orderedIds: ['b', 'a'] },
      1,
    );
    expect(ordering).toMatchObject({ score: 0, status: 'GRADED' });

    const blanks = gradeActivity(
      { ...base, kind: 'FILL_IN_THE_BLANKS', blankIds: ['b1'] },
      { kind: 'FILL_IN_THE_BLANKS', blanks: [{ id: 'b1', acceptedAnswers: ['إجابة'] }] },
      { kind: 'FILL_IN_THE_BLANKS', blanks: { b1: 'اجابة' } },
      1,
    );
    // Distinct Arabic letters are never equivalent unless explicitly enabled.
    expect(blanks).toMatchObject({ score: 0, status: 'GRADED' });

    const tolerant = gradeActivity(
      {
        ...base,
        kind: 'FILL_IN_THE_BLANKS',
        blankIds: ['b1'],
        normalization: {
          normalizeWhitespace: true,
          stripDiacritics: false,
          foldAlef: true,
          foldYa: false,
          foldTaMarbuta: false,
          caseFoldLatin: false,
        },
      },
      { kind: 'FILL_IN_THE_BLANKS', blanks: [{ id: 'b1', acceptedAnswers: ['إجابة'] }] },
      { kind: 'FILL_IN_THE_BLANKS', blanks: { b1: 'اجابة' } },
      1,
    );
    expect(tolerant).toMatchObject({ score: 1 });
  });

  it('treats polls and open answers as non-auto-graded', () => {
    const poll = gradeActivity(
      { ...base, kind: 'POLL', options: ['أ', 'ب'] },
      { kind: 'POLL', options: ['أ', 'ب'] },
      { kind: 'POLL', optionIndex: 1 },
      0,
    );
    expect(poll).toMatchObject({ status: 'POLL', score: 0, maxScore: 0, scorePercent: null });

    const open = gradeActivity(
      { ...base, kind: 'OPEN' },
      { kind: 'OPEN', guidance: 'اشرح إجابتك' },
      { kind: 'OPEN', text: 'إجابة الطالب' },
      5,
    );
    expect(open).toMatchObject({ status: 'PENDING', score: 0, maxScore: 5 });
    expect(open.items[0]).toMatchObject({ pointsPossible: 5, status: 'PENDING' });
  });

  it('marks empty answers as unanswered', () => {
    const result = gradeActivity(
      { ...base, kind: 'SINGLE_CHOICE', options: ['أ', 'ب'] },
      { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 0 },
      { kind: 'SINGLE_CHOICE', choiceIndex: null },
      1,
    );
    expect(result.status).toBe(ActivityResultStatus.UNANSWERED);
    expect(result.items[0].status).toBe(ActivityResultStatus.UNANSWERED);
  });

  it('rejects duplicate, unknown and out-of-range learner values', () => {
    const choiceConfig = { ...base, kind: 'MULTIPLE_CHOICE' as const, options: ['أ', 'ب', 'ج'] };
    const choiceSpec = {
      kind: 'MULTIPLE_CHOICE' as const,
      options: ['أ', 'ب', 'ج'],
      correctIndexes: [0, 2],
    };
    expect(() =>
      gradeActivity(choiceConfig, choiceSpec, { kind: 'MULTIPLE_CHOICE', choiceIndexes: [1, 1] }, 3),
    ).toThrow(InvalidActivityAnswerError);
    expect(() =>
      gradeActivity(choiceConfig, choiceSpec, { kind: 'MULTIPLE_CHOICE', choiceIndexes: [0, 3] }, 3),
    ).toThrow(InvalidActivityAnswerError);
    expect(() =>
      gradeActivity(
        { ...base, kind: 'SINGLE_CHOICE', options: ['أ', 'ب'] },
        { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 0 },
        { kind: 'SINGLE_CHOICE', choiceIndex: 2 },
        1,
      ),
    ).toThrow(InvalidActivityAnswerError);

    const grid = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    const wordConfig = {
      ...base,
      kind: 'WORD_SEARCH' as const,
      grid,
      targets: [
        { id: 'w1', label: 'ab' },
        { id: 'w2', label: 'cd' },
      ],
    };
    const wordSpec = {
      kind: 'WORD_SEARCH' as const,
      words: [
        { id: 'w1', value: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' as const },
        { id: 'w2', value: 'cd', start: { row: 1, col: 0 }, direction: 'ACROSS' as const },
      ],
    };
    expect(() =>
      gradeActivity(wordConfig, wordSpec, { kind: 'WORD_SEARCH', paths: [
        { start: { row: 0, col: 0 }, end: { row: 0, col: 1 } },
        { start: { row: 0, col: 1 }, end: { row: 0, col: 0 } },
      ] }, 2),
    ).toThrow(InvalidActivityAnswerError);
    expect(() =>
      gradeActivity(wordConfig, wordSpec, { kind: 'WORD_SEARCH', paths: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 4 } }] }, 2),
    ).toThrow(InvalidActivityAnswerError);

    expect(() => gradeActivity(wordConfig, wordSpec, {
      kind: 'WORD_SEARCH', paths: [
        { start: { row: 0, col: 0 }, end: { row: 0, col: 1 } },
        { start: { row: 1, col: 0 }, end: { row: 1, col: 1 } },
        { start: { row: 0, col: 0 }, end: { row: 1, col: 1 } },
      ],
    }, 2)).toThrow(InvalidActivityAnswerError);
    expect(activityAnswerSchema.safeParse({ kind: 'WORD_SEARCH', selectedWordIds: ['w1'] }).success).toBe(false);
    const wrong = gradeActivity(wordConfig, wordSpec, {
      kind: 'WORD_SEARCH', paths: [{ start: { row: 0, col: 0 }, end: { row: 1, col: 1 } }],
    }, 2);
    expect(wrong.score).toBe(0);

    // Strict schemas reject extra fields before grading is even attempted.
    expect(activityAnswerSchema.safeParse({ kind: 'SINGLE_CHOICE', choiceIndex: 0, extra: 1 }).success).toBe(
      false,
    );
  });

  it('scores multiple-choice sets exactly and word-search targets independently', () => {
    const choiceConfig = { ...base, kind: 'MULTIPLE_CHOICE' as const, options: ['أ', 'ب', 'ج'] };
    const choiceSpec = {
      kind: 'MULTIPLE_CHOICE' as const,
      options: ['أ', 'ب', 'ج'],
      correctIndexes: [0, 2],
    };
    const partial = gradeActivity(
      choiceConfig,
      choiceSpec,
      { kind: 'MULTIPLE_CHOICE', choiceIndexes: [0] },
      3,
    );
    expect(partial).toMatchObject({ score: 0, status: 'GRADED' });
    const exact = gradeActivity(
      choiceConfig,
      choiceSpec,
      { kind: 'MULTIPLE_CHOICE', choiceIndexes: [2, 0] },
      3,
    );
    expect(exact).toMatchObject({ score: 3, status: 'GRADED' });

    const grid = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    const words = gradeActivity(
      {
        ...base,
        kind: 'WORD_SEARCH',
        grid,
        targets: [
          { id: 'w1', label: 'ab' },
          { id: 'w2', label: 'cd' },
        ],
      },
      {
        kind: 'WORD_SEARCH',
        words: [
          { id: 'w1', value: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' },
          { id: 'w2', value: 'cd', start: { row: 1, col: 0 }, direction: 'ACROSS' },
        ],
      },
      { kind: 'WORD_SEARCH', paths: [{ start: { row: 0, col: 1 }, end: { row: 0, col: 0 } }] },
      4,
    );
    expect(words.score).toBe(2);
    expect(words.items.map((item) => item.correct)).toEqual([true, false]);
    expect(words.items.map((item) => item.pointsEarned)).toEqual([2, 0]);
  });
});

describe('learner puzzle projection', () => {
  it('gives older crosswords clue coordinates while masking every answer letter', () => {
    const config = { ...base, kind: 'CROSSWORD', grid: [['a', 'b'], ['', '']],
      clues: [{ id: 'e1', clue: 'تلميح', length: 2 }] };
    const spec = { kind: 'CROSSWORD', entries: [
      { id: 'e1', answer: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' },
    ] };
    expect(toPublicActivityConfig(config, spec)).toEqual({
      ...config, grid: [['□', '□'], ['', '']],
      clues: [{ id: 'e1', clue: 'تلميح', length: 2, start: { row: 0, col: 0 }, direction: 'ACROSS' }],
    });
  });
});

describe('activity authoring and persistence', () => {
  const definition = {
    config: {
      ...base,
      kind: 'SINGLE_CHOICE' as const,
      options: ['أ', 'ب'],
      skillCodes: ['reading'],
    },
    answerSpec: {
      kind: 'SINGLE_CHOICE' as const,
      options: ['أ', 'ب'],
      correctIndex: 1,
    },
  };

  it('rejects mismatched config/spec pairs and out-of-range answers', () => {
    expect(
      activityDefinitionSchema.safeParse({
        config: definition.config,
        answerSpec: { kind: 'MULTIPLE_CHOICE', options: ['أ', 'ب'], correctIndexes: [0] },
      }).success,
    ).toBe(false);
    expect(
      activityDefinitionSchema.safeParse({
        config: definition.config,
        answerSpec: { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 5 },
      }).success,
    ).toBe(false);
  });

  it('stores the definition privately and strips answerSpec from public lessons', async () => {
    const publicLesson = await saveActivityDefinition(lessonId, definition);
    expect(publicLesson.activityKind).toBe('SINGLE_CHOICE');
    expect(publicLesson).not.toHaveProperty('answerSpec');
    const stored = await getActivityDefinition(lessonId);
    expect(stored.answerSpec).toMatchObject({ correctIndex: 1 });

    const raw = await withSystem((tx) => tx.lesson.findUniqueOrThrow({ where: { id: lessonId } }));
    expect(toPublicLesson(raw)).not.toHaveProperty('answerSpec');
  });

  it('keeps the teacher passage when saving and reopening a blanks definition', async () => {
    const blanks = activityDefinitionSchema.parse({
      config: {
        ...base,
        kind: 'FILL_IN_THE_BLANKS',
        blankIds: ['b1'],
        text: 'المدرسة {{b1}} مفتوحة',
      },
      answerSpec: {
        kind: 'FILL_IN_THE_BLANKS',
        blanks: [{ id: 'b1', acceptedAnswers: ['نور'] }],
      },
    });
    await saveActivityDefinition(lessonId, blanks);
    expect(await getActivityDefinition(lessonId)).toMatchObject({
      config: { text: 'المدرسة {{b1}} مفتوحة', blankIds: ['b1'] },
      answerSpec: { blanks: [{ id: 'b1', acceptedAnswers: ['نور'] }] },
    });
    await saveActivityDefinition(lessonId, definition);
  });

  it('publishes crossword clues and word-search targets without positions or answers', async () => {
    const crossword = activityDefinitionSchema.parse({
      config: {
        ...base,
        kind: 'CROSSWORD',
        grid: [
          ['a', 'b'],
          ['x', 'y'],
        ],
        clues: [{ id: 'e1', clue: 'كلمة', length: 2 }],
      },
      answerSpec: {
        kind: 'CROSSWORD',
        entries: [{ id: 'e1', answer: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
      },
    });
    expect(crossword.config.kind).toBe('CROSSWORD');

    const invalidClue = activityDefinitionSchema.safeParse({
      ...crossword,
      config: { ...crossword.config, clues: [{ id: 'e1', clue: 'كلمة', length: 3 }] },
    });
    expect(invalidClue.success).toBe(false);

    const wordSearch = activityDefinitionSchema.parse({
      config: {
        ...base,
        kind: 'WORD_SEARCH',
        grid: [
          ['a', 'b'],
          ['x', 'y'],
        ],
        targets: [{ id: 'w1', label: 'ab' }],
      },
      answerSpec: {
        kind: 'WORD_SEARCH',
        words: [{ id: 'w1', value: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
      },
    });
    expect(wordSearch.config.kind).toBe('WORD_SEARCH');
  });

  it('freezes definitions and answer specs into the run', async () => {
    const first = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'PRACTICE',
        idempotencyKey: `first-${unique}`,
        groupKey: 'group-a',
      },
      studentCtx(),
    );
    expect(first).toMatchObject({ score: 1, maxScore: 1, resultStatus: 'GRADED' });
    const run = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({
        where: { id: first.runId },
        include: { attempts: { orderBy: { ordinal: 'asc' } } },
      }),
    );
    expect(run.attempts).toHaveLength(1);
    expect(run.attempts[0].answer).toEqual({ kind: 'SINGLE_CHOICE', choiceIndex: 1 });
    expect(run.groupContext).toEqual({ groupKey: 'group-a' });
    expect(run.participantMode).toBe('INDIVIDUAL');
    const snapshot = run.answerSpecSnapshot as { questions?: unknown; correctIndex?: number };
    expect(snapshot.correctIndex).toBe(1);
    expect(run.definitionSnapshot).toMatchObject({ kind: 'SINGLE_CHOICE' });

    // A later author edit cannot change the historical result.
    await saveActivityDefinition(lessonId, {
      config: { ...definition.config, options: ['ج', 'د'] },
      answerSpec: { kind: 'SINGLE_CHOICE', options: ['ج', 'د'], correctIndex: 0 },
    });
    const afterEdit = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({ where: { id: first.runId } }),
    );
    expect(afterEdit.answerSpecSnapshot).toEqual(run.answerSpecSnapshot);
    expect(afterEdit.score).toBe(1);

    await saveActivityDefinition(lessonId, definition);
  });

  it('scopes idempotency to student, lesson, mode and group', async () => {
    const key = `retry-${unique}`;
    const input = {
      answer: { kind: 'SINGLE_CHOICE' as const, choiceIndex: 1 },
      idempotencyKey: key,
      mode: 'PRACTICE' as const,
      groupKey: 'group-b',
    };
    const first = await submitActivity(lessonId, input, studentCtx());
    const retry = await submitActivity(
      lessonId,
      { ...input, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 } },
      studentCtx(),
    );
    const otherGroup = await submitActivity(
      lessonId,
      { ...input, groupKey: 'group-c' },
      studentCtx(),
    );
    const otherMode = await submitActivity(lessonId, { ...input, mode: 'QUIZ' }, studentCtx());
    expect(retry.runId).toBe(first.runId);
    expect(retry.score).toBe(first.score);
    expect(otherGroup.runId).not.toBe(first.runId);
    expect(otherMode.runId).not.toBe(first.runId);
  });

  it('returns the committed run when two submissions race on one idempotency key', async () => {
    const key = `race-${unique}`;
    const input = {
      answer: { kind: 'SINGLE_CHOICE' as const, choiceIndex: 1 },
      idempotencyKey: key,
      mode: 'PRACTICE' as const,
    };
    const [first, second] = await Promise.all([
      submitActivity(lessonId, input, studentCtx()),
      submitActivity(
        lessonId,
        { ...input, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 } },
        studentCtx(),
      ),
    ]);
    expect(second.runId).toBe(first.runId);
    expect(second.score).toBe(first.score);
  });

  it('rejects an answer whose kind does not match the activity', async () => {
    await expect(
      submitActivity(
        lessonId,
        {
          answer: { kind: 'TRUE_FALSE', value: true },
          idempotencyKey: `bad-kind-${unique}`,
        },
        studentCtx(),
      ),
    ).rejects.toThrow(/نوع الإجابة/);
  });

  it('records polls without grading and grades open answers through the shared workflow', async () => {
    await saveActivityDefinition(lessonId, {
      config: { ...base, kind: 'POLL', options: ['أ', 'ب'] },
      answerSpec: { kind: 'POLL', options: ['أ', 'ب'] },
    });
    const poll = await submitActivity(
      lessonId,
      { answer: { kind: 'POLL', optionIndex: 0 }, idempotencyKey: `poll-${unique}` },
      studentCtx(),
    );
    expect(poll).toMatchObject({ resultStatus: 'POLL', maxScore: 0, score: 0 });

    await saveActivityDefinition(lessonId, {
      config: { ...base, kind: 'OPEN' },
      answerSpec: { kind: 'OPEN', guidance: 'اشرح' },
    });
    await withSystem((tx) =>
      tx.lesson.update({ where: { id: lessonId }, data: { maxPoints: 10 } }),
    );
    const open = await submitActivity(
      lessonId,
      { answer: { kind: 'OPEN', text: 'إجابة مفصلة' }, idempotencyKey: `open-${unique}` },
      studentCtx(),
    );
    expect(open).toMatchObject({ resultStatus: 'PENDING', maxScore: 10, score: 0 });
    const graded = await gradeActivityRun(
      open.runId,
      { points: 7, status: ActivityResultStatus.GRADED },
      teacherCtx(),
    );
    expect(graded).toMatchObject({ score: 7, scorePercent: 70, resultStatus: 'GRADED' });
    await withSystem((tx) =>
      tx.lesson.update({ where: { id: lessonId }, data: { maxPoints: null } }),
    );
    await saveActivityDefinition(lessonId, definition);
  });

  it('records a supplied startedAt separately from the submission time', async () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    const answer = { kind: 'SINGLE_CHOICE' as const, choiceIndex: 1 };
    expect(
      activitySubmitSchema.safeParse({
        answer,
        startedAt: new Date(Date.now() + 60_000).toISOString(),
      }).success,
    ).toBe(false);
    const result = await submitActivity(
      lessonId,
      { answer, startedAt, idempotencyKey: `clock-${unique}` },
      studentCtx(),
    );
    expect(new Date(result.startedAt).toISOString()).toBe(startedAt);
    expect(result.completedAt).not.toBeNull();
    expect(result.completedAt!.getTime()).toBeGreaterThan(new Date(startedAt).getTime());
    const row = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({ where: { id: result.runId } }),
    );
    expect(row.startedAt.toISOString()).toBe(startedAt);
    expect(row.completedAt!.getTime()).toBeGreaterThan(row.startedAt.getTime());
  });

  it('confines new run rows to the owning school tenant', async () => {
    const runId = (
      await submitActivity(
        lessonId,
        { answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 }, idempotencyKey: `rls-${unique}` },
        studentCtx(),
      )
    ).runId;
    const visible = await withDb(studentCtx(), (tx) =>
      tx.attemptRun.findUnique({ where: { id: runId } }),
    );
    const foreign = await withDb(
      { userId: studentId, schoolId: otherSchoolId },
      (tx) => tx.attemptRun.findUnique({ where: { id: runId } }),
    );
    expect(visible?.id).toBe(runId);
    expect(foreign).toBeNull();
  });

  it('requires a school license before a standalone activity can be submitted', async () => {
    await expect(
      submitActivity(
        lessonId,
        {
          answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
          idempotencyKey: `no-license-${unique}`,
        },
        { userId: studentId, schoolId: otherSchoolId },
      ),
    ).rejects.toThrow(/ترخيص|مكلف/);
  });
});
