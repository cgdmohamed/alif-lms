import { Router } from 'express';
import { requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { conflict, unauthorized } from '../../utils/http-error.js';
import { createSchoolSchema, listSchoolsQuerySchema } from './schools.schemas.js';
import { createSchool, getSchool, isUniqueViolation, listSchools } from './schools.service.js';

export const schoolsRouter = Router();

schoolsRouter.use(requireAuth, requirePlatformOwner);

schoolsRouter.get(
  '/',
  validate(listSchoolsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listSchools(req.query as unknown as { page: number; pageSize: number }));
  }),
);

schoolsRouter.post(
  '/',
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

schoolsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(await getSchool(req.params.id));
  }),
);
