import { randomBytes } from 'node:crypto';
import { MembershipRole, MembershipStatus, Prisma } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../utils/http-error.js';
import { hashPassword } from '../../utils/password.js';
import { generateStudentCode } from '../../utils/student-code.js';
import { writeAudit } from '../../utils/audit.js';
import {
  assertClassSeatCapacity,
  assertStudentAssignmentsSeatCapacity,
} from '../billing/license-access.service.js';
import type {
  BulkMembersInput,
  CreateClassInput,
  CreateMemberInput,
  ImportStudentsInput,
  ListMembersRole,
  PromoteClassInput,
  PromoteStudentsInput,
  SetMemberStatusInput,
  UpdateClassInput,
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

export async function revokeUserSessions(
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

/** Platform staff accounts are managed by the platform owner, never by a school. */
async function isPlatformAccount(tx: Tx, userId: string): Promise<boolean> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { globalRole: true, globalRoles: { select: { role: true } } },
  });
  return user.globalRole !== 'NONE' || user.globalRoles.length > 0;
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
  actorIsOwner: boolean,
) {
  const result = await withSystem(async (tx) => {
    const email = input.email.toLowerCase();
    const isStudent = input.role === MembershipRole.STUDENT;
    const existingUser = await tx.user.findUnique({ where: { email } });
    if (existingUser) {
      if (!actorIsOwner && (await isPlatformAccount(tx, existingUser.id))) {
        throw forbidden('لا يمكن إضافة هذا الحساب. تواصل مع إدارة المنصة.');
      }
      // Serialize onboarding for an existing identity across schools.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${existingUser.id}::uuid FOR UPDATE`;
      const conflictingMembership = await tx.schoolMembership.findFirst({
        where: {
          userId: existingUser.id,
          role: isStudent ? { not: MembershipRole.STUDENT } : MembershipRole.STUDENT,
        },
        select: { id: true },
      });
      if (conflictingMembership) {
        throw conflict(isStudent
          ? 'هذا البريد مرتبط بحساب موظف. استخدم بريداً مختلفاً للطالب.'
          : 'هذا البريد مرتبط بحساب طالب. استخدم بريداً مختلفاً للموظف.');
      }
      const existingMembership = await tx.schoolMembership.findUnique({
        where: { userId_schoolId: { userId: existingUser.id, schoolId } },
      });
      if (existingMembership) throw conflict(isStudent ? 'هذا الطالب مسجّل في المدرسة بالفعل.' : 'هذا الموظف مسجّل في المدرسة بالفعل.');
    }

    // Students never receive a password. The stored hash is only a placeholder
    // because the User model requires one; email/password login rejects students.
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
  actorIsOwner: boolean,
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

    // Editing forms send the current email back with every save; only a different
    // one is a change to the person's sign-in.
    const requested = input.email?.trim().toLowerCase();
    const current = await tx.user.findUniqueOrThrow({
      where: { id: membership.userId },
      select: { email: true },
    });
    const email = requested === current.email.toLowerCase() ? undefined : requested;
    // Sign-in details are global to the person, so a school may only change them
    // for someone who belongs to that school alone.
    if (!actorIsOwner && (email !== undefined || input.password !== undefined)) {
      const elsewhere = await tx.schoolMembership.count({
        where: { userId: membership.userId, schoolId: { not: schoolId } },
      });
      if (elsewhere > 0 || (await isPlatformAccount(tx, membership.userId))) {
        throw forbidden('بيانات دخول هذا الحساب تُدار من إدارة المنصة.');
      }
    }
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
  classGroupId?: string,
) {
  return withDb(ctx, async (tx) => {
    const roleFilter =
      role === 'STAFF'
        ? { in: [MembershipRole.SCHOOL_ADMIN, MembershipRole.SCHOOL_TEACHER] }
        : role;
    const where = {
      schoolId,
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(classGroupId ? { classGroupId } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.schoolMembership.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true, deletionRequestedAt: true, anonymisedAt: true } },
          classGroup: { select: { id: true, name: true } },
        },
      }),
      tx.schoolMembership.count({ where }),
    ]);
    // A login code is a full credential, so teachers do not receive it.
    const seesCodes = ctx.isPlatform || ctx.schoolRole === MembershipRole.SCHOOL_ADMIN;
    const items = seesCodes ? rows : rows.map((row) => ({ ...row, studentCode: null }));
    return paginate(items, total, paging);
  });
}

