import { MembershipRole } from '@prisma/client';
import { Router } from 'express';
import {
  dbContext,
  requireAuth,
  requireSchoolAdminOrPlatform,
  requireSchoolParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  createClassSchema,
  createMemberSchema,
  importStudentsSchema,
} from './members.schemas.js';
import {
  createClass,
  createMember,
  importStudents,
  listClasses,
  listMembers,
} from './members.service.js';

export const membersRouter = Router();

membersRouter.use(requireAuth);
membersRouter.use('/:schoolId', requireSchoolParamAccess);

membersRouter.get(
  '/:schoolId/classes',
  asyncHandler(async (req, res) => {
    res.json(await listClasses(req.params.schoolId, dbContext(req)));
  }),
);

membersRouter.post(
  '/:schoolId/classes',
  requireSchoolAdminOrPlatform,
  validate(createClassSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createClass(req.params.schoolId, req.body));
  }),
);

membersRouter.get(
  '/:schoolId/members',
  asyncHandler(async (req, res) => {
    const role = req.query.role as MembershipRole | undefined;
    res.json(await listMembers(req.params.schoolId, dbContext(req), role));
  }),
);

membersRouter.post(
  '/:schoolId/members',
  requireSchoolAdminOrPlatform,
  validate(createMemberSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createMember(req.params.schoolId, req.body, req.auth.userId));
  }),
);

membersRouter.post(
  '/:schoolId/members/import',
  requireSchoolAdminOrPlatform,
  validate(importStudentsSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await importStudents(req.params.schoolId, req.body, req.auth.userId));
  }),
);
