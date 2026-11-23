import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { env } from '../../env.js';
import { unauthorized } from '../../utils/http-error.js';
import { callbackUrlFor } from './recording-control.routes.js';
import { autoStartRecording, autoStopRecording } from './recording-control.service.js';
import {
  createLiveSessionSchema,
  listLiveSessionsSchema,
  recordingCallbackSchema,
} from './live.schemas.js';
import {
  createSession,
  getPlaybackSource,
  getSession,
  handleRecordingCallback,
  issueRtcToken,
  leaveLiveAttendance,
  listPlatformInstructors,
  listSessions,
  setSessionStatus,
  toPublicLiveSession,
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
    res.status(201).json(toPublicLiveSession(await createSession(req.body, req.auth)));
  }),
);

liveRouter.get(
  '/sessions',
  validate(listLiveSessionsSchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const filters = req.query as unknown as {
      schoolId?: string;
      courseId?: string;
      status?: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
      page: number;
      pageSize: number;
    };
    res.json(await listSessions(filters, req.auth));
  }),
);

liveRouter.get(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(toPublicLiveSession(await getSession(req.params.id, req.auth)));
  }),
);

/** Authorized playback URL for the web player; never exposes Agora credentials. */
liveRouter.get(
  '/sessions/:id/playback',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await getPlaybackSource(req.params.id, req.auth));
  }),
);

liveRouter.post(
  '/sessions/:id/start',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const session = await setSessionStatus(req.params.id, 'LIVE', req.auth);
    // Recording starts only after the status change is committed. Agora failures
    // are reported in the response but never fail the session start.
    const recording = await autoStartRecording(
      session.id,
      callbackUrlFor(req, env.AGORA_RECORDING_CALLBACK_URL),
    );
    res.json(toPublicLiveSession({ ...session, recording }));
  }),
);

liveRouter.post(
  '/sessions/:id/end',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const session = await setSessionStatus(req.params.id, 'ENDED', req.auth);
    // Stop the active recording so Agora emits file_list and the existing webhook
    // attaches the LIVE_RECORDING lesson. Ending a session never fails because of Agora.
    const recording = await autoStopRecording(session.id);
    res.json(toPublicLiveSession({ ...session, recording }));
  }),
);

liveRouter.post(
  '/sessions/:id/token',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await issueRtcToken(req.params.id, req.auth));
  }),
);

/** Students call this when leaving the room; staff calls are harmless no-ops. */
liveRouter.post(
  '/sessions/:id/attendance/leave',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await leaveLiveAttendance(req.params.id, req.auth));
  }),
);
