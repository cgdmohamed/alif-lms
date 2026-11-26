import { createHash, randomUUID } from 'node:crypto';
import type { Course, License, School, User } from '@prisma/client';
import { AccessToken } from 'livekit-server-sdk';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { env } from '../src/env.js';
import {
  createSession,
  getPlaybackSource,
  issueRtcToken,
  listPlatformInstructors,
} from '../src/modules/live/live.service.js';
import { verifyPlaybackSignature } from '../src/modules/live/live-playback.service.js';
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
const roomNames: string[] = [];

const authOf = (user: User, overrides: Partial<AuthContext> = {}): AuthContext => ({
  userId: user.id,
  globalRole: user.globalRole,
  ...overrides,
});

function decodeJwt(token: string): Record<string, any> {
  const payload = token.split('.')[1];
  if (!payload) throw new Error('token payload missing');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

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
  roomNames.push(session.roomName);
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
    await tx.liveRecordingEvent.deleteMany({ where: { roomName: { in: roomNames } } });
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
    expect(session.roomName).toMatch(/^alif-/);

    const lecturer = await issueRtcToken(
      session.id,
      authOf(platformInstructor, { schoolId: undefined }),
      'host-device',
    );
    expect(lecturer.role).toBe('publisher');
    expect(lecturer.canPublish).toBe(true);
    expect(lecturer.canSubscribe).toBe(true);
    expect(lecturer.credentialsConfigured).toBe(true);
    expect(lecturer.serverUrl).toBe(env.LIVEKIT_URL);
    expect(lecturer).not.toHaveProperty('roomName');
    expect(lecturer).not.toHaveProperty('identity');

    const grants = decodeJwt(lecturer.token);
    expect(grants.video.room).toBe(session.roomName);
    expect(grants.video.canPublish).toBe(true);
    expect(grants.video.canPublishData).toBe(false);
    expect(grants.video.canSubscribe).toBe(true);
    expect(grants.video.roomJoin).toBe(true);
    expect(grants.video.roomAdmin).toBeUndefined();

    const viewer = await issueRtcToken(
      session.id,
      authOf(student, { schoolId: schoolA.id, schoolRole: 'STUDENT' }),
      'student-device',
    );
    expect(viewer.role).toBe('subscriber');
    expect(viewer.canPublish).toBe(false);
    const viewerGrants = decodeJwt(viewer.token);
    expect(viewerGrants.video.canPublish).toBe(false);
    expect(viewerGrants.video.canPublishData).toBe(false);
    expect(viewerGrants.video.canSubscribe).toBe(true);
    expect(viewerGrants.sub).toContain(student.id);
    expect(viewerGrants.sub).toContain('student-device');
    expect(viewerGrants.attributes.userId).toBe(student.id);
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
  it('hides LiveKit room names and recording keys from the API', async () => {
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
    expect(row).not.toHaveProperty('roomName');
    expect(row).not.toHaveProperty('recordingKey');
    expect(row.hasRecording).toBe(false);

    const detail = await request(app)
      .get(`/api/v1/live/sessions/${session.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body).not.toHaveProperty('roomName');
    expect(detail.body).not.toHaveProperty('recordingKey');
    expect(detail.body.hasRecording).toBe(false);
  });
});

async function loginToken(): Promise<string> {
  const res = await request(createApp())
    .post('/api/v1/auth/login')
    .send({ email: owner.email, password: 'Password123!' });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

function signedWebhookToken(rawBody: string): Promise<string> {
  const sha256 = createHash('sha256').update(rawBody).digest('base64');
  const token = new AccessToken(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_WEBHOOK_SECRET ?? env.LIVEKIT_API_SECRET,
    { ttl: '1m' },
  );
  token.sha256 = sha256;
  return token.toJwt();
}

function egressWebhookBody(sessionId: string, roomName: string, filename: string, id: string) {
  return JSON.stringify({
    event: 'egress_ended',
    egressInfo: {
      egressId: id,
      roomName,
      status: 3,
      startedAt: '1700000000000000000',
      endedAt: '1700000060000000000',
      fileResults: [{ filename, location: `s3://bucket/${filename}` }],
    },
    sessionId,
  });
}

