import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import { loginSchema, refreshSchema, studentLoginSchema } from './auth.schemas.js';
import { getMe, login, logout, refresh, studentLogin } from './auth.service.js';

export const authRouter = Router();

authRouter.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    res.json(await login(req.body));
  }),
);

authRouter.post(
  '/student-login',
  validate(studentLoginSchema),
  asyncHandler(async (req, res) => {
    res.json(await studentLogin(req.body));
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
