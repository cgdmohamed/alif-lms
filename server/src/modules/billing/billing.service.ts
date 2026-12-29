import { randomUUID } from 'node:crypto';
import {
  CourseStatus,
  InvoiceStatus,
  LicenseStatus,
  MembershipRole,
  PaymentApprovalStatus,
  SchoolStatus,
} from '@prisma/client';
import { env } from '../../env.js';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/http-error.js';
import {
  discountFromBasisPoints,
  grossItemsHalalas,
  formatSar,
  invoiceTotals,
} from '../../utils/money.js';
import { writeAudit } from '../../utils/audit.js';
import { toCsv } from '../../utils/csv.js';
import type {
  complimentaryGrantSchema,
  complimentaryUpdateSchema,
  CreateOfferInput,
  RecordInstallmentInput,
  StatementQuery,
} from './billing.schemas.js';
import type { output } from 'zod';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { evaluateCourseAccess, listEffectiveStudentIds, lockSeatSlot } from './license-access.service.js';
import {
  notifyInvoiceIssued,
  notifyLicenseStatusChanged,
  notifyPaymentRecorded,
} from '../notifications/notification.events.js';

const countableApprovalStatuses = [PaymentApprovalStatus.NONE, PaymentApprovalStatus.APPROVED];

const installmentInclude = {
  orderBy: { createdAt: 'asc' as const },
  include: { evidenceDocument: { select: { id: true, fileName: true } } },
};

const invoiceInclude = {
  school: { select: { id: true, name: true, code: true, vatNumber: true, address: true } },
  installments: installmentInclude,
  licenses: true,
  // The invoice detail (admin modal and PDF) shows the per-course breakdown.
  offer: {
    select: {
      items: {
        select: {
          seats: true,
          periodMonths: true,
          unitPriceHalalas: true,
          course: { select: { id: true, title: true } },
        },
      },
    },
  },
};

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

function paymentStatus(paid: number, total: number): InvoiceStatus {
  if (paid === total) return InvoiceStatus.PAID;
  if (paid === 0) return InvoiceStatus.AWAITING_TRANSFER;
  return InvoiceStatus.PARTIAL;
}

/** Shared by the public offer route and contract renewals. */
export async function createOfferTx(tx: Tx, input: CreateOfferInput, actorId: string) {
  const school = await tx.school.findUnique({ where: { id: input.schoolId } });
  if (!school) throw notFound('المدرسة غير موجودة');

  for (const item of input.items) {
    const course = await tx.course.findUnique({ where: { id: item.courseId } });
    if (!course) throw notFound(`الدورة غير موجودة: ${item.courseId}`);
  }

  const grossHalalas = grossItemsHalalas(input.items);
  if (input.discountHalalas !== undefined && input.discountHalalas > grossHalalas) {
    throw badRequest('الخصم أكبر من مجموع العرض');
  }
  const discountHalalas =
    input.discountBasisPoints !== undefined
      ? discountFromBasisPoints(grossHalalas, input.discountBasisPoints)
      : (input.discountHalalas ?? 0);

  const offer = await tx.subscriptionOffer.create({
    data: {
      schoolId: input.schoolId,
      createdById: actorId,
      validUntil: input.validUntil,
      discountHalalas,
      discountBasisPoints: input.discountBasisPoints,
      discountReason: input.discountReason,
      items: {
        create: input.items.map((item) => ({
          schoolId: input.schoolId,
          courseId: item.courseId,
          seats: item.seats,
          periodMonths: item.periodMonths,
          unitPriceHalalas: item.unitPriceHalalas,
        })),
      },
    },
    include: { items: true },
  });

  await writeAudit(tx, {
    actorId,
    action: 'OFFER_CREATED',
    targetType: 'SubscriptionOffer',
    targetId: offer.id,
    schoolId: input.schoolId,
    metadata: {
      itemCount: input.items.length,
      discountHalalas,
      discountBasisPoints: input.discountBasisPoints ?? null,
      discountReason: input.discountReason ?? null,
    },
  });

  return offer;
}

