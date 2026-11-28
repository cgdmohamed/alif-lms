import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { MembershipRole } from '@prisma/client';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { env } from '../src/env.js';
import { createSession } from '../src/modules/live/live.service.js';
import { hashPassword } from '../src/utils/password.js';

/**
 * Opt-in real LiveKit integration test.
 *
 * It uses a real self-hosted LiveKit server, a real Egress worker, real S3
 * output, and the real signed webhook handler. It does not mock the network.
 * It lives outside tests/ so `npm test` never calls live infrastructure.
 */

type Check = { name: string; ok: boolean; detail: string };

const PLACEHOLDER_PREFIX = 'change-me';
const runProcess = promisify(execFile);

function configured(value: string | undefined): boolean {
  return Boolean(
    value &&
      value.trim() &&
      !value.startsWith(PLACEHOLDER_PREFIX) &&
      !value.includes('example.invalid'),
  );
}

function livekitUrlValid(value: string, production: boolean): boolean {
  try {
    const url = new URL(value);
    return production ? url.protocol === 'wss:' : ['ws:', 'wss:'].includes(url.protocol);
  } catch {
    return false;
  }
}

function webhookSecretConfigured(): boolean {
  return configured(env.LIVEKIT_WEBHOOK_SECRET) || configured(env.LIVEKIT_API_SECRET);
}

