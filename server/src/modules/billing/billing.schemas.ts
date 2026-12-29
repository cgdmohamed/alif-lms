import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const offerItemSchema = z.object({
  courseId: z.string().uuid(),
  seats: z.number().int().positive(),
  periodMonths: z.number().int().positive(),
  unitPriceHalalas: z.number().int().nonnegative(),
});

const discountFields = {
  discountHalalas: z.number().int().nonnegative().optional(),
  discountBasisPoints: z.number().int().min(0).max(10_000).optional(),
  discountReason: z.string().max(500).optional(),
};

export const createOfferSchema = z
  .object({
    schoolId: z.string().uuid(),
    validUntil: z.coerce.date().optional(),
    items: z.array(offerItemSchema).min(1),
    ...discountFields,
  })
  .refine(
    (value) => !(value.discountHalalas !== undefined && value.discountBasisPoints !== undefined),
    { message: 'استخدم خصماً بمبلغ أو بنسبة، لا كليهما معاً' },
  );

export const issueInvoiceSchema = z.object({
  offerId: z.string().uuid(),
  status: z.enum(['DRAFT', 'AWAITING_TRANSFER']).default('AWAITING_TRANSFER'),
});

export const recordInstallmentSchema = z.object({
  amountHalalas: z.number().int().positive(),
  bankReference: z.string().max(120).optional(),
  receivedAt: z.coerce.date().default(() => new Date()),
  note: z.string().max(500).optional(),
  dueAt: z.coerce.date().optional(),
  evidenceDocumentId: z.string().uuid().optional(),
});

export const voidInvoiceSchema = z.object({
  reason: z.string().min(1).max(500),
});

export const rejectInstallmentSchema = z.object({
  reason: z.string().min(1).max(500),
});

export const schoolFilterSchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
});

const grantExpirySchema = z.iso.datetime().transform((value) => new Date(value));

export const complimentaryGrantSchema = z.object({
  schoolId: z.string().uuid(),
  courseId: z.string().uuid(),
  seats: z.number().int().positive().max(2_147_483_647),
  expiresAt: grantExpirySchema,
  reason: z.string().trim().min(1).max(500),
});

export const complimentaryUpdateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('extend'), expiresAt: grantExpirySchema }),
  z.object({ action: z.literal('revoke') }),
]);

export const statementQuerySchema = z
  .object({
    schoolId: z.string().uuid().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine(
    (value) => !value.from || !value.to || value.to.getTime() > value.from.getTime(),
    { message: 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية' },
  );

const deliveryModeSchema = z.enum(['ONLINE', 'ONSITE', 'HYBRID']);
const futureDateRange = <T extends { startDate: Date; endDate: Date }>(value: T) =>
  value.endDate.getTime() > value.startDate.getTime();

export const createContractSchema = z
  .object({
    schoolId: z.string().uuid(),
    offerId: z.string().uuid(),
    serviceScope: z.string().max(2000).optional(),
    deliveryMode: deliveryModeSchema,
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    signedAt: z.coerce.date().optional(),
    attachmentDocumentId: z.string().uuid().optional(),
  })
  .refine(futureDateRange, { message: 'تاريخ نهاية العقد يجب أن يكون بعد تاريخ بدايته' });

export const contractStatusSchema = z.object({
  status: z.enum(['APPROVED', 'ACTIVE', 'TERMINATED']),
  signedAt: z.coerce.date().optional(),
  reason: z.string().max(500).optional(),
});

export const renewContractSchema = z
  .object({
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    signedAt: z.coerce.date().optional(),
    attachmentDocumentId: z.string().uuid().optional(),
    items: z
      .array(
        z.object({
          courseId: z.string().uuid(),
          seats: z.number().int().positive(),
        }),
      )
      .optional(),
  })
  .refine(futureDateRange, { message: 'تاريخ نهاية التجديد يجب أن يكون بعد تاريخ بدايته' });

export const contractFilterSchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'APPROVED', 'ACTIVE', 'EXPIRED', 'TERMINATED']).optional(),
});

export const seatFilterSchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
});

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type IssueInvoiceInput = z.infer<typeof issueInvoiceSchema>;
export type RecordInstallmentInput = z.infer<typeof recordInstallmentSchema>;
export type VoidInvoiceInput = z.infer<typeof voidInvoiceSchema>;
export type RejectInstallmentInput = z.infer<typeof rejectInstallmentSchema>;
export type StatementQuery = z.infer<typeof statementQuerySchema>;
export type CreateContractInput = z.infer<typeof createContractSchema>;
export type ChangeContractStatusInput = z.infer<typeof contractStatusSchema>;
export type RenewContractInput = z.infer<typeof renewContractSchema>;
