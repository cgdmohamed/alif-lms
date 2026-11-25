import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { env } from '../src/env.js';
import { createSession } from '../src/modules/live/live.service.js';
import { hashPassword } from '../src/utils/password.js';

/**
 * Opt-in real Agora integration test.
 *
 * It uses the real Cloud Recording REST API and the real signed webhook handler.
 * It does not mock fetch. It is intentionally outside `tests/` so `npm test`
 * never triggers paid Agora calls.
 */

const PLACEHOLDER_ID = '00000000000000000000000000000000';
const PLACEHOLDER_PREFIX = 'change-me';

type Check = { name: string; ok: boolean; detail: string };

function nonPlaceholder(value: string | undefined): boolean {
  return Boolean(value && value.trim() && !value.startsWith(PLACEHOLDER_PREFIX));
}

function realAgoraId(value: string | undefined): boolean {
  return Boolean(nonPlaceholder(value) && value !== PLACEHOLDER_ID);
}

function realStorageConfig(): boolean {
  try {
    const parsed = JSON.parse(env.AGORA_RECORDING_STORAGE_CONFIG) as Record<string, unknown>;
    return ['bucket', 'accessKey', 'secretKey'].every((key) => {
      const value = parsed[key];
      return typeof value === 'string' && nonPlaceholder(value);
    });
  } catch {
    return false;
  }
}

function checks(allowProduction: boolean, requireConsent: boolean): Check[] {
  return [
    {
      name: 'NODE_ENV',
      ok: allowProduction || env.NODE_ENV !== 'production',
      detail:
        env.NODE_ENV === 'production' && !allowProduction
          ? 'production needs --allow-production'
          : env.NODE_ENV,
    },
    {
      name: 'AGORA_APP_ID',
      ok: realAgoraId(env.AGORA_APP_ID),
      detail: realAgoraId(env.AGORA_APP_ID) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'AGORA_APP_CERTIFICATE',
      ok: realAgoraId(env.AGORA_APP_CERTIFICATE),
      detail: realAgoraId(env.AGORA_APP_CERTIFICATE) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'AGORA_RECORDING_CUSTOMER_ID',
      ok: nonPlaceholder(env.AGORA_RECORDING_CUSTOMER_ID),
      detail: nonPlaceholder(env.AGORA_RECORDING_CUSTOMER_ID) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'AGORA_RECORDING_CUSTOMER_SECRET',
      ok: nonPlaceholder(env.AGORA_RECORDING_CUSTOMER_SECRET),
      detail: nonPlaceholder(env.AGORA_RECORDING_CUSTOMER_SECRET)
        ? 'configured'
        : 'placeholder/missing',
    },
    {
      name: 'AGORA_RECORDING_STORAGE_CONFIG',
      ok: realStorageConfig(),
      detail: realStorageConfig() ? 'real bucket/accessKey/secretKey' : 'placeholder values',
    },
    {
      name: 'AGORA_RECORDING_CALLBACK_URL',
      ok: Boolean(env.AGORA_RECORDING_CALLBACK_URL),
      detail: env.AGORA_RECORDING_CALLBACK_URL
        ? 'set (public reachability not checked)'
        : 'missing',
    },
    {
      name: 'AGORA_RECORDING_CALLBACK_SECRET',
      ok: nonPlaceholder(env.AGORA_RECORDING_CALLBACK_SECRET),
      detail: nonPlaceholder(env.AGORA_RECORDING_CALLBACK_SECRET)
        ? 'configured'
        : 'placeholder/missing',
    },
    ...(requireConsent
      ? [
          {
            name: 'ALIF_AGORA_E2E',
            ok: process.env.ALIF_AGORA_E2E === '1',
            detail:
              process.env.ALIF_AGORA_E2E === '1'
                ? 'confirmed'
                : 'set ALIF_AGORA_E2E=1 to confirm the paid test',
          },
        ]
      : []),
  ];
}

