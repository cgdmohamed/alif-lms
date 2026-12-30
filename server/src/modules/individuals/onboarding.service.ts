import { randomUUID } from 'node:crypto';
import { Prisma, type CourseEntitlement, type DirectOrder } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../utils/http-error.js';
import { hashToken } from '../../utils/jwt.js';
import { hashPassword } from '../../utils/password.js';
import { ensureLearnerIdentity } from './individual-auth.service.js';
import { MAX_LEARNER_PROFILES } from './individuals.constants.js';
import { isEmailConfigured, sendActivationEmail, sendBackgroundEmail, sendConfirmedEmail } from './mailer.js';
import { grantCourseEntitlement } from './entitlement.service.js';
import { createDirectOrder } from '../commerce/direct-orders.service.js';
import type { CreateCustomerInput, ImportCustomersInput, SetActivationPasswordInput } from '../commerce/commerce.schemas.js';
import { DEFAULT_VAT_BASIS_POINTS, directTotals } from '../commerce/catalog.service.js';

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
 * Admin customer listing: returns ALL DirectCustomer rows (not just those with
 * orders), with the actual emailVerifiedAt so activation status is accurate.
 * Paginated, with the real learner profile count per customer.
 */
export async function adminListCustomers(
  page: number,
  pageSize: number,
): Promise<{
  items: Array<{
    id: string;
    email: string;
    name: string;
    phone: string | null;
    emailVerifiedAt: Date | null;
    createdAt: Date;
    learnerCount: number;
  }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.directCustomer.findMany({
        orderBy: [{ deletionRequestedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          emailVerifiedAt: true,
          deletionRequestedAt: true,
          createdAt: true,
          _count: { select: { learnerProfiles: true } },
        },
      }),
      tx.directCustomer.count(),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        name: row.name,
        phone: row.phone,
        emailVerifiedAt: row.emailVerifiedAt,
        deletionRequestedAt: row.deletionRequestedAt,
        createdAt: row.createdAt,
        learnerCount: row._count.learnerProfiles,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

/** Learner profiles owned by one customer, for staff-created manual sales. */
export async function adminListCustomerLearners(customerId: string): Promise<
  Array<{ id: string; name: string; grade: string | null }>
> {
  return withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) throw notFound('العميل غير موجود');
    return tx.learnerProfile.findMany({
      where: { ownerId: customerId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, grade: true },
    });
  });
}


