import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { env } from '../env.js';

export const logger = pino({
  level:
    env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'development' ? 'debug' : 'info',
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
});

export function requestId(req: { headers: Record<string, unknown> }): string {
  const value = req.headers['x-request-id'];
  return typeof value === 'string' ? value : randomUUID();
}
