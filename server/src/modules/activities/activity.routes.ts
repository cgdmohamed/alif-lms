import { Router } from 'express';
import { dbContext, requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { activityDefinitionSchema, activitySubmitSchema } from './activity.schemas.js';
import {
  getActivityDefinition,
  saveActivityDefinition,
  submitActivity,
} from './activity.service.js';

export const activitiesRouter = Router();

activitiesRouter.use(requireAuth);

/** Private authoring route: config and answer spec are validated as one pair. */
activitiesRouter.put(
  '/lessons/:id/definition',
  requirePlatformOwner,
  validate(activityDefinitionSchema),
  asyncHandler(async (req, res) => {
    res.json(await saveActivityDefinition(req.params.id, req.body));
  }),
);

activitiesRouter.get(
  '/lessons/:id/definition',
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    res.json(await getActivityDefinition(req.params.id));
  }),
);

/** Learner route: the response contains outcomes only, never the answer spec. */
activitiesRouter.post(
  '/lessons/:id/submit',
  validate(activitySubmitSchema),
  asyncHandler(async (req, res) => {
    res.json(await submitActivity(req.params.id, req.body, dbContext(req)));
  }),
);