export async function adminGetCustomer360(customerId: string) {
  return withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        emailVerifiedAt: true,
        policyVersion: true,
        policyAcceptedAt: true,
        createdAt: true,
        learnerProfiles: {
          select: { id: true, name: true, grade: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
        orders: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            number: true,
            status: true,
            kind: true,
            quantity: true,
            totalHalalas: true,
            vatAmountHalalas: true,
            periodMonths: true,
            invoiceNumber: true,
            paidAt: true,
            createdAt: true,
            course: { select: { id: true, title: true } },
            seats: {
              select: {
                id: true,
                learnerProfileId: true,
                accessExpiresAt: true,
                learnerProfile: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!customer) throw notFound('الحساب غير موجود');
    const now = new Date();
    const [activeEntitlements, audit] = await Promise.all([
      tx.courseEntitlement.count({
        where: { learnerProfile: { ownerId: customerId }, revokedAt: null, expiresAt: { gt: now } },
      }),
      tx.auditLog.findMany({
        where: { actorCustomerId: customerId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, action: true, targetType: true, targetId: true, metadata: true, createdAt: true },
      }),
    ]);
    const paidOrders = customer.orders.filter((o) => o.status === 'PAID' && o.kind !== 'GIFT');
    const totalRevenueHalalas = paidOrders.reduce((sum, o) => sum + o.totalHalalas, 0);
    return {
      customer: {
        id: customer.id,
        email: customer.email,
        name: customer.name,
        phone: customer.phone,
        emailVerifiedAt: customer.emailVerifiedAt,
        policyVersion: customer.policyVersion,
        policyAcceptedAt: customer.policyAcceptedAt,
        createdAt: customer.createdAt,
      },
      learners: customer.learnerProfiles,
      orders: customer.orders.map((o) => ({
        ...o,
        seats: o.seats.map((s) => ({
          id: s.id,
          learnerProfileId: s.learnerProfileId,
          learnerName: s.learnerProfile.name,
          accessExpiresAt: s.accessExpiresAt,
        })),
      })),
      stats: {
        learnerCount: customer.learnerProfiles.length,
        orderCount: customer.orders.length,
        activeEntitlements,
        totalRevenueHalalas,
      },
      recentActivity: audit,
    };
  });
}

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
  if (!isEmailConfigured()) throw new HttpError(503, 'EMAIL_DELIVERY_FAILED', 'خدمة البريد الإلكتروني غير مهيأة. تواصل مع الدعم.');
  const email = input.email.trim().toLowerCase();
  const activation = await withSystem(async (tx) => {
    const existing = await tx.directCustomer.findUnique({ where: { email } });
    if (existing) throw conflict('الإيميل مستخدم بالفعل');

    // Placeholder hash — the buyer sets a real password through the activation link.
    const customer = await tx.directCustomer.create({
      data: {
        needsSetup: true,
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
      // Reuse the shared purchasability check so onboarding can never sell
      // a draft/archived course that retains its direct-purchase settings.
      const course = await tx.course.findUnique({
        where: { id: input.order.courseId },
        select: {
          id: true,
          title: true,
          status: true,
          directPurchaseEnabled: true,
          directPriceHalalas: true,
          directPeriodMonths: true,
        },
      });
      if (
        !course ||
        course.status !== 'PUBLISHED' ||
        !course.directPurchaseEnabled ||
        course.directPriceHalalas == null ||
        course.directPeriodMonths == null
      ) {
        throw badRequest('الدورة غير متاحة للشراء المباشر');
      }
      // Build the seat list for createDirectOrder.
      const seats = input.order.seats.map((seat) => {
        const profile = learners[seat.learnerIndex];
        if (!profile) throw badRequest(`الطالب رقم ${seat.learnerIndex + 1} غير موجود`);
        return { learnerProfileId: profile.id };
      });
      const totals = directTotals(course.directPriceHalalas, seats.length, DEFAULT_VAT_BASIS_POINTS);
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
          vatBasisPoints: DEFAULT_VAT_BASIS_POINTS,
          vatAmountHalalas: totals.vatAmountHalalas,
          totalHalalas: totals.totalHalalas,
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
    if (input.grants && input.grants.length > 0) {
      // Ensure each learner identity once. Reusing the returned userId avoids a
      // unique-email collision when multiple grants target the same learner.
      const identityByProfile = new Map<string, string>();
      for (const grant of input.grants) {
        const profile = learners[grant.learnerIndex];
        if (!profile) throw badRequest(`الطالب رقم ${grant.learnerIndex + 1} غير موجود`);
        // Grants reference a courseId directly (same as the manual grant endpoint).
        const course = await tx.course.findUnique({
          where: { id: grant.courseId },
          select: { id: true, title: true },
        });
        if (!course) throw badRequest(`الدورة غير موجودة: ${grant.courseId}`);
        let learnerUserId = identityByProfile.get(profile.id) ?? null;
        if (!learnerUserId) {
          const identity = await ensureLearnerIdentity(tx, { ...profile, userId: null });
          learnerUserId = identity.id;
          identityByProfile.set(profile.id, learnerUserId);
        }
        const expiresAt = addMonths(new Date(), grant.periodMonths);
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
          metadata: {
            courseId: course.id,
            periodMonths: grant.periodMonths,
            via: 'staff-onboarding',
          },
        });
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
  sendBackgroundEmail('onboarding-activation', () => sendActivationEmail(activation.email, activation.name, activation.token));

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
 * Multiple rows with the same email group into one customer.
 */
async function prepareCustomerImport(input: ImportCustomersInput) {
  const headerLabels = new Set([
    'customer_name',
    'customer_email',
    'learner_name',
    'grade',
    'course_id',
    'period_months',
    'name',
    'email',
    'learner',
    'اسم العميل',
    'البريد الإلكتروني',
    'البريد',
    'اسم الطالب',
    'الصف',
    'معرف الدورة',
    'مدة الاشتراك',
  ]);
  const records = 'rows' in input ? input.rows : input.csv
    .split(/\r?\n/)
    .map((value, index) => ({ value: value.trim(), line: index + 1 }))
    .filter(({ value }) => value)
    .flatMap(({ value, line }, index) => {
      const cells = value.split(',').map((cell) => cell.trim());
      if (index === 0 && cells.some((cell) => headerLabels.has(cell.toLowerCase()))) return [];
      const [name = '', email = '', learnerName = '', grade = '', courseId = '', periodMonths = ''] = cells;
      return [{ name, email, learnerName, grade, courseId, periodMonths, line }];
    });
  if (records.length === 0) throw badRequest('ملف CSV فارغ');

  // Group rows by email.
  type CsvRow = { name: string; email: string; learnerName: string; grade: string; courseId: string; periodMonths: string; line: number };
  const groups = new Map<string, CsvRow[]>();
  const errors: Array<{ line: number; reason: string }> = [];
  const skipped: Array<{ line: number; reason: string }> = [];
  let failed = 0;

  for (const { name, email, learnerName, grade, courseId, periodMonths, line } of records) {
    const key = email.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key)) {
      errors.push({ line, reason: 'البريد الإلكتروني غير صالح' });
      failed++;
      continue;
    }
    const row: CsvRow = {
      name,
      email: key,
      learnerName,
      grade,
      courseId: courseId.toLowerCase(),
      periodMonths,
      line,
    };
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const courseIds = [...new Set(records.map((row) => row.courseId.toLowerCase()).filter((id) => UUID_RE.test(id)))];
  const [courses, customers] = await withSystem((tx) => Promise.all([
    tx.course.findMany({ where: { id: { in: courseIds } }, select: { id: true } }),
    tx.directCustomer.findMany({ where: { email: { in: [...groups.keys()] } }, select: { email: true } }),
  ]));
  const existing = new Set(customers.map(({ email }) => email));
  const knownCourses = new Set(courses.map(({ id }) => id));
  const ready = new Map<string, CsvRow[]>();

  for (const [email, rows] of groups.entries()) {
    const distinctLearners = new Set(rows.map((r) => r.learnerName));
    if (existing.has(email)) {
      for (const { line } of rows) skipped.push({ line, reason: 'حساب العميل موجود بالفعل' });
      continue;
    }
    let issue: string | undefined;
    if (rows.some((row) => !row.name || !row.learnerName)) issue = 'اسم العميل أو اسم الطالب مفقود';
    else if (new Set(rows.map((row) => row.name)).size > 1) issue = 'أسماء عملاء مختلفة للبريد نفسه';
    else if (distinctLearners.size > MAX_LEARNER_PROFILES) issue = `عدد الطلاب يتجاوز الحد (${MAX_LEARNER_PROFILES})`;

    const grades = new Map<string, string>();
    const grants = new Map<string, number>();
    const uniqueRows: CsvRow[] = [];
    const duplicateLines: number[] = [];
    for (const row of rows) {
      if (issue) break;
      if (grades.has(row.learnerName) && grades.get(row.learnerName) !== row.grade) {
        issue = 'صفوف دراسية مختلفة للطالب نفسه';
        break;
      }
      grades.set(row.learnerName, row.grade);
      if (row.courseId && !UUID_RE.test(row.courseId)) {
        issue = 'معرّف الدورة غير صالح';
        break;
      }
      if (row.courseId && !knownCourses.has(row.courseId)) {
        issue = 'الدورة غير موجودة';
        break;
      }
      const months = row.courseId ? Number(row.periodMonths || '3') : 0;
      if (row.courseId && (!Number.isInteger(months) || months < 1 || months > 36)) {
        issue = 'مدة الاشتراك يجب أن تكون من 1 إلى 36 شهراً';
        break;
      }
      const key = JSON.stringify([row.learnerName, row.courseId]);
      const previousMonths = grants.get(key);
      if (previousMonths === undefined) {
        grants.set(key, months);
        uniqueRows.push(row);
      } else if (previousMonths === months) {
        duplicateLines.push(row.line);
      } else {
        issue = 'مدد مختلفة للدورة نفسها للطالب نفسه';
        break;
      }
    }
    if (issue) {
      for (const { line } of rows) errors.push({ line, reason: issue });
      failed++;
      continue;
    }
    for (const line of duplicateLines) skipped.push({ line, reason: 'صف مطابق مكرّر في الملف' });
    ready.set(email, uniqueRows);
  }
  return { ready, errors, skipped, failed };
}

export async function previewCustomerImport(input: ImportCustomersInput) {
  const { ready, errors, skipped } = await prepareCustomerImport(input);
  const readyLines = [...ready.values()].flatMap((rows) => rows.map(({ line }) => line));
  return { ready: readyLines.length, readyLines, errors, skipped };
}

export async function importCustomersOnboarded(staffUserId: string, input: ImportCustomersInput) {
  if (!isEmailConfigured()) throw new HttpError(503, 'EMAIL_DELIVERY_FAILED', 'خدمة البريد الإلكتروني غير مهيأة. تواصل مع الدعم.');
  const { ready, errors, skipped, failed: validationFailures } = await prepareCustomerImport(input);
  const results: Array<{ email: string; learners: number; grants: number }> = [];
  let failed = validationFailures;

  for (const [email, rows] of ready.entries()) {
    try {
      const result = await withSystem(async (tx) => {
        const existing = await tx.directCustomer.findUnique({ where: { email } });
        if (existing) {
          throw new Error('duplicate');
        }

        const first = rows[0];
        const customer = await tx.directCustomer.create({
          data: {
            needsSetup: true,
            email,
            name: first.name,
            passwordHash: await hashPassword(randomUUID()),
          },
          select: { id: true, name: true },
        });

        let grantCount = 0;
        // Map learner names to created profile IDs so repeated rows (same
        // learner, different courses) reuse the profile instead of skipping
        // the grant (review fix #4). Also track the compat identity userId so
        // ensureLearnerIdentity is not re-run with a stale null userId.
        const learnerByName = new Map<string, { id: string; userId: string | null }>();
        for (const row of rows) {
          let profile = learnerByName.get(row.learnerName);
          if (!profile) {
            const created = await tx.learnerProfile.create({
              data: { ownerId: customer.id, name: row.learnerName, grade: row.grade || null },
              select: { id: true, name: true, userId: true },
            });
            profile = { id: created.id, userId: created.userId };
            learnerByName.set(row.learnerName, profile);
            await writeAudit(tx, {
              actorId: staffUserId,
              action: 'LEARNER_PROFILE_CREATED',
              targetType: 'LearnerProfile',
              targetId: created.id,
              metadata: { name: created.name, via: 'bulk-onboarding' },
            });
          }

          // Optional grant if course_id is provided.
          if (row.courseId) {
            const months = Number(row.periodMonths || '3');
            const expiresAt = addMonths(new Date(), months);
            const identity = await ensureLearnerIdentity(tx, {
              id: profile.id,
              name: row.learnerName,
              userId: profile.userId,
            });
            profile.userId = identity.id;
            await grantCourseEntitlement(tx, {
              learnerProfileId: profile.id,
              courseId: row.courseId,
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
              metadata: { courseId: row.courseId, periodMonths: months, via: 'bulk-onboarding' },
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
          metadata: { email, learners: learnerByName.size, grants: grantCount, via: 'bulk' },
        });

        return { email, name: customer.name, token, learners: learnerByName.size, grants: grantCount };
      });
      // The customer has committed; delivery failures must not count it as
      // failed or suggest a retry that would duplicate the account.
      sendBackgroundEmail('bulk-onboarding-activation', () => sendActivationEmail(result.email, result.name, result.token));
      results.push({ email: result.email, learners: result.learners, grants: result.grants });
    } catch (err) {
      if ((err instanceof Error && err.message === 'duplicate') ||
          (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' &&
            Array.isArray(err.meta?.target) && err.meta.target.includes('email'))) {
        for (const { line } of rows) skipped.push({ line, reason: 'حساب العميل موجود بالفعل' });
      } else {
        for (const { line } of rows) errors.push({ line, reason: 'تعذّر إنشاء حساب العميل' });
        failed++;
      }
    }
  }

  await withSystem((tx) =>
    writeAudit(tx, {
      actorId: staffUserId,
      action: 'CUSTOMERS_IMPORTED',
      targetType: 'DirectCustomer',
      metadata: { created: results.length, failed, skipped: skipped.length },
    }),
  );

  return { created: results.length, failed, errors, skipped, customers: results };
}

/**
 * Buyer sets their password through the activation link — this also stamps
 * emailVerifiedAt (the token proves email ownership, not the staff call).
 */
/** What the activation form asks the buyer to check or fill in; reading it does not use the token. */
export async function getActivationDetails(token: string) {
  return withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!stored || stored.purpose !== 'SET_PASSWORD' || stored.usedAt || stored.expiresAt <= new Date()) {
      throw badRequest('رابط التفعيل غير صالح أو منتهي');
    }
    const customer = await tx.directCustomer.findUnique({
      where: { id: stored.customerId },
      select: {
        name: true,
        email: true,
        phone: true,
        needsSetup: true,
        learnerProfiles: { select: { id: true, name: true, grade: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!customer?.needsSetup) throw badRequest('رابط التفعيل غير صالح أو منتهي');
    return { name: customer.name, email: customer.email, phone: customer.phone, learners: customer.learnerProfiles };
  });
}

export async function setActivationPassword(input: SetActivationPasswordInput): Promise<void> {
  const tokenHash = hashToken(input.token);
  await withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.purpose !== 'SET_PASSWORD') {
      throw badRequest('رابط التفعيل غير صالح أو منتهي');
    }

    // Atomically claim the token so concurrent requests with the same token
    // cannot both proceed (only one update will match an unused, unexpired row).
    const claimed = await tx.customerEmailToken.updateMany({
      where: {
        id: stored.id,
        purpose: 'SET_PASSWORD',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw badRequest('رابط التفعيل غير صالح أو منتهي');
    }

    // Serialize activation per customer to prevent concurrent different-token
    // requests from both passing the verified check and overwriting password.
    await tx.$queryRaw`SELECT id FROM "DirectCustomer" WHERE id = CAST(${stored.customerId} AS uuid) FOR UPDATE`;
    const customer = await tx.directCustomer.findUnique({
      where: { id: stored.customerId },
      select: { id: true, emailVerifiedAt: true, needsSetup: true },
    });
    if (!customer) throw badRequest('رابط التفعيل غير صالح أو منتهي');
    if (!customer.needsSetup) {
      throw badRequest('الحساب مفعّل بالفعل. استخدم تسجيل الدخول أو استعادة كلمة المرور.');
    }

    // Consume all other outstanding activation tokens for this customer.
    await tx.customerEmailToken.updateMany({
      where: {
        customerId: stored.customerId,
        purpose: 'SET_PASSWORD',
        usedAt: null,
        id: { not: stored.id },
      },
      data: { usedAt: new Date() },
    });

    const activated = await tx.directCustomer.updateMany({
      where: { id: stored.customerId, needsSetup: true },
      data: {
        passwordHash: await hashPassword(input.newPassword),
        needsSetup: false,
        emailVerifiedAt: customer.emailVerifiedAt ?? new Date(),
      },
    });
    if (activated.count !== 1) {
      throw badRequest('الحساب مفعّل بالفعل. استخدم تسجيل الدخول أو استعادة كلمة المرور.');
    }

    if (input.name || input.phone) {
      await tx.directCustomer.update({
        where: { id: stored.customerId },
        data: { name: input.name, phone: input.phone },
      });
    }
    for (const learner of input.learners ?? []) {
      // Scoped to the owner, so a token cannot edit another customer's learner.
      const profile = await tx.learnerProfile.findFirst({
        where: { id: learner.id, ownerId: stored.customerId },
        select: { userId: true },
      });
      if (!profile) throw notFound('الملف غير موجود');
      await tx.learnerProfile.update({ where: { id: learner.id }, data: { name: learner.name, grade: learner.grade } });
      if (profile.userId) await tx.user.update({ where: { id: profile.userId }, data: { name: learner.name } });
    }

    // A password change ends every open session (same pattern as resetCustomerPassword).
    await tx.customerRefreshToken.updateMany({
      where: { customerId: stored.customerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // Revoke learner sessions too (same pattern as reset).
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

/** Staff vouch for an unverified customer's email. A staff-created account still sets its password by link. */
export async function approveCustomerManually(staffUserId: string, customerId: string): Promise<void> {
  await withSystem(async (tx) => {
    const approved = await tx.directCustomer.updateMany({
      where: { id: customerId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    if (approved.count !== 1) {
      const exists = await tx.directCustomer.findUnique({ where: { id: customerId }, select: { id: true } });
      if (!exists) throw notFound('العميل غير موجود');
      throw badRequest('البريد مؤكد بالفعل');
    }
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'CUSTOMER_MANUALLY_APPROVED',
      targetType: 'DirectCustomer',
      targetId: customerId,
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
  await sendConfirmedEmail('resend-activation', () => sendActivationEmail(result.email, result.name, result.token));
}
