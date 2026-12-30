import { randomBytes } from 'node:crypto';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest } from '../../utils/http-error.js';
import { hashToken } from '../../utils/jwt.js';
import { hashPassword } from '../../utils/password.js';
import { sendBackgroundEmail, sendStaffPasswordResetEmail } from '../individuals/mailer.js';
import { realtime } from '../realtime/realtime.js';
import { revokeOtherTokens } from './auth.service.js';

const LINK_TTL_MS = 60 * 60_000;
/** One email per account in this window, so the form cannot be used to flood an inbox. */
const RESEND_AFTER_MS = 2 * 60_000;

/**
 * Only school admins and teachers reset by email. Students sign in with a code,
 * and platform accounts are too powerful to be recovered through an inbox.
 */
async function isResettable(tx: Tx, userId: string): Promise<boolean> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      globalRole: true,
      globalRoles: { select: { role: true } },
      memberships: {
        where: {
          status: MembershipStatus.ACTIVE,
          role: { in: [MembershipRole.SCHOOL_ADMIN, MembershipRole.SCHOOL_TEACHER] },
        },
        select: { id: true },
        take: 1,
      },
    },
  });
  return user.globalRole === 'NONE' && user.globalRoles.length === 0 && user.memberships.length > 0;
}

/** Always answers the same, so it cannot be used to find out which emails exist. */
export async function requestStaffPasswordReset(email: string): Promise<{ sent: true }> {
  const link = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, email: true, name: true },
    });
    if (!user || !(await isResettable(tx, user.id))) return null;
    // One request per account at a time, so a burst cannot slip past the check below.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR NO KEY UPDATE`;
    const { passwordHash } = await tx.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    const recent = await tx.staffPasswordReset.findFirst({
      where: { userId: user.id, usedAt: null, createdAt: { gt: new Date(Date.now() - RESEND_AFTER_MS) } },
      select: { id: true },
    });
    if (recent) return null;
    const token = randomBytes(32).toString('hex');
    await tx.staffPasswordReset.create({
      data: {
        userId: user.id,
        email: user.email,
        credential: hashToken(passwordHash),
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + LINK_TTL_MS),
      },
    });
    return { email: user.email, name: user.name, token };
  });
  if (link) {
    sendBackgroundEmail('staff-password-reset', () =>
      sendStaffPasswordResetEmail(link.email, link.name, link.token),
    );
  }
  return { sent: true };
}

const invalidLink = () => badRequest('رابط إعادة التعيين غير صالح أو منتهي');

/** The link and its account, or an error if the link can no longer be used. */
async function findUsableLink(tx: Tx, token: string) {
  const stored = await tx.staffPasswordReset.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { email: true, passwordHash: true } } },
  });
  if (!stored || stored.usedAt || stored.expiresAt <= new Date()) throw invalidLink();
  // Void once the account's email or password has changed since the link was sent.
  if (stored.email !== stored.user.email || stored.credential !== hashToken(stored.user.passwordHash)) {
    throw invalidLink();
  }
  if (!(await isResettable(tx, stored.userId))) throw invalidLink();
  return stored;
}

export async function resetStaffPassword(token: string, newPassword: string): Promise<void> {
  // Reject bad links before the deliberately slow password hash.
  await withSystem((tx) => findUsableLink(tx, token));
  const passwordHash = await hashPassword(newPassword);
  const revoked = await withSystem(async (tx) => {
    const stored = await findUsableLink(tx, token);
    // Only one of two simultaneous requests can claim the link.
    const claimed = await tx.staffPasswordReset.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw invalidLink();
    await tx.staffPasswordReset.updateMany({
      where: { userId: stored.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    // Conditional, so a password changed a moment ago is never overwritten.
    const changed = await tx.user.updateMany({
      where: { id: stored.userId, email: stored.email, passwordHash: stored.user.passwordHash },
      data: { passwordHash },
    });
    if (changed.count !== 1) throw invalidLink();
    const sessions = await revokeOtherTokens(tx, stored.userId);
    await writeAudit(tx, {
      actorId: stored.userId,
      action: 'USER_PASSWORD_RESET',
      targetType: 'USER',
      targetId: stored.userId,
      metadata: { sessionsEnded: sessions.length },
    });
    return sessions;
  });
  for (const sessionId of revoked) realtime.closeSession(sessionId);
}
