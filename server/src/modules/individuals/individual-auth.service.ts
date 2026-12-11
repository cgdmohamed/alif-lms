import { randomUUID } from 'node:crypto';
import type { User } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { hashPassword } from '../../utils/password.js';
import { issueSession } from '../auth/auth.service.js';
import { ensureDirectSchool } from './direct-school.js';
import { DIRECT_LEARNER_EMAIL_SUFFIX } from './individuals.constants.js';
import type { SelectLearnerProfileInput } from './individuals.schemas.js';

/**
 * Lazily creates the compatibility identity for a learner profile: a User
 * with a synthetic email and a placeholder password, plus an ACTIVE STUDENT
 * membership in the virtual school. No student code is ever issued —
 * individual authentication is email/password through the owning customer
 * account (plan v3.2, ADR-002/ADR-004).
 */
export async function ensureLearnerIdentity(
  tx: Tx,
  profile: { id: string; name: string; userId: string | null },
): Promise<User> {
  const school = await ensureDirectSchool(tx);
  let user = profile.userId ? await tx.user.findUnique({ where: { id: profile.userId } }) : null;
  if (!user) {
    user = await tx.user.create({
      data: {
        email: `direct.${profile.id}${DIRECT_LEARNER_EMAIL_SUFFIX}`,
        name: profile.name,
        // Placeholder hash of a random value: never usable as a password.
        passwordHash: await hashPassword(randomUUID()),
        globalRole: 'NONE',
      },
    });
    if (profile.userId !== user.id) {
      await tx.learnerProfile.update({ where: { id: profile.id }, data: { userId: user.id } });
    }
  }
  const membership = await tx.schoolMembership.findFirst({
    where: { userId: user.id, schoolId: school.id, status: 'ACTIVE' },
    select: { id: true },
  });
  if (!membership) {
    await tx.schoolMembership.create({
      data: { userId: user.id, schoolId: school.id, role: 'STUDENT', status: 'ACTIVE' },
    });
  }
  return user;
}

/**
 * Mobile individual flow, step 2: exchange a customer session for a learner
 * session bound to one owned profile. The learner token carries the same
 * claims a school student gets (requireAuth works unchanged, RLS context
 * flows) plus scope:'individual' and the profile id; refresh preserves them
 * and profile deletion cascades the sessions away (plan v3.1 correction 3).
 */
export async function selectLearnerProfile(customerId: string, input: SelectLearnerProfileInput) {
  return withSystem(async (tx) => {
    const profile = await tx.learnerProfile.findUnique({ where: { id: input.learnerProfileId } });
    if (!profile || profile.ownerId !== customerId) throw notFound('الملف غير موجود');
    // Email verification is the gate for ISSUING learner sessions. An
    // unverified customer session stays usable only for identity housekeeping
    // (e.g. resending the verification email), never for learning access.
    const owner = await tx.directCustomer.findUnique({
      where: { id: customerId },
      select: { emailVerifiedAt: true },
    });
    if (!owner?.emailVerifiedAt) throw forbidden('يجب تأكيد بريدك الإلكتروني أولاً');
    const user = await ensureLearnerIdentity(tx, profile);
    const school = await ensureDirectSchool(tx);
    const session = await issueSession(
      tx,
      user,
      { schoolId: school.id, role: 'STUDENT' },
      { individual: { learnerProfileId: profile.id } },
    );
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'INDIVIDUAL_LOGIN',
      targetType: 'LearnerProfile',
      targetId: profile.id,
    });
    return session;
  });
}
