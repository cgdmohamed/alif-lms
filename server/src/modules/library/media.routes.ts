import { Router } from 'express';
import { MEDIA_KEY_PATTERN, mediaDirPath } from './video-upload.js';

export const mediaRouter = Router();

/** Public because lesson players cannot send an Authorization header; keys are unguessable UUIDs. */
mediaRouter.get('/:key', (req, res) => {
  const key = req.params.key;
  if (!MEDIA_KEY_PATTERN.test(key)) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'مفتاح الوسيط غير صالح' } });
    return;
  }
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny' }, (error) => {
    if (error && !res.headersSent) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ملف الفيديو غير موجود' } });
    }
  });
});
