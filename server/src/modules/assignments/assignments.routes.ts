import { Router } from 'express';
import {
  dbContext,
  requireActiveSchoolForWrite,
  requireAuth,
  requireSchoolAdminOrPlatform,
  requireSchoolParamAccess,
  requireSchoolStaff,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  assignmentQuerySchema,
  createAssignmentSchema,
  seatQuerySchema,
} from './assignments.schemas.js';
import {
  createAssignment,
  deleteAssignment,
  getAssignmentSeatUsage,
  listAssignments,
} from './assignments.service.js';

export const assignmentsRouter = Router();

assignmentsRouter.use(requireAuth);
assignmentsRouter.use('/:schoolId', requireSchoolParamAccess, requireActiveSchoolForWrite);

assignmentsRouter.get(
  '/:schoolId/assignments/seats',
  requireSchoolStaff,
  validate(seatQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { courseId } = req.query as { courseId: string };
    res.json(await getAssignmentSeatUsage(req.params.schoolId, courseId, dbContext(req)));
  }),
);

assignmentsRouter.get(
  '/:schoolId/assignments',
  requireSchoolStaff,
  validate(assignmentQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { courseId, page, pageSize } = req.query as unknown as {
      courseId?: string;
      page: number;
      pageSize: number;
    };
    res.json(
      await listAssignments(req.params.schoolId, dbContext(req), courseId, { page, pageSize }),
    );
  }),
);

assignmentsRouter.post(
  '/:schoolId/assignments',
  requireSchoolAdminOrPlatform,
  validate(createAssignmentSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res
      .status(201)
      .json(await createAssignment(req.params.schoolId, req.body, req.auth.userId));
  }),
);

assignmentsRouter.delete(
  '/:schoolId/assignments/:id',
  requireSchoolAdminOrPlatform,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await deleteAssignment(req.params.schoolId, req.params.id, req.auth.userId));
  }),
);
