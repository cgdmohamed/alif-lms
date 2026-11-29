import { randomUUID } from 'node:crypto';
import { GlobalRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const emails = {
  owner: `ops-owner-${unique}@test.local`,
  operations: `ops-staff-${unique}@test.local`,
  adminA: `ops-admin-a-${unique}@test.local`,
  adminB: `ops-admin-b-${unique}@test.local`,
  teacher: `ops-teacher-${unique}@test.local`,
  student: `ops-student-${unique}@test.local`,
};

let schoolA: string;
let schoolB: string;
let classId: string;
let ownerId: string;
let operationsId: string;
let adminAId: string;
let teacherId: string;
let studentId: string;
let ownerToken: string;
let operationsToken: string;
let adminAToken: string;
let adminBToken: string;
let teacherToken: string;

async function auditRowsFor(actorId: string) {
  return withSystem((tx) =>
    tx.auditLog.findMany({ where: { actorId }, orderBy: { createdAt: 'desc' } }),
  );
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  const users = await withSystem(async (tx) => {
    const [owner, operations, adminA, adminB, teacher, student] = await Promise.all([
      tx.user.create({
        data: {
          email: emails.owner,
          name: `Ops Owner ${unique}`,
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_OWNER,
          globalRoles: { create: [{ role: GlobalRole.PLATFORM_OWNER }] },
        },
      }),
      tx.user.create({
        data: {
          email: emails.operations,
          name: `Ops Staff ${unique}`,
          passwordHash: hash,
          globalRole: GlobalRole.PLATFORM_OPERATIONS,
          globalRoles: { create: [{ role: GlobalRole.PLATFORM_OPERATIONS }] },
        },
      }),
      tx.user.create({ data: { email: emails.adminA, name: `Admin A ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.adminB, name: `Admin B ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.teacher, name: `Teacher ${unique}`, passwordHash: hash } }),
      tx.user.create({ data: { email: emails.student, name: `Student ${unique}`, passwordHash: hash } }),
    ]);
    return [owner, operations, adminA, adminB, teacher, student] as const;
  });
  [ownerId, operationsId, adminAId, , teacherId, studentId] = users.map((user) => user.id);
  const adminBId = users[3].id;

  const [first, second] = await withSystem(async (tx) =>
    Promise.all([
      tx.school.create({ data: { name: `Ops A ${unique}`, code: `OA${unique}` } }),
      tx.school.create({ data: { name: `Ops B ${unique}`, code: `OB${unique}` } }),
    ]),
  );
  schoolA = first.id;
  schoolB = second.id;
  classId = (
    await withSystem((tx) =>
      tx.classGroup.create({ data: { schoolId: schoolA, name: `Ops Class ${unique}` } }),
    )
  ).id;

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolA, role: 'SCHOOL_ADMIN' },
        { userId: adminBId, schoolId: schoolB, role: 'SCHOOL_ADMIN' },
        { userId: teacherId, schoolId: schoolA, role: 'SCHOOL_TEACHER' },
        { userId: studentId, schoolId: schoolA, role: 'STUDENT', classGroupId: classId },
      ],
    }),
  );

  // A safe fixture with deliberately sensitive metadata to verify redaction.
  await withSystem((tx) =>
    tx.auditLog.create({
      data: {
        actorId: ownerId,
        schoolId: schoolA,
        action: 'AUDIT_FIXTURE',
        targetType: 'School',
        targetId: schoolA,
        metadata: {
          reason: 'فحص',
          count: 2,
          token: 'super-secret',
          passwordHash: 'hash-secret',
          nested: { secret: true },
        },
      },
    }),
  );
  await withSystem((tx) =>
    tx.auditLog.create({
      data: {
        actorId: adminAId,
        schoolId: schoolB,
        action: 'AUDIT_OTHER_SCHOOL',
        targetType: 'School',
        targetId: schoolB,
        metadata: {},
      },
    }),
  );

  [ownerToken, operationsToken, adminAToken, adminBToken, teacherToken] = await Promise.all([
    loginUser(app, emails.owner, password),
    loginUser(app, emails.operations, password),
    loginUser(app, emails.adminA, password),
    loginUser(app, emails.adminB, password),
    loginUser(app, emails.teacher, password),
  ]);
});

