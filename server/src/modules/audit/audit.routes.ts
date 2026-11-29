import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { forbidden } from '../../utils/http-error.js';
import { auditLogQuerySchema, type AuditLogQuery } from './audit.schemas.js';
import { listAuditLogs } from './audit.service.js';

export const auditRouter = Router();

/** No new static permission: owner sees all, school admin sees own school. */
const requireAuditRead: RequestHandler = (req, _res, next) => {
  const auth = req.auth;
  if (!auth) {
    next(forbidden());
    return;
  }
  if (
    auth.globalRole !== 'PLATFORM_OWNER' &&
    !(auth.schoolId && auth.schoolRole === 'SCHOOL_ADMIN')
  ) {
    next(forbidden('سجل التدقيق متاح لمدير المنصة وأدمن المدرسة فقط'));
    return;
  }
  next();
};

auditRouter.get(
  '/',
  requireAuth,
  requireAuditRead,
  validate(auditLogQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await listAuditLogs(req.auth, req.query as unknown as AuditLogQuery));
  }),
);
