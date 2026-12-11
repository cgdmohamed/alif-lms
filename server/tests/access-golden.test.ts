import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import {
  courseAccessDenialMessage,
  evaluateCourseAccess,
} from '../src/modules/billing/license-access.service.js';
import { hashPassword } from '../src/utils/password.js';

/**
 * Golden decisions for the SCHOOL access path, pinned before the unified
 * Course Access Resolver lands in PR-2. The resolver must keep every one of
 * these byte-identical for school tenants; only the direct tenant will
 * dispatch to entitlements.
 */
const unique = randomUUID().slice(0, 8);
let schoolId: string;
let courseId: string;
let teacherId: string;
let studentId: string;
let secondStudentId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const school = await tx.school.create({ data: { name: 'مدرسة القياس', code: `GLD${unique}` } });
    schoolId = school.id;
    const course = await tx.course.create({ data: { title: 'دورة القياس الذهبي' } });
    courseId = course.id;
    const teacher = await tx.user.create({
      data: {
        email: `golden-teacher-${unique}@test.local`,
        name: 'معلم القياس',
        passwordHash: await hashPassword('Teacher123!'),
        globalRole: 'NONE',
      },
    });
    teacherId = teacher.id;
    await tx.schoolMembership.create({
      data: { userId: teacherId, schoolId, role: 'SCHOOL_TEACHER', status: 'ACTIVE' },
    });
    const student = await tx.user.create({
      data: {
        email: `golden-student-${unique}@test.local`,
        name: 'طالب القياس',
        passwordHash: await hashPassword('Student123!'),
        globalRole: 'NONE',
      },
    });
    studentId = student.id;
    const secondStudent = await tx.user.create({
      data: {
        email: `golden-second-${unique}@test.local`,
        name: 'طالب ثانٍ',
        passwordHash: await hashPassword('Student123!'),
        globalRole: 'NONE',
      },
    });
    secondStudentId = secondStudent.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: studentId, schoolId, role: 'STUDENT', status: 'ACTIVE' },
        { userId: secondStudentId, schoolId, role: 'STUDENT', status: 'ACTIVE' },
      ],
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.school.delete({ where: { id: schoolId } }); // cascades memberships/licenses/assignments
    await tx.course.delete({ where: { id: courseId } });
    await tx.user.deleteMany({
      where: { email: { startsWith: `golden-${unique}` } },
    });
  });
  await prisma.$disconnect();
});

describe('school course access golden decisions', () => {
  it('denies NO_LICENSE before any license exists', async () => {
    await withSystem(async (tx) => {
      const access = await evaluateCourseAccess(tx, {
        schoolId,
        courseId,
        userId: studentId,
        schoolRole: 'STUDENT',
      });
      expect(access.allowed).toBe(false);
      expect(access.reason).toBe('NO_LICENSE');
      expect(access.assigned).toBe(false);
    });
  });

  it('denies NOT_ASSIGNED with an active license but no assignment', async () => {
    await withSystem(async (tx) => {
      await tx.license.create({
        data: {
          schoolId,
          courseId,
          seats: 10,
          periodMonths: 3,
          status: 'ACTIVE',
          activatedAt: new Date(),
          expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        },
      });
      const access = await evaluateCourseAccess(tx, {
        schoolId,
        courseId,
        userId: studentId,
        schoolRole: 'STUDENT',
      });
      expect(access.allowed).toBe(false);
      expect(access.reason).toBe('NOT_ASSIGNED');
      expect(access.seats).toBe(10);
      expect(access.remaining).toBe(10);
    });
  });

  it('allows an assigned student and an unassigned teacher', async () => {
    await withSystem(async (tx) => {
      await tx.assignment.create({
        data: { schoolId, courseId, target: 'STUDENT', studentId },
      });
      const student = await evaluateCourseAccess(tx, {
        schoolId,
        courseId,
        userId: studentId,
        schoolRole: 'STUDENT',
      });
      expect(student.allowed).toBe(true);
      expect(student.assigned).toBe(true);

      const teacher = await evaluateCourseAccess(tx, {
        schoolId,
        courseId,
        userId: teacherId,
        schoolRole: 'TEACHER',
      });
      expect(teacher.allowed).toBe(true);
      expect(teacher.assigned).toBe(false);
    });
  });

  it('denies OVER_CAPACITY when assigned students exceed licensed seats', async () => {
    await withSystem(async (tx) => {
      await tx.assignment.create({
        data: { schoolId, courseId, target: 'STUDENT', studentId: secondStudentId },
      });
      await tx.license.updateMany({ where: { schoolId, courseId }, data: { seats: 1 } });
      const access = await evaluateCourseAccess(tx, {
        schoolId,
        courseId,
        userId: studentId,
        schoolRole: 'STUDENT',
      });
      expect(access.allowed).toBe(false);
      expect(access.reason).toBe('OVER_CAPACITY');
      expect(access.used).toBe(2);
      expect(access.seats).toBe(1);
    });
  });

  it('keeps the Arabic denial messages as the single source of copy', () => {
    expect(courseAccessDenialMessage('NO_LICENSE')).toBe('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
    expect(courseAccessDenialMessage('OVER_CAPACITY')).toBe('تم تجاوز عدد المقاعد المرخصة لهذه الدورة');
    expect(courseAccessDenialMessage('NOT_ASSIGNED')).toBe('لم يتم تعيينك لهذه الدورة');
    expect(courseAccessDenialMessage(undefined)).toBe('المدرسة لا تملك ترخيصاً فعّالاً لهذه الدورة');
  });
});
