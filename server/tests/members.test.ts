import { randomUUID } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';
import { generateStudentCode } from '../src/utils/student-code.js';
import { loginUser } from './auth-helpers.js';

const unique = randomUUID().slice(0, 8);
const app = createApp();
const password = 'Password123!';

const adminEmail = `mem-admin-${unique}@test.local`;
const teacherEmail = `mem-teacher-${unique}@test.local`;
const studentEmail = `mem-student-${unique}@test.local`;
const ownerEmail = `mem-owner-${unique}@test.local`;
const otherAdminEmail = `mem-other-admin-${unique}@test.local`;
const duplicateEmail = `mem-duplicate-${unique}@test.local`;
const renamedEmail = `mem-renamed-${unique}@test.local`;
const newStaffEmail = `mem-new-${unique}@test.local`;
const nextPassword = 'NewPassword123!';

let schoolId: string;
let otherSchoolId: string;
let targetMembershipId: string;
let studentMembershipId: string;
let targetUserId: string;
let userIds: string[] = [];

const login = (email: string, passwordValue = password) => loginUser(app, email, passwordValue);

beforeAll(async () => {
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const [admin, teacher, student, owner, otherAdmin, duplicate] = await Promise.all([
      tx.user.create({ data: { email: adminEmail, name: 'Member Admin', passwordHash: hash } }),
      tx.user.create({ data: { email: teacherEmail, name: 'Member Teacher', passwordHash: hash } }),
      tx.user.create({ data: { email: studentEmail, name: 'Member Student', passwordHash: hash } }),
      tx.user.create({
        data: {
          email: ownerEmail,
          name: 'Member Owner',
          passwordHash: hash,
          globalRole: 'PLATFORM_OWNER',
        },
      }),
      tx.user.create({
        data: { email: otherAdminEmail, name: 'Other Admin', passwordHash: hash },
      }),
      tx.user.create({ data: { email: duplicateEmail, name: 'Duplicate User', passwordHash: hash } }),
    ]);
    userIds = [admin.id, teacher.id, student.id, owner.id, otherAdmin.id, duplicate.id];
    targetUserId = teacher.id;

    const school = await tx.school.create({ data: { name: 'Member School', code: `MS${unique}` } });
    const otherSchool = await tx.school.create({
      data: { name: 'Other Member School', code: `MO${unique}` },
    });
    schoolId = school.id;
    otherSchoolId = otherSchool.id;

    await tx.schoolMembership.createMany({
      data: [
        { userId: admin.id, schoolId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: teacher.id, schoolId, role: MembershipRole.SCHOOL_TEACHER },
        {
          userId: student.id,
          schoolId,
          role: MembershipRole.STUDENT,
          studentCode: generateStudentCode(),
        },
        { userId: otherAdmin.id, schoolId: otherSchool.id, role: MembershipRole.SCHOOL_ADMIN },
      ],
    });
    const membership = await tx.schoolMembership.findFirstOrThrow({
      where: { userId: teacher.id, schoolId },
    });
    targetMembershipId = membership.id;
    studentMembershipId = (
      await tx.schoolMembership.findFirstOrThrow({
        where: { userId: student.id, schoolId },
      })
    ).id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolId, otherSchoolId] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await prisma.$disconnect();
});

