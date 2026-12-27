import { Prisma } from '@prisma/client';
import { withSystem } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { DEFAULT_FOOTER, DEFAULT_MARKETING_FAQ, DEFAULT_PARTNERS, marketingConfigSchema, type MarketingConfig } from './settings.schemas.js';

export const MARKETING_SETTING_KEY = 'marketing';

/** Built-in defaults used until staff customizes the public page sections. */
export const DEFAULT_MARKETING_CONFIG: MarketingConfig = {
  hero: {
    eyebrow: 'منصة ألف لتعلّم العربية',
    title: 'تعلّم العربية بطريقة ممتعة وذكية',
    subtitle: 'دروس تفاعلية ومتابعة واضحة للتقدم، للأفراد والعائلات وللمدارس في مكان واحد.',
    primaryCta: { label: 'للأفراد', href: '/for-individuals' },
    secondaryCta: { label: 'للمدارس', href: '/for-schools' },
    imageUrl: null,
    videoUrl: null,
  },
  partners: DEFAULT_PARTNERS,
  showcaseSections: [],
  whyAlif: {
    title: 'لماذا ألف؟',
    subtitle: 'كل ما يحتاجه المتعلم والمدرسة لتجربة تعليم عربي منظمة وممتعة.',
    items: [
      { title: 'محتوى تفاعلي', body: 'دروس وأنشطة واختبارات تبقي المتعلم مشاركاً بدل الحفظ الجاف.', imageUrl: null },
      { title: 'متابعة التقدم', body: 'نتيجة واضحة لكل متعلم ولكل صف، مع إنجازات تحفّز على الاستمرار.', imageUrl: null },
      { title: 'من الجوال أو المتصفح', body: 'تعلّم وإدارة في أي وقت ومن أي جهاز بواجهة عربية كاملة.', imageUrl: null },
      { title: 'بيئة آمنة ومنظمة', body: 'حسابات منفصلة وصلاحيات واضحة للمدارس والأفراد.', imageUrl: null },
    ],
  },
  individualsSection: {
    title: 'للأفراد والعائلات',
    subtitle: 'علّم طفلك العربية بخطوات واضحة، واختر الدورة المناسبة وابدأ فوراً.',
    ctaLabel: 'اكتشف مسار الأفراد',
    ctaHref: '/for-individuals',
    imageUrl: null,
    features: [
      { title: 'دروس وأنشطة تفاعلية', body: 'شرح مبسّط مع تمارين تثبّت الفهم خطوة بخطوة.', imageUrl: null },
      { title: 'حساب واحد لعدة متعلمين', body: 'مقاعد منفصلة لأبناء الأسرة مع متابعة مستقلة لكل متعلم.', imageUrl: null },
    ],
  },
  schoolsSection: {
    title: 'للمدارس',
    subtitle: 'لوحة واحدة لإدارة الطلاب والمعلمين والدورات والتقارير.',
    ctaLabel: 'اكتشف حلول المدارس',
    ctaHref: '/contact?audience=school',
    imageUrl: null,
    features: [
      { title: 'إدارة مركزية', body: 'المدارس والطلاب والمعلمون والتراخيص من لوحة واحدة.', imageUrl: null },
      { title: 'تقارير وأداء', body: 'متابعة التقدم والنتائج لاتخاذ قرار مبني على بيانات.', imageUrl: null },
    ],
  },
  footer: DEFAULT_FOOTER,
  legal: { terms: '', privacy: '' },
  about: {
    title: 'تعرّف على ألف',
    body: 'ألف منصة لتعلّم العربية تجمع الدروس التفاعلية ومتابعة التقدم للأفراد والعائلات والمدارس.',
    imageUrl: null,
  },
  faq: DEFAULT_MARKETING_FAQ,
};

function parseConfig(value: unknown): MarketingConfig {
  const result = marketingConfigSchema.safeParse(value);
  return result.success ? result.data : DEFAULT_MARKETING_CONFIG;
}

export async function getMarketingConfig(): Promise<{
  config: MarketingConfig;
  updatedAt: string | null;
}> {
  return withSystem(async (tx) => {
    const row = await tx.platformSetting.findUnique({ where: { key: MARKETING_SETTING_KEY } });
    return {
      config: row ? parseConfig(row.value) : DEFAULT_MARKETING_CONFIG,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

export async function saveMarketingConfig(
  staffUserId: string,
  input: MarketingConfig,
): Promise<{ config: MarketingConfig; updatedAt: string | null }> {
  return withSystem(async (tx) => {
    const row = await tx.platformSetting.upsert({
      where: { key: MARKETING_SETTING_KEY },
      create: {
        key: MARKETING_SETTING_KEY,
        value: input as Prisma.InputJsonValue,
        updatedById: staffUserId,
      },
      update: {
        value: input as Prisma.InputJsonValue,
        updatedById: staffUserId,
      },
    });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'MARKETING_SETTINGS_UPDATED',
      targetType: 'PlatformSetting',
      targetId: row.key,
      metadata: {
        heroTitle: input.hero.title,
        whyItems: input.whyAlif.items.length,
        individualsFeatures: input.individualsSection.features.length,
        schoolsFeatures: input.schoolsSection.features.length,
      },
    });
    return { config: parseConfig(row.value), updatedAt: row.updatedAt.toISOString() };
  });
}

export async function resetMarketingConfig(staffUserId: string): Promise<{
  config: MarketingConfig;
  updatedAt: string | null;
}> {
  return withSystem(async (tx) => {
    await tx.platformSetting.deleteMany({ where: { key: MARKETING_SETTING_KEY } });
    await writeAudit(tx, {
      actorId: staffUserId,
      action: 'MARKETING_SETTINGS_RESET',
      targetType: 'PlatformSetting',
      targetId: MARKETING_SETTING_KEY,
    });
    return { config: DEFAULT_MARKETING_CONFIG, updatedAt: null };
  });
}
