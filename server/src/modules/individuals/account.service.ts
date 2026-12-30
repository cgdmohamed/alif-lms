import { randomBytes } from 'node:crypto';
import { CourseStatus } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, unauthorized } from '../../utils/http-error.js';
import { hashToken } from '../../utils/jwt.js';
import { assertAttemptAllowed, recordFailure, recordSuccess } from '../../utils/login-backoff.js';
import { comparePassword, hashPassword } from '../../utils/password.js';
import { listLearnerProfiles } from './learner-profile.service.js';
import { sendBackgroundEmail, sendConfirmedEmail, sendEmailChangeEmail, sendEmailChangeNotice } from './mailer.js';
import type {
  ChangePasswordInput,
  RequestEmailChangeInput,
  UpdateAccountInput,
} from './individuals.schemas.js';

const EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;
const INVALID_LINK = 'رابط تأكيد البريد غير صالح أو منتهي';
const EMAIL_TAKEN = 'الإيميل مستخدم بالفعل';

export type AccountCourse = {
  courseId: string;
  title: string;
  /** Null when the course is no longer on sale, so there is no public page to open. */
  slug: string | null;
  status: 'ACTIVE' | 'UPCOMING' | 'EXPIRED';
  expiresAt: Date;
};

async function learnerCourses(tx: Tx, learnerProfileIds: string[]) {
  const grants = await tx.courseEntitlement.findMany({
    where: { learnerProfileId: { in: learnerProfileIds }, revokedAt: null },
    orderBy: { expiresAt: 'desc' },
    select: {
      learnerProfileId: true,
      startsAt: true,
      expiresAt: true,
      course: {
        select: {
          id: true,
          title: true,
          slug: true,
          status: true,
          directPurchaseEnabled: true,
          directPriceHalalas: true,
          directPeriodMonths: true,
        },
      },
    },
  });
  const now = new Date();
  const byLearner = new Map<string, Map<string, AccountCourse>>();
  for (const { learnerProfileId, startsAt, expiresAt, course } of grants) {
    const courses = byLearner.get(learnerProfileId) ?? new Map<string, AccountCourse>();
    byLearner.set(learnerProfileId, courses);
    const status = expiresAt <= now ? 'EXPIRED' : startsAt > now ? 'UPCOMING' : 'ACTIVE';
    const known = courses.get(course.id);
    if (known) {
      // Grants arrive latest-expiry first; a current one still makes the course active.
      if (status === 'ACTIVE') known.status = 'ACTIVE';
      continue;
    }
    const onSale = course.status === CourseStatus.PUBLISHED && course.directPurchaseEnabled &&
      course.directPriceHalalas !== null && course.directPeriodMonths !== null;
    courses.set(course.id, {
      courseId: course.id,
      title: course.title,
      slug: onSale ? course.slug ?? course.id : null,
      status,
      expiresAt,
    });
  }
  return byLearner;
}

export async function getAccount(customerId: string) {
  return withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, email: true, phone: true, emailVerifiedAt: true, deletionRequestedAt: true },
    });
    if (!customer) throw unauthorized();
    const pending = await tx.customerEmailToken.findFirst({
      where: { customerId, purpose: 'CHANGE_EMAIL', usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { newEmail: true },
    });
    const learners = await listLearnerProfiles(tx, customerId);
    const courses = await learnerCourses(tx, learners.map((learner) => learner.id));
    const { deletionRequestedAt, ...profile } = customer;
    return {
      customer: profile,
      pendingEmail: pending?.newEmail ?? null,
      deletionRequestedAt,
      learners: learners.map((learner) => ({
        id: learner.id,
        name: learner.name,
        grade: learner.grade,
        courses: [...(courses.get(learner.id)?.values() ?? [])],
      })),
    };
  });
}

export async function updateAccount(customerId: string, input: UpdateAccountInput): Promise<void> {
  await withSystem(async (tx) => {
    await tx.directCustomer.update({ where: { id: customerId }, data: { name: input.name, phone: input.phone } });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'CUSTOMER_PROFILE_UPDATED',
      targetType: 'DirectCustomer',
      targetId: customerId,
      metadata: { fields: Object.keys(input) },
    });
  });
}

/** Re-authentication for sensitive changes. A 400, so the web client does not treat it as an expired session. */
async function assertPassword(tx: Tx, customerId: string, password: string) {
  const key = `customer-reauth:${customerId}`;
  assertAttemptAllowed(key);
  const customer = await tx.directCustomer.findUnique({ where: { id: customerId } });
  if (!customer) throw unauthorized();
  if (!(await comparePassword(password, customer.passwordHash))) {
    recordFailure(key);
    throw badRequest('كلمة المرور الحالية غير صحيحة');
  }
  recordSuccess(key);
  return customer;
}

