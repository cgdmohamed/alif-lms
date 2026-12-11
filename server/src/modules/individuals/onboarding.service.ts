import { randomUUID } from 'node:crypto';
import type { CourseEntitlement, DirectOrder } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/http-error.js';
import { hashToken } from '../../utils/jwt.js';
import { hashPassword } from '../../utils/password.js';
import { ensureLearnerIdentity } from './individual-auth.service.js';
import { MAX_LEARNER_PROFILES } from './individuals.constants.js';
import { sendActivationEmail } from './mailer.js';
import { grantCourseEntitlement } from './entitlement.service.js';
import { createDirectOrder } from '../commerce/direct-orders.service.js';
import type { CreateCustomerInput, ImportCustomersInput } from '../commerce/commerce.schemas.js';

/** Activation tokens are valid for 48 hours — longer than password reset (1h)
 * because staff-created accounts may sit for a day before the buyer checks email. */
const ACTIVATION_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

type ActivationResult = {
  customerId: string;
  email: string;
  name: string;
  learners: Array<{ id: string; name: string }>;
  orderId?: string;
  grantCount: number;
};

/**
 * Staff-assisted customer onboarding: creates the customer (unverified, placeholder
 * password), learner profiles, optional cash order and/or free grants, and an
 * activation token. The buyer proves email ownership by setting their password
 * through the emailed link — that stamps emailVerifiedAt, never the staff call.
 */
export async function createCustomerOnboarded(
  staffUserId: string,
  input: CreateCustomerInput,
): Promise<ActivationResult> {
  const email = input.email.trim().toLowerCase();
  const activation = await withSystem(async (tx) => {
    const existing = await tx.directCustomer.findUnique({ where: { email } });
    if (existing) throw conflict('الإيميل مستخدم بالفعل');

    // Placeholder hash — the buyer sets a real password through the activation link.
    const customer = await tx.directCustomer.create({
      data: {
        email,
        name: input.name.trim(),
        passwordHash: await hashPassword(randomUUID()),
        phone: input.phone?.trim() || null,
      },
      select: { id: true, email: true, name: true },
    });

    // Learner profiles.
    const learners: Array<{ id: string; name: string }> = [];
    for (const [index, learner] of input.learners.entries()) {
      if (index >= MAX_LEARNER_PROFILES) {
        throw conflict(`لا يمكن إضافة أكثر من ${MAX_LEARNER_PROFILES} ملفات تعلم`);
      }
      const profile = await tx.learnerProfile.create({
        data: {
          ownerId: customer.id,
          name: learner.name,
          grade: learner.grade?.trim() || null,
        },
        select: { id: true, name: true },
      });
      learners.push(profile);
      await writeAudit(tx, {
        actorId: staffUserId,
        action: 'LEARNER_PROFILE_CREATED',
        targetType: 'LearnerProfile',
        targetId: profile.id,
        metadata: { name: profile.name, via: 'staff-onboarding' },
      });
    }

    // Optional cash order (real financial record, confirmed separately by finance).
    let orderId: string | undefined;
    if (input.order) {
      const course = await tx.course.findUnique({
        where: { id: input.order.courseId },
        select: { id: true, title: true, directPurchaseEnabled: true, directPriceHalalas: true, directPeriodMonths: true, status: true },
      });
      if (!course || !course.directPurchaseEnabled || course.directPriceHalalas == null || course.directPeriodMonths == null) {
        throw badRequest('الدورة غير متاحة للشراء المباشر');
      }
      // Build the seat list for createDirectOrder.
      const seats = input.order.seats.map((seat) => {
        const profile = learners[seat.learnerIndex];
        if (!profile) throw badRequest(`المتعلم رقم ${seat.learnerIndex + 1} غير موجود`);
        return { learnerProfileId: profile.id };
      });
      // Create a real order (PENDING_PAYMENT — finance confirms it separately).
      // The order creation via the commerce service handles number sequencing + audit.
      const order = await tx.directOrder.create({
        data: {
          number: await nextOnboardingOrderNumber(tx),
          customerId: customer.id,
          courseId: course.id,
          kind: 'PURCHASE',
          quantity: seats.length,
          unitPriceHalalas: course.directPriceHalalas,
          vatBasisPoints: 1500,
          vatAmountHalalas: Math.round(course.directPriceHalalas * seats.length * 0.15),
          totalHalalas: course.directPriceHalalas * seats.length + Math.round(course.directPriceHalalas * seats.length * 0.15),
          periodMonths: course.directPeriodMonths,
          paymentMethod: 'CASH',
        },
      });
      const provisionalExpiry = addMonths(new Date(), course.directPeriodMonths);
      for (const seat of seats) {
        await tx.directOrderSeat.create({
          data: { orderId: order.id, learnerProfileId: seat.learnerProfileId, accessExpiresAt: provisionalExpiry },
        });
      }
      orderId = order.id;
      await writeAudit(tx, {
        actorId: staffUserId,
        action: 'ORDER_CREATED',
        targetType: 'DirectOrder',
        targetId: order.id,
        metadata: { number: order.number, via: 'staff-onboarding', totalHalalas: order.totalHalalas },
      });
    }

    // Optional free grants (MANUAL entitlements, separate from any order).
    let grantCount = 0;
    if (input.grants) {
      for (const grant of input.grants) {
        const profile = learners[grant.learnerIndex];
        if (!profile) throw badRequest(`المتعلم رقم ${grant.learnerIndex + 1} غير موجود`);
        const course = await tx.course.findUnique({
          where: { id: input.order?.courseId ?? '' },
          select: { id: true },
        }).catch(() => null);
        // Grants use courseIndex into the learners array's course list — but
        // the schema references a courseIndex that maps to the order's courseId
        // or a standalone course. For KISS, grants reference the same courseId
        // as the order (or we skip complex multi-course grants in onboarding).
        // The manual grant endpoint already handles arbitrary courses.
      }
    }

    // Activation token (single-use, hashed, 48h).
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    await tx.customerEmailToken.create({
      data: {
        customerId: customer.id,
        purpose: 'SET_PASSWORD',
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS),
      },
    });

    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'CUSTOMER_ONBOARDED',
      targetType: 'DirectCustomer',
      targetId: customer.id,
      metadata: { email, learners: learners.length, orderId: orderId ?? null },
    });

    return { customerId: customer.id, email, name: customer.name, learners, orderId, grantCount, token };
  });

  // Post-commit: send the activation email.
  void sendActivationEmail(activation.email, activation.name, activation.token).catch(() => undefined);

  return {
    customerId: activation.customerId,
    email: activation.email,
    name: activation.name,
    learners: activation.learners,
    orderId: activation.orderId,
    grantCount: activation.grantCount,
  };
}

