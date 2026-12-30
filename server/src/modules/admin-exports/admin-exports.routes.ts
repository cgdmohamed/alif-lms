import { Router, type Response } from 'express';
import {
  dbContext,
  requireAuth,
  requirePlatformPermission,
  requireSchoolAdminOrPlatform,
  requireSchoolParamAccess,
  requireSchoolStaff,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { listClassesQuerySchema, listMembersQuerySchema } from '../members/members.schemas.js';
import { listSchoolsQuerySchema } from '../schools/schools.schemas.js';
import { listStaffQuerySchema, type ListStaffQuery } from '../staff/staff.schemas.js';
import {
  exportClassesCsv,
  exportMembersCsv,
  exportSchoolsCsv,
  exportStaffCsv,
  exportStudentCodesCsv,
} from './admin-exports.service.js';

export const adminExportsRouter = Router();

function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(csv);
}

/** Platform-level staff export; same guard and filters as GET /staff. */
adminExportsRouter.get(
  '/staff.csv',
  requireAuth,
  requirePlatformPermission('STAFF_READ'),
  validate(listStaffQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    sendCsv(
      res,
      'staff.csv',
      await exportStaffCsv(req.auth, req.query as unknown as ListStaffQuery),
    );
  }),
);

/** Platform-level school export; same guard as GET /schools. */
adminExportsRouter.get(
  '/schools.csv',
  requireAuth,
  requirePlatformPermission('SCHOOL_MANAGE'),
  validate(listSchoolsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    sendCsv(res, 'schools.csv', await exportSchoolsCsv(req.auth));
  }),
);

/** School-scoped member export; same guard and filters as GET /schools/:id/members. */
adminExportsRouter.get(
  '/schools/:schoolId/members.csv',
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolStaff,
  validate(listMembersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    const { role, classGroupId } = req.query as unknown as {
      role?: Parameters<typeof exportMembersCsv>[3];
      classGroupId?: string;
    };
    sendCsv(
      res,
      'school-members.csv',
      await exportMembersCsv(
        req.auth,
        dbContext(req),
        req.params.schoolId,
        role,
        classGroupId,
      ),
    );
  }),
);

adminExportsRouter.get(
  '/schools/:schoolId/student-codes.csv',
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolAdminOrPlatform,
  validate(listMembersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    const { classGroupId } = req.query as unknown as { classGroupId?: string };
    sendCsv(
      res,
      'student-codes.csv',
      await exportStudentCodesCsv(req.auth, dbContext(req), req.params.schoolId, classGroupId),
    );
  }),
);

/** School-scoped class export; same guard and filters as GET /schools/:id/classes. */
adminExportsRouter.get(
  '/schools/:schoolId/classes.csv',
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolStaff,
  validate(listClassesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    const { q } = req.query as unknown as { q?: string };
    sendCsv(
      res,
      'school-classes.csv',
      await exportClassesCsv(req.auth, dbContext(req), req.params.schoolId, q),
    );
  }),
);
