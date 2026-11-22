import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { badRequest } from '../utils/http-error.js';

type Source = 'body' | 'query' | 'params';

export function validate(schema: ZodType, source: Source = 'body'): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(badRequest('بيانات غير صحيحة', result.error.flatten()));
      return;
    }
    (req as unknown as Record<string, unknown>)[source] = result.data;
    next();
  };
}
