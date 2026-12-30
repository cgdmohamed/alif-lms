import { randomBytes } from 'node:crypto';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, forbidden, unauthorized } from '../../utils/http-error.js';
import {
  hashToken,
  signCustomerAccessToken,
  signCustomerRefreshToken,
  tokenExpiry,
  verifyCustomerRefreshToken,
} from '../../utils/jwt.js';
import { assertAttemptAllowed, recordFailure, recordSuccess } from '../../utils/login-backoff.js';
import { comparePassword, hashPassword } from '../../utils/password.js';
import { POLICY_VERSION } from './individuals.constants.js';
import { listLearnerProfiles, type LearnerProfileDto } from './learner-profile.service.js';
import { sendBackgroundEmail, sendConfirmedEmail, sendPasswordResetEmail, sendActivationEmail, sendVerificationEmail } from './mailer.js';
import type {
  CustomerLoginInput,
  CustomerRefreshInput,
  CustomerSignupInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from './individuals.schemas.js';

const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000;
const SETUP_LINK_TTL_MS = 48 * 60 * 60 * 1000;

export type CustomerPublic = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  emailVerifiedAt: Date | null;
  policyVersion: string | null;
  createdAt: Date;
};

export type CustomerSessionDto = {
  accessToken: string;
  refreshToken: string;
  customer: CustomerPublic;
};

export type CustomerLoginResult = {
  session: CustomerSessionDto;
  profiles: LearnerProfileDto[];
};

function customerBackoffKey(email: string): string {
  return `customer:${email}`;
}

async function issueCustomerSession(tx: Tx, customerId: string) {
  const refreshToken = signCustomerRefreshToken(customerId);
  const stored = await tx.customerRefreshToken.create({
    data: {
      customerId,
      tokenHash: hashToken(refreshToken),
      expiresAt: tokenExpiry(refreshToken),
    },
    select: { id: true },
  });
  return { refreshToken, sessionId: stored.id };
}

/** Raw tokens exist only inside emailed links; the database stores hashes. */
async function createEmailToken(tx: Tx, customerId: string, purpose: string, ttlMs: number, selfRequested = false) {
  const raw = randomBytes(32).toString('hex');
  await tx.customerEmailToken.create({
    data: {
      customerId,
      purpose,
      selfRequested,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + ttlMs),
    },
  });
  return raw;
}

async function loadCustomerPublic(tx: Tx, customerId: string): Promise<CustomerPublic> {
  const customer = await tx.directCustomer.findUnique({ where: { id: customerId } });
  if (!customer) throw unauthorized();
  return {
    id: customer.id,
    email: customer.email,
    name: customer.name,
    phone: customer.phone,
    emailVerifiedAt: customer.emailVerifiedAt,
    policyVersion: customer.policyVersion,
    createdAt: customer.createdAt,
  };
}

export async function customerSignup(
  input: CustomerSignupInput,
): Promise<CustomerSessionDto & { needsVerification: true }> {
  const email = input.email.trim().toLowerCase();
  const { session, verification } = await withSystem(async (tx) => {
    const existing = await tx.directCustomer.findUnique({ where: { email } });
    if (existing) throw conflict('الإيميل مستخدم بالفعل');
    if (input.policyVersion !== POLICY_VERSION) {
      throw badRequest('يجب قبول الشروط وسياسة الخصوصية الحالية');
    }
    const name = input.name.trim();
    const customer = await tx.directCustomer.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(input.password),
        phone: input.phone?.trim() || null,
        policyVersion: POLICY_VERSION,
        policyAcceptedAt: new Date(),
      },
      select: { id: true },
    });
    const verificationToken = await createEmailToken(tx, customer.id, 'VERIFY_EMAIL', VERIFY_EMAIL_TTL_MS);
    await writeAudit(tx, {
      actorCustomerId: customer.id,
      action: 'CUSTOMER_SIGNED_UP',
      targetType: 'DirectCustomer',
      targetId: customer.id,
      metadata: { policyVersion: POLICY_VERSION },
    });
    const { refreshToken, sessionId } = await issueCustomerSession(tx, customer.id);
    return {
      session: {
        accessToken: signCustomerAccessToken(customer.id, sessionId),
        refreshToken,
        customer: await loadCustomerPublic(tx, customer.id),
      },
      verification: { email, name, token: verificationToken },
    };
  });
  // Email leaves only after the transaction commits; signup stays usable if delivery fails.
  sendBackgroundEmail('signup-verification', () => sendVerificationEmail(verification.email, verification.name, verification.token));
  return { ...session, needsVerification: true };
}

export async function customerLogin(input: CustomerLoginInput): Promise<CustomerLoginResult> {
  const email = input.email.trim().toLowerCase();
  const key = customerBackoffKey(email);
  assertAttemptAllowed(key);
  return withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({ where: { email } });
    if (!customer || !(await comparePassword(input.password, customer.passwordHash))) {
      recordFailure(key);
      // Uniform message: unknown email and wrong password are indistinguishable.
      throw unauthorized('الإيميل أو كلمة المرور غير صحيحة');
    }
    if (!customer.emailVerifiedAt) {
      throw forbidden('يجب تأكيد بريدك الإلكتروني أولاً');
    }
    recordSuccess(key);
    const { refreshToken, sessionId } = await issueCustomerSession(tx, customer.id);
    await writeAudit(tx, {
      actorCustomerId: customer.id,
      action: 'CUSTOMER_LOGGED_IN',
      targetType: 'DirectCustomer',
      targetId: customer.id,
    });
    return {
      session: {
        accessToken: signCustomerAccessToken(customer.id, sessionId),
        refreshToken,
        customer: await loadCustomerPublic(tx, customer.id),
      },
      profiles: await listLearnerProfiles(tx, customer.id),
    };
  });
}