async function assertClassNameAvailable(
  tx: Tx,
  schoolId: string,
  name: string,
  exceptId?: string,
) {
  // Class names are unique within a school, including concurrent imports and edits.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:class-name:${schoolId}:${name.toLowerCase()}`}, 0))`;
  const existing = await tx.classGroup.findFirst({
    where: {
      schoolId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw conflict('يوجد صف بهذا الاسم في المدرسة بالفعل');
}

function classWithCounts(row: {
  id: string;
  schoolId: string;
  name: string;
  grade: string | null;
  createdAt: Date;
  _count: { memberships: number; assignments: number };
}) {
  const { _count, ...classGroup } = row;
  return {
    ...classGroup,
    studentCount: _count.memberships,
    assignmentCount: _count.assignments,
  };
}

const classCounts = {
  include: {
    _count: {
      select: {
        memberships: { where: { role: MembershipRole.STUDENT } },
        assignments: true,
      },
    },
  },
} as const;

export async function createClass(schoolId: string, input: CreateClassInput, actorId: string) {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({ where: { id: schoolId }, select: { id: true } });
    if (!school) throw notFound('المدرسة غير موجودة');
    await assertClassNameAvailable(tx, schoolId, input.name);
    const created = await tx.classGroup.create({
      data: { schoolId, name: input.name, grade: input.grade },
    });
    await writeAudit(tx, {
      actorId,
      action: 'CLASS_CREATED',
      targetType: 'ClassGroup',
      targetId: created.id,
      schoolId,
      metadata: { name: created.name, grade: created.grade },
    });
    return { ...created, studentCount: 0, assignmentCount: 0 };
  });
}

export function listClasses(schoolId: string, ctx: DbContext, paging: Pagination, q?: string) {
  return withDb(ctx, async (tx) => {
    const where = {
      schoolId,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' as const } },
              { grade: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      tx.classGroup.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { name: 'asc' },
        ...classCounts,
      }),
      tx.classGroup.count({ where }),
    ]);
    return paginate(rows.map(classWithCounts), total, paging);
  });
}

export async function updateClass(
  schoolId: string,
  classId: string,
  input: UpdateClassInput,
  actorId: string,
) {
  return withSystem(async (tx) => {
    const existing = await tx.classGroup.findFirst({
      where: { id: classId, schoolId },
      select: { id: true },
    });
    if (!existing) throw notFound('الصف غير موجود في هذه المدرسة');
    if (input.name !== undefined) await assertClassNameAvailable(tx, schoolId, input.name, classId);

    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.grade !== undefined ? { grade: input.grade || null } : {}),
    };
    const updated = await tx.classGroup.update({
      where: { id: classId },
      data,
      ...classCounts,
    });
    await writeAudit(tx, {
      actorId,
      action: 'CLASS_UPDATED',
      targetType: 'ClassGroup',
      targetId: classId,
      schoolId,
      metadata: { changes: Object.keys(data) },
    });
    return classWithCounts(updated);
  });
}

export async function deleteClass(schoolId: string, classId: string, actorId: string) {
  return withSystem(async (tx) => {
    const existing = await tx.classGroup.findFirst({
      where: { id: classId, schoolId },
      select: { id: true, name: true, grade: true },
    });
    if (!existing) throw notFound('الصف غير موجود في هذه المدرسة');
    const counts = await tx.classGroup.findUniqueOrThrow({
      where: { id: classId },
      select: { _count: { select: { memberships: true, assignments: true } } },
    });
    if (counts._count.memberships > 0 || counts._count.assignments > 0) {
      throw conflict(
        `لا يمكن حذف الصف وهو مرتبط بـ ${counts._count.memberships} عضو و${counts._count.assignments} إسناد. انقل الطلاب والإسنادات أولاً.`,
      );
    }
    await tx.classGroup.delete({ where: { id: classId } });
    await writeAudit(tx, {
      actorId,
      action: 'CLASS_DELETED',
      targetType: 'ClassGroup',
      targetId: classId,
      schoolId,
      metadata: { name: existing.name, grade: existing.grade },
    });
    return { deleted: true };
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
    // Whoever signed in with the old code must not stay signed in.
    const sessions = await revokeUserSessions(tx, membership.userId);

    await writeAudit(tx, {
      actorId,
      action: 'STUDENT_CODE_REGENERATED',
      targetType: 'SchoolMembership',
      targetId: membership.id,
      schoolId,
      metadata: { sessionsEnded: sessions.length },
    });

    return { studentCode, membershipId: membership.id, sessions };
  });
  for (const sessionId of result.sessions) realtime.closeSession(sessionId);
  await notifyStudentCodeRegenerated(result.membershipId, actorId).catch(() => undefined);
  return { studentCode: result.studentCode };
}

