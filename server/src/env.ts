import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const schema = z.object({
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
  AGORA_APP_ID: z.string().min(1).default('00000000000000000000000000000000'),
  AGORA_APP_CERTIFICATE: z.string().min(1).default('00000000000000000000000000000000'),
  AGORA_TOKEN_TTL: z.coerce.number().int().positive().default(3600),
  AGORA_RECORDING_CALLBACK_SECRET: z.string().min(1).default('change-me-recording-secret'),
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
  /** Optional REST host override, e.g. api.ap.sg.agora.io (defaults to api.agora.io). */
  AGORA_RECORDING_REGION: z.string().optional(),
  PLATFORM_OWNER_EMAIL: z.string().email().optional(),
  PLATFORM_OWNER_PASSWORD: z.string().min(8).optional(),
  PLATFORM_OWNER_NAME: z.string().optional(),
});

export const env = schema.parse(process.env);
