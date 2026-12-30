import { Prisma, type GlobalRole, type MembershipRole, type User } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../utils/http-error.js';
import { comparePassword, hashPassword } from '../../utils/password.js';
import { writeAudit } from '../../utils/audit.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  tokenExpiry,
  verifyRefreshToken,
} from '../../utils/jwt.js';
import type { AuthContext } from '../../types/auth.js';
import { permissionsForRoles, type PlatformPermission } from '../../utils/permissions.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import { normalizeStudentCode } from '../../utils/student-code.js';
import { assertAttemptAllowed, recordFailure, recordSuccess } from '../../utils/login-backoff.js';
import { isIndividualsEnabled } from '../individuals/individuals.constants.js';
import { isBlockedBySchool } from '../../utils/school-access.js';
import { realtime } from '../realtime/realtime.js';
import { notifySecurityChanged } from '../notifications/notification.events.js';
import type {
  ChangeEmailInput,
  ChangeNameInput,
  ChangePasswordInput,
  LoginInput,
  StudentLoginInput,
} from './auth.schemas.js';

export type SessionDto = {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    globalRole: GlobalRole;
    globalRoles: GlobalRole[];
    schoolId?: string;
    schoolRole?: MembershipRole;
    /** Present on individual (B2C) learner sessions only (modules/individuals). */
    scope?: 'individual';
    learnerProfileId?: string;
  };
};

export type RequestMeta = { ip?: string; userAgent?: string };
type LoginMethod = 'PASSWORD' | 'STUDENT_CODE';
type IssueOptions = {
  audit?: { method: LoginMethod; meta: RequestMeta };
  /** Individual (B2C) learner session context (modules/individuals). */
  individual?: { learnerProfileId: string };
};

export type AccountSession = {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};

export type AccountLoginEvent = {
  id: string;
  createdAt: string;
  method: LoginMethod | 'UNKNOWN';
  ip: string | null;
  userAgent: string | null;
  schoolId: string | null;
};

export type AccountProfile = {
  user: {
    id: string;
    name: string;
    email: string;
    globalRole: GlobalRole;
    globalRoles: GlobalRole[];
    permissions: PlatformPermission[];
    avatarUrl: string | null;
    createdAt: string;
    updatedAt: string;
    memberships: Array<{
      schoolId: string;
      role: MembershipRole;
      classGroupId: string | null;
      studentCode: string | null;
      school: { name: string; code: string; liveDeliveryMode: string };
    }>;
  };
  sessions: AccountSession[];
  loginHistory: AccountLoginEvent[];
};

function buildContext(
  user: Pick<User, 'id' | 'globalRole'>,
  roles: GlobalRole[],
  membership?: { schoolId: string; role: MembershipRole },
): AuthContext {
  return {
    userId: user.id,
    globalRole: user.globalRole,
    globalRoles: roles,
    schoolId: membership?.schoolId,
    schoolRole: membership?.role,
  };
}

export async function issueSession(
  tx: Tx,
  user: User,
  membership?: { schoolId: string; role: MembershipRole },
  options: IssueOptions = {},
) {
  const roleLinks = await tx.userRole.findMany({
    where: { userId: user.id },
    select: { role: true },
  });
  const roles = effectiveGlobalRoles({
    globalRole: user.globalRole,
    globalRoles: roleLinks.map((link) => link.role),
  });

  const refreshToken = signRefreshToken(user.id);
  const stored = await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: tokenExpiry(refreshToken),
      ...(options.individual ? { learnerProfileId: options.individual.learnerProfileId } : {}),
    },
    select: { id: true },
  });

  // Let requireAuth identify the browser's own session without exposing the token hash.
  const accessToken = signAccessToken({
    ...buildContext(user, roles, membership),
    ...(options.individual
      ? { scope: 'individual', learnerProfileId: options.individual.learnerProfileId }
      : {}),
    sessionId: stored.id,
  });

  if (options.audit) {
    const { method, meta } = options.audit;
    await writeAudit(tx, {
      actorId: user.id,
      action: 'USER_LOGGED_IN',
      targetType: 'USER',
      targetId: user.id,
      schoolId: membership?.schoolId,
      metadata: {
        method,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
  }

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      globalRole: user.globalRole,
      globalRoles: roles,
      ...(membership ? { schoolId: membership.schoolId, schoolRole: membership.role } : {}),
      ...(options.individual
        ? { scope: 'individual', learnerProfileId: options.individual.learnerProfileId }
        : {}),
    },
  } satisfies SessionDto;
}