async function prepareStudentImport(schoolId: string, input: ImportStudentsInput) {
  const rows = 'rows' in input ? input.rows : input.csv
    .split(/\r?\n/)
    .map((value, index) => ({ value: value.trim(), line: index + 1 }))
    .filter(({ value }) => value)
    .flatMap(({ value, line }, index) => {
      const [name = '', email = '', className = ''] = value.split(',').map((cell) => cell.trim());
      if (index === 0 && ['email', 'الإيميل', 'البريد', 'البريد الإلكتروني'].includes(email.toLowerCase())) return [];
      return [{ name, email, className, line }];
    });
  if (rows.length === 0) throw notFound('ملف CSV فارغ');

  const emails = [...new Set(rows.map((row) => row.email.toLowerCase()).filter(Boolean))];
  const [classes, users] = await withSystem((tx) => Promise.all([
    tx.classGroup.findMany({ where: { schoolId }, select: { id: true, name: true, grade: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    tx.user.findMany({
      where: { email: { in: emails } },
      select: { email: true, memberships: { where: { schoolId, role: MembershipRole.STUDENT }, select: { id: true } } },
    }),
  ]));
  const existing = new Map(users.map((user) => [user.email, user.memberships.length > 0]));
  const classesByName = new Map<string, string[]>();
  for (const item of classes) {
    const name = item.name.trim().toLowerCase();
    const matches = classesByName.get(name) ?? [];
    matches.push(item.id);
    classesByName.set(name, matches);
  }
  const choices = new Map('rows' in input ? input.classChoices?.map(({ name, classId }) => [name.toLowerCase(), classId]) : []);
  const schoolClassIds = new Set(classes.map((item) => item.id));
  const defaultClassId = input.defaultClassId;
  if ((defaultClassId && !schoolClassIds.has(defaultClassId)) ||
      [...choices.values()].some((classId) => classId !== null && !schoolClassIds.has(classId))) {
    throw badRequest('الصف غير موجود في هذه المدرسة');
  }

  const errors: Array<{ line: number; reason: string }> = [];
  const skipped: Array<{ line: number; reason: string }> = [];
  const classIssues = new Map<string, { name: string; ambiguous: boolean }>();
  const byEmail = new Map<string, typeof rows>();

  for (const { name, email, className: rawClassName, line } of rows) {
    if (!name || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push({ line, reason: 'الاسم أو البريد الإلكتروني غير صالح' });
      continue;
    }
    const key = email.toLowerCase();
    const group = byEmail.get(key) ?? [];
    group.push({ name, email: key, className: rawClassName, line });
    byEmail.set(key, group);
  }
  const resolveClass = (name: string) => {
    const key = name.toLowerCase();
    if (!key) return defaultClassId ?? null;
    if (choices.has(key)) return choices.get(key);
    const matches = classesByName.get(key);
    return matches?.length === 1 ? matches[0] : undefined;
  };
  const ready: Array<{ name: string; email: string; line: number; classId: string | null }> = [];
  for (const [email, group] of byEmail) {
    if (existing.get(email)) {
      for (const { line } of group) skipped.push({ line, reason: 'الطالب مسجّل في المدرسة بالفعل' });
      continue;
    }
    if (existing.has(email)) {
      for (const { line } of group) errors.push({ line, reason: 'البريد الإلكتروني مستخدم لحساب آخر' });
      continue;
    }
    const first = group[0]!;
    const classId = resolveClass(first.className);
    const signatures = new Set(group.map((row) => {
      const resolved = resolveClass(row.className);
      return JSON.stringify([row.name, resolved === undefined ? row.className.toLowerCase() : resolved]);
    }));
    if (signatures.size > 1) {
      for (const { line } of group) errors.push({ line, reason: 'البريد مكرّر ببيانات طالب أو صف مختلفة' });
      continue;
    }
    if (classId === undefined) {
      const key = first.className.toLowerCase();
      const ambiguous = (classesByName.get(key)?.length ?? 0) > 1;
      classIssues.set(key, { name: first.className, ambiguous });
      errors.push({ line: first.line, reason: ambiguous ? 'يوجد أكثر من صف بهذا الاسم' : 'الصف غير موجود في هذه المدرسة' });
    } else {
      ready.push({ name: first.name, email, line: first.line, classId });
    }
    for (const { line } of group.slice(1)) skipped.push({ line, reason: 'صف مطابق مكرّر في الملف' });
  }
  return { classes, classIssues: [...classIssues.values()], ready, errors, skipped };
}

export async function previewStudentImport(schoolId: string, input: ImportStudentsInput) {
  const { ready, ...review } = await prepareStudentImport(schoolId, input);
  return { ...review, ready: ready.length, readyLines: ready.map(({ line }) => line) };
}

export async function importStudents(schoolId: string, input: ImportStudentsInput, actorId: string) {
  const { ready, errors, skipped } = await prepareStudentImport(schoolId, input);
  const codes: Array<{ email: string; code: string }> = [];
  for (const { name, email, classId, line } of ready) {
    try {
      const code = await withSystem(async (tx) => {
        const password = randomBytes(32).toString('hex');
        const user = await tx.user.create({
          data: { email: email.toLowerCase(), name, passwordHash: await hashPassword(password) },
        });
        if (classId) {
          await assertClassSeatCapacity(tx, schoolId, classId, [user.id]);
        }
        const studentCode = await uniqueStudentCode(tx);
        await tx.schoolMembership.create({
          data: {
            userId: user.id,
            schoolId,
            role: MembershipRole.STUDENT,
            classGroupId: classId,
            studentCode,
          },
        });
        return studentCode;
      });
      codes.push({ email, code });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' &&
          Array.isArray(error.meta?.target) && error.meta.target.includes('email')) {
        skipped.push({ line, reason: 'البريد الإلكتروني مستخدم بالفعل' });
      } else {
        errors.push({ line, reason: error instanceof HttpError ? error.message : 'تعذّر إنشاء الطالب. تحقّق من البريد الإلكتروني والصف.' });
      }
    }
  }

  await withSystem((tx) =>
    writeAudit(tx, {
      actorId,
      action: 'STUDENTS_IMPORTED',
      targetType: 'School',
      targetId: schoolId,
      schoolId,
      metadata: { created: codes.length, failed: errors.length, skipped: skipped.length },
    }),
  );
  if (codes.length > 0) {
    await notifyStudentsImported(schoolId, codes.length, actorId).catch(() => undefined);
  }

  return { created: codes.length, failed: errors.length, errors, skipped, codes };
}

// ------------------------ Student administration ----------------------------

type ChangeableMembership = {
  id: string;
  userId: string;
  role: MembershipRole;
  status: MembershipStatus;
  classGroupId: string | null;
};

async function findChangeableMembership(
  tx: Tx,
  schoolId: string,
  membershipId: string,
): Promise<ChangeableMembership> {
  const membership = await tx.schoolMembership.findFirst({
    where: { id: membershipId, schoolId },
    select: {
      id: true,
      userId: true,
      role: true,
      status: true,
      classGroupId: true,
    },
  });
  if (!membership) {
    throw notFound('الطالب أو المعلم غير موجود في هذه المدرسة');
  }
  return membership;
}

/** A school must keep its primary admin (replaced, not removed) and at least one admin. */
async function assertStaffCanBeDeactivated(
  tx: Tx,
  schoolId: string,
  membership: ChangeableMembership,
  actorId: string,
): Promise<void> {
  if (membership.userId === actorId) throw badRequest('لا يمكنك إيقاف حسابك');
  if (membership.role !== MembershipRole.SCHOOL_ADMIN) return;
  // One admin change per school at a time, so two requests cannot each count the other as remaining.
  await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${schoolId}::uuid FOR NO KEY UPDATE`;
  const school = await tx.school.findUnique({
    where: { id: schoolId },
    select: { primaryAdminMembershipId: true },
  });
  if (school?.primaryAdminMembershipId === membership.id) {
    throw badRequest('عيّن مديراً أساسياً آخر قبل إيقاف هذا الحساب');
  }
  const others = await tx.schoolMembership.count({
    where: {
      schoolId,
      role: MembershipRole.SCHOOL_ADMIN,
      status: MembershipStatus.ACTIVE,
      id: { not: membership.id },
    },
  });
  if (others === 0) throw badRequest('يجب أن يبقى للمدرسة مدير واحد على الأقل');
}

async function setStudentStatusInTx(
  tx: Tx,
  schoolId: string,
  membershipId: string,
  status: MembershipStatus,
  reason: string | undefined,
  actorId: string,
  dryRun: boolean,
  actorSessionId?: string,
  actorIsOwner = false,
) {
  const membership = await findChangeableMembership(tx, schoolId, membershipId);
  // Deactivation ends every session of the account, including platform ones.
  if (status === MembershipStatus.INACTIVE && !actorIsOwner && (await isPlatformAccount(tx, membership.userId))) {
    throw forbidden('هذا الحساب تديره إدارة المنصة.');
  }
  const isStudent = membership.role === MembershipRole.STUDENT;
  if (!isStudent && status === MembershipStatus.INACTIVE) {
    await assertStaffCanBeDeactivated(tx, schoolId, membership, actorId);
  }
  if (membership.status === status) {
    throw badRequest('العضو على هذه الحالة بالفعل');
  }
  if (status === MembershipStatus.ACTIVE) {
    const account = await tx.user.findUniqueOrThrow({ where: { id: membership.userId }, select: { anonymisedAt: true } });
    if (account.anonymisedAt) throw badRequest('حُذفت بيانات هذا الحساب ولا يمكن تفعيله');
    // Reactivating someone withdraws a pending deletion.
    if (!dryRun) await tx.user.update({ where: { id: membership.userId }, data: { deletionRequestedAt: null } });
  }

  if (isStudent && status === MembershipStatus.ACTIVE) {
    await assertStudentAssignmentsSeatCapacity(
      tx,
      schoolId,
      membership.userId,
      membership.classGroupId,
    );
  }

  const now = new Date();
  const revokedSessions =
    status === MembershipStatus.INACTIVE && !dryRun
      ? await revokeUserSessions(tx, membership.userId, actorSessionId)
      : [];
  if (!dryRun) {
    await tx.schoolMembership.update({
      where: { id: membership.id },
      data: {
        status,
        deactivatedAt: status === MembershipStatus.INACTIVE ? now : null,
        statusReason: status === MembershipStatus.INACTIVE ? (reason ?? null) : null,
      },
    });
    await writeAudit(tx, {
      actorId,
      action: isStudent ? 'STUDENT_STATUS_CHANGED' : 'STAFF_STATUS_CHANGED',
      targetType: 'SchoolMembership',
      targetId: membership.id,
      schoolId,
      metadata: {
        from: membership.status,
        to: status,
        ...(reason ? { reason } : {}),
        sessionsEnded: revokedSessions.length,
      },
    });
  }

  return {
    membershipId: membership.id,
    status,
    sessionsEnded: revokedSessions.length,
    revokedSessionIds: revokedSessions,
  };
}

export async function setStudentStatus(
  schoolId: string,
  membershipId: string,
  input: SetMemberStatusInput,
  actorId: string,
  actorSessionId?: string,
  actorIsOwner = false,
) {
  const result = await withSystem((tx) =>
    setStudentStatusInTx(
      tx,
      schoolId,
      membershipId,
      input.status,
      input.reason,
      actorId,
      false,
      actorSessionId,
      actorIsOwner,
    ),
  );
  for (const sessionId of result.revokedSessionIds) realtime.closeSession(sessionId);
  return {
    membershipId: result.membershipId,
    status: result.status,
    sessionsEnded: result.sessionsEnded,
  };
}

// ------------------------ Bulk operations and promotion ----------------------

type BulkAction = BulkMembersInput['items'][number];
type BulkRow = {
  membershipId: string;
  action: BulkAction['action'];
  ok: boolean;
  error?: string;
  status?: MembershipStatus;
  classGroupId?: string | null;
  sessionsEnded?: number;
};

async function applyBulkAction(
  tx: Tx,
  schoolId: string,
  item: BulkAction,
  actorId: string,
  dryRun: boolean,
  actorSessionId?: string,
  actorIsOwner = false,
) {
  if (item.action === 'DEACTIVATE' || item.action === 'ACTIVATE') {
    return setStudentStatusInTx(
      tx,
      schoolId,
      item.membershipId,
      item.action === 'DEACTIVATE'
        ? MembershipStatus.INACTIVE
        : MembershipStatus.ACTIVE,
      item.action === 'DEACTIVATE' ? item.reason : undefined,
      actorId,
      dryRun,
      actorSessionId,
      actorIsOwner,
    );
  }

  const membership = await findChangeableMembership(tx, schoolId, item.membershipId);
  if (membership.role !== MembershipRole.STUDENT || membership.status !== MembershipStatus.ACTIVE) {
    throw badRequest('نقل الصف متاح للطلاب النشطين فقط');
  }
  if (membership.classGroupId === item.classGroupId) {
    throw badRequest('الطالب في هذا الصف بالفعل');
  }

  let previousGrade: string | null = null;
  if (membership.classGroupId) {
    const currentClass = await tx.classGroup.findFirst({
      where: { id: membership.classGroupId, schoolId },
      select: { grade: true },
    });
    previousGrade = currentClass?.grade ?? null;
  }
  if (item.classGroupId) {
    const target = await tx.classGroup.findFirst({
      where: { id: item.classGroupId, schoolId },
      select: { id: true },
    });
    if (!target) throw badRequest('الصف غير موجود في هذه المدرسة');
    await assertClassSeatCapacity(tx, schoolId, item.classGroupId, [membership.userId]);
  }

  if (!dryRun) {
    await tx.schoolMembership.update({
      where: { id: membership.id },
      data: {
        classGroupId: item.classGroupId,
        previousClassGroupId: membership.classGroupId,
        previousGrade,
      },
    });
    await writeAudit(tx, {
      actorId,
      action: 'MEMBER_CLASS_MOVED',
      targetType: 'SchoolMembership',
      targetId: membership.id,
      schoolId,
      metadata: { from: membership.classGroupId, to: item.classGroupId },
    });
  }

  return {
    membershipId: membership.id,
    classGroupId: item.classGroupId,
    sessionsEnded: 0,
    revokedSessionIds: [] as string[],
  };
}

type AppliedBulkRow = { row: BulkRow; revokedSessionIds: string[] };

async function applyBulkRows(
  tx: Tx,
  schoolId: string,
  items: BulkMembersInput['items'],
  actorId: string,
  actorSessionId?: string,
  actorIsOwner = false,
): Promise<AppliedBulkRow[]> {
  const applied: AppliedBulkRow[] = [];
  for (const [index, item] of items.entries()) {
    const savepoint = `bulk_row_${index}`;
    await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`);
    try {
      const result = await applyBulkAction(tx, schoolId, item, actorId, false, actorSessionId, actorIsOwner);
      await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
      applied.push({
        row: {
          membershipId: item.membershipId,
          action: item.action,
          ok: true,
          ...('status' in result ? { status: result.status } : {}),
          ...('classGroupId' in result ? { classGroupId: result.classGroupId } : {}),
          sessionsEnded: result.sessionsEnded,
        },
        revokedSessionIds: result.revokedSessionIds,
      });
    } catch (error) {
      await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
      applied.push({
        row: {
          membershipId: item.membershipId,
          action: item.action,
          ok: false,
          error: error instanceof HttpError ? error.message : 'تعذر تنفيذ الإجراء',
        },
        revokedSessionIds: [],
      });
    }
  }
  return applied;
}

