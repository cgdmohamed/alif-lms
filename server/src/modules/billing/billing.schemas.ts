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

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type RecordInstallmentInput = z.infer<typeof recordInstallmentSchema>;