export async function login(input: LoginInput, meta: RequestMeta = {}): Promise<SessionDto> {
  return withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (!user || !(await comparePassword(input.password, user.passwordHash))) {
      throw unauthorized('الإيميل أو كلمة المرور غير صحيحة');
    }

    const memberships = await tx.schoolMembership.findMany({
      where: { userId: user.id, status: 'ACTIVE' },
      select: { schoolId: true, role: true, school: { select: { status: true } } },
      orderBy: { createdAt: 'asc' },
    });

    const usable = memberships.filter((m) => !isBlockedBySchool(m));
    const selected = input.schoolId
      ? usable.find((m) => m.schoolId === input.schoolId)
      : usable[0];
    const isPlatformStaff = user.globalRole !== 'NONE';
    const wanted = input.schoolId
      ? memberships.filter((m) => m.schoolId === input.schoolId)
      : memberships;
    if (!selected && !isPlatformStaff && wanted.some((m) => isBlockedBySchool(m))) {
      throw forbidden('المدرسة موقوفة حالياً. تواصل مع إدارة المدرسة.');
    }

    if (input.schoolId && !selected) {
      throw unauthorized('لا توجد صلاحية نشطة لهذه المدرسة');
    }

    // Students never authenticate with email/password; they use their generated code.
    if (selected?.role === 'STUDENT' || (!selected && memberships.some((m) => m.role === 'STUDENT'))) {
      throw unauthorized('يدخل الطلاب برمز الدخول الخاص بهم');
    }

    return issueSession(tx, user, selected, { audit: { method: 'PASSWORD', meta } });
  });
}

export async function studentLogin(input: StudentLoginInput, meta: RequestMeta = {}): Promise<SessionDto> {
  const code = normalizeStudentCode(input.code);
  // Online-guessing guard: per-code exponential lockout in front of the
  // lookup; failures are audited without ever storing the code itself.
  const key = `student:${code}`;
  assertAttemptAllowed(key);

  const membership = await withSystem((tx) =>
    tx.schoolMembership.findUnique({
      where: { studentCode: code },
      include: { user: true, school: { select: { status: true } } },
    }),
  );

  if (
    !membership ||
    membership.role !== 'STUDENT' ||
    membership.status !== 'ACTIVE' ||
    !membership.user
  ) {
    recordFailure(key);
    // Best-effort audit outside the failing path; the code value never enters the log.
    await withSystem((tx) =>
      writeAudit(tx, {
        action: 'STUDENT_LOGIN_FAILED',
        targetType: 'Auth',
        metadata: { ip: meta.ip ?? null, userAgent: meta.userAgent ?? null },
      }),
    ).catch(() => undefined);
    throw unauthorized('رمز الطالب غير صالح');
  }

  recordSuccess(key);
  if (isBlockedBySchool(membership)) throw forbidden('المدرسة موقوفة حالياً. تواصل مع إدارة المدرسة.');
  const user = membership.user;
  return withSystem((tx) =>
    issueSession(tx, user, {
      schoolId: membership.schoolId,
      role: membership.role,
    }, { audit: { method: 'STUDENT_CODE', meta } }),
  );
}

export async function refresh(refreshToken: string): Promise<SessionDto> {
  const { userId } = verifyRefreshToken(refreshToken);
  const tokenHash = hashToken(refreshToken);

  return withSystem(async (tx) => {
    const stored = await tx.refreshToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
      throw unauthorized('جلسة التحديث غير صالحة');
    }

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized();

    // Individual learner sessions keep their profile context only while
    // ownership still holds; otherwise the session dies here (plan v3.1,
    // correction 3). Staff/student refreshes behave exactly as before.
    let individual: { learnerProfileId: string } | undefined;
    if (stored.learnerProfileId) {
      // Kill switch: individual refreshes stop with the channel, while school
      // refreshes never consult it. The stored row is left untouched, so
      // re-enabling the channel resumes the session without data loss.
      if (!isIndividualsEnabled()) throw forbidden('الخدمة غير متاحة مؤقتاً');
      const profile = await tx.learnerProfile.findUnique({
        where: { id: stored.learnerProfileId },
        select: { id: true, userId: true },
      });
      if (!profile || profile.userId !== user.id) throw unauthorized('الجلسة منتهية');
      individual = { learnerProfileId: profile.id };
    }

    await tx.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const memberships = await tx.schoolMembership.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { schoolId: true, role: true, school: { select: { status: true } } },
      orderBy: { createdAt: 'asc' },
    });

    const usable = memberships.filter((m) => !isBlockedBySchool(m));
    if (!usable.length && memberships.length && user.globalRole === 'NONE') {
      throw unauthorized('المدرسة موقوفة حالياً');
    }
    return issueSession(tx, user, usable[0], { individual });
  });
}

