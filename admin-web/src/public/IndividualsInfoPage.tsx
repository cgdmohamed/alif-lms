import { useEffect, useState } from 'react';
import { formatHalalas, storeApi, type StorefrontCourse } from '../individuals/api';
import type { MarketingConfig } from './marketing';
import { PublicLink } from './PublicLink';
import { courseUrl } from './courseUrl';
import { PublicPageMeta } from './seo';
import { pageMeta } from './pageMeta';
import { MarketingCtaBand, MarketingImage, WhyAlifBento } from './MarketingSections';
import { MarketingRichText } from './MarketingRichText';

export function IndividualsInfoPage({ config }: { config: MarketingConfig }) {
  const section = config.individualsSection;
  const [courses, setCourses] = useState<StorefrontCourse[]>([]);

  useEffect(() => {
    let active = true;
    storeApi<StorefrontCourse[]>('/storefront/catalog/courses', { auth: false })
      .then((rows) => { if (active) setCourses(rows); })
      .catch(() => { /* Catalog preview is optional on the informational page. */ });
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-16 pt-8">
      <PublicPageMeta {...pageMeta('for-individuals', config)} />
      <section className="overflow-hidden rounded-3xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-6 py-12 text-white md:px-12 md:py-16">
        <div className={`grid grid-cols-1 items-center gap-10 ${section.imageUrl ? 'md:grid-cols-12' : ''}`}>
          <div className={section.imageUrl ? 'space-y-6 md:col-span-6' : 'max-w-3xl space-y-6'}>
            <span className="inline-block rounded-full bg-white/15 px-4 py-1.5 text-xs font-bold">
              {section.eyebrow || 'للأفراد والعائلات'}
            </span>
            <h1 className="text-3xl font-bold leading-tight md:text-5xl">{section.title}</h1>
            {section.subtitle ? <MarketingRichText value={section.subtitle} className="text-base leading-8 text-white/85 md:text-lg" /> : null}
            <div className="flex flex-wrap gap-3">
              <PublicLink
                href="/individuals"
                className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#312e81] transition-colors hover:bg-[#eef2ff]"
              >
                {section.ctaLabel || 'تصفّح الدورات'}
              </PublicLink>
              <PublicLink
                href={section.secondaryCtaHref || '/individuals/signup'}
                rel="nofollow"
                className="rounded-xl border border-white/40 bg-white/10 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-white/20"
              >
                {section.secondaryCtaLabel || 'إنشاء حساب'}
              </PublicLink>
            </div>
          </div>
          {section.imageUrl ? (
            <div className="md:col-span-6">
              <MarketingImage url={section.imageUrl} alt={section.title} className="border-white/30" />
            </div>
          ) : null}
        </div>
      </section>

      {section.features.length > 0 ? (
        <section className="space-y-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">ماذا يوفر لك مسار الأفراد؟</h2>
            <p className="mt-2 text-base text-[#6c757d]">
              كل ما تحتاجه لبدء تعلّم العربية بوضوح ومتابعة مستمرة.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {section.features.map((feature, index) => (
              <article
                key={`${feature.title}-${index}`}
                className={`overflow-hidden rounded-2xl border border-[#c7d2fe] bg-white p-6 shadow-sm ${
                  index === 0 ? 'md:col-span-7 bg-gradient-to-bl from-[#eef2ff] to-white' : 'md:col-span-5'
                }`}
              >
                <h3 className="text-lg font-bold text-[#1e1b4b]">{feature.title}</h3>
                {feature.body ? <MarketingRichText value={feature.body} className="mt-2 text-sm leading-7 text-[#6c757d]" /> : null}
                <MarketingImage url={feature.imageUrl} alt={feature.title} className="mt-5" />
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <WhyAlifBento title={config.whyAlif.title} subtitle={config.whyAlif.subtitle} items={config.whyAlif.items} />

      {courses.length > 0 ? (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">دورات متاحة للبدء فوراً</h2>
              <p className="mt-2 text-base text-[#6c757d]">اختر الدورة المناسبة لمستوى الطالب.</p>
            </div>
            <PublicLink
              href="/individuals"
              className="rounded-xl border border-[#c7d2fe] bg-white px-4 py-2 text-sm font-bold text-[#4f46e5] hover:bg-[#eef2ff]"
            >
              كل الدورات
            </PublicLink>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {courses.slice(0, 3).map((course) => (
              <PublicLink
                key={course.id}
                href={courseUrl(course.slug ?? course.id)}
                className="rounded-2xl border border-[#c7d2fe] bg-white p-5 text-right shadow-sm transition-all hover:shadow-md"
              >
                {course.coverUrl ? (
                  <img src={course.coverUrl} alt={course.title} loading="lazy" className="mb-4 h-32 w-full rounded-xl object-cover" />
                ) : null}
                <h3 className="text-base font-bold text-[#1e1b4b]">{course.title}</h3>
                <p className="mt-1 text-xs text-[#6c757d]">{course.lengthLabel} · {course.lessonCount} درس</p>
                <p className="mt-3 text-base font-bold text-[#4f46e5]">{formatHalalas(course.pricing.totalHalalas)}</p>
              </PublicLink>
            ))}
          </div>
        </section>
      ) : null}

      <MarketingCtaBand
        title="جاهز للبدء؟"
        subtitle="أنشئ حساباً واحداً لأسرتك، وأضف الطلاب وابدأ الدروس في دقائق."
        ctaLabel="إنشاء حساب للأفراد"
        ctaHref="/individuals/signup"
      />
    </div>
  );
}
