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

export async function resetStaffPassword(token: string, newPassword: string): Promise<void> {
  const invalid = () => badRequest('رابط إعادة التعيين غير صالح أو منتهي');
  const passwordHash = await hashPassword(newPassword);
  const revoked = await withSystem(async (tx) => {
    const stored = await tx.staffPasswordReset.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { select: { email: true } } },
    });
    if (!stored || stored.usedAt || stored.expiresAt <= new Date()) throw invalid();
    // A link sent to an address the account no longer uses must not work.
    if (stored.email !== stored.user.email || !(await isResettable(tx, stored.userId))) throw invalid();
    // Claim every open link at once; only one of two simultaneous requests can win.
    const claimed = await tx.staffPasswordReset.updateMany({
      where: { id: stored.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw invalid();
    await tx.staffPasswordReset.updateMany({
      where: { userId: stored.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.user.update({ where: { id: stored.userId }, data: { passwordHash } });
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
