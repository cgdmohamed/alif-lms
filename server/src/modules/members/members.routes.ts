import { Router } from 'express';
import {
  dbContext,
  requireActiveSchoolForWrite,
  requireAuth,
  requireSchoolAdminOrPlatform,
  requireSchoolParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  bulkMembersSchema,
  createClassSchema,
  createMemberSchema,
  importStudentsSchema,
  listClassesQuerySchema,
  listMembersQuerySchema,
  promoteClassSchema,
  promoteStudentsSchema,
  setMemberRoleSchema,
  setMemberStatusSchema,
  updateClassSchema,
  updateMemberSchema,
  type ListMembersRole,
} from './members.schemas.js';
import {
  bulkUpdateMembers,
  createClass,
  createMember,
  deleteClass,
  importStudents,
  listClasses,
  listMembers,
  promoteClass,
  promoteStudents,
  regenerateStudentCode,
  setStudentRole,
  setStudentStatus,
  updateClass,
  updateMember,
} from './members.service.js';

export const membersRouter = Router();

membersRouter.use(requireAuth);
membersRouter.use('/:schoolId', requireSchoolParamAccess, requireActiveSchoolForWrite);

membersRouter.get(
  '/:schoolId/classes',
  validate(listClassesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, q } = req.query as unknown as {
      page: number;
      pageSize: number;
      q?: string;
    };
    res.json(await listClasses(req.params.schoolId, dbContext(req), { page, pageSize }, q));
  }),
);

membersRouter.post(
  '/:schoolId/classes',
  requireSchoolAdminOrPlatform,
  validate(createClassSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createClass(req.params.schoolId, req.body, req.auth.userId));
  }),
);

membersRouter.patch(
  '/:schoolId/classes/:classId',
  requireSchoolAdminOrPlatform,
  validate(updateClassSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await updateClass(req.params.schoolId, req.params.classId, req.body, req.auth.userId),
    );
  }),
);

membersRouter.post(
  '/:schoolId/classes/:classId/promote',
  requireSchoolAdminOrPlatform,
  validate(promoteClassSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await promoteClass(req.params.schoolId, req.params.classId, req.body, req.auth.userId),
    );
  }),
);

membersRouter.delete(
  '/:schoolId/classes/:classId',
  requireSchoolAdminOrPlatform,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await deleteClass(req.params.schoolId, req.params.classId, req.auth.userId));
  }),
);

membersRouter.get(
  '/:schoolId/members',
  validate(listMembersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { role, page, pageSize, classGroupId } = req.query as unknown as {
      role?: ListMembersRole;
      page: number;
      pageSize: number;
      classGroupId?: string;
    };
    res.json(
      await listMembers(
        req.params.schoolId,
        dbContext(req),
        role,
        { page, pageSize },
        classGroupId,
      ),
    );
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

membersRouter.patch(
  '/:schoolId/members/:membershipId/status',
  requireSchoolAdminOrPlatform,
  validate(setMemberStatusSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await setStudentStatus(
        req.params.schoolId,
        req.params.membershipId,
        req.body,
        req.auth.userId,
        req.auth.sessionId,
      ),
    );
  }),
);

membersRouter.patch(
  '/:schoolId/members/:membershipId/role',
  requireSchoolAdminOrPlatform,
  validate(setMemberRoleSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await setStudentRole(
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
  '/:schoolId/members/bulk',
  requireSchoolAdminOrPlatform,
  validate(bulkMembersSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await bulkUpdateMembers(
        req.params.schoolId,
        req.body,
        req.auth.userId,
        req.auth.sessionId,
      ),
    );
  }),
);

membersRouter.post(
  '/:schoolId/members/promote',
  requireSchoolAdminOrPlatform,
  validate(promoteStudentsSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await promoteStudents(req.params.schoolId, req.body, req.auth.userId),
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
