import { useState } from 'react';
import type { MarketingConfig } from './marketing';
import { go, marketingMediaUrl } from './marketing';
import { MarketingRichText } from './MarketingRichText';
import { PartnersMarquee, ShowcaseSections } from './HomeExtras';
import {
  AudienceBento,
  AudienceToggle,
  MarketingCtaBand,
  WhyAlifBento,
  type AudienceKey,
} from './MarketingSections';

export function MarketingHomePage({ config }: { config: MarketingConfig }) {
  const { hero, whyAlif, individualsSection, schoolsSection } = config;
  const [audience, setAudience] = useState<AudienceKey>('individuals');
  const hasMedia = Boolean(hero.videoUrl || hero.imageUrl);

  return (
    <div>
      <section className="relative isolate flex min-h-[560px] items-center justify-center overflow-hidden md:min-h-[680px]">
        {hero.videoUrl ? (
          <video
            autoPlay
            muted
            loop
            playsInline
            poster={marketingMediaUrl(hero.imageUrl) ?? undefined}
            src={marketingMediaUrl(hero.videoUrl) ?? undefined}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : hero.imageUrl ? (
          <img src={marketingMediaUrl(hero.imageUrl) ?? undefined} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-l from-[#4f46e5] to-[#312e81]" />
        )}
        <div
          aria-hidden
          className={`absolute inset-0 ${
            hasMedia
              ? 'bg-gradient-to-b from-[#1e1b4b]/65 via-[#1e1b4b]/50 to-[#1e1b4b]/75'
              : 'bg-[#1e1b4b]/10'
          }`}
        />

        <div className="relative z-10 mx-auto flex max-w-3xl flex-col items-center space-y-6 px-6 py-20 text-center text-white">
          {hero.eyebrow ? (
            <span className="inline-block rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-bold backdrop-blur-sm">
              {hero.eyebrow}
            </span>
          ) : null}
          <h1 className="text-3xl font-bold leading-tight drop-shadow-sm md:text-5xl lg:text-6xl">
            {hero.title}
          </h1>
          {hero.subtitle ? (
            <MarketingRichText value={hero.subtitle} className="max-w-2xl text-base leading-8 text-white/90 drop-shadow-sm md:text-lg" />
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {hero.primaryCta.label ? (
              <button
                type="button"
                onClick={() => go(hero.primaryCta.href || '/for-individuals')}
                className="rounded-xl bg-white px-7 py-3 text-sm font-bold text-[#312e81] shadow-lg transition-all hover:-translate-y-0.5 hover:bg-[#eef2ff]"
              >
                {hero.primaryCta.label}
              </button>
            ) : null}
            {hero.secondaryCta.label ? (
              <button
                type="button"
                onClick={() => go(hero.secondaryCta.href || '/for-schools')}
                className="rounded-xl border border-white/45 bg-white/15 px-7 py-3 text-sm font-bold text-white backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:bg-white/25"
              >
                {hero.secondaryCta.label}
              </button>
            ) : null}
          </div>
        </div>
      </section>
      <PartnersMarquee partners={config.partners} />

      <div className="mx-auto w-full max-w-6xl space-y-16 px-4 pt-16">
      <ShowcaseSections sections={config.showcaseSections} />
      <WhyAlifBento title={whyAlif.title} subtitle={whyAlif.subtitle} items={whyAlif.items} />

      <div className="space-y-8">
        <div className="space-y-3 text-center">
          <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">اختر مسارك في ألف</h2>
          <p className="mx-auto max-w-2xl text-base text-[#6c757d]">
            تجربة مصمّمة للعائلات التي تبدأ اليوم، وللمدارس التي تدير التعلّم على نطاق واسع.
          </p>
        </div>
        <AudienceToggle value={audience} onChange={setAudience} />
        <div key={audience} className="transition-opacity duration-300">
          <AudienceBento
            section={audience === 'individuals' ? individualsSection : schoolsSection}
            accent={audience === 'individuals' ? 'indigo' : 'violet'}
          />
        </div>
      </div>

      <MarketingCtaBand
        title="ابدأ تعلّم العربية مع ألف"
        subtitle="تصفّح الدورات المتاحة، أو تعرّف على حلول ألف للمدارس."
        ctaLabel="استعرض الدورات"
        ctaHref="/individuals"
      />
      </div>
    </div>
  );
}
