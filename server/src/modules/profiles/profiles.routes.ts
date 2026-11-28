import { Router, type Request } from 'express';
import {
  dbContext,
  requireAuth,
  requireSchoolManagerOrSchoolAdmin,
  requireSchoolManagerParamAccess,
  requireSchoolParamAccess,
  requireSchoolStaff,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import type { DbContext } from '../../db.js';
import { getMyProfile, getSchoolProfile, getStudentProfile } from './profiles.service.js';

/** Student-facing self view, mounted at /profiles. */
export const profilesRouter = Router();
profilesRouter.use(requireAuth);

profilesRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    res.json(await getMyProfile(dbContext(req)));
  }),
);

/**
 * Staff views. Guards are applied per-route (not at router level) because this
 * router is mounted at /schools alongside other routers that have their own
 * access rules.
 */
export const schoolProfilesRouter = Router();

const staffGuards = [requireAuth, requireSchoolParamAccess, requireSchoolStaff] as const;

function schoolContext(req: Request): DbContext {
  return { ...dbContext(req), schoolId: req.params.schoolId };
}

schoolProfilesRouter.get(
  '/:schoolId/profiles/students/:membershipId',
  ...staffGuards,
  asyncHandler(async (req, res) => {
    res.json(
      await getStudentProfile(
        schoolContext(req),
        req.params.schoolId,
        req.params.membershipId,
      ),
    );
  }),
);

schoolProfilesRouter.get(
  '/:schoolId/profiles/school',
  requireAuth,
  requireSchoolManagerParamAccess,
  requireSchoolManagerOrSchoolAdmin,
  asyncHandler(async (req, res) => {
    res.json(await getSchoolProfile(schoolContext(req), req.params.schoolId));
  }),
);
