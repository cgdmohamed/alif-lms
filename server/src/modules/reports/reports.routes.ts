import { Router, type Response } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  reportParamsSchema,
  reportQuerySchema,
  type ReportKind,
  type ReportQuery,
} from './reports.schemas.js';
import { exportReportCsv, getReport, getReportSummary } from './reports.service.js';

export const reportsRouter = Router();

function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(csv);
}

/**
 * CSV route is registered before /:kind so `students.csv` is not swallowed as
 * a report kind. Both routes validate first and delegate all role/tenant checks
 * to resolveReportScope in the service.
 */
reportsRouter.get(
  '/:kind.csv',
  requireAuth,
  validate(reportParamsSchema, 'params'),
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    const kind = req.params.kind as ReportKind;
    sendCsv(
      res,
      `${kind}.csv`,
      await exportReportCsv(req.auth, kind, req.query as unknown as ReportQuery),
    );
  }),
);

reportsRouter.get(
  '/:kind/summary',
  requireAuth,
  validate(reportParamsSchema, 'params'),
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await getReportSummary(
        req.auth,
        req.params.kind as ReportKind,
        req.query as unknown as ReportQuery,
      ),
    );
  }),
);

reportsRouter.get(
  '/:kind',
  requireAuth,
  validate(reportParamsSchema, 'params'),
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await getReport(
        req.auth,
        req.params.kind as ReportKind,
        req.query as unknown as ReportQuery,
      ),
    );
  }),
);
