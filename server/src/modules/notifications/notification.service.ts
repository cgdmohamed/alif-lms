import {
  NotificationCategory,
  NotificationType,
  Prisma,
  PushPlatform,
  type MembershipRole,
  type Notification,
} from '@prisma/client';
import Expo from 'expo-server-sdk';
import type { ExpoPushMessage } from 'expo-server-sdk';
import { sendNotification, setVapidDetails } from 'web-push';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import { forbidden } from '../../utils/http-error.js';
import { realtime } from '../realtime/realtime.js';
import type { NotificationListQuery, PushSubscribeInput } from './notification.schemas.js';

export type NotificationInput = {
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  schoolId?: string;
  dedupeKey?: string;
  announcementId?: string;
  expiresAt?: Date;
};

type NotificationRow = Notification;

const expo = new Expo({ accessToken: env.EXPO_PUSH_ACCESS_TOKEN });
const webPushEnabled = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
/** Receipts are polled once, shortly after the tickets were issued. */
const RECEIPT_DELAY_MS = 20_000;
if (webPushEnabled) {
  setVapidDetails(
    env.VAPID_SUBJECT,
    env.VAPID_PUBLIC_KEY as string,
    env.VAPID_PRIVATE_KEY as string,
  );
}

function clientPayload(row: NotificationRow) {
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    title: row.title,
    body: row.body,
    payload: row.payload ?? null,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    schoolId: row.schoolId ?? null,
    announcementId: row.announcementId ?? null,
  };
}

/** Create rows and fan them out to in-app sockets and push subscriptions. */
export async function notifyUsers(userIds: string[], input: NotificationInput) {
  const recipients = [...new Set(userIds.filter(Boolean))];
  if (recipients.length === 0) return [];

  const rows = await withSystem((tx) =>
    tx.notification.createManyAndReturn({
      data: recipients.map((userId) => ({
        userId,
        schoolId: input.schoolId,
        type: input.type,
        category: input.category,
        title: input.title,
        body: input.body,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        dedupeKey: input.dedupeKey,
        announcementId: input.announcementId,
        expiresAt: input.expiresAt,
      })),
      skipDuplicates: true,
    }),
  );

  for (const row of rows) {
    realtime.publish(row.userId, {
      type: 'notification:new',
      data: clientPayload(row),
    });
    void deliverPush(row.id).catch((error) =>
      logger.warn({ err: error, notificationId: row.id }, 'Push fanout failed'),
    );
  }
  return rows;
}

export async function notifySchoolRoles(
  schoolId: string,
  roles: MembershipRole[],
  input: NotificationInput,
  includeOwners = false,
) {
  const userIds = await withSystem(async (tx) => {
    const members = await tx.schoolMembership.findMany({
      where: { schoolId, status: 'ACTIVE', role: { in: roles } },
      select: { userId: true },
    });
    const ids = members.map((member) => member.userId);
    if (includeOwners) {
      const owners = await tx.user.findMany({
        where: { globalRole: 'PLATFORM_OWNER' },
        select: { id: true },
      });
      ids.push(...owners.map((owner) => owner.id));
    }
    return ids;
  });
  return notifyUsers(userIds, { ...input, schoolId });
}

export async function notifyPlatformOwners(input: NotificationInput) {
  const userIds = await withSystem(async (tx) => {
    const owners = await tx.user.findMany({
      where: { globalRole: 'PLATFORM_OWNER' },
      select: { id: true },
    });
    return owners.map((owner) => owner.id);
  });
  return notifyUsers(userIds, input);
}

