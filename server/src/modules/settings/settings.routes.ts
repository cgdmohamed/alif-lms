import { Router } from 'express';
import { requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { badRequest } from '../../utils/http-error.js';
import { coverTypeForFilename, coverUpload } from '../library/cover-upload.js';
import { publicMediaUrl } from '../library/video-upload.js';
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

/** Owner-only upload for hero backgrounds and section screenshots (image or video). */
settingsRouter.post(
  '/marketing/upload',
  requireAuth,
  requirePlatformOwner,
  coverUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('لم يُرفع أي ملف');
    res.status(201).json({
      url: publicMediaUrl(req.file.filename),
      type: coverTypeForFilename(req.file.filename),
    });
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
