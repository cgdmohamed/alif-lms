import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { env } from '../../env.js';
import { badRequest } from '../../utils/http-error.js';
import { mediaDirPath, MEDIA_KEY_PATTERN } from './video-upload.js';

const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.mp4', '.m4v', '.webm', '.mov', '.ogv', '.ogg',
]);

export function coverTypeForFilename(filename: string): 'IMAGE' | 'VIDEO' {
  return /\.(mp4|m4v|webm|mov|ogv|ogg)$/i.test(path.extname(filename))
    ? 'VIDEO'
    : 'IMAGE';
}

export async function removeStoredCover(key: string | null | undefined): Promise<void> {
  if (!key || !MEDIA_KEY_PATTERN.test(key)) return;
  await unlink(path.join(mediaDirPath, path.basename(key))).catch(() => undefined);
}

export const coverUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, mediaDirPath),
    filename: (_req, file, callback) => {
      const ext = path.extname(file.originalname).toLowerCase();
      callback(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: env.MEDIA_MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_EXTENSIONS.has(path.extname(file.originalname).toLowerCase())) {
      callback(badRequest('صيغة غلاف الدورة غير مدعومة. استخدم صورة أو فيديو.'));
      return;
    }
    callback(null, true);
  },
});
