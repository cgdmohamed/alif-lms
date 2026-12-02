import { randomUUID } from 'node:crypto';
import {
  ActivityResultStatus,
  AssignmentTarget,
  CourseRunStatus,
  CourseStatus,
  ExecutionMode,
  GlobalRole,
  InvoiceStatus,
  LessonKind,
  LessonType,
  LicenseStatus,
  LiveDeliverySource,
  LiveParticipantRole,
  LiveSessionStatus,
  MembershipRole,
  PaymentApprovalStatus,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';
import { summarizeReport } from '../src/modules/reports/reports.summary.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const emails = {
  owner: `report-owner-${unique}@test.local`,
  operations: `report-ops-${unique}@test.local`,
  finance: `report-finance-${unique}@test.local`,
  adminA: `report-admin-a-${unique}@test.local`,
  adminB: `report-admin-b-${unique}@test.local`,
  teacher: `report-teacher-${unique}@test.local`,
  studentA: `report-student-a-${unique}@test.local`,
  studentB: `report-student-b-${unique}@test.local`,
  studentC: `report-student-c-${unique}@test.local`,
};

let ownerId: string;
let operationsId: string;
let financeId: string;
let adminAId: string;
let studentAId: string;
let studentBId: string;
let schoolA: string;
let schoolB: string;
let classA: string;
let classB: string;
let courseId: string;
let ownerToken: string;
let operationsToken: string;
let financeToken: string;
let adminAToken: string;
let teacherToken: string;
const allUserIds: string[] = [];

const answerSecret = `answer-secret-${unique}`;
const definitionSecret = `definition-secret-${unique}`;
const groupSecret = `group-secret-${unique}`;
const recordingSecret = `recording-secret-${unique}`;
const roomSecret = `room-secret-${unique}`;
const answerSnapshotSecret = `answer-snapshot-secret-${unique}`;
const activityConfigSecret = `activity-config-secret-${unique}`;
const activityDateOnly = '2026-01-15';
const activityCompletedAt = new Date('2026-01-15T12:00:00.000Z');

