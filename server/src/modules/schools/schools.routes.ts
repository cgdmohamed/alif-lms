import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import {
  requireActiveSchoolForWrite,
  requireAuth,
  requirePlatformOwner,
  requirePlatformPermission,
  requireSchoolAdminOrPlatform,
  requireSchoolManagerOrSchoolAdmin,
  requireSchoolManagerParamAccess,
  requireSchoolParamAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { badRequest, conflict, unauthorized } from '../../utils/http-error.js';
import {
  ATTACHMENT_KEY_PATTERN,
  schoolDocumentUpload,
} from '../library/lesson-attachment-upload.js';
import { mediaDirPath } from '../library/video-upload.js';
import {
  createSchoolInternalNoteSchema,
  createSchoolSchema,
  listSchoolsQuerySchema,
  replaceSchoolAdminSchema,
  schoolPagingQuerySchema,
  setSchoolStatusSchema,
  updateSchoolSchema,
} from './schools.schemas.js';
import {
  createSchool,
  createSchoolDocument,
  createSchoolInternalNote,
  deleteSchoolDocument,
  getSchool,
  getSchoolDocumentFile,
  isUniqueViolation,
  listSchoolAdminCandidates,
  listSchoolDocuments,
  listSchoolInternalNotes,
  listSchools,
  replacePrimaryAdmin,
  requireSchoolForDocument,
  setSchoolStatus,
  updateSchool,
} from './schools.service.js';

export const schoolsRouter = Router();

// Guards are per-route: a router-level owner guard would also intercept every
// other router mounted at /schools (members, assignments, profiles) and block
// school admins and teachers from their read-only views.
const ownerGuards = [requireAuth, requirePlatformOwner] as const;
const schoolManagerGuards = [
  requireAuth,
  requirePlatformPermission('SCHOOL_MANAGE'),
] as const;
const schoolDocumentGuards = [
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolAdminOrPlatform,
] as const;

schoolsRouter.get(
  '/',
  ...schoolManagerGuards,
  validate(listSchoolsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await listSchools(req.query as unknown as { page: number; pageSize: number }));
  }),
);

schoolsRouter.post(
  '/',
  ...ownerGuards,
  validate(createSchoolSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    try {
      const school = await createSchool(req.body, req.auth.userId);
      res.status(201).json(school);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('كود المدرسة مستخدم بالفعل');
      }
      throw error;
    }
  }),
);

schoolsRouter.patch(
  '/:schoolId/status',
  ...schoolManagerGuards,
  validate(setSchoolStatusSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await setSchoolStatus(req.params.schoolId, req.body, req.auth.userId));
  }),
);

schoolsRouter.get(
  '/:schoolId/admin/candidates',
  requireAuth,
  requireSchoolManagerParamAccess,
  requireSchoolManagerOrSchoolAdmin,
  asyncHandler(async (req, res) => {
    res.json(await listSchoolAdminCandidates(req.params.schoolId));
  }),
);

schoolsRouter.post(
  '/:schoolId/admin/replace',
  ...schoolManagerGuards,
  validate(replaceSchoolAdminSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await replacePrimaryAdmin(req.params.schoolId, req.body, req.auth.userId));
  }),
);

schoolsRouter.patch(
  '/:schoolId',
  requireAuth,
  requireSchoolParamAccess,
  requireSchoolManagerOrSchoolAdmin,
  requireActiveSchoolForWrite,
  validate(updateSchoolSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await updateSchool(req.params.schoolId, req.body, req.auth.userId));
  }),
);

schoolsRouter.get(
  '/:schoolId/documents',
  ...schoolDocumentGuards,
  validate(schoolPagingQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listSchoolDocuments(
        req.params.schoolId,
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
  }),
);

schoolsRouter.post(
  '/:schoolId/documents',
  ...schoolDocumentGuards,
  requireActiveSchoolForWrite,
  asyncHandler(async (req, _res, next) => {
    await requireSchoolForDocument(req.params.schoolId);
    next();
  }),
  schoolDocumentUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    if (!req.file) throw badRequest('اختر ملفاً أولاً');
    if (!ATTACHMENT_KEY_PATTERN.test(req.file.filename)) {
      await unlink(req.file.path).catch(() => undefined);
      throw badRequest('نوع الملف غير مدعوم كمرفق مدرسة');
    }
    try {
      res.status(201).json(
        await createSchoolDocument(
          req.params.schoolId,
          {
            key: req.file.filename,
            name: req.file.originalname,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size,
          },
          req.auth.userId,
        ),
      );
    } catch (error) {
      await unlink(req.file.path).catch(() => undefined);
      throw error;
    }
  }),
);

schoolsRouter.get(
  '/:schoolId/documents/:documentId/file',
  ...schoolDocumentGuards,
  asyncHandler(async (req, res) => {
    const { key, name } = await getSchoolDocumentFile(
      req.params.schoolId,
      req.params.documentId,
    );
    if (!ATTACHMENT_KEY_PATTERN.test(key)) throw badRequest('مفتاح الملف غير صالح');
    const safeName = path.basename(name).replace(/[\r\n"]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny' });
  }),
);

schoolsRouter.delete(
  '/:schoolId/documents/:documentId',
  ...schoolDocumentGuards,
  requireActiveSchoolForWrite,
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const document = await deleteSchoolDocument(
      req.params.schoolId,
      req.params.documentId,
      req.auth.userId,
    );
    await unlink(path.join(mediaDirPath, document.fileKey)).catch(() => undefined);
    res.json({ id: document.id });
  }),
);

schoolsRouter.get(
  '/:schoolId/notes',
  requireAuth,
  requireSchoolManagerParamAccess,
  requireSchoolManagerOrSchoolAdmin,
  validate(schoolPagingQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listSchoolInternalNotes(
        req.params.schoolId,
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
  }),
);

schoolsRouter.post(
  '/:schoolId/notes',
  requireAuth,
  requireSchoolManagerParamAccess,
  requireSchoolManagerOrSchoolAdmin,
  requireActiveSchoolForWrite,
  validate(createSchoolInternalNoteSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res
      .status(201)
      .json(await createSchoolInternalNote(req.params.schoolId, req.body, req.auth.userId));
  }),
);

schoolsRouter.get(
  '/:id',
  ...schoolManagerGuards,
  asyncHandler(async (req, res) => {
    res.json(await getSchool(req.params.id));
  }),
);
