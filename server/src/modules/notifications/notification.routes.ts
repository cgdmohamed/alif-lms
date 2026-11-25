import { Router } from 'express';
import { dbContext, requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { notFound, unauthorized } from '../../utils/http-error.js';
import {
  deleteNotification,
  listNotifications,
  listNotificationsSince,
  markAllNotificationsRead,
  markNotificationRead,
  registerPushSubscription,
  revokePushSubscription,
  unreadCount,
  webPushConfig,
} from './notification.service.js';
import {
  notificationIdSchema,
  notificationListQuerySchema,
  notificationSinceQuerySchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
} from './notification.schemas.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/',
  validate(notificationListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      cursor?: string;
      limit: number;
      unreadOnly: boolean;
    };
    res.json(await listNotifications(dbContext(req), query));
  }),
);

notificationsRouter.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    res.json({ count: await unreadCount(dbContext(req)) });
  }),
);

notificationsRouter.get(
  '/since',
  validate(notificationSinceQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { after } = req.query as unknown as { after: string };
    res.json({ items: await listNotificationsSince(dbContext(req), after) });
  }),
);

notificationsRouter.get(
  '/push/web-config',
  asyncHandler(async (_req, res) => {
    res.json(webPushConfig());
  }),
);

notificationsRouter.patch(
  '/:id/read',
  validate(notificationIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as { id: string };
    const row = await markNotificationRead(dbContext(req), id);
    if (!row) throw notFound();
    res.json(row);
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    res.json({ updated: await markAllNotificationsRead(dbContext(req)) });
  }),
);

notificationsRouter.delete(
  '/:id',
  validate(notificationIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as { id: string };
    if (!ctxUserId(req)) throw unauthorized();
    res.json({ deleted: await deleteNotification(dbContext(req), id) });
  }),
);

notificationsRouter.post(
  '/push/subscribe',
  validate(pushSubscribeSchema),
  asyncHandler(async (req, res) => {
    if (!ctxUserId(req)) throw unauthorized();
    res.status(201).json(await registerPushSubscription(dbContext(req), req.body));
  }),
);

notificationsRouter.delete(
  '/push/subscribe',
  validate(pushUnsubscribeSchema),
  asyncHandler(async (req, res) => {
    if (!ctxUserId(req)) throw unauthorized();
    res.json({ revoked: await revokePushSubscription(dbContext(req), req.body.token) });
  }),
);

function ctxUserId(req: { auth?: { userId?: string } }) {
  return Boolean(req.auth?.userId);
}
