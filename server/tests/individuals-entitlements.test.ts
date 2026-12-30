import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withDb, withSystem } from '../src/db.js';
import { evaluateCourseAccess } from '../src/modules/billing/license-access.service.js';
import {
  grantCourseEntitlement,
  revokeCourseEntitlement,
  revokeOrderEntitlements,
} from '../src/modules/individuals/entitlement.service.js';
import { ensureLearnerIdentity } from '../src/modules/individuals/individual-auth.service.js';
import {
  __resetDirectSchoolCacheForTests,
  ensureDirectSchool,
  getDirectSchoolId,
} from '../src/modules/individuals/direct-school.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const app: Express = createApp();

let directId: string;
let profileAId: string;
let profileBId: string;
let course1Id: string;
let course2Id: string;
let lessonId: string;
let liveSessionId: string;
let liveSchoolCode: string;
let otherSchoolCode: string;
let otherStudentCode: string;
let liveStudentCode: string;

const day = 24 * 60 * 60 * 1000;

async function learnerSession(email: string, profileId: string): Promise<string> {
  const login = await request(app).post('/api/v1/auth/individual/login').send({
    email,
    password: 'Password123!',
  });
  expect(login.status).toBe(200);
  const select = await request(app)
    .post('/api/v1/auth/individual/select-profile')
    .set('Authorization', `Bearer ${login.body.session.accessToken}`)
    .send({ learnerProfileId: profileId });
  expect(select.status).toBe(200);
  return select.body.accessToken as string;
}

async function accessAs(userId: string, courseId: string) {
  return withSystem((tx) =>
    evaluateCourseAccess(tx, {
      schoolId: directId,
      courseId,
      userId,
      schoolRole: 'STUDENT',
    }),
  );
}

