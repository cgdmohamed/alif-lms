import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  GlobalRole,
  MembershipRole,
  MembershipStatus,
  SchoolStatus,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { permissionsForRoles } from '../src/utils/permissions.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const createdUserIds: string[] = [];
const createdSchoolIds: string[] = [];

const ownerEmail = `pr2-owner-${unique}@test.local`;
const operationsEmail = `pr2-operations-${unique}@test.local`;
const contentEmail = `pr2-content-${unique}@test.local`;
const adminEmail = `pr2-admin-${unique}@test.local`;
const teacherEmail = `pr2-teacher-${unique}@test.local`;
const staffEmail = `pr2-staff-${unique}@test.local`;
const studentEmail = `pr2-student-${unique}@test.local`;
const studentCode = `ALF-${unique.slice(0, 4).toUpperCase()}-${unique.slice(4, 8).toUpperCase()}`;

let schoolId: string;
let adminMembershipId: string;
let staffMembershipId: string;

async function createActor(email: string, name: string, roles: GlobalRole[]) {
  const id = await withSystem(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: { id: true },
    });
    return user.id;
  });
  createdUserIds.push(id);
  return id;
}

async function createMembership(
  userId: string,
  targetSchoolId: string,
  role: MembershipRole,
  code?: string,
) {
  const membership = await withSystem((tx) =>
    tx.schoolMembership.create({
      data: { userId, schoolId: targetSchoolId, role, studentCode: code },
      select: { id: true },
    }),
  );
  return membership.id;
}

async function login(email: string) {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

beforeAll(async () => {
  await createActor(ownerEmail, 'PR2 Owner', [GlobalRole.PLATFORM_OWNER]);
  await createActor(operationsEmail, 'PR2 Operations', [GlobalRole.PLATFORM_OPERATIONS]);
  await createActor(contentEmail, 'PR2 Content', [GlobalRole.PLATFORM_CONTENT_MANAGER]);
  await createActor(adminEmail, 'PR2 School Admin', [GlobalRole.NONE]);
  await createActor(teacherEmail, 'PR2 Teacher', [GlobalRole.NONE]);
  await createActor(staffEmail, 'PR2 Staff', [GlobalRole.NONE]);
  await createActor(studentEmail, 'PR2 Student', [GlobalRole.NONE]);

  const ownerToken = await login(ownerEmail);
  const created = await request(api)
    .post('/api/v1/schools')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      name: `PR2 School ${unique}`,
      code: `P2${unique.toUpperCase()}`,
      contactName: 'أحمد',
      contactPhone: '+966 50 123 4567',
      contactEmail: `contact-${unique}@test.local`,
    });
  expect(created.status).toBe(201);
  schoolId = created.body.id as string;
  createdSchoolIds.push(schoolId);

  const adminId = createdUserIds[3] as string;
  const teacherId = createdUserIds[4] as string;
  const staffId = createdUserIds[5] as string;
  const studentId = createdUserIds[6] as string;
  adminMembershipId = await createMembership(adminId, schoolId, MembershipRole.SCHOOL_ADMIN);
  await createMembership(teacherId, schoolId, MembershipRole.SCHOOL_TEACHER);
  staffMembershipId = await createMembership(staffId, schoolId, MembershipRole.SCHOOL_TEACHER);
  await createMembership(studentId, schoolId, MembershipRole.STUDENT, studentCode);
  await withSystem((tx) =>
    tx.school.update({
      where: { id: schoolId },
      data: { primaryAdminMembershipId: adminMembershipId },
    }),
  );
});

