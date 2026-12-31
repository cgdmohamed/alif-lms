/**
 * Account deletion (GF-20). A request starts a retention period; when it ends the
 * person's details and their own written work are removed. Rows stay in place so
 * scores, orders and invoices remain consistent.
 */
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { MembershipStatus, Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { env } from '../../env.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { logger } from '../../middleware/logger.js';
import { hashPassword } from '../../utils/password.js';
import { writeAudit } from '../../utils/audit.js';
import { mediaDirPath } from '../library/video-upload.js';

const DELETED_NAME = 'مستخدم محذوف';
const deletedEmail = (id: string) => `deleted-${id}@deleted.alif.internal`;

export function deletionDueAt(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + env.ACCOUNT_DELETION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

async function isPlatformAccount(tx: Tx, userId: string): Promise<boolean> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { globalRole: true, globalRoles: { select: { role: true } } },
  });
  return user.globalRole !== 'NONE' || user.globalRoles.length > 0;
}

/** Records or cancels a request. Repeating a request keeps the original date. */
async function setUserRequest(
  tx: Tx,
  userId: string,
  requested: boolean,
  actorId: string,
  schoolId: string | null,
): Promise<{ deletionRequestedAt: Date | null; deletionDueAt: Date | null }> {
  const changed = await tx.user.updateMany({
    where: { id: userId, anonymisedAt: null, deletionRequestedAt: requested ? null : { not: null } },
    data: { deletionRequestedAt: requested ? new Date() : null },
  });
  if (changed.count > 0) {
    await writeAudit(tx, {
      actorId,
      action: requested ? 'ACCOUNT_DELETION_REQUESTED' : 'ACCOUNT_DELETION_CANCELLED',
      targetType: 'User',
      targetId: userId,
      schoolId: schoolId ?? undefined,
    });
  }
  const { deletionRequestedAt } = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { deletionRequestedAt: true },
  });
  return { deletionRequestedAt, deletionDueAt: deletionRequestedAt && deletionDueAt(deletionRequestedAt) };
}

/** A school schedules deletion for its own deactivated students, teachers and admins. */
export function setMemberDeletion(
  schoolId: string,
  membershipId: string,
  requested: boolean,
  actorId: string,
  actorIsOwner: boolean,
) {
  return withSystem(async (tx) => {
    const membership = await tx.schoolMembership.findFirst({
      where: { id: membershipId, schoolId },
      select: { userId: true, status: true },
    });
    if (!membership) throw notFound('الطالب أو المعلم غير موجود في هذه المدرسة');
    const { userId } = membership;
    if (userId === actorId) throw badRequest('لا يمكنك حذف حسابك من هنا');
    if (await isPlatformAccount(tx, userId)) {
      if (!actorIsOwner) throw forbidden('هذا الحساب تديره إدارة المنصة.');
    }
    if (requested) {
      if (membership.status !== MembershipStatus.INACTIVE) throw badRequest('أوقف الحساب قبل طلب حذف بياناته');
      const elsewhere = await tx.schoolMembership.count({ where: { userId, schoolId: { not: schoolId } } });
      if (elsewhere > 0) throw forbidden('هذا الحساب مرتبط بمدرسة أخرى. تواصل مع إدارة المنصة.');
      if (await tx.learnerProfile.count({ where: { userId } })) {
        throw forbidden('هذا حساب متعلم يديره ولي أمره');
      }
    }
    return setUserRequest(tx, userId, requested, actorId, schoolId);
  });
}

/** The platform owner schedules deletion for deactivated platform staff. */
export function setStaffDeletion(userId: string, requested: boolean, actorId: string) {
  return withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { staffDeactivatedAt: true } });
    if (!user) throw notFound('الحساب غير موجود');
    if (userId === actorId) throw badRequest('لا يمكنك حذف حسابك من هنا');
    if (requested && (!user.staffDeactivatedAt || (await isPlatformAccount(tx, userId)))) {
      throw badRequest('أوقف الحساب قبل طلب حذف بياناته');
    }
    return setUserRequest(tx, userId, requested, actorId, null);
  });
}

/** Removes a person's details and own work, and records the uploaded files to delete. */
async function anonymiseUser(tx: Tx, userId: string): Promise<void> {
  const memberships = await tx.schoolMembership.findMany({ where: { userId }, select: { id: true } });
  const files = await tx.submission.findMany({
    where: { studentId: userId, fileKey: { not: null } },
    select: { fileKey: true },
  });

  // Saved in the same transaction that forgets the keys, so no file can be lost track of.
  await tx.pendingFileRemoval.createMany({
    data: files.map((file) => ({ key: file.fileKey as string })),
    skipDuplicates: true,
  });

  await tx.user.update({
    where: { id: userId },
    data: {
      email: deletedEmail(userId),
      name: DELETED_NAME,
      passwordHash: await hashPassword(randomUUID()),
      avatarUrl: null,
      deletionRequestedAt: null,
      anonymisedAt: new Date(),
    },
  });
  await tx.schoolMembership.updateMany({
    where: { userId },
    data: { studentCode: null, status: MembershipStatus.INACTIVE, statusReason: null },
  });
  await tx.refreshToken.deleteMany({ where: { userId } });
  await tx.pushSubscription.deleteMany({ where: { userId } });
  await tx.notification.deleteMany({ where: { userId } });
  await tx.staffPasswordReset.deleteMany({ where: { userId } });
  await tx.submission.updateMany({
    where: { studentId: userId },
    data: { text: null, fileKey: null, fileName: null, feedback: null },
  });
  await tx.attemptRun.updateMany({ where: { studentId: userId }, data: { answerSnapshot: Prisma.DbNull, feedback: null } });
  await tx.attempt.updateMany({ where: { studentId: userId }, data: { answer: Prisma.DbNull } });
  await tx.liveQuestion.updateMany({ where: { userId }, data: { body: 'محذوف', answer: null } });
  await scrubAudit(tx, [userId, ...memberships.map((membership) => membership.id)]);
}

