import { z } from 'zod';

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'أدخل حرفين على الأقل للبحث').max(80),
});

export type SearchQueryInput = z.infer<typeof searchQuerySchema>;