export function createOffer(input: CreateOfferInput, actorId: string) {
  return withSystem((tx) => createOfferTx(tx, input, actorId));
}

/** Shared by the public invoice route and contract renewals. */
export async function issueInvoiceTx(
  tx: Tx,
  offerId: string,
  actorId: string,
  status: InvoiceStatus = InvoiceStatus.AWAITING_TRANSFER,
) {
  const offer = await tx.subscriptionOffer.findUnique({
    where: { id: offerId },
    include: { items: true },
  });
  if (!offer) throw notFound('العرض غير موجود');
  if (offer.items.length === 0) throw badRequest('العرض لا يحتوي على دورات');
  if (offer.status === 'CANCELLED') throw conflict('العرض ملغي');

  const totals = invoiceTotals(offer.items, 1500, offer.discountHalalas ?? 0);
  const sequence = await tx.$queryRaw<Array<{ nextval: bigint }>>`
    SELECT nextval('invoice_number_seq') AS nextval
  `;
  const number = `INV-${new Date().getFullYear()}-${String(sequence[0]?.nextval ?? 0).padStart(6, '0')}`;
  const paymentReference = `TR-${randomUUID().slice(0, 10).toUpperCase()}`;
  const now = new Date();

  const invoice = await tx.invoice.create({
    data: {
      schoolId: offer.schoolId,
      offerId: offer.id,
      number,
      status,
      subtotalHalalas: totals.subtotalHalalas,
      discountHalalas: totals.discountHalalas,
      discountBasisPoints: offer.discountBasisPoints,
      discountReason: offer.discountReason,
      vatAmountHalalas: totals.vatAmountHalalas,
      totalHalalas: totals.totalHalalas,
      bankAccountRef: env.BANK_ACCOUNT_REF,
      paymentReference,
      issuedAt: status === InvoiceStatus.DRAFT ? null : now,
      dueAt: offer.validUntil ?? undefined,
    },
  });

  await tx.license.createMany({
    data: offer.items.map((item) => ({
      schoolId: offer.schoolId,
      courseId: item.courseId,
      invoiceId: invoice.id,
      seats: item.seats,
      periodMonths: item.periodMonths,
      expiresAt: addMonths(now, item.periodMonths),
      status: LicenseStatus.PENDING,
    })),
  });

  await tx.subscriptionOffer.update({
    where: { id: offer.id },
    data: { status: 'ISSUED' },
  });

  await writeAudit(tx, {
    actorId,
    action: status === InvoiceStatus.DRAFT ? 'INVOICE_DRAFT_CREATED' : 'INVOICE_ISSUED',
    targetType: 'Invoice',
    targetId: invoice.id,
    schoolId: offer.schoolId,
    metadata: {
      status,
      totalHalalas: totals.totalHalalas,
      // As entered (VAT included); the invoice itself stores the discount before VAT.
      discountHalalas: offer.discountHalalas,
      paymentReference,
    },
  });

  return { ...invoice, licenses: await tx.license.findMany({ where: { invoiceId: invoice.id } }) };
}

export async function issueInvoice(
  offerId: string,
  actorId: string,
  status: InvoiceStatus = InvoiceStatus.AWAITING_TRANSFER,
) {
  const invoice = await withSystem((tx) => issueInvoiceTx(tx, offerId, actorId, status));
  if (status !== InvoiceStatus.DRAFT) {
    await notifyInvoiceIssued(invoice).catch(() => undefined);
  }
  return invoice;
}

export async function publishDraftInvoice(invoiceId: string, actorId: string) {
  const result = await withSystem(async (tx) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { licenses: true },
    });
    if (!invoice) throw notFound('الفاتورة غير موجودة');
    if (invoice.status !== InvoiceStatus.DRAFT) {
      throw conflict('يمكن إصدار المسودات فقط');
    }
    await tx.invoice.update({
      where: { id: invoice.id },
      data: { status: InvoiceStatus.AWAITING_TRANSFER, issuedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId,
      action: 'INVOICE_PUBLISHED',
      targetType: 'Invoice',
      targetId: invoice.id,
      schoolId: invoice.schoolId,
      metadata: { from: InvoiceStatus.DRAFT, to: InvoiceStatus.AWAITING_TRANSFER },
    });
    // Return the same populated shape as getInvoice: the billing UI replaces
    // its selected invoice with this response and reads installments/school.
    const published = await tx.invoice.findUnique({
      where: { id: invoice.id },
      include: invoiceInclude,
    });
    if (!published) throw notFound('الفاتورة غير موجودة');
    return published;
  });
  await notifyInvoiceIssued(result).catch(() => undefined);
  return result;
}