/** Audit entries stay; names and addresses recorded inside them do not. */
async function scrubAudit(tx: Tx, targetIds: string[]): Promise<void> {
  await tx.$executeRaw`
    UPDATE "AuditLog" SET metadata = metadata - 'name' - 'email'
    WHERE "targetId" IN (${Prisma.join(targetIds)}) AND metadata IS NOT NULL`;
  await tx.$executeRaw`
    UPDATE "AuditLog" SET metadata = metadata - 'from' - 'to'
    WHERE "targetId" IN (${Prisma.join(targetIds)}) AND metadata IS NOT NULL
      AND (action LIKE '%EMAIL%' OR action LIKE '%NAME%')`;
}

async function anonymiseCustomer(tx: Tx, customerId: string, name: string): Promise<void> {
  const learners = await tx.learnerProfile.findMany({ where: { ownerId: customerId }, select: { id: true, userId: true } });
  const learnerIds = learners.map((learner) => learner.id);

  // Invoices are financial records: they keep the billing name, and nothing else.
  await tx.directOrder.updateMany({ where: { customerId, invoiceNumber: { not: null } }, data: { billingName: name } });
  await tx.directOrder.updateMany({ where: { customerId, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED' } });
  await tx.courseEntitlement.updateMany({
    where: { learnerProfileId: { in: learnerIds }, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: new Date(), revocationReason: 'account deleted' },
  });
  await tx.refreshToken.deleteMany({ where: { learnerProfileId: { in: learnerIds } } });
  for (const learner of learners) {
    if (learner.userId) await anonymiseUser(tx, learner.userId);
  }
  await tx.learnerProfile.updateMany({ where: { ownerId: customerId }, data: { name: DELETED_NAME, grade: null } });
  await tx.customerRefreshToken.deleteMany({ where: { customerId } });
  await tx.customerEmailToken.deleteMany({ where: { customerId } });
  await tx.directCustomer.update({
    where: { id: customerId },
    data: {
      email: deletedEmail(customerId),
      name: DELETED_NAME,
      phone: null,
      passwordHash: await hashPassword(randomUUID()),
      needsSetup: false,
      emailVerifiedAt: null,
      deletionRequestedAt: null,
      anonymisedAt: new Date(),
    },
  });
  await scrubAudit(tx, [customerId, ...learnerIds]);
}

/** Deletes owed files. One that cannot be deleted stays recorded for the next run. */
async function removePendingFiles(): Promise<void> {
  const pending = await withSystem((tx) => tx.pendingFileRemoval.findMany({ select: { key: true } }));
  for (const { key } of pending) {
    try {
      await unlink(path.join(mediaDirPath, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.error({ err: error, key }, 'Could not delete a removed account\'s file; will retry');
        continue;
      }
    }
    await withSystem((tx) => tx.pendingFileRemoval.deleteMany({ where: { key } }));
  }
}

async function purgeUser(userId: string, cutoff: Date): Promise<boolean> {
  return withSystem(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    const due = await tx.user.findFirst({
      where: { id: userId, anonymisedAt: null, deletionRequestedAt: { lte: cutoff } },
      select: { id: true },
    });
    if (!due) return false;
    // Back in use since the request, so the request no longer stands.
    const active = await tx.schoolMembership.count({ where: { userId, status: MembershipStatus.ACTIVE } });
    if (active > 0 || (await isPlatformAccount(tx, userId))) {
      await tx.user.update({ where: { id: userId }, data: { deletionRequestedAt: null } });
      return false;
    }
    await anonymiseUser(tx, userId);
    await writeAudit(tx, { action: 'ACCOUNT_ANONYMISED', targetType: 'User', targetId: userId });
    return true;
  });
}

async function purgeCustomer(customerId: string, cutoff: Date): Promise<boolean> {
  return withSystem(async (tx) => {
    // The lock makes a cancellation arriving now either win or wait.
    await tx.$queryRaw`SELECT id FROM "DirectCustomer" WHERE id = ${customerId}::uuid FOR UPDATE`;
    const due = await tx.directCustomer.findFirst({
      where: { id: customerId, anonymisedAt: null, deletionRequestedAt: { lte: cutoff } },
      select: { name: true },
    });
    if (!due) return false;
    await anonymiseCustomer(tx, customerId, due.name);
    await writeAudit(tx, { action: 'ACCOUNT_ANONYMISED', targetType: 'DirectCustomer', targetId: customerId });
    return true;
  });
}

/** Runs daily. One failing account never blocks the others. */
export async function purgeDueAccounts(now = new Date()): Promise<{ users: number; customers: number }> {
  const cutoff = new Date(now.getTime() - env.ACCOUNT_DELETION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const where = { anonymisedAt: null, deletionRequestedAt: { lte: cutoff } };
  const [users, customers] = await withSystem((tx) =>
    Promise.all([
      tx.user.findMany({ where, select: { id: true } }),
      tx.directCustomer.findMany({ where, select: { id: true } }),
    ]),
  );
  const done = { users: 0, customers: 0 };
  for (const { id } of users) {
    try {
      if (await purgeUser(id, cutoff)) done.users += 1;
    } catch (error) {
      logger.error({ err: error, userId: id }, 'Account anonymisation failed');
    }
  }
  for (const { id } of customers) {
    try {
      if (await purgeCustomer(id, cutoff)) done.customers += 1;
    } catch (error) {
      logger.error({ err: error, customerId: id }, 'Account anonymisation failed');
    }
  }
  // Includes files left over from earlier runs.
  await removePendingFiles();
  return done;
}
