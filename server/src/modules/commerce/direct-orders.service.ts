import { randomUUID } from 'node:crypto';
import type { DirectOrderKind, DirectOrderStatus, Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { grantCourseEntitlement, revokeOrderEntitlements } from '../individuals/entitlement.service.js';
import { ensureLearnerIdentity } from '../individuals/individual-auth.service.js';
import { MAX_LEARNER_PROFILES } from '../individuals/individuals.constants.js';
import { sendOrderPaidEmail } from '../individuals/mailer.js';
import { formatInvoiceAmount } from '../billing/invoice-pdf.service.js';
import { buildDirectInvoicePdf } from './direct-invoice.service.js';
import { assertPurchasable, DEFAULT_VAT_BASIS_POINTS, directTotals } from './catalog.service.js';
import type {
  AdminOrdersQuery,
  CancelOrderInput,
  ConfirmPaymentInput,
  CreateDirectOrderInput,
  CreateRenewalOrderInput,
  ManualGrantInput,
  ManualOrderInput,
  RefundOrderInput,
  RevokeOrderInput,
} from './commerce.schemas.js';

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

async function nextNumber(tx: Tx, sequence: 'direct_order_number_seq' | 'direct_invoice_number_seq', prefix: string): Promise<string> {
  const rows = await tx.$queryRaw<{ next: bigint }[]>`SELECT nextval(${sequence}) AS next`;
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(rows[0].next).padStart(6, '0')}`;
}

/** Serializes every state transition on one order (confirm/cancel/refund/revoke). */
async function lockDirectOrder(tx: Tx, orderId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:direct-order:${orderId}`}, 0))`;
}

const orderInclude = {
  course: { select: { id: true, title: true } },
  customer: { select: { id: true, name: true, email: true } },
  seats: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      learnerProfileId: true,
      accessExpiresAt: true,
      entitlementId: true,
      learnerProfile: { select: { name: true } },
    },
  },
} satisfies Prisma.DirectOrderInclude;

type OrderDetail = Awaited<ReturnType<typeof loadOrder>>;

async function loadOrder(tx: Tx, orderId: string) {
  return tx.directOrder.findUnique({ where: { id: orderId }, include: orderInclude });
}

function toOrderDto(order: NonNullable<OrderDetail>) {
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    kind: order.kind,
    quantity: order.quantity,
    unitPriceHalalas: order.unitPriceHalalas,
    vatBasisPoints: order.vatBasisPoints,
    vatAmountHalalas: order.vatAmountHalalas,
    totalHalalas: order.totalHalalas,
    periodMonths: order.periodMonths,
    paymentMethod: order.paymentMethod,
    paymentNote: order.paymentNote,
    receiptRef: order.receiptRef,
    paymentConfirmedById: order.paymentConfirmedById,
    invoiceNumber: order.invoiceNumber,
    refundedAt: order.refundedAt,
    refundAmountHalalas: order.refundAmountHalalas,
    refundReason: order.refundReason,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    course: order.course,
    customer: order.customer,
    seats: order.seats.map((seat) => ({
      id: seat.id,
      learnerProfileId: seat.learnerProfileId,
      learnerName: seat.learnerProfile.name,
      accessExpiresAt: seat.accessExpiresAt,
      entitlementId: seat.entitlementId,
    })),
  };
}

type ResolvedSeat = { learnerProfileId: string; name: string };

/**
 * Each seat references an OWNED learner profile or creates a new one (within
 * the cap). A foreign profile is indistinguishable from a missing one.
 */
async function resolveSeats(
  tx: Tx,
  customerId: string,
  seats: Array<{ learnerProfileId?: string; name?: string; grade?: string }>,
  allowCreate: boolean,
): Promise<ResolvedSeat[]> {
  const resolved: ResolvedSeat[] = [];
  let profileCount = await tx.learnerProfile.count({ where: { ownerId: customerId } });
  for (const seat of seats) {
    if (seat.learnerProfileId) {
      const profile = await tx.learnerProfile.findUnique({
        where: { id: seat.learnerProfileId },
        select: { id: true, ownerId: true, name: true },
      });
      if (!profile || profile.ownerId !== customerId) throw notFound('الملف غير موجود');
      resolved.push({ learnerProfileId: profile.id, name: profile.name });
      continue;
    }
    if (!allowCreate) throw badRequest('التجديد يتطلب اختيار ملفات تعلّم موجودة');
    profileCount += 1;
    if (profileCount > MAX_LEARNER_PROFILES) {
      throw conflict(`لا يمكن إضافة أكثر من ${MAX_LEARNER_PROFILES} ملفات تعلم`);
    }
    const created = await tx.learnerProfile.create({
      data: { ownerId: customerId, name: seat.name as string, grade: seat.grade ?? null },
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'LEARNER_PROFILE_CREATED',
      targetType: 'LearnerProfile',
      targetId: created.id,
      metadata: { name: created.name, via: 'checkout' },
    });
    resolved.push({ learnerProfileId: created.id, name: created.name });
  }
  return resolved;
}

export async function createDirectOrder(
  customerId: string,
  input: CreateDirectOrderInput,
  options?: { initialStatus?: 'DRAFT' | 'PENDING_PAYMENT' },
) {
  return withSystem(async (tx) => {
    const course = await assertPurchasable(tx, input.courseId);
    const seats = await resolveSeats(tx, customerId, input.seats, true);
    const quantity = seats.length;
    const { subtotalHalalas, vatAmountHalalas, totalHalalas } = directTotals(
      course.directPriceHalalas,
      quantity,
      DEFAULT_VAT_BASIS_POINTS,
    );
    const number = await nextNumber(tx, 'direct_order_number_seq', 'DO');
    const order = await tx.directOrder.create({
      data: {
        number,
        customerId,
        courseId: course.id,
        kind: 'PURCHASE',
        quantity,
        unitPriceHalalas: course.directPriceHalalas,
        vatBasisPoints: DEFAULT_VAT_BASIS_POINTS,
        vatAmountHalalas,
        totalHalalas,
        periodMonths: course.directPeriodMonths,
        paymentMethod: 'CASH',
        ...(options?.initialStatus ? { status: options.initialStatus } : {}),
      },
    });
    const provisionalExpiry = addMonths(new Date(), course.directPeriodMonths);
    await tx.directOrderSeat.createMany({
      data: seats.map((seat) => ({
        orderId: order.id,
        learnerProfileId: seat.learnerProfileId,
        accessExpiresAt: provisionalExpiry,
      })),
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'ORDER_CREATED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: { number, courseId: course.id, quantity, totalHalalas, status: order.status },
    });
    const detail = await loadOrder(tx, order.id);
    return toOrderDto(detail as NonNullable<OrderDetail>);
  });
}

export async function createRenewalOrder(customerId: string, input: CreateRenewalOrderInput) {
  return withSystem(async (tx) => {
    const course = await assertPurchasable(tx, input.courseId);
    const seats = await resolveSeats(
      tx,
      customerId,
      input.seats.map((seat) => ({ learnerProfileId: seat.learnerProfileId })),
      false,
    );
    const quantity = seats.length;
    const { subtotalHalalas, vatAmountHalalas, totalHalalas } = directTotals(
      course.directPriceHalalas,
      quantity,
      DEFAULT_VAT_BASIS_POINTS,
    );
    const number = await nextNumber(tx, 'direct_order_number_seq', 'DO');
    const order = await tx.directOrder.create({
      data: {
        number,
        customerId,
        courseId: course.id,
        kind: 'RENEWAL',
        quantity,
        unitPriceHalalas: course.directPriceHalalas,
        vatBasisPoints: DEFAULT_VAT_BASIS_POINTS,
        vatAmountHalalas,
        totalHalalas,
        periodMonths: course.directPeriodMonths,
        paymentMethod: 'CASH',
      },
    });
    const provisionalExpiry = addMonths(new Date(), course.directPeriodMonths);
    await tx.directOrderSeat.createMany({
      data: seats.map((seat) => ({
        orderId: order.id,
        learnerProfileId: seat.learnerProfileId,
        accessExpiresAt: provisionalExpiry,
      })),
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'ORDER_CREATED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: { number, kind: 'RENEWAL', courseId: course.id, quantity, totalHalalas },
    });
    const detail = await loadOrder(tx, order.id);
    return toOrderDto(detail as NonNullable<OrderDetail>);
  });
}

export async function listMyOrders(customerId: string, page: number, pageSize: number) {
  return withSystem(async (tx) => {
    const where = { customerId };
    const [rows, total] = await Promise.all([
      tx.directOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: orderInclude,
      }),
      tx.directOrder.count({ where }),
    ]);
    return {
      items: rows.map(toOrderDto),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getMyOrder(customerId: string, orderId: string) {
  return withSystem(async (tx) => {
    const order = await loadOrder(tx, orderId);
    // Cross-customer access is indistinguishable from a missing order.
    if (!order || order.customerId !== customerId) throw notFound('الطلب غير موجود');
    return toOrderDto(order);
  });
}

export async function adminListOrders(query: AdminOrdersQuery) {
  return withSystem(async (tx) => {
    const where: Prisma.DirectOrderWhereInput = {
      ...(query.status
        ? { status: query.status as DirectOrderStatus }
        : {}),
      ...(query.kind ? { kind: query.kind as DirectOrderKind } : {}),
      ...(query.courseId ? { courseId: query.courseId } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      tx.directOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: orderInclude,
      }),
      tx.directOrder.count({ where }),
    ]);
    return {
      items: rows.map(toOrderDto),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  });
}

export async function adminGetOrder(orderId: string) {
  return withSystem(async (tx) => {
    const order = await loadOrder(tx, orderId);
    if (!order) throw notFound('الطلب غير موجود');
    return toOrderDto(order);
  });
}

/**
 * The single unpaid → PAID transition (DRAFT or PENDING_PAYMENT): one
 * transaction under the order's advisory lock marks the payment, provisions
 * one entitlement per seat (idempotent by grantKey `seat:<seatId>`), stamps
 * the sequential invoice number, and audits everything. Replays conflict (409).
 */
export async function confirmOrderPayment(
  orderId: string,
  staffUserId: string,
  input: ConfirmPaymentInput,
) {
  const detail = await withSystem(async (tx) => {
    await lockDirectOrder(tx, orderId);
    const order = await loadOrder(tx, orderId);
    if (!order) throw notFound('الطلب غير موجود');
    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'DRAFT') {
      throw conflict('تم تأكيد هذا الطلب مسبقاً');
    }
    if (order.kind === 'GIFT') throw badRequest('لا يمكن تأكيد دفع هدية');
    const now = new Date();

    const grantedEntitlementIds: string[] = [];
    for (const seat of order.seats) {
      // Serialize concurrent renewal computations for the same learner+course.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:entitlement:${seat.learnerProfileId}:${order.courseId}`}, 0))`;
      const profile = await tx.learnerProfile.findUniqueOrThrow({
        where: { id: seat.learnerProfileId },
      });
      await ensureLearnerIdentity(tx, profile);

      // Renewals extend the CURRENT effective end, never the raw now.
      let base = now;
      if (order.kind === 'RENEWAL') {
        const active = await tx.courseEntitlement.findFirst({
          where: {
            learnerProfileId: seat.learnerProfileId,
            courseId: order.courseId,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { expiresAt: 'desc' },
          select: { expiresAt: true },
        });
        if (active && active.expiresAt > base) base = active.expiresAt;
      }
      const accessExpiresAt = addMonths(base, order.periodMonths);
      const entitlement = await grantCourseEntitlement(tx, {
        learnerProfileId: seat.learnerProfileId,
        courseId: order.courseId,
        source: 'ORDER',
        grantKey: `seat:${seat.id}`,
        sourceSeatId: seat.id,
        startsAt: now,
        expiresAt: accessExpiresAt,
      });
      await tx.directOrderSeat.update({
        where: { id: seat.id },
        data: { entitlementId: entitlement.id, accessExpiresAt },
      });
      grantedEntitlementIds.push(entitlement.id);
    }

    const invoiceNumber = await nextNumber(tx, 'direct_invoice_number_seq', 'DI');
    await tx.directOrder.update({
      where: { id: order.id },
      data: {
        status: 'PAID',
        paidAt: now,
        provisionedAt: now,
        ...(input.paymentNote ? { paymentNote: input.paymentNote } : {}),
        ...(input.receiptRef ? { receiptRef: input.receiptRef } : {}),
        paymentConfirmedById: staffUserId,
        invoiceNumber,
      },
    });

    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'PAYMENT_CONFIRMED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: {
        number: order.number,
        invoiceNumber,
        totalHalalas: order.totalHalalas,
        receiptRef: input.receiptRef ?? null,
      },
    });
    for (const entitlementId of grantedEntitlementIds) {
      const entitlement = await tx.courseEntitlement.findUniqueOrThrow({
        where: { id: entitlementId },
      });
      await writeAudit(tx, {
        actorId: staffUserId,
        action: 'ENTITLEMENT_GRANTED',
        targetType: 'CourseEntitlement',
        targetId: entitlement.id,
        metadata: {
          learnerProfileId: entitlement.learnerProfileId,
          courseId: entitlement.courseId,
          expiresAt: entitlement.expiresAt.toISOString(),
        },
      });
    }
    const fresh = await loadOrder(tx, order.id);
    return { raw: fresh as NonNullable<OrderDetail>, dto: toOrderDto(fresh as NonNullable<OrderDetail>) };
  });

  // Post-commit: order-paid email with the invoice attached; failures logged.
  void (async () => {
    try {
      const pdf = await buildDirectInvoicePdf(invoiceData(detail.raw));
      await sendOrderPaidEmail(
        detail.dto.customer.email,
        detail.dto.customer.name,
        {
          orderNumber: detail.dto.number,
          invoiceNumber: detail.dto.invoiceNumber as string,
          courseTitle: detail.dto.course.title,
          totalLabel: formatInvoiceAmount(detail.dto.totalHalalas),
        },
        pdf,
      );
    } catch {
      // My Orders keeps the invoice downloadable; email is best-effort.
    }
  })();

  return detail.dto;
}

/**
 * Staff-recorded order for an existing customer in one of four modes:
 * DRAFT, PENDING_PAYMENT, PAID, GIFT. Paid/pending/draft reuse buyer order
 * creation and cash confirmation so pricing, VAT, numbering, entitlements,
 * audit and invoice email behave identically to the regular flow. Gifts are
 * zero-value records with MANUAL entitlements and no invoice or payment email.
 */
export async function createManualOrder(staffUserId: string, input: ManualOrderInput) {
  if (input.mode === 'GIFT') return createManualGiftOrder(staffUserId, input);
  const order = await createDirectOrder(
    input.customerId,
    { courseId: input.courseId, seats: input.seats },
    { initialStatus: input.mode === 'DRAFT' ? 'DRAFT' : 'PENDING_PAYMENT' },
  );
  if (input.mode === 'PAID') {
    return confirmOrderPayment(order.id, staffUserId, {
      paymentNote: input.paymentNote,
      receiptRef: input.receiptRef,
    });
  }
  return order;
}

/** Zero-value stakeholder gift: order record for «المبيعات», MANUAL grants. */
async function createManualGiftOrder(staffUserId: string, input: ManualOrderInput) {
  return withSystem(async (tx) => {
    const course = await assertPurchasable(tx, input.courseId);
    const seats = await resolveSeats(
      tx,
      input.customerId,
      input.seats.map((seat) => ({ learnerProfileId: seat.learnerProfileId })),
      false,
    );
    const periodMonths = input.periodMonths ?? course.directPeriodMonths;
    const now = new Date();
    const number = await nextNumber(tx, 'direct_order_number_seq', 'DO');
    const order = await tx.directOrder.create({
      data: {
        number,
        customerId: input.customerId,
        courseId: course.id,
        kind: 'GIFT',
        status: 'PAID',
        quantity: seats.length,
        unitPriceHalalas: 0,
        vatBasisPoints: 0,
        vatAmountHalalas: 0,
        totalHalalas: 0,
        periodMonths,
        paymentMethod: 'GIFT',
        paidAt: now,
        provisionedAt: now,
        paymentConfirmedById: staffUserId,
        ...(input.paymentNote ? { paymentNote: input.paymentNote } : {}),
        ...(input.receiptRef ? { receiptRef: input.receiptRef } : {}),
      },
    });
    const accessExpiresAt = addMonths(now, periodMonths);
    const grantedEntitlementIds: string[] = [];
    for (const seat of seats) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`alif:entitlement:${seat.learnerProfileId}:${course.id}`}, 0))`;
      const profile = await tx.learnerProfile.findUniqueOrThrow({ where: { id: seat.learnerProfileId } });
      await ensureLearnerIdentity(tx, profile);
      const createdSeat = await tx.directOrderSeat.create({
        data: { orderId: order.id, learnerProfileId: seat.learnerProfileId, accessExpiresAt },
      });
      const entitlement = await grantCourseEntitlement(tx, {
        learnerProfileId: seat.learnerProfileId,
        courseId: course.id,
        source: 'MANUAL',
        grantKey: `gift:${createdSeat.id}`,
        sourceSeatId: createdSeat.id,
        sourceRef: `gift:${order.number} staff:${staffUserId}`,
        startsAt: now,
        expiresAt: accessExpiresAt,
      });
      await tx.directOrderSeat.update({
        where: { id: createdSeat.id },
        data: { entitlementId: entitlement.id },
      });
      grantedEntitlementIds.push(entitlement.id);
    }
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'GIFT_ORDER_CREATED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: { number, courseId: course.id, quantity: seats.length, periodMonths },
    });
    for (const entitlementId of grantedEntitlementIds) {
      const entitlement = await tx.courseEntitlement.findUniqueOrThrow({ where: { id: entitlementId } });
      await writeAudit(tx, {
        actorId: staffUserId,
        action: 'ENTITLEMENT_GRANTED',
        targetType: 'CourseEntitlement',
        targetId: entitlement.id,
        metadata: {
          learnerProfileId: entitlement.learnerProfileId,
          courseId: entitlement.courseId,
          expiresAt: entitlement.expiresAt.toISOString(),
          source: 'MANUAL',
          giftOrderNumber: order.number,
        },
      });
    }
    const detail = await loadOrder(tx, order.id);
    return toOrderDto(detail as NonNullable<OrderDetail>);
  });
}

