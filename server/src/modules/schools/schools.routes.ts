import { Router } from 'express';
import {
  requireAuth,
  requirePlatformOwner,
  requireSchoolAdminOrPlatform,
  requireSchoolParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { conflict, unauthorized } from '../../utils/http-error.js';
import {
  createSchoolSchema,
  listSchoolsQuerySchema,
  updateSchoolSchema,
} from './schools.schemas.js';
import {
  createSchool,
  getSchool,
  isUniqueViolation,
  listSchools,
  updateSchool,
} from './schools.service.js';

export const schoolsRouter = Router();

// Guards are per-route: a router-level owner guard would also intercept every
// other router mounted at /schools (members, assignments, profiles) and block
// school admins and teachers from their read-only views.
const ownerGuards = [requireAuth, requirePlatformOwner] as const;

schoolsRouter.get(
  '/',
  ...ownerGuards,
  validate(listSchoolsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listSchools(req.query as unknown as { page: number; pageSize: number }));
  }),
);

schoolsRouter.post(
  '/',
  ...ownerGuards,
  validate(createSchoolSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    try {
      const school = await createSchool(req.body, req.auth.userId);
      res.status(201).json(school);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('كود المدرسة مستخدم بالفعل');
      }
      throw error;
    }
  }),
);

schoolsRouter.patch(
  '/:schoolId',
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolAdminOrPlatform,
  validate(updateSchoolSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await updateSchool(req.params.schoolId, req.body, req.auth.userId));
  }),
);

schoolsRouter.get(
  '/:id',
  ...ownerGuards,
  asyncHandler(async (req, res) => {
    res.json(await getSchool(req.params.id));
  }),
);