describe('staff creation and profile editing', () => {
  it('creates a teacher with a generated password and no password hash in the response', async () => {
    const adminToken = await login(adminEmail);
    const res = await request(app)
      .post(`/api/v1/schools/${schoolId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: newStaffEmail, name: 'New Staff', role: MembershipRole.SCHOOL_TEACHER });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      role: MembershipRole.SCHOOL_TEACHER,
      user: { email: newStaffEmail },
    });
    expect(typeof res.body.generatedPassword).toBe('string');
    expect(res.body.generatedPassword.length).toBeGreaterThanOrEqual(8);
    expect(res.body).not.toHaveProperty('passwordHash');

    const created = await withSystem((tx) =>
      tx.user.findUniqueOrThrow({ where: { email: newStaffEmail }, select: { id: true } }),
    );
    userIds.push(created.id);
    expect((await login(newStaffEmail, res.body.generatedPassword as string)).length).toBeGreaterThan(0);
  });

  it('lets a school admin edit staff name, email and password and revokes old sessions', async () => {
    const adminToken = await login(adminEmail);
    const targetToken = await login(teacherEmail);

    const res = await request(app)
      .patch(`/api/v1/schools/${schoolId}/members/${targetMembershipId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Renamed Teacher', email: renamedEmail.toUpperCase(), password: nextPassword });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Renamed Teacher', email: renamedEmail });
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(res.body.sessionsEnded).toBeGreaterThanOrEqual(1);

    const after = await withSystem(async (tx) =>
      tx.schoolMembership.findUniqueOrThrow({
        where: { id: targetMembershipId },
        include: { user: true },
      }),
    );
    expect(after.role).toBe(MembershipRole.SCHOOL_TEACHER);
    expect(after.status).toBe('ACTIVE');
    expect(after.user.name).toBe('Renamed Teacher');
    expect(after.user.email).toBe(renamedEmail);

    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${targetToken}`)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/login').send({ email: teacherEmail, password })).status).toBe(401);
    expect((await login(renamedEmail, nextPassword)).length).toBeGreaterThan(0);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { action: 'MEMBER_UPDATED', targetId: targetMembershipId },
        orderBy: { createdAt: 'desc' },
      }),
    );
    expect(audit).toMatchObject({ actorId: await userIdFor(adminEmail), schoolId });
    expect(audit?.metadata).toMatchObject({ fields: ['name', 'email', 'password'] });
  });

  it('lets the owner edit a name without ending sessions', async () => {
    const ownerToken = await login(ownerEmail);
    const targetToken = await login(renamedEmail, nextPassword);

    const res = await request(app)
      .patch(`/api/v1/schools/${schoolId}/members/${targetMembershipId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Owner Renamed Teacher' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Owner Renamed Teacher');
    expect(res.body.sessionsEnded).toBe(0);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${targetToken}`)).status).toBe(200);
  });

  it('rejects teachers, students and admins from other schools', async () => {
    const cases: Array<[string, string]> = [
      [renamedEmail, nextPassword],
      [studentEmail, password],
      [otherAdminEmail, password],
    ];
    for (const [email, passwordValue] of cases) {
      const token = await login(email, passwordValue);
      const res = await request(app)
        .patch(`/api/v1/schools/${schoolId}/members/${targetMembershipId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Forbidden' });
      expect(res.status).toBe(403);
    }
  });

  it('rejects duplicate email, unknown fields, empty edits and unknown memberships', async () => {
    const adminToken = await login(adminEmail);
    const patch = (body: object, membershipId = targetMembershipId) =>
      request(app)
        .patch(`/api/v1/schools/${schoolId}/members/${membershipId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);

    expect((await patch({ email: duplicateEmail })).status).toBe(409);
    expect((await patch({ role: MembershipRole.SCHOOL_ADMIN })).status).toBe(400);
    expect((await patch({ status: 'INACTIVE' })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect((await patch({ name: 'Nobody' }, randomUUID())).status).toBe(404);
    expect((await patch({ name: 'Student Name' }, studentMembershipId)).status).toBe(400);

    const unchanged = await withSystem((tx) =>
      tx.user.findUniqueOrThrow({ where: { id: targetUserId }, select: { name: true, email: true } }),
    );
    expect(unchanged).toMatchObject({ name: 'Owner Renamed Teacher', email: renamedEmail });
  });
});

async function userIdFor(email: string): Promise<string> {
  return withSystem(async (tx) => (await tx.user.findUniqueOrThrow({ where: { email } })).id);
}

describe('accounts a school admin must not control', () => {
  const members = () => `/api/v1/schools/${schoolId}/members`;
  const attach = async (actorEmail: string, email: string) =>
    request(app)
      .post(members())
      .set('Authorization', `Bearer ${await login(actorEmail)}`)
      .send({ email, name: 'Attached', role: MembershipRole.SCHOOL_TEACHER });
  const edit = async (actorEmail: string, membershipId: string, body: object) =>
    request(app)
      .patch(`${members()}/${membershipId}`)
      .set('Authorization', `Bearer ${await login(actorEmail)}`)
      .send(body);
  const membershipIdFor = async (email: string) => {
    const userId = await userIdFor(email);
    return withSystem(async (tx) =>
      (await tx.schoolMembership.findFirstOrThrow({ where: { userId, schoolId } })).id,
    );
  };

  it('refuses to attach a platform account', async () => {
    const res = await attach(adminEmail, ownerEmail);
    expect(res.status).toBe(403);
    const ownerId = await userIdFor(ownerEmail);
    expect(
      await withSystem((tx) => tx.schoolMembership.count({ where: { userId: ownerId } })),
    ).toBe(0);
  });

  it('refuses to attach platform staff who hold only an assigned role', async () => {
    const email = `mem-finance-${unique}@test.local`;
    const user = await withSystem((tx) =>
      tx.user.create({
        data: {
          email,
          name: 'Finance Staff',
          passwordHash: 'unused',
          globalRoles: { create: { role: 'PLATFORM_FINANCE' } },
        },
      }),
    );
    userIds.push(user.id);
    expect((await attach(adminEmail, email)).status).toBe(403);
  });

  it('does not let a school admin change the sign-in of a platform account', async () => {
    expect((await attach(ownerEmail, ownerEmail)).status).toBe(201);
    const membershipId = await membershipIdFor(ownerEmail);

    expect((await edit(adminEmail, membershipId, { password: 'Hijacked123!' })).status).toBe(403);
    expect(
      (await edit(adminEmail, membershipId, { email: `hijack-${unique}@test.local` })).status,
    ).toBe(403);
    expect((await login(ownerEmail)).length).toBeGreaterThan(0);

    await withSystem((tx) => tx.schoolMembership.delete({ where: { id: membershipId } }));
  });

  it('does not let a school admin change the sign-in of another school\'s staff', async () => {
    expect((await attach(adminEmail, otherAdminEmail)).status).toBe(201);
    const membershipId = await membershipIdFor(otherAdminEmail);

    expect((await edit(adminEmail, membershipId, { password: 'Hijacked123!' })).status).toBe(403);
    expect(
      (await edit(adminEmail, membershipId, { email: `hijack-${unique}@test.local` })).status,
    ).toBe(403);
    expect((await login(otherAdminEmail)).length).toBeGreaterThan(0);

    // Editing forms send the current email with every save: that is not a change.
    const renamed = await edit(adminEmail, membershipId, {
      name: 'Shared Teacher',
      email: otherAdminEmail.toUpperCase(),
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Shared Teacher', email: otherAdminEmail, sessionsEnded: 0 });

    // The platform owner keeps the ability.
    expect((await edit(ownerEmail, membershipId, { password })).status).toBe(200);
  });
});

describe('class management', () => {
  const className = `صف الاختبار ${unique}`;
  const renamedClass = `صف معدل ${unique}`;

  it('creates, lists with counts, renames, searches and deletes an empty class', async () => {
    const adminToken = await login(adminEmail);
    const adminUserId = await userIdFor(adminEmail);

    const created = await request(app)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: className, grade: 'أول متوسط' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: className,
      grade: 'أول متوسط',
      studentCount: 0,
      assignmentCount: 0,
    });

    const duplicate = await request(app)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: className.toLowerCase() });
    expect(duplicate.status).toBe(409);

    const listed = await request(app)
      .get(`/api/v1/schools/${schoolId}/classes?q=${encodeURIComponent('معدل')}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listed.body.items).toEqual([]);

    const updated = await request(app)
      .patch(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: renamedClass, grade: null });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ name: renamedClass, grade: null });

    const searched = await request(app)
      .get(`/api/v1/schools/${schoolId}/classes?q=${encodeURIComponent('معدل')}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(searched.body.items.map((item: { id: string }) => item.id)).toEqual([created.body.id]);

    const audit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: {
          actorId: adminUserId,
          targetType: 'ClassGroup',
          targetId: created.body.id,
          action: 'CLASS_UPDATED',
        },
      }),
    );
    expect(audit).not.toBeNull();

    const removed = await request(app)
      .delete(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(removed.body).toEqual({ deleted: true });
  });

  it('blocks deletion when the class has students or assignments', async () => {
    const adminToken = await login(adminEmail);
    const created = await request(app)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `صف محجوز ${unique}` })
      .expect(201);

    await withSystem((tx) =>
      tx.schoolMembership.update({
        where: { id: studentMembershipId },
        data: { classGroupId: created.body.id },
      }),
    );

    const blocked = await request(app)
      .delete(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(blocked.body.error.message).toMatch(/لا يمكن حذف الصف/);

    const filtered = await request(app)
      .get(`/api/v1/schools/${schoolId}/members?classGroupId=${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(filtered.body.items.map((item: { id: string }) => item.id)).toEqual([
      studentMembershipId,
    ]);

    await withSystem(async (tx) => {
      await tx.schoolMembership.update({ where: { id: studentMembershipId }, data: { classGroupId: null } });
      await tx.classGroup.delete({ where: { id: created.body.id } });
    });
  });

  it('denies class writes to teachers and to admins of another school', async () => {
    const teacherToken = await login(renamedEmail, nextPassword);
    const otherToken = await login(otherAdminEmail);
    const createBody = { name: `صف ممنوع ${unique}` };

    expect(
      (
        await request(app)
          .post(`/api/v1/schools/${schoolId}/classes`)
          .set('Authorization', `Bearer ${teacherToken}`)
          .send(createBody)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/schools/${schoolId}/classes`)
          .set('Authorization', `Bearer ${otherToken}`)
          .send(createBody)
      ).status,
    ).toBe(403);

    const created = await request(app)
      .post(`/api/v1/schools/${schoolId}/classes`)
      .set('Authorization', `Bearer ${await login(adminEmail)}`)
      .send(createBody)
      .expect(201);
    expect(
      (
        await request(app)
          .patch(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
          .set('Authorization', `Bearer ${teacherToken}`)
          .send({ name: `تعديل ممنوع ${unique}` })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
          .set('Authorization', `Bearer ${otherToken}`)
      ).status,
    ).toBe(403);

    await request(app)
      .delete(`/api/v1/schools/${schoolId}/classes/${created.body.id}`)
      .set('Authorization', `Bearer ${await login(adminEmail)}`)
      .expect(200);
  });
});
