import { MembershipRole, SchoolStatus } from '@prisma/client';
import type { RequestHandler } from 'express';
import { withSystem, type DbContext } from '../db.js';
import type { AccessTokenPayload, CustomerAuthContext } from '../types/auth.js';
import { forbidden, notFound, unauthorized } from '../utils/http-error.js';
import {
  verifyAccessToken,
  verifyCustomerAccessToken,
  type CustomerAccessTokenPayload,
} from '../utils/jwt.js';
import { isBlockedBySchool } from '../utils/school-access.js';
import { isIndividualsEnabled } from '../modules/individuals/individuals.constants.js';
import {
  hasPlatformPermission,
  type PlatformPermission,
} from '../utils/permissions.js';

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

  // Kill switch (unified plan §12): individual tokens stop working the moment
  // the channel is disabled. School tokens carry no individual scope and are
  // never blocked here, so disabling the channel leaves school sessions alone.
  if (auth.scope === 'individual' && !isIndividualsEnabled()) {
    next(forbidden('الخدمة غير متاحة مؤقتاً'));
    return;
  }

  try {
    // Revoked/expired refresh sessions must stop working immediately, not only
    // at the next refresh. Older access tokens without a session id still pass.
    // Global and school roles are both re-read so demotions take effect on the
    // next request, not at the next login.
    const state = await withSystem(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: auth.userId },
        select: {
          globalRole: true,
          globalRoles: { select: { role: true } },
        },
      });
      if (!user) return { user: null, session: null, membership: null };
      const session = auth.sessionId
        ? await tx.refreshToken.findFirst({
            where: {
              id: auth.sessionId,
              userId: auth.userId,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
            select: { id: true },
          })
        : null;
      const membership = auth.schoolId
        ? await tx.schoolMembership.findFirst({
            where: { userId: auth.userId, schoolId: auth.schoolId, status: 'ACTIVE' },
            select: { role: true, school: { select: { isDirectTenant: true, status: true } } },
          })
        : null;
      return { user, session, membership };
    });

    if (!state.user) {
      next(unauthorized('المستخدم غير موجود'));
      return;
    }
    if (auth.sessionId && !state.session) {
      next(unauthorized('الجلسة منتهية'));
      return;
    }
    auth.globalRole = state.user.globalRole;
    auth.globalRoles = state.user.globalRoles.map((link) => link.role);

    if (!auth.schoolId) {
      next();
      return;
    }
    if (state.membership && isBlockedBySchool(state.membership) && auth.globalRole === 'NONE') {
      next(unauthorized('المدرسة موقوفة حالياً'));
      return;
    }
    if (state.membership && !isBlockedBySchool(state.membership)) {
      auth.schoolRole = state.membership.role;
      // Runtime-only flag (never signed): drives the D11 restrictive policies
      // and the direct-tenant branches in discovery and playback.
      auth.isDirectTenant = state.membership.school.isDirectTenant;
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

/** Static-matrix platform guard; non-owner roles never bypass RLS through this. */
export function requirePlatformPermission(permission: PlatformPermission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (!hasPlatformPermission(req.auth, permission)) {
      next(forbidden('هذا الإجراء غير مسموح لدورك'));
      return;
    }
    next();
  };
}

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

/** School profile management: platform owner/operations or that school's admin. */
export const requireSchoolManagerOrSchoolAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (
    req.auth.globalRole === 'PLATFORM_OWNER' ||
    hasPlatformPermission(req.auth, 'SCHOOL_MANAGE')
  ) {
    next();
    return;
  }
  if (req.auth.schoolId && req.auth.schoolRole === 'SCHOOL_ADMIN') {
    next();
    return;
  }
  next(forbidden('هذا الإجراء لأدمن المدرسة أو مديري المنصة فقط'));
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
  auth?: {
    userId: string;
    globalRole: string;
    schoolId?: string;
    schoolRole?: MembershipRole;
    isDirectTenant?: boolean;
  };
}): DbContext {
  if (!req.auth) throw unauthorized();
  return {
    userId: req.auth.userId,
    schoolId: req.auth.schoolId,
    schoolRole: req.auth.schoolRole,
    isPlatform: req.auth.globalRole === 'PLATFORM_OWNER',
    isDirect: req.auth.isDirectTenant === true,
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

/** School management reads: also lets platform staff with SCHOOL_MANAGE inspect any tenant. */
export const requireSchoolManagerParamAccess: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (
    req.auth.globalRole === 'PLATFORM_OWNER' ||
    hasPlatformPermission(req.auth, 'SCHOOL_MANAGE')
  ) {
    next();
    return;
  }
  if (req.auth.schoolId !== req.params.schoolId) {
    next(forbidden('لا توجد صلاحية على هذه المدرسة'));
    return;
  }
  next();
};

/** Privileged school-management reads: platform staff or that school's admin only. */
export const requireSchoolManagerRead: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (
    req.auth.globalRole === 'PLATFORM_OWNER' ||
    hasPlatformPermission(req.auth, 'SCHOOL_MANAGE')
  ) {
    next();
    return;
  }
  if (
    req.auth.schoolId === req.params.schoolId &&
    req.auth.schoolRole === MembershipRole.SCHOOL_ADMIN
  ) {
    next();
    return;
  }
  next(forbidden('هذا الإجراء لأدمن المدرسة أو مديري المنصة فقط'));
};

/**
 * School-scoped writes are blocked while the tenant is suspended or closed.
 * Reads stay available so staff can still inspect history and profile data.
 */
export const requireActiveSchoolParam: RequestHandler = async (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  try {
    const school = await withSystem((tx) =>
      tx.school.findUnique({
        where: { id: req.params.schoolId },
        select: { status: true },
      }),
    );
    if (!school) {
      next(notFound('المدرسة غير موجودة'));
      return;
    }
    if (school.status !== SchoolStatus.ACTIVE) {
      next(forbidden('المدرسة غير نشطة؛ لا يمكن إجراء تعديلات عليها'));
      return;
    }
    next();
  } catch {
    next(unauthorized('تعذر التحقق من حالة المدرسة'));
  }
};

/** Router-level helper: applies the lifecycle gate only to write methods. */
export const requireActiveSchoolForWrite: RequestHandler = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  void requireActiveSchoolParam(req, res, next);
};

export function requireAuthContext(req: { auth?: { userId: string; schoolId?: string } }) {
  if (!req.auth) throw unauthorized();
  if (!req.auth.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  return { userId: req.auth.userId, schoolId: req.auth.schoolId };
}

/**
 * Buyer sessions (modules/individuals): a distinct token surface
 * (`scope: 'customer'`) that requireAuth rejects and vice versa. The refresh
 * row is re-checked per request so revocation takes effect immediately.
 */
export const requireCustomer: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(unauthorized());
    return;
  }

  let auth: CustomerAccessTokenPayload;
  try {
    auth = verifyCustomerAccessToken(header.slice(7));
  } catch {
    next(unauthorized('التوكن غير صالح أو منتهي'));
    return;
  }
  req.customer = { customerId: auth.customerId, sessionId: auth.sessionId } satisfies CustomerAuthContext;

  try {
    const session = await withSystem((tx) =>
      tx.customerRefreshToken.findFirst({
        where: {
          id: auth.sessionId,
          customerId: auth.customerId,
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
    next();
  } catch {
    // Fail closed without exposing database errors to the client.
    next(unauthorized('تعذر التحقق من صلاحيات الجلسة'));
  }
};
