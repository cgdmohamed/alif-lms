import type { Request, RequestHandler } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireCustomer, requirePlatformPermission } from '../../middleware/auth.js';
import { withSystem } from '../../db.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import type { CustomerAuthContext } from '../../types/auth.js';
import { forbidden, unauthorized } from '../../utils/http-error.js';
import { isIndividualsEnabled } from '../individuals/individuals.constants.js';
import { getLessonPreview, getLessonPreviewVideoKey, getPurchasableCourse, listPurchasableCourses } from './catalog.service.js';
import { mediaDirPath } from '../library/video-upload.js';
import {
  adminGetOrder,
  adminListOrders,
  buildOrderInvoicePdf,
  cancelOrder,
  confirmOrderPayment,
  createDirectOrder,
  createManualOrder,
  createRenewalOrder,
  getMyOrder,
  listMyOrders,
  manualGrant,
  refundOrder,
  revokeOrderAccess,
} from './direct-orders.service.js';
import {
  adminGetCustomer360,
  adminListCustomerLearners,
  adminListCustomers,
  createCustomerOnboarded,
  importCustomersOnboarded,
  previewCustomerImport,
  resendActivation,
  approveCustomerManually,
  setActivationPassword,
  getActivationDetails,
} from '../individuals/onboarding.service.js';
import {
  adminOrdersQuerySchema,
  cancelOrderSchema,
  confirmPaymentSchema,
  createCustomerSchema,
  createDirectOrderSchema,
  createRenewalOrderSchema,
  importCustomersSchema,
  mappedCustomersSchema,
  manualGrantSchema,
  manualOrderSchema,
  refundOrderSchema,
  resendActivationSchema,
  revokeOrderSchema,
  setActivationPasswordSchema,
  activationDetailsSchema,
  type AdminOrdersQuery,
} from './commerce.schemas.js';

function customer(req: Request): CustomerAuthContext {
  if (!req.customer) throw unauthorized();
  return req.customer;
}

function staff(req: Request): { userId: string } {
  if (!req.auth) throw unauthorized();
  return { userId: req.auth.userId };
}

/** Kill switch gates the channel-facing surfaces; admin stays open (finance
 * must manage existing orders even while the channel is off). */
const individualsEnabledGuard: RequestHandler = (_req, _res, next) => {
  if (!isIndividualsEnabled()) {
    next(forbidden('الخدمة غير متاحة مؤقتاً'));
    return;
  }
  next();
};

// Public storefront catalog (no auth; safe DTO only).
const catalogRouter = Router();
catalogRouter.use(individualsEnabledGuard);
catalogRouter.get(
  '/courses',
  asyncHandler(async (_req, res) => {
    res.json(await listPurchasableCourses());
  }),
);
catalogRouter.get(
  '/courses/:slugOrId',
  asyncHandler(async (req, res) => {
    res.json(await getPurchasableCourse(req.params.slugOrId));
  }),
);