afterAll(async () => {
  const documents = await withSystem((tx) =>
    tx.schoolDocument.findMany({
      where: { schoolId: { in: createdSchoolIds } },
      select: { fileKey: true },
    }),
  );
  for (const document of documents) {
    await unlink(path.join(mediaDirPath, document.fileKey)).catch(() => undefined);
  }
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
    await tx.school.deleteMany({ where: { id: { in: createdSchoolIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-2 school lifecycle and details', () => {
  it('grants SCHOOL_MANAGE only to owner/operations and exposes contact fields in school 360', async () => {
    expect(permissionsForRoles([GlobalRole.PLATFORM_OWNER])).toContain('SCHOOL_MANAGE');
    expect(permissionsForRoles([GlobalRole.PLATFORM_OPERATIONS])).toContain('SCHOOL_MANAGE');
    expect(permissionsForRoles([GlobalRole.PLATFORM_CONTENT_MANAGER])).not.toContain(
      'SCHOOL_MANAGE',
    );

    const operationsToken = await login(operationsEmail);
    const me = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(me.body.permissions).toContain('SCHOOL_MANAGE');

    const adminToken = await login(adminEmail);
    const updated = await request(api)
      .patch(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contactName: 'محمد', contactPhone: '+966 55 111 2222', contactEmail: '' });
    expect(updated.status).toBe(200);
    expect(updated.body.contactName).toBe('محمد');
    expect(updated.body.contactEmail).toBeNull();

    const invalid = await request(api)
      .patch(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contactEmail: 'not-an-email' });
    expect(invalid.status).toBe(400);

    const profile = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.school.contactName).toBe('محمد');
    expect(profile.body.school.contactPhone).toBe('+966 55 111 2222');
    expect(profile.body.school.primaryAdminMembershipId).toBe(adminMembershipId);
    expect(
      profile.body.members.find(
        (member: { membershipId: string }) => member.membershipId === adminMembershipId,
      )?.isPrimary,
    ).toBe(true);

    const opsList = await request(api)
      .get('/api/v1/schools?page=1&pageSize=100')
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(opsList.status).toBe(200);
    expect(opsList.body.items.some((item: { id: string }) => item.id === schoolId)).toBe(true);

    const opsProfile = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(opsProfile.status).toBe(200);
    expect(opsProfile.body.school.contactName).toBe('محمد');

    const opsDetail = await request(api)
      .get(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(opsDetail.status).toBe(200);
    expect(opsDetail.body.id).toBe(schoolId);
  });

  it('suspends and reactivates with audited history, blocking writes while inactive', async () => {
    const operationsToken = await login(operationsEmail);
    const contentToken = await login(contentEmail);
    const adminToken = await login(adminEmail);

    const denied = await request(api)
      .patch(`/api/v1/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${contentToken}`)
      .send({ status: SchoolStatus.SUSPENDED, reason: 'مراجعة' });
    expect(denied.status).toBe(403);

    const suspended = await request(api)
      .patch(`/api/v1/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ status: SchoolStatus.SUSPENDED, reason: 'مراجعة دورية' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe(SchoolStatus.SUSPENDED);

    const blocked = await request(api)
      .patch(`/api/v1/schools/${schoolId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contactName: 'ممنوع' });
    expect(blocked.status).toBe(403);

    const readable = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(readable.status).toBe(200);
    expect(
      readable.body.activity.some((item: { action: string }) => item.action === 'SCHOOL_STATUS_CHANGED'),
    ).toBe(true);

    const reactivated = await request(api)
      .patch(`/api/v1/schools/${schoolId}/status`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ status: SchoolStatus.ACTIVE, reason: 'انتهت المراجعة' });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.status).toBe(SchoolStatus.ACTIVE);

    const ownerToken = await login(ownerEmail);
    const closed = await request(api)
      .post('/api/v1/schools')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `PR2 Closed ${unique}`, code: `P2C${unique.toUpperCase()}` });
    expect(closed.status).toBe(201);
    const closedId = closed.body.id as string;
    createdSchoolIds.push(closedId);
    const close = await request(api)
      .patch(`/api/v1/schools/${closedId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: SchoolStatus.CLOSED, reason: 'إغلاق نهائي' });
    expect(close.status).toBe(200);
    const reopen = await request(api)
      .patch(`/api/v1/schools/${closedId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: SchoolStatus.ACTIVE, reason: 'محاولة إعادة فتح' });
    expect(reopen.status).toBe(409);
  });

  it('stores school documents with metadata-only responses and authenticated download', async () => {
    const ownerToken = await login(ownerEmail);
    const uploaded = await request(api)
      .post(`/api/v1/schools/${schoolId}/documents`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('%PDF-1.4\nPR2 policy\n'), {
        filename: 'policy.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.fileName).toBe('policy.pdf');
    expect(uploaded.body.fileKey).toBeUndefined();
    const documentId = uploaded.body.id as string;

    const stored = await withSystem((tx) =>
      tx.schoolDocument.findUnique({ where: { id: documentId }, select: { fileKey: true } }),
    );
    expect(stored?.fileKey).toBeTruthy();

    const listed = await request(api)
      .get(`/api/v1/schools/${schoolId}/documents`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toContain(stored?.fileKey as string);

    const downloaded = await request(api)
      .get(`/api/v1/schools/${schoolId}/documents/${documentId}/file`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .buffer(true);
    expect(downloaded.status).toBe(200);
    expect((downloaded.body as Buffer).toString('utf8')).toContain('PR2 policy');
    expect(downloaded.headers['content-disposition']).toContain('policy.pdf');

    const removed = await request(api)
      .delete(`/api/v1/schools/${schoolId}/documents/${documentId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(removed.status).toBe(200);
    expect(await withSystem((tx) => tx.schoolDocument.count({ where: { id: documentId } }))).toBe(0);
  });

  it('keeps internal notes append-only and administrative-staff-only', async () => {
    const adminToken = await login(adminEmail);
    const operationsToken = await login(operationsEmail);
    const teacherToken = await login(teacherEmail);
    const created = await request(api)
      .post(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: 'ملاحظة داخلية للإدارة فقط' });
    expect(created.status).toBe(201);
    expect(created.body.authorName).toBe('PR2 School Admin');

    const listed = await request(api)
      .get(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].body).toBe('ملاحظة داخلية للإدارة فقط');

    // A platform author without school membership must not break the school 360.
    const platformNote = await request(api)
      .post(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ body: 'ملاحظة من عمليات المنصة' });
    expect(platformNote.status).toBe(201);
    expect(platformNote.body.authorName).toBe('PR2 Operations');

    const adminProfile = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminProfile.status).toBe(200);
    const platformEntry = adminProfile.body.internalNotes.find(
      (note: { id: string }) => note.id === platformNote.body.id,
    );
    expect(platformEntry?.authorId).toBe(createdUserIds[1]);
    expect(platformEntry?.authorName).toBe('PR2 Operations');

    const teacherDenied = await request(api)
      .get(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherDenied.status).toBe(403);
    const teacherWriteDenied = await request(api)
      .post(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ body: 'محاولة معلمة' });
    expect(teacherWriteDenied.status).toBe(403);

    const studentLogin = await request(api)
      .post('/api/v1/auth/student-login')
      .send({ code: studentCode });
    expect(studentLogin.status).toBe(200);
    const studentDenied = await request(api)
      .get(`/api/v1/schools/${schoolId}/notes`)
      .set('Authorization', `Bearer ${studentLogin.body.accessToken as string}`);
    expect(studentDenied.status).toBe(403);

    const updateAttempt = await request(api)
      .patch(`/api/v1/schools/${schoolId}/notes/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: 'تعديل' });
    expect(updateAttempt.status).toBe(404);
  });

  it('lists replacement candidates for operations and the school admin, not teachers', async () => {
    const operationsToken = await login(operationsEmail);
    const adminToken = await login(adminEmail);
    const teacherToken = await login(teacherEmail);

    const operationsCandidates = await request(api)
      .get(`/api/v1/schools/${schoolId}/admin/candidates`)
      .set('Authorization', `Bearer ${operationsToken}`);
    expect(operationsCandidates.status).toBe(200);
    const operationIds = operationsCandidates.body.map((member: { id: string }) => member.id);
    expect(operationIds).toContain(staffMembershipId);
    expect(operationIds).not.toContain(adminMembershipId);

    const adminCandidates = await request(api)
      .get(`/api/v1/schools/${schoolId}/admin/candidates`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminCandidates.status).toBe(200);

    const teacherDenied = await request(api)
      .get(`/api/v1/schools/${schoolId}/admin/candidates`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherDenied.status).toBe(403);
  });

  it('replaces the primary admin atomically and revokes the outgoing session', async () => {
    const operationsToken = await login(operationsEmail);
    const oldAdminToken = await login(adminEmail);
    expect((await request(api).get('/api/v1/auth/me').set('Authorization', `Bearer ${oldAdminToken}`)).status).toBe(200);

    const replaced = await request(api)
      .post(`/api/v1/schools/${schoolId}/admin/replace`)
      .set('Authorization', `Bearer ${operationsToken}`)
      .send({ membershipId: staffMembershipId });
    expect(replaced.status).toBe(200);
    expect(replaced.body.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect(replaced.body.primaryAdminMembershipId).toBe(staffMembershipId);

    const stale = await request(api)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAdminToken}`);
    expect(stale.status).toBe(401);

    const [oldMembership, newMembership, school] = await withSystem(async (tx) =>
      Promise.all([
        tx.schoolMembership.findUnique({ where: { id: adminMembershipId } }),
        tx.schoolMembership.findUnique({ where: { id: staffMembershipId } }),
        tx.school.findUnique({ where: { id: schoolId } }),
      ]),
    );
    expect(oldMembership?.status).toBe(MembershipStatus.INACTIVE);
    expect(newMembership?.role).toBe(MembershipRole.SCHOOL_ADMIN);
    expect(school?.primaryAdminMembershipId).toBe(staffMembershipId);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          schoolId,
          action: 'SCHOOL_ADMIN_REPLACED',
          metadata: { path: ['toMembershipId'], equals: staffMembershipId },
        },
      }),
    );
    expect(audit).not.toBeNull();

    const staffToken = await login(staffEmail);
    const profile = await request(api)
      .get(`/api/v1/schools/${schoolId}/profiles/school`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(profile.status).toBe(200);
    expect(
      profile.body.members.find(
        (member: { membershipId: string }) => member.membershipId === staffMembershipId,
      )?.isPrimary,
    ).toBe(true);
  });
});
