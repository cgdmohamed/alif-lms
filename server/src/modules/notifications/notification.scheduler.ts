import {
  InvoiceStatus,
  LicenseStatus,
  NotificationType,
  PaymentApprovalStatus,
  Prisma,
} from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import {
  contractNotificationInput,
  licenseStatusNotificationInput,
  notifyAssignmentDue,
  notifyInvoiceDue,
  notifyLicenseStatusChanged,
  notifyInstallmentDue,
  notifyLiveSessionStarting,
} from './notification.events.js';
import { expireDueContracts } from '../billing/contract.service.js';
import { cleanupExpiredRecordings } from '../live/recording-retention.service.js';
import { purgeDueAccounts } from '../privacy/account-deletion.service.js';
import { deliverAnnouncement } from '../announcements/announcement.service.js';
import { cleanupExpiredNotifications, notifyUsers } from './notification.service.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OUTBOX_BATCH = 20;
const ANNOUNCEMENT_BATCH = 20;
const ANNOUNCEMENT_RETRY_MS = 5 * MINUTE;

let timer: NodeJS.Timeout | null = null;
let running = false;
let lastCleanup = 0;

/** School admins are the tenant recipients of billing lifecycle notices. */
async function billingRecipients(tx: Tx, schoolId: string): Promise<Prisma.InputJsonValue> {
  const admins = await tx.schoolMembership.findMany({
    where: { schoolId, status: 'ACTIVE', role: 'SCHOOL_ADMIN' },
    select: { userId: true },
  });
  return admins.map((admin) => admin.userId) as Prisma.InputJsonValue;
}

/**
 * Drains durable notification work left by state changes. Notification rows are
 * inserted before a job is deleted, so a crash between those steps is safe: the
 * stable dedupeKey makes the retry idempotent.
 */
async function processNotificationOutbox() {
  const jobs = await withSystem((tx) =>
    tx.notificationOutbox.findMany({ orderBy: { createdAt: 'asc' }, take: OUTBOX_BATCH }),
  );

  for (const job of jobs) {
    try {
      const userIds = Array.isArray(job.userIds)
        ? job.userIds.filter((id): id is string => typeof id === 'string')
        : [];
      const payload =
        job.payload && typeof job.payload === 'object' && !Array.isArray(job.payload)
          ? (job.payload as Record<string, unknown>)
          : {};
      await notifyUsers(userIds, {
        type: job.type,
        category: job.category,
        title: job.title,
        body: job.body,
        payload,
        schoolId: job.schoolId ?? undefined,
        dedupeKey: job.dedupeKey,
        expiresAt: job.expiresAt ?? undefined,
      });
      await withSystem((tx) => tx.notificationOutbox.delete({ where: { id: job.id } }));
    } catch (error) {
      logger.warn({ err: error, outboxId: job.id }, 'Notification outbox job failed');
      await withSystem((tx) =>
        tx.notificationOutbox.update({
          where: { id: job.id },
          data: {
            attempts: { increment: 1 },
            lastError: String(error).slice(0, 500),
          },
        }),
      );
    }
  }
}

/**
 * Claims due announcements with a conditional status update, then reuses the
 * normal notification fanout. A `SENDING` row left behind by a crash is retried
 * after a short grace period; stable dedupe keys make that retry idempotent.
 */
async function processAnnouncements() {
  const now = new Date();
  const retryBefore = new Date(now.getTime() - ANNOUNCEMENT_RETRY_MS);
  const candidates = await withSystem((tx) =>
    tx.announcement.findMany({
      where: {
        OR: [
          { status: 'SCHEDULED', scheduledAt: { lte: now } },
          { status: 'SENDING', updatedAt: { lt: retryBefore } },
        ],
      },
      select: { id: true },
      take: ANNOUNCEMENT_BATCH,
    }),
  );
  if (candidates.length === 0) return;

  const claimed = await withSystem((tx) =>
    tx.announcement.updateManyAndReturn({
      where: {
        id: { in: candidates.map((row) => row.id) },
        OR: [
          { status: 'SCHEDULED', scheduledAt: { lte: now } },
          { status: 'SENDING', updatedAt: { lt: retryBefore } },
        ],
      },
      data: { status: 'SENDING' },
    }),
  );
  for (const row of claimed) {
    await deliverAnnouncement(row.id).catch((error) =>
      logger.warn({ err: error, announcementId: row.id }, 'Announcement delivery failed'),
    );
  }
}