beforeAll(async () => {
  const emailA = `ent-a-${unique}@test.local`;
  const emailB = `ent-b-${unique}@test.local`;
  liveSchoolCode = `LVS${unique}`;
  otherSchoolCode = `OTH${unique}`;
  otherStudentCode = generateStudentCode();
  liveStudentCode = generateStudentCode();

  await withSystem(async (tx) => {
    const direct = await ensureDirectSchool(tx);
    directId = direct.id;

    const customerA = await tx.directCustomer.create({
      data: {
        email: emailA,
        name: 'مشترٍ أ',
        passwordHash: await hashPassword('Password123!'),
        emailVerifiedAt: new Date(),
      },
    });
    const customerB = await tx.directCustomer.create({
      data: {
        email: emailB,
        name: 'مشترٍ ب',
        passwordHash: await hashPassword('Password123!'),
        emailVerifiedAt: new Date(),
      },
    });
    const profileA = await tx.learnerProfile.create({
      data: { ownerId: customerA.id, name: 'متعلّم أ' },
    });
    const profileB = await tx.learnerProfile.create({
      data: { ownerId: customerB.id, name: 'متعلّم ب' },
    });
    profileAId = profileA.id;
    profileBId = profileB.id;

    // Compatibility identities now (tests 1–2 exercise the resolver at the
    // service level before any API login would create them lazily).
    await ensureLearnerIdentity(tx, profileA);
    await ensureLearnerIdentity(tx, profileB);

    const course1 = await tx.course.create({
      data: {
        title: `دورة المستحقين ${unique}`,
        description: 'دورة مخصصة لاختبار المستحقات',
        status: 'PUBLISHED',
        modules: {
          create: {
            title: 'الوحدة الأولى',
            order: 0,
            lessons: { create: { title: 'الدرس الأول', order: 0, type: 'VIDEO', kind: 'LESSON' } },
          },
        },
      },
      include: { modules: { include: { lessons: true } } },
    });
    course1Id = course1.id;
    lessonId = course1.modules[0].lessons[0].id;
    const course2 = await tx.course.create({
      data: { title: `دورة غير مملوكة ${unique}`, status: 'PUBLISHED' },
    });
    course2Id = course2.id;

    // Baseline entitlements: A owns course1, B owns course2.
    await grantCourseEntitlement(tx, {
      learnerProfileId: profileA.id,
      courseId: course1.id,
      source: 'ORDER',
      grantKey: `seat:fixture-a1:${unique}`,
      sourceSeatId: randomUUID(),
      expiresAt: new Date(Date.now() + 30 * day),
    });
    await grantCourseEntitlement(tx, {
      learnerProfileId: profileB.id,
      courseId: course2.id,
      source: 'ORDER',
      grantKey: `seat:fixture-b1:${unique}`,
      sourceSeatId: randomUUID(),
      expiresAt: new Date(Date.now() + 30 * day),
    });

    // A live session of course1 hosted by a regular school, already recorded.
    const liveSchool = await tx.school.create({
      data: { name: 'مدرسة البث', code: liveSchoolCode },
    });
    const instructor = await tx.user.create({
      data: {
        email: `ent-instructor-${unique}@test.local`,
        name: 'محاضر البث',
        passwordHash: await hashPassword('Password123!'),
        globalRole: 'NONE',
      },
    });
    const session = await tx.liveSession.create({
      data: {
        schoolId: liveSchool.id,
        courseId: course1.id,
        instructorId: instructor.id,
        deliverySource: 'SCHOOL',
        scheduledAt: new Date(Date.now() - 2 * day),
        startedAt: new Date(Date.now() - day),
        endedAt: new Date(Date.now() - 12 * 60 * 60 * 1000),
        status: 'ENDED',
        roomName: `room-ent-${unique}`,
        recordingKey: `live-recordings/ent-${unique}.mp4`,
      },
    });
    liveSessionId = session.id;

    // A student of the hosting school (existing visibility path) and a
    // student of an unrelated school (must stay invisible to playback).
    const liveStudent = await tx.user.create({
      data: {
        email: `ent-live-student-${unique}@test.local`,
        name: 'طالب مدرسة البث',
        passwordHash: await hashPassword(randomUUID()),
        globalRole: 'NONE',
      },
    });
    await tx.schoolMembership.create({
      data: {
        userId: liveStudent.id,
        schoolId: liveSchool.id,
        role: 'STUDENT',
        status: 'ACTIVE',
        studentCode: liveStudentCode,
      },
    });
    const otherSchool = await tx.school.create({
      data: { name: 'مدرسة أخرى', code: otherSchoolCode },
    });
    const otherStudent = await tx.user.create({
      data: {
        email: `ent-other-student-${unique}@test.local`,
        name: 'طالب مدرسة أخرى',
        passwordHash: await hashPassword(randomUUID()),
        globalRole: 'NONE',
      },
    });
    await tx.schoolMembership.create({
      data: {
        userId: otherStudent.id,
        schoolId: otherSchool.id,
        role: 'STUDENT',
        status: 'ACTIVE',
        studentCode: otherStudentCode,
      },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.courseEntitlement.deleteMany({
      where: { learnerProfileId: { in: [profileAId, profileBId] } },
    });
    await tx.learnerProfile.deleteMany({ where: { id: { in: [profileAId, profileBId] } } });
    const customers = await tx.directCustomer.findMany({
      where: { email: { in: [`ent-a-${unique}@test.local`, `ent-b-${unique}@test.local`] } },
      select: { id: true },
    });
    const customerIds = customers.map((customer) => customer.id);
    if (customerIds.length > 0) {
      await tx.auditLog.deleteMany({ where: { actorCustomerId: { in: customerIds } } });
      await tx.directCustomer.deleteMany({ where: { id: { in: customerIds } } });
    }
    // The live session (RESTRICT on instructor/course) must go before its
    // referencing rows; school deletes then cascade memberships.
    await tx.liveSession.deleteMany({ where: { id: liveSessionId } });
    await tx.school.deleteMany({ where: { code: { in: [liveSchoolCode, otherSchoolCode] } } });
    await tx.user.deleteMany({
      where: {
        OR: [
          { email: { startsWith: 'direct.', endsWith: '@direct.alif.internal' } },
          { email: { startsWith: `ent-${unique}` } },
          { email: { startsWith: `ent-instructor-${unique}` } },
        ],
      },
    });
    await tx.course.deleteMany({ where: { id: { in: [course1Id, course2Id] } } });
  });
  await prisma.$disconnect();
});

describe('individual entitlements & course access resolver (unified plan PR-2)', () => {
  it('resolver dispatch survives a cold process cache (review fix)', async () => {
    // A freshly started process — or any replica that never handled
    // profile selection — must still resolve the tenant. The lookup runs
    // under withSystem; an unscoped application-client query sees no school
    // through the RLS school_read policy and would cache null forever.
    __resetDirectSchoolCacheForTests();
    const resolved = await getDirectSchoolId();
    expect(resolved).toBe(directId);

    // And the dispatch immediately works with the cold cache restored.
    const profile = await withSystem((tx) =>
      tx.learnerProfile.findUniqueOrThrow({ where: { id: profileAId } }),
    );
    const access = await accessAs(profile.userId as string, course1Id);
    expect(access.allowed).toBe(true);
  });

  it('runtime predicate: startsAt <= now < expiresAt and not revoked', async () => {
    const profile = await withSystem((tx) =>
      tx.learnerProfile.findUniqueOrThrow({ where: { id: profileAId } }),
    );

    // Future grant: not yet active.
    const futureKey = `seat:future:${unique}`;
    const future = await withSystem((tx) =>
      grantCourseEntitlement(tx, {
        learnerProfileId: profile.id,
        courseId: course2Id,
        source: 'ORDER',
        grantKey: futureKey,
        startsAt: new Date(Date.now() + 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 30 * day),
      }),
    );
    const userId = profile.userId as string;
    let access = await accessAs(userId, course2Id);
    // B's own entitlement on course2 is irrelevant here; A's future grant
    // must NOT grant access.
    // (A has no active grant on course2 yet — the future one starts later.)
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe('NO_ENTITLEMENT');
    expect(future.startsAt.getTime()).toBeGreaterThan(Date.now());

    // Grant active from now: allowed.
    await withSystem(async (tx) => {
      await tx.courseEntitlement.update({
        where: { grantKey: futureKey },
        data: { startsAt: new Date() },
      });
    });
    access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(true);

    // Expired: denied.
    await withSystem(async (tx) => {
      await tx.courseEntitlement.update({
        where: { grantKey: futureKey },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
    });
    access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe('NO_ENTITLEMENT');

    // Revoked: denied even with a live window.
    const revokedKey = `seat:revoked:${unique}`;
    await withSystem(async (tx) => {
      const granted = await grantCourseEntitlement(tx, {
        learnerProfileId: profile.id,
        courseId: course2Id,
        source: 'ORDER',
        grantKey: revokedKey,
        expiresAt: new Date(Date.now() + 30 * day),
      });
      await revokeCourseEntitlement(tx, granted.id, 'اختبار');
    });
    access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe('NO_ENTITLEMENT');
  });

  it('grants are independent; targeted revocation spares siblings', async () => {
    const seatOne = randomUUID();
    const seatTwo = randomUUID();
    const rows = await withSystem(async (tx) => {
      const first = await grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course2Id,
        source: 'ORDER',
        grantKey: `seat:ind-1:${unique}`,
        sourceSeatId: seatOne,
        expiresAt: new Date(Date.now() + 30 * day),
      });
      const second = await grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course2Id,
        source: 'ORDER',
        grantKey: `seat:ind-2:${unique}`,
        sourceSeatId: seatTwo,
        expiresAt: new Date(Date.now() + 60 * day),
      });
      return { first, second };
    });
    expect(rows.first.id).not.toBe(rows.second.id);

    const profile = await withSystem((tx) =>
      tx.learnerProfile.findUniqueOrThrow({ where: { id: profileAId } }),
    );
    const userId = profile.userId as string;

    // Both grants authorize together.
    let access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(true);

    // Revoking the first order's grant leaves the second alive.
    const revokedCount = await withSystem((tx) =>
      revokeOrderEntitlements(tx, [seatOne], 'اختبار الاستهداف'),
    );
    expect(revokedCount).toBe(1);
    access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(true);
    const afterFirst = await withSystem((tx) =>
      tx.courseEntitlement.findUniqueOrThrow({ where: { grantKey: `seat:ind-1:${unique}` } }),
    );
    expect(afterFirst.status).toBe('REVOKED');
    expect(afterFirst.revocationReason).toBe('اختبار الاستهداف');

    // B's unrelated grant on the same course is untouched.
    const bGrant = await withSystem((tx) =>
      tx.courseEntitlement.findUniqueOrThrow({ where: { grantKey: `seat:fixture-b1:${unique}` } }),
    );
    expect(bGrant.revokedAt).toBeNull();

    // Revoking the last grant denies access.
    await withSystem((tx) => revokeOrderEntitlements(tx, [seatTwo], 'اختبار الاستهداف'));
    access = await accessAs(userId, course2Id);
    expect(access.allowed).toBe(false);
  });

  it('grant idempotency: the same grantKey never creates a second row', async () => {
    const grantKey = `seat:idem:${unique}`;
    const first = await withSystem((tx) =>
      grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course1Id,
        source: 'ORDER',
        grantKey,
        expiresAt: new Date(Date.now() + 30 * day),
      }),
    );
    const replay = await withSystem((tx) =>
      grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course1Id,
        source: 'ORDER',
        grantKey,
        expiresAt: new Date(Date.now() + 30 * day),
      }),
    );
    expect(replay.id).toBe(first.id);
    const count = await withSystem((tx) =>
      tx.courseEntitlement.count({ where: { grantKey } }),
    );
    expect(count).toBe(1);
  });

  it('discovery equals the entitled set; expiry flips access but preserves progress', async () => {
    const token = await learnerSession(`ent-a-${unique}@test.local`, profileAId);
    const auth = `Bearer ${token}`;

    // Exactly the entitled course appears; seat metering is hidden.
    const list = await request(app).get('/api/v1/library/courses').set('Authorization', auth);
    expect(list.status).toBe(200);
    const items = list.body.items as Array<{ id: string; title: string; totalStudents: number; schoolStudents: number }>;
    expect(items.map((item) => item.id)).toEqual([course1Id]);
    expect(items[0].totalStudents).toBe(0);
    expect(items[0].schoolStudents).toBe(0);

    // Unentitled course content is refused with the unified message.
    const denied = await request(app)
      .get(`/api/v1/library/courses/${course2Id}`)
      .set('Authorization', auth);
    expect(denied.status).toBe(403);
    expect(denied.body.error.message).toBe('لا توجد صلاحية فعّالة لهذه الدورة');

    // Entitled course content is fully readable.
    const content = await request(app)
      .get(`/api/v1/library/courses/${course1Id}`)
      .set('Authorization', auth);
    expect(content.status).toBe(200);
    expect(content.body.modules).toHaveLength(1);
    expect(content.body.learningProgress).toBeDefined();

    // Search never surfaces course content to learners (student role).
    const search = await request(app)
      .get('/api/v1/search')
      .query({ q: `المستحقين ${unique}` })
      .set('Authorization', auth);
    expect(search.status).toBe(200);
    expect(search.body.groups.courses).toEqual([]);

    // Learning history exists before expiry…
    const profile = await withSystem((tx) =>
      tx.learnerProfile.findUniqueOrThrow({ where: { id: profileAId } }),
    );
    const userId = profile.userId as string;
    await withSystem(async (tx) => {
      await tx.progress.create({
        data: {
          schoolId: directId,
          studentId: userId,
          courseId: course1Id,
          completedLessons: 1,
          totalLessons: 1,
          pct: 100,
        },
      });
      await tx.lessonCompletion.create({
        data: { schoolId: directId, studentId: userId, courseId: course1Id, lessonId },
      });
    });

    // …expiry only flips ACCESS; progress rows are preserved.
    await withSystem((tx) =>
      tx.courseEntitlement.updateMany({
        where: { learnerProfileId: profileAId, courseId: course1Id, revokedAt: null },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    const expiredList = await request(app).get('/api/v1/library/courses').set('Authorization', auth);
    expect(expiredList.status).toBe(200);
    expect(expiredList.body.items).toEqual([]);
    const expiredDetail = await request(app)
      .get(`/api/v1/library/courses/${course1Id}`)
      .set('Authorization', auth);
    expect(expiredDetail.status).toBe(403);

    const preserved = await withSystem(async (tx) => ({
      progress: await tx.progress.count({ where: { schoolId: directId, studentId: userId } }),
      completions: await tx.lessonCompletion.count({ where: { schoolId: directId, studentId: userId } }),
    }));
    expect(preserved.progress).toBe(1);
    expect(preserved.completions).toBe(1);
  });

  it('DB-level in-tenant isolation: learners see only their own rows', async () => {
    const tokenB = await learnerSession(`ent-b-${unique}@test.local`, profileBId);
    expect(tokenB).toBeTruthy();

    const [profileA, profileB] = await withSystem(async (tx) => [
      await tx.learnerProfile.findUniqueOrThrow({ where: { id: profileAId } }),
      await tx.learnerProfile.findUniqueOrThrow({ where: { id: profileBId } }),
    ]);
    const userIdA = profileA.userId as string;
    const userIdB = profileB.userId as string;

    // B's own history rows (platform context writes the fixtures).
    await withSystem(async (tx) => {
      await tx.progress.create({
        data: { schoolId: directId, studentId: userIdB, courseId: course2Id, pct: 10 },
      });
      await tx.attempt.create({
        data: { schoolId: directId, studentId: userIdB, answerIndex: 0, isCorrect: false, score: 0 },
      });
    });

    const ctxA = {
      userId: userIdA,
      schoolId: directId,
      schoolRole: 'STUDENT' as const,
      isDirect: true,
      isPlatform: false,
    };

    const seen = await withDb(ctxA, async (tx) => ({
      self: await tx.user.findUnique({ where: { id: userIdA } }),
      other: await tx.user.findUnique({ where: { id: userIdB } }),
      progress: await tx.progress.findMany({ where: { schoolId: directId } }),
      attempts: await tx.attempt.findMany({ where: { schoolId: directId } }),
      touched: await tx.progress.updateMany({
        where: { schoolId: directId, studentId: userIdB },
        data: { pct: 99 },
      }),
    }));
    expect(seen.self?.id).toBe(userIdA);
    expect(seen.other).toBeNull();
    expect(seen.progress.every((row) => row.studentId === userIdA)).toBe(true);
    expect(seen.attempts.every((row) => row.studentId === userIdA)).toBe(true);
    expect(seen.touched.count).toBe(0);

    // The same session keeps working through the API (own rows pass).
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${await learnerSession(`ent-a-${unique}@test.local`, profileAId)}`);
    expect(me.status).toBe(200);
  });

  it('playback authorizes through entitlements, not school visibility', async () => {
    // Re-grant A on course1 (the discovery test expired it): a fresh grant
    // re-enables access — the runtime model has no hidden state.
    await withSystem((tx) =>
      grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course1Id,
        source: 'ORDER',
        grantKey: `seat:re-grant:${unique}`,
        expiresAt: new Date(Date.now() + 30 * day),
      }),
    );
    const tokenA = await learnerSession(`ent-a-${unique}@test.local`, profileAId);

    // Entitled individual: authorized even though the session belongs to a
    // school tenant they have no membership in. With S3 read credentials the
    // response is a presigned RECORDING link; without any playback config it
    // degrades to an empty source — the authorization is what we assert.
    const entitled = await request(app)
      .get(`/api/v1/live/sessions/${liveSessionId}/playback`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(entitled.status).toBe(200);
    expect(entitled.body.kind).toBe('RECORDING');

    // Unentitled individual: the unified denial message.
    const tokenB = await learnerSession(`ent-b-${unique}@test.local`, profileBId);
    const unentitled = await request(app)
      .get(`/api/v1/live/sessions/${liveSessionId}/playback`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(unentitled.status).toBe(403);
    expect(unentitled.body.error.message).toBe('لا توجد صلاحية فعّالة لهذه الدورة');

    // School students keep their existing path: the hosting school's student
    // passes (visibility), an unrelated school's student stays invisible (404).
    const liveLogin = await request(app)
      .post('/api/v1/auth/student-login')
      .send({ code: liveStudentCode });
    expect(liveLogin.status).toBe(200);
    const livePlayback = await request(app)
      .get(`/api/v1/live/sessions/${liveSessionId}/playback`)
      .set('Authorization', `Bearer ${liveLogin.body.accessToken}`);
    expect(livePlayback.status).toBe(200);

    const otherLogin = await request(app)
      .post('/api/v1/auth/student-login')
      .send({ code: otherStudentCode });
    expect(otherLogin.status).toBe(200);
    const otherPlayback = await request(app)
      .get(`/api/v1/live/sessions/${liveSessionId}/playback`)
      .set('Authorization', `Bearer ${otherLogin.body.accessToken}`);
    expect(otherPlayback.status).toBe(404);
  });

  it('requires both explicit audience and an active entitlement to discover or join an individual live session', async () => {
    const entitled = await learnerSession(`ent-a-${unique}@test.local`, profileAId);
    const other = await learnerSession(`ent-b-${unique}@test.local`, profileBId);
    const base = '/api/v1/live/sessions';
    const detail = `${base}/${liveSessionId}`;
    const tokenPath = `${detail}/token`;
    const list = (token: string) => request(app).get(base).query({ courseId: course1Id }).set('Authorization', `Bearer ${token}`);
    const join = (token: string) => request(app).post(tokenPath).set('Authorization', `Bearer ${token}`).send({});
    await withSystem((tx) => tx.liveSession.update({
      where: { id: liveSessionId }, data: { status: 'LIVE', visibleToIndividuals: false },
    }));
    expect((await list(entitled)).body.total).toBe(0);
    await join(entitled).expect(404);
    await request(app).get(`${detail}/playback`).set('Authorization', `Bearer ${entitled}`).expect(404);

    await withSystem((tx) => tx.liveSession.update({
      where: { id: liveSessionId }, data: { visibleToIndividuals: true },
    }));
    expect((await list(entitled)).body.items).toEqual([expect.objectContaining({ id: liveSessionId })]);
    await request(app).get(detail).set('Authorization', `Bearer ${entitled}`).expect(200);
    await join(entitled).expect(200);
    expect((await list(other)).body.total).toBe(0);
    await join(other).expect(404);

    await withSystem((tx) => tx.courseEntitlement.updateMany({
      where: { learnerProfileId: profileAId, courseId: course1Id, revokedAt: null },
      data: { revokedAt: new Date() },
    }));
    expect((await list(entitled)).body.total).toBe(0);
    await join(entitled).expect(404);
  });

  it('profile lists entitled courses and only the live sessions open to individuals', async () => {
    await withSystem((tx) =>
      grantCourseEntitlement(tx, {
        learnerProfileId: profileAId,
        courseId: course1Id,
        source: 'ORDER',
        grantKey: `seat:profile:${unique}`,
        expiresAt: new Date(Date.now() + 30 * day),
      }),
    );
    const token = await learnerSession(`ent-a-${unique}@test.local`, profileAId);
    const profile = () =>
      request(app).get('/api/v1/profiles/me').set('Authorization', `Bearer ${token}`);

    const open = (visibleToIndividuals: boolean) =>
      withSystem((tx) =>
        tx.liveSession.update({ where: { id: liveSessionId }, data: { visibleToIndividuals } }),
      );
    await open(false);
    const hidden = await profile().expect(200);
    expect(hidden.body.courses.map((course: { courseId: string }) => course.courseId)).toEqual([course1Id]);
    expect(hidden.body.courses[0].access.allowed).toBe(true);
    expect(hidden.body.summary).toMatchObject({ assignedCourses: 1, accessibleCourses: 1 });
    // A school's own session stays private to that school.
    expect(hidden.body.liveSessions).toEqual([]);

    await open(true);
    try {
      const shown = await profile().expect(200);
      expect(shown.body.liveSessions.map((session: { id: string }) => session.id)).toEqual([liveSessionId]);
      expect(JSON.stringify(shown.body)).not.toContain('live-recordings/');
    } finally {
      await open(false);
    }
  });
});
