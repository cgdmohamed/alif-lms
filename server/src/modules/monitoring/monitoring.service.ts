import { AnnouncementStatus, ContractStatus, LicenseStatus } from '@prisma/client';
import { withSystem } from '../../db.js';
import { env } from '../../env.js';

const STALE_SENDING_MS = 5 * 60_000;

export type MonitoringStatus = {
  timestamp: string;
  scheduler: {
    intervalMs: number;
    announcements: Record<AnnouncementStatus, number>;
    staleSending: number;
    outboxPending: number;
    outboxRetries: number;
  };
  recovery: {
    expiredLicenses: number;
    expiredContracts: number;
  };
};

/** Read-only view of scheduler and recovery backlogs; no payloads or secrets. */
export async function getMonitoringStatus(): Promise<MonitoringStatus> {
  return withSystem(async (tx) => {
    const grouped = await tx.announcement.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const announcements: Record<AnnouncementStatus, number> = {
      [AnnouncementStatus.SCHEDULED]: 0,
      [AnnouncementStatus.SENDING]: 0,
      [AnnouncementStatus.SENT]: 0,
      [AnnouncementStatus.CANCELLED]: 0,
    };
    for (const row of grouped) announcements[row.status] = row._count._all;

    const now = new Date();
    const [staleSending, outboxPending, outboxRetries, expiredLicenses, expiredContracts] =
      await Promise.all([
        tx.announcement.count({
          where: {
            status: AnnouncementStatus.SENDING,
            updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) },
          },
        }),
        tx.notificationOutbox.count(),
        tx.notificationOutbox.count({ where: { attempts: { gt: 0 } } }),
        tx.license.count({
          where: { status: LicenseStatus.ACTIVE, expiresAt: { lt: now } },
        }),
        tx.contract.count({
          where: { status: ContractStatus.ACTIVE, endDate: { lt: now } },
        }),
      ]);

    return {
      timestamp: now.toISOString(),
      scheduler: {
        intervalMs: env.NOTIFICATION_SCAN_MS,
        announcements,
        staleSending,
        outboxPending,
        outboxRetries,
      },
      recovery: { expiredLicenses, expiredContracts },
    };
  });
}
