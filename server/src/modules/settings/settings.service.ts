import { Prisma } from '@prisma/client';
import { withSystem } from '../../db.js';
import { writeAudit } from '../../utils/audit.js';
import { DEFAULT_FOOTER, DEFAULT_MARKETING_FAQ, DEFAULT_PARTNERS, marketingConfigSchema, type MarketingConfig } from './settings.schemas.js';

export const MARKETING_SETTING_KEY = 'marketing';

/** Built-in defaults used until staff customizes the public page sections. */
export const DEFAULT_MARKETING_CONFIG: MarketingConfig = {
  hero: {
    eyebrow: 'منصة تفاعلية لتنمية مواهب الطلاب والطالبات ومهاراتهم',
    title: 'نكتشف مواهبهم، وننمّي مهاراتهم، ونقيس تقدّمهم',
    subtitle: 'من خلال تطبيقات ألف المستقبل، يشارك أبناؤكم في لقاءات تدريبية مباشرة، ويتفاعلون مع المدربين، ويمارسون مهاراتهم عبر أنشطة وتدريبات متنوعة، ويكتشفون مدى تطوّر قدراتهم من خلال اختبارات القياس القبلية والبعدية.',
    primaryCta: { label: 'استكشف البرامج التدريبية', href: '/individuals' },
    secondaryCta: { label: 'حلول المدارس', href: '/for-schools' },
    imageUrl: null,
    videoUrl: null,
  },
  partners: DEFAULT_PARTNERS,
  showcaseSections: [
    {
      title: 'فصل تفاعلي يمنح كل طالب فرصة للمشاركة',
      body: '<p>يحضر الطالب لقاءاته التدريبية مباشرة عبر تطبيق ألف المستقبل، ويتواصل مع المدرب أثناء الشرح، ويطرح استفساراته، ويناقش أفكاره مع زملائه، ويشارك في الإجابة عن الأسئلة والأنشطة.</p><p>ومع كل نقاش، يجد الطالب فرصة للتعبير عن نفسه، والاستماع إلى وجهات نظر مختلفة، والتدرّب على التفكير والتواصل بثقة.</p>',
      imageUrl: null,
      imageSide: 'left',
      ctaLabel: 'اكتشف تجربة التعلّم المباشر',
      ctaHref: '/individuals',
    },
    {
      title: 'شاهد الفكرة وهي تتشكّل أمامك',
      body: '<p>كيف نحل هذه المشكلة؟ وما الذي يربط بين هذه الأفكار؟ وهل توجد طريقة أخرى للوصول إلى الحل؟</p><p>باستخدام السبورة التفاعلية، يستطيع المدرب تحويل الأسئلة والأفكار إلى رسومات ومخططات وأمثلة توضيحية، يتابع الطالب من خلالها خطوات التفكير والحل لحظة بلحظة، ويشارك في مناقشة كل خطوة أثناء اللقاء.</p>',
      imageUrl: null,
      imageSide: 'right',
      ctaLabel: 'تعرّف على أدوات التفاعل',
      ctaHref: '/for-individuals',
    },
    {
      title: 'لكل طالب وقته الخاص في الفهم',
      body: '<p>قد يحتاج الطالب إلى مراجعة فكرة، أو إعادة مشاهدة تطبيق عملي، أو العودة إلى جزء من اللقاء لم يستوعبه بالكامل.</p><p>تتيح له مكتبة المحاضرات المسجلة العودة إلى المحتوى التدريبي عبر التطبيق، ومراجعة ما تعلّمه بالوتيرة التي تناسبه، والاستعداد للقاء القادم بأسئلته وملاحظاته.</p>',
      imageUrl: null,
      imageSide: 'left',
      ctaLabel: 'استكشف تجربة المراجعة',
      ctaHref: '/individuals',
    },
    {
      title: 'كل محاولة جديدة فرصة لإتقان المهارة',
      body: '<p>تحتاج المهارات إلى الممارسة في مواقف وأسئلة متنوعة حتى يتمكن الطالب من استخدامها بصورة أفضل.</p><p>من خلال بنك الأسئلة، يستطيع الطالب التدرّب على ما تعلّمه، واختبار قدرته على تطبيق المفاهيم، واكتشاف الجوانب التي تحتاج إلى مزيد من المراجعة والتدريب.</p>',
      imageUrl: null,
      imageSide: 'right',
      ctaLabel: 'اكتشف التدريبات التفاعلية',
      ctaHref: '/individuals',
    },
    {
      title: 'كيف تغيّر مستوى الطالب بعد التدريب؟',
      body: '<p>تبدأ الرحلة التدريبية باختبار قبلي يحدد مستوى الطالب في المهارات المستهدفة، وتنتهي باختبار بعدي يساعد على معرفة مقدار التقدّم الذي أحرزه.</p><p>ومن خلال مقارنة النتائج، تتضح المهارات التي تحسّن فيها أداؤه، والجوانب التي تحتاج إلى المزيد من الممارسة، لتصبح الخطوة التالية في رحلة تطويره أكثر وضوحًا.</p>',
      imageUrl: null,
      imageSide: 'left',
      ctaLabel: 'تعرّف على آلية قياس المهارات',
      ctaHref: '/for-individuals',
    },
  ],
  whyAlif: {
    title: 'تجربة تعليمية متكاملة لتنمية المهارات',
    subtitle: 'صممنا تجربة التعلّم في ألف المستقبل حول احتياجات الطالب في كل مرحلة من مراحل التدريب، من اكتشاف مستواه الحالي إلى ممارسة المهارة وقياس مدى تقدّمه فيها.',
    items: [
      { title: 'تدريب مباشر مع المدرب', body: 'يتواصل الطالب مع مدربه أثناء اللقاء، ويحصل على التوضيحات التي يحتاج إليها في وقتها.', imageUrl: null },
      { title: 'مشاركة وحوار', body: 'تمنح الأسئلة والنقاشات الطالب مساحة للتعبير عن أفكاره وتطوير قدرته على الحوار.', imageUrl: null },
      { title: 'تعلّم بصري وتفاعلي', body: 'تساعد السبورة التفاعلية والأمثلة المرئية على تبسيط الأفكار وفهم خطوات التطبيق.', imageUrl: null },
      { title: 'مرونة في المراجعة', body: 'تتيح المحاضرات المسجلة للطالب العودة إلى المحتوى ومراجعته وفق احتياجاته.', imageUrl: null },
      { title: 'ممارسة مستمرة', body: 'يمنح بنك الأسئلة الطالب فرصًا إضافية للتدريب واختبار قدرته على استخدام المهارة.', imageUrl: null },
      { title: 'تقدّم قابل للقياس', body: 'تساعد الاختبارات القبلية والبعدية على معرفة التغير في مستوى أداء الطالب خلال البرنامج.', imageUrl: null },
    ],
  },
  individualsSection: {
    eyebrow: 'للطلاب والطالبات وأولياء الأمور',
    title: 'اكتشفوا ما يميز أبناءكم، وساعدوهم على تطويره',
    subtitle: 'قد تلاحظ في ابنك حب الاستكشاف، أو سرعة البديهة، أو القدرة على الإقناع، أو اهتمامًا بحل المشكلات. وتبدأ الخطوة التالية عندما يجد فرصة لممارسة هذه القدرات وتطويرها بطريقة تناسب مرحلته العمرية.<br><br>مع ألف المستقبل، يخوض أبناؤكم تجربة تعليمية تجمع بين التفاعل مع المدرب، والتعلّم مع الأقران، والتدريب المستقل، وتقييم المهارات قبل البرنامج وبعده.',
    ctaLabel: 'اختر البرنامج المناسب لأبنائك',
    ctaHref: '/individuals',
    secondaryCtaLabel: '',
    secondaryCtaHref: '',
    imageUrl: null,
    features: [
      { title: 'تعرّف إلى مستوى ابنك', body: 'يساعد التقييم القبلي على تكوين صورة أولية عن مستوى ابنك في المهارات التي يتناولها البرنامج.', imageUrl: null },
      { title: 'امنحه مساحة للتعبير', body: 'تتيح اللقاءات المباشرة لابنك طرح الأسئلة ومناقشة أفكاره والتحدث أمام الآخرين.', imageUrl: null },
      { title: 'شجّعه على التعلّم باستقلالية', body: 'يستطيع مراجعة المحاضرات والتدرّب على الأسئلة من خلال التطبيق، بما يساعده على تحمل مسؤولية تعلّمه.', imageUrl: null },
      { title: 'تابع مقدار التقدّم', body: 'تساعد مقارنة نتائج التقييم القبلي والبعدي على فهم ما أحرزه ابنك من تقدّم في المهارات المستهدفة.', imageUrl: null },
    ],
  },
  schoolsSection: {
    eyebrow: 'حلول تعليمية للمدارس',
    title: 'برامج إثرائية لطلبتكم، ومؤشرات تساعدكم على تقييم أثرها',
    subtitle: 'كيف يمكن للمدرسة معرفة مدى استفادة طلبتها من البرامج الإثرائية؟ وما المهارات التي تطورت لديهم؟ وأين يحتاجون إلى مزيد من الدعم؟<br><br>تقدم ألف المستقبل للمدارس بيئة تدريبية رقمية تجمع بين الفصول الافتراضية التفاعلية، والمحتوى المسجل، والتدريبات التطبيقية، واختبارات قياس المهارات، بما يدعم جهود المدرسة في تنمية قدرات طلبتها ورعاية مواهبهم.',
    ctaLabel: 'اطلب عرضًا لمدرستك',
    ctaHref: '/contact?audience=school',
    secondaryCtaLabel: 'احجز عرضًا توضيحيًا للمنصة',
    secondaryCtaHref: '/contact?audience=school',
    imageUrl: null,
    features: [
      { title: 'إثراء برامج النشاط الطلابي', body: 'تجارب تدريبية تفاعلية تدعم أهداف النشاط الطلابي وتوفر للطلبة فرصًا متنوعة للممارسة والمشاركة.', imageUrl: null },
      { title: 'دعم اكتشاف المواهب ورعايتها', body: 'أنشطة ومواقف تدريبية تتيح للطلبة إظهار جوانب التميز لديهم وتنمية قدراتهم الفكرية والشخصية.', imageUrl: null },
      { title: 'تعزيز المشاركة داخل الفصول الافتراضية', body: 'أسئلة ونقاشات وسبورة تفاعلية تساعد على إشراك الطلبة في العملية التدريبية.', imageUrl: null },
      { title: 'استمرارية التعلّم خارج اللقاءات', body: 'مكتبة محاضرات مسجلة وبنك أسئلة يتيحان للطلبة مواصلة المراجعة والتدريب خارج أوقات اللقاءات المباشرة.', imageUrl: null },
      { title: 'تقييم مستوى المهارات', body: 'اختبارات قبلية وبعدية تساعد على مقارنة أداء الطلبة وفهم مستوى التقدّم في المهارات المستهدفة.', imageUrl: null },
      { title: 'دعم التخطيط للبرامج القادمة', body: 'الاستفادة من نتائج التقييم في التعرّف إلى المهارات التي تحتاج إلى مزيد من الاهتمام والتطوير.', imageUrl: null },
    ],
  },
  learningJourney: {
    title: 'كيف يتعلّم الطالب في ألف المستقبل؟',
    subtitle: 'رحلة تدريبية تبدأ بمعرفة المستوى الحالي للطالب، وتنتهي بتقييم ما اكتسبه من مهارات.',
    steps: [
      { title: 'اكتشف مستواك', body: 'ابدأ باختبار قبلي للتعرّف إلى مستوى مهاراتك قبل التدريب.' },
      { title: 'شارك في اللقاءات', body: 'تفاعل مع مدربك وزملائك، واطرح أسئلتك وناقش أفكارك.' },
      { title: 'راجع ما تعلّمته', body: 'عُد إلى المحاضرات المسجلة وراجع الأجزاء التي تحتاج إليها.' },
      { title: 'مارس مهاراتك', body: 'تدرّب من خلال بنك الأسئلة وطبّق ما تعلّمته في مواقف متنوعة.' },
      { title: 'اكتشف مدى تقدّمك', body: 'أكمل الاختبار البعدي وقارن أداءك بمستواك في بداية البرنامج.' },
    ],
    ctaLabel: 'ابدأ رحلتك التعليمية',
    ctaHref: '/individuals',
  },
  appDownload: {
    eyebrow: 'تطبيقات ألف المستقبل',
    title: 'فصلك التدريبي معك أينما كنت',
    subtitle: 'من جهازك، احضر لقاءاتك المباشرة، وشارك في النقاشات، وراجع المحاضرات المسجلة، وتدرّب على الأسئلة، واختبر مهاراتك عبر تطبيقات ألف المستقبل.',
    appStoreLabel: 'التحميل من App Store',
    appStoreHref: '',
    googlePlayLabel: 'التحميل من Google Play',
    googlePlayHref: '',
    webLabel: 'الدخول إلى المنصة',
    webHref: '/individuals',
    imageUrl: null,
  },
  finalCta: {
    title: 'ما المهارة التي ترغب في تنميتها اليوم؟',
    subtitle: 'اكتشف برامجنا التدريبية، وتعرّف إلى تجربة تعليمية تتيح للطالب أن يسأل ويشارك ويمارس مهاراته ويكتشف مدى تقدّمه.',
    primaryCta: { label: 'استكشف البرامج', href: '/individuals' },
    secondaryCta: { label: 'تواصل معنا لمدرستك', href: '/contact?audience=school' },
  },
  footer: DEFAULT_FOOTER,
  legal: { terms: '', privacy: '', registrationPolicy: '', recordingPolicy: '', digitalConduct: '' },
  about: {
    title: 'ألف المستقبل',
    body: '<p><strong>نطوّر تجربة التعلّم لنمنح المواهب فرصة أكبر للنمو</strong></p>'
      + '<p>ألف المستقبل شركة متخصصة في تقديم البرامج التعليمية والتدريبية والإثرائية للطلاب والطالبات، تجمع بين تنمية المهارات وتوظيف التقنية في التعليم، لتقديم تجربة تدريبية تفاعلية تساعد الطلبة على اكتشاف قدراتهم وتطويرها.</p>'
      + '<p>انطلقنا من تساؤل يشغل الكثير من الأسر والمدارس. كيف يمكننا مساعدة الطالب على تنمية مهاراته، والتعرّف إلى مقدار التطور الذي يحققه بعد كل تجربة تدريبية؟</p>'
      + '<p>ومن هنا، صممنا تجربة تعليمية تجمع بين التفاعل المباشر مع المدربين، والمشاركة في الأنشطة والنقاشات، والتعلّم المستقل، والتقييم القبلي والبعدي للمهارات.</p>'
      + '<p>من خلال تطبيقات ألف المستقبل، يجد الطالب أدوات التعلّم والممارسة والمراجعة ضمن بيئة رقمية واحدة، ويجد أولياء الأمور والمدارس وسيلة لفهم مستوى تقدّمه في المهارات المستهدفة.</p>'
      + '<p>ونسعى من خلال برامجنا إلى دعم تنمية القدرات البشرية في المملكة العربية السعودية، والمساهمة في إعداد جيل قادر على التفكير والإبداع والتواصل والتعلّم المستمر.</p>'
      + '<h2>رؤيتنا</h2><p>أن نكون من المنصات التعليمية الرائدة في المملكة العربية السعودية في تنمية مواهب الطلبة ومهاراتهم وقياس تطورها باستخدام التقنيات التعليمية التفاعلية.</p>'
      + '<h2>رسالتنا</h2><p>تمكين الطلاب والطالبات من اكتشاف قدراتهم وتنميتها عبر برامج تدريبية تفاعلية تجمع بين التعلّم المباشر والممارسة والتقييم، بالشراكة مع المدارس والأسر.</p>'
      + '<h2>فلسفتنا التعليمية</h2>'
      + '<ul><li><strong>نفهم مستوى الطالب قبل أن نبدأ.</strong> نستخدم التقييم القبلي للتعرّف إلى مستواه في المهارات التي يستهدفها البرنامج.</li>'
      + '<li><strong>نمنح الطالب دورًا في التعلّم.</strong> نفتح أمامه المجال للسؤال والمناقشة والتجربة والتعبير عن أفكاره.</li>'
      + '<li><strong>نوفر فرصًا متكررة للممارسة.</strong> ندعم التعلّم من خلال المحتوى المسجل والتدريبات والأسئلة التطبيقية.</li>'
      + '<li><strong>نقيس التقدّم بعد التدريب.</strong> نستفيد من التقييم البعدي في التعرّف إلى التغير في أداء الطالب وتحديد فرص التطوير القادمة.</li></ul>'
      + '<h2>قيمنا</h2>'
      + '<ul><li><strong>اكتشاف الإمكانات:</strong> نؤمن بقدرة كل طالب على النمو متى توفرت له الفرصة المناسبة.</li>'
      + '<li><strong>المشاركة:</strong> نمنح الطالب مساحة ليسأل ويجرّب ويعبّر عن أفكاره.</li>'
      + '<li><strong>الابتكار:</strong> نوظف التقنية لتطوير طرق التعلّم والتدريب.</li>'
      + '<li><strong>مراعاة الفروق الفردية:</strong> نحترم اختلاف قدرات الطلبة ووتيرة تعلّمهم.</li>'
      + '<li><strong>الشراكة:</strong> نتعاون مع المدرسة والأسرة لدعم نمو الطالب.</li>'
      + '<li><strong>قياس الأثر:</strong> نهتم بالتعرّف إلى نتائج التدريب ومدى تطور المهارات.</li></ul>',
    imageUrl: null,
  },
  faqTitle: 'كل ما تود معرفته عن ألف المستقبل',
  faqSubtitle: '',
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
