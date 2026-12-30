import type { MarketingConfig } from './marketing';
import { ROUTE_PATHS, type PublicRoute } from './route';
import { truncate, organizationSchema, websiteSchema, breadcrumbSchema, SITE_NAME, type MetaInput } from './seo';
import { absoluteUrl } from './site';

const LEGAL_TITLES: Partial<Record<PublicRoute, string>> = {
  terms: 'الشروط والأحكام',
  privacy: 'سياسة الخصوصية',
  'refund-policy': 'سياسة الاسترداد',
  'registration-policy': 'سياسة التسجيل والاسترداد',
  'recording-policy': 'سياسة تسجيل المحاضرات',
  'digital-conduct': 'قواعد السلوك الرقمي',
};

const ROUTE_LABELS: Partial<Record<PublicRoute, string>> = {
  'for-individuals': 'للأفراد والعائلات',
  'for-schools': 'للمدارس',
  about: 'من نحن',
  faq: 'الأسئلة الشائعة',
  contact: 'تواصل معنا',
  ...LEGAL_TITLES,
};

/** Single source of truth for route SEO, shared by React pages and static prerendering. */
export function pageMeta(route: PublicRoute, config: MarketingConfig): MetaInput {
  const path = ROUTE_PATHS[route];
  const homeBreadcrumb = breadcrumbSchema([{ name: 'الرئيسية', path: '/' }]);
  const childBreadcrumb = (name: string) => breadcrumbSchema([
    { name: 'الرئيسية', path: '/' },
    { name, path },
  ]);

  switch (route) {
    case 'home':
      return {
        title: `${SITE_NAME} | برامج تدريبية تفاعلية للأفراد والمدارس`,
        description: truncate(config.hero.subtitle || config.footer.bio, 155) || 'منصة ألف المستقبل للبرامج التعليمية والتدريبية التفاعلية للأفراد والمدارس.',
        path,
        image: config.hero.imageUrl,
        structuredData: [organizationSchema(config.footer), websiteSchema(), homeBreadcrumb],
      };
    case 'for-individuals':
      return {
        title: `${config.individualsSection.title || 'البرامج التدريبية للأفراد'} | ${SITE_NAME}`,
        description: truncate(config.individualsSection.subtitle || config.hero.subtitle, 155),
        path,
        image: config.individualsSection.imageUrl,
        structuredData: childBreadcrumb(ROUTE_LABELS[route] ?? 'للأفراد'),
      };
    case 'for-schools':
      return {
        title: `${config.schoolsSection.title || 'حلول المدارس'} | ${SITE_NAME}`,
        description: truncate(config.schoolsSection.subtitle || config.footer.bio, 155),
        path,
        image: config.schoolsSection.imageUrl,
        structuredData: childBreadcrumb(ROUTE_LABELS[route] ?? 'للمدارس'),
      };
    case 'about':
      return {
        title: `${config.about.title || 'من نحن'} | ${SITE_NAME}`,
        description: truncate(config.about.body, 155) || `تعرف على ${SITE_NAME} ورسالتها في تعليم وتنمية مهارات الطلاب.`,
        path,
        image: config.about.imageUrl,
        structuredData: [organizationSchema(config.footer), childBreadcrumb('من نحن')],
      };
    case 'faq': {
      const faqSchema = config.faq.length ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: config.faq.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: truncate(item.answer, 2000) },
        })),
      } : undefined;
      return {
        title: `${config.faqTitle || 'الأسئلة الشائعة'} | ${SITE_NAME}`,
        description: truncate(config.faqSubtitle || config.faq.map((item) => item.question).join(' · '), 155)
          || 'إجابات عن برامج ألف المستقبل والتسجيل والمدارس.',
        path,
        structuredData: faqSchema ? [childBreadcrumb('الأسئلة الشائعة'), faqSchema] : childBreadcrumb('الأسئلة الشائعة'),
      };
    }
    case 'contact': {
      const { phone, email, address } = config.footer.contact;
      const contactSchema = {
        '@context': 'https://schema.org',
        '@type': 'ContactPage',
        name: ROUTE_LABELS.contact,
        url: absoluteUrl('/contact'),
        mainEntity: {
          '@type': 'Organization',
          name: SITE_NAME,
          ...(phone ? { telephone: phone } : {}),
          ...(email ? { email } : {}),
          ...(address ? { address } : {}),
        },
      };
      return {
        title: `تواصل معنا | ${SITE_NAME}`,
        description: 'تواصل مع فريق ألف المستقبل للاستفسار عن البرامج التدريبية للأفراد أو طلب عرض للمدارس.',
        path,
        structuredData: [childBreadcrumb('تواصل معنا'), contactSchema],
      };
    }
    case 'terms':
    case 'privacy':
    case 'refund-policy':
    case 'registration-policy':
    case 'recording-policy':
    case 'digital-conduct': {
      const title = LEGAL_TITLES[route] ?? 'صفحة قانونية';
      const content = legalContent(route, config);
      return {
        title: `${title} | ${SITE_NAME}`,
        description: content ? truncate(content, 155) : `${title} لمنصة ${SITE_NAME}.`,
        path,
        noIndex: !content,
        structuredData: childBreadcrumb(title),
      };
    }
    case 'storefront':
      return {
        title: `الدورات التدريبية | ${SITE_NAME}`,
        description: 'تصفّح الدورات التدريبية المتاحة في ألف المستقبل.',
        path: '/individuals',
        noIndex: true,
      };
    case 'not-found':
      return {
        title: `الصفحة غير موجودة | ${SITE_NAME}`,
        description: 'الصفحة المطلوبة غير متوفرة في ألف المستقبل.',
        path: '/404',
        noIndex: true,
      };
  }
}

export function legalContent(route: PublicRoute, config: MarketingConfig): string {
  switch (route) {
    case 'terms': return config.legal.terms;
    case 'privacy': return config.legal.privacy;
    case 'refund-policy': return config.legal.refundPolicy ?? '';
    case 'registration-policy': return config.legal.registrationPolicy;
    case 'recording-policy': return config.legal.recordingPolicy;
    case 'digital-conduct': return config.legal.digitalConduct;
    default: return '';
  }
}
