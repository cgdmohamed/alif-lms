import type { ErrorRequestHandler, RequestHandler } from 'express';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import { env } from '../env.js';
import { HttpError } from '../utils/http-error.js';

export const asyncHandler =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `المسار غير موجود: ${req.path}` } });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    if (err.headers) {
      for (const [name, value] of Object.entries(err.headers)) res.setHeader(name, value);
    }
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }

  if (err instanceof MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `حجم الفيديو يتجاوز الحد المسموح (${Math.round(env.MEDIA_MAX_UPLOAD_MB)} ميجابايت)`
        : 'تعذّر رفع الفيديو';
    res.status(400).json({ error: { code: 'BAD_REQUEST', message } });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'بيانات غير صحيحة' } });
    return;
  }

  // Prisma known request errors are logged by pino-http; avoid leaking internals.
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'خطأ داخلي في السيرفر' } });
};
