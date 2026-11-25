import { createHmac, randomUUID } from 'node:crypto';
import type { Course, License, LiveSession, School, User } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { env } from '../src/env.js';
import { createSession, issueRtcToken, listPlatformInstructors } from '../src/modules/live/live.service.js';
import type { AuthContext } from '../src/types/auth.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const futureAt = (days: number) => new Date(Date.now() + days * 86_400_000);

let owner: User;
let platformInstructor: User;
let teacher: User;
let student: User;
let schoolA: School;
let schoolB: School;
let courseA: Course;
let courseB: Course;
let courseExpired: Course;
let licenseExpired: License;

const sessionIds: string[] = [];
const channels: string[] = [];

const authOf = (user: User, overrides: Partial<AuthContext> = {}): AuthContext => ({
  userId: user.id,
  globalRole: user.globalRole,
  ...overrides,
});

async function makeSession(input: {
  school: School;
  course: Course;
  instructor: User;
  source: 'PLATFORM' | 'SCHOOL';
  scheduledAt?: Date;
  exception?: boolean;
  actor?: AuthContext;
}) {
  const session = await createSession(
    {
      schoolId: input.school.id,
      courseId: input.course.id,
      instructorId: input.instructor.id,
      // Keep ordinary fixtures two hours apart so conflict-specific tests can
      // control overlap explicitly.
      scheduledAt: input.scheduledAt ?? new Date(Date.now() + 3_600_000 + sessionIds.length * 7_200_000),
      deliverySource: input.source,
      deliveryException: input.exception ?? false,
      visibleSchoolIds: [],
    },
    input.actor ?? authOf(owner),
  );
  sessionIds.push(session.id);
  channels.push(session.agoraChannel);
  return session;
}