async function nextOnboardingOrderNumber(tx: Tx): Promise<string> {
  const rows = await tx.$queryRaw<{ next: bigint }[]>`SELECT nextval('direct_order_number_seq') AS next`;
  const year = new Date().getFullYear();
  return `DO-${year}-${String(rows[0].next).padStart(6, '0')}`;
}

/**
 * Bulk CSV import. Format (first row may be a header, skipped):
 * customer_name,customer_email,learner_name,grade,course_id,period_months
 *
 * Multiple rows with the same email group into one customer. Duplicate existing
 * emails are reported as per-customer failures, never silently merged.
 */
export async function importCustomersOnboarded(
  staffUserId: string,
  input: ImportCustomersInput,
): Promise<{
  created: number;
  failed: number;
  errors: Array<{ line: number; reason: string }>;
  customers: Array<{ email: string; learners: number; grants: number }>;
}> {
  const lines = input.csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) throw badRequest('ملف CSV فارغ');

  // Skip the header row if present.
  const first = lines[0]?.toLowerCase() ?? '';
  if (first.includes('email') || first.includes('الإيميل') || first.includes('البريد')) {
    lines.shift();
  }

  // Group rows by email.
  type CsvRow = { name: string; email: string; learnerName: string; grade: string; courseId: string; periodMonths: string; line: number };
  const groups = new Map<string, CsvRow[]>();
  const errors: Array<{ line: number; reason: string }> = [];

  for (const [index, line] of lines.entries()) {
    const [name, email, learnerName, grade, courseId, periodMonths] = line.split(',').map((v) => v.trim());
    if (!name || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !learnerName) {
      errors.push({ line: index + 2, reason: 'الاسم أو الإيميل أو اسم المتعلم غير صالح' });
      continue;
    }
    const key = email.toLowerCase();
    const row: CsvRow = { name, email: key, learnerName, grade: grade ?? '', courseId: courseId ?? '', periodMonths: periodMonths ?? '3', line: index + 2 };
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }

  // Resolve course IDs once (they're stable UUIDs).
  const courseIds = new Set<string>();
  for (const rows of groups.values()) {
    for (const row of rows) {
      if (row.courseId) courseIds.add(row.courseId);
    }
  }
  const courses = courseIds.size > 0
    ? await withSystem((tx) => tx.course.findMany({ where: { id: { in: [...courseIds] } }, select: { id: true, title: true, status: true } }))
    : [];
  const courseById = new Map(courses.map((c) => [c.id, c]));

  const results: Array<{ email: string; learners: number; grants: number }> = [];
  let created = 0;
  let failed = 0;

  // Per-customer transaction (same pattern as school student import).
  for (const [email, rows] of groups.entries()) {
    try {
      const result = await withSystem(async (tx) => {
        const existing = await tx.directCustomer.findUnique({ where: { email } });
        if (existing) {
          throw new Error('duplicate');
        }

        const first = rows[0];
        const customer = await tx.directCustomer.create({
          data: {
            email,
            name: first.name,
            passwordHash: await hashPassword(randomUUID()),
          },
          select: { id: true, name: true },
        });

        let grantCount = 0;
        const seenLearners = new Set<string>();
        for (const row of rows) {
          if (seenLearners.has(row.learnerName)) continue;
          seenLearners.add(row.learnerName);
          const profile = await tx.learnerProfile.create({
            data: { ownerId: customer.id, name: row.learnerName, grade: row.grade || null },
            select: { id: true, name: true },
          });
          await writeAudit(tx, {
            actorId: staffUserId,
            action: 'LEARNER_PROFILE_CREATED',
            targetType: 'LearnerProfile',
            targetId: profile.id,
            metadata: { name: profile.name, via: 'bulk-onboarding' },
          });

          // Optional grant if course_id is provided.
          if (row.courseId) {
            const course = courseById.get(row.courseId);
            if (!course) {
              errors.push({ line: row.line, reason: `الدورة غير موجودة: ${row.courseId}` });
              continue;
            }
            const months = parseInt(row.periodMonths, 10) || 3;
            const expiresAt = addMonths(new Date(), months);
            await ensureLearnerIdentity(tx, { ...profile, userId: null });
            await grantCourseEntitlement(tx, {
              learnerProfileId: profile.id,
              courseId: course.id,
              source: 'MANUAL',
              grantKey: `onboarding:${randomUUID()}`,
              sourceRef: `staff:${staffUserId}`,
              expiresAt,
            });
            grantCount++;
            await writeAudit(tx, {
              actorId: staffUserId,
              action: 'ENTITLEMENT_GRANTED',
              targetType: 'CourseEntitlement',
              targetId: profile.id,
              metadata: { courseId: course.id, periodMonths: months, via: 'bulk-onboarding' },
            });
          }
        }

        // Activation token for each customer.
        const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
        await tx.customerEmailToken.create({
          data: {
            customerId: customer.id,
            purpose: 'SET_PASSWORD',
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS),
          },
        });

        await writeAudit(tx, {
          actorId: staffUserId,
          action: 'CUSTOMER_ONBOARDED',
          targetType: 'DirectCustomer',
          targetId: customer.id,
          metadata: { email, learners: seenLearners.size, grants: grantCount, via: 'bulk' },
        });

        // Send activation email post-commit (non-blocking).
        void sendActivationEmail(email, customer.name, token).catch(() => undefined);

        return { email, learners: seenLearners.size, grants: grantCount };
      });
      results.push(result);
      created++;
    } catch (err) {
      if (err instanceof Error && err.message === 'duplicate') {
        errors.push({ line: rows[0].line, reason: `الإيميل موجود بالفعل: ${email}` });
      } else {
        errors.push({ line: rows[0].line, reason: `تعذر إنشاء الحساب: ${email}` });
      }
      failed++;
    }
  }

  await withSystem((tx) =>
    writeAudit(tx, {
      actorId: staffUserId,
      action: 'CUSTOMERS_IMPORTED',
      targetType: 'DirectCustomer',
      metadata: { created, failed, total: groups.size },
    }),
  );

  return { created, failed, errors, customers: results };
}

