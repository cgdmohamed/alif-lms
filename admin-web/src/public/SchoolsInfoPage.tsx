import { ArrowLeft, BarChart3, BookOpen, School, UsersRound, type LucideIcon } from 'lucide-react';
import type { MarketingConfig } from './marketing';
import { PublicLink } from './PublicLink';
import { PublicPageMeta } from './seo';
import { pageMeta } from './pageMeta';
import { MarketingImage, WhyAlifBento } from './MarketingSections';
import { MarketingRichText } from './MarketingRichText';

const adminPillars = [
  { title: 'إدارة الطلاب والصفوف', body: 'تنظيم الطلاب والصفوف والمعلمين من مكان واحد مع صلاحيات واضحة.' },
  { title: 'التراخيص والمستحقات', body: 'متابعة الاشتراكات والتراخيص وطلبات المدارس بدقة.' },
  { title: 'التقارير والمتابعة', body: 'رؤية واضحة لتقدم المتعلمين وأداء الصفوف لاتخاذ القرار.' },
  { title: 'المحتوى واللقاءات', body: 'إتاحة المكتبة والدروس واللقاءات المباشرة داخل بيئة منظمة.' },
];
const pillarIcons: LucideIcon[] = [School, UsersRound, BookOpen, BarChart3];

export function SchoolsInfoPage({ config }: { config: MarketingConfig }) {
  const section = config.schoolsSection;
  return (
    <div className="space-y-16 pt-8">
      <PublicPageMeta {...pageMeta('for-schools', config)} />
      <section className="overflow-hidden rounded-3xl bg-gradient-to-l from-[#7c3aed] to-[#312e81] px-6 py-12 text-white md:px-12 md:py-16">
        <div className={`grid grid-cols-1 items-center gap-10 ${section.imageUrl ? 'md:grid-cols-12' : ''}`}>
          <div className={section.imageUrl ? 'space-y-6 md:col-span-6' : 'max-w-3xl space-y-6'}>
            <span className="inline-block rounded-full bg-white/15 px-4 py-1.5 text-xs font-bold">
              {section.eyebrow || 'للمدارس والمؤسسات التعليمية'}
            </span>
            <h1 className="text-3xl font-bold leading-tight md:text-5xl">{section.title}</h1>
            {section.subtitle ? <MarketingRichText value={section.subtitle} className="text-base leading-8 text-white/85 md:text-lg" /> : null}
            <div className="flex flex-wrap gap-3">
              {section.ctaLabel ? (
                <PublicLink
                  href={section.ctaHref && section.ctaHref !== '/for-schools' ? section.ctaHref : '/contact?audience=school'}
                  className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#312e81] transition-colors hover:bg-[#eef2ff]"
                >
                  {section.ctaLabel}
                </PublicLink>
              ) : null}
              <PublicLink
                href={section.secondaryCtaHref || '/contact?audience=school'}
                className="rounded-xl border border-white/40 px-6 py-3 text-sm font-bold text-white hover:bg-white/10"
              >
                {section.secondaryCtaLabel || 'اطلب عرضاً لمدرستك'}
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
            <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">لماذا تختار ألف لمدرستك؟</h2>
            <p className="mt-2 text-base text-[#6c757d]">أدوات عملية تختصر الوقت وتُبقي التعلّم منظّماً.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {section.features.map((feature, index) => (
              <article
                key={`${feature.title}-${index}`}
                className={`overflow-hidden rounded-2xl border border-[#c7d2fe] bg-white p-6 shadow-sm ${
                  index === 0 ? 'md:col-span-7 bg-gradient-to-bl from-[#f5f3ff] to-white' : 'md:col-span-5'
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

      <section className="space-y-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">لوحة إدارة واحدة للمدرسة</h2>
          <p className="mt-2 text-base text-[#6c757d]">من التسجيل إلى المتابعة اليومية، كل شيء في واجهة عربية واضحة.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {adminPillars.map((pillar, index) => {
            const Icon = pillarIcons[index % pillarIcons.length];
            return (
              <article key={pillar.title} className="rounded-2xl border border-[#c7d2fe] bg-white p-5 shadow-sm">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#f5f3ff] text-[#7c3aed]">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <h3 className="mt-3 text-base font-bold text-[#1e1b4b]">{pillar.title}</h3>
                <p className="mt-1 text-xs leading-6 text-[#6c757d]">{pillar.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <WhyAlifBento title={config.whyAlif.title} subtitle={config.whyAlif.subtitle} items={config.whyAlif.items} />
      <div className="rounded-2xl bg-white p-8 text-center">
        <h2 className="text-2xl font-bold text-[#1e1b4b]">هل تريد معرفة كيف يناسب ألف مدرستك؟</h2>
        <PublicLink href="/contact?audience=school" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#4f46e5] px-6 py-3 font-bold text-white hover:bg-[#312e81]">
          طلب عرض للمدارس <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </PublicLink>
      </div>
    </div>
  );
}