/**
 * Single source of truth for sales reports: only fulfilled paid sales count as
 * revenue and VAT. DRAFT, PENDING_PAYMENT, GIFT, CANCELLED, REFUNDED and
 * REVOKED never inflate revenue (refunds are represented by REFUNDED rows).
 */
export function isRevenueOrder(order: {
  status: DirectOrderStatus;
  kind: DirectOrderKind;
}): boolean {
  return order.status === 'PAID' && order.kind !== 'GIFT';
}

/** Aggregates revenue from a row set using isRevenueOrder. */
export function sumRevenue(
  orders: Array<{
    status: DirectOrderStatus;
    kind: DirectOrderKind;
    totalHalalas: number;
    vatAmountHalalas: number;
  }>,
): { revenueHalalas: number; vatHalalas: number; netHalalas: number; count: number } {
  const revenue = orders.filter(isRevenueOrder);
  const revenueHalalas = revenue.reduce((sum, row) => sum + row.totalHalalas, 0);
  const vatHalalas = revenue.reduce((sum, row) => sum + row.vatAmountHalalas, 0);
  return {
    revenueHalalas,
    vatHalalas,
    netHalalas: revenueHalalas - vatHalalas,
    count: revenue.length,
  };
}

export async function cancelOrder(orderId: string, staffUserId: string, input: CancelOrderInput) {
  return withSystem(async (tx) => {
    await lockDirectOrder(tx, orderId);
    const order = await loadOrder(tx, orderId);
    if (!order) throw notFound('الطلب غير موجود');
    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'DRAFT') {
      throw conflict('لا يمكن إلغاء طلب غير معلّق أو مسودة');
    }
    await tx.directOrder.update({
      where: { id: order.id },
      data: { status: 'CANCELLED' },
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'ORDER_CANCELLED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: { number: order.number, reason: input.reason ?? null },
    });
    const fresh = await loadOrder(tx, order.id);
    return toOrderDto(fresh as NonNullable<OrderDetail>);
  });
}

