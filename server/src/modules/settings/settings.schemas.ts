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
  eyebrow: optionalText(160),
  title: text(160),
  subtitle: richText(1200),
  ctaLabel: text(120),
  ctaHref: href,
  secondaryCtaLabel: optionalText(120),
  secondaryCtaHref: href.optional().default(''),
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
export const DEFAULT_PARTNERS = { title: 'شركاؤنا في تنمية قدرات جيل المستقبل', logos: [] };

export const DEFAULT_FOOTER_BIO = 'ألف المستقبل منصة تعليمية تفاعلية لتنمية مواهب الطلاب والطالبات ومهاراتهم، تجمع بين التدريب المباشر والممارسة الرقمية وقياس التقدّم، وتقدم حلولًا تعليمية للأفراد والأسر والمدارس في المملكة العربية السعودية.';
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
  linkGroups: [
    {
      title: 'اكتشف ألف المستقبل',
      links: [
        { label: 'من نحن', href: '/about' },
        { label: 'لماذا ألف المستقبل؟', href: '/#why-alif' },
        { label: 'تجربة التعلّم', href: '/#showcase' },
        { label: 'تطبيقاتنا', href: '/#apps' },
        { label: 'شركاؤنا', href: '/#partners' },
      ],
    },
    {
      title: 'خدماتنا',
      links: [
        { label: 'البرامج التدريبية', href: '/individuals' },
        { label: 'حلول المدارس', href: '/for-schools' },
        { label: 'برامج الأفراد', href: '/for-individuals' },
        { label: 'طلب عرض للمدارس', href: '/contact?audience=school' },
        { label: 'تسجيل الدخول', href: '/individuals/login' },
      ],
    },
    {
      title: 'المساعدة والدعم',
      links: [
        { label: 'الأسئلة الشائعة', href: '/faq' },
        { label: 'تواصل معنا', href: '/contact' },
        { label: 'الدعم الفني', href: '/contact' },
        { label: 'سياسة الخصوصية', href: '/privacy' },
        { label: 'الشروط والأحكام', href: '/terms' },
      ],
    },
  ],
};

export const DEFAULT_ABOUT = {
  title: 'ألف المستقبل',
  body: '<p><strong>نطوّر تجربة التعلّم لنمنح المواهب فرصة أكبر للنمو</strong></p>'
    + '<p>ألف المستقبل شركة متخصصة في تقديم البرامج التعليمية والتدريبية والإثرائية للطلاب والطالبات، تجمع بين تنمية المهارات وتوظيف التقنية في التعليم، لتقديم تجربة تدريبية تفاعلية تساعد الطلبة على اكتشاف قدراتهم وتطويرها.</p>'
    + '<p>انطلقنا من تساؤل يشغل الكثير من الأسر والمدارس. كيف يمكننا مساعدة الطالب على تنمية مهاراته، والتعرّف إلى مقدار التطور الذي يحققه بعد كل تجربة تدريبية؟</p>'
    + '<p>ومن هنا، صممنا تجربة تعليمية تجمع بين التفاعل المباشر مع المدربين، والمشاركة في الأنشطة والنقاشات، والتعلّم المستقل، والتقييم القبلي والبعدي للمهارات.</p>'
    + '<p>من خلال تطبيقات ألف المستقبل، يجد الطالب أدوات التعلّم والممارسة والمراجعة ضمن بيئة رقمية واحدة، ويمكن لولي الأمر الاطلاع على نتائج ابنه من ملفه في التطبيق، وتجد المدارس وسيلة لفهم مستوى تقدّمه في المهارات المستهدفة.</p>'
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
    linkGroups: z.array(z.object({
      title: text(80),
      links: z.array(z.object({ label: text(80), href })).max(12),
    })).max(6).optional().default(DEFAULT_FOOTER.linkGroups),
  })
  .optional()
  .default(DEFAULT_FOOTER);