// Customer orders (buyer session; ownership enforced in the services).
const customerOrdersRouter = Router();
customerOrdersRouter.use(individualsEnabledGuard, requireCustomer);
const requireVerifiedEmail = asyncHandler(async (req, _res, next) => {
  const row = await withSystem((tx) =>
    tx.directCustomer.findUnique({
      where: { id: customer(req).customerId },
      select: { emailVerifiedAt: true },
    }),
  );
  if (!row?.emailVerifiedAt) throw forbidden('يجب تأكيد البريد الإلكتروني قبل إنشاء طلب');
  next();
});
customerOrdersRouter.post(
  '/',
  requireVerifiedEmail,
  validate(createDirectOrderSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createDirectOrder(customer(req).customerId, req.body));
  }),
);
customerOrdersRouter.post(
  '/renewal',
  requireVerifiedEmail,
  validate(createRenewalOrderSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createRenewalOrder(customer(req).customerId, req.body));
  }),
);
customerOrdersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Number(req.query.page ?? 1);
    const pageSize = Math.min(Number(req.query.pageSize ?? 20), 100);
    res.json(await listMyOrders(customer(req).customerId, page, pageSize));
  }),
);
customerOrdersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json(await getMyOrder(customer(req).customerId, req.params.id));
  }),
);
customerOrdersRouter.get(
  '/:id/invoice.pdf',
  asyncHandler(async (req, res) => {
    const order = await getMyOrder(customer(req).customerId, req.params.id);
    const { buffer, filename } = await buildOrderInvoicePdf(order.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }),
);

// Admin: reads need INDIVIDUALS_READ, every mutation needs INDIVIDUALS_MANAGE.
const adminRouter = Router();
adminRouter.use(requireAuth);
adminRouter.get(
  '/orders',
  requirePlatformPermission('INDIVIDUALS_READ'),
  validate(adminOrdersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as AdminOrdersQuery;
    res.json(await adminListOrders(query));
  }),
);
adminRouter.get(
  '/orders/:id',
  requirePlatformPermission('INDIVIDUALS_READ'),
  asyncHandler(async (req, res) => {
    res.json(await adminGetOrder(req.params.id));
  }),
);
adminRouter.get(
  '/orders/:id/invoice.pdf',
  requirePlatformPermission('INDIVIDUALS_READ'),
  asyncHandler(async (req, res) => {
    const { buffer, filename } = await buildOrderInvoicePdf(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }),
);
adminRouter.post(
  '/orders/manual',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(manualOrderSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createManualOrder(staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/orders/:id/confirm-payment',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(confirmPaymentSchema),
  asyncHandler(async (req, res) => {
    res.json(await confirmOrderPayment(req.params.id, staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/orders/:id/cancel',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(cancelOrderSchema),
  asyncHandler(async (req, res) => {
    res.json(await cancelOrder(req.params.id, staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/orders/:id/refund',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(refundOrderSchema),
  asyncHandler(async (req, res) => {
    res.json(await refundOrder(req.params.id, staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/orders/:id/revoke-access',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(revokeOrderSchema),
  asyncHandler(async (req, res) => {
    res.json(await revokeOrderAccess(req.params.id, staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/entitlements/manual-grant',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(manualGrantSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await manualGrant(staff(req).userId, req.body));
  }),
);

// Staff-assisted onboarding (plan v3.2 extension, PR-9).
adminRouter.get(
  '/onboarding/customers',
  requirePlatformPermission('INDIVIDUALS_READ'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20) || 20));
    res.json(await adminListCustomers(page, pageSize));
  }),
);
adminRouter.post(
  '/onboarding/create-customer',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(createCustomerSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createCustomerOnboarded(staff(req).userId, req.body));
  }),
);
adminRouter.post(
  '/onboarding/import-customers/preview',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(mappedCustomersSchema),
  asyncHandler(async (req, res) => {
    res.json(await previewCustomerImport(req.body));
  }),
);
const previewParams = z.object({ courseId: z.string().uuid(), lessonId: z.string().uuid() });
catalogRouter.get(
  '/courses/:courseId/lessons/:lessonId/preview',
  validate(previewParams, 'params'),
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getLessonPreview(req.params.courseId, req.params.lessonId));
  }),
);
catalogRouter.get(
  '/courses/:courseId/lessons/:lessonId/preview/video',
  validate(previewParams, 'params'),
  asyncHandler(async (req, res) => {
    const key = await getLessonPreviewVideoKey(req.params.courseId, req.params.lessonId);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny', cacheControl: false });
  }),
);
adminRouter.post(
  '/onboarding/import-customers',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(importCustomersSchema),
  asyncHandler(async (req, res) => {
    res.json(await importCustomersOnboarded(staff(req).userId, req.body));
  }),
);
adminRouter.get(
  '/onboarding/customers/:customerId/360',
  requirePlatformPermission('INDIVIDUALS_READ'),
  asyncHandler(async (req, res) => {
    res.json(await adminGetCustomer360(req.params.customerId));
  }),
);
adminRouter.get(
  '/onboarding/customers/:customerId/learners',
  requirePlatformPermission('INDIVIDUALS_READ'),
  asyncHandler(async (req, res) => {
    res.json(await adminListCustomerLearners(req.params.customerId));
  }),
);
adminRouter.post(
  '/onboarding/resend-activation',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(resendActivationSchema),
  asyncHandler(async (req, res) => {
    await resendActivation(staff(req).userId, req.body.customerId);
    res.status(204).send();
  }),
);

adminRouter.post(
  '/onboarding/approve-customer',
  requirePlatformPermission('INDIVIDUALS_MANAGE'),
  validate(resendActivationSchema),
  asyncHandler(async (req, res) => {
    await approveCustomerManually(staff(req).userId, req.body.customerId);
    res.status(204).send();
  }),
);

export const commerceRouter = Router();
// Public activation endpoint: the buyer sets their password through the emailed
// link. No staff auth — the hashed single-use token is the authorization.
commerceRouter.post(
  '/onboarding/activate',
  individualsEnabledGuard,
  validate(setActivationPasswordSchema),
  asyncHandler(async (req, res) => {
    await setActivationPassword(req.body);
    res.status(204).send();
  }),
);
// POST keeps the token out of URLs and request logs.
commerceRouter.post(
  '/onboarding/activation-details',
  individualsEnabledGuard,
  validate(activationDetailsSchema),
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getActivationDetails(req.body.token));
  }),
);
commerceRouter.use('/catalog', catalogRouter);
commerceRouter.use('/orders', customerOrdersRouter);
commerceRouter.use('/admin', adminRouter);
