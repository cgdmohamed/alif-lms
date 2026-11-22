import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import {
  createLiveSessionSchema,
  listLiveSessionsSchema,
  recordingCallbackSchema,
} from './live.schemas.js';
import {
  createSession,
  getSession,
  handleRecordingCallback,
  issueRtcToken,
  listPlatformInstructors,
  listSessions,
  setSessionStatus,
} from './live.service.js';

export const liveRouter = Router();

// Agora calls this endpoint without a JWT; authenticity comes from the HMAC signature.
liveRouter.post(
  '/recordings/callback',
  validate(recordingCallbackSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await handleRecordingCallback({
        body: req.body,
        headers: req.headers,
        rawBody: req.rawBody,
      }),
    );
  }),
);

liveRouter.use(requireAuth);

/** Trainer options for the conditional picker (school trainers come from /schools/:id/members). */
liveRouter.get(
  '/instructors',
  asyncHandler(async (_req, res) => {
    res.json(await listPlatformInstructors());
  }),
);

liveRouter.post(
  '/sessions',
  validate(createLiveSessionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.status(201).json(await createSession(req.body, req.auth));
  }),
);

liveRouter.get(
  '/sessions',
  validate(listLiveSessionsSchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const filters = req.query as {
      schoolId?: string;
      courseId?: string;
      status?: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
    };
    res.json(await listSessions(filters, req.auth));
  }),
);

liveRouter.get(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await getSession(req.params.id, req.auth));
  }),
);

liveRouter.post(
  '/sessions/:id/start',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await setSessionStatus(req.params.id, 'LIVE', req.auth));
  }),
);

liveRouter.post(
  '/sessions/:id/end',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await setSessionStatus(req.params.id, 'ENDED', req.auth));
  }),
);

liveRouter.post(
  '/sessions/:id/token',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await issueRtcToken(req.params.id, req.auth));
  }),
);
