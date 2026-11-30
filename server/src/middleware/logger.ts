import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { env } from '../env.js';

const isDevelopment = env.NODE_ENV === 'development';

const level =
  env.LOG_LEVEL ??
  (env.NODE_ENV === 'test' ? 'silent' : isDevelopment ? 'debug' : 'info');

export const logger = pino({
  level,
  // Keep structured JSON in production/test, but make `npm run dev` readable.
  ...(isDevelopment
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:HH:MM:ss',
            // The serialized req/res objects are large; pino-http copies the
            // useful fields into flat bindings via customProps below.
            ignore: 'pid,hostname,req,res',
          },
        },
      }
    : {}),
});

export const httpLogger = pinoHttp({
  logger,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers.authorize',
      'req.headers["x-livekit-webhook-token"]',
    ],
    censor: '[redacted]',
  },
  genReqId: (req: IncomingMessage) =>
    (req.headers['x-request-id'] as string | undefined) ?? randomUUID(),
  customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customProps: (req: IncomingMessage, res: ServerResponse) => {
    const expressReq = req as IncomingMessage & {
      originalUrl?: string;
      id?: string | number;
    };
    return {
      reqId: expressReq.id,
      method: req.method,
      url: expressReq.originalUrl ?? req.url,
      status: res.statusCode,
    };
  },
});

export function requestId(req: { headers: Record<string, unknown> }): string {
  const value = req.headers['x-request-id'];
  return typeof value === 'string' ? value : randomUUID();
}
