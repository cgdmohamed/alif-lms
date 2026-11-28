import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { badRequest, unauthorized } from '../../utils/http-error.js';
import { autoStartRecording, autoStopRecording } from './recording-control.service.js';
import { handleLiveKitWebhook } from './livekit-webhook.service.js';
import {
  closeLiveActivity,
  getCurrentLiveActivity,
  launchLiveActivity,
  listLiveActivityLessons,
} from './live-activity.service.js';
import {
  askQuestionSchema,
  bulkCreateLiveSessionsSchema,
  cancelLiveSessionSchema,
  createLiveSessionSchema,
  launchLiveActivitySchema,
  listLiveSessionsSchema,
  listQuestionsSchema,
  moderateQuestionSchema,
  removeParticipantSchema,
  tokenRequestSchema,
  updateLiveSessionSchema,
} from './live.schemas.js';
import {
  askQuestion,
  clearHand,
  listHands,
  listAttendance,
  listQuestions,
  moderateQuestion,
  removeParticipant,
  sessionSummary,
  setHandRaised,
} from './live-interaction.service.js';
import {
  assertCanManage,
  cancelSession,
  createSession,
  createSessionsBulk,
  getPlaybackSource,
  getSession,
  issueRtcToken,
  leaveLiveParticipant,
  listPlatformInstructors,
  listSessions,
  setSessionStatus,
  toPublicLiveSession,
  updateSession,
} from './live.service.js';

export const liveRouter = Router();

/**
 * LiveKit posts signed webhooks with the raw `application/webhook+json` body.
 * The signature covers the exact bytes, so re-serializing req.body is not safe.
 */
liveRouter.post(
  '/recordings/webhook',
  asyncHandler(async (req, res) => {
    if (!req.rawBody) throw badRequest('Raw webhook body is required');
    const authorization =
      req.get('authorization') ?? req.get('authorize') ?? req.header('authorization');
    res.json(
      await handleLiveKitWebhook(req.rawBody.toString('utf8'), authorization),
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

/** Per-row results are returned with committed:false when the whole batch rolls back. */
liveRouter.post(
  '/sessions/bulk',
  validate(bulkCreateLiveSessionsSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await createSessionsBulk(req.body, req.auth));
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
      courseRunId?: string;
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

liveRouter.patch(
  '/sessions/:id',
  validate(updateLiveSessionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(toPublicLiveSession(await updateSession(req.params.id, req.body, req.auth)));
  }),
);

liveRouter.post(
  '/sessions/:id/cancel',
  validate(cancelLiveSessionSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(toPublicLiveSession(await cancelSession(req.params.id, req.body, req.auth)));
  }),
);

/** Authorized playback URL for the web player; never exposes tokens or internal keys. */
liveRouter.get(
  '/sessions/:id/playback',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.json(await getPlaybackSource(req.params.id, req.auth, refresh));
  }),
);

liveRouter.post(
  '/sessions/:id/start',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const session = await setSessionStatus(req.params.id, 'LIVE', req.auth);
    // Recording starts only after the status change is committed. Egress failures
    // are reported in the response but never fail the session start.
    const recording = await autoStartRecording(session.id);
    res.json(toPublicLiveSession({ ...session, recording }));
  }),
);

liveRouter.post(
  '/sessions/:id/end',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const session = await setSessionStatus(req.params.id, 'ENDED', req.auth);
    // Stop the active Egress so its completion webhook attaches the recording
    // lesson. Ending a session never fails because of Egress.
    const recording = await autoStopRecording(session.id);
    res.json(toPublicLiveSession({ ...session, recording }));
  }),
);

liveRouter.post(
  '/sessions/:id/token',
  validate(tokenRequestSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await issueRtcToken(req.params.id, req.auth, req.body.deviceId));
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

/** Backward-compatible alias for older clients; the original path stays too. */
liveRouter.post(
  '/sessions/:id/leave',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await leaveLiveParticipant(req.params.id, req.auth));
  }),
);

// ------------------------ Live activities -----------------------------------

/** Host-only picker of defined activities belonging to this session's course. */
liveRouter.get(
  '/sessions/:id/activities/lessons',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const session = await getSession(req.params.id, req.auth);
    assertCanManage(req.auth, session);
    res.json(await listLiveActivityLessons(session));
  }),
);

/** Host launches (or replaces) the current activity; learners receive a /ws event. */
liveRouter.post(
  '/sessions/:id/activities',
  validate(launchLiveActivitySchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.status(201).json(await launchLiveActivity(req.params.id, req.body, req.auth));
  }),
);

liveRouter.get(
  '/sessions/:id/activities/current',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await getCurrentLiveActivity(req.params.id, req.auth));
  }),
);

liveRouter.delete(
  '/sessions/:id/activities/current',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await closeLiveActivity(req.params.id, req.auth));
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
  '/sessions/:id/attendance',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await listAttendance(req.params.id, req.auth));
  }),
);

liveRouter.get(
  '/sessions/:id/summary',
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await sessionSummary(req.params.id, req.auth));
  }),
);
