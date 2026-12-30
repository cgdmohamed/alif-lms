import { Router } from 'express';
import {
  dbContext,
  requireActiveSchoolForWrite,
  requireAuth,
  requireSchoolAdminOrPlatform,
  requireSchoolManagerOrSchoolAdmin,
  requireSchoolManagerParamAccess,
  requireSchoolManagerRead,
  requireSchoolParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  addRunInstructorsSchema,
  addRunMembersSchema,
  correctRunAttendanceSchema,
  createCourseRunSchema,
  eligibleInstructorQuerySchema,
  listCourseRunsQuerySchema,
  updateCourseRunSchema,
} from './course-runs.schemas.js';
import {
  addRunInstructors,
  addRunMembers,
  assignRunCourse,
  createCourseRun,
  getCourseRun,
  listCourseRuns,
  listEligibleInstructors,
  removeRunInstructor,
  removeRunMember,
  updateCourseRun,
} from './course-runs.service.js';
import {
  correctRunAttendance,
  listRunAttendance,
} from './run-attendance.service.js';

export const courseRunsRouter = Router();

courseRunsRouter.use(requireAuth);
// Scoped to this router's paths so mounting before membersRouter cannot apply
// these guards to unrelated /schools/:schoolId routes.
courseRunsRouter.use(
  '/:schoolId/course-runs',
  requireSchoolManagerParamAccess,
  requireActiveSchoolForWrite,
);

courseRunsRouter.get(
  '/:schoolId/course-runs',
  requireSchoolManagerRead,
  validate(listCourseRunsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listCourseRuns(req.params.schoolId, req.query as never, dbContext(req)));
  }),
);

// Registered before /:runId so the literal segment is never read as a run id.
courseRunsRouter.get(
  '/:schoolId/course-runs/eligible-instructors',
  requireSchoolManagerRead,
  validate(eligibleInstructorQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listEligibleInstructors(req.params.schoolId, req.query as never, dbContext(req)),
    );
  }),
);

courseRunsRouter.get(
  '/:schoolId/course-runs/:runId',
  requireSchoolManagerRead,
  asyncHandler(async (req, res) => {
    res.json(await getCourseRun(req.params.schoolId, req.params.runId, dbContext(req)));
  }),
);

courseRunsRouter.get(
  '/:schoolId/course-runs/:runId/attendance',
  requireSchoolManagerRead,
  asyncHandler(async (req, res) => {
    res.json(await listRunAttendance(req.params.schoolId, req.params.runId));
  }),
);

courseRunsRouter.patch(
  '/:schoolId/course-runs/:runId/attendance/:attendanceId',
  requireSchoolManagerOrSchoolAdmin,
  validate(correctRunAttendanceSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await correctRunAttendance(
        req.params.schoolId,
        req.params.runId,
        req.params.attendanceId,
        req.body,
        req.auth,
      ),
    );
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
  '/:schoolId/course-runs/:runId/assign-course',
  requireSchoolParamAccess,
  requireSchoolAdminOrPlatform,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await assignRunCourse(req.params.schoolId, req.params.runId, req.auth));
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