/**
 * Staff-initiated cash refund: marks the order REFUNDED and revokes exactly
 * this order's grants (`sourceSeatId` targeting). Sibling orders' grants and
 * manual grants survive; learning history is never deleted.
 */
export async function refundOrder(orderId: string, staffUserId: string, input: RefundOrderInput) {
  return withSystem(async (tx) => {
    await lockDirectOrder(tx, orderId);
    const order = await loadOrder(tx, orderId);
    if (!order) throw notFound('الطلب غير موجود');
    if (order.status !== 'PAID' || order.kind === 'GIFT') {
      throw conflict('لا يمكن استرجاع طلب غير مدفوع');
    }
    const seatIds = order.seats.map((seat) => seat.id);
    const revokedCount = await revokeOrderEntitlements(tx, seatIds, input.refundReason);
    await tx.directOrder.update({
      where: { id: order.id },
      data: {
        status: 'REFUNDED',
        refundedAt: new Date(),
        refundAmountHalalas: input.refundAmountHalalas ?? order.totalHalalas,
        refundReason: input.refundReason,
      },
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'REFUND_RECORDED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: {
        number: order.number,
        refundAmountHalalas: input.refundAmountHalalas ?? order.totalHalalas,
        reason: input.refundReason,
        revokedEntitlements: revokedCount,
      },
    });
    const fresh = await loadOrder(tx, order.id);
    return toOrderDto(fresh as NonNullable<OrderDetail>);
  });
}

