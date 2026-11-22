import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { badRequest } from '../../utils/http-error.js';
import { mediaDirPath } from './video-upload.js';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
  '.rtf',
  '.odt',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.zip',
]);

export const SUBMISSION_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx|txt|rtf|odt|png|jpg|jpeg|gif|zip)$/i;

mkdirSync(mediaDirPath, { recursive: true });

const submissionDirPath = mediaDirPath;

export const submissionUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, submissionDirPath),
    filename: (_req, file, callback) => {
      const ext = path.extname(file.originalname).toLowerCase();
      callback(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      callback(badRequest('نوع الملف غير مدعوم للتكليف'));
      return;
    }
    callback(null, true);
  },
});