class DryRunRollback extends Error {
  constructor(readonly applied: AppliedBulkRow[]) {
    super('dry run rollback');
  }
}

/**
 * Per-row results make partial failure explicit. A dry run replays the whole
 * batch inside one transaction and rolls it back, so capacity checks see the
 * effect of earlier successful rows exactly as the real batch would.
 */
export async function bulkUpdateMembers(
  schoolId: string,
  input: BulkMembersInput,
  actorId: string,
  actorSessionId?: string,
  actorIsOwner = false,
) {
  const dryRun = input.dryRun === true;
  let applied: AppliedBulkRow[];

  if (dryRun) {
    try {
      await withSystem(async (tx) => {
        throw new DryRunRollback(
          await applyBulkRows(tx, schoolId, input.items, actorId, actorSessionId, actorIsOwner),
        );
      });
      throw new Error('dry run did not return a result');
    } catch (error) {
      if (!(error instanceof DryRunRollback)) throw error;
      applied = error.applied;
    }
  } else {
    applied = [];
    for (const item of input.items) {
      const [result] = await withSystem((tx) =>
        applyBulkRows(tx, schoolId, [item], actorId, actorSessionId, actorIsOwner),
      );
      applied.push(result);
    }
  }

  const rows = applied.map((entry) => entry.row);
  if (!dryRun) {
    for (const entry of applied) {
      for (const sessionId of entry.revokedSessionIds) realtime.closeSession(sessionId);
    }
  }
  return {
    dryRun,
    total: rows.length,
    succeeded: rows.filter((row) => row.ok).length,
    failed: rows.filter((row) => !row.ok).length,
    results: rows,
  };
}