function checks(allowProduction: boolean, requireConsent: boolean): Check[] {
  const production = env.NODE_ENV === 'production';
  const urlOk = livekitUrlValid(env.LIVEKIT_URL, production);
  const s3KeysOk =
    configured(env.EGRESS_S3_ACCESS_KEY) && configured(env.EGRESS_S3_SECRET_ACCESS_KEY);

  return [
    {
      name: 'NODE_ENV',
      ok: allowProduction || !production,
      detail: production && !allowProduction ? 'production needs --allow-production' : env.NODE_ENV,
    },
    {
      name: 'LIVEKIT_URL',
      ok: configured(env.LIVEKIT_URL) && urlOk,
      detail: configured(env.LIVEKIT_URL)
        ? production
          ? 'configured wss URL'
          : 'configured ws(s) URL'
        : 'placeholder/missing',
    },
    {
      name: 'LIVEKIT_API_KEY',
      ok: configured(env.LIVEKIT_API_KEY),
      detail: configured(env.LIVEKIT_API_KEY) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'LIVEKIT_API_SECRET',
      ok: configured(env.LIVEKIT_API_SECRET),
      detail: configured(env.LIVEKIT_API_SECRET) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'LIVEKIT_WEBHOOK_SECRET',
      ok: webhookSecretConfigured(),
      detail: configured(env.LIVEKIT_WEBHOOK_SECRET)
        ? 'configured'
        : configured(env.LIVEKIT_API_SECRET)
          ? 'using API secret fallback'
          : 'placeholder/missing',
    },
    {
      name: 'EGRESS_S3_BUCKET',
      ok: configured(env.EGRESS_S3_BUCKET),
      detail: configured(env.EGRESS_S3_BUCKET) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'EGRESS_S3_REGION',
      ok: configured(env.EGRESS_S3_REGION),
      detail: configured(env.EGRESS_S3_REGION) ? 'configured' : 'placeholder/missing',
    },
    {
      name: 'EGRESS_S3_ENDPOINT (optional)',
      ok: !env.EGRESS_S3_ENDPOINT || configured(env.EGRESS_S3_ENDPOINT),
      detail: env.EGRESS_S3_ENDPOINT
        ? configured(env.EGRESS_S3_ENDPOINT)
          ? 'configured S3-compatible endpoint'
          : 'placeholder endpoint'
        : 'using AWS S3',
    },
    {
      name: 'EGRESS_S3 credentials',
      ok: s3KeysOk,
      detail: s3KeysOk
        ? 'access and secret keys configured'
        : 'real access and secret keys are required for Egress verification',
    },
    {
      name: 'LIVE_RECORDING_FFMPEG_PATH',
      ok: configured(env.LIVE_RECORDING_FFMPEG_PATH),
      detail: configured(env.LIVE_RECORDING_FFMPEG_PATH)
        ? env.LIVE_RECORDING_FFMPEG_PATH
        : 'missing',
    },
    ...(requireConsent
      ? [
          {
            name: 'ALIF_LIVEKIT_E2E',
            ok: process.env.ALIF_LIVEKIT_E2E === '1',
            detail:
              process.env.ALIF_LIVEKIT_E2E === '1'
                ? 'confirmed'
                : 'set ALIF_LIVEKIT_E2E=1 to confirm the live test',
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

function errorCode(body: unknown): string {
  if (!body || typeof body !== 'object') return 'n/a';
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return 'n/a';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : 'n/a';
}

function statusOf(
  response: { status: number; body: unknown },
  expected: number,
  label: string,
): void {
  ensure(
    response.status === expected,
    `${label}: expected HTTP ${expected}, got ${response.status} (${errorCode(response.body)}) ${JSON.stringify(response.body)}`,
  );
}

/** The signed webhook describes a completed Egress file; upload a real MP4 so the merge path can probe it. */
async function uploadVerificationSegment(key: string): Promise<() => Promise<void>> {
  const workDir = await mkdtemp(join(tmpdir(), 'alif-livekit-e2e-'));
  try {
    const [width, height] = env.LIVE_EGRESS_RESOLUTION.toLowerCase().split('x').map(Number);
    ensure(width > 0 && height > 0, 'invalid LIVE_EGRESS_RESOLUTION');
    const file = join(workDir, 'segment.mp4');
    await runProcess(
      env.LIVE_RECORDING_FFMPEG_PATH,
      [
        '-y', '-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:r=30`,
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
        '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-shortest', file,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const client = new S3Client({
      region: env.EGRESS_S3_REGION,
      credentials: {
        accessKeyId: env.EGRESS_S3_ACCESS_KEY!,
        secretAccessKey: env.EGRESS_S3_SECRET_ACCESS_KEY!,
      },
      ...(env.EGRESS_S3_ENDPOINT ? { endpoint: env.EGRESS_S3_ENDPOINT, forcePathStyle: true } : {}),
    });
    await client.send(
      new PutObjectCommand({
        Bucket: env.EGRESS_S3_BUCKET,
        Key: key,
        Body: createReadStream(file),
        ContentType: 'video/mp4',
      }),
    );
  } catch (error) {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  return () => rm(workDir, { recursive: true, force: true });
}

async function waitFor<T>(label: string, read: () => Promise<T | null>, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`timed out waiting for ${label}`);
}

type JwtClaims = {
  iss?: string;
  sub?: string;
  exp?: number;
  attributes?: Record<string, string>;
  video?: {
    room?: string;
    roomJoin?: boolean;
    canPublish?: boolean;
    canSubscribe?: boolean;
    canPublishData?: boolean;
    canUpdateOwnMetadata?: boolean;
  };
};

function decodeJwt(token: string): JwtClaims {
  const payload = token.split('.')[1];
  ensure(payload, 'RTC token has no payload');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtClaims;
}

async function signedWebhookToken(rawBody: string): Promise<string> {
  const sha256 = createHash('sha256').update(rawBody).digest('base64');
  const secret = env.LIVEKIT_WEBHOOK_SECRET ?? env.LIVEKIT_API_SECRET;
  const token = new AccessToken(env.LIVEKIT_API_KEY, secret, { ttl: '1m' });
  token.sha256 = sha256;
  return token.toJwt();
}

type CreatedFixture = {
  instructorId: string;
  sessionId: string;
  roomName: string;
  userIds: string[];
  instructorEmail: string;
  password: string;
  courseId: string;
  schoolId: string;
  licenseId: string;
};

async function createFixture(): Promise<CreatedFixture> {
  const unique = randomUUID().slice(0, 8);
  const password = 'Password123!';

  const base = await withSystem(async (tx) => {
    const passwordHash = await hashPassword(password);
    const instructor = await tx.user.create({
      data: {
        email: `livekit-e2e-instructor-${unique}@local.test`,
        name: 'LiveKit E2E Instructor',
        passwordHash,
        globalRole: 'PLATFORM_INSTRUCTOR',
      },
    });
    const school = await tx.school.create({
      data: {
        name: `LiveKit E2E ${unique}`,
        code: `LK${unique.slice(0, 6).toUpperCase()}`,
        liveDeliveryMode: 'BOTH',
      },
    });
    const course = await tx.course.create({
      data: { title: `LiveKit E2E ${unique}`, status: 'PUBLISHED' },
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
    await tx.schoolMembership.create({
      data: {
        userId: instructor.id,
        schoolId: school.id,
        role: MembershipRole.SCHOOL_TEACHER,
      },
    });
    return { instructor, school, course, license };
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
      {
        userId: base.instructor.id,
        globalRole: 'PLATFORM_INSTRUCTOR',
        schoolId: base.school.id,
        schoolRole: MembershipRole.SCHOOL_TEACHER,
      },
    );
  } catch (error) {
    await cleanup({
      userIds: [base.instructor.id],
      courseId: base.course.id,
      schoolId: base.school.id,
      licenseId: base.license.id,
    });
    throw error;
  }

  return {
    instructorId: base.instructor.id,
    sessionId: session.id,
    roomName: session.roomName,
    userIds: [base.instructor.id],
    instructorEmail: base.instructor.email,
    password,
    courseId: base.course.id,
    schoolId: base.school.id,
    licenseId: base.license.id,
  };
}

type CleanupTarget = {
  userIds: string[];
  courseId: string;
  schoolId: string;
  licenseId: string;
  sessionId?: string;
  roomName?: string;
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
    if (target.sessionId) {
      await tx.liveAttendance.deleteMany({ where: { sessionId: target.sessionId } });
      await tx.liveRecordingEvent.deleteMany({
        where: {
          OR: [
            ...(target.roomName ? [{ roomName: target.roomName }] : []),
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
  console.warn('WARNING: this test uses real LiveKit, Egress and S3 infrastructure.');
  const unique = randomUUID().slice(0, 8);
  const app = createApp();
  const fixture = await createFixture();
  const rooms = new RoomServiceClient(
    env.LIVEKIT_URL,
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_API_SECRET,
  );
  let authHeader: string | undefined;
  let stopAttempted = false;
  let removeSegmentDir: (() => Promise<void>) | undefined;

  try {
    await rooms.createRoom({
      name: fixture.roomName,
      emptyTimeout: 300,
      departureTimeout: 30,
      maxParticipants: 10,
    });
    console.log('PASS LiveKit room created for Egress');

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.instructorEmail, password: fixture.password });
    statusOf(login, 200, 'instructor login');
    authHeader = `Bearer ${login.body.accessToken}`;

    const tokenResponse = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/token`)
      .set('Authorization', authHeader)
      .send({ deviceId: 'e2e-device' });
    statusOf(tokenResponse, 200, 'RTC token');
    const safeToken = tokenResponse.body as Record<string, unknown>;
    ensure(typeof safeToken.token === 'string' && safeToken.token.length > 0, 'RTC token missing');
    ensure(safeToken.serverUrl === env.LIVEKIT_URL, 'RTC server URL mismatch');
    ensure(safeToken.role === 'publisher', 'instructor must be a publisher');
    ensure(safeToken.canPublish === true && safeToken.canSubscribe === true, 'invalid RTC grants');
    ensure(safeToken.credentialsConfigured === true, 'LiveKit credentials are not configured');
    for (const key of ['roomName', 'identity', 'egressId', 'recordingKey', 'apiKey', 'apiSecret']) {
      ensure(!(key in safeToken), `${key} leaked in token response`);
    }
    const expiresAt = Date.parse(String(safeToken.expiresAt));
    ensure(expiresAt > Date.now(), 'RTC token already expired');
    ensure(
      expiresAt <= Date.now() + (env.LIVEKIT_TOKEN_TTL + 120) * 1000,
      'RTC token TTL exceeds the configured maximum',
    );

    const claims = decodeJwt(String(safeToken.token));
    const expectedIdentity = `alif:${fixture.sessionId}:${fixture.instructorId}:e2e-device`;
    ensure(claims.iss === env.LIVEKIT_API_KEY, 'RTC token issuer mismatch');
    ensure(claims.sub === expectedIdentity, 'RTC token identity mismatch');
    ensure(claims.video?.room === fixture.roomName, 'RTC token room mismatch');
    ensure(claims.video?.roomJoin === true, 'RTC token lacks roomJoin');
    ensure(claims.video?.canPublish === true, 'RTC token lacks publish grant');
    ensure(claims.video?.canSubscribe === true, 'RTC token lacks subscribe grant');
    ensure(claims.video?.canPublishData === false, 'RTC token must not allow data channels');
    ensure(claims.attributes?.userId === fixture.instructorId, 'RTC token user attribute mismatch');
    ensure(claims.attributes?.sessionId === fixture.sessionId, 'RTC token session attribute mismatch');
    console.log('PASS short-lived RTC token issued with explicit safe grants');

    const forged = JSON.stringify({
      event: 'egress_ended',
      egressInfo: { egressId: `forged-${fixture.sessionId}` },
    });
    const forgedResponse = await request(app)
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .send(forged);
    statusOf(forgedResponse, 401, 'unsigned webhook');
    console.log('PASS unsigned LiveKit webhook rejected');

    const joinRaw = JSON.stringify({
      event: 'participant_joined',
      room: { name: fixture.roomName },
      participant: {
        identity: expectedIdentity,
        attributes: {
          userId: fixture.instructorId,
          sessionId: fixture.sessionId,
          deviceId: 'e2e-device',
          participantRole: 'HOST',
        },
      },
    });
    const joinResponse = await request(app)
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', await signedWebhookToken(joinRaw))
      .send(joinRaw);
    statusOf(joinResponse, 200, 'participant join webhook');
    ensure(joinResponse.body.status === 'processed', 'join webhook was not processed');

    const leaveRaw = JSON.stringify({
      event: 'participant_left',
      room: { name: fixture.roomName },
      participant: { identity: expectedIdentity, attributes: { userId: fixture.instructorId } },
    });
    const leaveResponse = await request(app)
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', await signedWebhookToken(leaveRaw))
      .send(leaveRaw);
    statusOf(leaveResponse, 200, 'participant leave webhook');
    const attendance = await withSystem((tx) =>
      tx.liveAttendance.findUnique({
        where: {
          sessionId_userId: { sessionId: fixture.sessionId, userId: fixture.instructorId },
        },
      }),
    );
    ensure(Boolean(attendance?.leftAt), 'participant leave did not update attendance');
    ensure(attendance?.identity === expectedIdentity, 'attendance identity mismatch');
    console.log('PASS signed participant webhooks updated attendance');

    const start = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/start`)
      .set('Authorization', authHeader);
    statusOf(start, 200, 'start live session');
    ensure(start.body.status === 'LIVE', 'session did not enter LIVE');

    const manualStart = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/recording/start`)
      .set('Authorization', authHeader);
    statusOf(manualStart, 200, 'start Egress');
    ensure(
      manualStart.body.status === 'started' || manualStart.body.status === 'already_active',
      `Egress did not start (${String(manualStart.body.error?.code ?? 'unknown')})`,
    );
    console.log(
      `PASS Egress recording started (requestId=${String(manualStart.body.requestId ?? 'n/a')})`,
    );

    const control = await withSystem((tx) =>
      tx.liveRecordingEvent.findUnique({
        where: { eventKey: `recording:control:${fixture.sessionId}` },
      }),
    );
    const egressId = (control?.payload as { egressId?: string } | null)?.egressId;
    ensure(egressId, 'Egress id was not persisted');

    const statusResponse = await request(app)
      .get(`/api/v1/live/sessions/${fixture.sessionId}/recording/status`)
      .set('Authorization', authHeader);
    statusOf(statusResponse, 200, 'recording status');
    ensure(statusResponse.body.credentialsConfigured === true, 'recording credentials not configured');
    ensure(Boolean(statusResponse.body.state?.status), 'recording status missing');
    ensure(!('egressId' in statusResponse.body.state), 'egressId leaked in recording status');
    ensure(!('roomName' in statusResponse.body.state), 'roomName leaked in recording status');
    console.log('PASS recording status returned only safe state');

    // The terminal Egress webhook is only final when the host has requested a
    // stop; stop first so the webhook can close the last segment.
    const stop = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/recording/stop`)
      .set('Authorization', authHeader);
    statusOf(stop, 200, 'stop Egress');
    ensure(
      stop.body.status === 'stopped' || stop.body.status === 'already_stopped',
      `Egress did not stop (${String(stop.body.error?.code ?? 'unknown')})`,
    );
    stopAttempted = true;
    console.log(`PASS Egress recording stopped (requestId=${String(stop.body.requestId ?? 'n/a')})`);

    const prefix = env.EGRESS_S3_KEY_PREFIX.replace(/^\/+|\/+$/g, '');
    const filename = `${prefix ? `${prefix}/` : ''}livekit-e2e/${fixture.sessionId}/${unique}.mp4`;
    removeSegmentDir = await uploadVerificationSegment(filename);
    console.log('PASS real MP4 uploaded to the Egress recording key');

    const webhookRaw = JSON.stringify({
      event: 'egress_ended',
      egressInfo: {
        egressId,
        roomName: fixture.roomName,
        status: 3,
        fileResults: [
          { filename, location: `s3://${env.EGRESS_S3_BUCKET}/${filename}` },
        ],
      },
    });
    const webhookToken = await signedWebhookToken(webhookRaw);
    const webhookResponse = await request(app)
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', webhookToken)
      .send(webhookRaw);
    statusOf(webhookResponse, 200, 'signed Egress webhook');
    // Segmented recordings are finalized asynchronously, so the webhook returns
    // 'ignored' after scheduling the merge; legacy single segments return 'processed'.
    ensure(
      webhookResponse.body.status === 'processed' || webhookResponse.body.status === 'ignored',
      `Egress webhook was not processed (${String(webhookResponse.body.status)})`,
    );

    const duplicate = await request(app)
      .post('/api/v1/live/recordings/webhook')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', webhookToken)
      .send(webhookRaw);
    statusOf(duplicate, 200, 'duplicate Egress webhook');
    ensure(duplicate.body.status === 'duplicate', 'Egress webhook is not idempotent');

    const stored = await waitFor('recording lesson and session key', async () => {
      const value = await withSystem(async (tx) => {
        const lessons = await tx.lesson.findMany({
          where: { type: 'LIVE_RECORDING', videoKey: filename },
        });
        const session = await tx.liveSession.findUnique({ where: { id: fixture.sessionId } });
        return { lessons, session };
      });
      return value.lessons.length === 1 && value.session?.recordingKey ? value : null;
    });
    ensure(stored.lessons.length === 1, 'expected exactly one recording lesson');
    ensure(stored.lessons[0]?.liveSessionId === fixture.sessionId, 'lesson is not linked to session');
    ensure(Boolean(stored.session?.recordingKey), 'session recording state was not set');
    console.log('PASS signed Egress webhook created one recording lesson and rejected a replay');

    const detail = await request(app)
      .get(`/api/v1/live/sessions/${fixture.sessionId}`)
      .set('Authorization', authHeader);
    statusOf(detail, 200, 'session detail');
    ensure(detail.body.hasRecording === true, 'hasRecording is not exposed');
    for (const key of ['roomName', 'recordingKey', 'egressId']) {
      ensure(!(key in detail.body), `${key} leaked in session detail`);
    }
    console.log('PASS session detail exposes hasRecording without internal identifiers');

    const end = await request(app)
      .post(`/api/v1/live/sessions/${fixture.sessionId}/end`)
      .set('Authorization', authHeader);
    statusOf(end, 200, 'end live session');
    ensure(end.body.status === 'ENDED', 'session did not enter ENDED');

    // After the session ends, playback must resolve server-side without leaking
    // the recording key. Presigned S3 is the primary path; the CDN template is
    // the fallback when app-side read credentials are unavailable.
    const playback = await request(app)
      .get(`/api/v1/live/sessions/${fixture.sessionId}/playback`)
      .set('Authorization', authHeader);
    statusOf(playback, 200, 'recording playback');
    ensure(playback.body.kind === 'RECORDING', 'playback kind is not RECORDING');
    ensure(typeof playback.body.url === 'string' && playback.body.url.length > 0, 'playback URL missing');
    for (const key of ['recordingKey', 'egressId', 'apiKey', 'apiSecret']) {
      ensure(!(key in playback.body), `${key} leaked in playback response`);
    }
    console.log('PASS authorized recording playback URL resolved server-side');

    console.log('PASS real LiveKit RTC + Egress + webhook integration test completed');
  } finally {
    if (!stopAttempted && authHeader) {
      try {
        await request(app)
          .post(`/api/v1/live/sessions/${fixture.sessionId}/end`)
          .set('Authorization', authHeader);
      } catch {
        // Best-effort cleanup; DB rows are removed below regardless.
      }
    }
    await rooms.deleteRoom(fixture.roomName).catch(() => undefined);
    await cleanup(fixture);
    if (removeSegmentDir) await removeSegmentDir().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  const preflightOnly = process.argv.includes('--preflight');
  const allowProduction = process.argv.includes('--allow-production');
  console.log(preflightOnly ? 'LiveKit integration preflight' : 'Real LiveKit integration test');
  const missing = printChecks(checks(allowProduction, !preflightOnly));
  console.log(
    'NOTE: LiveKit server config must set a public HTTPS webhook URL to /api/v1/live/recordings/webhook; reachability cannot be checked from the app server.',
  );

  if (preflightOnly || missing.length > 0) {
    if (missing.length > 0) {
      console.error(`\n${missing.length} prerequisite(s) missing. No LiveKit call was made.`);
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
