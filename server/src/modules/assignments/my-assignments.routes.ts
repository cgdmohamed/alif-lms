import { Router } from 'express';
import { dbContext, requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { listMyAssignments } from './my-assignments.service.js';

export const myAssignmentsRouter = Router();

myAssignmentsRouter.use(requireAuth);

myAssignmentsRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    res.json(await listMyAssignments(dbContext(req)));
  }),
);
