import { randomBytes } from 'node:crypto';
import { MembershipRole } from '@prisma/client';
import { withDb, withSystem, type DbContext } from '../../db.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { hashPassword } from '../../utils/password.js';
import { writeAudit } from '../../utils/audit.js';
import { assertClassSeatCapacity } from '../billing/license-access.service.js';
import type { CreateClassInput, CreateMemberInput, ImportStudentsInput } from './members.schemas.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';

function generatedPassword(): string {
  return randomBytes(9).toString('base64url');
}

export async function createMember(
  schoolId: string,
  input: CreateMemberInput,
  actorId: string,
) {
  return withSystem(async (tx) => {
    const email = input.email.toLowerCase();
    const existingUser = await tx.user.findUnique({ where: { email } });
    if (existingUser) {
      const existingMembership = await tx.schoolMembership.findUnique({
        where: { userId_schoolId: { userId: existingUser.id, schoolId } },
      });
      if (existingMembership) throw conflict('هذا المستخدم عضو في المدرسة بالفعل');
    }

    const password = input.password ?? generatedPassword();
    const user =
      existingUser ??
      (await tx.user.create({
        data: {
          email,
          name: input.name,
          passwordHash: await hashPassword(password),
        },
      }));

    if (input.classGroupId) {
      const classGroup = await tx.classGroup.findFirst({
        where: { id: input.classGroupId, schoolId },
        select: { id: true },
      });
      if (!classGroup) throw badRequest('الصف غير موجود في هذه المدرسة');
      if (input.role === MembershipRole.STUDENT) {
        await assertClassSeatCapacity(tx, schoolId, input.classGroupId, [user.id]);
      }
    }

    const membership = await tx.schoolMembership.create({
      data: {
        userId: user.id,
        schoolId,
        role: input.role,
        classGroupId: input.classGroupId,
      },
      include: { user: { select: { id: true, email: true, name: true } } },
    });

    await writeAudit(tx, {
      actorId,
      action: 'MEMBER_CREATED',
      targetType: 'SchoolMembership',
      targetId: membership.id,
      schoolId,
      metadata: { role: input.role },
    });

    return { ...membership, generatedPassword: input.password ? undefined : password };
  });
}

export function listMembers(
  schoolId: string,
  ctx: DbContext,
  role: MembershipRole | undefined,
  paging: Pagination,
) {
  return withDb(ctx, async (tx) => {
    const where = { schoolId, ...(role ? { role } : {}) };
    const [rows, total] = await Promise.all([
      tx.schoolMembership.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true } },
          classGroup: { select: { id: true, name: true } },
        },
      }),
      tx.schoolMembership.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function createClass(schoolId: string, input: CreateClassInput) {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({ where: { id: schoolId } });
    if (!school) throw notFound('المدرسة غير موجودة');
    return tx.classGroup.create({
      data: { schoolId, name: input.name, grade: input.grade },
    });
  });
}

export function listClasses(schoolId: string, ctx: DbContext, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    const [rows, total] = await Promise.all([
      tx.classGroup.findMany({
        where: { schoolId },
        ...pageSkipTake(paging),
        orderBy: { name: 'asc' },
      }),
      tx.classGroup.count({ where: { schoolId } }),
    ]);
    return paginate(rows, total, paging);
  });
}

export async function importStudents(
  schoolId: string,
  input: ImportStudentsInput,
  actorId: string,
) {
  const lines = input.csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) throw notFound('ملف CSV فارغ');

  if (input.defaultClassId) {
    const validClass = await withSystem((tx) =>
      tx.classGroup.findFirst({
        where: { id: input.defaultClassId, schoolId },
        select: { id: true },
      }),
    );
    if (!validClass) throw badRequest('الصف غير موجود في هذه المدرسة');
  }

  const first = lines[0]?.toLowerCase() ?? '';
  if (first.includes('email') || first.includes('الإيميل') || first.includes('البريد')) {
    lines.shift();
  }

  const created: string[] = [];
  const errors: Array<{ line: number; reason: string }> = [];
  const passwords: Array<{ email: string; password: string }> = [];

  for (const [index, line] of lines.entries()) {
    const [name, email, className] = line.split(',').map((value) => value.trim());
    if (!name || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push({ line: index + 1, reason: 'الاسم أو الإيميل غير صالح' });
      continue;
    }

    try {
      await withSystem(async (tx) => {
        const password = generatedPassword();
        const user = await tx.user.create({
          data: { email: email.toLowerCase(), name, passwordHash: await hashPassword(password) },
        });
        if (input.defaultClassId) {
          await assertClassSeatCapacity(tx, schoolId, input.defaultClassId, [user.id]);
        }
        await tx.schoolMembership.create({
          data: {
            userId: user.id,
            schoolId,
            role: MembershipRole.STUDENT,
            classGroupId: input.defaultClassId,
          },
        });
        passwords.push({ email, password });
        created.push(email);
      });
    } catch {
      errors.push({ line: index + 1, reason: 'تعذر إنشاء الطالب (إيميل مكرر؟)' });
    }
  }

  await withSystem((tx) =>
    writeAudit(tx, {
      actorId,
      action: 'STUDENTS_IMPORTED',
      targetType: 'School',
      targetId: schoolId,
      schoolId,
      metadata: { created: created.length, failed: errors.length },
    }),
  );

  return { created: created.length, failed: errors.length, errors, passwords };
}
