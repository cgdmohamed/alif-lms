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
          message: 'لكل مقعد: اختر ملف تعلّم موجوداً أو اكتب اسم طالب جديد',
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

/** Staff-recorded order for an existing customer in one of four modes. */
export const manualOrderSchema = z.object({
  mode: z.enum(['DRAFT', 'PENDING_PAYMENT', 'PAID', 'GIFT']),
  customerId: z.string().uuid(),
  courseId: z.string().uuid(),
  seats: z
    .array(z.object({ learnerProfileId: z.string().uuid() }))
    .min(1, 'مقعد واحد على الأقل')
    .max(10, 'لا يمكن بيع أكثر من 10 مقاعد في الطلب'),
  /** Gift access duration; defaults to the course's directPeriodMonths. */
  periodMonths: z.number().int().min(1).max(36).optional(),
  paymentNote: z.string().trim().max(500).optional(),
  receiptRef: z.string().trim().max(120).optional(),
});

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().email(),
  phone: z.string().trim().max(30).optional(),
  learners: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(80),
        grade: z.string().trim().max(50).optional(),
      }),
    )
    .min(1, 'أضف طالباً واحداً على الأقل')
    .max(10),
  /// Optional: create a pending cash order for specific seats.
  order: z
    .object({
      courseId: z.string().uuid(),
      seats: z
        .array(z.object({ learnerIndex: z.number().int().min(0).max(9) }))
        .min(1)
        .max(10),
    })
    .optional(),
  /// Optional: grant free access (MANUAL entitlements, no order row).
  grants: z
    .array(
      z.object({
        courseId: z.string().uuid(),
        learnerIndex: z.number().int().min(0).max(9),
        periodMonths: z.number().int().min(1).max(36),
      }),
    )
    .max(10)
    .optional(),
});

export const mappedCustomersSchema = z.object({
    rows: z.array(z.object({
      line: z.number().int().positive(),
      name: z.string().trim(),
      email: z.string().trim(),
      learnerName: z.string().trim(),
      grade: z.string().trim(),
      courseId: z.string().trim(),
      periodMonths: z.string().trim(),
    })).min(1),
});

export const importCustomersSchema = z.union([
  z.object({ csv: z.string().min(1) }),
  mappedCustomersSchema,
]);

export const activationDetailsSchema = z.object({
  token: z.string().min(16),
});

/** National mobile format per dial code. Keep in step with the web `PhoneField`. */
const PHONE_RULES: Record<string, RegExp> = {
  '+966': /^5\d{8}$/,
  '+971': /^5\d{8}$/,
  '+965': /^[4569]\d{7}$/,
  '+974': /^[3567]\d{7}$/,
  '+973': /^[36]\d{7}$/,
  '+968': /^[79]\d{7}$/,
  '+962': /^7\d{8}$/,
  '+20': /^1\d{9}$/,
};

/** International format, stored without spaces or dashes. */
const activationPhone = z
  .string()
  .max(30)
  .transform((value) => value.replace(/[\s-]/g, ''))
  .refine(
    (value) => Object.entries(PHONE_RULES).some(([dial, rule]) => value.startsWith(dial) && rule.test(value.slice(dial.length))),
    { message: 'رقم الجوال غير صحيح لرمز الدولة' },
  );

export const setActivationPasswordSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8).max(72),
  name: z.string().trim().min(2).max(100).optional(),
  phone: activationPhone.optional(),
  learners: z.array(z.object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    grade: z.string().trim().min(1).max(50),
  })).max(10).optional(),
});

export const resendActivationSchema = z.object({
  customerId: z.string().uuid(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type ImportCustomersInput = z.infer<typeof importCustomersSchema>;
export type SetActivationPasswordInput = z.infer<typeof setActivationPasswordSchema>;
export type ResendActivationInput = z.infer<typeof resendActivationSchema>;

export const adminOrdersQuerySchema = z.object({
  status: z.enum(['DRAFT', 'PENDING_PAYMENT', 'PAID', 'CANCELLED', 'REFUNDED', 'REVOKED']).optional(),
  kind: z.enum(['PURCHASE', 'RENEWAL', 'GIFT']).optional(),
  courseId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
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
export type ManualOrderInput = z.infer<typeof manualOrderSchema>;
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