/** Keeps the calling session; every other customer and learner session ends. */
export async function changePassword(customerId: string, sessionId: string, input: ChangePasswordInput): Promise<void> {
  await withSystem(async (tx) => {
    await assertPassword(tx, customerId, input.currentPassword);
    await tx.directCustomer.update({
      where: { id: customerId },
      data: { passwordHash: await hashPassword(input.newPassword), needsSetup: false },
    });
    await tx.customerRefreshToken.updateMany({
      where: { customerId, id: { not: sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.refreshToken.updateMany({
      where: { learnerProfile: { ownerId: customerId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.customerEmailToken.updateMany({
      where: { customerId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'CUSTOMER_PASSWORD_CHANGED',
      targetType: 'DirectCustomer',
      targetId: customerId,
    });
  });
}

/** Nothing changes until the link sent to the new address is opened. */
export async function requestEmailChange(customerId: string, input: RequestEmailChangeInput): Promise<void> {
  const newEmail = input.newEmail.trim().toLowerCase();
  const change = await withSystem(async (tx) => {
    const customer = await assertPassword(tx, customerId, input.password);
    if (customer.email === newEmail) throw badRequest('هذا هو بريدك الحالي');
    if (await tx.directCustomer.findUnique({ where: { email: newEmail }, select: { id: true } })) {
      throw conflict(EMAIL_TAKEN);
    }
    // Only the latest request can be confirmed.
    await tx.customerEmailToken.updateMany({
      where: { customerId, purpose: 'CHANGE_EMAIL', usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = randomBytes(32).toString('hex');
    const stored = await tx.customerEmailToken.create({
      data: {
        customerId,
        purpose: 'CHANGE_EMAIL',
        newEmail,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + EMAIL_CHANGE_TTL_MS),
      },
      select: { id: true },
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'CUSTOMER_EMAIL_CHANGE_REQUESTED',
      targetType: 'DirectCustomer',
      targetId: customerId,
      metadata: { from: customer.email, to: newEmail },
    });
    return { id: stored.id, token, name: customer.name, oldEmail: customer.email };
  });
  try {
    await sendConfirmedEmail('email-change', () => sendEmailChangeEmail(newEmail, change.name, change.token));
  } catch (error) {
    // No link went out, so do not leave the change shown as pending.
    await withSystem((tx) => tx.customerEmailToken.update({ where: { id: change.id }, data: { usedAt: new Date() } }));
    throw error;
  }
  sendBackgroundEmail('email-change-notice', () => sendEmailChangeNotice(change.oldEmail, change.name, newEmail));
}

export async function confirmEmailChange(token: string): Promise<{ email: string; customerId: string }> {
  return withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!stored || stored.purpose !== 'CHANGE_EMAIL' || !stored.newEmail || stored.usedAt || stored.expiresAt <= new Date()) {
      throw badRequest(INVALID_LINK);
    }
    const { customerId, newEmail } = stored;
    if (await tx.directCustomer.findUnique({ where: { email: newEmail }, select: { id: true } })) {
      throw conflict(EMAIL_TAKEN);
    }
    await tx.directCustomer.update({
      where: { id: customerId },
      data: { email: newEmail, emailVerifiedAt: new Date() },
    });
    // Links already sent to the old address stop working, this one included.
    await tx.customerEmailToken.updateMany({ where: { customerId, usedAt: null }, data: { usedAt: new Date() } });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'CUSTOMER_EMAIL_CHANGED',
      targetType: 'DirectCustomer',
      targetId: customerId,
      metadata: { to: newEmail },
    });
    return { email: newEmail, customerId };
  });
}

export async function setDeletionRequest(customerId: string, requested: boolean): Promise<void> {
  await withSystem(async (tx) => {
    const changed = await tx.directCustomer.updateMany({
      where: { id: customerId, deletionRequestedAt: requested ? null : { not: null } },
      data: { deletionRequestedAt: requested ? new Date() : null },
    });
    // Repeating a request keeps the original date and writes no second audit entry.
    if (changed.count === 0) return;
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: requested ? 'CUSTOMER_DELETION_REQUESTED' : 'CUSTOMER_DELETION_CANCELLED',
      targetType: 'DirectCustomer',
      targetId: customerId,
    });
  });
}
