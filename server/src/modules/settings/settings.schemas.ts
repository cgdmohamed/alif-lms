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

const optionalImageUrl = imageUrl.optional().default(null);

export const DEFAULT_FOOTER_BIO = 'منصة تعليمية تساعد الأفراد والمدارس على تعلّم العربية بأسلوب تفاعلي ومتابعة واضحة للتقدم.';
export const DEFAULT_FOOTER_CONTACT = {
  phone: '+966 50 441 3346',
  email: 'contact@aliffuture.com',
  address: 'ش. العليا - حي الياسمين - الرياض',
};

export const DEFAULT_FOOTER = {
  bio: DEFAULT_FOOTER_BIO,
  contact: DEFAULT_FOOTER_CONTACT,
  linkedinUrl: '',
  xUrl: '',
  instagramUrl: '',
};

const socialUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === '' || /^https:\/\/[^/\s?#]+(?:[/?#][^\s]*)?$/i.test(value), 'رابط تواصل غير صالح');

const footerSchema = z
  .object({
    bio: text(400).optional().default(DEFAULT_FOOTER_BIO),
    contact: z.object({
      phone: text(40),
      email: z.union([z.email().max(254), z.literal('')]),
      address: text(250),
    }).optional().default(DEFAULT_FOOTER_CONTACT),
    linkedinUrl: socialUrl,
    xUrl: socialUrl,
    instagramUrl: socialUrl,
  })
  .optional()
  .default(DEFAULT_FOOTER);

/** Public marketing page sections; media URLs come from the owner-only upload endpoint. */
export const marketingConfigSchema = z.object({
  hero: z.object({
    eyebrow: optionalText(120),
    title: text(200),
    subtitle: text(600),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
    /** Background image (or video poster). */
    imageUrl,
    /** Optional looping background video; takes precedence over imageUrl. */
    videoUrl: optionalImageUrl,
  }),
  whyAlif: z.object({
    title: text(160),
    subtitle: text(600),
    items: z.array(featureSchema).max(12),
  }),
  individualsSection: sectionCtaSchema,
  schoolsSection: sectionCtaSchema,
  footer: footerSchema,
  legal: z.object({
    terms: text(20000),
    privacy: text(20000),
  }).optional().default({ terms: '', privacy: '' }),
});

export type MarketingConfig = z.infer<typeof marketingConfigSchema>;
