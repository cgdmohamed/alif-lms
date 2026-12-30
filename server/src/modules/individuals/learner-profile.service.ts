import { withSystem, type Tx } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { conflict, notFound } from '../../utils/http-error.js';
import { MAX_LEARNER_PROFILES } from './individuals.constants.js';
import type { CreateLearnerProfileInput, UpdateLearnerProfileInput } from './individuals.schemas.js';

export type LearnerProfileDto = {
  id: string;
  name: string;
  grade: string | null;
  /** Compatibility identity; null until first individual login or grant. */
  userId: string | null;
  createdAt: Date;
};

export async function listLearnerProfiles(tx: Tx, customerId: string): Promise<LearnerProfileDto[]> {
  return tx.learnerProfile.findMany({
    where: { ownerId: customerId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, grade: true, userId: true, createdAt: true },
  });
}

export async function listMyLearnerProfiles(customerId: string): Promise<LearnerProfileDto[]> {
  return withSystem((tx) => listLearnerProfiles(tx, customerId));
}

export async function createLearnerProfile(customerId: string, input: CreateLearnerProfileInput) {
  return withSystem(async (tx) => {
    const count = await tx.learnerProfile.count({ where: { ownerId: customerId } });
    if (count >= MAX_LEARNER_PROFILES) {
      throw conflict(`لا يمكن إضافة أكثر من ${MAX_LEARNER_PROFILES} ملفات تعلم`);
    }
    const profile = await tx.learnerProfile.create({
      data: { ownerId: customerId, name: input.name.trim(), grade: input.grade?.trim() || null },
      select: { id: true, name: true, grade: true, userId: true, createdAt: true },
    });
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'LEARNER_PROFILE_CREATED',
      targetType: 'LearnerProfile',
      targetId: profile.id,
      metadata: { name: profile.name },
    });
    return profile;
  });
}

export async function updateLearnerProfile(
  customerId: string,
  profileId: string,
  input: UpdateLearnerProfileInput,
) {
  return withSystem(async (tx) => {
    const profile = await tx.learnerProfile.findUnique({ where: { id: profileId } });
    // Ownership check: another customer's profile looks the same as a missing one.
    if (!profile || profile.ownerId !== customerId) throw notFound('الملف غير موجود');
    const updated = await tx.learnerProfile.update({
      where: { id: profile.id },
      data: {
        name: input.name?.trim(),
        grade: input.grade === undefined ? undefined : input.grade.trim() || null,
      },
      select: { id: true, name: true, grade: true, userId: true, createdAt: true },
    });
    if (updated.userId && input.name !== undefined) {
      await tx.user.update({ where: { id: updated.userId }, data: { name: updated.name } });
    }
    await writeAudit(tx, {
      actorCustomerId: customerId,
      action: 'LEARNER_PROFILE_UPDATED',
      targetType: 'LearnerProfile',
      targetId: profile.id,
    });
    return updated;
  });
}
