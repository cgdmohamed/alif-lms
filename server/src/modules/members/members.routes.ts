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
  listClassesQuerySchema,
  listMembersQuerySchema,
  updateMemberSchema,
  type ListMembersRole,
} from './members.schemas.js';
import {
  createClass,
  createMember,
  importStudents,
  listClasses,
  listMembers,
  regenerateStudentCode,
  updateMember,
} from './members.service.js';

export const membersRouter = Router();

membersRouter.use(requireAuth);
membersRouter.use('/:schoolId', requireSchoolParamAccess);

membersRouter.get(
  '/:schoolId/classes',
  validate(listClassesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listClasses(
        req.params.schoolId,
        dbContext(req),
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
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
  validate(listMembersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { role, page, pageSize } = req.query as unknown as {
      role?: ListMembersRole;
      page: number;
      pageSize: number;
    };
    res.json(await listMembers(req.params.schoolId, dbContext(req), role, { page, pageSize }));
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

membersRouter.patch(
  '/:schoolId/members/:membershipId',
  requireSchoolAdminOrPlatform,
  validate(updateMemberSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await updateMember(
        req.params.schoolId,
        req.params.membershipId,
        req.body,
        req.auth.userId,
        req.auth.sessionId,
      ),
    );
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

membersRouter.post(
  '/:schoolId/members/:membershipId/student-code',
  requireSchoolAdminOrPlatform,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await regenerateStudentCode(req.params.schoolId, req.params.membershipId, req.auth.userId),
    );
  }),
);
