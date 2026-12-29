import { formatHalalas, type StorefrontCourse } from '../individuals/api';
import { courseUrl } from './courseUrl';
import { breadcrumbSchema, SITE_NAME, toAbsoluteAsset, truncate, type MetaInput } from './seo';
import { absoluteUrl } from './site';

/** Per-course SEO metadata shared by the storefront page and any prerenderer. */
export function courseMeta(course: StorefrontCourse, canonical: boolean): MetaInput {
  const path = courseUrl(course.slug ?? course.id);
  const url = absoluteUrl(path);
  const description = truncate(course.description ?? '', 155)
    || `${course.title} — ${course.targetAudience} · ${course.moduleCount} وحدات و${course.lessonCount} درساً · ${formatHalalas(course.pricing.totalHalalas)} شاملاً الضريبة لمدة ${course.pricing.periodMonths} أشهر.`;
  const schemaCourse = { '@type': 'Course', name: course.title, url };
  return {
    title: `${course.title} | ${SITE_NAME}`,
    description,
    path,
    image: course.coverUrl,
    noIndex: !canonical,
    structuredData: [
      breadcrumbSchema([
        { name: 'الرئيسية', path: '/' },
        { name: 'الدورات', path: '/individuals' },
        { name: course.title, path },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'Course',
        name: course.title,
        description,
        url,
        inLanguage: 'ar',
        ...(course.coverUrl ? { image: toAbsoluteAsset(course.coverUrl) } : {}),
        provider: { '@type': 'Organization', name: SITE_NAME, url: absoluteUrl('/') },
        ...(course.categories.length ? { about: course.categories.join('، ') } : {}),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'Offer',
        itemOffered: schemaCourse,
        price: (course.pricing.unitPriceHalalas / 100).toFixed(2),
        priceCurrency: 'SAR',
        availability: 'https://schema.org/InStock',
        url,
        seller: { '@type': 'Organization', name: SITE_NAME },
      },
    ],
  };
}
