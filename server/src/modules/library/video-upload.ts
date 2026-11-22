import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env } from '../../env.js';
import { badRequest } from '../../utils/http-error.js';

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv', '.ogg']);

export const MEDIA_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|m4v|webm|mov|ogv|ogg)$/i;

export const mediaDirPath = path.resolve(process.cwd(), env.MEDIA_DIR);
mkdirSync(mediaDirPath, { recursive: true });

function extensionFor(originalName: string) {
  const ext = path.extname(originalName).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext) ? ext : null;
}

export const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, mediaDirPath),
    filename: (_req, file, callback) => {
      const ext = extensionFor(file.originalname) ?? '.mp4';
      callback(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: env.MEDIA_MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!extensionFor(file.originalname)) {
      callback(badRequest('صيغة الفيديو غير مدعومة. استخدم mp4 أو webm أو mov.'));
      return;
    }
    callback(null, true);
  },
});