beforeAll(async () => {
  await withSystem(async (tx) => {
    const hash = await hashPassword('Password123!');
    owner = await tx.user.create({
      data: {
        email: `live-owner-${unique}@test.local`,
        name: 'Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    platformInstructor = await tx.user.create({
      data: {
        email: `live-teacher-${unique}@test.local`,
        name: 'Platform Instructor',
        passwordHash: hash,
        globalRole: 'PLATFORM_INSTRUCTOR',
      },
    });
    teacher = await tx.user.create({
      data: {
        email: `live-school-teacher-${unique}@test.local`,
        name: 'School Teacher',
        passwordHash: hash,
      },
    });
    student = await tx.user.create({
      data: {
        email: `live-student-${unique}@test.local`,
        name: 'Student',
        passwordHash: hash,
      },
    });

    schoolA = await tx.school.create({
      data: { name: 'Live School A', code: `LA${unique}`, liveDeliveryMode: 'BOTH' },
    });
    schoolB = await tx.school.create({
      data: { name: 'Live School B', code: `LB${unique}`, liveDeliveryMode: 'SCHOOL_ONLY' },
    });

    await tx.schoolMembership.createMany({
      data: [
        { userId: teacher.id, schoolId: schoolA.id, role: 'SCHOOL_TEACHER' },
        { userId: teacher.id, schoolId: schoolB.id, role: 'SCHOOL_TEACHER' },
        { userId: student.id, schoolId: schoolA.id, role: 'STUDENT' },
      ],
    });

    courseA = await tx.course.create({ data: { title: `Live Course A ${unique}` } });
    courseB = await tx.course.create({ data: { title: `Live Course B ${unique}` } });
    courseExpired = await tx.course.create({ data: { title: `Live Course Expired ${unique}` } });

    await tx.license.createMany({
      data: [
        {
          schoolId: schoolA.id,
          courseId: courseA.id,
          seats: 10,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
        {
          schoolId: schoolB.id,
          courseId: courseB.id,
          seats: 10,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ],
    });
    licenseExpired = await tx.license.create({
      data: {
        schoolId: schoolA.id,
        courseId: courseExpired.id,
        seats: 10,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await tx.assignment.create({
      data: {
        schoolId: schoolA.id,
        courseId: courseA.id,
        target: 'STUDENT',
        studentId: student.id,
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.liveRecordingEvent.deleteMany({ where: { channel: { in: channels } } });
    await tx.liveSession.deleteMany({ where: { id: { in: sessionIds } } });
    await tx.assignment.deleteMany({ where: { schoolId: { in: [schoolA.id, schoolB.id] } } });
    await tx.license.deleteMany({ where: { schoolId: { in: [schoolA.id, schoolB.id] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolA.id, schoolB.id] } } });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: [owner.id, platformInstructor.id, teacher.id, student.id] } },
    });
    await tx.course.deleteMany({
      where: { id: { in: [courseA.id, courseB.id, courseExpired.id] } },
    });
    await tx.user.deleteMany({
      where: { id: { in: [owner.id, platformInstructor.id, teacher.id, student.id] } },
    });
  });
  await prisma.$disconnect();
});

describe('live sessions', () => {
  it('creates a session and gives publisher to the lecturer, subscriber to students', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    expect(session.deliverySource).toBe('PLATFORM');
    expect(session.status).toBe('SCHEDULED');
    expect(session.agoraChannel).toMatch(/^alif-/);

    const lecturer = await issueRtcToken(
      session.id,
      authOf(platformInstructor, { schoolId: undefined }),
    );
    expect(lecturer.role).toBe('publisher');
    expect(lecturer.uid).toBeGreaterThan(0);
    expect(lecturer.channel).toBe(session.agoraChannel);
    expect(lecturer.token.startsWith('007')).toBe(true);

    const viewer = await issueRtcToken(
      session.id,
      authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' }),
    );
    expect(viewer.role).toBe('subscriber');
    expect(viewer.uid).not.toBe(lecturer.uid);
  });

  it('requires a student assignment for a live token', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const viewer = authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' });

    await withSystem((tx) =>
      tx.assignment.deleteMany({ where: { schoolId: schoolA.id, courseId: courseA.id } }),
    );
    try {
      await expect(issueRtcToken(session.id, viewer)).rejects.toThrow('لم يتم تعيينك لهذه الدورة');
    } finally {
      await withSystem((tx) =>
        tx.assignment.create({
          data: {
            schoolId: schoolA.id,
            courseId: courseA.id,
            target: 'STUDENT',
            studentId: student.id,
          },
        }),
      );
    }
  });

  it('blocks live tokens when the license is over capacity', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const viewer = authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' });

    await withSystem((tx) =>
      tx.license.updateMany({
        where: { schoolId: schoolA.id, courseId: courseA.id },
        data: { seats: 0 },
      }),
    );
    try {
      await expect(issueRtcToken(session.id, viewer)).rejects.toThrow(
        'تم تجاوز عدد المقاعد المرخصة لهذه الدورة',
      );
    } finally {
      await withSystem((tx) =>
        tx.license.updateMany({
          where: { schoolId: schoolA.id, courseId: courseA.id },
          data: { seats: 10 },
        }),
      );
    }
  });

  it('lets the platform owner bypass the course access gate', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const token = await issueRtcToken(session.id, authOf(owner));
    expect(token.role).toBe('subscriber');
  });

  it('respects the school delivery mode and its per-session exception', async () => {
    await expect(
      makeSession({
        school: schoolB,
        course: courseB,
        instructor: platformInstructor,
        source: 'PLATFORM',
      }),
    ).rejects.toThrow();

    const excepted = await makeSession({
      school: schoolB,
      course: courseB,
      instructor: platformInstructor,
      source: 'PLATFORM',
      exception: true,
    });
    expect(excepted.deliveryException).toBe(true);

    await expect(
      createSession(
        {
          courseId: courseB.id,
          instructorId: platformInstructor.id,
          scheduledAt: new Date(),
          deliverySource: 'PLATFORM',
          deliveryException: true,
          visibleSchoolIds: [],
        },
        authOf(teacher, { schoolId: schoolB.id, schoolRole: 'SCHOOL_TEACHER' }),
      ),
    ).rejects.toThrow();
  });

  it('requires an active course license when issuing a token', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseExpired,
      instructor: teacher,
      source: 'SCHOOL',
    });
    await withSystem((tx) =>
      tx.license.update({
        where: { id: licenseExpired.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );

    await expect(
      issueRtcToken(session.id, authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' })),
    ).rejects.toThrow();
  });
});

describe('live session schedule conflicts', () => {
  it('rejects an overlapping meeting for the same instructor at another school', async () => {
    const at = futureAt(10);
    const first = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: teacher,
      source: 'SCHOOL',
      scheduledAt: at,
    });
    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: first.id }, data: { status: 'LIVE' } }),
    );

    await expect(
      makeSession({
        school: schoolB,
        course: courseB,
        instructor: teacher,
        source: 'SCHOOL',
        scheduledAt: at,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('rejects an overlapping meeting for the same school with another instructor', async () => {
    const at = futureAt(11);
    await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: at,
    });

    await expect(
      makeSession({
        school: schoolA,
        course: courseA,
        instructor: teacher,
        source: 'SCHOOL',
        scheduledAt: new Date(at.getTime() + 30 * 60_000),
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('allows the same time when both the school and instructor differ', async () => {
    const at = futureAt(12);
    await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: at,
    });
    const other = await makeSession({
      school: schoolB,
      course: courseB,
      instructor: teacher,
      source: 'SCHOOL',
      scheduledAt: at,
    });
    expect(other.status).toBe('SCHEDULED');
  });

  it('ignores cancelled and ended sessions', async () => {
    const at = futureAt(13);
    const cancelled = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: at,
    });
    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } }),
    );

    const ended = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: at,
    });
    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: ended.id }, data: { status: 'ENDED' } }),
    );

    const active = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: at,
    });
    expect(active.status).toBe('SCHEDULED');
  });

  it('allows back-to-back one-hour meetings', async () => {
    const at = futureAt(14);
    await makeSession({
      school: schoolA,
      course: courseA,
      instructor: teacher,
      source: 'SCHOOL',
      scheduledAt: at,
    });
    const next = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: teacher,
      source: 'SCHOOL',
      scheduledAt: new Date(at.getTime() + 60 * 60_000),
    });
    expect(next.status).toBe('SCHEDULED');
  });
});

