import { useState } from 'react';
import type { MarketingConfig } from './marketing';
import { marketingMediaUrl } from './marketing';
import { PublicLink } from './PublicLink';
import { PublicPageMeta } from './seo';
import { pageMeta } from './pageMeta';
import { MarketingRichText } from './MarketingRichText';
import { PartnersMarquee, ShowcaseSections } from './HomeExtras';
import {
  AudienceBento,
  AudienceToggle,
  MarketingCtaBand,
  WhyAlifBento,
  type AudienceKey,
} from './MarketingSections';

function LearningJourney({ config }: { config: MarketingConfig['learningJourney'] }) {
  if (!config?.steps?.length) return null;
  return (
    <section id="learning-journey" className="space-y-8">
      <div className="mx-auto max-w-3xl space-y-3 text-center">
        <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">{config.title}</h2>
        {config.subtitle ? <MarketingRichText value={config.subtitle} className="text-base leading-8 text-[#6c757d]" /> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
        {config.steps.map((step, index) => (
          <article key={`${step.title}-${index}`} className="relative rounded-2xl border border-[#c7d2fe] bg-white p-5 shadow-sm">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#4f46e5]/10 text-sm font-bold text-[#4f46e5]">
              {String(index + 1).padStart(2, '0')}
            </span>
            <h3 className="mt-4 text-base font-bold text-[#1e1b4b]">{step.title}</h3>
            {step.body ? <MarketingRichText value={step.body} className="mt-2 text-sm leading-7 text-[#6c757d]" /> : null}
          </article>
        ))}
      </div>
      {config.ctaLabel ? (
        <div className="text-center">
          <PublicLink href={config.ctaHref || '/individuals'} className="rounded-xl bg-[#4f46e5] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#312e81]">
            {config.ctaLabel}
          </PublicLink>
        </div>
      ) : null}
    </section>
  );
}

function AppDownloadSection({ config }: { config: MarketingConfig['appDownload'] }) {
  const links = [
    { label: config.appStoreLabel, href: config.appStoreHref },
    { label: config.googlePlayLabel, href: config.googlePlayHref },
    { label: config.webLabel, href: config.webHref, primary: true },
  ].filter((item) => item.label);
  if (!config.title && !config.subtitle && links.length === 0) return null;
  return (
    <section id="apps" className="grid grid-cols-1 items-center gap-8 overflow-hidden rounded-3xl border border-[#c7d2fe] bg-gradient-to-bl from-[#eef2ff] to-white p-6 md:grid-cols-2 md:p-10">
      <div className="space-y-5">
        {config.eyebrow ? <span className="inline-block rounded-full bg-[#4f46e5]/10 px-3 py-1 text-xs font-bold text-[#4f46e5]">{config.eyebrow}</span> : null}
        <h2 className="text-2xl font-bold leading-snug text-[#1e1b4b] md:text-3xl">{config.title}</h2>
        {config.subtitle ? <MarketingRichText value={config.subtitle} className="text-base leading-8 text-[#6c757d]" /> : null}
        <div className="flex flex-wrap gap-3">
          {links.map((item) => (
            <PublicLink
              key={item.label}
              href={item.href}
              target={/^https?:\/\//i.test(item.href) ? '_blank' : undefined}
              rel={/^https?:\/\//i.test(item.href) ? 'noopener noreferrer' : undefined}
              className={item.primary ? 'rounded-xl bg-[#4f46e5] px-5 py-3 text-sm font-bold text-white hover:bg-[#312e81]' : 'rounded-xl border border-[#c7d2fe] bg-white px-5 py-3 text-sm font-bold text-[#312e81] hover:bg-[#eef2ff]'}
            >
              {item.label}
            </PublicLink>
          ))}
        </div>
        <p className="text-xs text-[#6c757d]">تظهر أزرار التحميل بحسب المتاجر والمنصات المتاحة فعليًا.</p>
      </div>
      <div className="flex items-center justify-center">
        {config.imageUrl ? (
          <img src={marketingMediaUrl(config.imageUrl) ?? undefined} alt={config.title} loading="lazy" decoding="async" className="h-auto max-h-[420px] w-full rounded-2xl object-contain" />
        ) : (
          <div className="flex min-h-56 w-full items-center justify-center rounded-2xl border border-dashed border-[#c7d2fe] bg-white/60 p-8 text-center text-sm text-[#6c757d]">
            أضف صورة واجهات التطبيق من إعدادات التسويق.
          </div>
        )}
      </div>
    </section>
  );
}

export function MarketingHomePage({ config }: { config: MarketingConfig }) {
  const { hero, whyAlif, individualsSection, schoolsSection } = config;
  const [audience, setAudience] = useState<AudienceKey>('individuals');
  const hasMedia = Boolean(hero.videoUrl || hero.imageUrl);

  return (
    <div>
      <PublicPageMeta {...pageMeta('home', config)} />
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
          <img src={marketingMediaUrl(hero.imageUrl) ?? undefined} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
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

        <div className="relative z-10 mx-auto flex max-w-4xl flex-col items-center space-y-6 px-6 py-20 text-center text-white">
          {hero.eyebrow ? (
            <span className="inline-block rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-bold backdrop-blur-sm">
              {hero.eyebrow}
            </span>
          ) : null}
          <h1 className="text-3xl font-bold leading-tight drop-shadow-sm md:text-5xl lg:text-6xl">
            {hero.title}
          </h1>
          {hero.subtitle ? (
            <MarketingRichText value={hero.subtitle} className="max-w-3xl text-base leading-8 text-white/90 drop-shadow-sm md:text-lg" />
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {hero.primaryCta.label ? (
              <PublicLink
                href={hero.primaryCta.href || '/individuals'}
                className="rounded-xl bg-white px-7 py-3 text-sm font-bold text-[#312e81] shadow-lg transition-all hover:-translate-y-0.5 hover:bg-[#eef2ff]"
              >
                {hero.primaryCta.label}
              </PublicLink>
            ) : null}
            {hero.secondaryCta.label ? (
              <PublicLink
                href={hero.secondaryCta.href || '/for-schools'}
                className="rounded-xl border border-white/45 bg-white/15 px-7 py-3 text-sm font-bold text-white backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:bg-white/25"
              >
                {hero.secondaryCta.label}
              </PublicLink>
            ) : null}
          </div>
        </div>
      </section>
      <PartnersMarquee partners={config.partners} />

      <div className="mx-auto w-full max-w-6xl space-y-16 px-4 pt-16">
      <ShowcaseSections sections={config.showcaseSections} />
      <LearningJourney config={config.learningJourney} />
      <WhyAlifBento title={whyAlif.title} subtitle={whyAlif.subtitle} items={whyAlif.items} />

      <div className="space-y-8">
        <div className="space-y-3 text-center">
          <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">اختر المسار المناسب لك</h2>
          <p className="mx-auto max-w-2xl text-base text-[#6c757d]">
            برامج تدريبية تفاعلية للأفراد والأسر، وحلول تعليمية متكاملة للمدارس.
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

      <AppDownloadSection config={config.appDownload} />

      <MarketingCtaBand
        title={config.finalCta.title}
        subtitle={config.finalCta.subtitle}
        primaryLabel={config.finalCta.primaryCta.label}
        primaryHref={config.finalCta.primaryCta.href}
        secondaryLabel={config.finalCta.secondaryCta.label}
        secondaryHref={config.finalCta.secondaryCta.href}
      />
      </div>
    </div>
  );
}
