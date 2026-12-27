import { Router } from 'express';
import { requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { marketingConfigSchema } from './settings.schemas.js';
import { getMarketingConfig, resetMarketingConfig, saveMarketingConfig } from './settings.service.js';

export const settingsRouter = Router();

/** Public read so the marketing site renders sections managed in General Settings. */
settingsRouter.get(
  '/marketing',
  asyncHandler(async (_req, res) => {
    res.json(await getMarketingConfig());
  }),
);

/** Owner-only writes for public page sections. */
settingsRouter.put(
  '/marketing',
  requireAuth,
  requirePlatformOwner,
  validate(marketingConfigSchema),
  asyncHandler(async (req, res) => {
    res.json(await saveMarketingConfig(req.auth!.userId, req.body));
  }),
);

settingsRouter.post(
  '/marketing/reset',
  requireAuth,
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    res.json(await resetMarketingConfig(req.auth!.userId));
  }),
);
