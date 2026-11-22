import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import { queryRecording, startRecording, stopRecording } from './recording-control.service.js';

export const recordingControlRouter = Router();

const sessionParamsSchema = z.object({ id: z.string().uuid() });

/** Derives the existing webhook URL from the incoming request; no extra env var needed. */
function callbackUrlFor(req: Request): string | undefined {
  const host = req.get('host');
  if (!host || !/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host)) return undefined;
  return `${req.protocol}://${host}${req.baseUrl}/recordings/callback`;
}

recordingControlRouter.use(requireAuth);

recordingControlRouter.post(
  '/sessions/:id/recording/start',
  validate(sessionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(
      await startRecording(req.params.id, req.auth, { callbackUrl: callbackUrlFor(req) }),
    );
  }),
);

recordingControlRouter.post(
  '/sessions/:id/recording/stop',
  validate(sessionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await stopRecording(req.params.id, req.auth));
  }),
);

recordingControlRouter.get(
  '/sessions/:id/recording/status',
  validate(sessionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await queryRecording(req.params.id, req.auth));
  }),
);
