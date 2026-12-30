import { ContractStatus, InvoiceStatus, LicenseStatus, Prisma } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import {
  paginate,
  pageSkipTake,
  type Paginated,
  type Pagination,
} from '../../utils/pagination.js';
import {
  notifyContractRenewed,
  notifyInvoiceIssued,
} from '../notifications/notification.events.js';
import type {
  ChangeContractStatusInput,
  CreateContractInput,
  RenewContractInput,
} from './billing.schemas.js';
import { createOfferTx, issueInvoiceTx } from './billing.service.js';
import { listEffectiveStudentIds } from './license-access.service.js';

const contractInclude = Prisma.validator<Prisma.ContractInclude>()({
  school: { select: { id: true, name: true } },
  offer: { select: { id: true, status: true } },
  creator: { select: { id: true, name: true } },
  attachmentDocument: { select: { id: true, fileName: true } },
  renewedFrom: { select: { id: true, number: true } },
  renewals: { select: { id: true, number: true, status: true } },
  _count: { select: { licenses: true } },
});

type ContractRow = Prisma.ContractGetPayload<{ include: typeof contractInclude }>;

export type SeatUsageDto = {
  licenseId: string;
  schoolId: string;
  schoolName: string;
  courseId: string;
  courseTitle: string;
  contractId: string | null;
  contractNumber: string | null;
  status: LicenseStatus;
  seats: number;
  used: number;
  remaining: number;
  expiresAt: string;
};

export type ContractDto = {
  id: string;
  schoolId: string;
  schoolName: string;
  number: string;
  offerId: string;
  offerStatus: string;
  status: ContractStatus;
  serviceScope: string | null;
  deliveryMode: string;
  startDate: string;
  endDate: string;
  signedAt: string | null;
  attachmentDocumentId: string | null;
  attachmentName: string | null;
  renewedFromId: string | null;
  renewedFromNumber: string | null;
  renewals: Array<{ id: string; number: string; status: ContractStatus }>;
  licenseCount: number;
  createdById: string | null;
  createdByName: string | null;
  activatedAt: string | null;
  terminatedAt: string | null;
  terminationReason: string | null;
  createdAt: string;
};

function toDto(row: ContractRow): ContractDto {
  return {
    id: row.id,
    schoolId: row.schoolId,
    schoolName: row.school.name,
    number: row.number,
    offerId: row.offerId,
    offerStatus: row.offer.status,
    status: row.status,
    serviceScope: row.serviceScope,
    deliveryMode: row.deliveryMode,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate.toISOString(),
    signedAt: row.signedAt?.toISOString() ?? null,
    attachmentDocumentId: row.attachmentDocument?.id ?? null,
    attachmentName: row.attachmentDocument?.fileName ?? null,
    renewedFromId: row.renewedFromId,
    renewedFromNumber: row.renewedFrom?.number ?? null,
    renewals: row.renewals.map((renewal) => ({
      id: renewal.id,
      number: renewal.number,
      status: renewal.status,
    })),
    licenseCount: row._count.licenses,
    createdById: row.createdById,
    createdByName: row.creator?.name ?? null,
    activatedAt: row.activatedAt?.toISOString() ?? null,
    terminatedAt: row.terminatedAt?.toISOString() ?? null,
    terminationReason: row.terminationReason,
    createdAt: row.createdAt.toISOString(),
  };
}

async function nextContractNumber(tx: Tx): Promise<string> {
  const sequence = await tx.$queryRaw<Array<{ nextval: bigint }>>`
    SELECT nextval('contract_number_seq') AS nextval
  `;
  return `CNT-${new Date().getFullYear()}-${String(sequence[0]?.nextval ?? 0).padStart(6, '0')}`;
}

async function assertAttachment(
  tx: Tx,
  schoolId: string,
  attachmentDocumentId?: string | null,
): Promise<void> {
  if (!attachmentDocumentId) return;
  const document = await tx.schoolDocument.findFirst({
    where: { id: attachmentDocumentId, schoolId },
    select: { id: true },
  });
  if (!document) throw badRequest('مرفق العقد غير موجود لهذه المدرسة');
}

/** Renewals may not reduce seats below the students already served by a course. */
async function assertSeatsAtLeastUsed(
  tx: Tx,
  schoolId: string,
  items: Array<{ courseId: string; seats: number }>,
): Promise<void> {
  for (const item of items) {
    const used = (await listEffectiveStudentIds(tx, schoolId, item.courseId)).length;
    if (item.seats < used) {
      throw badRequest('عدد المقاعد أقل من عدد الطلاب المسندين حالياً');
    }
  }
}