export async function promoteStudents(
  schoolId: string,
  input: PromoteStudentsInput,
  actorId: string,
) {
  return withSystem(async (tx) => {
    const target = await tx.classGroup.findFirst({
      where: { id: input.targetClassGroupId, schoolId },
      select: { id: true, grade: true },
    });
    if (!target) throw badRequest('الصف غير موجود في هذه المدرسة');

    const ids = [...new Set(input.membershipIds)];
    const memberships = await tx.schoolMembership.findMany({
      where: { id: { in: ids }, schoolId, role: MembershipRole.STUDENT },
      select: { id: true, userId: true, classGroupId: true, status: true },
    });
    if (memberships.length !== ids.length) {
      throw notFound('أحد الطلاب غير موجود في هذه المدرسة');
    }
    if (memberships.some((item) => item.status !== MembershipStatus.ACTIVE)) {
      throw badRequest('لا يمكن ترقية طالب غير نشط');
    }

    await assertClassSeatCapacity(
      tx,
      schoolId,
      target.id,
      memberships.map((item) => item.userId),
    );

    const sourceIds = [
      ...new Set(memberships.map((item) => item.classGroupId).filter((id): id is string => !!id)),
    ];
    const sources = sourceIds.length
      ? await tx.classGroup.findMany({
          where: { id: { in: sourceIds }, schoolId },
          select: { id: true, grade: true },
        })
      : [];
    const gradeById = new Map(sources.map((item) => [item.id, item.grade]));
    const now = new Date();

    for (const membership of memberships) {
      await tx.schoolMembership.update({
        where: { id: membership.id },
        data: {
          classGroupId: target.id,
          previousClassGroupId: membership.classGroupId,
          previousGrade: membership.classGroupId
            ? (gradeById.get(membership.classGroupId) ?? null)
            : null,
          academicPeriod: input.period,
          promotedAt: now,
        },
      });
    }

    await writeAudit(tx, {
      actorId,
      action: 'STUDENTS_PROMOTED',
      targetType: 'ClassGroup',
      targetId: target.id,
      schoolId,
      metadata: {
        membershipIds: ids,
        fromClassGroupIds: sourceIds,
        toGrade: target.grade,
        period: input.period,
        ...(input.reason ? { reason: input.reason } : {}),
      },
    });

    return { promoted: memberships.length, targetClassGroupId: target.id, period: input.period };
  });
}