export const DEFAULT_MARKETING_FAQ = [
  { category: 'عن المنصة', question: 'ما هي ألف المستقبل؟', answer: 'منصة تعليمية تفاعلية متخصصة في تقديم البرامج التدريبية والإثرائية لتنمية مواهب الطلاب والطالبات ومهاراتهم، من خلال تطبيقات تجمع اللقاءات المباشرة والمحاضرات المسجلة والتدريبات واختبارات قياس المهارات.' },
  { category: 'عن المنصة', question: 'لمن تقدم ألف المستقبل برامجها؟', answer: 'نقدم برامجنا للطلاب والطالبات وأولياء الأمور والمدارس، وتُحدد المرحلة الدراسية والفئة العمرية المناسبة لكل برنامج وفق محتواه وأهدافه التدريبية.' },
  { category: 'عن المنصة', question: 'هل يشترط أن يكون الطالب مصنفًا ضمن الموهوبين؟', answer: 'تختلف متطلبات الالتحاق بحسب طبيعة البرنامج. وتهدف برامج تنمية المهارات إلى منح الطلبة فرصًا لاكتشاف قدراتهم وتطويرها، ويمكن الاطلاع على متطلبات كل برنامج قبل التسجيل.' },
  { category: 'عن المنصة', question: 'كيف أختار البرنامج المناسب لابني أو ابنتي؟', answer: 'يمكنك البدء بالمرحلة الدراسية والمهارات التي ترغب في تنميتها، ثم مراجعة أهداف البرنامج ومحتواه والفئة العمرية المستهدفة، أو التواصل معنا للمساعدة في الاختيار.' },
  { category: 'المحاضرات والتعلّم', question: 'هل المحاضرات مباشرة أم مسجلة؟', answer: 'تجمع تجربة التعلّم بين اللقاءات المباشرة التي يتفاعل خلالها الطالب مع المدرب، والمحاضرات المسجلة التي يمكنه العودة إليها للمراجعة وفق مدة الإتاحة المحددة للبرنامج.' },
  { category: 'المحاضرات والتعلّم', question: 'هل يستطيع الطالب طرح الأسئلة أثناء المحاضرة؟', answer: 'نعم، يستطيع الطالب طرح استفساراته والمشاركة في النقاش والإجابة عن الأسئلة أثناء اللقاء المباشر.' },
  { category: 'المحاضرات والتعلّم', question: 'كيف يتم التفاعل داخل الفصل الافتراضي؟', answer: 'من خلال الحوار مع المدرب والمشاركة في الأنشطة والأسئلة ومتابعة الشرح والتطبيقات العملية باستخدام السبورة التفاعلية.' },
  { category: 'المحاضرات والتعلّم', question: 'ماذا يحدث إذا فات الطالب أحد اللقاءات؟', answer: 'يمكنه الرجوع إلى تسجيل اللقاء عند إتاحته داخل التطبيق، ومراجعة المحتوى والأنشطة المرتبطة به.' },
  { category: 'المحاضرات والتعلّم', question: 'هل يستطيع الطالب التدرّب خارج أوقات المحاضرات؟', answer: 'نعم، يتيح بنك الأسئلة للطالب ممارسة المهارات ومراجعة ما تعلّمه خارج أوقات اللقاءات المباشرة.' },
  { category: 'الاختبارات وقياس المهارات', question: 'ما المقصود بالاختبار القبلي؟', answer: 'تقييم يُجرى قبل بدء التدريب للتعرّف إلى مستوى الطالب في المهارات التي يستهدفها البرنامج.' },
  { category: 'الاختبارات وقياس المهارات', question: 'ما الهدف من الاختبار البعدي؟', answer: 'يساعد الاختبار البعدي على تقييم أداء الطالب بعد إتمام البرنامج ومقارنة نتائجه بمستواه قبل التدريب.' },
  { category: 'الاختبارات وقياس المهارات', question: 'كيف أعرف مدى استفادة ابني من البرنامج؟', answer: 'من ملف ابنك في التطبيق يمكنك الاطلاع على نتائج اختباراته ودرجات تكليفاته، إلى جانب ملاحظة كيفية استخدامه للمهارات في المواقف اليومية.' },
  { category: 'الاختبارات وقياس المهارات', question: 'ما الفرق بين بنك الأسئلة واختبارات قياس المهارات؟', answer: 'يُستخدم بنك الأسئلة للممارسة والتدريب أثناء التعلّم، بينما تُستخدم الاختبارات القبلية والبعدية لتقييم المستوى ومقارنة الأداء في بداية البرنامج ونهايته.' },
  { category: 'المدارس', question: 'هل يمكن للمدرسة تسجيل مجموعة من الطلاب والطالبات؟', answer: 'يمكن للمدرسة التواصل مع فريق ألف المستقبل لتحديد عدد الطلبة والمراحل الدراسية والبرامج المطلوبة، والتعرّف إلى خيارات التنفيذ المتاحة.' },
  { category: 'المدارس', question: 'هل يمكن توظيف البرامج ضمن النشاط الطلابي؟', answer: 'يمكن الاستفادة من البرامج الإثرائية في دعم خطط النشاط الطلابي وتنمية المهارات ورعاية المواهب وفق أهداف المدرسة وطبيعة البرنامج.' },
  { category: 'المدارس', question: 'كيف تستفيد المدرسة من اختبارات قياس المهارات؟', answer: 'تساعد نتائج الاختبارات القبلية والبعدية على تقييم التغير في أداء الطلبة والتعرّف إلى الجوانب التي تحتاج إلى المزيد من التطوير.' },
  { category: 'المدارس', question: 'كيف يمكن الحصول على عرض لمدرستنا؟', answer: 'يمكنكم تعبئة نموذج طلب العرض وتحديد احتياجات المدرسة وعدد الطلبة والمرحلة الدراسية، ليتواصل معكم فريقنا لمناقشة التفاصيل.' },
  { category: 'التسجيل والدعم', question: 'كيف يمكنني التسجيل في أحد البرامج؟', answer: 'استعرض البرامج المتاحة، واختر البرنامج المناسب، ثم اتبع خطوات التسجيل الموضحة في صفحة البرنامج.' },
  { category: 'التسجيل والدعم', question: 'كيف أعرف مواعيد البرامج ورسومها؟', answer: 'تتوفر تفاصيل المواعيد والمدة والرسوم في صفحة كل برنامج عند فتح التسجيل.' },
  { category: 'التسجيل والدعم', question: 'كيف أحصل على مساعدة عند مواجهة مشكلة تقنية؟', answer: 'يمكنك التواصل مع فريق الدعم عبر قنوات التواصل المتاحة في الموقع، مع توضيح المشكلة ونوع الجهاز المستخدم.' },
];