async function auditRowsFor(actorId: string) {
  return withSystem((tx) =>
    tx.auditLog.findMany({ where: { actorId }, orderBy: { createdAt: 'desc' } }),
  );
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  const users = await withSystem(async (tx) =>
    Promise.all([
      tx.user.create({
        data: {
          email: emails.owner,
          name: `Report Owner ${unique}`,
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_OWNER,
          globalRoles: { create: [{ role: GlobalRole.PLATFORM_OWNER }] },
        },
      }),
      tx.user.create({
        data: {
          email: emails.operations,
          name: `Report Ops ${unique}`,
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_OPERATIONS,
          globalRoles: { create: [{ role: GlobalRole.PLATFORM_OPERATIONS }] },
        },
      }),
      tx.user.create({
        data: {
          email: emails.finance,
          name: `Report Finance ${unique}`,
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_FINANCE,
          globalRoles: { create: [{ role: GlobalRole.PLATFORM_FINANCE }] },
        },
      }),
      tx.user.create({ data: { email: emails.adminA, name: `Report Admin A ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.adminB, name: `Report Admin B ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.teacher, name: `Report Teacher ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.studentA, name: `Report Student A ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.studentB, name: `Report Student B ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.studentC, name: `Report Student C ${unique}`, passwordHash: hash } }),
    ]),
  );
  allUserIds.push(...users.map((user) => user.id));
  const [owner, operations, finance, adminA, adminB, teacher, studentA, studentB, studentC] = users;
  ownerId = owner.id;
  operationsId = operations.id;
  financeId = finance.id;
  adminAId = adminA.id;
  studentAId = studentA.id;
  studentBId = studentB.id;

  const [a, b] = await withSystem(async (tx) =>
    Promise.all([
      tx.school.create({ data: { name: `Report A ${unique}`, code: `RA${unique}` } }),
      tx.school.create({ data: { name: `Report B ${unique}`, code: `RB${unique}` } }),
    ]),
  );
  schoolA = a.id;
  schoolB = b.id;

  const [firstClass, secondClass] = await withSystem(async (tx) =>
    Promise.all([
      tx.classGroup.create({ data: { schoolId: schoolA, name: `Report Class A ${unique}`, grade: '1' } }),
      tx.classGroup.create({ data: { schoolId: schoolB, name: `Report Class B ${unique}`, grade: '2' } }),
    ]),
  );
  classA = firstClass.id;
  classB = secondClass.id;

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: adminA.id, schoolId: schoolA, role: MembershipRole.SCHOOL_ADMIN },
        { userId: adminB.id, schoolId: schoolB, role: MembershipRole.SCHOOL_ADMIN },
        { userId: teacher.id, schoolId: schoolA, role: MembershipRole.SCHOOL_TEACHER },
        { userId: studentA.id, schoolId: schoolA, role: MembershipRole.STUDENT, classGroupId: classA },
        { userId: studentB.id, schoolId: schoolB, role: MembershipRole.STUDENT, classGroupId: classB },
        { userId: studentC.id, schoolId: schoolA, role: MembershipRole.STUDENT },
      ],
    }),
  );

  const course = await withSystem((tx) =>
    tx.course.create({
      data: { title: `Report Course ${unique}`, status: CourseStatus.PUBLISHED },
    }),
  );
  courseId = course.id;
  const module = await withSystem((tx) =>
    tx.module.create({ data: { courseId: course.id, title: `Report Module ${unique}` } }),
  );
  const [lesson, secondLesson] = await withSystem(async (tx) =>
    Promise.all([
      tx.lesson.create({
        data: {
          moduleId: module.id,
          title: `Report Activity ${unique}`,
          type: LessonType.VIDEO,
          kind: LessonKind.ACTIVITY,
          activityConfig: { title: `Public ${unique}` },
          answerSpec: { correct: answerSecret },
        },
      }),
      tx.lesson.create({
        data: {
          moduleId: module.id,
          title: `Report Activity Two ${unique}`,
          type: LessonType.VIDEO,
          kind: LessonKind.ACTIVITY,
          activityConfig: { title: `Public Two ${unique}` },
          answerSpec: { correct: answerSecret },
        },
      }),
    ]),
  );

  const [runA, runB, runC] = await withSystem(async (tx) =>
    Promise.all([
      tx.courseRun.create({
        data: {
          schoolId: schoolA,
          courseId: course.id,
          name: `Report Run A ${unique}`,
          period: '2026-1',
          status: CourseRunStatus.ACTIVE,
          leadInstructorId: teacher.id,
        },
      }),
      tx.courseRun.create({
        data: {
          schoolId: schoolB,
          courseId: course.id,
          name: `Report Run B ${unique}`,
          status: CourseRunStatus.ACTIVE,
          leadInstructorId: teacher.id,
        },
      }),
      tx.courseRun.create({
        data: {
          schoolId: schoolA,
          courseId: course.id,
          name: `Report Stale Run ${unique}`,
          status: CourseRunStatus.ACTIVE,
          leadInstructorId: teacher.id,
        },
      }),
    ]),
  );

  await withSystem((tx) =>
    tx.courseRunMember.createMany({
      data: [
        { schoolId: schoolA, courseRunId: runA.id, studentId: studentA.id, sourceClassGroupId: classA },
        { schoolId: schoolB, courseRunId: runB.id, studentId: studentB.id, sourceClassGroupId: classB },
        { schoolId: schoolA, courseRunId: runC.id, studentId: studentC.id, sourceClassGroupId: null },
      ],
    }),
  );
  // A later class move must not rewrite the frozen training-group provenance.
  await withSystem((tx) =>
    tx.schoolMembership.updateMany({
      where: { userId: studentA.id, schoolId: schoolA },
      data: { classGroupId: null },
    }),
  );

  await withSystem((tx) =>
    tx.progress.createMany({
      data: [
        { schoolId: schoolA, studentId: studentA.id, courseId: course.id, courseRunId: runA.id, completedLessons: 2, totalLessons: 4, pct: 50 },
        { schoolId: schoolB, studentId: studentB.id, courseId: course.id, courseRunId: runB.id, completedLessons: 1, totalLessons: 4, pct: 25 },
      ],
    }),
  );

  const [sessionA, sessionB] = await withSystem(async (tx) =>
    Promise.all([
      tx.liveSession.create({
        data: {
          schoolId: schoolA,
          courseId: course.id,
          courseRunId: runA.id,
          instructorId: teacher.id,
          deliverySource: LiveDeliverySource.PLATFORM,
          scheduledAt: new Date(),
          status: LiveSessionStatus.ENDED,
          roomName: roomSecret,
          recordingKey: recordingSecret,
          visibleSchoolIds: [],
        },
      }),
      tx.liveSession.create({
        data: {
          schoolId: schoolB,
          courseId: course.id,
          courseRunId: runB.id,
          instructorId: teacher.id,
          deliverySource: LiveDeliverySource.PLATFORM,
          scheduledAt: new Date(),
          status: LiveSessionStatus.ENDED,
          roomName: `other-room-${unique}`,
          visibleSchoolIds: [],
        },
      }),
    ]),
  );

  await withSystem((tx) =>
    tx.liveAttendance.createMany({
      data: [
        { schoolId: schoolA, sessionId: sessionA.id, courseRunId: runA.id, userId: studentA.id, role: LiveParticipantRole.LEARNER },
        { schoolId: schoolB, sessionId: sessionB.id, courseRunId: runB.id, userId: studentB.id, role: LiveParticipantRole.LEARNER },
      ],
    }),
  );

  await withSystem((tx) =>
    tx.attemptRun.createMany({
      data: [
        {
          schoolId: schoolA,
          studentId: studentA.id,
          courseId: course.id,
          lessonId: lesson.id,
          liveSessionId: sessionA.id,
          courseRunId: runA.id,
          mode: ExecutionMode.QUIZ,
          contextKey: `context-a-${unique}`,
          idempotencyKey: `idem-a-${unique}`,
          definitionSnapshot: {
            schemaVersion: 1,
            lessonId: lesson.id,
            kind: 'QUIZ',
            config: { secret: definitionSecret, options: ['a', 'b'] },
          },
          answerSpecSnapshot: { correct: answerSecret },
          answerSnapshot: { secret: answerSnapshotSecret },
          groupContext: { secret: groupSecret },
          score: 80,
          maxScore: 100,
          scorePercent: 80,
          resultStatus: ActivityResultStatus.GRADED,
          completedAt: activityCompletedAt,
        },
        {
          schoolId: schoolA,
          studentId: studentA.id,
          courseId: course.id,
          lessonId: secondLesson.id,
          liveSessionId: sessionA.id,
          courseRunId: runA.id,
          mode: ExecutionMode.QUIZ,
          contextKey: `context-a2-${unique}`,
          idempotencyKey: `idem-a2-${unique}`,
          definitionSnapshot: {
            schemaVersion: 1,
            lessonId: secondLesson.id,
            kind: 'QUIZ',
            config: { secret: activityConfigSecret },
          },
          answerSpecSnapshot: { correct: `other-answer-a2-${unique}` },
          score: 40,
          maxScore: 100,
          scorePercent: 40,
          resultStatus: ActivityResultStatus.GRADED,
          completedAt: activityCompletedAt,
        },
        {
          schoolId: schoolB,
          studentId: studentB.id,
          courseId: course.id,
          lessonId: lesson.id,
          liveSessionId: sessionB.id,
          courseRunId: runB.id,
          mode: ExecutionMode.QUIZ,
          contextKey: `context-b-${unique}`,
          idempotencyKey: `idem-b-${unique}`,
          definitionSnapshot: {
            title: `Other ${unique}`,
            kind: 'QUIZ',
            questions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }],
          },
          answerSpecSnapshot: { correct: `other-answer-${unique}` },
          scorePercent: 60,
          resultStatus: ActivityResultStatus.GRADED,
          completedAt: activityCompletedAt,
        },
      ],
    }),
  );

  const [invoiceA, invoiceB] = await withSystem(async (tx) =>
    Promise.all([
      tx.invoice.create({
        data: {
          schoolId: schoolA,
          number: `REP-${unique}-A`,
          status: InvoiceStatus.PARTIAL,
          subtotalHalalas: 100_000,
          vatAmountHalalas: 15_000,
          totalHalalas: 115_000,
          paidAmountHalalas: 50_000,
          bankAccountRef: `bank-a-${unique}`,
          paymentReference: `pay-a-${unique}`,
          issuedAt: new Date(),
          dueAt: new Date(Date.now() + 7 * 86_400_000),
        },
      }),
      tx.invoice.create({
        data: {
          schoolId: schoolB,
          number: `REP-${unique}-B`,
          status: InvoiceStatus.PARTIAL,
          subtotalHalalas: 50_000,
          vatAmountHalalas: 7_500,
          totalHalalas: 57_500,
          bankAccountRef: `bank-b-${unique}`,
          paymentReference: `pay-b-${unique}`,
          issuedAt: new Date(),
        },
      }),
    ]),
  );

  await withSystem((tx) =>
    tx.installment.create({
      data: {
        schoolId: schoolA,
        invoiceId: invoiceA.id,
        amountHalalas: 50_000,
        receivedAt: new Date(),
        approvalStatus: PaymentApprovalStatus.APPROVED,
      },
    }),
  );

  await withSystem((tx) =>
    tx.license.createMany({
      data: [
        {
          schoolId: schoolA,
          courseId: course.id,
          invoiceId: invoiceA.id,
          seats: 10,
          status: LicenseStatus.ACTIVE,
          activatedAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
        },
        {
          schoolId: schoolB,
          courseId: course.id,
          invoiceId: invoiceB.id,
          seats: 5,
          status: LicenseStatus.ACTIVE,
          activatedAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
        },
      ],
    }),
  );

  // Seat usage comes from assignments, not from frozen run membership.
  await withSystem((tx) =>
    tx.assignment.createMany({
      data: [
        {
          schoolId: schoolA,
          courseId: course.id,
          target: AssignmentTarget.STUDENT,
          studentId: studentA.id,
        },
        {
          schoolId: schoolB,
          courseId: course.id,
          target: AssignmentTarget.CLASS,
          classGroupId: classB,
        },
      ],
    }),
  );

  [ownerToken, operationsToken, financeToken, adminAToken, , teacherToken] = await Promise.all([
    loginUser(app, emails.owner, password),
    loginUser(app, emails.operations, password),
    loginUser(app, emails.finance, password),
    loginUser(app, emails.adminA, password),
    loginUser(app, emails.adminB, password),
    loginUser(app, emails.teacher, password),
  ]);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: allUserIds } } });
    await tx.attemptRun.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.assignment.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.liveAttendance.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.liveSession.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.progress.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.courseRunMember.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.courseRun.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.license.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.installment.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.invoice.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.classGroup.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolA, schoolB] } } });
    await tx.lesson.deleteMany({
      where: {
        title: { in: [`Report Activity ${unique}`, `Report Activity Two ${unique}`] },
      },
    });
    await tx.module.deleteMany({ where: { title: `Report Module ${unique}` } });
    await tx.course.deleteMany({ where: { title: `Report Course ${unique}` } });
    await tx.user.deleteMany({ where: { id: { in: allUserIds } } });
  });
  await prisma.$disconnect();
});

describe('R49–R59 — read-only reporting', () => {
  it('serves all ten report kinds with Arabic column metadata', async () => {
    const kinds = [
      'students',
      'schools',
      'classes',
      'courses',
      'instructors',
      'sessions',
      'activities',
      'groups',
      'financial',
      'licensing',
    ];
    for (const kind of kinds) {
      const res = await request(app)
        .get(`/api/v1/reports/${kind}?schoolId=${schoolA}&pageSize=100`)
        .set(auth(ownerToken))
        .expect(200);
      expect(res.body.kind).toBe(kind);
      expect(res.body.columns.length).toBeGreaterThan(0);
      expect(res.body.columns[0].label).toMatch(/[\u0600-\u06FF]/);
    }
    await request(app).get('/api/v1/reports/unknown').set(auth(ownerToken)).expect(400);
  });

  it('summarizes complete filtered datasets independently of table pagination', async () => {
    const kinds = ['students', 'schools', 'classes', 'courses', 'instructors', 'sessions', 'activities', 'groups', 'financial', 'licensing'];
    for (const kind of kinds) {
      const res = await request(app)
        .get(`/api/v1/reports/${kind}/summary?schoolId=${schoolA}&pageSize=1`)
        .set(auth(ownerToken))
        .expect(200);
      expect(res.body.kind).toBe(kind);
      expect(res.body.total).toBeGreaterThanOrEqual(0);
      expect(res.body.metrics.length).toBeGreaterThan(0);
      expect(res.body.series).toHaveLength(2);
      for (const series of res.body.series) {
        expect(series.items.every((item: { value: number }) => Number.isFinite(item.value) && item.value >= 0)).toBe(true);
      }
      expect(JSON.stringify(res.body)).not.toContain(answerSecret);
      expect(JSON.stringify(res.body)).not.toContain(recordingSecret);
    }

    const table = await request(app)
      .get('/api/v1/reports/financial?pageSize=1')
      .set(auth(ownerToken))
      .expect(200);
    expect(table.body.items).toHaveLength(1);
    expect(table.body.total).toBeGreaterThan(1);
    const complete = await request(app)
      .get('/api/v1/reports/financial?pageSize=100')
      .set(auth(ownerToken))
      .expect(200);
    expect(complete.body.items).toHaveLength(table.body.total);
    const effective = complete.body.items.filter((row: { status: string }) => row.status !== 'مسودة' && row.status !== 'ملغية');
    const totalFor = (key: string) => Math.round(effective.reduce((sum: number, row: Record<string, number>) => sum + row[key], 0) * 100) / 100;
    const financial = await request(app)
      .get('/api/v1/reports/financial/summary?pageSize=1')
      .set(auth(ownerToken))
      .expect(200);
    expect(financial.body.total).toBe(table.body.total);
    expect(financial.body.metrics.find((item: { key: string }) => item.key === 'invoiced').value).toBe(totalFor('totalSar'));
    expect(financial.body.metrics.find((item: { key: string }) => item.key === 'paid').value).toBe(totalFor('paidSar'));
    expect(financial.body.metrics.find((item: { key: string }) => item.key === 'balance').value).toBe(totalFor('balanceSar'));

    const students = await request(app)
      .get(`/api/v1/reports/students/summary?schoolId=${schoolA}&pageSize=1`)
      .set(auth(ownerToken))
      .expect(200);
    expect(students.body.metrics.find((item: { key: string }) => item.key === 'averageProgress').value).toBe(50);
    expect(students.body.metrics.find((item: { key: string }) => item.key === 'completedLessons').value).toBe(2);
  });

  it('excludes draft and void amounts from financial summaries but retains their status counts', () => {
    const summary = summarizeReport('financial', [
      { status: 'مدفوعة', totalSar: 100, paidSar: 60, balanceSar: 40, discountSar: 0 },
      { status: 'ملغية', totalSar: 900, paidSar: 500, balanceSar: 400, discountSar: 90 },
      { status: 'مسودة', totalSar: 700, paidSar: 0, balanceSar: 700, discountSar: 70 },
    ], 3);
    expect(summary.metrics.find((item) => item.key === 'invoiced')?.value).toBe(100);
    expect(summary.metrics.find((item) => item.key === 'paid')?.value).toBe(60);
    expect(summary.metrics.find((item) => item.key === 'balance')?.value).toBe(40);
    expect(summary.metrics.find((item) => item.key === 'discounts')?.value).toBe(0);
    expect(summary.metrics.find((item) => item.key === 'invoices')?.value).toBe(3);
    expect(summary.series.find((series) => series.key === 'status')?.items).toHaveLength(3);
  });

  it('enforces report summary roles and date filters', async () => {
    const admin = await request(app)
      .get('/api/v1/reports/students/summary')
      .set(auth(adminAToken))
      .expect(200);
    expect(admin.body.total).toBe(1);
    await request(app)
      .get(`/api/v1/reports/students/summary?schoolId=${schoolB}`)
      .set(auth(adminAToken))
      .expect(403);
    await request(app).get('/api/v1/reports/financial/summary').set(auth(teacherToken)).expect(403);
    await request(app).get('/api/v1/reports/financial/summary').set(auth(operationsToken)).expect(400);
    await request(app)
      .get(`/api/v1/reports/financial/summary?schoolId=${schoolA}`)
      .set(auth(operationsToken))
      .expect(200);
    await request(app).get('/api/v1/reports/students/summary').expect(401);

    const future = new Date(Date.now() + 86_400_000).toISOString();
    const none = await request(app)
      .get(`/api/v1/reports/students/summary?schoolId=${schoolA}&from=${encodeURIComponent(future)}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(none.body.total).toBe(0);
    expect(none.body.metrics.every((item: { value: number }) => item.value === 0)).toBe(true);
  });

  it('scopes school staff and requires a tenant from platform management', async () => {
    const admin = await request(app)
      .get('/api/v1/reports/students?pageSize=100')
      .set(auth(adminAToken))
      .expect(200);
    expect(admin.body.items).toHaveLength(1);
    expect(admin.body.items[0].studentName).toContain(`Report Student A ${unique}`);

    await request(app)
      .get(`/api/v1/reports/students?schoolId=${schoolB}`)
      .set(auth(adminAToken))
      .expect(403);
    await request(app).get('/api/v1/reports/students').expect(401);
    await request(app).get('/api/v1/reports/schools').set(auth(teacherToken)).expect(403);
    await request(app).get('/api/v1/reports/financial').set(auth(operationsToken)).expect(400);
    await request(app)
      .get(`/api/v1/reports/financial?schoolId=${schoolA}`)
      .set(auth(operationsToken))
      .expect(200);
    await request(app).get('/api/v1/reports/financial').set(auth(financeToken)).expect(400);
    const finance = await request(app)
      .get(`/api/v1/reports/financial?schoolId=${schoolA}`)
      .set(auth(financeToken))
      .expect(200);
    expect(finance.body.items).toHaveLength(1);
  });

  it('applies date filters without crossing tenants', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const none = await request(app)
      .get(`/api/v1/reports/students?schoolId=${schoolA}&from=${encodeURIComponent(future)}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(none.body.items).toHaveLength(0);

    const scoped = await request(app)
      .get(`/api/v1/reports/students?schoolId=${schoolB}&pageSize=100`)
      .set(auth(ownerToken))
      .expect(200);
    expect(scoped.body.items).toHaveLength(1);
    expect(scoped.body.items[0].studentName).toContain(`Report Student B ${unique}`);
  });

  it('uses frozen class provenance for classes and training groups', async () => {
    const classes = await request(app)
      .get(`/api/v1/reports/classes?schoolId=${schoolA}&classGroupId=${classA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(classes.body.items).toHaveLength(1);
    expect(classes.body.items[0].className).toContain(`Report Class A ${unique}`);
    expect(classes.body.items[0].runLearners).toBe(1);
    expect(classes.body.items[0].gradedAttempts).toBe(2);
    expect(classes.body.items[0].averageScorePct).toBe(60);

    const groups = await request(app)
      .get(`/api/v1/reports/groups?schoolId=${schoolA}&classGroupId=${classA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(groups.body.items).toHaveLength(1);
    expect(groups.body.items[0].members).toBe(1);
    expect(groups.body.items[0].classDerived).toBe(1);
    expect(groups.body.items[0].direct).toBe(0);
  });

  it('exposes frozen snapshot metadata only, never answers or storage keys', async () => {
    const activities = await request(app)
      .get(`/api/v1/reports/activities?schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(activities.body.items).toHaveLength(2);
    expect(activities.body.items.every((row: { activityTitle: string }) => row.activityTitle === 'نشاط محفوظ')).toBe(true);
    const activityJson = JSON.stringify(activities.body);
    expect(activityJson).not.toContain(answerSecret);
    expect(activityJson).not.toContain(definitionSecret);
    expect(activityJson).not.toContain(activityConfigSecret);
    expect(activityJson).not.toContain(groupSecret);
    expect(activityJson).not.toContain(answerSnapshotSecret);

    // Legacy snapshots with a top-level question list still expose its count.
    const other = await request(app)
      .get(`/api/v1/reports/activities?schoolId=${schoolB}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(other.body.items).toHaveLength(1);
    expect(other.body.items[0].activityTitle).toContain(`Other ${unique}`);
    expect(other.body.items[0].questionCount).toBe(3);

    const sessions = await request(app)
      .get(`/api/v1/reports/sessions?schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(sessions.body.items).toHaveLength(1);
    expect(sessions.body.items[0].hasRecording).toBe(true);
    const sessionJson = JSON.stringify(sessions.body);
    expect(sessionJson).not.toContain(recordingSecret);
    expect(sessionJson).not.toContain(roomSecret);
  });

  it('separates real activity snapshots by lesson and includes the full date-only end day', async () => {
    const sameDay = await request(app)
      .get(`/api/v1/reports/activities?schoolId=${schoolA}&from=${activityDateOnly}&to=${activityDateOnly}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(sameDay.body.items).toHaveLength(2);
    expect(
      sameDay.body.items
        .map((row: { averageScorePct: number }) => row.averageScorePct)
        .sort((a: number, b: number) => a - b),
    ).toEqual([40, 80]);

    const exactMidnight = await request(app)
      .get(
        `/api/v1/reports/activities?schoolId=${schoolA}&from=${activityDateOnly}&to=${encodeURIComponent('2026-01-15T00:00:00.000Z')}`,
      )
      .set(auth(ownerToken))
      .expect(200);
    expect(exactMidnight.body.items).toHaveLength(0);

    const endOfDay = await request(app)
      .get(
        `/api/v1/reports/activities?schoolId=${schoolA}&to=${encodeURIComponent('2026-01-15T23:59:59.999Z')}`,
      )
      .set(auth(ownerToken))
      .expect(200);
    expect(endOfDay.body.items).toHaveLength(2);
  });

  it('reports money in SAR and license seat counts without leaking secrets', async () => {
    const financial = await request(app)
      .get(`/api/v1/reports/financial?schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(financial.body.items).toHaveLength(1);
    expect(financial.body.items[0].totalSar).toBe(1150);
    expect(financial.body.items[0].paidSar).toBe(500);
    expect(financial.body.items[0].balanceSar).toBe(650);
    expect(financial.body.items[0].approvedInstallments).toBe(1);

    const licensing = await request(app)
      .get(`/api/v1/reports/licensing?schoolId=${schoolA}&courseId=${courseId}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(licensing.body.items).toHaveLength(1);
    expect(licensing.body.items[0].seats).toBe(10);
    expect(licensing.body.items[0].assignedSeats).toBe(1);
    expect(JSON.stringify(licensing.body)).not.toContain(`bank-a-${unique}`);
  });

  it('counts effective assigned seats per school and course, not frozen run members', async () => {
    const all = await request(app)
      .get(`/api/v1/reports/licensing?courseId=${courseId}&pageSize=100`)
      .set(auth(ownerToken))
      .expect(200);
    expect(all.body.items).toHaveLength(2);
    for (const row of all.body.items) {
      expect(row.assignedSeats).toBe(1);
    }

    const scoped = await request(app)
      .get(`/api/v1/reports/licensing?schoolId=${schoolB}&courseId=${courseId}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(scoped.body.items).toHaveLength(1);
    expect(scoped.body.items[0].assignedSeats).toBe(1);
  });

  it('exports CSV with a BOM, Arabic headers, matching filters and an audit row', async () => {
    const res = await request(app)
      .get(`/api/v1/reports/students.csv?schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    expect(res.text).toContain('الطالب');
    expect(res.text).toContain(`Report Student A ${unique}`);
    expect(res.text).not.toContain(`Report Student B ${unique}`);
    expect(res.text).not.toContain(answerSecret);
    expect(
      (await auditRowsFor(ownerId)).some(
        (row) =>
          row.action === 'ADMIN_EXPORTED' &&
          row.targetType === 'Report' &&
          JSON.stringify(row.metadata).includes('"kind":"students"'),
      ),
    ).toBe(true);
    await request(app).get('/api/v1/reports/students.csv').expect(401);
  });
});