/**
 * In-process periodic scan for time-based notifications. Every notification has
 * a stable dedupeKey, so overlapping scans and process restarts never duplicate
 * rows. State changes enqueue outbox work in the same transaction; the next scan
 * drains it. A queue/worker can replace this without changing the emitters.
 */
export async function scanNotificationWindows() {
  if (running) return;
  running = true;
  const now = new Date();
  try {
    await processNotificationOutbox();
    await processAnnouncements();
    const windows = await withSystem(async (tx) => {
      const [
        sessions,
        dueSoon,
        overdue,
        invoices,
        installmentsDueSoon,
        installmentsOverdue,
        expiring,
        overdueLicenses,
      ] = await Promise.all([
        tx.liveSession.findMany({
          where: {
            status: 'SCHEDULED',
            scheduledAt: { gt: now, lte: new Date(now.getTime() + 10 * MINUTE) },
          },
          select: {
            id: true,
            schoolId: true,
            courseId: true,
            instructorId: true,
            deliverySource: true,
            scheduledAt: true,
            visibleSchoolIds: true,
            visibleToIndividuals: true,
            courseRunId: true,
          },
        }),
        tx.assignment.findMany({
          where: { dueAt: { gt: now, lte: new Date(now.getTime() + DAY) } },
          select: {
            id: true,
            schoolId: true,
            courseId: true,
            target: true,
            classGroupId: true,
            studentId: true,
            dueAt: true,
          },
        }),
        tx.assignment.findMany({
          where: { dueAt: { gt: new Date(now.getTime() - DAY), lt: now } },
          select: {
            id: true,
            schoolId: true,
            courseId: true,
            target: true,
            classGroupId: true,
            studentId: true,
            dueAt: true,
          },
        }),
        tx.invoice.findMany({
          where: {
            status: { in: [InvoiceStatus.AWAITING_TRANSFER, InvoiceStatus.PARTIAL] },
            dueAt: { gt: now, lte: new Date(now.getTime() + DAY) },
          },
          select: { id: true, schoolId: true, number: true, totalHalalas: true, dueAt: true },
        }),
        tx.installment.findMany({
          where: {
            approvalStatus: PaymentApprovalStatus.PENDING,
            dueAt: { gt: now, lte: new Date(now.getTime() + DAY) },
          },
          select: {
            id: true,
            schoolId: true,
            invoiceId: true,
            amountHalalas: true,
            dueAt: true,
            invoice: { select: { number: true } },
          },
        }),
        tx.installment.findMany({
          where: {
            approvalStatus: PaymentApprovalStatus.PENDING,
            dueAt: { gt: new Date(now.getTime() - DAY), lt: now },
          },
          select: {
            id: true,
            schoolId: true,
            invoiceId: true,
            amountHalalas: true,
            dueAt: true,
            invoice: { select: { number: true } },
          },
        }),
        tx.license.findMany({
          where: {
            status: LicenseStatus.ACTIVE,
            expiresAt: { gt: now, lte: new Date(now.getTime() + 7 * DAY) },
          },
          select: { id: true, schoolId: true, courseId: true, expiresAt: true },
        }),
        tx.license.findMany({
          where: { status: LicenseStatus.ACTIVE, expiresAt: { lte: now } },
          select: { id: true, schoolId: true, courseId: true, expiresAt: true },
        }),
      ]);

      // Persist the status change and its notification work in one transaction.
      // The expiry bound is repeated in the write so a renewal/extension that
      // moves expiresAt into the future between the read and this update cannot
      // be overwritten. No outbox row is queued unless the update actually won.
      let expiredJobs: Prisma.NotificationOutboxCreateManyInput[] = [];
      if (overdueLicenses.length > 0) {
        const actuallyExpired = await tx.license.updateManyAndReturn({
          where: {
            id: { in: overdueLicenses.map((license) => license.id) },
            status: LicenseStatus.ACTIVE,
            expiresAt: { lte: now },
          },
          data: { status: LicenseStatus.EXPIRED },
          select: { id: true, schoolId: true, courseId: true, expiresAt: true },
        });

        expiredJobs = await Promise.all(
          actuallyExpired.map(async (license) => {
            const course = await tx.course.findUnique({
              where: { id: license.courseId },
              select: { title: true },
            });
            const input = licenseStatusNotificationInput(
              license,
              'EXPIRED',
              course?.title ?? 'دورة',
            );
            return {
              dedupeKey: input.dedupeKey,
              userIds: await billingRecipients(tx, license.schoolId),
              type: input.type,
              category: input.category,
              title: input.title,
              body: input.body,
              payload: (input.payload ?? {}) as Prisma.InputJsonValue,
              schoolId: license.schoolId,
              expiresAt: input.expiresAt,
            };
          }),
        );
        if (expiredJobs.length > 0) {
          await tx.notificationOutbox.createMany({ data: expiredJobs, skipDuplicates: true });
        }
      }

      // Contract expiry follows the same atomic state-change + outbox pattern.
      // The write is bounded by endDate so a renewal cannot be overwritten.
      // The notice itself has no expiry: endDate is already in the past, so using
      // it here would hide the notice from every notification API query.
      const expiredContracts = await expireDueContracts(tx, now);
      const contractJobs: Prisma.NotificationOutboxCreateManyInput[] = await Promise.all(
        expiredContracts.map(async (contract) => {
          const input = contractNotificationInput(contract, 'EXPIRED');
          return {
            dedupeKey: input.dedupeKey,
            userIds: await billingRecipients(tx, contract.schoolId),
            type: input.type,
            category: input.category,
            title: input.title,
            body: input.body,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
            schoolId: contract.schoolId,
          };
        }),
      );
      if (contractJobs.length > 0) {
        await tx.notificationOutbox.createMany({ data: contractJobs, skipDuplicates: true });
      }
      return {
        sessions,
        dueSoon,
        overdue,
        invoices,
        installmentsDueSoon,
        installmentsOverdue,
        expiring,
        expiredJobs,
        expiredContracts,
      };
    });

    for (const session of windows.sessions) {
      await notifyLiveSessionStarting(session).catch(() => undefined);
    }
    for (const assignment of windows.dueSoon) {
      await notifyAssignmentDue(assignment, NotificationType.ASSIGNMENT_DUE_SOON).catch(
        () => undefined,
      );
    }
    for (const assignment of windows.overdue) {
      await notifyAssignmentDue(assignment, NotificationType.ASSIGNMENT_OVERDUE).catch(
        () => undefined,
      );
    }
    for (const invoice of windows.invoices) {
      await notifyInvoiceDue(invoice).catch(() => undefined);
    }
    for (const installment of windows.installmentsDueSoon) {
      await notifyInstallmentDue(installment, installment.invoice.number).catch(() => undefined);
    }
    for (const installment of windows.installmentsOverdue) {
      await notifyInstallmentDue(installment, installment.invoice.number, true).catch(
        () => undefined,
      );
    }
    for (const license of windows.expiring) {
      await notifyLicenseStatusChanged(license, 'EXPIRING').catch(() => undefined);
    }

    if (Date.now() - lastCleanup > DAY) {
      await cleanupExpiredNotifications().catch(() => undefined);
      await cleanupExpiredRecordings().catch(() => undefined);
      await purgeDueAccounts().catch((error) => logger.error({ err: error }, 'Account deletion run failed'));
      lastCleanup = Date.now();
    }
  } catch (error) {
    logger.warn({ err: error }, 'Notification scan failed');
  } finally {
    running = false;
  }
}

export function startNotificationScheduler() {
  if (timer) return;
  void scanNotificationWindows();
  timer = setInterval(() => void scanNotificationWindows(), env.NOTIFICATION_SCAN_MS);
  timer.unref();
  logger.info('Notification scheduler started');
}

export function stopNotificationScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