function assertDateRange(startDate: Date, endDate: Date): void {
  if (endDate.getTime() <= startDate.getTime()) {
    throw badRequest('تاريخ نهاية العقد يجب أن يكون بعد تاريخ بدايته');
  }
}

/** A contract is built only from an approved (issued) offer with an invoice. */
export async function createContract(input: CreateContractInput, actorId: string) {
  const created = await withSystem(async (tx) => {
    assertDateRange(input.startDate, input.endDate);
    const offer = await tx.subscriptionOffer.findUnique({
      where: { id: input.offerId },
      include: { items: true, invoices: { select: { id: true } } },
    });
    if (!offer) throw notFound('العرض غير موجود');
    if (offer.schoolId !== input.schoolId) throw badRequest('العرض لا يخص هذه المدرسة');
    if (offer.status !== 'ISSUED' || offer.invoices.length === 0) {
      throw badRequest('يجب إصدار فاتورة العرض قبل إنشاء العقد');
    }
    if (await tx.contract.findUnique({ where: { offerId: offer.id }, select: { id: true } })) {
      throw conflict('يوجد عقد بالفعل لهذا العرض');
    }
    await assertAttachment(tx, input.schoolId, input.attachmentDocumentId);
    await assertSeatsAtLeastUsed(tx, input.schoolId, offer.items);

    const contract = await tx.contract.create({
      data: {
        schoolId: input.schoolId,
        offerId: offer.id,
        number: await nextContractNumber(tx),
        status: ContractStatus.DRAFT,
        serviceScope: input.serviceScope,
        deliveryMode: input.deliveryMode,
        startDate: input.startDate,
        endDate: input.endDate,
        signedAt: input.signedAt,
        attachmentDocumentId: input.attachmentDocumentId,
        createdById: actorId,
      },
    });
    // Existing licences belong to this offer. Attribution keeps their activation
    // dates and payment history, but the contract period governs their expiry:
    // an invoice may already be paid before the contract is created, in which
    // case recordInstallment will never get a chance to apply endDate again.
    await tx.license.updateMany({
      where: { invoiceId: { in: offer.invoices.map((invoice) => invoice.id) } },
      data: { contractId: contract.id, expiresAt: input.endDate },
    });
    await writeAudit(tx, {
      actorId,
      action: 'CONTRACT_CREATED',
      targetType: 'Contract',
      targetId: contract.id,
      schoolId: contract.schoolId,
      metadata: {
        number: contract.number,
        offerId: contract.offerId,
        deliveryMode: contract.deliveryMode,
        startDate: contract.startDate.toISOString(),
        endDate: contract.endDate.toISOString(),
      },
    });
    return tx.contract.findUniqueOrThrow({ where: { id: contract.id }, include: contractInclude });
  });
  return toDto(created);
}

export async function listContracts(
  ctx: DbContext,
  filters: { schoolId?: string; status?: ContractStatus },
  paging: Pagination,
): Promise<Paginated<ContractDto>> {
  return withDb(ctx, async (tx) => {
    const where = {
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.contract.findMany({
        where,
        include: contractInclude,
        orderBy: { startDate: 'desc' },
        ...pageSkipTake(paging),
      }),
      tx.contract.count({ where }),
    ]);
    return paginate(rows.map(toDto), total, paging);
  });
}

export async function getContract(id: string, ctx: DbContext, schoolId?: string) {
  return withDb(ctx, async (tx) => {
    const row = await tx.contract.findFirst({
      where: { id, ...(schoolId ? { schoolId } : {}) },
      include: contractInclude,
    });
    if (!row) throw notFound('العقد غير موجود');
    // What a renewal would copy: every course of the offer, whether or not its licence is still active.
    const items = await tx.offerItem.findMany({
      where: { offerId: row.offerId },
      select: { courseId: true, seats: true, course: { select: { title: true } } },
      orderBy: { id: 'asc' },
    });
    const seatItems = [];
    for (const item of items) {
      seatItems.push({
        courseId: item.courseId,
        courseTitle: item.course.title,
        seats: item.seats,
        used: (await listEffectiveStudentIds(tx, row.schoolId, item.courseId)).length,
      });
    }
    return { ...toDto(row), seatItems };
  });
}