async function countablePaidHalalas(tx: Tx, invoiceId: string): Promise<number> {
  const result = await tx.installment.aggregate({
    where: { invoiceId, approvalStatus: { in: countableApprovalStatuses } },
    _sum: { amountHalalas: true },
  });
  return result._sum.amountHalalas ?? 0;
}

/** Serializes payment and void decisions for the same invoice across concurrent writes. */
async function lockInvoiceTx(tx: Tx, invoiceId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:invoice:${invoiceId}`}, 0))`;
}

async function activateLicensesIfPaidTx(
  tx: Tx,
  invoice: { id: string; schoolId: string; totalHalalas: number },
  actorId: string,
  paid: number,
) {
  if (paid !== invoice.totalHalalas) return { activated: false, licenses: [] };
  const licenses = await tx.license.findMany({ where: { invoiceId: invoice.id } });
  const pending = licenses.filter((license) => license.status !== LicenseStatus.ACTIVE);
  if (pending.length === 0) return { activated: false, licenses };

  for (const courseId of [...new Set(pending.map((license) => license.courseId))].sort()) {
    await lockSeatSlot(tx, invoice.schoolId, courseId);
  }
  const contractIds = licenses
    .map((license) => license.contractId)
    .filter((id): id is string => Boolean(id));
  const contracts = contractIds.length
    ? await tx.contract.findMany({
        where: { id: { in: contractIds } },
        select: { id: true, endDate: true },
      })
    : [];
  const endDates = new Map(contracts.map((contract) => [contract.id, contract.endDate]));
  const now = new Date();
  for (const license of pending) {
    // Renewal licences follow the signed contract period; ordinary licences
    // keep the existing activation-date + periodMonths behaviour.
    const expiresAt =
      (license.contractId && endDates.get(license.contractId)) || addMonths(now, license.periodMonths);
    await tx.license.update({
      where: { id: license.id },
      data: { status: LicenseStatus.ACTIVE, activatedAt: now, expiresAt },
    });
    // The paid license takes over access without combining the two seat limits.
    await tx.license.updateMany({
      where: {
        schoolId: license.schoolId, courseId: license.courseId, complimentary: true,
        status: LicenseStatus.ACTIVE, expiresAt: { gt: now },
      },
      data: { status: LicenseStatus.EXPIRED, expiresAt: now },
    });
  }
  await writeAudit(tx, {
    actorId,
    action: 'LICENSES_ACTIVATED',
    targetType: 'Invoice',
    targetId: invoice.id,
    schoolId: invoice.schoolId,
    metadata: { licenseCount: pending.length },
  });
  return { activated: true, licenses };
}

