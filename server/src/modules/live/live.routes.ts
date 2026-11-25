import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { env } from '../../env.js';
import { unauthorized } from '../../utils/http-error.js';
import { callbackUrlFor } from './recording-control.routes.js';
import { autoStartRecording, autoStopRecording } from './recording-control.service.js';
import {
  askQuestionSchema,
  createLiveSessionSchema,
  listLiveSessionsSchema,
  listQuestionsSchema,
  moderateQuestionSchema,
  recordingCallbackSchema,
  removeParticipantSchema,
} from './live.schemas.js';
import {
  askQuestion,
  clearHand,
  listHands,
  listQuestions,
  moderateQuestion,
  removeParticipant,
  sessionSummary,
  setHandRaised,
} from './live-interaction.service.js';
import {
  createSession,
  getPlaybackSource,
  getSession,
  handleRecordingCallback,
  issueRtcToken,
  leaveLiveParticipant,
  listPlatformInstructors,
  listSessions,
  setSessionStatus,
  toPublicLiveSession,
} from './live.service.js';

export const liveRouter = Router();

// Agora Console may GET the callback URL during webhook validation before it sends
// signed test events. Answer without auth or event processing; real callbacks are POSTs.
liveRouter.get('/recordings/callback', (_req, res) => {
  res.json({ status: 'ok' });
});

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

/** Any participant can stamp their leave time; repeating the call is harmless. */
liveRouter.post(
  '/sessions/:id/attendance/leave',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await leaveLiveParticipant(req.params.id, req.auth));
  }),
);

/** Alias matching the Agora join/leave naming; the original path stays for existing clients. */
liveRouter.post(
  '/sessions/:id/leave',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await leaveLiveParticipant(req.params.id, req.auth));
  }),
);

// ------------------------ Classroom interaction -----------------------------

liveRouter.post(
  '/sessions/:id/questions',
  validate(askQuestionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await askQuestion(req.params.id, req.auth, req.body));
  }),
);

liveRouter.get(
  '/sessions/:id/questions',
  validate(listQuestionsSchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const filters = req.query as unknown as { after?: Date; limit: number };
    res.json(await listQuestions(req.params.id, req.auth, filters));
  }),
);

liveRouter.patch(
  '/sessions/:id/questions/:questionId',
  validate(moderateQuestionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(
      await moderateQuestion(req.params.id, req.params.questionId, req.auth, req.body),
    );
  }),
);

liveRouter.post(
  '/sessions/:id/hands',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await setHandRaised(req.params.id, req.auth, true));
  }),
);

liveRouter.delete(
  '/sessions/:id/hands',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await setHandRaised(req.params.id, req.auth, false));
  }),
);

liveRouter.get(
  '/sessions/:id/hands',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await listHands(req.params.id, req.auth));
  }),
);

liveRouter.delete(
  '/sessions/:id/hands/:userId',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await clearHand(req.params.id, req.params.userId, req.auth));
  }),
);

liveRouter.post(
  '/sessions/:id/participants/:userId/remove',
  validate(removeParticipantSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await removeParticipant(req.params.id, req.params.userId, req.auth, req.body));
  }),
);

liveRouter.get(
  '/sessions/:id/summary',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await sessionSummary(req.params.id, req.auth));
  }),
);
