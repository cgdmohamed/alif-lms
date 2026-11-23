import type { GlobalRole, MembershipRole, User } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { unauthorized } from '../../utils/http-error.js';
import { comparePassword } from '../../utils/password.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  tokenExpiry,
  verifyRefreshToken,
} from '../../utils/jwt.js';
import type { AuthContext } from '../../types/auth.js';
import { normalizeStudentCode } from '../../utils/student-code.js';
import type { LoginInput, StudentLoginInput } from './auth.schemas.js';

export type SessionDto = {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    globalRole: GlobalRole;
    schoolId?: string;
    schoolRole?: MembershipRole;
  };
};

function buildContext(
  user: Pick<User, 'id' | 'globalRole'>,
  membership?: { schoolId: string; role: MembershipRole },
): AuthContext {
  return {
    userId: user.id,
    globalRole: user.globalRole,
    schoolId: membership?.schoolId,
    schoolRole: membership?.role,
  };
}

async function issueSession(
  tx: Tx,
  user: User,
  membership?: { schoolId: string; role: MembershipRole },
) {
  const auth = buildContext(user, membership);
  const accessToken = signAccessToken(auth);
  const refreshToken = signRefreshToken(user.id);

  await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: tokenExpiry(refreshToken),
    },
  });

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      globalRole: user.globalRole,
      ...(membership ? { schoolId: membership.schoolId, schoolRole: membership.role } : {}),
    },
  } satisfies SessionDto;
}

export async function login(input: LoginInput): Promise<SessionDto> {
  return withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (!user || !(await comparePassword(input.password, user.passwordHash))) {
      throw unauthorized('الإيميل أو كلمة المرور غير صحيحة');
    }

    const memberships = await tx.schoolMembership.findMany({
      where: { userId: user.id, status: 'ACTIVE' },
      select: { schoolId: true, role: true },
      orderBy: { createdAt: 'asc' },
    });

    const selected = input.schoolId
      ? memberships.find((m) => m.schoolId === input.schoolId)
      : memberships[0];

    if (input.schoolId && !selected) {
      throw unauthorized('لا توجد صلاحية نشطة لهذه المدرسة');
    }

    // Students never authenticate with email/password; they use their generated code.
    if (selected?.role === 'STUDENT' || (!selected && memberships.some((m) => m.role === 'STUDENT'))) {
      throw unauthorized('يدخل الطلاب برمز الدخول الخاص بهم');
    }

    return issueSession(tx, user, selected);
  });
}

export async function studentLogin(input: StudentLoginInput): Promise<SessionDto> {
  const code = normalizeStudentCode(input.code);

  return withSystem(async (tx) => {
    const membership = await tx.schoolMembership.findUnique({
      where: { studentCode: code },
      include: { user: true },
    });

    if (
      !membership ||
      membership.role !== 'STUDENT' ||
      membership.status !== 'ACTIVE' ||
      !membership.user
    ) {
      throw unauthorized('رمز الطالب غير صالح');
    }

    return issueSession(tx, membership.user, {
      schoolId: membership.schoolId,
      role: membership.role,
    });
  });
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

    await tx.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const memberships = await tx.schoolMembership.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { schoolId: true, role: true },
      orderBy: { createdAt: 'asc' },
    });

    return issueSession(tx, user, memberships[0]);
  });
}

export async function logout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  await withSystem(async (tx) => {
    await tx.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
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
        avatarUrl: true,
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
    return user;
  });
}
