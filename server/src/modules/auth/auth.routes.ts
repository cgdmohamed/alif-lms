import type { Request } from 'express';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import {
  changeEmailSchema,
  changeNameSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  loginSchema,
  refreshSchema,
  revokeSessionSchema,
  studentLoginSchema,
} from './auth.schemas.js';
import {
  changeEmail,
  changeName,
  changePassword,
  getAccount,
  getMe,
  login,
  logout,
  refresh,
  revokeOtherSessions,
  revokeSession,
  studentLogin,
  type RequestMeta,
} from './auth.service.js';
import { requestStaffPasswordReset, resetStaffPassword } from './password-reset.service.js';

export const authRouter = Router();

function requestMeta(req: Request): RequestMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = typeof forwarded === 'string' ? forwarded.split(',')[0] : req.ip;
  const userAgent = req.headers['user-agent'];
  return {
    ip: rawIp?.trim().slice(0, 64) || undefined,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 300) : undefined,
  };
}

authRouter.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    res.json(await login(req.body, requestMeta(req)));
  }),
);

authRouter.post(
  '/student-login',
  validate(studentLoginSchema),
  asyncHandler(async (req, res) => {
    res.json(await studentLogin(req.body, requestMeta(req)));
  }),
);

authRouter.post(
  '/forgot-password',
  validate(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    res.json(await requestStaffPasswordReset(req.body.email));
  }),
);

authRouter.post(
  '/reset-password',
  validate(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    await resetStaffPassword(req.body.token, req.body.newPassword);
    res.status(204).send();
  }),
);

authRouter.post(
  '/refresh',
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    res.json(await refresh(req.body.refreshToken));
  }),
);

authRouter.post(
  '/logout',
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    await logout(req.body.refreshToken);
    res.status(204).send();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await getMe(req.auth.userId));
  }),
);

authRouter.get(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await getAccount(req.auth.userId, req.auth.sessionId));
  }),
);

authRouter.patch(
  '/profile/name',
  requireAuth,
  validate(changeNameSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await changeName(req.auth.userId, req.body));
  }),
);

authRouter.patch(
  '/profile/email',
  requireAuth,
  validate(changeEmailSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await changeEmail(req.auth.userId, req.body, req.auth.sessionId));
  }),
);

authRouter.post(
  '/profile/password',
  requireAuth,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    await changePassword(req.auth.userId, req.body, req.auth.sessionId);
    res.status(204).send();
  }),
);

authRouter.post(
  '/profile/sessions/revoke-others',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await revokeOtherSessions(req.auth.userId, req.auth.sessionId));
  }),
);

authRouter.post(
  '/profile/sessions/revoke',
  requireAuth,
  validate(revokeSessionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    await revokeSession(req.auth.userId, req.body.sessionId, req.auth.sessionId);
    res.status(204).send();
  }),
);