export async function customerRefresh(refreshToken: string): Promise<CustomerSessionDto> {
  const { customerId } = verifyCustomerRefreshToken(refreshToken);
  const tokenHash = hashToken(refreshToken);
  return withSystem(async (tx) => {
    const stored = await tx.customerRefreshToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date() || stored.customerId !== customerId) {
      throw unauthorized('جلسة التحديث غير صالحة');
    }
    await tx.customerRefreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    const { refreshToken: nextRefresh, sessionId } = await issueCustomerSession(tx, stored.customerId);
    return {
      accessToken: signCustomerAccessToken(stored.customerId, sessionId),
      refreshToken: nextRefresh,
      customer: await loadCustomerPublic(tx, stored.customerId),
    };
  });
}

export async function customerLogout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  await withSystem((tx) =>
    tx.customerRefreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  );
}

export async function verifyCustomerEmail(input: VerifyEmailInput): Promise<void> {
  const tokenHash = hashToken(input.token);
  await withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.purpose !== 'VERIFY_EMAIL' || stored.usedAt || stored.expiresAt <= new Date()) {
      throw badRequest('رابط التأكيد غير صالح أو منتهي');
    }
    await tx.customerEmailToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } });
    await tx.directCustomer.update({ where: { id: stored.customerId }, data: { emailVerifiedAt: new Date() } });
    await writeAudit(tx, {
      actorCustomerId: stored.customerId,
      action: 'CUSTOMER_EMAIL_VERIFIED',
      targetType: 'DirectCustomer',
      targetId: stored.customerId,
    });
  });
}

export async function resendVerificationEmail(customerId: string): Promise<void> {
  const { email, name, token } = await withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({ where: { id: customerId } });
    if (!customer) throw unauthorized();
    if (customer.emailVerifiedAt) throw badRequest('البريد مؤكد بالفعل');
    const token = await createEmailToken(tx, customer.id, 'VERIFY_EMAIL', VERIFY_EMAIL_TTL_MS);
    return { email: customer.email, name: customer.name, token };
  });
  await sendConfirmedEmail('resend-verification', () => sendVerificationEmail(email, name, token));
}

const RESEND_AFTER_MS = 2 * 60_000;

export async function forgotCustomerPassword(input: ForgotPasswordInput): Promise<{ sent: true }> {
  const email = input.email.trim().toLowerCase();
  const reset = await withSystem(async (tx) => {
    const customer = await tx.directCustomer.findUnique({ where: { email } });
    if (!customer) return null;
    // An account with no password yet gets the setup form (details and password) instead of a reset.
    const setup = customer.needsSetup;
    // One request per account at a time, so a burst cannot flood the inbox.
    await tx.$queryRaw`SELECT id FROM "DirectCustomer" WHERE id = ${customer.id}::uuid FOR NO KEY UPDATE`;
    const recent = await tx.customerEmailToken.findFirst({
      where: {
        customerId: customer.id,
        selfRequested: true,
        usedAt: null,
        createdAt: { gt: new Date(Date.now() - RESEND_AFTER_MS) },
      },
      select: { id: true },
    });
    if (recent) return null;
    const token = await createEmailToken(
      tx, customer.id, setup ? 'SET_PASSWORD' : 'RESET_PASSWORD', setup ? SETUP_LINK_TTL_MS : RESET_PASSWORD_TTL_MS, true,
    );
    return { email: customer.email, name: customer.name, token, setup };
  });
  // Enumeration-safe: the response never reveals whether the email exists.
  if (reset?.setup) sendBackgroundEmail('account-setup', () => sendActivationEmail(reset.email, reset.name, reset.token));
  else if (reset) sendBackgroundEmail('password-reset', () => sendPasswordResetEmail(reset.email, reset.name, reset.token));
  return { sent: true };
}

export async function resetCustomerPassword(input: ResetPasswordInput): Promise<void> {
  const tokenHash = hashToken(input.token);
  await withSystem(async (tx) => {
    const stored = await tx.customerEmailToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.purpose !== 'RESET_PASSWORD' || stored.usedAt || stored.expiresAt <= new Date()) {
      throw badRequest('رابط إعادة التعيين غير صالح أو منتهي');
    }
    await tx.customerEmailToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } });
    await tx.directCustomer.update({
      where: { id: stored.customerId },
      data: { passwordHash: await hashPassword(input.newPassword), needsSetup: false },
    });
    // Using the emailed link proves ownership of the address. Without this, a
    // lost verification link leaves the account unable to sign in.
    await tx.directCustomer.updateMany({
      where: { id: stored.customerId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    // A pending email change may have been requested by whoever the reset is locking out.
    await tx.customerEmailToken.updateMany({
      where: { customerId: stored.customerId, purpose: 'CHANGE_EMAIL', usedAt: null },
      data: { usedAt: new Date() },
    });
    // A password change ends every open customer session AND every learner
    // session owned by this customer: account recovery must also close an
    // attacker's already-issued learner access, which lives in RefreshToken.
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
      action: 'CUSTOMER_PASSWORD_RESET',
      targetType: 'DirectCustomer',
      targetId: stored.customerId,
    });
  });
}

export async function getCustomerMe(customerId: string): Promise<{ customer: CustomerPublic; profiles: LearnerProfileDto[] }> {
  return withSystem(async (tx) => ({
    customer: await loadCustomerPublic(tx, customerId),
    profiles: await listLearnerProfiles(tx, customerId),
  }));
}
