import { Router } from 'express';
import { requireAuth, requirePlatformPermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  createInstructorSchema,
  listInstructorAssignmentsQuerySchema,
  listInstructorsQuerySchema,
  updateInstructorContextSchema,
  type ListInstructorAssignmentsQuery,
  type ListInstructorsQuery,
} from './instructor.schemas.js';
import {
  createInstructor,
  deactivateInstructor,
  getInstructorProfile,
  listInstructorAssignments,
  listInstructors,
  updateInstructorContext,
} from './instructor.service.js';

export const instructorRouter = Router();

instructorRouter.use(requireAuth);

instructorRouter.get(
  '/',
  requirePlatformPermission('STAFF_READ'),
  validate(listInstructorsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listInstructors(req.query as unknown as ListInstructorsQuery));
  }),
);

instructorRouter.post(
  '/',
  requirePlatformPermission('STAFF_CREATE'),
  validate(createInstructorSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createInstructor(req.body, req.auth));
  }),
);

instructorRouter.patch(
  '/:userId/context',
  requirePlatformPermission('STAFF_UPDATE'),
  validate(updateInstructorContextSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await updateInstructorContext(req.params.userId, req.body, req.auth));
  }),
);

instructorRouter.post(
  '/:userId/deactivate',
  requirePlatformPermission('STAFF_DEACTIVATE'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await deactivateInstructor(req.params.userId, req.auth));
  }),
);

// 360 and assignment history have custom authorization: the instructor
// themselves and related school staff may read them without STAFF_READ.
instructorRouter.get(
  '/:userId/360',
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await getInstructorProfile(req.params.userId, req.auth));
  }),
);

instructorRouter.get(
  '/:userId/assignments',
  validate(listInstructorAssignmentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await listInstructorAssignments(
        req.params.userId,
        req.query as unknown as ListInstructorAssignmentsQuery,
        req.auth,
      ),
    );
  }),
);
