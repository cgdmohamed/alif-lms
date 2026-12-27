import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');
const href = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === '' || value.startsWith('/') || /^https?:\/\//i.test(value), 'رابط غير صالح');
const imageUrl = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .refine(
    (value) =>
      value === null ||
      value === '' ||
      value.startsWith('/') ||
      /^https?:\/\//i.test(value),
    'رابط صورة غير صالح',
  );

const ctaSchema = z.object({
  label: text(120),
  href,
});

const featureSchema = z.object({
  title: text(160),
  body: text(800),
  imageUrl,
});

const sectionCtaSchema = z.object({
  title: text(160),
  subtitle: text(600),
  ctaLabel: text(120),
  ctaHref: href,
  imageUrl,
  features: z.array(featureSchema).max(12),
});

/** Public marketing page sections; imageUrl is a URL placeholder until uploads are added. */
export const marketingConfigSchema = z.object({
  hero: z.object({
    eyebrow: optionalText(120),
    title: text(200),
    subtitle: text(600),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
    imageUrl,
  }),
  whyAlif: z.object({
    title: text(160),
    subtitle: text(600),
    items: z.array(featureSchema).max(12),
  }),
  individualsSection: sectionCtaSchema,
  schoolsSection: sectionCtaSchema,
});

export type MarketingConfig = z.infer<typeof marketingConfigSchema>;
