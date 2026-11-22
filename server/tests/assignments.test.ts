import { randomUUID } from 'node:crypto';
import { AssignmentTarget, MembershipRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import {
  createAssignment,
  deleteAssignment,
  getAssignmentSeatUsage,
} from '../src/modules/assignments/assignments.service.js';
import { createAssignmentSchema } from '../src/modules/assignments/assignments.schemas.js';
import { evaluateCourseAccess } from '../src/modules/billing/license-access.service.js';
import { createMember } from '../src/modules/members/members.service.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const platformCtx = { isPlatform: true };
const newStudentEmail = `seat-guard-${unique}@test.local`;

let schoolId: string;
let otherSchoolId: string;
let adminId: string;
let student1Id: string;
let student2Id: string;
let outsiderId: string;
let classAId: string;
let classBId: string;
let otherClassId: string;
let courseA: string;
let courseB: string;
let courseC: string;
let courseD: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const hash = await hashPassword(password);
    const admin = await tx.user.create({
      data: { email: `seat-admin-${unique}@test.local`, name: 'Seat Admin', passwordHash: hash },
    });
    const student1 = await tx.user.create({
      data: { email: `seat-s1-${unique}@test.local`, name: 'Seat Student 1', passwordHash: hash },
    });
    const student2 = await tx.user.create({
      data: { email: `seat-s2-${unique}@test.local`, name: 'Seat Student 2', passwordHash: hash },
    });
    const outsider = await tx.user.create({
      data: { email: `seat-out-${unique}@test.local`, name: 'Seat Outsider', passwordHash: hash },
    });
    adminId = admin.id;
    student1Id = student1.id;
    student2Id = student2.id;
    outsiderId = outsider.id;

    const school = await tx.school.create({ data: { name: 'Seat School', code: `ST${unique}` } });
    const otherSchool = await tx.school.create({
      data: { name: 'Other Seat School', code: `OT${unique}` },
    });
    schoolId = school.id;
    otherSchoolId = otherSchool.id;

    const classA = await tx.classGroup.create({ data: { schoolId, name: 'ألف' } });
    const classB = await tx.classGroup.create({ data: { schoolId, name: 'باء' } });
    const otherClass = await tx.classGroup.create({
      data: { schoolId: otherSchoolId, name: 'خارج' },
    });
    classAId = classA.id;
    classBId = classB.id;
    otherClassId = otherClass.id;

    await tx.schoolMembership.createMany({
      data: [
        { userId: adminId, schoolId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: student1Id, schoolId, classGroupId: classAId, role: MembershipRole.STUDENT },
        { userId: student2Id, schoolId, classGroupId: classBId, role: MembershipRole.STUDENT },
        {
          userId: outsiderId,
          schoolId: otherSchoolId,
          classGroupId: otherClassId,
          role: MembershipRole.STUDENT,
        },
      ],
    });

    const courses = await Promise.all(
      ['A', 'B', 'C', 'D'].map((suffix) =>
        tx.course.create({ data: { title: `Seat Course ${suffix} ${unique}`, status: 'PUBLISHED' } }),
      ),
    );
    [courseA, courseB, courseC, courseD] = courses.map((course) => course.id);

    await tx.license.createMany({
      data: [
        {
          schoolId,
          courseId: courseA,
          seats: 1,
          periodMonths: 1,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
        {
          schoolId,
          courseId: courseB,
          seats: 3,
          periodMonths: 1,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
        {
          schoolId,
          courseId: courseC,
          seats: 1,
          periodMonths: 1,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
        {
          schoolId,
          courseId: courseD,
          seats: 1,
          periodMonths: 1,
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ],
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({ where: { actorId: adminId } });
    await tx.assignment.deleteMany({ where: { schoolId } });
    await tx.license.deleteMany({ where: { schoolId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId: { in: [schoolId, otherSchoolId] } } });
    await tx.user.deleteMany({
      where: {
        email: {
          in: [
            `seat-admin-${unique}@test.local`,
            `seat-s1-${unique}@test.local`,
            `seat-s2-${unique}@test.local`,
            `seat-out-${unique}@test.local`,
            newStudentEmail,
          ],
        },
      },
    });
    await tx.classGroup.deleteMany({
      where: { schoolId: { in: [schoolId, otherSchoolId] } },
    });
    await tx.course.deleteMany({ where: { id: { in: [courseA, courseB, courseC, courseD] } } });
    await tx.school.deleteMany({ where: { id: { in: [schoolId, otherSchoolId] } } });
  });
  await prisma.$disconnect();
});

describe('license seat enforcement', () => {
  it('expands classes, deduplicates students, and rejects over-seat assignments', async () => {
    const classAssignment = await createAssignment(
      schoolId,
      { courseId: courseA, target: AssignmentTarget.CLASS, classGroupId: classAId },
      adminId,
    );
    const usage = await getAssignmentSeatUsage(schoolId, courseA, platformCtx);
    expect(usage).toMatchObject({ seats: 1, used: 1, remaining: 0 });

    await expect(
      createAssignment(
        schoolId,
        { courseId: courseA, target: AssignmentTarget.STUDENT, studentId: student2Id },
        adminId,
      ),
    ).rejects.toMatchObject({ status: 409 });

    await deleteAssignment(schoolId, classAssignment.id, adminId);
    const direct = await createAssignment(
      schoolId,
      { courseId: courseA, target: AssignmentTarget.STUDENT, studentId: student2Id },
      adminId,
    );
    expect(direct.studentId).toBe(student2Id);
    await deleteAssignment(schoolId, direct.id, adminId);
  });

  it('counts a student once across class and direct assignments and blocks over-capacity access', async () => {
    await createAssignment(
      schoolId,
      { courseId: courseB, target: AssignmentTarget.CLASS, classGroupId: classAId },
      adminId,
    );
    await createAssignment(
      schoolId,
      { courseId: courseB, target: AssignmentTarget.CLASS, classGroupId: classBId },
      adminId,
    );
    await createAssignment(
      schoolId,
      { courseId: courseB, target: AssignmentTarget.STUDENT, studentId: student1Id },
      adminId,
    );

    const usage = await getAssignmentSeatUsage(schoolId, courseB, platformCtx);
    expect(usage?.used).toBe(2);
    expect(usage?.remaining).toBe(1);

    await withSystem((tx) =>
      tx.license.updateMany({ where: { schoolId, courseId: courseB }, data: { seats: 1 } }),
    );
    const access = await withSystem((tx) =>
      evaluateCourseAccess(tx, {
        schoolId,
        courseId: courseB,
        userId: student1Id,
        schoolRole: MembershipRole.STUDENT,
      }),
    );
    expect(access.allowed).toBe(false);
    expect(access.reason).toBe('OVER_CAPACITY');

    await withSystem((tx) =>
      tx.license.updateMany({ where: { schoolId, courseId: courseB }, data: { seats: 3 } }),
    );
    await withSystem((tx) => tx.assignment.deleteMany({ where: { schoolId, courseId: courseB } }));
  });

  it('requires assignment for students and frees the seat on unassignment', async () => {
    const readAccess = (userId: string, schoolRole: MembershipRole) =>
      withSystem((tx) =>
        evaluateCourseAccess(tx, { schoolId, courseId: courseC, userId, schoolRole }),
      );

    const before = await readAccess(student1Id, MembershipRole.STUDENT);
    expect(before.reason).toBe('NOT_ASSIGNED');

    const assignment = await createAssignment(
      schoolId,
      { courseId: courseC, target: AssignmentTarget.STUDENT, studentId: student1Id },
      adminId,
    );
    const allowed = await readAccess(student1Id, MembershipRole.STUDENT);
    expect(allowed.allowed).toBe(true);
    expect(allowed).toMatchObject({ seats: 1, used: 1, remaining: 0, assigned: true });

    const adminAccess = await readAccess(adminId, MembershipRole.SCHOOL_ADMIN);
    expect(adminAccess.allowed).toBe(true);
    expect(adminAccess.assigned).toBe(false);

    await deleteAssignment(schoolId, assignment.id, adminId);
    const after = await readAccess(student1Id, MembershipRole.STUDENT);
    expect(after.reason).toBe('NOT_ASSIGNED');
  });

  it('rejects malformed targets, cross-school classes, non-members and inactive licenses', async () => {
    expect(() =>
      createAssignmentSchema.parse({
        courseId: courseA,
        target: AssignmentTarget.CLASS,
        studentId: student1Id,
      }),
    ).toThrow();
    expect(() =>
      createAssignmentSchema.parse({
        courseId: courseA,
        target: AssignmentTarget.STUDENT,
        classGroupId: classAId,
      }),
    ).toThrow();

    await expect(
      createAssignment(
        schoolId,
        { courseId: courseA, target: AssignmentTarget.CLASS, classGroupId: otherClassId },
        adminId,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createAssignment(
        schoolId,
        { courseId: courseA, target: AssignmentTarget.STUDENT, studentId: outsiderId },
        adminId,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createAssignment(
        schoolId,
        { courseId: courseD, target: AssignmentTarget.STUDENT, studentId: student1Id },
        adminId,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('blocks adding a student to an assigned class when seats are full', async () => {
    const assignment = await createAssignment(
      schoolId,
      { courseId: courseA, target: AssignmentTarget.CLASS, classGroupId: classAId },
      adminId,
    );
    await expect(
      createMember(
        schoolId,
        { email: newStudentEmail, name: 'Seat Guard', role: MembershipRole.STUDENT, classGroupId: classAId },
        adminId,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await deleteAssignment(schoolId, assignment.id, adminId);
  });
});
