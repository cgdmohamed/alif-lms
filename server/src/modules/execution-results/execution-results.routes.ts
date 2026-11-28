import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  executionResultsQuerySchema,
  prePostQuerySchema,
} from './execution-results.schemas.js';
import {
  comparePrePost,
  listExecutionResults,
} from './execution-results.service.js';

export const executionResultsRouter = Router();

executionResultsRouter.use(requireAuth);

executionResultsRouter.get(
  '/pre-post',
  validate(prePostQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await comparePrePost(req.query as never, req.auth));
  }),
);

executionResultsRouter.get(
  '/',
  validate(executionResultsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await listExecutionResults(req.query as never, req.auth));
  }),
);
