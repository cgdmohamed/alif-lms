import { randomBytes } from 'node:crypto';
import { MembershipRole, Prisma } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { hashPassword } from '../../utils/password.js';
import { generateStudentCode } from '../../utils/student-code.js';
import { writeAudit } from '../../utils/audit.js';
import { assertClassSeatCapacity } from '../billing/license-access.service.js';
import type {
  CreateClassInput,
  CreateMemberInput,
  ImportStudentsInput,
  ListMembersRole,
  UpdateMemberInput,
} from './members.schemas.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { realtime } from '../realtime/realtime.js';
import {
  notifyMemberCreated,
  notifyMemberUpdated,
  notifyStudentCodeRegenerated,
  notifyStudentsImported,
} from '../notifications/notification.events.js';

function generatedPassword(): string {
  return randomBytes(9).toString('base64url');
}

async function revokeUserSessions(
  tx: Tx,
  userId: string,
  keepSessionId?: string,
): Promise<string[]> {
  const sessions = await tx.refreshToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
    },
    select: { id: true },
  });
  if (sessions.length === 0) return [];
  await tx.refreshToken.updateMany({
    where: { id: { in: sessions.map((session) => session.id) } },
    data: { revokedAt: new Date() },
  });
  return sessions.map((session) => session.id);
}

/** Student codes are stored in plain text so staff can read and share them. */
async function uniqueStudentCode(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = generateStudentCode();
    const existing = await tx.schoolMembership.findUnique({ where: { studentCode: code } });
    if (!existing) return code;
  }
  throw conflict('تعذر توليد رمز طالب فريد، حاول مرة أخرى');
}

export async function createMember(
  schoolId: string,
  input: CreateMemberInput,
  actorId: string,
) {
  const result = await withSystem(async (tx) => {
    const email = input.email.toLowerCase();
    const existingUser = await tx.user.findUnique({ where: { email } });
    if (existingUser) {
      const existingMembership = await tx.schoolMembership.findUnique({
        where: { userId_schoolId: { userId: existingUser.id, schoolId } },
      });
      if (existingMembership) throw conflict('هذا المستخدم عضو في المدرسة بالفعل');
    }

    // Students never receive a password. The stored hash is only a placeholder
    // because the User model requires one; email/password login rejects students.
    const isStudent = input.role === MembershipRole.STUDENT;
    const password = isStudent
      ? randomBytes(32).toString('hex')
      : (input.password ?? generatedPassword());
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
        studentCode: isStudent ? await uniqueStudentCode(tx) : undefined,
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

    return {
      ...membership,
      generatedPassword: !isStudent && !input.password ? password : undefined,
    };
  });
  await notifyMemberCreated(result, actorId).catch(() => undefined);
  return result;
}

