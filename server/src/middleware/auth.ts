import type { MembershipRole } from '@prisma/client';
import type { RequestHandler } from 'express';
import type { DbContext } from '../db.js';
import { forbidden, unauthorized } from '../utils/http-error.js';
import { verifyAccessToken } from '../utils/jwt.js';

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(unauthorized());
    return;
  }
  try {
    req.auth = verifyAccessToken(header.slice(7));
    next();
  } catch {
    next(unauthorized('التوكن غير صالح أو منتهي'));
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
