import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

/** Server-side template for player URLs; the client never receives tokens or channel IDs directly. */
function playbackUrlTemplate(placeholder: string) {
  return z
    .string()
    .refine((value) => value.includes(`{${placeholder}}`), {
      message: `Playback URL template must contain {${placeholder}}`,
    })
    .refine((value) => {
      try {
        const parsed = new URL(value.replace(`{${placeholder}}`, 'placeholder'));
        return (
          parsed.protocol === 'https:' ||
          (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:')
        );
      } catch {
        return false;
      }
    }, 'Playback URL template must be an absolute http(s) URL (https in production)')
    .optional();
}

export const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  APP_DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),
  CORS_ORIGIN: z.string().default('*'),
  BANK_ACCOUNT_REF: z.string().default('ALIF-BANK-001'),
  /** Local directory for uploaded lesson videos. Use a mounted volume in production. */
  MEDIA_DIR: z.string().default('uploads'),
  MEDIA_MAX_UPLOAD_MB: z.coerce.number().int().positive().default(500),
  AGORA_APP_ID: z.string().min(1).default('00000000000000000000000000000000'),
  AGORA_APP_CERTIFICATE: z.string().min(1).default('00000000000000000000000000000000'),
  AGORA_TOKEN_TTL: z.coerce.number().int().positive().default(3600),
  AGORA_RECORDING_CALLBACK_SECRET: z.string().min(1).default('change-me-recording-secret'),
  /** Optional second webhook secret for Agora Console's RTC product; events are acknowledged but ignored. */
  AGORA_RTC_CALLBACK_SECRET: z.string().min(1).optional(),
  /**
   * Public callback URL that Agora can actually reach. Optional: when unset the
   * recording routes keep deriving the URL from the incoming request, which is
   * only suitable for local development behind a trusted proxy.
   */
  AGORA_RECORDING_CALLBACK_URL: z
    .string()
    .url('AGORA_RECORDING_CALLBACK_URL must be an absolute http(s) URL')
    .refine((value) => /^https?:\/\//i.test(value), {
      message: 'AGORA_RECORDING_CALLBACK_URL must use http or https',
    })
    .optional(),
  // Cloud Recording REST credentials. Defaults are deliberately non-functional placeholders.
  AGORA_RECORDING_CUSTOMER_ID: z
    .string()
    .min(1)
    .default('change-me-recording-customer-id'),
  AGORA_RECORDING_CUSTOMER_SECRET: z
    .string()
    .min(1)
    .default('change-me-recording-customer-secret'),
  /** JSON object passed verbatim as Agora's `storageConfig` on recording start. */
  AGORA_RECORDING_STORAGE_CONFIG: z
    .string()
    .default('{}')
    .refine((value) => {
      try {
        const parsed: unknown = JSON.parse(value);
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
      } catch {
        return false;
      }
    }, 'AGORA_RECORDING_STORAGE_CONFIG must be a JSON object'),
  /** Optional REST host override, e.g. api-eu-west-1.agora.io (defaults to api.agora.io). */
  AGORA_RECORDING_REGION: z.string().optional(),
  /** Optional Agora service region for recording; must match the storage region. */
  AGORA_RECORDING_SERVICE_REGION: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(['CN', 'AP', 'EU', 'NA']).optional(),
  ),
  /** Optional CDN template for live HLS playback, e.g. https://cdn.example.com/live/{channel}/index.m3u8 */
  LIVE_PLAYBACK_URL_TEMPLATE: playbackUrlTemplate('channel'),
  /** Optional CDN template for recorded playback, e.g. https://cdn.example.com/recordings/{recordingKey}.m3u8 */
  LIVE_RECORDING_PLAYBACK_URL_TEMPLATE: playbackUrlTemplate('recordingKey'),
  PLATFORM_OWNER_EMAIL: z.string().email().optional(),
  PLATFORM_OWNER_PASSWORD: z.string().min(8).optional(),
  PLATFORM_OWNER_NAME: z.string().optional(),
  /** VAPID keys for browser push. Web push is disabled until both are set. */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@alif.local'),
  /** Optional Expo push access token; used for production push receipts. */
  EXPO_PUSH_ACCESS_TOKEN: z.string().optional(),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  NOTIFICATION_SCAN_MS: z.coerce.number().int().positive().default(60000),
  WS_HEARTBEAT_MS: z.coerce.number().int().positive().default(30000),
}).superRefine((value, ctx) => {
  const callbackUrl = value.AGORA_RECORDING_CALLBACK_URL;
  if (value.NODE_ENV === 'production' && callbackUrl && !/^https:\/\//i.test(callbackUrl)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['AGORA_RECORDING_CALLBACK_URL'],
      message: 'AGORA_RECORDING_CALLBACK_URL must use https in production',
    });
  }
  if (Boolean(value.VAPID_PUBLIC_KEY) !== Boolean(value.VAPID_PRIVATE_KEY)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['VAPID_PUBLIC_KEY'],
      message: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together',
    });
  }
});

export const env = envSchema.parse(process.env);

/**
 * Dev-only relaxations are keyed off NODE_ENV on the server, never off a client
 * flag. `test` is intentionally excluded so the automated suite keeps enforcing
 * the production rules.
 */
export const isDevelopment = env.NODE_ENV === 'development';