/** School admins edit the person behind a staff membership, never its role or status. */
export async function updateMember(
  schoolId: string,
  membershipId: string,
  input: UpdateMemberInput,
  actorId: string,
  actorSessionId?: string,
) {
  const result = await withSystem(async (tx) => {
    const membership = await tx.schoolMembership.findFirst({
      where: { id: membershipId, schoolId },
      select: { id: true, userId: true, role: true, schoolId: true },
    });
    if (!membership) throw notFound('عضو المدرسة غير موجود');
    if (membership.role === MembershipRole.STUDENT) {
      throw badRequest('بيانات الطلاب تُدار برمز الدخول ولا يمكن تعديلها هنا');
    }

    const email = input.email?.trim().toLowerCase();
    if (email) {
      const duplicate = await tx.user.findFirst({
        where: { email, id: { not: membership.userId } },
        select: { id: true },
      });
      if (duplicate) throw conflict('الإيميل مستخدم بالفعل');
    }

    const fields: string[] = [];
    if (input.name !== undefined) fields.push('name');
    if (email !== undefined) fields.push('email');
    if (input.password !== undefined) fields.push('password');

    try {
      const user = await tx.user.update({
        where: { id: membership.userId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(input.password !== undefined
            ? { passwordHash: await hashPassword(input.password) }
            : {}),
        },
        select: { id: true, name: true, email: true },
      });

      // Changing a login identifier or password invalidates the target's other sessions.
      const revokedSessions =
        email !== undefined || input.password !== undefined
          ? await revokeUserSessions(
              tx,
              membership.userId,
              membership.userId === actorId ? actorSessionId : undefined,
            )
          : [];

      await writeAudit(tx, {
        actorId,
        action: 'MEMBER_UPDATED',
        targetType: 'SchoolMembership',
        targetId: membership.id,
        schoolId,
        metadata: { fields, sessionsEnded: revokedSessions.length },
      });

      return { ...user, sessionsEnded: revokedSessions.length, revokedSessions, membership, fields };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('الإيميل مستخدم بالفعل');
      }
      throw error;
    }
  });
  for (const sessionId of result.revokedSessions) realtime.closeSession(sessionId);
  await notifyMemberUpdated(result.membership, result.fields, actorId).catch(() => undefined);
  return {
    id: result.id,
    name: result.name,
    email: result.email,
    sessionsEnded: result.sessionsEnded,
  };
}

export function listMembers(
  schoolId: string,
  ctx: DbContext,
  role: ListMembersRole | undefined,
  paging: Pagination,
) {
  return withDb(ctx, async (tx) => {
    const roleFilter =
      role === 'STAFF'
        ? { in: [MembershipRole.SCHOOL_ADMIN, MembershipRole.SCHOOL_TEACHER] }
        : role;
    const where = { schoolId, ...(roleFilter ? { role: roleFilter } : {}) };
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

export async function regenerateStudentCode(
  schoolId: string,
  membershipId: string,
  actorId: string,
) {
  const result = await withSystem(async (tx) => {
    const membership = await tx.schoolMembership.findFirst({
      where: { id: membershipId, schoolId, role: MembershipRole.STUDENT },
      select: { id: true, userId: true, schoolId: true },
    });
    if (!membership) throw notFound('الطالب غير موجود في هذه المدرسة');

    const studentCode = await uniqueStudentCode(tx);
    await tx.schoolMembership.update({
      where: { id: membership.id },
      data: { studentCode },
    });

    await writeAudit(tx, {
      actorId,
      action: 'STUDENT_CODE_REGENERATED',
      targetType: 'SchoolMembership',
      targetId: membership.id,
      schoolId,
      metadata: {},
    });

    return { studentCode, membershipId: membership.id };
  });
  await notifyStudentCodeRegenerated(result.membershipId, actorId).catch(() => undefined);
  return { studentCode: result.studentCode };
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
  const codes: Array<{ email: string; code: string }> = [];

  for (const [index, line] of lines.entries()) {
    const [name, email, className] = line.split(',').map((value) => value.trim());
    if (!name || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push({ line: index + 1, reason: 'الاسم أو الإيميل غير صالح' });
      continue;
    }

    try {
      await withSystem(async (tx) => {
        const password = randomBytes(32).toString('hex');
        const user = await tx.user.create({
          data: { email: email.toLowerCase(), name, passwordHash: await hashPassword(password) },
        });
        if (input.defaultClassId) {
          await assertClassSeatCapacity(tx, schoolId, input.defaultClassId, [user.id]);
        }
        const studentCode = await uniqueStudentCode(tx);
        await tx.schoolMembership.create({
          data: {
            userId: user.id,
            schoolId,
            role: MembershipRole.STUDENT,
            classGroupId: input.defaultClassId,
            studentCode,
          },
        });
        codes.push({ email, code: studentCode });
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
  if (created.length > 0) {
    await notifyStudentsImported(schoolId, created.length, actorId).catch(() => undefined);
  }

  return { created: created.length, failed: errors.length, errors, codes };
}
