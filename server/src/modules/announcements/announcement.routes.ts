import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import {
  announcementIdSchema,
  announcementListQuerySchema,
  announcementAudienceSchema,
  createAnnouncementSchema,
  updateAnnouncementSchema,
  type AnnouncementAudienceInput,
  type AnnouncementListQuery,
  type CreateAnnouncementInput,
} from './announcement.schemas.js';
import {
  announcementScope,
  cancelAnnouncement,
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncement,
  getAnnouncementMessage,
  listAnnouncements,
  previewAnnouncement,
  updateAnnouncement,
} from './announcement.service.js';

export const announcementsRouter = Router();

const requireAnnouncementActor: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  try {
    announcementScope(req.auth);
    next();
  } catch (error) {
    next(error);
  }
};

// Recipient view runs before the owner/admin management gate: any authenticated
// user with a notification receipt may read the full message.
announcementsRouter.get(
  '/:id/message',
  requireAuth,
  validate(announcementIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await getAnnouncementMessage(req.auth, req.params.id));
  }),
);

announcementsRouter.use(requireAuth, requireAnnouncementActor);

announcementsRouter.post(
  '/preview',
  validate(announcementAudienceSchema),
  asyncHandler(async (req, res) => {
    res.json(await previewAnnouncement(req.auth, req.body as AnnouncementAudienceInput));
  }),
);

announcementsRouter.post(
  '/',
  validate(createAnnouncementSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res
      .status(201)
      .json(await createAnnouncement(req.auth, req.body as CreateAnnouncementInput));
  }),
);

announcementsRouter.get(
  '/',
  validate(announcementListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { schoolId, status, page, pageSize } = req.query as unknown as AnnouncementListQuery;
    res.json(await listAnnouncements(req.auth, { schoolId, status }, { page, pageSize }));
  }),
);

announcementsRouter.get(
  '/:id',
  validate(announcementIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await getAnnouncement(req.auth, req.params.id));
  }),
);

announcementsRouter.patch(
  '/:id',
  validate(announcementIdSchema, 'params'),
  validate(updateAnnouncementSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(
      await updateAnnouncement(req.auth, req.params.id, req.body as CreateAnnouncementInput),
    );
  }),
);

announcementsRouter.post(
  '/:id/cancel',
  validate(announcementIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await cancelAnnouncement(req.auth, req.params.id));
  }),
);

announcementsRouter.delete(
  '/:id',
  validate(announcementIdSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    await deleteAnnouncement(req.auth, req.params.id);
    res.status(204).end();
  }),
);
