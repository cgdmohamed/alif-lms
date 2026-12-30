import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { GlobalRole, InvoiceStatus, type ContractStatus } from '@prisma/client';
import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  dbContext,
  requireActiveSchoolForWrite,
  requireAuth,
  requirePlatformOwner,
  requirePlatformPermission,
} from '../../middleware/auth.js';
import { withSystem } from '../../db.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { badRequest, conflict, notFound, unauthorized, forbidden } from '../../utils/http-error.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import {
  ATTACHMENT_KEY_PATTERN,
  schoolDocumentUpload,
} from '../library/lesson-attachment-upload.js';
import { mediaDirPath } from '../library/video-upload.js';
import {
  createSchoolDocument,
  getSchoolDocumentFile,
  requireSchoolForDocument,
} from '../schools/schools.service.js';
import { buildInvoicePdf, invoiceFilename } from './invoice-pdf.service.js';
import {
  complimentaryGrantSchema,
  complimentaryUpdateSchema,
  contractFilterSchema,
  contractStatusSchema,
  createContractSchema,
  createOfferSchema,
  issueInvoiceSchema,
  recordInstallmentSchema,
  renewContractSchema,
  rejectInstallmentSchema,
  schoolFilterSchema,
  seatFilterSchema,
  statementQuerySchema,
  voidInvoiceSchema,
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
  approveInstallment,
  checkCourseAccess,
  createOffer,
  getInvoice,
  getSchoolStatement,
  grantComplimentaryLicense,
  issueInvoice,
  listInvoices,
  listLicenses,
  publishDraftInvoice,
  recordInstallment,
  rejectInstallment,
  statementToCsv,
  updateComplimentaryLicense,
  voidInvoice,
} from './billing.service.js';

export const billingRouter = Router();

billingRouter.use(requireAuth);

const financeWriteGuard = [requireAuth, requirePlatformPermission('FINANCE_MANAGE')] as const;

/** Owner, finance staff and school admins only. Finance staff must name the tenant. */
const requireFinanceReadScope: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  const isOwner = effectiveGlobalRoles(req.auth).includes(GlobalRole.PLATFORM_OWNER);
  if (
    !isOwner &&
    !hasPlatformPermission(req.auth, 'FINANCE_MANAGE') &&
    req.auth.schoolRole !== 'SCHOOL_ADMIN'
  ) {
    next(forbidden('البيانات المالية لأدمن المدرسة أو مديري المنصة فقط'));
    return;
  }
  if (
    !isOwner &&
    hasPlatformPermission(req.auth, 'FINANCE_MANAGE') &&
    !req.query.schoolId &&
    !req.params.schoolId
  ) {
    next(badRequest('حدد المدرسة لعرض البيانات المالية'));
    return;
  }
  next();
};

/** Billing reads need an explicit platform scope for the static finance role. */
function billingDbContext(req: Request) {
  const context = dbContext(req);
  if (req.auth && hasPlatformPermission(req.auth, 'FINANCE_MANAGE')) {
    return { ...context, isPlatform: true };
  }
  return context;
}

function querySchoolId(req: { query: Record<string, unknown> }): string | undefined {
  return typeof req.query.schoolId === 'string' ? req.query.schoolId : undefined;
}

/** Evidence belongs to the invoice's tenant, never to a client-supplied school id. */
const resolveEvidenceInvoice: RequestHandler = async (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  try {
    const invoice = await withSystem((tx) =>
      tx.invoice.findUnique({
        where: { id: req.params.id },
        select: { schoolId: true, status: true },
      }),
    );
    if (!invoice) {
      next(notFound('الفاتورة غير موجودة'));
      return;
    }
    if (
      invoice.status === InvoiceStatus.DRAFT ||
      invoice.status === InvoiceStatus.PAID ||
      invoice.status === InvoiceStatus.VOID
    ) {
      next(conflict('لا يمكن إضافة مرفق لهذه الفاتورة'));
      return;
    }
    req.params.schoolId = invoice.schoolId;
    next();
  } catch {
    next(unauthorized('تعذر التحقق من الفاتورة'));
  }
};

/** Minimal tenant picker for finance staff, who intentionally lack SCHOOL_MANAGE. */
billingRouter.get(
  '/school-options',
  requireAuth,
  requirePlatformPermission('FINANCE_MANAGE'),
  asyncHandler(async (_req, res) => {
    res.json(
      await withSystem((tx) =>
        tx.school.findMany({
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      ),
    );
  }),
);

billingRouter.post(
  '/offers',
  ...financeWriteGuard,
  validate(createOfferSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createOffer(req.body, req.auth.userId));
  }),
);

billingRouter.post(
  '/invoices',
  ...financeWriteGuard,
  validate(issueInvoiceSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res
      .status(201)
      .json(
        await issueInvoice(
          req.body.offerId,
          req.auth.userId,
          req.body.status as InvoiceStatus,
        ),
      );
  }),
);

billingRouter.get(
  '/invoices',
  requireFinanceReadScope,
  validate(schoolFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      page: number;
      pageSize: number;
    };
    res.json(await listInvoices(billingDbContext(req), schoolId, { page, pageSize }));
  }),
);

billingRouter.get(
  '/invoices/:id',
  requireFinanceReadScope,
  asyncHandler(async (req, res) => {
    res.json(
      await getInvoice(req.params.id, billingDbContext(req), querySchoolId(req)),
    );
  }),
);

billingRouter.get(
  '/invoices/:id/pdf',
  requireFinanceReadScope,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const pdf = await buildInvoicePdf(req.params.id, req.auth, querySchoolId(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${invoiceFilename(req.params.id)}"`);
    res.send(pdf);
  }),
);