describe('instructor picker options', () => {
  it('lists only platform instructors and owners, with no secret fields', async () => {
    const options = await listPlatformInstructors();
    const ids = options.map((option) => option.id);
    expect(ids).toContain(owner.id);
    expect(ids).toContain(platformInstructor.id);
    expect(ids).not.toContain(teacher.id);
    expect(ids).not.toContain(student.id);
    for (const option of options) {
      expect(option).not.toHaveProperty('passwordHash');
      expect(['PLATFORM_OWNER', 'PLATFORM_INSTRUCTOR']).toContain(option.globalRole);
    }
  });

  it('requires authentication to list platform instructors', async () => {
    const res = await request(createApp()).get('/api/v1/live/instructors');
    expect(res.status).toBe(401);
  });
});

describe('live session responses', () => {
  it('hides Agora channels and recording keys from the API', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const login = await request(createApp())
      .post('/api/v1/auth/login')
      .send({ email: owner.email, password: 'Password123!' });
    expect(login.status).toBe(200);
    const token = login.body.accessToken as string;
    const app = createApp();

    const list = await request(app)
      .get(`/api/v1/live/sessions?courseId=${courseA.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    const row = list.body.items.find((item: { id: string }) => item.id === session.id);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty('agoraChannel');
    expect(row).not.toHaveProperty('recordingKey');
    expect(row.hasRecording).toBe(false);

    const detail = await request(app)
      .get(`/api/v1/live/sessions/${session.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body).not.toHaveProperty('agoraChannel');
    expect(detail.body).not.toHaveProperty('recordingKey');
    expect(detail.body.hasRecording).toBe(false);
  });
});

describe('Agora cloud recording callback', () => {
  it('answers a console URL validation GET without auth or event processing', async () => {
    const res = await request(createApp()).get('/api/v1/live/recordings/callback');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('rejects an unsigned or wrongly signed callback', async () => {
    const res = await request(createApp())
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ eventType: 'file_list', channelName: 'alif-test' }));
    expect(res.status).toBe(401);
  });

  it.skipIf(!env.AGORA_RTC_CALLBACK_SECRET)(
    'accepts an RTC-product health event signed with the RTC secret and ignores it',
    async () => {
      const rawPayload = JSON.stringify({
        noticeId: `rtc-health-${unique}`,
        productId: 1,
        eventType: 101,
        notifyMs: Date.now(),
        payload: { channelName: 'test_webhook', ts: Math.floor(Date.now() / 1000) },
      });
      const signature = createHmac('sha256', env.AGORA_RTC_CALLBACK_SECRET!)
        .update(rawPayload)
        .digest('hex');

      const res = await request(createApp())
        .post('/api/v1/live/recordings/callback')
        .set('Content-Type', 'application/json')
        .set('Agora-Signature-V2', signature)
        .send(rawPayload);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ignored');
    },
  );

  it('verifies the signature and turns the recording into one LIVE_RECORDING lesson', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const filename = `recordings/${session.id}.mp4`;
    const rawPayload = JSON.stringify({
      noticeId: `notice-${unique}`,
      productId: 3,
      eventType: 31,
      notifyMs: Date.now(),
      payload: {
        cname: session.agoraChannel,
        uid: '1',
        sid: `sid-${unique}`,
        serviceType: 2,
        details: {
          msgName: 'uploaded',
          status: 0,
          fileList: [
            { fileName: filename, trackType: 'audio_and_video', uid: '0', isPlayable: true },
          ],
        },
      },
    });
    const signature = createHmac('sha256', env.AGORA_RECORDING_CALLBACK_SECRET)
      .update(rawPayload)
      .digest('hex');

    const first = await request(createApp())
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .set('Agora-Signature-V2', signature)
      .send(rawPayload);
    expect(first.status).toBe(200);
    expect(first.body.status).toBe('lesson_created');

    const lessons = await withSystem((tx) =>
      tx.lesson.findMany({ where: { type: 'LIVE_RECORDING', videoKey: filename } }),
    );
    expect(lessons).toHaveLength(1);
    expect(lessons[0]?.liveSessionId).toBe(session.id);

    const repeated = await request(createApp())
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .set('Agora-Signature-V2', signature)
      .send(rawPayload);
    expect(repeated.status).toBe(200);
    expect(repeated.body.status).toBe('duplicate');

    const stillOne = await withSystem((tx) =>
      tx.lesson.count({ where: { type: 'LIVE_RECORDING', videoKey: filename } }),
    );
    expect(stillOne).toBe(1);
  });

  it('still accepts a legacy flat callback signature', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const filename = `legacy/${session.id}.mp4`;
    const rawPayload = JSON.stringify({
      eventType: 'file_list',
      channelName: session.agoraChannel,
      sid: `legacy-${unique}`,
      uid: '1',
      fileList: [{ filename }],
    });
    const signature = createHmac('sha256', env.AGORA_RECORDING_CALLBACK_SECRET)
      .update(rawPayload)
      .digest('base64');

    const res = await request(createApp())
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .set('X-Agora-Callback-Signature', signature)
      .send(rawPayload);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('lesson_created');
  });
});
