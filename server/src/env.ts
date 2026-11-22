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
  PLATFORM_OWNER_EMAIL: z.string().email().optional(),
  PLATFORM_OWNER_PASSWORD: z.string().min(8).optional(),
  PLATFORM_OWNER_NAME: z.string().optional(),
});

export const env = schema.parse(process.env);