describe('LiveKit recording webhook', () => {
  it('rejects an unsigned webhook', async () => {
    const raw = JSON.stringify({ event: 'egress_ended', egressInfo: { egressId: 'unsigned' } });
    const res = await request(createApp())
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .send(raw);
    expect(res.status).toBe(401);
  });

  it('rejects a body that does not match the signed checksum', async () => {
    const signed = JSON.stringify({ event: 'egress_ended', egressInfo: { egressId: 'one' } });
    const token = await signedWebhookToken(signed);
    const tampered = JSON.stringify({ event: 'egress_ended', egressInfo: { egressId: 'two' } });
    const res = await request(createApp())
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', token)
      .send(tampered);
    expect(res.status).toBe(401);
  });

  it('verifies the signature and attaches one LIVE_RECORDING lesson exactly once', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const filename = `live-recordings/${session.id}/${unique}.mp4`;
    const egressId = `eg-${unique}`;
    const raw = egressWebhookBody(session.id, session.roomName, filename, egressId);
    const token = await signedWebhookToken(raw);

    const first = await request(createApp())
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', token)
      .send(raw);
    expect(first.status).toBe(200);
    expect(first.body.status).toBe('processed');
    expect(first.body.egressId).toBe(egressId);

    const lessons = await withSystem((tx) =>
      tx.lesson.findMany({ where: { type: 'LIVE_RECORDING', videoKey: filename } }),
    );
    expect(lessons).toHaveLength(1);
    expect(lessons[0]?.liveSessionId).toBe(session.id);

    const repeated = await request(createApp())
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', token)
      .send(raw);
    expect(repeated.status).toBe(200);
    expect(repeated.body.status).toBe('duplicate');

    const stillOne = await withSystem((tx) =>
      tx.lesson.count({ where: { type: 'LIVE_RECORDING', videoKey: filename } }),
    );
    expect(stillOne).toBe(1);

    const detail = await request(createApp())
      .get(`/api/v1/live/sessions/${session.id}`)
      .set('Authorization', `Bearer ${await loginToken()}`);
    expect(detail.status).toBe(200);
    expect(detail.body.hasRecording).toBe(true);
    expect(detail.body).not.toHaveProperty('recordingKey');
  });

  it('records participant attendance from signed join/leave events', async () => {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
    });
    const identity = `alif:${session.id}:${student.id}:phone-1`;
    const join = JSON.stringify({
      event: 'participant_joined',
      room: { name: session.roomName },
      participant: {
        identity,
        attributes: {
          userId: student.id,
          sessionId: session.id,
          deviceId: 'phone-1',
          participantRole: 'LEARNER',
        },
      },
    });
    const joinToken = await signedWebhookToken(join);
    const joined = await request(createApp())
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', joinToken)
      .send(join);
    expect(joined.status).toBe(200);
    expect(joined.body.status).toBe('processed');

    const attendance = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: { sessionId_userId: { sessionId: session.id, userId: student.id } },
      }),
    );
    expect(attendance?.identity).toBe(identity);
    expect(attendance?.deviceId).toBe('phone-1');
    expect(attendance?.leftAt).toBeNull();
  });
});

describe('live playback authorization', () => {
  const DAY_MS = 86_400_000;
  const original = {
    template: env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE,
    secret: env.LIVE_PLAYBACK_SIGNING_SECRET,
    retention: env.LIVE_RECORDING_RETENTION_DAYS,
    accessKey: env.EGRESS_S3_ACCESS_KEY,
    secretKey: env.EGRESS_S3_SECRET_ACCESS_KEY,
    bucket: env.EGRESS_S3_BUCKET,
    region: env.EGRESS_S3_REGION,
    endpoint: env.EGRESS_S3_ENDPOINT,
  };

  beforeEach(() => {
    env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE =
      'https://cdn.example.invalid/recordings/{recordingKey}.mp4';
    env.LIVE_PLAYBACK_SIGNING_SECRET = 'playback-signing-secret-for-live-tests';
    env.LIVE_RECORDING_RETENTION_DAYS = 30;
    env.EGRESS_S3_ACCESS_KEY = undefined;
    env.EGRESS_S3_SECRET_ACCESS_KEY = undefined;
    env.EGRESS_S3_BUCKET = 'test-recordings';
    env.EGRESS_S3_REGION = 'us-east-1';
    env.EGRESS_S3_ENDPOINT = undefined;
  });

  afterEach(() => {
    env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE = original.template;
    env.LIVE_PLAYBACK_SIGNING_SECRET = original.secret;
    env.LIVE_RECORDING_RETENTION_DAYS = original.retention;
    env.EGRESS_S3_ACCESS_KEY = original.accessKey;
    env.EGRESS_S3_SECRET_ACCESS_KEY = original.secretKey;
    env.EGRESS_S3_BUCKET = original.bucket;
    env.EGRESS_S3_REGION = original.region;
    env.EGRESS_S3_ENDPOINT = original.endpoint;
  });

  async function makeRecordedSession(daysAgo: number) {
    const session = await makeSession({
      school: schoolA,
      course: courseA,
      instructor: platformInstructor,
      source: 'PLATFORM',
      scheduledAt: new Date(Date.now() - daysAgo * DAY_MS),
    });
    const recordingKey = `live-recordings/${session.id}/${unique}.mp4`;
    await withSystem((tx) =>
      tx.liveSession.update({ where: { id: session.id }, data: { recordingKey } }),
    );
    return { session, recordingKey };
  }

  it('returns a signed recording URL for a session inside the retention window', async () => {
    const { session } = await makeRecordedSession(2);

    const source = await getPlaybackSource(session.id, authOf(owner));

    expect(source.kind).toBe('RECORDING');
    expect(source.url).toContain('signature=');
    expect(verifyPlaybackSignature(source.url!)).toBe(true);
  });

  it('prefers a short-lived S3 presigned URL when credentials are configured', async () => {
    const { session, recordingKey } = await makeRecordedSession(3);
    env.EGRESS_S3_ACCESS_KEY = 'test-access-key';
    env.EGRESS_S3_SECRET_ACCESS_KEY = 'test-secret-key';

    const source = await getPlaybackSource(session.id, authOf(owner));
    const parsed = new URL(source.url!);

    expect(source.kind).toBe('RECORDING');
    expect(source.mimeType).toBe('video/mp4');
    expect(parsed.hostname).toContain('test-recordings');
    expect(parsed.pathname).toContain(`/${recordingKey}`);
    expect(parsed.searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe(
      String(env.LIVE_PLAYBACK_URL_TTL_SECONDS),
    );
    expect(parsed.searchParams.has('signature')).toBe(false);
    expect(source.url).not.toContain('test-secret-key');
  });

  it('hides a recording once it passes the retention window', async () => {
    const { session } = await makeRecordedSession(40);

    expect(await getPlaybackSource(session.id, authOf(owner))).toEqual({
      url: null,
      kind: null,
      mimeType: null,
    });
  });
});
