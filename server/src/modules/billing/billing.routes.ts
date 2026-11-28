import type { ContractStatus } from '@prisma/client';
import { Router } from 'express';
import { dbContext, requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import { buildInvoicePdf, invoiceFilename } from './invoice-pdf.service.js';
import {
  contractFilterSchema,
  contractStatusSchema,
  createContractSchema,
  createOfferSchema,
  issueInvoiceSchema,
  recordInstallmentSchema,
  renewContractSchema,
  schoolFilterSchema,
  seatFilterSchema,
} from './billing.schemas.js';
import {
  changeContractStatus,
  createContract,
  getContract,
  listContracts,
  listSeatUsage,
  renewContract,
} from './contract.service.js';
import {
  checkCourseAccess,
  createOffer,
  getInvoice,
  issueInvoice,
  listInvoices,
  listLicenses,
  recordInstallment,
} from './billing.service.js';

export const billingRouter = Router();

billingRouter.use(requireAuth);

billingRouter.post(
  '/offers',
  requirePlatformOwner,
  validate(createOfferSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createOffer(req.body, req.auth.userId));
  }),
);

billingRouter.post(
  '/invoices',
  requirePlatformOwner,
  validate(issueInvoiceSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await issueInvoice(req.body.offerId, req.auth.userId));
  }),
);

billingRouter.get(
  '/invoices',
  validate(schoolFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      page: number;
      pageSize: number;
    };
    res.json(await listInvoices(dbContext(req), schoolId, { page, pageSize }));
  }),
);

billingRouter.get(
  '/invoices/:id',
  asyncHandler(async (req, res) => {
    res.json(await getInvoice(req.params.id, dbContext(req)));
  }),
);

billingRouter.get(
  '/invoices/:id/pdf',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const pdf = await buildInvoicePdf(req.params.id, req.auth);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${invoiceFilename(req.params.id)}"`);
    res.send(pdf);
  }),
);

billingRouter.post(
  '/invoices/:id/installments',
  requirePlatformOwner,
  validate(recordInstallmentSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await recordInstallment(req.params.id, req.body, req.auth.userId));
  }),
);

billingRouter.post(
  '/contracts',
  requirePlatformOwner,
  validate(createContractSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createContract(req.body, req.auth.userId));
  }),
);

billingRouter.get(
  '/contracts',
  validate(contractFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, status, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      status?: ContractStatus;
      page: number;
      pageSize: number;
    };
    res.json(await listContracts(dbContext(req), { schoolId, status }, { page, pageSize }));
  }),
);

billingRouter.get(
  '/contracts/:id',
  asyncHandler(async (req, res) => {
    res.json(await getContract(req.params.id, dbContext(req)));
  }),
);

billingRouter.patch(
  '/contracts/:id/status',
  requirePlatformOwner,
  validate(contractStatusSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await changeContractStatus(req.params.id, req.body, req.auth.userId));
  }),
);

billingRouter.post(
  '/contracts/:id/renew',
  requirePlatformOwner,
  validate(renewContractSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await renewContract(req.params.id, req.body, req.auth.userId));
  }),
);

billingRouter.get(
  '/seats',
  validate(seatFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, courseId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      courseId?: string;
      page: number;
      pageSize: number;
    };
    res.json(await listSeatUsage(dbContext(req), { schoolId, courseId }, { page, pageSize }));
  }),
);

billingRouter.get(
  '/licenses',
  validate(schoolFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      page: number;
      pageSize: number;
    };
    res.json(await listLicenses(dbContext(req), schoolId, { page, pageSize }));
  }),
);

billingRouter.get(
  '/access/:courseId',
  asyncHandler(async (req, res) => {
    res.json(await checkCourseAccess(dbContext(req), req.params.courseId));
  }),
);