export async function recordInstallment(
  invoiceId: string,
  input: RecordInstallmentInput,
  actorId: string,
) {
  const result = await withSystem(async (tx) => {
    await lockInvoiceTx(tx, invoiceId);
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw notFound('الفاتورة غير موجودة');
    if (invoice.status === InvoiceStatus.DRAFT) throw conflict('الفاتورة لم تُصدر بعد');
    if (invoice.status === InvoiceStatus.PAID || invoice.status === InvoiceStatus.VOID) {
      throw conflict('لا يمكن إضافة دفعة لهذه الفاتورة');
    }

    if (input.evidenceDocumentId) {
      const document = await tx.schoolDocument.findFirst({
        where: { id: input.evidenceDocumentId, schoolId: invoice.schoolId },
        select: { id: true },
      });
      if (!document) throw badRequest('مرفق الدفع غير موجود لهذه المدرسة');
    }

    const currentPaid = await countablePaidHalalas(tx, invoice.id);
    const approvalStatus = input.evidenceDocumentId
      ? PaymentApprovalStatus.PENDING
      : PaymentApprovalStatus.NONE;
    const projectedPaid =
      currentPaid + (approvalStatus === PaymentApprovalStatus.PENDING ? 0 : input.amountHalalas);
    if (projectedPaid > invoice.totalHalalas) {
      throw badRequest('المبلغ أكبر من المتبقي على الفاتورة');
    }

    await tx.installment.create({
      data: {
        schoolId: invoice.schoolId,
        invoiceId: invoice.id,
        amountHalalas: input.amountHalalas,
        bankReference: input.bankReference,
        dueAt: input.dueAt,
        receivedAt: input.receivedAt,
        recordedById: actorId,
        note: input.note,
        evidenceDocumentId: input.evidenceDocumentId,
        approvalStatus,
      },
    });

    const paid = await countablePaidHalalas(tx, invoice.id);
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmountHalalas: paid,
        status: paymentStatus(paid, invoice.totalHalalas),
      },
    });

    const activation = await activateLicensesIfPaidTx(tx, invoice, actorId, paid);

    await writeAudit(tx, {
      actorId,
      action: 'INSTALLMENT_RECORDED',
      targetType: 'Invoice',
      targetId: invoice.id,
      schoolId: invoice.schoolId,
      metadata: {
        amountHalalas: input.amountHalalas,
        bankReference: input.bankReference ?? null,
        approvalStatus,
        evidenceDocumentId: input.evidenceDocumentId ?? null,
        dueAt: input.dueAt?.toISOString() ?? null,
      },
    });

    return {
      invoice: await tx.invoice.findUnique({
        where: { id: invoice.id },
        include: invoiceInclude,
      }),
      activation,
    };
  });

  if (result.invoice) {
    await notifyPaymentRecorded(result.invoice, input.amountHalalas).catch(() => undefined);
    for (const license of result.activation.licenses) {
      await notifyLicenseStatusChanged(license, LicenseStatus.ACTIVE).catch(() => undefined);
    }
  }
  return result.invoice;
}

async function decideInstallment(
  installmentId: string,
  actorId: string,
  decision: 'APPROVE' | 'REJECT',
  reason?: string,
) {
  const result = await withSystem(async (tx) => {
    const target = await tx.installment.findUnique({
      where: { id: installmentId },
      select: { invoiceId: true },
    });
    if (!target) throw notFound('الدفعة غير موجودة');
    await lockInvoiceTx(tx, target.invoiceId);
    // Re-read after the lock so a concurrent decision cannot be overwritten.
    const installment = await tx.installment.findUnique({
      where: { id: installmentId },
      include: { invoice: true },
    });
    if (!installment) throw notFound('الدفعة غير موجودة');
    if (installment.approvalStatus !== PaymentApprovalStatus.PENDING) {
      throw conflict('الدفعة ليست بانتظار الاعتماد');
    }
    const invoice = installment.invoice;
    if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.DRAFT) {
      throw conflict('لا يمكن اعتماد دفعة على فاتورة ملغية أو مسودة');
    }

    if (decision === 'APPROVE') {
      const currentPaid = await countablePaidHalalas(tx, invoice.id);
      if (currentPaid + installment.amountHalalas > invoice.totalHalalas) {
        throw badRequest('الدفعة تجعل المدفوع أكبر من الفاتورة');
      }
    }

    await tx.installment.update({
      where: { id: installment.id },
      data:
        decision === 'APPROVE'
          ? {
              approvalStatus: PaymentApprovalStatus.APPROVED,
              approvedById: actorId,
              approvedAt: new Date(),
              rejectionReason: null,
            }
          : {
              approvalStatus: PaymentApprovalStatus.REJECTED,
              approvedById: actorId,
              approvedAt: null,
              rejectionReason: reason ?? 'مرفوض',
            },
    });

    const paid = await countablePaidHalalas(tx, invoice.id);
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmountHalalas: paid,
        status: paymentStatus(paid, invoice.totalHalalas),
      },
    });
    const activation = await activateLicensesIfPaidTx(tx, invoice, actorId, paid);

    await writeAudit(tx, {
      actorId,
      action: decision === 'APPROVE' ? 'PAYMENT_APPROVED' : 'PAYMENT_REJECTED',
      targetType: 'Installment',
      targetId: installment.id,
      schoolId: invoice.schoolId,
      metadata: {
        invoiceId: invoice.id,
        amountHalalas: installment.amountHalalas,
        reason: reason ?? null,
      },
    });

    return {
      invoice: await tx.invoice.findUnique({ where: { id: invoice.id }, include: invoiceInclude }),
      activation,
    };
  });

  for (const license of result.activation.licenses) {
    await notifyLicenseStatusChanged(license, LicenseStatus.ACTIVE).catch(() => undefined);
  }
  return result.invoice;
}

