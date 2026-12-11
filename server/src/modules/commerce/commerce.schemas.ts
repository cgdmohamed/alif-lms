import { z } from 'zod';

export const createDirectOrderSchema = z.object({
  courseId: z.string().uuid(),
  seats: z
    .array(
      z
        .object({
          learnerProfileId: z.string().uuid().optional(),
          name: z.string().trim().min(2).max(80).optional(),
          grade: z.string().trim().max(50).optional(),
        })
        .refine((seat) => Boolean(seat.learnerProfileId) !== Boolean(seat.name), {
          message: 'لكل مقعد: اختر ملف تعلّم موجوداً أو اكتب اسم متعلّم جديد',
        }),
    )
    .min(1, 'مقعد واحد على الأقل')
    .max(10, 'لا يمكن شراء أكثر من 10 مقاعد في الطلب'),
});

/** Renewals extend existing learner profiles; new names are not accepted. */
export const createRenewalOrderSchema = z.object({
  courseId: z.string().uuid(),
  seats: z
    .array(z.object({ learnerProfileId: z.string().uuid() }))
    .min(1)
    .max(10),
});

export const confirmPaymentSchema = z.object({
  paymentNote: z.string().trim().max(500).optional(),
  receiptRef: z.string().trim().max(120).optional(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const refundOrderSchema = z.object({
  refundReason: z.string().trim().min(2).max(500),
  refundAmountHalalas: z.number().int().min(0).optional(),
});

export const revokeOrderSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export const manualGrantSchema = z.object({
  learnerProfileId: z.string().uuid(),
  courseId: z.string().uuid(),
  periodMonths: z.number().int().min(1).max(36),
  note: z.string().trim().max(500).optional(),
});

export const adminOrdersQuerySchema = z.object({
  status: z.string().optional(),
  courseId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateDirectOrderInput = z.infer<typeof createDirectOrderSchema>;
export type CreateRenewalOrderInput = z.infer<typeof createRenewalOrderSchema>;
export type ConfirmPaymentInput = z.infer<typeof confirmPaymentSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
export type RefundOrderInput = z.infer<typeof refundOrderSchema>;
export type RevokeOrderInput = z.infer<typeof revokeOrderSchema>;
export type ManualGrantInput = z.infer<typeof manualGrantSchema>;
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
