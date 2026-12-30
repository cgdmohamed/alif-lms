import type { Request, RequestHandler } from 'express';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../env.js';
import { requireCustomer } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { forbidden, unauthorized } from '../../utils/http-error.js';
import type { CustomerAuthContext } from '../../types/auth.js';
import { isIndividualsEnabled } from './individuals.constants.js';
import {
  changePasswordSchema,
  confirmEmailChangeSchema,
  requestEmailChangeSchema,
  updateAccountSchema,
  createLearnerProfileSchema,
  customerLoginSchema,
  customerRefreshSchema,
  customerSignupSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  selectLearnerProfileSchema,
  updateLearnerProfileSchema,
  verifyEmailSchema,
} from './individuals.schemas.js';
import {
  customerLogin,
  customerLogout,
  customerRefresh,
  customerSignup,
  forgotCustomerPassword,
  getCustomerMe,
  resendVerificationEmail,
  resetCustomerPassword,
  verifyCustomerEmail,
} from './customer-auth.service.js';
import { createLearnerProfile, listMyLearnerProfiles, updateLearnerProfile } from './learner-profile.service.js';
import { selectLearnerProfile } from './individual-auth.service.js';
import {
  changePassword,
  confirmEmailChange,
  getAccount,
  requestEmailChange,
  setDeletionRequest,
  updateAccount,
} from './account.service.js';

/** Kill switch (plan §12): one middleware gates the whole individuals channel. */
const individualsEnabledGuard: RequestHandler = (_req, _res, next) => {
  if (!isIndividualsEnabled()) {
    next(forbidden('الخدمة غير متاحة مؤقتاً'));
    return;
  }
  next();
};

/** Tighter than the global API limiter: these are brute-force surfaces. */
const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // The automated suite exercises these routes far beyond 30 requests; the
  // brute-force behavior itself is covered by the login-backoff tests.
  skip: () => env.NODE_ENV === 'test',
});

function customer(req: Request): CustomerAuthContext {
  if (!req.customer) throw unauthorized();
  return req.customer;
}

const storefrontAuthRouter = Router();
storefrontAuthRouter.use(authLimiter);

storefrontAuthRouter.post(
  '/signup',
  validate(customerSignupSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await customerSignup(req.body));
  }),
);

storefrontAuthRouter.post(
  '/login',
  validate(customerLoginSchema),
  asyncHandler(async (req, res) => {
    res.json(await customerLogin(req.body));
  }),
);

storefrontAuthRouter.post(
  '/refresh',
  validate(customerRefreshSchema),
  asyncHandler(async (req, res) => {
    res.json(await customerRefresh(req.body.refreshToken));
  }),
);

storefrontAuthRouter.post(
  '/logout',
  validate(customerRefreshSchema),
  asyncHandler(async (req, res) => {
    await customerLogout(req.body.refreshToken);
    res.status(204).send();
  }),
);

storefrontAuthRouter.post(
  '/verify-email',
  validate(verifyEmailSchema),
  asyncHandler(async (req, res) => {
    await verifyCustomerEmail(req.body);
    res.status(204).send();
  }),
);

storefrontAuthRouter.post(
  '/resend-verification',
  requireCustomer,
  asyncHandler(async (req, res) => {
    await resendVerificationEmail(customer(req).customerId);
    res.status(204).send();
  }),
);

storefrontAuthRouter.post(
  '/forgot-password',
  validate(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    res.json(await forgotCustomerPassword(req.body));
  }),
);

storefrontAuthRouter.post(
  '/reset-password',
  validate(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    await resetCustomerPassword(req.body);
    res.status(204).send();
  }),
);

storefrontAuthRouter.post(
  '/confirm-email-change',
  validate(confirmEmailChangeSchema),
  asyncHandler(async (req, res) => {
    res.json(await confirmEmailChange(req.body.token));
  }),
);

/**
 * Web buyer surface (the public `/individuals` section consumes these).
 * Commerce endpoints (catalog, orders) join in PR-3; admin endpoints in PR-6.
 */
export const storefrontRouter = Router();
storefrontRouter.use(individualsEnabledGuard);
storefrontRouter.use('/auth', storefrontAuthRouter);

storefrontRouter.get(
  '/me',
  requireCustomer,
  asyncHandler(async (req, res) => {
    res.json(await getCustomerMe(customer(req).customerId));
  }),
);

storefrontRouter.get(
  '/me/account',
  requireCustomer,
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getAccount(customer(req).customerId));
  }),
);

storefrontRouter.patch(
  '/me',
  requireCustomer,
  validate(updateAccountSchema),
  asyncHandler(async (req, res) => {
    await updateAccount(customer(req).customerId, req.body);
    res.status(204).send();
  }),
);

storefrontRouter.post(
  '/me/password',
  authLimiter,
  requireCustomer,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { customerId, sessionId } = customer(req);
    if (!sessionId) throw unauthorized();
    await changePassword(customerId, sessionId, req.body);
    res.status(204).send();
  }),
);

storefrontRouter.post(
  '/me/email-change',
  authLimiter,
  requireCustomer,
  validate(requestEmailChangeSchema),
  asyncHandler(async (req, res) => {
    await requestEmailChange(customer(req).customerId, req.body);
    res.status(204).send();
  }),
);

storefrontRouter.post(
  '/me/deletion-request',
  requireCustomer,
  asyncHandler(async (req, res) => {
    await setDeletionRequest(customer(req).customerId, true);
    res.status(204).send();
  }),
);

storefrontRouter.delete(
  '/me/deletion-request',
  requireCustomer,
  asyncHandler(async (req, res) => {
    await setDeletionRequest(customer(req).customerId, false);
    res.status(204).send();
  }),
);

storefrontRouter.get(
  '/me/learner-profiles',
  requireCustomer,
  asyncHandler(async (req, res) => {
    res.json(await listMyLearnerProfiles(customer(req).customerId));
  }),
);

storefrontRouter.post(
  '/me/learner-profiles',
  requireCustomer,
  validate(createLearnerProfileSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createLearnerProfile(customer(req).customerId, req.body));
  }),
);

storefrontRouter.patch(
  '/me/learner-profiles/:id',
  requireCustomer,
  validate(updateLearnerProfileSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateLearnerProfile(customer(req).customerId, req.params.id, req.body));
  }),
);

/**
 * Mobile individual auth: login returns the customer session plus the owned
 * profiles; select-profile mints the learner session (same SessionDto shape
 * as student login, plus scope/learnerProfileId).
 */
export const individualAuthRouter = Router();
individualAuthRouter.use(individualsEnabledGuard);
individualAuthRouter.use(authLimiter);

individualAuthRouter.post(
  '/login',
  validate(customerLoginSchema),
  asyncHandler(async (req, res) => {
    res.json(await customerLogin(req.body));
  }),
);

individualAuthRouter.post(
  '/select-profile',
  requireCustomer,
  validate(selectLearnerProfileSchema),
  asyncHandler(async (req, res) => {
    res.json(await selectLearnerProfile(customer(req).customerId, req.body));
  }),
);
