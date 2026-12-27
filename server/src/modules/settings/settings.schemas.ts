import { z } from 'zod';
import { sanitizeLessonContent } from '../library/lesson-content.js';

const text = (max: number) => z.string().trim().max(max);
// Preserve existing plain-text settings; rich HTML is sanitized on both read and write.
const richText = (max: number) => text(max).transform((value) =>
  /<\/?[a-z][^>]*>/i.test(value) ? sanitizeLessonContent(value) ?? '' : value,
);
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
  body: richText(1600),
  imageUrl,
});

const sectionCtaSchema = z.object({
  title: text(160),
  subtitle: richText(1200),
  ctaLabel: text(120),
  ctaHref: href,
  imageUrl,
  features: z.array(featureSchema).max(12),
});

const optionalImageUrl = imageUrl.optional().default(null);
const showcaseSectionSchema = z.object({
  title: text(160),
  body: richText(3000),
  imageUrl,
  imageSide: z.enum(['left', 'right']),
  ctaLabel: text(120),
  ctaHref: href,
});
const partnerLogoSchema = z.object({
  name: text(120),
  imageUrl,
  href,
});
export const DEFAULT_PARTNERS = { title: 'شركاؤنا', logos: [] };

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
    bio: richText(1200).optional().default(DEFAULT_FOOTER_BIO),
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

export const DEFAULT_MARKETING_FAQ = [
  { category: 'الأفراد', question: 'هل يمكن إدارة أكثر من متعلم بحساب واحد؟', answer: 'نعم، يمكنك إضافة ملفات متعلمين منفصلة من حساب الأسرة.' },
  { category: 'الدورات', question: 'كيف أبدأ بدورة؟', answer: 'تصفّح الدورات المتاحة، اختر الدورة المناسبة ثم أنشئ حساباً لإتمام الطلب.' },
  { category: 'المدارس', question: 'هل تتوفر أدوات لإدارة المدرسة؟', answer: 'تتوفر لوحة لإدارة الطلاب والمعلمين والدورات ومتابعة التقدم.' },
];

/** Public marketing page sections; media URLs come from the owner-only upload endpoint. */
export const marketingConfigSchema = z.object({
  hero: z.object({
    eyebrow: optionalText(120),
    title: text(200),
    subtitle: richText(1200),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema,
    /** Background image (or video poster). */
    imageUrl,
    /** Optional looping background video; takes precedence over imageUrl. */
    videoUrl: optionalImageUrl,
  }),
  partners: z.object({
    title: text(160),
    logos: z.array(partnerLogoSchema).max(30),
  }).optional().default(DEFAULT_PARTNERS),
  showcaseSections: z.array(showcaseSectionSchema).max(12).optional().default([]),
  whyAlif: z.object({
    title: text(160),
    subtitle: richText(1200),
    items: z.array(featureSchema).max(12),
  }),
  individualsSection: sectionCtaSchema,
  schoolsSection: sectionCtaSchema,
  footer: footerSchema,
  legal: z.object({
    terms: richText(40000),
    privacy: richText(40000),
  }).optional().default({ terms: '', privacy: '' }),
  about: z.object({
    title: text(200),
    body: richText(6000),
    imageUrl,
  }).optional().default({
    title: 'تعرّف على ألف',
    body: 'ألف منصة لتعلّم العربية تجمع الدروس التفاعلية ومتابعة التقدم للأفراد والعائلات والمدارس.',
    imageUrl: null,
  }),
  faq: z.array(z.object({
    category: text(80),
    question: text(240),
    answer: richText(2400),
  })).max(30).optional().default(DEFAULT_MARKETING_FAQ),
});

export type MarketingConfig = z.infer<typeof marketingConfigSchema>;