/** Access revocation without a refund (policy/abuse): same targeted revoke. */
export async function revokeOrderAccess(orderId: string, staffUserId: string, input: RevokeOrderInput) {
  return withSystem(async (tx) => {
    await lockDirectOrder(tx, orderId);
    const order = await loadOrder(tx, orderId);
    if (!order) throw notFound('الطلب غير موجود');
    if (order.status !== 'PAID') throw conflict('لا يمكن إيقاف وصول طلب غير مدفوع');
    const seatIds = order.seats.map((seat) => seat.id);
    const revokedCount = await revokeOrderEntitlements(tx, seatIds, input.reason);
    await tx.directOrder.update({
      where: { id: order.id },
      data: { status: 'REVOKED' },
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'ACCESS_REVOKED',
      targetType: 'DirectOrder',
      targetId: order.id,
      metadata: { number: order.number, reason: input.reason, revokedEntitlements: revokedCount },
    });
    const fresh = await loadOrder(tx, order.id);
    return toOrderDto(fresh as NonNullable<OrderDetail>);
  });
}

/** Comp/support grant: a MANUAL entitlement born ACTIVE, fully audited. */
export async function manualGrant(staffUserId: string, input: ManualGrantInput) {
  return withSystem(async (tx) => {
    const profile = await tx.learnerProfile.findUnique({ where: { id: input.learnerProfileId } });
    if (!profile) throw notFound('الملف غير موجود');
    const course = await tx.course.findUnique({ where: { id: input.courseId }, select: { id: true, title: true } });
    if (!course) throw notFound('الدورة غير موجودة');
    await ensureLearnerIdentity(tx, profile);
    const now = new Date();
    const entitlement = await grantCourseEntitlement(tx, {
      learnerProfileId: profile.id,
      courseId: course.id,
      source: 'MANUAL',
      grantKey: `manual:${randomUUID()}`,
      sourceRef: input.note ?? `staff:${staffUserId}`,
      startsAt: now,
      expiresAt: addMonths(now, input.periodMonths),
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'MANUAL_GRANT',
      targetType: 'CourseEntitlement',
      targetId: entitlement.id,
      metadata: {
        learnerProfileId: profile.id,
        courseId: course.id,
        periodMonths: input.periodMonths,
        note: input.note ?? null,
      },
    });
    return {
      id: entitlement.id,
      learnerProfileId: entitlement.learnerProfileId,
      courseId: entitlement.courseId,
      startsAt: entitlement.startsAt,
      expiresAt: entitlement.expiresAt,
      status: entitlement.status,
    };
  });
}