export function approveInstallment(installmentId: string, actorId: string) {
  return decideInstallment(installmentId, actorId, 'APPROVE');
}

export function rejectInstallment(
  installmentId: string,
  actorId: string,
  reason: string,
) {
  return decideInstallment(installmentId, actorId, 'REJECT', reason);
}

export async function voidInvoice(invoiceId: string, reason: string, actorId: string) {
  return withSystem(async (tx) => {
    await lockInvoiceTx(tx, invoiceId);
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw notFound('الفاتورة غير موجودة');
    if (invoice.status === InvoiceStatus.VOID) throw conflict('الفاتورة ملغية بالفعل');
    if (invoice.paidAmountHalalas > 0) {
      throw conflict('لا يمكن إلغاء فاتورة عليها مدفوعات');
    }
    const updated = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: InvoiceStatus.VOID,
        voidedAt: new Date(),
        voidedById: actorId,
        voidReason: reason,
      },
    });
    await writeAudit(tx, {
      actorId,
      action: 'INVOICE_VOIDED',
      targetType: 'Invoice',
      targetId: invoice.id,
      schoolId: invoice.schoolId,
      metadata: { from: invoice.status, reason },
    });
    return (
      (await tx.invoice.findUnique({ where: { id: invoice.id }, include: invoiceInclude })) ?? updated
    );
  });
}