export async function logout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  const sessionIds = await withSystem(async (tx) => {
    const tokens = await tx.refreshToken.findMany({
      where: { tokenHash, revokedAt: null },
      select: { id: true },
    });
    await tx.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tokens.map((token) => token.id);
  });
  for (const sessionId of sessionIds) realtime.closeSession(sessionId);
}

export async function getMe(userId: string) {
  return withSystem(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        globalRole: true,
        globalRoles: { select: { role: true }, orderBy: { createdAt: 'asc' } },
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
        memberships: {
          where: { status: 'ACTIVE' },
          select: {
            schoolId: true,
            role: true,
            classGroupId: true,
            studentCode: true,
            school: { select: { name: true, code: true, liveDeliveryMode: true } },
          },
        },
      },
    });
    if (!user) throw unauthorized();
    const roles = effectiveGlobalRoles({
      globalRole: user.globalRole,
      globalRoles: user.globalRoles.map((link) => link.role),
    });
    return {
      ...user,
      globalRoles: roles,
      permissions: permissionsForRoles(roles),
    };
  });
}

function loginMetadata(value: Prisma.JsonValue): Omit<AccountLoginEvent, 'id' | 'createdAt' | 'schoolId'> {
  const fallback = { method: 'UNKNOWN' as const, ip: null, userAgent: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const row = value as Record<string, unknown>;
  return {
    method: row.method === 'PASSWORD' || row.method === 'STUDENT_CODE' ? row.method : 'UNKNOWN',
    ip: typeof row.ip === 'string' ? row.ip : null,
    userAgent: typeof row.userAgent === 'string' ? row.userAgent : null,
  };
}

/** Active refresh tokens are the platform's open sessions; token hashes are never returned. */
export async function getAccount(userId: string, currentSessionId?: string): Promise<AccountProfile> {
  return withSystem(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        globalRole: true,
        globalRoles: { select: { role: true }, orderBy: { createdAt: 'asc' } },
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
        memberships: {
          where: { status: 'ACTIVE' },
          select: {
            schoolId: true,
            role: true,
            classGroupId: true,
            studentCode: true,
            school: { select: { name: true, code: true, liveDeliveryMode: true } },
          },
        },
      },
    });
    if (!user) throw unauthorized();

    const roles = effectiveGlobalRoles({
      globalRole: user.globalRole,
      globalRoles: user.globalRoles.map((link) => link.role),
    });

    const now = new Date();
    const [tokens, events] = await Promise.all([
      tx.refreshToken.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      tx.auditLog.findMany({
        where: { actorId: userId, action: 'USER_LOGGED_IN' },
        select: { id: true, createdAt: true, metadata: true, schoolId: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return {
      user: {
        ...user,
        globalRoles: roles,
        permissions: permissionsForRoles(roles),
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        memberships: user.memberships.map((membership) => ({
          ...membership,
          school: { ...membership.school, liveDeliveryMode: membership.school.liveDeliveryMode },
        })),
      },
      sessions: tokens.map((token) => ({
        id: token.id,
        createdAt: token.createdAt.toISOString(),
        expiresAt: token.expiresAt.toISOString(),
        current: token.id === currentSessionId,
      })),
      loginHistory: events.map((event) => ({
        id: event.id,
        createdAt: event.createdAt.toISOString(),
        schoolId: event.schoolId,
        ...loginMetadata(event.metadata),
      })),
    };
  });
}

export async function revokeOtherTokens(
  tx: Tx,
  userId: string,
  currentSessionId?: string,
): Promise<string[]> {
  const sessions = await tx.refreshToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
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

export async function changeName(userId: string, input: ChangeNameInput): Promise<{ name: string }> {
  const result = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized();
    if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw unauthorized('كلمة المرور الحالية غير صحيحة');
    }

    const name = input.name.trim();
    if (user.name === name) return { name: user.name };

    const updated = await tx.user.update({
      where: { id: userId },
      data: { name },
      select: { name: true },
    });
    await writeAudit(tx, {
      actorId: userId,
      action: 'USER_NAME_CHANGED',
      targetType: 'USER',
      targetId: userId,
      metadata: { from: user.name, to: name },
    });
    return updated;
  });
  await notifySecurityChanged(userId, 'تم تحديث اسم الحساب.').catch(() => undefined);
  return result;
}