/** Invoice stream data for a PAID order (the only orders with invoices). */
function invoiceData(order: NonNullable<OrderDetail>) {
  return {
    orderNumber: order.number,
    invoiceNumber: order.invoiceNumber as string,
    status: order.status,
    paidAt: order.paidAt,
    // A deleted account leaves only the billing name kept on the order.
    customerName: order.billingName ?? order.customer.name,
    customerEmail: order.billingName ? '—' : order.customer.email,
    courseTitle: order.course.title,
    quantity: order.quantity,
    // The invoice lists the seat price before VAT; derived so older orders stay correct too.
    unitPriceHalalas: Math.round((order.totalHalalas - order.vatAmountHalalas) / order.quantity),
    vatBasisPoints: order.vatBasisPoints,
    subtotalHalalas: order.totalHalalas - order.vatAmountHalalas,
    vatAmountHalalas: order.vatAmountHalalas,
    totalHalalas: order.totalHalalas,
    paymentMethodLabel: 'نقدي',
    paymentNote: order.paymentNote,
    receiptRef: order.receiptRef,
  };
}

/** Builds the on-demand invoice PDF for an already-PAID order. */
export async function buildOrderInvoicePdf(orderId: string): Promise<{ buffer: Buffer; invoiceNumber: string; filename: string }> {
  const order = await withSystem((tx) => loadOrder(tx, orderId));
  if (!order) throw notFound('الطلب غير موجود');
  // An invoice number exists only once money was received, so a later refund or
  // revocation keeps the document available; the PDF prints the current status.
  if (order.kind === 'GIFT' || !order.invoiceNumber) {
    throw badRequest('لا توجد فاتورة لهذا الطلب بعد');
  }
  const buffer = await buildDirectInvoicePdf(invoiceData(order));
  return { buffer, invoiceNumber: order.invoiceNumber, filename: `invoice-${order.invoiceNumber}.pdf` };
}
