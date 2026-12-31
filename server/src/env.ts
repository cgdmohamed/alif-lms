import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

/** Server-side template for player URLs; the client never receives tokens or room names directly. */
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
  /** Optional log-level override; defaults to debug in dev, info otherwise. */
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  APP_DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  /** Explicit opt-in for relaxed local live flows; ignored outside development. */
  ALIF_DEV_OPEN_LIVE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),
  CORS_ORIGIN: z.string().default('*'),
  BANK_ACCOUNT_REF: z.string().default('ALIF-BANK-001'),
  /** Local directory for uploaded lesson videos. Use a mounted volume in production. */
  MEDIA_DIR: z.string().default('uploads'),
  MEDIA_MAX_UPLOAD_MB: z.coerce.number().int().positive().default(500),
  /** Public LiveKit server URL. Clients connect to this; API keys never leave the server. */
  LIVEKIT_URL: z
    .string()
    .min(1)
    .default('wss://livekit.example.invalid'),
  LIVEKIT_API_KEY: z.string().min(1).default('change-me-livekit-key'),
  LIVEKIT_API_SECRET: z.string().min(1).default('change-me-livekit-secret'),
  /** Optional override for webhook JWT verification; defaults to LIVEKIT_API_SECRET. */
  LIVEKIT_WEBHOOK_SECRET: z.string().min(1).optional(),
  LIVEKIT_TOKEN_TTL: z.coerce.number().int().positive().default(600),
  /** Bounded wait for an Egress worker to accept a recording request. */
  LIVEKIT_EGRESS_STATUS_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  LIVEKIT_EGRESS_RETRY_AFTER_SECONDS: z.coerce.number().int().positive().default(15),
  /** Room Composite profile. Defaults to the 1080p studio profile. */
  LIVE_EGRESS_RESOLUTION: z
    .string()
    .regex(/^\d{2,4}x\d{2,4}$/i, 'LIVE_EGRESS_RESOLUTION must look like 1920x1080')
    .default('1920x1080'),
  LIVE_EGRESS_FPS: z.coerce.number().int().min(1).max(60).default(15),
  LIVE_EGRESS_VIDEO_BITRATE_KBPS: z.coerce.number().int().positive().default(2500),
  LIVE_EGRESS_AUDIO_BITRATE_KBPS: z.coerce.number().int().positive().default(128),
  LIVE_EGRESS_FORMAT: z.enum(['MP4']).default('MP4'),
  /**
   * Room Composite's `speaker` and `grid` templates promote a ScreenShare
   * publication (camera, whiteboard or screen share) to the main recording tile.
   * `single-speaker` would ignore it, so it is not allowed here.
   */
  LIVE_EGRESS_LAYOUT: z
    .string()
    .regex(/^(speaker|grid)(-light)?$/, 'LIVE_EGRESS_LAYOUT must be speaker or grid (optionally -light)')
    .default('speaker'),
  /**
   * Pause/resume keeps one final MP4 by concatenating the Egress segments after
   * the final stop. ffmpeg must exist on the API/media worker, not the browser.
   */
  LIVE_RECORDING_FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
  LIVE_RECORDING_FFPROBE_PATH: z.string().min(1).default('ffprobe'),
  LIVE_RECORDING_MERGE_TIMEOUT_MS: z.coerce.number().int().positive().default(600_000),
  /** Global merge limit. FFmpeg and S3 bandwidth are shared process resources. */
  LIVE_RECORDING_MERGE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  /** Re-encode fallback is an explicit opt-in; incompatible segments fail closed by default. */
  LIVE_RECORDING_ALLOW_REENCODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Scratch directory for downloaded segments; defaults to the OS temp folder. */
  LIVE_RECORDING_MERGE_DIR: z.string().optional(),
  /** Recordings stay playable for this many days; S3 lifecycle must match. */
  LIVE_RECORDING_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  /** HMAC secret for short-lived signed playback URLs; defaults to JWT_ACCESS_SECRET. */
  LIVE_PLAYBACK_SIGNING_SECRET: z.string().min(16).optional(),
  LIVE_PLAYBACK_URL_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  /** S3 bucket where the self-hosted Egress worker writes recordings. */
  EGRESS_S3_BUCKET: z.string().min(1).default('change-me-recordings-bucket'),
  EGRESS_S3_REGION: z.string().min(1).default('us-east-1'),
  /** Optional S3-compatible endpoint; omit for AWS S3. */
  EGRESS_S3_ENDPOINT: z.string().optional(),
  /** Leave empty when the Egress worker config already owns the storage prefix. */
  EGRESS_S3_KEY_PREFIX: z.string().default(''),
  /** Prefer an IAM role; these are accepted for local/dev S3-compatible setups only. */
  EGRESS_S3_ACCESS_KEY: z.string().optional(),
  EGRESS_S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** Optional CDN template for live HLS playback, e.g. https://cdn.example.com/live/{roomName}/index.m3u8 */
  LIVE_PLAYBACK_URL_TEMPLATE: playbackUrlTemplate('roomName'),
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
  /** How long a deletion request waits before personal data is removed (one school term). */
  ACCOUNT_DELETION_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  NOTIFICATION_SCAN_MS: z.coerce.number().int().positive().default(60000),
  WS_HEARTBEAT_MS: z.coerce.number().int().positive().default(30000),
  /** Unified platform (v3.2): individuals-channel kill switch. */
  INDIVIDUALS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Public base URL used in customer email links (verification/reset). */
  STOREFRONT_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .url()
      .refine((value) => /^https?:\/\//i.test(value), 'STOREFRONT_URL must be an absolute http(s) URL')
      .optional(),
  ),
  /**
   * Optional SMTP for transactional customer email (verification, reset).
   * Unset means emails are captured/logged instead of sent — dev-friendly.
   */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('no-reply@alif.local'),
  /** Platform VAT registration number for direct-sale invoices + ZATCA QR. */
  PLATFORM_VAT_NUMBER: z.string().optional(),
}).superRefine((value, ctx) => {
  let livekitUrl: URL | undefined;
  try {
    livekitUrl = new URL(value.LIVEKIT_URL);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['LIVEKIT_URL'],
      message: 'LIVEKIT_URL must be an absolute ws(s) or http(s) URL',
    });
  }
  if (livekitUrl) {
    const production = value.NODE_ENV === 'production';
    const allowed = production
      ? livekitUrl.protocol === 'wss:'
      : ['ws:', 'wss:', 'http:', 'https:'].includes(livekitUrl.protocol);
    if (!allowed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['LIVEKIT_URL'],
        message: production ? 'LIVEKIT_URL must use wss in production' : 'LIVEKIT_URL must use ws(s) or http(s)',
      });
    }
  }
  if (value.SMTP_HOST && !value.STOREFRONT_URL) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['STOREFRONT_URL'],
      message: 'STOREFRONT_URL is required when SMTP_HOST is configured (absolute public URL for email links)',
    });
  }
  if (
    Boolean(value.EGRESS_S3_ACCESS_KEY) !== Boolean(value.EGRESS_S3_SECRET_ACCESS_KEY)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EGRESS_S3_ACCESS_KEY'],
      message: 'EGRESS_S3_ACCESS_KEY and EGRESS_S3_SECRET_ACCESS_KEY must be set together',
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
 * Dev-only relaxations require BOTH the server-side NODE_ENV and an explicit
 * opt-in flag. `test` is intentionally excluded so the automated suite keeps
 * enforcing production rules. This flag never grants platform DB context.
 */
export const isDevelopment = env.NODE_ENV === 'development';
export const isDevLiveOpen = isDevelopment && env.ALIF_DEV_OPEN_LIVE;