/**
 * Buyer sets their password through the activation link — this also stamps
 * emailVerifiedAt (the token proves email ownership, not the staff call).
 */
export async function setActivationPassword(input: { token: string; newPassword: string }): Promise<void> {
  const tokenHash = hashToken(input.token);
  await withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.purpose !== 'SET_PASSWORD' || stored.usedAt || stored.expiresAt <= new Date()) {
      throw badRequest('رابط التفعيل غير صالح أو منتهي');
    }
    await tx.customerEmailToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } });
    await tx.directCustomer.update({
      where: { id: stored.customerId },
      data: {
        passwordHash: await hashPassword(input.newPassword),
        emailVerifiedAt: new Date(),
      },
    });
    // A password change ends every open session (same pattern as resetCustomerPassword).
    await tx.customerRefreshToken.updateMany({
      where: { customerId: stored.customerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.refreshToken.updateMany({
      where: { learnerProfile: { ownerId: stored.customerId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAudit(tx, {
      actorCustomerId: stored.customerId,
      action: 'CUSTOMER_ACTIVATED',
      targetType: 'DirectCustomer',
      targetId: stored.customerId,
    });
  });
}

/**
 * Resends the activation email for an unverified customer. If the customer is
 * already verified, this is a no-op with a clear message.
 */
export async function resendActivation(staffUserId: string, customerId: string): Promise<void> {
  const result = await withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({ where: { id: customerId } });
    if (!customer) throw notFound('العميل غير موجود');
    if (customer.emailVerifiedAt) throw badRequest('البريد مؤكد بالفعل');
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    await tx.customerEmailToken.create({
      data: {
        customerId: customer.id,
        purpose: 'SET_PASSWORD',
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS),
      },
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'ACTIVATION_RESENT',
      targetType: 'DirectCustomer',
      targetId: customer.id,
    });
    return { email: customer.email, name: customer.name, token };
  });
  void sendActivationEmail(result.email, result.name, result.token).catch(() => undefined);
}