/** Audited lifecycle transitions. Expiry is scheduler-only by design. */
export async function changeContractStatus(
  id: string,
  input: ChangeContractStatusInput,
  actorId: string,
) {
  const updated = await withSystem(async (tx) => {
    const contract = await tx.contract.findUnique({
      where: { id },
      include: { offer: { include: { invoices: { select: { id: true, status: true } } } }, licenses: true },
    });
    if (!contract) throw notFound('العقد غير موجود');

    const from = contract.status;
    let data: Prisma.ContractUpdateInput;
    const metadata: Record<string, Prisma.InputJsonValue> = { from, to: input.status };

    if (input.status === ContractStatus.APPROVED) {
      if (from !== ContractStatus.DRAFT) throw conflict('لا يمكن اعتماد العقد من حالته الحالية');
      const signedAt = input.signedAt ?? contract.signedAt;
      if (!signedAt) throw badRequest('يلزم تاريخ توقيع العقد');
      data = { status: ContractStatus.APPROVED, signedAt };
      metadata.signedAt = signedAt.toISOString();
    } else if (input.status === ContractStatus.ACTIVE) {
      if (from !== ContractStatus.APPROVED) throw conflict('لا يمكن تفعيل العقد من حالته الحالية');
      const paid = contract.offer.invoices.some((invoice) => invoice.status === InvoiceStatus.PAID);
      if (!paid || contract.licenses.length === 0 || contract.licenses.some((license) => license.status !== LicenseStatus.ACTIVE)) {
        throw badRequest('لا يمكن تفعيل العقد قبل سداد الفاتورة وتفعيل التراخيص');
      }
      data = { status: ContractStatus.ACTIVE, activatedAt: new Date() };
    } else if (input.status === ContractStatus.TERMINATED) {
      if (from !== ContractStatus.ACTIVE) throw conflict('لا يمكن إنهاء العقد من حالته الحالية');
      if (!input.reason) throw badRequest('يلزم سبب إنهاء العقد');
      data = { status: ContractStatus.TERMINATED, terminatedAt: new Date(), terminationReason: input.reason };
      metadata.reason = input.reason;
    } else {
      throw badRequest('حالة العقد المطلوبة غير مسموحة');
    }

    await tx.contract.update({ where: { id }, data });
    if (input.status === ContractStatus.TERMINATED) {
      const ended = await tx.license.updateMany({
        where: { contractId: id, status: { not: LicenseStatus.EXPIRED } },
        data: { status: LicenseStatus.EXPIRED, expiresAt: new Date() },
      });
      metadata.licensesEnded = ended.count;
    }
    await writeAudit(tx, {
      actorId,
      action: 'CONTRACT_STATUS_CHANGED',
      targetType: 'Contract',
      targetId: id,
      schoolId: contract.schoolId,
      metadata: metadata as Prisma.InputJsonValue,
    });
    return tx.contract.findUniqueOrThrow({ where: { id }, include: contractInclude });
  });
  return toDto(updated);
}

/**
 * Renewal clones the approved offer through the existing invoice engine, links
 * a new contract and new licences to it, and leaves the predecessor untouched.
 */
export async function renewContract(id: string, input: RenewContractInput, actorId: string) {
  const { contract: renewed, invoice } = await withSystem(async (tx) => {
    const previous = await tx.contract.findUnique({
      where: { id },
      include: { offer: { include: { items: true } } },
    });
    if (!previous) throw notFound('العقد غير موجود');
    if (previous.status !== ContractStatus.ACTIVE && previous.status !== ContractStatus.EXPIRED) {
      throw conflict('لا يمكن تجديد عقد غير نشط أو منتهٍ');
    }
    if (await tx.contract.findUnique({ where: { renewedFromId: id }, select: { id: true } })) {
      throw conflict('تم تجديد هذا العقد بالفعل');
    }
    assertDateRange(input.startDate, input.endDate);
    if (input.startDate.getTime() < previous.endDate.getTime()) {
      throw badRequest('تاريخ بداية التجديد يجب أن يكون بعد نهاية العقد الحالي');
    }
    await assertAttachment(tx, previous.schoolId, input.attachmentDocumentId);

    const overrides = new Map(
      (input.items ?? []).map((item) => [item.courseId, item.seats] as const),
    );
    const allowedCourseIds = new Set(previous.offer.items.map((item) => item.courseId));
    for (const courseId of overrides.keys()) {
      if (!allowedCourseIds.has(courseId)) throw badRequest('الدورة ليست ضمن العقد الأصلي');
    }
    const items = previous.offer.items.map((item) => ({
      courseId: item.courseId,
      seats: overrides.get(item.courseId) ?? item.seats,
      periodMonths: item.periodMonths,
      unitPriceHalalas: item.unitPriceHalalas,
    }));
    await assertSeatsAtLeastUsed(tx, previous.schoolId, items);

    const discount = previous.offer.discountBasisPoints
      ? { discountBasisPoints: previous.offer.discountBasisPoints }
      : { discountHalalas: previous.offer.discountHalalas };
    const offer = await createOfferTx(
      tx,
      {
        schoolId: previous.schoolId,
        items,
        validUntil: input.startDate,
        ...discount,
        discountReason: previous.offer.discountReason ?? undefined,
      },
      actorId,
    );
    const issued = await issueInvoiceTx(tx, offer.id, actorId);
    const contract = await tx.contract.create({
      data: {
        schoolId: previous.schoolId,
        offerId: offer.id,
        number: await nextContractNumber(tx),
        status: ContractStatus.DRAFT,
        serviceScope: previous.serviceScope,
        deliveryMode: previous.deliveryMode,
        startDate: input.startDate,
        endDate: input.endDate,
        signedAt: input.signedAt,
        attachmentDocumentId: input.attachmentDocumentId ?? previous.attachmentDocumentId,
        renewedFromId: previous.id,
        createdById: actorId,
      },
    });
    await tx.license.updateMany({
      where: { invoiceId: issued.id },
      data: { contractId: contract.id, expiresAt: input.endDate },
    });
    await writeAudit(tx, {
      actorId,
      action: 'CONTRACT_RENEWED',
      targetType: 'Contract',
      targetId: contract.id,
      schoolId: contract.schoolId,
      metadata: {
        fromId: previous.id,
        fromNumber: previous.number,
        toNumber: contract.number,
        startDate: contract.startDate.toISOString(),
        endDate: contract.endDate.toISOString(),
        seats: items.map((item) => ({ courseId: item.courseId, seats: item.seats })),
      },
    });
    return {
      contract: await tx.contract.findUniqueOrThrow({ where: { id: contract.id }, include: contractInclude }),
      invoice: issued,
    };
  });
  await notifyInvoiceIssued(invoice).catch(() => undefined);
  await notifyContractRenewed(renewed).catch(() => undefined);
  return toDto(renewed);
}

