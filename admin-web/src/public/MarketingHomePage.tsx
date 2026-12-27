import type { MarketingConfig } from './marketing';
import { go } from './marketing';
import { AudienceBento, MarketingCtaBand, MarketingImage, WhyAlifBento } from './MarketingSections';

export function MarketingHomePage({ config }: { config: MarketingConfig }) {
  const { hero, whyAlif, individualsSection, schoolsSection } = config;
  return (
    <div className="space-y-16">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-6 py-12 text-white md:px-12 md:py-16">
        <div className={`grid grid-cols-1 items-center gap-10 ${hero.imageUrl ? 'md:grid-cols-12' : ''}`}>
          <div className={hero.imageUrl ? 'space-y-6 md:col-span-6' : 'max-w-3xl space-y-6'}>
            {hero.eyebrow ? (
              <span className="inline-block rounded-full bg-white/15 px-4 py-1.5 text-xs font-bold">
                {hero.eyebrow}
              </span>
            ) : null}
            <h1 className="text-3xl font-bold leading-tight md:text-5xl">{hero.title}</h1>
            {hero.subtitle ? <p className="text-base leading-8 text-white/85 md:text-lg">{hero.subtitle}</p> : null}
            <div className="flex flex-wrap items-center gap-3">
              {hero.primaryCta.label ? (
                <button
                  type="button"
                  onClick={() => go(hero.primaryCta.href || '/for-individuals')}
                  className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#312e81] transition-colors hover:bg-[#eef2ff]"
                >
                  {hero.primaryCta.label}
                </button>
              ) : null}
              {hero.secondaryCta.label ? (
                <button
                  type="button"
                  onClick={() => go(hero.secondaryCta.href || '/for-schools')}
                  className="rounded-xl border border-white/40 bg-white/10 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-white/20"
                >
                  {hero.secondaryCta.label}
                </button>
              ) : null}
            </div>
          </div>
          {hero.imageUrl ? (
            <div className="md:col-span-6">
              <MarketingImage url={hero.imageUrl} alt={hero.title} className="border-white/30" />
            </div>
          ) : null}
        </div>
      </section>

      <WhyAlifBento title={whyAlif.title} subtitle={whyAlif.subtitle} items={whyAlif.items} />

      <div className="space-y-8">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">اختر مسارك في ألف</h2>
          <p className="mt-2 text-base text-[#6c757d]">
            تجربة مصمّمة للعائلات التي تبدأ اليوم، وللمدارس التي تدير التعلّم على نطاق واسع.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <AudienceBento section={individualsSection} accent="indigo" />
          <AudienceBento section={schoolsSection} accent="violet" />
        </div>
      </div>

      <MarketingCtaBand
        title="ابدأ تعلّم العربية مع ألف"
        subtitle="تصفّح الدورات المتاحة، أو تواصل مع فريقنا لبدء تجربة مدرستك."
        ctaLabel="استعرض الدورات"
        ctaHref="/individuals"
      />
    </div>
  );
}