billingRouter.post(
  '/invoices/:id/publish',
  ...financeWriteGuard,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await publishDraftInvoice(req.params.id, req.auth.userId));
  }),
);

billingRouter.post(
  '/invoices/:id/void',
  ...financeWriteGuard,
  validate(voidInvoiceSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await voidInvoice(req.params.id, req.body.reason, req.auth.userId));
  }),
);

/** Reuses the school-document upload path but scopes it to the invoice tenant. */
billingRouter.post(
  '/invoices/:id/evidence',
  ...financeWriteGuard,
  resolveEvidenceInvoice,
  requireActiveSchoolForWrite,
  asyncHandler(async (req, _res, next) => {
    await requireSchoolForDocument(req.params.schoolId);
    next();
  }),
  schoolDocumentUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    if (!req.file) throw badRequest('اختر ملفاً أولاً');
    if (!ATTACHMENT_KEY_PATTERN.test(req.file.filename)) {
      await unlink(req.file.path).catch(() => undefined);
      throw badRequest('نوع الملف غير مدعوم كمرفق دفع');
    }
    try {
      res.status(201).json(
        await createSchoolDocument(
          req.params.schoolId,
          {
            key: req.file.filename,
            name: req.file.originalname,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size,
          },
          req.auth.userId,
        ),
      );
    } catch (error) {
      await unlink(req.file.path).catch(() => undefined);
      throw error;
    }
  }),
);

/** Evidence download is scoped through the invoice; no client school id is trusted. */
const resolveEvidenceForDownload: RequestHandler = async (req, _res, next) => {
  try {
    const evidence = await withSystem((tx) =>
      tx.installment.findFirst({
        where: { invoiceId: req.params.id, evidenceDocumentId: req.params.documentId },
        select: {
          invoice: { select: { schoolId: true } },
          evidenceDocument: { select: { fileKey: true, fileName: true } },
        },
      }),
    );
    if (!evidence) {
      next(notFound('المرفق غير موجود'));
      return;
    }
    req.params.schoolId = evidence.invoice.schoolId;
    next();
  } catch {
    next(unauthorized('تعذر التحقق من المرفق'));
  }
};

billingRouter.get(
  '/invoices/:id/evidence/:documentId/file',
  ...financeWriteGuard,
  resolveEvidenceForDownload,
  asyncHandler(async (req, res) => {
    const { key, name } = await getSchoolDocumentFile(
      req.params.schoolId,
      req.params.documentId,
    );
    if (!ATTACHMENT_KEY_PATTERN.test(key)) throw badRequest('مفتاح الملف غير صالح');
    const safeName = path.basename(name).replace(/[\r\n"]/g, '_');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny' });
  }),
);

billingRouter.post(
  '/invoices/:id/installments',
  ...financeWriteGuard,
  validate(recordInstallmentSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await recordInstallment(req.params.id, req.body, req.auth.userId));
  }),
);

billingRouter.post(
  '/installments/:id/approve',
  ...financeWriteGuard,
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await approveInstallment(req.params.id, req.auth.userId));
  }),
);

billingRouter.post(
  '/installments/:id/reject',
  ...financeWriteGuard,
  validate(rejectInstallmentSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await rejectInstallment(req.params.id, req.auth.userId, req.body.reason));
  }),
);

billingRouter.get(
  '/statements',
  requireFinanceReadScope,
  validate(statementQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await getSchoolStatement(
        billingDbContext(req),
        querySchoolId(req),
        req.query as unknown as Parameters<typeof getSchoolStatement>[2],
      ),
    );
  }),
);

billingRouter.get(
  '/statements/export.csv',
  requireFinanceReadScope,
  validate(statementQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const statement = await getSchoolStatement(
      billingDbContext(req),
      querySchoolId(req),
      req.query as unknown as Parameters<typeof getSchoolStatement>[2],
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="statement-${statement.schoolId}.csv"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(statementToCsv(statement));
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
  requireFinanceReadScope,
  validate(contractFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, status, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      status?: ContractStatus;
      page: number;
      pageSize: number;
    };
    res.json(
      await listContracts(billingDbContext(req), { schoolId, status }, { page, pageSize }),
    );
  }),
);

billingRouter.get(
  '/contracts/:id',
  requireFinanceReadScope,
  asyncHandler(async (req, res) => {
    res.json(await getContract(req.params.id, billingDbContext(req), querySchoolId(req)));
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
  requireFinanceReadScope,
  validate(seatFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, courseId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      courseId?: string;
      page: number;
      pageSize: number;
    };
    res.json(
      await listSeatUsage(billingDbContext(req), { schoolId, courseId }, { page, pageSize }),
    );
  }),
);

billingRouter.get(
  '/licenses',
  requireFinanceReadScope,
  validate(schoolFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, page, pageSize } = req.query as unknown as {
      schoolId?: string;
      page: number;
      pageSize: number;
    };
    res.json(await listLicenses(billingDbContext(req), schoolId, { page, pageSize }));
  }),
);

billingRouter.get(
  '/access/:courseId',
  asyncHandler(async (req, res) => {
    res.json(await checkCourseAccess(billingDbContext(req), req.params.courseId));
  }),
);

billingRouter.post(
  '/licenses/complimentary',
  requirePlatformOwner,
  validate(complimentaryGrantSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await grantComplimentaryLicense(req.body, req.auth.userId));
  }),
);

billingRouter.patch(
  '/licenses/complimentary/:id',
  requirePlatformOwner,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(complimentaryUpdateSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await updateComplimentaryLicense(req.params.id, req.body, req.auth.userId));
  }),
);