export async function changeEmail(
  userId: string,
  input: ChangeEmailInput,
  currentSessionId?: string,
): Promise<{ email: string }> {
  const email = input.email.trim().toLowerCase();

  const result = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized();
    if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw unauthorized('كلمة المرور الحالية غير صحيحة');
    }
    if (user.email === email) return { email: user.email };

    const duplicate = await tx.user.findFirst({
      where: { email, id: { not: userId } },
      select: { id: true },
    });
    if (duplicate) throw conflict('الإيميل مستخدم بالفعل');

    try {
      const updated = await tx.user.update({
        where: { id: userId },
        data: { email },
        select: { email: true },
      });
      const revokedSessions = await revokeOtherTokens(tx, userId, currentSessionId);
      await writeAudit(tx, {
        actorId: userId,
        action: 'USER_EMAIL_CHANGED',
        targetType: 'USER',
        targetId: userId,
        metadata: { from: user.email, to: email, sessionsEnded: revokedSessions.length },
      });
      return { ...updated, revokedSessions };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('الإيميل مستخدم بالفعل');
      }
      throw error;
    }
  });
  if ('revokedSessions' in result) {
    for (const sessionId of result.revokedSessions) realtime.closeSession(sessionId);
  }
  await notifySecurityChanged(userId, 'تم تحديث الإيميل الخاص بحسابك.').catch(() => undefined);
  return { email: result.email };
}

export async function changePassword(
  userId: string,
  input: ChangePasswordInput,
  currentSessionId?: string,
): Promise<void> {
  const revokedSessions = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized();
    if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw unauthorized('كلمة المرور الحالية غير صحيحة');
    }
    if (await comparePassword(input.newPassword, user.passwordHash)) {
      throw conflict('كلمة المرور الجديدة مطابقة للحالية');
    }

    await tx.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    const revoked = await revokeOtherTokens(tx, userId, currentSessionId);
    await writeAudit(tx, {
      actorId: userId,
      action: 'USER_PASSWORD_CHANGED',
      targetType: 'USER',
      targetId: userId,
      metadata: { sessionsEnded: revoked.length },
    });
    return revoked;
  });
  for (const sessionId of revokedSessions) realtime.closeSession(sessionId);
  await notifySecurityChanged(userId, 'تم تغيير كلمة مرور حسابك.').catch(() => undefined);
}

export async function revokeSession(
  userId: string,
  sessionId: string,
  currentSessionId?: string,
): Promise<void> {
  await withSystem(async (tx) => {
    const token = await tx.refreshToken.findFirst({
      where: { id: sessionId, userId },
      select: { id: true, revokedAt: true, expiresAt: true },
    });
    if (!token) throw notFound('الجلسة غير موجودة');
    if (token.revokedAt || token.expiresAt <= new Date()) {
      throw badRequest('الجلسة غير نشطة');
    }
    if (sessionId === currentSessionId) {
      throw badRequest('لا يمكن إنهاء الجلسة الحالية؛ استخدم الخروج من الحساب');
    }

    await tx.refreshToken.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId: userId,
      action: 'USER_SESSION_REVOKED',
      targetType: 'USER',
      targetId: userId,
      metadata: { sessionId },
    });
  });
  realtime.closeSession(sessionId);
}

export async function revokeOtherSessions(
  userId: string,
  currentSessionId?: string,
): Promise<{ revoked: number }> {
  const revokedSessions = await withSystem(async (tx) => {
    const revoked = await revokeOtherTokens(tx, userId, currentSessionId);
    if (revoked.length > 0) {
      await writeAudit(tx, {
        actorId: userId,
        action: 'USER_SESSIONS_REVOKED',
        targetType: 'USER',
        targetId: userId,
        metadata: { sessionsEnded: revoked.length },
      });
    }
    return revoked;
  });
  for (const sessionId of revokedSessions) realtime.closeSession(sessionId);
  return { revoked: revokedSessions.length };
}
