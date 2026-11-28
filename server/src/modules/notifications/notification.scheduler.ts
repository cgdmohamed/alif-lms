import { InvoiceStatus, LicenseStatus, NotificationType } from '@prisma/client';
import { withSystem } from '../../db.js';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import {
  notifyAssignmentDue,
  notifyInvoiceDue,
  notifyLicenseStatusChanged,
  notifyLiveSessionStarting,
} from './notification.events.js';
import { cleanupExpiredRecordings } from '../live/recording-retention.service.js';
import { cleanupExpiredNotifications } from './notification.service.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let timer: NodeJS.Timeout | null = null;
let running = false;
let lastCleanup = 0;

/**
 * In-process periodic scan for time-based notifications. Every notification has
 * a stable dedupeKey, so overlapping scans and process restarts never duplicate
 * rows. A queue/worker can replace this without changing the emitters.
 */
export async function scanNotificationWindows() {
  if (running) return;
  running = true;
  const now = new Date();
  try {
    const windows = await withSystem(async (tx) => {
      const [sessions, dueSoon, overdue, invoices, expiring, expired] = await Promise.all([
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

      // Time-based state must be persisted before notifying. Otherwise a later
      // scan still sees ACTIVE and repeats the expiry workflow. The expiry bound
      // is repeated in the write so a renewal/extension that moves expiresAt into
      // the future between the read and this update cannot be overwritten.
      if (expired.length > 0) {
        await tx.license.updateMany({
          where: {
            id: { in: expired.map((license) => license.id) },
            status: LicenseStatus.ACTIVE,
            expiresAt: { lte: now },
          },
          data: { status: LicenseStatus.EXPIRED },
        });
      }
      return { sessions, dueSoon, overdue, invoices, expiring, expired };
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
    for (const license of windows.expiring) {
      await notifyLicenseStatusChanged(license, 'EXPIRING').catch(() => undefined);
    }
    for (const license of windows.expired) {
      await notifyLicenseStatusChanged(license, 'EXPIRED').catch(() => undefined);
    }

    if (Date.now() - lastCleanup > DAY) {
      await cleanupExpiredNotifications().catch(() => undefined);
      await cleanupExpiredRecordings().catch(() => undefined);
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
