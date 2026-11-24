import { MembershipRole } from '@prisma/client';
import type { RequestHandler } from 'express';
import { withSystem, type DbContext } from '../db.js';
import type { AccessTokenPayload } from '../types/auth.js';
import { forbidden, unauthorized } from '../utils/http-error.js';
import { verifyAccessToken } from '../utils/jwt.js';

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(unauthorized());
    return;
  }

  let auth: AccessTokenPayload;
  try {
    auth = verifyAccessToken(header.slice(7));
  } catch {
    next(unauthorized('التوكن غير صالح أو منتهي'));
    return;
  }
  req.auth = auth;

  try {
    // Revoked/expired refresh sessions must stop working immediately, not only
    // at the next refresh. Older access tokens without a session id still pass.
    if (auth.sessionId) {
      const session = await withSystem((tx) =>
        tx.refreshToken.findFirst({
          where: {
            id: auth.sessionId,
            userId: auth.userId,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        }),
      );
      if (!session) {
        next(unauthorized('الجلسة منتهية'));
        return;
      }
    }

    // The token's school role can be stale. Re-read the active membership on every
    // request so demotions and removals take effect without waiting for re-login.
    if (!auth.schoolId) {
      next();
      return;
    }
    const membership = await withSystem((tx) =>
      tx.schoolMembership.findFirst({
        where: { userId: auth.userId, schoolId: auth.schoolId, status: 'ACTIVE' },
        select: { role: true },
      }),
    );
    if (membership) {
      auth.schoolRole = membership.role;
    } else if (auth.globalRole === 'PLATFORM_OWNER') {
      // Owner flows rely on carrying the school id even without a membership.
      delete auth.schoolRole;
    } else {
      delete auth.schoolId;
      delete auth.schoolRole;
    }
    next();
  } catch {
    // Fail closed without exposing database errors to the client.
    next(unauthorized('تعذر التحقق من صلاحيات الجلسة'));
  }
};

export const requirePlatformOwner: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (req.auth.globalRole !== 'PLATFORM_OWNER') {
    next(forbidden('هذا الإجراء لمدير المنصة فقط'));
    return;
  }
  next();
};

export function requireSchoolRole(...roles: MembershipRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (!req.auth.schoolId || !req.auth.schoolRole) {
      next(forbidden('لا يوجد سياق مدرسة في هذه الجلسة'));
      return;
    }
    if (roles.length > 0 && !roles.includes(req.auth.schoolRole)) {
      next(forbidden());
      return;
    }
    next();
  };
}

/** Mutations on school-owned data: platform owner or that school's admin only. */
export const requireSchoolAdminOrPlatform: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (req.auth.globalRole === 'PLATFORM_OWNER') {
    next();
    return;
  }
  if (!req.auth.schoolId || req.auth.schoolRole !== 'SCHOOL_ADMIN') {
    next(forbidden('هذا الإجراء لأدمن المدرسة أو مدير المنصة فقط'));
    return;
  }
  next();
};

/** Read-only school data: platform owner, school admin or school teacher. */
export const requireSchoolStaff: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (req.auth.globalRole === 'PLATFORM_OWNER') {
    next();
    return;
  }
  if (
    !req.auth.schoolId ||
    (req.auth.schoolRole !== MembershipRole.SCHOOL_ADMIN &&
      req.auth.schoolRole !== MembershipRole.SCHOOL_TEACHER)
  ) {
    next(forbidden('هذا الإجراء لأدمن المدرسة أو المعلمين فقط'));
    return;
  }
  next();
};

export function dbContext(req: {
  auth?: { userId: string; globalRole: string; schoolId?: string; schoolRole?: MembershipRole };
}): DbContext {
  if (!req.auth) throw unauthorized();
  return {
    userId: req.auth.userId,
    schoolId: req.auth.schoolId,
    schoolRole: req.auth.schoolRole,
    isPlatform: req.auth.globalRole === 'PLATFORM_OWNER',
  };
}

export const requireSchoolParamAccess: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (req.auth.globalRole === 'PLATFORM_OWNER') {
    next();
    return;
  }
  if (req.auth.schoolId !== req.params.schoolId) {
    next(forbidden('لا توجد صلاحية على هذه المدرسة'));
    return;
  }
  next();
};

export function requireAuthContext(req: { auth?: { userId: string; schoolId?: string } }) {
  if (!req.auth) throw unauthorized();
  if (!req.auth.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  return { userId: req.auth.userId, schoolId: req.auth.schoolId };
}