/** Licensed / used / available view built from existing licences and assignments. */
export function listSeatUsage(
  ctx: DbContext,
  filters: { schoolId?: string; courseId?: string },
  paging: Pagination,
): Promise<Paginated<SeatUsageDto>> {
  return withDb(ctx, async (tx) => {
    const where = {
      status: LicenseStatus.ACTIVE,
      expiresAt: { gt: new Date() },
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
      ...(filters.courseId ? { courseId: filters.courseId } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.license.findMany({
        where,
        include: {
          school: { select: { id: true, name: true } },
          course: { select: { id: true, title: true } },
          contract: { select: { id: true, number: true } },
        },
        orderBy: { expiresAt: 'asc' },
        ...pageSkipTake(paging),
      }),
      tx.license.count({ where }),
    ]);
    const items = await Promise.all(
      rows.map(async (license) => {
        const used = (await listEffectiveStudentIds(tx, license.schoolId, license.courseId)).length;
        return {
          licenseId: license.id,
          schoolId: license.schoolId,
          schoolName: license.school.name,
          courseId: license.courseId,
          courseTitle: license.course.title,
          contractId: license.contractId,
          contractNumber: license.contract?.number ?? null,
          status: license.status,
          seats: license.seats,
          used,
          remaining: Math.max(0, license.seats - used),
          expiresAt: license.expiresAt.toISOString(),
        };
      }),
    );
    return paginate(items, total, paging);
  });
}

/** Called by the notification scheduler; the `endDate` bound is repeated on write. */
export async function expireDueContracts(tx: Tx, now: Date) {
  const overdue = await tx.contract.findMany({
    where: { status: ContractStatus.ACTIVE, endDate: { lte: now } },
    select: { id: true, schoolId: true, number: true, endDate: true, createdById: true },
  });
  if (overdue.length === 0) return [];
  const expired = await tx.contract.updateManyAndReturn({
    where: {
      id: { in: overdue.map((contract) => contract.id) },
      status: ContractStatus.ACTIVE,
      endDate: { lte: now },
    },
    data: { status: ContractStatus.EXPIRED },
    select: { id: true, schoolId: true, number: true, endDate: true, createdById: true },
  });
  const owner = await tx.user.findFirst({
    where: { globalRole: 'PLATFORM_OWNER' },
    select: { id: true },
  });
  for (const contract of expired) {
    const actorId = contract.createdById ?? owner?.id;
    if (!actorId) continue;
    await writeAudit(tx, {
      actorId,
      action: 'CONTRACT_STATUS_CHANGED',
      targetType: 'Contract',
      targetId: contract.id,
      schoolId: contract.schoolId,
      metadata: { from: ContractStatus.ACTIVE, to: ContractStatus.EXPIRED, reason: 'end date reached', automatic: true },
    });
  }
  return expired;
}
