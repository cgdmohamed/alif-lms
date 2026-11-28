import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const offerItemSchema = z.object({
  courseId: z.string().uuid(),
  seats: z.number().int().positive(),
  periodMonths: z.number().int().positive(),
  unitPriceHalalas: z.number().int().nonnegative(),
});

export const createOfferSchema = z.object({
  schoolId: z.string().uuid(),
  validUntil: z.coerce.date().optional(),
  items: z.array(offerItemSchema).min(1),
});

export const issueInvoiceSchema = z.object({
  offerId: z.string().uuid(),
});

export const recordInstallmentSchema = z.object({
  amountHalalas: z.number().int().positive(),
  bankReference: z.string().max(120).optional(),
  receivedAt: z.coerce.date().default(() => new Date()),
  note: z.string().max(500).optional(),
});

export const schoolFilterSchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
});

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
export type RecordInstallmentInput = z.infer<typeof recordInstallmentSchema>;
export type CreateContractInput = z.infer<typeof createContractSchema>;
export type ChangeContractStatusInput = z.infer<typeof contractStatusSchema>;
export type RenewContractInput = z.infer<typeof renewContractSchema>;
