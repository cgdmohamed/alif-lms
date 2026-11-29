import { Router } from 'express';
import { requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { getMonitoringStatus } from './monitoring.service.js';

export const monitoringRouter = Router();

/** Owner-only diagnostics; no new static permission or config is exposed. */
monitoringRouter.get(
  '/',
  requireAuth,
  requirePlatformOwner,
  asyncHandler(async (_req, res) => {
    res.json(await getMonitoringStatus());
  }),
);
