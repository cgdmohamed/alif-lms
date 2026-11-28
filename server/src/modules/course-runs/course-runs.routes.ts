import { Router } from 'express';
import {
  dbContext,
  requireActiveSchoolForWrite,
  requireAuth,
  requireSchoolManagerOrSchoolAdmin,
  requireSchoolManagerParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  addRunInstructorsSchema,
  addRunMembersSchema,
  createCourseRunSchema,
  listCourseRunsQuerySchema,
  updateCourseRunSchema,
} from './course-runs.schemas.js';
import {
  addRunInstructors,
  addRunMembers,
  createCourseRun,
  getCourseRun,
  listCourseRuns,
  removeRunInstructor,
  removeRunMember,
  updateCourseRun,
} from './course-runs.service.js';

export const courseRunsRouter = Router();

courseRunsRouter.use(requireAuth);
courseRunsRouter.use('/:schoolId', requireSchoolManagerParamAccess, requireActiveSchoolForWrite);

courseRunsRouter.get(
  '/:schoolId/course-runs',
  validate(listCourseRunsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listCourseRuns(req.params.schoolId, req.query as never, dbContext(req)));
  }),
);

courseRunsRouter.get(
  '/:schoolId/course-runs/:runId',
  asyncHandler(async (req, res) => {
    res.json(await getCourseRun(req.params.schoolId, req.params.runId, dbContext(req)));
  }),
);

courseRunsRouter.post(
  '/:schoolId/course-runs',
  requireSchoolManagerOrSchoolAdmin,
  validate(createCourseRunSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createCourseRun(req.params.schoolId, req.body, req.auth));
  }),
);

courseRunsRouter.patch(
  '/:schoolId/course-runs/:runId',
  requireSchoolManagerOrSchoolAdmin,
  validate(updateCourseRunSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await updateCourseRun(req.params.schoolId, req.params.runId, req.body, req.auth));
  }),
);

courseRunsRouter.post(
  '/:schoolId/course-runs/:runId/members',
  requireSchoolManagerOrSchoolAdmin,
  validate(addRunMembersSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(
      await addRunMembers(req.params.schoolId, req.params.runId, req.body, req.auth),
    );
  }),
);

courseRunsRouter.delete(
  '/:schoolId/course-runs/:runId/members/:memberId',
  requireSchoolManagerOrSchoolAdmin,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await removeRunMember(req.params.schoolId, req.params.runId, req.params.memberId, req.auth),
    );
  }),
);

courseRunsRouter.post(
  '/:schoolId/course-runs/:runId/instructors',
  requireSchoolManagerOrSchoolAdmin,
  validate(addRunInstructorsSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(
      await addRunInstructors(req.params.schoolId, req.params.runId, req.body, req.auth),
    );
  }),
);

courseRunsRouter.delete(
  '/:schoolId/course-runs/:runId/instructors/:userId',
  requireSchoolManagerOrSchoolAdmin,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await removeRunInstructor(req.params.schoolId, req.params.runId, req.params.userId, req.auth),
    );
  }),
);