export async function promoteClass(
  schoolId: string,
  classId: string,
  input: PromoteClassInput,
  actorId: string,
) {
  return withSystem(async (tx) => {
    const existing = await tx.classGroup.findFirst({
      where: { id: classId, schoolId },
      select: { id: true, name: true, grade: true },
    });
    if (!existing) throw notFound('الصف غير موجود في هذه المدرسة');
    if (input.name !== undefined && input.name !== existing.name) {
      await assertClassNameAvailable(tx, schoolId, input.name, classId);
    }

    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.grade !== undefined ? { grade: input.grade || null } : {}),
      previousName: existing.name,
      previousGrade: existing.grade,
      academicPeriod: input.period,
      promotedAt: new Date(),
    };
    const students = await tx.schoolMembership.findMany({
      where: {
        schoolId,
        classGroupId: classId,
        role: MembershipRole.STUDENT,
        status: MembershipStatus.ACTIVE,
      },
      select: { id: true },
    });

    const updated = await tx.classGroup.update({ where: { id: classId }, data, ...classCounts });
    if (students.length > 0) {
      await tx.schoolMembership.updateMany({
        where: { id: { in: students.map((item) => item.id) } },
        data: {
          previousGrade: existing.grade,
          academicPeriod: input.period,
          promotedAt: data.promotedAt,
        },
      });
    }

    await writeAudit(tx, {
      actorId,
      action: 'CLASS_PROMOTED',
      targetType: 'ClassGroup',
      targetId: classId,
      schoolId,
      metadata: {
        fromName: existing.name,
        toName: updated.name,
        fromGrade: existing.grade,
        toGrade: updated.grade,
        period: input.period,
        students: students.length,
        ...(input.reason ? { reason: input.reason } : {}),
      },
    });

    return classWithCounts(updated);
  });
}