export async function listNotifications(ctx: DbContext, query: NotificationListQuery) {
  return withDb(ctx, async (tx) => {
    const rows = await tx.notification.findMany({
      where: {
        readAt: query.unreadOnly ? null : undefined,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit);
    return {
      items: items.map(clientPayload),
      nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null,
    };
  });
}

export async function listNotificationsSince(ctx: DbContext, after: string) {
  const since = new Date(after);
  if (Number.isNaN(since.getTime())) return [];
  const rows = await withDb(ctx, (tx) =>
    tx.notification.findMany({
      where: {
        createdAt: { gt: since },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
  );
  return rows.map(clientPayload);
}

export async function unreadCount(ctx: DbContext) {
  return withDb(ctx, (tx) =>
    tx.notification.count({
      where: {
        readAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    }),
  );
}

export async function markNotificationRead(ctx: DbContext, id: string) {
  const row = await withDb(ctx, async (tx: Tx) => {
    const existing = await tx.notification.findFirst({ where: { id } });
    if (!existing) return null;
    return tx.notification.update({
      where: { id: existing.id },
      data: { readAt: existing.readAt ?? new Date() },
    });
  });
  if (row) {
    realtime.publish(ctx.userId ?? '', {
      type: 'notification:read',
      data: { id: row.id, readAt: row.readAt?.toISOString() ?? null },
    });
    await publishUnreadCount(ctx);
  }
  return row ? clientPayload(row) : null;
}

export async function markAllNotificationsRead(ctx: DbContext) {
  const result = await withDb(ctx, (tx) =>
    tx.notification.updateMany({ where: { readAt: null }, data: { readAt: new Date() } }),
  );
  await publishUnreadCount(ctx);
  return result.count;
}

export async function deleteNotification(ctx: DbContext, id: string) {
  const result = await withDb(ctx, (tx) => tx.notification.deleteMany({ where: { id } }));
  if (result.count > 0) await publishUnreadCount(ctx);
  return result.count > 0;
}

async function publishUnreadCount(ctx: DbContext) {
  if (!ctx.userId) return;
  const count = await unreadCount(ctx);
  realtime.publish(ctx.userId, { type: 'notification:unread-count', data: { count } });
}

export function webPushConfig() {
  return {
    enabled: webPushEnabled,
    publicKey: env.VAPID_PUBLIC_KEY ?? null,
  };
}

export async function registerPushSubscription(ctx: DbContext, input: PushSubscribeInput) {
  if (!ctx.userId) throw new Error('Missing user context');
  const userId = ctx.userId;
  try {
    // RLS hides another user's token from the scoped lookup. Use update-or-create
    // instead of upsert: Postgres evaluates upsert's ON CONFLICT clause against
    // the hidden row and can fail with an RLS error rather than a unique violation.
    const subscription = await withDb(ctx, async (tx) => {
      const own = await tx.pushSubscription.findUnique({
        where: { token: input.token },
        select: { id: true },
      });
      const data = {
        platform: input.platform,
        endpoint: input.endpoint,
        keys: input.keys as Prisma.InputJsonValue | undefined,
        revokedAt: null,
        lastUsedAt: new Date(),
      };
      if (own) {
        return tx.pushSubscription.update({ where: { id: own.id }, data });
      }
      return tx.pushSubscription.create({
        data: { ...data, userId, token: input.token },
      });
    });
    return {
      id: subscription.id,
      platform: subscription.platform,
      createdAt: subscription.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw forbidden('هذا الرمز مستخدم بحساب آخر');
    }
    throw error;
  }
}

export async function revokePushSubscription(ctx: DbContext, token: string) {
  // A device token is a registration, not a historical record. Removing it lets
  // a later user of the same device register it after the owner signs out;
  // RLS confines the delete to the caller's own subscription.
  const result = await withDb(ctx, (tx) => tx.pushSubscription.deleteMany({ where: { token } }));
  return result.count > 0;
}

export async function cleanupExpiredNotifications() {
  const cutoff = new Date(Date.now() - env.NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result = await withSystem((tx) =>
    tx.notification.deleteMany({
      where: {
        OR: [{ expiresAt: { lte: new Date() } }, { createdAt: { lt: cutoff } }],
      },
    }),
  );
  return result.count;
}

async function deliverPush(notificationId: string) {
  const notification = await withSystem((tx) =>
    tx.notification.findUnique({
      where: { id: notificationId },
      include: {
        user: {
          select: {
            pushSubscriptions: {
              where: { revokedAt: null },
            },
          },
        },
      },
    }),
  );
  if (!notification) return;

  const data = {
    notificationId: notification.id,
    type: notification.type,
    category: notification.category,
    route: (notification.payload as { route?: unknown } | null)?.route ?? null,
  };
  const title = notification.title;
  const body = notification.body;

  const expoMessages: ExpoPushMessage[] = [];
  const expoSubscriptionIds: string[] = [];
  for (const subscription of notification.user.pushSubscriptions) {
    if (subscription.platform === 'WEB') {
      if (!webPushEnabled || !subscription.endpoint || !subscription.keys) continue;
      const keys = subscription.keys as { p256dh: string; auth: string };
      try {
        await sendNotification(
          { endpoint: subscription.endpoint, keys },
          JSON.stringify({ title, body, data }),
        );
        await touchSubscription(subscription.id);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await revokeSubscriptionById(subscription.id);
        logger.warn({ err: error, subscriptionId: subscription.id }, 'Web push delivery failed');
      }
      continue;
    }

    if (!Expo.isExpoPushToken(subscription.token)) continue;
    expoMessages.push({ to: subscription.token, title, body, data, sound: 'default' });
    // Tickets and receipts are index-aligned with the messages sent.
    expoSubscriptionIds.push(subscription.id);
  }

  if (expoMessages.length === 0) return;
  try {
    // One batched call covers every native recipient of this notification.
    const tickets = await expo.sendPushNotificationsAsync(expoMessages);
    const receipts = new Map<string, string>();
    tickets.forEach((ticket, index) => {
      const subscriptionId = expoSubscriptionIds[index];
      if (ticket.status === 'ok') {
        // lastUsedAt is telemetry only; never let it fail the fanout.
        void touchSubscription(subscriptionId).catch(() => undefined);
        if (ticket.id) receipts.set(ticket.id, subscriptionId);
      } else {
        logger.warn({ ticket, subscriptionId }, 'Expo push ticket failed');
      }
    });
    scheduleReceiptCheck(receipts);
  } catch (error) {
    logger.warn({ err: error }, 'Expo push delivery failed');
  }
}

/**
 * Expo tickets only mean "accepted for delivery"; the receipt says what FCM/APNs
 * actually answered. Receipts are rarely ready immediately, so check once after
 * a short delay. `DeviceNotRegistered` tokens can never deliver again and are
 * revoked instead of being retried on every future fanout.
 */
function scheduleReceiptCheck(subscriptionsByTicketId: Map<string, string>): void {
  if (subscriptionsByTicketId.size === 0) return;
  const timer = setTimeout(() => {
    void (async () => {
      try {
        const receipts = await expo.getPushNotificationReceiptsAsync([
          ...subscriptionsByTicketId.keys(),
        ]);
        for (const [ticketId, subscriptionId] of subscriptionsByTicketId) {
          const receipt = receipts[ticketId];
          if (!receipt || receipt.status === 'ok') continue;
          const reason = receipt.status === 'error' ? receipt.message : 'unknown error';
          logger.warn({ subscriptionId, ticketId, reason }, 'Expo push receipt failed');
          if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') {
            await revokeSubscriptionById(subscriptionId);
          }
        }
      } catch (error) {
        logger.warn({ err: error }, 'Expo push receipt fetch failed');
      }
    })();
  }, RECEIPT_DELAY_MS);
  timer.unref();
}

async function touchSubscription(id: string) {
  await withSystem((tx) =>
    tx.pushSubscription.update({ where: { id }, data: { lastUsedAt: new Date() } }),
  );
}

async function revokeSubscriptionById(id: string) {
  await withSystem((tx) =>
    tx.pushSubscription.update({ where: { id }, data: { revokedAt: new Date() } }),
  );
}
