import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { unauthorized } from '../../utils/http-error.js';
import { searchQuerySchema } from './search.schemas.js';
import { search } from './search.service.js';

export const searchRouter = Router();

searchRouter.use(requireAuth);

searchRouter.get(
  '/',
  validate(searchQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    if (!req.auth) throw unauthorized();
    const { q } = req.query as unknown as { q: string };
    res.json(await search(q, req.auth));
  }),
);
