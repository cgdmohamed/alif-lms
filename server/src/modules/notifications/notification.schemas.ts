import { z } from 'zod';

export const notificationListQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export const notificationSinceQuerySchema = z.object({
  after: z.string().min(1),
});

export const notificationIdSchema = z.object({
  id: z.string().uuid(),
});

export const pushSubscribeSchema = z
  .object({
    platform: z.enum(['WEB', 'EXPO', 'IOS', 'ANDROID']),
    token: z.string().min(16).max(2048),
    endpoint: z.string().url().optional(),
    keys: z
      .object({
        p256dh: z.string().min(1),
        auth: z.string().min(1),
      })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.platform === 'WEB' && (!value.endpoint || !value.keys)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endpoint'],
        message: 'Web push subscriptions need an endpoint and keys',
      });
    }
    if (value.platform === 'EXPO' && !/^Expo(?:ponent)?PushToken\[.+\]$/.test(value.token)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['token'],
        message: 'Invalid Expo push token',
      });
    }
  });

export const pushUnsubscribeSchema = z.object({
  token: z.string().min(16).max(2048),
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;