function printChecks(all: Check[]): Check[] {
  const missing = all.filter((check) => !check.ok);
  for (const check of all) {
    console.log(`${check.ok ? 'PASS' : 'BLOCK'} ${check.name}: ${check.detail}`);
  }
  return missing;
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function statusOf(response: { status: number; body: any }, expected: number, label: string): void {
  ensure(
    response.status === expected,
    `${label}: expected HTTP ${expected}, got ${response.status} ${JSON.stringify(response.body)}`,
  );
}

type CreatedFixture = {
  ownerId: string;
  instructorId: string;
  schoolId: string;
  courseId: string;
  licenseId: string;
  sessionId: string;
  channel: string;
  userIds: string[];
  ownerEmail: string;
  instructorEmail: string;
  password: string;
};

async function createFixture(): Promise<CreatedFixture> {
  const unique = randomUUID().slice(0, 8);
  const password = 'Password123!';

  const base = await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const owner = await tx.user.create({
      data: {
        email: `agora-e2e-owner-${unique}@local.test`,
        name: 'Agora E2E Owner',
        passwordHash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    const instructor = await tx.user.create({
      data: {
        email: `agora-e2e-instructor-${unique}@local.test`,
        name: 'Agora E2E Instructor',
        passwordHash,
        globalRole: 'PLATFORM_INSTRUCTOR',
      },
    });
    const school = await tx.school.create({
      data: {
        name: `Agora E2E ${unique}`,
        code: `AE${unique.slice(0, 6).toUpperCase()}`,
        liveDeliveryMode: 'BOTH',
      },
    });
    const course = await tx.course.create({
      data: { title: `Agora E2E ${unique}`, status: 'PUBLISHED' },
    });
    const license = await tx.license.create({
      data: {
        schoolId: school.id,
        courseId: course.id,
        seats: 5,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    return { owner, instructor, school, course, license };
  });

  let session;
  try {
    session = await createSession(
      {
        schoolId: base.school.id,
        courseId: base.course.id,
        instructorId: base.instructor.id,
        scheduledAt: new Date(Date.now() + 86_400_000),
        deliverySource: 'PLATFORM',
        deliveryException: false,
        visibleSchoolIds: [],
      },
      { userId: base.owner.id, globalRole: 'PLATFORM_OWNER' },
    );
  } catch (error) {
    await cleanup({
      userIds: [base.owner.id, base.instructor.id],
      courseId: base.course.id,
      schoolId: base.school.id,
      licenseId: base.license.id,
    });
    throw error;
  }

  return {
    ownerId: base.owner.id,
    instructorId: base.instructor.id,
    schoolId: base.school.id,
    courseId: base.course.id,
    licenseId: base.license.id,
    sessionId: session.id,
    channel: session.agoraChannel,
    userIds: [base.owner.id, base.instructor.id],
    ownerEmail: base.owner.email,
    instructorEmail: base.instructor.email,
    password,
  };
}

type CleanupTarget = {
  userIds: string[];
  courseId: string;
  schoolId: string;
  licenseId: string;
  sessionId?: string;
  channel?: string;
};

async function cleanup(target: CleanupTarget): Promise<void> {
  await withSystem(async (tx) => {
    const recordingLesson = target.sessionId
      ? await tx.lesson.findFirst({
          where: { liveSessionId: target.sessionId, type: 'LIVE_RECORDING' },
          select: { moduleId: true },
        })
      : null;

    await tx.notification.deleteMany({ where: { userId: { in: target.userIds } } });
    await tx.auditLog.deleteMany({ where: { actorId: { in: target.userIds } } });
    if (target.sessionId && target.channel) {
      await tx.liveRecordingEvent.deleteMany({
        where: {
          OR: [
            { channel: target.channel },
            { eventKey: `recording:control:${target.sessionId}` },
          ],
        },
      });
      await tx.lesson.deleteMany({ where: { liveSessionId: target.sessionId } });
    }
    if (recordingLesson) {
      await tx.module.deleteMany({
        where: { id: recordingLesson.moduleId, courseId: target.courseId },
      });
    }
    if (target.sessionId) {
      await tx.liveSession.deleteMany({ where: { id: target.sessionId } });
    }
    await tx.license.deleteMany({ where: { id: target.licenseId } });
    await tx.course.deleteMany({ where: { id: target.courseId } });
    await tx.school.deleteMany({ where: { id: target.schoolId } });
    await tx.user.deleteMany({ where: { id: { in: target.userIds } } });
  });
}

async function run(): Promise<void> {
  console.warn('WARNING: this test calls real Agora Cloud Recording endpoints and may incur charges.');
  const app = createApp();
  const fixture = await createFixture();
  let stopAttempted = false;
  let auth: string | null = null;

  try {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.instructorEmail, password: fixture.password });
    statusOf(login, 200, 'instructor login');
    const authHeader = `Bearer ${login.body.accessToken}`;
    auth = authHeader;

    // 1. Real RTC token issuance with the configured Agora app credentials.
    const token = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/token`)
      .set('Authorization', authHeader);
    statusOf(token, 200, 'RTC token');
    ensure(String(token.body.token).startsWith('007'), 'RTC token is not an Agora 007 token');
    ensure(token.body.role === 'publisher', 'instructor token must be publisher');
    ensure(token.body.credentialsConfigured === true, 'Agora credentials are not configured');
    ensure(new Date(token.body.expiresAt).getTime() > Date.now(), 'RTC token already expired');
    console.log('PASS RTC token issued by the server with real credentials');

    // 2. The webhook rejects a forged signature before any lesson is created.
    const filename = `agora-e2e/${fixture.sessionId}.mp4`;
    const raw = JSON.stringify({
      eventType: 'file_list',
      channelName: fixture.channel,
      sid: `e2e-${fixture.sessionId}`,
      uid: '1',
      fileList: [{ filename }],
      serverResponse: 200,
    });
    const forged = await request(app)
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .send(raw);
    statusOf(forged, 401, 'forged recording callback');
    console.log('PASS unsigned recording callback rejected');

    // 3. Real Cloud Recording acquire + start through the session lifecycle.
    const start = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/start`)
      .set('Authorization', authHeader);
    statusOf(start, 200, 'start live session');
    ensure(start.body.status === 'LIVE', 'session did not enter LIVE');
    ensure(
      start.body.recording?.status === 'started' || start.body.recording?.status === 'already_active',
      `recording did not start: ${JSON.stringify(start.body.recording)}`,
    );
    console.log(`PASS recording started (requestId=${start.body.recording.requestId ?? 'n/a'})`);

    // 4. Real Cloud Recording query with the persisted resourceId/sid.
    const status = await request(app)
      .get(`/api/v1/live/sessions/${fixture.sessionId}/recording/status`)
      .set('Authorization', authHeader);
    statusOf(status, 200, 'recording status');
    ensure(status.body.credentialsConfigured === true, 'recording credentials not configured');
    ensure(status.body.state?.resourceId, 'recording resourceId missing');
    ensure(status.body.state?.sid, 'recording sid missing');
    ensure(status.body.agora && typeof status.body.agora === 'object', 'Agora query payload missing');
    console.log('PASS recording queried from Agora with persisted resourceId/sid');

    // 5. Real Cloud Recording stop. Ending must remain successful even if Agora fails.
    stopAttempted = true;
    const end = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/end`)
      .set('Authorization', authHeader);
    statusOf(end, 200, 'end live session');
    ensure(end.body.status === 'ENDED', 'session did not enter ENDED');
    ensure(
      end.body.recording?.status === 'stopped' || end.body.recording?.status === 'already_stopped',
      `recording did not stop: ${JSON.stringify(end.body.recording)}`,
    );
    console.log(`PASS recording stopped (requestId=${end.body.recording.requestId ?? 'n/a'})`);

    // 6. Real Agora event-31 envelope → idempotent LIVE_RECORDING lesson → safe session state.
    const control = await withSystem((tx) =>
      tx.liveRecordingEvent.findUnique({
        where: { eventKey: `recording:control:${fixture.sessionId}` },
      }),
    );
    const controlState = control?.payload as { sid?: string } | null;
    const sid = controlState?.sid ?? status.body.state.sid;
    const notifyMs = Date.now();
    const signedPayload = JSON.stringify({
      noticeId: `e2e-notice-${fixture.sessionId}`,
      productId: 3,
      eventType: 31,
      notifyMs,
      payload: {
        cname: fixture.channel,
        uid: '1',
        sid,
        serviceScene: 'rtc_record',
        sequence: 0,
        sendts: notifyMs,
        serviceType: 2,
        details: {
          msgName: 'uploaded',
          status: 0,
          fileList: [
            {
              fileName: filename,
              trackType: 'audio_and_video',
              uid: '0',
              mixedAllUser: true,
              isPlayable: true,
              sliceStartTime: notifyMs,
            },
          ],
        },
      },
    });
    const signature = createHmac('sha256', env.AGORA_RECORDING_CALLBACK_SECRET)
      .update(signedPayload)
      .digest('hex');

    const callback = await request(app)
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .set('Agora-Signature-V2', signature)
      .send(signedPayload);
    statusOf(callback, 200, 'signed recording callback');
    ensure(callback.body.status === 'lesson_created', `webhook did not create lesson: ${JSON.stringify(callback.body)}`);

    const duplicate = await request(app)
      .post('/api/v1/live/recordings/callback')
      .set('Content-Type', 'application/json')
      .set('Agora-Signature-V2', signature)
      .send(signedPayload);
    statusOf(duplicate, 200, 'duplicate recording callback');
    ensure(duplicate.body.status === 'duplicate', 'webhook is not idempotent');
    console.log('PASS signed webhook created one recording lesson and rejected a replay');

    const stored = await withSystem(async (tx) => {
      const lessons = await tx.lesson.findMany({
        where: { type: 'LIVE_RECORDING', videoKey: filename },
      });
      const session = await tx.liveSession.findUnique({ where: { id: fixture.sessionId } });
      return { lessons, session };
    });
    ensure(stored.lessons.length === 1, `expected 1 recording lesson, found ${stored.lessons.length}`);
    ensure(stored.lessons[0]?.liveSessionId === fixture.sessionId, 'lesson is not linked to the session');
    ensure(stored.session?.recordingKey === filename, 'session recordingKey was not set');
    console.log('PASS recording lesson is linked and session carries hasRecording state');

    const detail = await request(app)
      .get(`/api/v1/live/sessions/${fixture.sessionId}`)
      .set('Authorization', authHeader);
    statusOf(detail, 200, 'session detail');
    ensure(detail.body.hasRecording === true, 'hasRecording is not exposed');
    ensure(!('agoraChannel' in detail.body), 'agoraChannel leaked to the API');
    ensure(!('recordingKey' in detail.body), 'recordingKey leaked to the API');
    console.log('PASS session detail exposes hasRecording without raw Agora fields');

    if (env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE) {
      const playback = await request(app)
        .get(`/api/v1/live/sessions/${fixture.sessionId}/playback`)
        .set('Authorization', authHeader);
      statusOf(playback, 200, 'recording playback');
      ensure(playback.body.kind === 'RECORDING', 'playback kind is not RECORDING');
      ensure(
        typeof playback.body.url === 'string' && playback.body.url.length > 0,
        'playback URL is empty',
      );
      console.log('PASS authorized playback URL resolved from the server-side template');
    } else {
      console.log('SKIP playback URL check: LIVE_RECORDING_PLAYBACK_URL_TEMPLATE is not set');
    }

    console.log('PASS real Agora RTC + recording integration test completed');
  } finally {
    if (!stopAttempted && auth) {
      try {
        await request(app)
          .post(`/api/v1/live/sessions/${fixture.sessionId}/end`)
          .set('Authorization', auth);
      } catch {
        // Best-effort cleanup; the fixture DB rows are removed below regardless.
      }
    }
    await cleanup(fixture);
  }
}

async function main(): Promise<void> {
  const preflightOnly = process.argv.includes('--preflight');
  const allowProduction = process.argv.includes('--allow-production');
  console.log(preflightOnly ? 'Agora integration preflight' : 'Real Agora integration test');
  const missing = printChecks(checks(allowProduction, !preflightOnly));

  if (preflightOnly || missing.length > 0) {
    if (missing.length > 0) {
      console.error(`\n${missing.length} prerequisite(s) missing. No Agora call was made.`);
    }
    process.exitCode = missing.length > 0 ? 2 : 0;
    return;
  }

  await run();
}

main()
  .catch((error: unknown) => {
    console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