export function listInvoices(ctx: DbContext, schoolId: string | undefined, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    const where = schoolId ? { schoolId } : undefined;
    const [rows, total] = await Promise.all([
      tx.invoice.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include: {
          school: { select: { id: true, name: true, code: true } },
          installments: installmentInclude,
        },
      }),
      tx.invoice.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function getInvoice(id: string, ctx: DbContext, schoolId?: string) {
  return withDb(ctx, async (tx) => {
    const invoice = await tx.invoice.findFirst({
      where: { id, ...(schoolId ? { schoolId } : {}) },
      include: invoiceInclude,
    });
    if (!invoice) throw notFound('الفاتورة غير موجودة');
    return invoice;
  });
}

export function listLicenses(ctx: DbContext, schoolId: string | undefined, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    const where = { ...(schoolId ? { schoolId } : {}), status: LicenseStatus.ACTIVE };
    const [rows, total] = await Promise.all([
      tx.license.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: { expiresAt: 'asc' },
        include: {
          course: { select: { id: true, title: true } },
          contract: { select: { id: true, number: true } },
        },
      }),
      tx.license.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function grantComplimentaryLicense(input: output<typeof complimentaryGrantSchema>, actorId: string) {
  return withSystem(async (tx) => {
    const { schoolId, courseId, seats, expiresAt, reason } = input;
    await lockSeatSlot(tx, schoolId, courseId);
    const now = new Date();
    if (expiresAt <= now) throw badRequest('يجب أن يكون تاريخ الانتهاء في المستقبل');
    const school = await tx.school.findUnique({ where: { id: schoolId } });
    if (!school) throw notFound('المدرسة غير موجودة');
    if (school.status !== SchoolStatus.ACTIVE) throw conflict('المدرسة غير نشطة');
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (!course) throw notFound('الدورة غير موجودة');
    if (course.status !== CourseStatus.PUBLISHED) throw conflict('يجب نشر الدورة أولاً');
    const existing = await tx.license.findFirst({
      where: {
        schoolId,
        courseId,
        OR: [
          { status: LicenseStatus.ACTIVE, expiresAt: { gt: now } },
          { status: LicenseStatus.PENDING, invoice: { status: { not: InvoiceStatus.VOID } } },
        ],
      },
    });
    if (existing) throw conflict('توجد لهذه الدورة رخصة سارية أو بانتظار الدفع');
    const assigned = await listEffectiveStudentIds(tx, schoolId, courseId);
    if (seats < assigned.length) throw conflict(`عدد المقاعد أقل من عدد الطلاب المسندين (${assigned.length})`);

    const license = await tx.license.create({
      data: { schoolId, courseId, seats, expiresAt, complimentary: true, status: LicenseStatus.ACTIVE, activatedAt: now },
    });
    await writeAudit(tx, {
      actorId, schoolId, action: 'COMPLIMENTARY_LICENSE_GRANTED', targetType: 'License', targetId: license.id,
      metadata: { courseId, seats, expiresAt: expiresAt.toISOString(), reason },
    });
    return license;
  });
}

export function updateComplimentaryLicense(id: string, input: output<typeof complimentaryUpdateSchema>, actorId: string) {
  return withSystem(async (tx) => {
    const grant = await tx.license.findFirst({ where: { id, complimentary: true } });
    if (!grant) throw notFound('المنحة المجانية غير موجودة');
    await lockSeatSlot(tx, grant.schoolId, grant.courseId);
    const current = await tx.license.findUniqueOrThrow({ where: { id } });
    const now = new Date();
    if (current.status !== LicenseStatus.ACTIVE || current.expiresAt <= now) {
      throw conflict('المنحة المجانية غير سارية');
    }
    if (input.action === 'extend' && input.expiresAt <= current.expiresAt) {
      throw badRequest('يجب أن يكون تاريخ الانتهاء الجديد بعد التاريخ الحالي');
    }
    const extending = input.action === 'extend';
    const updated = await tx.license.update({
      where: { id },
      data: extending ? { expiresAt: input.expiresAt } : { status: LicenseStatus.EXPIRED, expiresAt: now },
    });
    await writeAudit(tx, {
      actorId, schoolId: grant.schoolId, targetType: 'License', targetId: id,
      action: extending ? 'COMPLIMENTARY_LICENSE_EXTENDED' : 'COMPLIMENTARY_LICENSE_REVOKED',
      metadata: { courseId: grant.courseId, previousExpiry: current.expiresAt.toISOString(), expiresAt: updated.expiresAt.toISOString() },
    });
    return updated;
  });
}

// ------------------------- statements and exports ---------------------------

export type StatementEntry = {
  id: string;
  occurredAt: string;
  type: 'INVOICE' | 'DISCOUNT' | 'PAYMENT' | 'VOID';
  reference: string;
  descriptionAr: string;
  amountHalalas: number;
  amountSar: string;
  balanceHalalas: number;
  balanceSar: string;
  effective: boolean;
  status: string;
};

export type SchoolStatement = {
  schoolId: string;
  schoolName: string;
  currency: 'SAR';
  generatedAt: string;
  from: string | null;
  to: string | null;
  /** Balance carried in from effective entries before `from`; included in outstanding. */
  openingBalanceHalalas: number;
  openingBalanceSar: string;
  entries: StatementEntry[];
  totalInvoicedHalalas: number;
  totalDiscountHalalas: number;
  totalPaidHalalas: number;
  outstandingHalalas: number;
  outstandingSar: string;
};

type PendingEntry = Omit<StatementEntry, 'balanceHalalas' | 'balanceSar'> & {
  sortAt: Date;
  sequence: number;
};

export function getSchoolStatement(
  ctx: DbContext,
  schoolId: string | undefined,
  query: StatementQuery,
): Promise<SchoolStatement> {
  const from = query.from;
  const to = query.to;
  return withDb(ctx, async (tx) => {
    const scopedSchoolId = schoolId ?? ctx.schoolId;
    if (!scopedSchoolId) throw badRequest('حدد المدرسة لعرض كشف الحساب');
    const school = await tx.school.findFirst({
      where: { id: scopedSchoolId },
      select: { id: true, name: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');

    const invoices = await tx.invoice.findMany({
      where: { schoolId: scopedSchoolId },
      select: {
        id: true,
        number: true,
        status: true,
        subtotalHalalas: true,
        discountHalalas: true,
        discountReason: true,
        vatAmountHalalas: true,
        totalHalalas: true,
        paidAmountHalalas: true,
        voidReason: true,
        createdAt: true,
        issuedAt: true,
        voidedAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    const installments = await tx.installment.findMany({
      where: { schoolId: scopedSchoolId },
      select: {
        id: true,
        invoiceId: true,
        amountHalalas: true,
        bankReference: true,
        receivedAt: true,
        createdAt: true,
        approvalStatus: true,
        rejectionReason: true,
        invoice: { select: { number: true, status: true } },
      },
      orderBy: { receivedAt: 'asc' },
    });

    const allEntries: PendingEntry[] = [];
    const invoiceStatus = new Map(invoices.map((invoice) => [invoice.id, invoice.status]));
    // Keep older effective entries so a date filter can carry their balance
    // forward instead of starting every statement from zero.
    const add = (entry: PendingEntry) => {
      const occurredAt = entry.sortAt.getTime();
      if (to && occurredAt > to.getTime()) return;
      allEntries.push(entry);
    };

    for (const invoice of invoices) {
      const occurredAt = invoice.issuedAt ?? invoice.createdAt;
      if (invoice.status === InvoiceStatus.VOID) {
        add({
          id: `${invoice.id}:void`,
          sortAt: invoice.voidedAt ?? occurredAt,
          sequence: 2,
          occurredAt: (invoice.voidedAt ?? occurredAt).toISOString(),
          type: 'VOID',
          reference: invoice.number,
          descriptionAr: `إلغاء الفاتورة${invoice.voidReason ? `: ${invoice.voidReason}` : ''}`,
          amountHalalas: 0,
          amountSar: formatSar(0),
          effective: false,
          status: invoice.status,
        });
        continue;
      }
      add({
        id: `${invoice.id}:invoice`,
        sortAt: occurredAt,
        sequence: 0,
        occurredAt: occurredAt.toISOString(),
        type: 'INVOICE',
        reference: invoice.number,
        descriptionAr:
          invoice.status === InvoiceStatus.DRAFT ? 'فاتورة مسودة' : 'فاتورة اشتراك',
        amountHalalas:
          invoice.status === InvoiceStatus.DRAFT ? 0 : invoice.subtotalHalalas + invoice.vatAmountHalalas,
        amountSar: formatSar(
          invoice.status === InvoiceStatus.DRAFT ? 0 : invoice.subtotalHalalas + invoice.vatAmountHalalas,
        ),
        effective: invoice.status !== InvoiceStatus.DRAFT,
        status: invoice.status,
      });
      if (invoice.discountHalalas > 0 && invoice.status !== InvoiceStatus.DRAFT) {
        add({
          id: `${invoice.id}:discount`,
          sortAt: occurredAt,
          sequence: 1,
          occurredAt: occurredAt.toISOString(),
          type: 'DISCOUNT',
          reference: invoice.number,
          descriptionAr: `خصم${invoice.discountReason ? ` (${invoice.discountReason})` : ''}`,
          amountHalalas: -invoice.discountHalalas,
          amountSar: formatSar(-invoice.discountHalalas),
          effective: true,
          status: invoice.status,
        });
      }
    }

    for (const installment of installments) {
      if (invoiceStatus.get(installment.invoiceId) === InvoiceStatus.VOID) {
        add({
          id: installment.id,
          sortAt: installment.receivedAt,
          sequence: 5,
          occurredAt: installment.receivedAt.toISOString(),
          type: 'PAYMENT',
          reference: installment.bankReference ?? installment.invoice.number,
          descriptionAr: 'دفعة على فاتورة ملغية',
          amountHalalas: 0,
          amountSar: formatSar(0),
          effective: false,
          status: 'VOID',
        });
        continue;
      }
      const pendingApproval = installment.approvalStatus === PaymentApprovalStatus.PENDING;
      const rejected = installment.approvalStatus === PaymentApprovalStatus.REJECTED;
      const status = pendingApproval
        ? 'PENDING'
        : rejected
          ? `REJECTED${installment.rejectionReason ? ` (${installment.rejectionReason})` : ''}`
          : 'COUNTED';
      add({
        id: installment.id,
        sortAt: installment.receivedAt,
        sequence: 4,
        occurredAt: installment.receivedAt.toISOString(),
        type: 'PAYMENT',
        reference: installment.bankReference ?? installment.invoice.number,
        descriptionAr: pendingApproval
          ? 'دفعة بانتظار اعتماد المرفق'
          : rejected
            ? 'دفعة مرفوضة'
            : 'دفعة مسجلة',
        amountHalalas: pendingApproval || rejected ? 0 : -installment.amountHalalas,
        amountSar: formatSar(pendingApproval || rejected ? 0 : -installment.amountHalalas),
        effective: !pendingApproval && !rejected,
        status,
      });
    }

    allEntries.sort(
      (a, b) =>
        a.sortAt.getTime() - b.sortAt.getTime() ||
        a.sequence - b.sequence ||
        a.id.localeCompare(b.id),
    );

    let balance = 0;
    if (from) {
      for (const entry of allEntries) {
        if (entry.sortAt >= from) break;
        balance += entry.amountHalalas;
      }
    }
    const openingBalanceHalalas = balance;
    const entries: StatementEntry[] = allEntries
      .filter((entry) => !from || entry.sortAt >= from)
      .map(({ sortAt: _sortAt, sequence: _sequence, ...entry }) => {
        balance += entry.amountHalalas;
        return {
          ...entry,
          balanceHalalas: balance,
          balanceSar: formatSar(balance),
        };
      });

    return {
      schoolId: school.id,
      schoolName: school.name,
      currency: 'SAR',
      generatedAt: new Date().toISOString(),
      from: from?.toISOString() ?? null,
      to: to?.toISOString() ?? null,
      openingBalanceHalalas,
      openingBalanceSar: formatSar(openingBalanceHalalas),
      entries,
      totalInvoicedHalalas: entries
        .filter((entry) => entry.type === 'INVOICE' && entry.effective)
        .reduce((sum, entry) => sum + entry.amountHalalas, 0),
      totalDiscountHalalas: entries
        .filter((entry) => entry.type === 'DISCOUNT')
        .reduce((sum, entry) => sum - entry.amountHalalas, 0),
      totalPaidHalalas: entries
        .filter((entry) => entry.type === 'PAYMENT' && entry.effective)
        .reduce((sum, entry) => sum - entry.amountHalalas, 0),
      outstandingHalalas: balance,
      outstandingSar: formatSar(balance),
    };
  });
}

export function statementToCsv(statement: SchoolStatement): string {
  return toCsv(
    ['التاريخ', 'النوع', 'المرجع', 'الوصف', 'المبلغ (هللات)', 'المبلغ (ر.س)', 'الرصيد (ر.س)', 'الحالة'],
    statement.entries.map((entry) => [
      entry.occurredAt,
      entry.type,
      entry.reference,
      entry.descriptionAr,
      entry.amountHalalas,
      entry.amountSar,
      entry.balanceSar,
      entry.status,
    ]),
  );
}

export async function checkCourseAccess(ctx: DbContext, courseId: string) {
  if (!ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const schoolId = ctx.schoolId;
  return withDb(ctx, async (tx) => {
    const access = await evaluateCourseAccess(tx, {
      schoolId,
      courseId,
      userId: ctx.userId,
      schoolRole: ctx.schoolRole,
      requireAssignment: !ctx.isPlatform && ctx.schoolRole === MembershipRole.STUDENT,
    });
    return {
      allowed: access.allowed,
      license: access.license,
      seats: access.seats,
      used: access.used,
      remaining: access.remaining,
      assigned: access.assigned,
    };
  });
}
