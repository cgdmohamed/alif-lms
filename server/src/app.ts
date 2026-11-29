import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { prisma } from './db.js';
import { env } from './env.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { httpLogger } from './middleware/logger.js';
import { mediaRouter } from './modules/library/media.routes.js';
import { apiRouter } from './routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: allowedOrigins.includes('*') ? true : allowedOrigins,
      credentials: false,
    }),
  );

  app.use(httpLogger);
  app.use(
    express.json({
      limit: '1mb',
      type: ['application/json', 'application/webhook+json'],
      verify: (req, _res, buf) => {
        (req as typeof req & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  // Liveness plus a real database readiness probe. Errors are never echoed.
  app.get('/health', async (_req, res) => {
    const timestamp = new Date().toISOString();
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', db: 'ok', timestamp });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'unavailable', timestamp });
    }
  });

  // This process serves only the API. Point browsers at the web/mobile apps.
  app.get('/', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>منصة ألف</title></head>
<body style="font-family:Tahoma,Arial,sans-serif;max-width:640px;margin:60px auto;line-height:1.8">
<h1>منصة ألف — الـ API</h1>
<p>هذا العنوان يخدم واجهة الـ API فقط، لذلك لا توجد صفحة رئيسية هنا.</p>
<ul>
  <li><a href="http://localhost:5173">لوحة إدارة الويب</a> — مدير المنصة وأدمن المدرسة</li>
  <li><a href="http://localhost:19006">تطبيق الموبايل (ويب)</a> — الطلاب والمدرسون</li>
  <li><a href="/api/v1">نقطة دخول الـ API</a> · <a href="/health">فحص الصحة</a></li>
</ul>
</body></html>`);
  });

  app.use('/media', mediaRouter);

  app.use(
    '/api/v1',
    // Authenticated API responses are per-user and change often; browsers must
    // not replay them from cache or turn a repeated GET into a 304 with no body.
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
    apiRouter,
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
