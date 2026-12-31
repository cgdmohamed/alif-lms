import { Router } from 'express';
import { requireAuth, requirePlatformOwner, requirePlatformPermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  createStaffSchema,
  listStaffQuerySchema,
  updateStaffSchema,
  type ListStaffQuery,
} from './staff.schemas.js';
import { createStaff, deactivateStaff, listStaff, updateStaff } from './staff.service.js';
import { setStaffDeletion } from '../privacy/account-deletion.service.js';

export const staffRouter = Router();

staffRouter.use(requireAuth);

staffRouter.get(
  '/',
  requirePlatformPermission('STAFF_READ'),
  validate(listStaffQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listStaff(req.query as unknown as ListStaffQuery));
  }),
);

staffRouter.post(
  '/',
  requirePlatformPermission('STAFF_CREATE'),
  validate(createStaffSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createStaff(req.body, req.auth));
  }),
);

staffRouter.patch(
  '/:userId',
  requirePlatformPermission('STAFF_UPDATE'),
  validate(updateStaffSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await updateStaff(req.params.userId, req.body, req.auth));
  }),
);

// Only the owner can schedule removal of a former staff member's personal data.
for (const [method, requested] of [['post', true], ['delete', false]] as const) {
  staffRouter[method](
    '/:userId/deletion-request',
    requirePlatformOwner,
    asyncHandler(async (req, res) => {
      if (!req.auth) return;
      res.json(await setStaffDeletion(req.params.userId, requested, req.auth.userId));
    }),
  );
}

staffRouter.post(
  '/:userId/deactivate',
  requirePlatformPermission('STAFF_DEACTIVATE'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await deactivateStaff(req.params.userId, req.auth));
  }),
);
