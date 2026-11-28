import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem, type DbContext } from '../src/db.js';
import { activitySubmitSchema } from '../src/modules/activities/activity.schemas.js';
import { submitActivity } from '../src/modules/activities/activity.service.js';
import {
  buildLiveActivitySummary,
  closeLiveActivity,
  getCurrentLiveActivity,
  launchLiveActivity,
} from '../src/modules/live/live-activity.service.js';
import { recordAttendanceInterval } from '../src/modules/live/livekit-webhook.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
let schoolId: string;
let courseId: string;
let lessonId: string;
let otherLessonId: string;
let otherModuleId: string;
let otherCourseId: string;
let sessionId: string;
let ownerId: string;
let studentId: string;
let secondStudentId: string;
let outsiderId: string;

let host: AuthContext;
let studentCtxValue: DbContext;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const passwordHash = await hashPassword('Password123!');
    const owner = await tx.user.create({
      data: {
        email: `live-act-host-${unique}@test.local`,
        name: 'Live Activity Host',
        passwordHash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    ownerId = owner.id;
    const student = await tx.user.create({
      data: {
        email: `live-act-student-${unique}@test.local`,
        name: 'Live Activity Student',
        passwordHash,
      },
    });
    studentId = student.id;
    const secondStudent = await tx.user.create({
      data: {
        email: `live-act-student-2-${unique}@test.local`,
        name: 'Second Live Activity Student',
        passwordHash,
      },
    });
    secondStudentId = secondStudent.id;
    const outsider = await tx.user.create({
      data: {
        email: `live-act-outsider-${unique}@test.local`,
        name: 'Live Activity Outsider',
        passwordHash,
      },
    });
    outsiderId = outsider.id;

    const school = await tx.school.create({
      data: { name: 'Live Activity School', code: `LA${unique}` },
    });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: studentId, schoolId, role: 'STUDENT' },
        { userId: secondStudentId, schoolId, role: 'STUDENT' },
        { userId: outsiderId, schoolId, role: 'STUDENT' },
      ],
    });
    const course = await tx.course.create({
      data: { title: `Live Activity Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    const module = await tx.module.create({
      data: { courseId, title: 'وحدة النشاط', order: 0 },
    });
    const lesson = await tx.lesson.create({
      data: {
        moduleId: module.id,
        title: 'نشاط مباشر',
        order: 0,
        kind: 'ACTIVITY',
        activityKind: 'SINGLE_CHOICE',
        activityConfig: {
          skillCodes: [],
          participantMode: 'INDIVIDUAL',
          kind: 'SINGLE_CHOICE',
          options: ['أ', 'ب'],
        },
        answerSpec: {
          kind: 'SINGLE_CHOICE',
          options: ['أ', 'ب'],
          correctIndex: 1,
        },
      },
    });
    lessonId = lesson.id;

    const otherCourse = await tx.course.create({
      data: { title: `Other Live Activity Course ${unique}`, status: 'PUBLISHED' },
    });
    otherCourseId = otherCourse.id;
    const otherModule = await tx.module.create({
      data: { courseId: otherCourseId, title: 'وحدة أخرى', order: 0 },
    });
    otherModuleId = otherModule.id;
    const otherLesson = await tx.lesson.create({
      data: {
        moduleId: otherModuleId,
        title: 'نشاط من مادة أخرى',
        order: 0,
        kind: 'ACTIVITY',
        activityKind: 'SINGLE_CHOICE',
        activityConfig: {
          skillCodes: [],
          participantMode: 'INDIVIDUAL',
          kind: 'SINGLE_CHOICE',
          options: ['أ', 'ب'],
        },
        answerSpec: { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 0 },
      },
    });
    otherLessonId = otherLesson.id;

    await tx.license.create({
      data: {
        schoolId,
        courseId,
        seats: 10,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await tx.assignment.create({ data: { schoolId, courseId, target: 'STUDENT', studentId } });
    const session = await tx.liveSession.create({
      data: {
        schoolId,
        courseId,
        instructorId: ownerId,
        deliverySource: 'PLATFORM',
        scheduledAt: new Date(Date.now() + 3_600_000),
        startedAt: new Date(),
        status: 'LIVE',
        roomName: `live-activity-${unique}`,
      },
    });
    sessionId = session.id;
    await tx.liveAttendance.createMany({
      data: [
        { schoolId, sessionId, userId: studentId, identity: `learner-${unique}` },
        { schoolId, sessionId, userId: secondStudentId, identity: `learner-2-${unique}` },
      ],
    });
  });
  host = { userId: ownerId, globalRole: 'PLATFORM_OWNER', schoolId };
  studentCtxValue = { userId: studentId, schoolId };
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.attemptRun.deleteMany({ where: { schoolId } });
    await tx.liveActivityLaunch.deleteMany({ where: { sessionId } });
    await tx.liveAttendanceInterval.deleteMany({ where: { sessionId } });
    await tx.liveAttendance.deleteMany({ where: { sessionId } });
    await tx.liveSession.deleteMany({ where: { id: sessionId } });
    const lesson = await tx.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    await tx.lesson.delete({ where: { id: lessonId } });
    await tx.module.delete({ where: { id: lesson.moduleId } });
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.lesson.delete({ where: { id: otherLessonId } });
    await tx.module.delete({ where: { id: otherModuleId } });
    await tx.course.delete({ where: { id: otherCourseId } });
    await tx.school.delete({ where: { id: schoolId } });
    await tx.user.deleteMany({
      where: { id: { in: [ownerId, studentId, secondStudentId, outsiderId] } },
    });
  });
  await prisma.$disconnect();
});

describe('live activity executions', () => {
  it('rejects a lesson outside the live session course', async () => {
    await expect(launchLiveActivity(sessionId, { lessonId: otherLessonId }, host)).rejects.toThrow(
      /مادة/,
    );
  });

  it('freezes the definition at launch and grades from that snapshot', async () => {
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);
    expect(launch).toMatchObject({ mode: 'LIVE', lessonId, kind: 'SINGLE_CHOICE' });
    expect(launch.config).not.toHaveProperty('correctIndex');

    // Editing the reusable lesson after launch must not change this execution.
    await withSystem((tx) =>
      tx.lesson.update({
        where: { id: lessonId },
        data: {
          answerSpec: {
            kind: 'SINGLE_CHOICE',
            options: ['أ', 'ب'],
            correctIndex: 0,
          },
        },
      }),
    );

    const result = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `one-${unique}`,
      },
      studentCtxValue,
    );
    expect(result).toMatchObject({ mode: 'LIVE', score: 1, maxScore: 1 });

    const repeated = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `one-${unique}`,
      },
      studentCtxValue,
    );
    expect(repeated.runId).toBe(result.runId);

    const summary = await buildLiveActivitySummary(launch.launchId);
    expect(summary).toMatchObject({ submissionCount: 1, gradedCount: 1, correctCount: 1 });
  });

  it('scopes idempotency to one launch and validates attendance', async () => {
    await closeLiveActivity(sessionId, host);
    const next = await launchLiveActivity(sessionId, { lessonId }, host);
    const current = await getCurrentLiveActivity(sessionId, {
      userId: studentId,
      globalRole: 'NONE',
      schoolId,
    });
    expect(current?.launchId).toBe(next.launchId);
    expect(current?.config).toMatchObject({ kind: 'SINGLE_CHOICE' });

    const result = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: next.launchId,
        idempotencyKey: `one-${unique}`,
      },
      studentCtxValue,
    );
    expect(result.runId).not.toBe(
      (await withSystem((tx) =>
        tx.attemptRun.findFirst({
          where: { liveLaunchId: { not: next.launchId }, schoolId },
          select: { id: true },
        }),
      ))?.id,
    );

    await expect(
      submitActivity(
        lessonId,
        {
          answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
          mode: 'LIVE',
          liveSessionId: sessionId,
          launchId: next.launchId,
          idempotencyKey: `outsider-${unique}`,
        },
        { userId: outsiderId, schoolId },
      ),
    ).rejects.toThrow(/مشارك/);
  });

  it('deduplicates device intervals and closes them on leave', async () => {
    const input = {
      sessionId,
      schoolId,
      userId: studentId,
      identity: `device-${unique}`,
      role: 'LEARNER' as const,
      deviceId: 'device-a',
    };
    await withSystem((tx) => recordAttendanceInterval(tx, 'joined', input));
    await withSystem((tx) => recordAttendanceInterval(tx, 'joined', input));
    expect(
      await withSystem((tx) =>
        tx.liveAttendanceInterval.count({ where: { sessionId, identity: input.identity } }),
      ),
    ).toBe(1);

    await withSystem((tx) => recordAttendanceInterval(tx, 'left', input));
    const interval = await withSystem((tx) =>
      tx.liveAttendanceInterval.findFirstOrThrow({
        where: { sessionId, identity: input.identity },
      }),
    );
    expect(interval.leftAt).not.toBeNull();
  });

  it('freezes scoring at launch and enforces the attempt limit per participant', async () => {
    await closeLiveActivity(sessionId, host);
    await withSystem(async (tx) => {
      await tx.lesson.update({
        where: { id: lessonId },
        data: {
          maxPoints: 7,
          activityConfig: {
            skillCodes: [],
            participantMode: 'INDIVIDUAL',
            kind: 'SINGLE_CHOICE',
            options: ['أ', 'ب'],
            attemptLimit: 2,
          },
        },
      });
    });
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);
    // A later author edit cannot change the scoring context of this launch.
    await withSystem((tx) => tx.lesson.update({ where: { id: lessonId }, data: { maxPoints: 99 } }));

    const first = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `limit-a-${unique}`,
      },
      studentCtxValue,
    );
    expect(first).toMatchObject({ maxScore: 7, score: 7 });
    const retry = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `limit-a-${unique}`,
      },
      studentCtxValue,
    );
    expect(retry.runId).toBe(first.runId);

    // A fresh key is a real retry; the same participant may use both attempts.
    const secondAttempt = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `limit-b-${unique}`,
      },
      studentCtxValue,
    );
    expect(secondAttempt.runId).not.toBe(first.runId);

    // A different participant has their own allowance.
    const otherStudent = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `limit-other-${unique}`,
      },
      { userId: secondStudentId, schoolId },
    );
    expect(otherStudent.runId).not.toBe(first.runId);

    await expect(
      submitActivity(
        lessonId,
        {
          answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 },
          mode: 'LIVE',
          liveSessionId: sessionId,
          launchId: launch.launchId,
          idempotencyKey: `limit-c-${unique}`,
        },
        studentCtxValue,
      ),
    ).rejects.toThrow(/محاولات/);

    const summary = await buildLiveActivitySummary(launch.launchId);
    expect(summary).toMatchObject({
      participantCount: 2,
      submissionCount: 3,
      gradedCount: 3,
      fullCorrectCount: 2,
    });
    await closeLiveActivity(sessionId, host);
  });

  it('uses lesson points when a legacy launch has no frozen max score', async () => {
    await closeLiveActivity(sessionId, host);
    await withSystem(async (tx) => {
      await tx.lesson.update({
        where: { id: lessonId },
        data: {
          maxPoints: 7,
          activityConfig: {
            skillCodes: [],
            participantMode: 'INDIVIDUAL',
            kind: 'SINGLE_CHOICE',
            options: ['أ', 'ب'],
            attemptLimit: 1,
          },
          answerSpec: { kind: 'SINGLE_CHOICE', options: ['أ', 'ب'], correctIndex: 0 },
        },
      });
    });
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);
    // Launches created before the frozen-score column defaulted to 0.
    await withSystem((tx) =>
      tx.liveActivityLaunch.update({ where: { id: launch.launchId }, data: { maxScore: 0 } }),
    );
    const result = await submitActivity(
      lessonId,
      {
        answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 },
        mode: 'LIVE',
        liveSessionId: sessionId,
        launchId: launch.launchId,
        idempotencyKey: `legacy-score-${unique}`,
      },
      studentCtxValue,
    );
    expect(result).toMatchObject({ maxScore: 7, score: 7 });
    await closeLiveActivity(sessionId, host);
  });

  it('counts unique participants separately from repeated attempts', async () => {
    await closeLiveActivity(sessionId, host);
    await withSystem((tx) =>
      tx.lesson.update({
        where: { id: lessonId },
        data: {
          activityConfig: {
            skillCodes: [],
            participantMode: 'INDIVIDUAL',
            kind: 'SINGLE_CHOICE',
            options: ['أ', 'ب'],
            attemptLimit: 2,
          },
        },
      }),
    );
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);
    const base = {
      mode: 'LIVE' as const,
      liveSessionId: sessionId,
      launchId: launch.launchId,
    };
    const first = await submitActivity(
      lessonId,
      { ...base, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 }, idempotencyKey: `count-a-${unique}` },
      studentCtxValue,
    );
    const second = await submitActivity(
      lessonId,
      { ...base, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 }, idempotencyKey: `count-b-${unique}` },
      studentCtxValue,
    );
    const other = await submitActivity(
      lessonId,
      { ...base, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 }, idempotencyKey: `count-c-${unique}` },
      { userId: secondStudentId, schoolId },
    );
    expect(second.runId).not.toBe(first.runId);

    await expect(
      submitActivity(
        lessonId,
        { ...base, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 0 }, idempotencyKey: `count-d-${unique}` },
        studentCtxValue,
      ),
    ).rejects.toThrow(/محاولات/);
    const otherRetry = await submitActivity(
      lessonId,
      { ...base, answer: { kind: 'SINGLE_CHOICE', choiceIndex: 1 }, idempotencyKey: `count-e-${unique}` },
      { userId: secondStudentId, schoolId },
    );
    expect(otherRetry.runId).not.toBe(other.runId);

    const summary = await buildLiveActivitySummary(launch.launchId);
    expect(summary).toMatchObject({ participantCount: 2, submissionCount: 4 });
    await closeLiveActivity(sessionId, host);
  });

  it('rejects live identifiers outside LIVE mode and keeps non-LIVE runs out of live summaries', async () => {
    await closeLiveActivity(sessionId, host);
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);
    const liveIds = { liveSessionId: sessionId, launchId: launch.launchId };
    const answer = { kind: 'SINGLE_CHOICE' as const, choiceIndex: 0 };
    expect(activitySubmitSchema.safeParse({ answer, mode: 'PRACTICE', ...liveIds }).success).toBe(false);
    expect(activitySubmitSchema.safeParse({ answer, mode: 'QUIZ', ...liveIds }).success).toBe(false);
    expect(
      activitySubmitSchema.safeParse({ answer, mode: 'LIVE', liveSessionId: sessionId }).success,
    ).toBe(false);
    expect(activitySubmitSchema.safeParse({ answer, mode: 'LIVE', launchId: launch.launchId }).success).toBe(
      false,
    );
    expect(activitySubmitSchema.safeParse({ answer, mode: 'LIVE', ...liveIds }).success).toBe(true);

    const stray = await submitActivity(
      lessonId,
      { answer, mode: 'PRACTICE', ...liveIds, idempotencyKey: `stray-${unique}` },
      studentCtxValue,
    );
    const row = await withSystem((tx) =>
      tx.attemptRun.findUniqueOrThrow({ where: { id: stray.runId } }),
    );
    expect(row.liveLaunchId).toBeNull();
    expect(row.liveSessionId).toBeNull();
    expect((await buildLiveActivitySummary(launch.launchId)).submissionCount).toBe(0);
    await closeLiveActivity(sessionId, host);
  });

  it('hides aggregate results from learners and checks live context before grading', async () => {
    await closeLiveActivity(sessionId, host);
    const launch = await launchLiveActivity(sessionId, { lessonId }, host);

    const hostView = await getCurrentLiveActivity(sessionId, host);
    expect(hostView?.summary).toMatchObject({ launchId: launch.launchId });
    const learnerView = await getCurrentLiveActivity(sessionId, {
      userId: studentId,
      globalRole: 'NONE',
      schoolId,
    });
    expect(learnerView?.launchId).toBe(launch.launchId);
    expect(learnerView?.summary).toBeUndefined();

    const payload = {
      answer: { kind: 'SINGLE_CHOICE' as const, choiceIndex: 0 },
      mode: 'LIVE' as const,
      liveSessionId: sessionId,
      launchId: launch.launchId,
      idempotencyKey: `context-${unique}`,
    };
    await expect(
      submitActivity(lessonId, payload, { userId: studentId, schoolId: randomUUID() }),
    ).rejects.toThrow(/نشاط البث/);
    await expect(
      submitActivity(lessonId, payload, { userId: outsiderId, schoolId }),
    ).rejects.toThrow(/مشارك/);

    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: sessionId }, data: { status: 'ENDED' } }),
    );
    await expect(submitActivity(lessonId, payload, studentCtxValue)).rejects.toThrow(/نشاط البث/);
    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: sessionId }, data: { status: 'LIVE' } }),
    );
    await closeLiveActivity(sessionId, host);
  });

  it('keeps one active launch per session under concurrent requests', async () => {
    await closeLiveActivity(sessionId, host);
    const results = await Promise.allSettled([
      launchLiveActivity(sessionId, { lessonId }, host),
      launchLiveActivity(sessionId, { lessonId }, host),
    ]);
    const launched = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value.launchId] : [],
    );
    expect(launched.length).toBeGreaterThan(0);
    // Whether the race is serialized or rejected by the partial unique index,
    // exactly one of the launches may remain open.
    const open = await withSystem((tx) =>
      tx.liveActivityLaunch.findMany({
        where: { sessionId, closedAt: null },
        select: { id: true },
      }),
    );
    expect(open.map((row) => row.id)).toHaveLength(1);
    expect(launched).toContain(open[0].id);
    await closeLiveActivity(sessionId, host);
  });
});
