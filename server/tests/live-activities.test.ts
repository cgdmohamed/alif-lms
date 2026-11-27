import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem, type DbContext } from '../src/db.js';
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
    await tx.liveAttendance.create({
      data: { schoolId, sessionId, userId: studentId, identity: `learner-${unique}` },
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
    await tx.user.deleteMany({ where: { id: { in: [ownerId, studentId, outsiderId] } } });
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
});