afterAll(async () => {
  const userIds = [ownerId, operationsId, adminAId, teacherId, studentId];
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.classGroup.deleteMany({ where: { schoolId: { in: [schoolA, schoolB] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolA, schoolB] } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

describe('R46 — audit log interface', () => {
  it('lets the owner search across tenants with all filters', async () => {
    const params = new URLSearchParams({
      action: 'AUDIT_FIXTURE',
      actorId: ownerId,
      targetType: 'School',
      targetId: schoolA,
      schoolId: schoolA,
      from: new Date(Date.now() - 86_400_000).toISOString(),
      to: new Date(Date.now() + 86_400_000).toISOString(),
      pageSize: '100',
    });
    const res = await request(app)
      .get(`/api/v1/audit?${params.toString()}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].action).toBe('AUDIT_FIXTURE');
    expect(res.body.items[0].actorName).toContain('Ops Owner');
  });

  it('redacts sensitive metadata and keeps only allowlisted scalars', async () => {
    const res = await request(app)
      .get(`/api/v1/audit?action=AUDIT_FIXTURE&schoolId=${schoolA}`)
      .set(auth(ownerToken))
      .expect(200);
    expect(res.body.items[0].metadata).toEqual({ reason: 'فحص', count: 2 });
    expect(JSON.stringify(res.body.items[0])).not.toContain('super-secret');
    expect(JSON.stringify(res.body.items[0])).not.toContain('hash-secret');
  });

  it('scopes school admins to their own school and rejects a foreign schoolId', async () => {
    const own = await request(app)
      .get('/api/v1/audit?pageSize=100')
      .set(auth(adminAToken))
      .expect(200);
    expect(own.body.items.length).toBeGreaterThan(0);
    expect(own.body.items.every((row: { schoolId: string | null }) => row.schoolId === schoolA)).toBe(true);

    await request(app)
      .get(`/api/v1/audit?schoolId=${schoolB}`)
      .set(auth(adminAToken))
      .expect(403);
  });

  it('rejects teachers and anonymous readers', async () => {
    await request(app).get('/api/v1/audit').expect(401);
    await request(app).get('/api/v1/audit').set(auth(teacherToken)).expect(403);
  });
});

describe('R47 — operational monitoring', () => {
  it('returns the real database readiness probe', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok' });
    expect(res.body.timestamp).toBeTruthy();
  });

  it('reports degraded without echoing the database error', async () => {
    const spy = vi
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('connection string with password') as never);
    const res = await request(app).get('/health').expect(503);
    expect(res.body).toEqual({
      status: 'degraded',
      db: 'unavailable',
      timestamp: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain('password');
    spy.mockRestore();
  });

  it('exposes only counts and the configured interval to the owner', async () => {
    const res = await request(app).get('/api/v1/monitoring').set(auth(ownerToken)).expect(200);
    expect(res.body.scheduler.intervalMs).toBeGreaterThan(0);
    expect(res.body.scheduler.announcements).toHaveProperty('SENDING');
    expect(res.body.scheduler).toHaveProperty('staleSending');
    expect(res.body.scheduler).toHaveProperty('outboxPending');
    expect(res.body.recovery).toHaveProperty('expiredLicenses');
    expect(JSON.stringify(res.body)).not.toContain('SECRET');
  });

  it('denies non-owners', async () => {
    await request(app).get('/api/v1/monitoring').expect(401);
    await request(app).get('/api/v1/monitoring').set(auth(operationsToken)).expect(403);
    await request(app).get('/api/v1/monitoring').set(auth(adminAToken)).expect(403);
  });
});

describe('R48 — administrative CSV exports', () => {
  it('exports staff with Arabic headers and applies the search filter', async () => {
    const res = await request(app)
      .get(`/api/v1/exports/staff.csv?q=${encodeURIComponent(emails.operations)}`)
      .set(auth(operationsToken))
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    expect(res.text).toContain('البريد الإلكتروني');
    expect(res.text).toContain(emails.operations);
    expect(res.text).not.toContain(emails.adminA);
    expect((await auditRowsFor(operationsId)).some((row) => row.action === 'ADMIN_EXPORTED')).toBe(true);
  });

  it('requires STAFF_READ for the staff export', async () => {
    await request(app).get('/api/v1/exports/staff.csv').expect(401);
    await request(app).get('/api/v1/exports/staff.csv').set(auth(adminAToken)).expect(403);
  });

  it('exports schools with SCHOOL_MANAGE and records the audit row', async () => {
    const res = await request(app)
      .get('/api/v1/exports/schools.csv')
      .set(auth(ownerToken))
      .expect(200);
    expect(res.text).toContain('عدد الأعضاء');
    expect(res.text).toContain(`OA${unique}`);
    expect((await auditRowsFor(ownerId)).some((row) => row.action === 'ADMIN_EXPORTED')).toBe(true);
    await request(app)
      .get('/api/v1/exports/schools.csv')
      .set(auth(adminAToken))
      .expect(403);
  });

  it('exports school members with role/class filters and no student login codes', async () => {
    const res = await request(app)
      .get(`/api/v1/exports/schools/${schoolA}/members.csv?role=STUDENT&classGroupId=${classId}`)
      .set(auth(adminAToken))
      .expect(200);
    expect(res.text).toContain('الصف');
    expect(res.text).toContain(emails.student);
    expect(res.text).not.toContain(emails.teacher);
    // Login codes are credentials and must never appear in an export.
    expect(res.text).not.toContain('studentCode');
    expect(res.text).not.toContain('رمز الدخول');
  });

  it('exports classes with the same search filter as the list', async () => {
    const res = await request(app)
      .get(`/api/v1/exports/schools/${schoolA}/classes.csv?q=${encodeURIComponent(`Ops Class ${unique}`)}`)
      .set(auth(adminAToken))
      .expect(200);
    expect(res.text).toContain('عدد الطلاب');
    expect(res.text).toContain(`Ops Class ${unique}`);
    expect((await auditRowsFor(adminAId)).filter((row) => row.action === 'ADMIN_EXPORTED').length).toBeGreaterThanOrEqual(2);
  });

  it('enforces tenant isolation and auth on school-scoped exports', async () => {
    await request(app).get(`/api/v1/exports/schools/${schoolA}/members.csv`).expect(401);
    await request(app)
      .get(`/api/v1/exports/schools/${schoolB}/members.csv`)
      .set(auth(adminAToken))
      .expect(403);
    await request(app)
      .get(`/api/v1/exports/schools/${schoolB}/classes.csv`)
      .set(auth(adminAToken))
      .expect(403);
  });
});
