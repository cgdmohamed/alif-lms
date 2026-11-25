import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import { queryRecording, startRecording, stopRecording } from './recording-control.service.js';

export const recordingControlRouter = Router();

const sessionParamsSchema = z.object({ id: z.string().uuid() });

recordingControlRouter.use(requireAuth);

recordingControlRouter.post(
  '/sessions/:id/recording/start',
  validate(sessionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    res.json(await startRecording(req.params.id, req.auth));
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
