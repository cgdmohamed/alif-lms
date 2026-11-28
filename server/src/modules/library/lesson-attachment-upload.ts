import { randomUUID } from 'node:crypto';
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

export const ATTACHMENT_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx|txt|rtf|odt|png|jpg|jpeg|gif|zip)$/i;

function createDocumentUpload(unsupportedMessage: string) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, mediaDirPath),
      filename: (_req, file, callback) => {
        const ext = path.extname(file.originalname).toLowerCase();
        callback(null, `${randomUUID()}${ext}`);
      },
    }),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        callback(badRequest(unsupportedMessage));
        return;
      }
      callback(null, true);
    },
  });
}

/** Course files use the same private media directory and storage rules as hand-ins. */
export const attachmentUpload = createDocumentUpload('نوع الملف غير مدعوم كمرفق درس');
export const schoolDocumentUpload = createDocumentUpload('نوع الملف غير مدعوم كمرفق مدرسة');