const learningJourneySchema = z.object({
  title: text(200),
  subtitle: richText(1200),
  steps: z.array(z.object({
    title: text(120),
    body: richText(800),
  })).max(8),
  ctaLabel: text(120),
  ctaHref: href,
}).optional().default({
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
});

const appDownloadSchema = z.object({
  eyebrow: optionalText(120),
  title: text(200),
  subtitle: richText(1200),
  appStoreLabel: text(120),
  appStoreHref: href,
  googlePlayLabel: text(120),
  googlePlayHref: href,
  webLabel: text(120),
  webHref: href,
  imageUrl,
}).optional().default({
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
});

const finalCtaSchema = z.object({
  title: text(200),
  subtitle: richText(1200),
  primaryCta: ctaSchema,
  secondaryCta: ctaSchema,
}).optional().default({
  title: 'ما المهارة التي ترغب في تنميتها اليوم؟',
  subtitle: 'اكتشف برامجنا التدريبية، وتعرّف إلى تجربة تعليمية تتيح للطالب أن يسأل ويشارك ويمارس مهاراته ويكتشف مدى تقدّمه.',
  primaryCta: { label: 'استكشف البرامج', href: '/individuals' },
  secondaryCta: { label: 'تواصل معنا لمدرستك', href: '/contact?audience=school' },
});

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
  learningJourney: learningJourneySchema,
  appDownload: appDownloadSchema,
  finalCta: finalCtaSchema,
  footer: footerSchema,
  legal: z.object({
    terms: richText(40000),
    privacy: richText(40000),
    refundPolicy: richText(40000).optional().default(''),
    registrationPolicy: richText(40000).optional().default(''),
    recordingPolicy: richText(40000).optional().default(''),
    digitalConduct: richText(40000).optional().default(''),
  }).optional().default({ terms: '', privacy: '', refundPolicy: '', registrationPolicy: '', recordingPolicy: '', digitalConduct: '' }),
  about: z.object({
    title: text(200),
    body: richText(12000),
    imageUrl,
  }).optional().default(DEFAULT_ABOUT),
  faqTitle: text(200).optional().default('كل ما تود معرفته عن ألف المستقبل'),
  faqSubtitle: richText(600).optional().default(''),
  faq: z.array(z.object({
    category: text(80),
    question: text(240),
    answer: richText(2400),
  })).max(60).optional().default(DEFAULT_MARKETING_FAQ),
});

export type MarketingConfig = z.infer<typeof marketingConfigSchema>;
