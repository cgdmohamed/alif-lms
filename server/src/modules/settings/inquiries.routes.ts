import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { withSystem } from '../../db.js';
import { requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import { notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';

const inquiryInput = z.object({
  audience: z.enum(['INDIVIDUAL', 'SCHOOL']),
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  phone: z.string().trim().max(40).optional().default(''),
  organization: z.string().trim().max(160).optional().default(''),
  message: z.string().trim().min(10).max(3000),
  /** Honeypot field: real visitors never fill it. */
  website: z.string().max(200).optional().default(''),
});
const statusInput = z.object({ status: z.enum(['NEW', 'REVIEWED', 'CLOSED']) });
const queryInput = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
const idInput = z.object({ id: z.uuid() });

export const inquiriesRouter = Router();

inquiriesRouter.post(
  '/',
  rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false }),
  validate(inquiryInput),
  asyncHandler(async (req, res) => {
    const input = req.body as z.infer<typeof inquiryInput>;
    // Do not store bots' honeypot payloads or disclose the detection.
    if (input.website) {
      res.status(202).json({ received: true });
      return;
    }
    await withSystem((tx) => tx.marketingInquiry.create({
      data: {
        audience: input.audience,
        name: input.name,
        email: input.email,
        phone: input.phone || null,
        organization: input.organization || null,
        message: input.message,
      },
    }));
    res.status(201).json({ received: true });
  }),
);

inquiriesRouter.get(
  '/',
  requireAuth,
  requirePlatformOwner,
  validate(queryInput, 'query'),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.query as unknown as z.infer<typeof queryInput>;
    const result = await withSystem(async (tx) => {
      const [items, total] = await Promise.all([
        tx.marketingInquiry.findMany({
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        tx.marketingInquiry.count(),
      ]);
      return { items, total, page, pageSize };
    });
    res.json(result);
  }),
);

inquiriesRouter.patch(
  '/:id',
  requireAuth,
  requirePlatformOwner,
  validate(idInput, 'params'),
  validate(statusInput),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status } = req.body as z.infer<typeof statusInput>;
    const result = await withSystem(async (tx) => {
      const existing = await tx.marketingInquiry.findUnique({ where: { id } });
      if (!existing) throw notFound('طلب التواصل غير موجود');
      const updated = await tx.marketingInquiry.update({ where: { id }, data: { status } });
      await writeAudit(tx, {
        actorId: req.auth!.userId,
        action: 'MARKETING_INQUIRY_STATUS_UPDATED',
        targetType: 'MarketingInquiry',
        targetId: id,
        metadata: { from: existing.status, to: status },
      });
      return updated;
    });
    res.json(result);
  }),
);
