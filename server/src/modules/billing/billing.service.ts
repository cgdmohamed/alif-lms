import { randomUUID } from 'node:crypto';
import { InvoiceStatus, LicenseStatus, MembershipRole } from '@prisma/client';
import { env } from '../../env.js';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/http-error.js';
import { invoiceTotals } from '../../utils/money.js';
import { writeAudit } from '../../utils/audit.js';
import type { CreateOfferInput, RecordInstallmentInput } from './billing.schemas.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { evaluateCourseAccess } from './license-access.service.js';
import {
  notifyInvoiceIssued,
  notifyLicenseStatusChanged,
  notifyPaymentRecorded,
} from '../notifications/notification.events.js';

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

/** Shared by the public offer route and contract renewals. */
export async function createOfferTx(tx: Tx, input: CreateOfferInput, actorId: string) {
  const school = await tx.school.findUnique({ where: { id: input.schoolId } });
  if (!school) throw notFound('المدرسة غير موجودة');

  for (const item of input.items) {
    const course = await tx.course.findUnique({ where: { id: item.courseId } });
    if (!course) throw notFound(`الدورة غير موجودة: ${item.courseId}`);
  }

  const offer = await tx.subscriptionOffer.create({
    data: {
      schoolId: input.schoolId,
      createdById: actorId,
      validUntil: input.validUntil,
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
    metadata: { itemCount: input.items.length },
  });

  return offer;
}

export function createOffer(input: CreateOfferInput, actorId: string) {
  return withSystem((tx) => createOfferTx(tx, input, actorId));
}

/** Shared by the public invoice route and contract renewals. */
export async function issueInvoiceTx(tx: Tx, offerId: string, actorId: string) {
  const offer = await tx.subscriptionOffer.findUnique({
    where: { id: offerId },
    include: { items: true },
  });
  if (!offer) throw notFound('العرض غير موجود');
  if (offer.items.length === 0) throw badRequest('العرض لا يحتوي على دورات');
  if (offer.status === 'CANCELLED') throw conflict('العرض ملغي');

  const totals = invoiceTotals(offer.items);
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
      status: InvoiceStatus.AWAITING_TRANSFER,
      subtotalHalalas: totals.subtotalHalalas,
      vatAmountHalalas: totals.vatAmountHalalas,
      totalHalalas: totals.totalHalalas,
      bankAccountRef: env.BANK_ACCOUNT_REF,
      paymentReference,
      issuedAt: now,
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
    action: 'INVOICE_ISSUED',
    targetType: 'Invoice',
    targetId: invoice.id,
    schoolId: offer.schoolId,
    metadata: { totalHalalas: totals.totalHalalas, paymentReference },
  });

  return { ...invoice, licenses: await tx.license.findMany({ where: { invoiceId: invoice.id } }) };
}

export async function issueInvoice(offerId: string, actorId: string) {
  const invoice = await withSystem((tx) => issueInvoiceTx(tx, offerId, actorId));
  await notifyInvoiceIssued(invoice).catch(() => undefined);
  return invoice;
}

export async function recordInstallment(
  invoiceId: string,
  input: RecordInstallmentInput,
  actorId: string,
) {
  const result = await withSystem(async (tx) => {
    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw notFound('الفاتورة غير موجودة');
    if (invoice.status === InvoiceStatus.PAID || invoice.status === InvoiceStatus.VOID) {
      throw conflict('لا يمكن إضافة دفعة لهذه الفاتورة');
    }

    const remaining = invoice.totalHalalas - invoice.paidAmountHalalas;
    if (input.amountHalalas > remaining) {
      throw badRequest('المبلغ أكبر من المتبقي على الفاتورة');
    }

    await tx.installment.create({
      data: {
        schoolId: invoice.schoolId,
        invoiceId: invoice.id,
        amountHalalas: input.amountHalalas,
        bankReference: input.bankReference,
        receivedAt: input.receivedAt,
        recordedById: actorId,
        note: input.note,
      },
    });

    const paid = invoice.paidAmountHalalas + input.amountHalalas;
    const isPaid = paid === invoice.totalHalalas;
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmountHalalas: paid,
        status: isPaid ? InvoiceStatus.PAID : InvoiceStatus.PARTIAL,
      },
    });

    if (isPaid) {
      const licenses = await tx.license.findMany({ where: { invoiceId: invoice.id } });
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
      for (const license of licenses) {
        // Renewal licences follow the signed contract period; ordinary licences
        // keep the existing activation-date + periodMonths behaviour.
        const expiresAt = (license.contractId && endDates.get(license.contractId)) || addMonths(now, license.periodMonths);
        await tx.license.update({
          where: { id: license.id },
          data: {
            status: LicenseStatus.ACTIVE,
            activatedAt: now,
            expiresAt,
          },
        });
      }
      await writeAudit(tx, {
        actorId,
        action: 'LICENSES_ACTIVATED',
        targetType: 'Invoice',
        targetId: invoice.id,
        schoolId: invoice.schoolId,
        metadata: { licenseCount: licenses.length },
      });
    }

    await writeAudit(tx, {
      actorId,
      action: 'INSTALLMENT_RECORDED',
      targetType: 'Invoice',
      targetId: invoice.id,
      schoolId: invoice.schoolId,
      metadata: { amountHalalas: input.amountHalalas, bankReference: input.bankReference },
    });

    return tx.invoice.findUnique({
      where: { id: invoice.id },
      include: { installments: true, licenses: true },
    });
  });
  if (result) {
    await notifyPaymentRecorded(result, input.amountHalalas).catch(() => undefined);
    if (result.status === InvoiceStatus.PAID) {
      for (const license of result.licenses) {
        await notifyLicenseStatusChanged(license, LicenseStatus.ACTIVE).catch(() => undefined);
      }
    }
  }
  return result;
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
          installments: { orderBy: { createdAt: 'asc' } },
        },
      }),
      tx.invoice.count({ where }),
    ]);
    return paginate(rows, total, paging);
  });
}

export function getInvoice(id: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const invoice = await tx.invoice.findUnique({
      where: { id },
      include: {
        school: { select: { id: true, name: true, code: true, vatNumber: true, address: true } },
        installments: { orderBy: { createdAt: 'asc' } },
        licenses: true,
      },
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
