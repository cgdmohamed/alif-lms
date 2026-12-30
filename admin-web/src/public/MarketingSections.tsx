import { ArrowLeft, BookOpen, CircleCheck, GraduationCap, School, Sparkles, UsersRound, type LucideIcon } from 'lucide-react';
import type { AudienceSection, Feature } from './marketing';
import { marketingMediaUrl } from './marketing';
import { PublicLink } from './PublicLink';
import { MarketingRichText } from './MarketingRichText';

export type AudienceKey = 'individuals' | 'schools';

/** Screenshots are uploaded already framed; render the image as-is, no CSS bezel. */
export function MarketingImage({
  url,
  alt,
  className = '',
}: {
  url: string | null;
  alt: string;
  className?: string;
}) {
  if (!url) return null;
  return (
    <img
      src={marketingMediaUrl(url) ?? undefined}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`h-auto w-full rounded-2xl border border-[#c7d2fe] object-cover shadow-[0_18px_45px_-22px_rgba(49,46,129,0.55)] ${className}`}
    />
  );
}

const BENTO_SPANS = [
  'md:col-span-7',
  'md:col-span-5',
  'md:col-span-4',
  'md:col-span-4',
  'md:col-span-4',
  'md:col-span-6',
  'md:col-span-6',
  'md:col-span-5',
  'md:col-span-7',
  'md:col-span-4',
  'md:col-span-4',
  'md:col-span-4',
];
const featureIcons: LucideIcon[] = [Sparkles, BookOpen, UsersRound, GraduationCap, School];

export function WhyAlifBento({
  title,
  subtitle,
  items,
}: {
  title: string;
  subtitle: string;
  items: Feature[];
}) {
  if (!title && !subtitle && items.length === 0) return null;
  return (
    <section id="why-alif" className="scroll-mt-24 space-y-6">
      <div className="max-w-2xl">
        <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">{title}</h2>
        {subtitle ? <MarketingRichText value={subtitle} className="mt-2 text-base leading-8 text-[#6c757d]" /> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {items.map((item, index) => {
          const Icon = featureIcons[index % featureIcons.length];
          return (
            <article
              key={`${item.title}-${index}`}
              className={`flex flex-col justify-between overflow-hidden rounded-2xl border border-[#c7d2fe] bg-white p-6 shadow-sm transition-shadow hover:shadow-md ${
                index === 0
                  ? 'bg-gradient-to-bl from-[#eef2ff] to-white md:col-span-7'
                  : BENTO_SPANS[index % BENTO_SPANS.length]
              }`}
            >
              <div className="space-y-3">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#4f46e5]/10 text-[#4f46e5]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="text-lg font-bold text-[#1e1b4b]">{item.title}</h3>
                {item.body ? <MarketingRichText value={item.body} className="text-sm leading-7 text-[#6c757d]" /> : null}
              </div>
              <MarketingImage url={item.imageUrl} alt={item.title} className="mt-5" />
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function AudienceToggle({
  value,
  onChange,
}: {
  value: AudienceKey;
  onChange: (next: AudienceKey) => void;
}) {
  const tabs: Array<{ key: AudienceKey; label: string }> = [
    { key: 'individuals', label: 'للأفراد والعائلات' },
    { key: 'schools', label: 'للمدارس' },
  ];
  return (
    <div className="flex justify-center">
      <div
        role="tablist"
        aria-label="اختر المسار"
        className="inline-flex items-center gap-1 rounded-full border border-[#c7d2fe] bg-white p-1.5 shadow-sm"
      >
        {tabs.map((tab) => {
          const active = value === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.key)}
              className={`rounded-full px-6 py-2.5 text-sm font-bold transition-all ${
                active
                  ? 'bg-gradient-to-l from-[#4f46e5] to-[#312e81] text-white shadow-sm'
                  : 'text-[#6c757d] hover:bg-[#eef2ff] hover:text-[#312e81]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AudienceBento({
  section,
  accent = 'indigo',
}: {
  section: AudienceSection;
  accent?: 'indigo' | 'violet';
}) {
  const featured = accent === 'indigo';
  const eyebrow = section.eyebrow || (featured ? 'للأفراد والعائلات' : 'للمدارس');
  return (
    <section
      role="tabpanel"
      className={`relative overflow-hidden rounded-3xl border border-[#c7d2fe] p-6 shadow-sm md:p-10 ${
        featured
          ? 'bg-gradient-to-bl from-[#eef2ff] via-white to-white'
          : 'bg-gradient-to-bl from-[#f5f3ff] via-white to-white'
      }`}
    >
      <div
        aria-hidden
        className={`pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full blur-3xl ${
          featured ? 'bg-[#4f46e5]/10' : 'bg-[#7c3aed]/10'
        }`}
      />
      <div className="relative grid grid-cols-1 items-center gap-8 md:grid-cols-12 md:gap-10">
        <div className="space-y-5 md:col-span-6">
          <span
            className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
              featured ? 'bg-[#4f46e5]/10 text-[#4f46e5]' : 'bg-[#7c3aed]/10 text-[#7c3aed]'
            }`}
          >
            {eyebrow}
          </span>
          <h2 className="text-2xl font-bold leading-snug text-[#1e1b4b] md:text-3xl lg:text-4xl">
            {section.title}
          </h2>
          {section.subtitle ? <MarketingRichText value={section.subtitle} className="text-base leading-8 text-[#6c757d]" /> : null}
          {section.features.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {section.features.map((feature, index) => (
                <div
                  key={`${feature.title}-${index}`}
                  className="rounded-xl border border-[#c7d2fe]/80 bg-white/85 p-4 shadow-[0_3px_6px_rgb(5_4_94/0.05)]"
                >
                  <div className="flex items-start gap-2.5">
                    <CircleCheck
                      aria-hidden="true"
                      className={`mt-0.5 h-5 w-5 shrink-0 ${featured ? 'text-[#4f46e5]' : 'text-[#7c3aed]'}`}
                    />
                    <div>
                      <h3 className="text-sm font-bold text-[#1e1b4b]">{feature.title}</h3>
                      {feature.body ? <MarketingRichText value={feature.body} className="mt-1 text-xs leading-6 text-[#6c757d]" /> : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {section.ctaLabel ? (
              <PublicLink
                href={section.ctaHref}
                className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white transition-all hover:-translate-y-0.5 ${
                  featured
                    ? 'bg-[#4f46e5] hover:bg-[#312e81]'
                    : 'bg-[#7c3aed] hover:bg-[#5b21b6]'
                }`}
              >
                {section.ctaLabel}
                <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              </PublicLink>
            ) : null}
            {section.secondaryCtaLabel ? (
              <PublicLink
                href={section.secondaryCtaHref || section.ctaHref}
                className={`inline-flex items-center gap-2 rounded-xl border px-6 py-3 text-sm font-bold transition-all hover:-translate-y-0.5 ${
                  featured
                    ? 'border-[#4f46e5]/30 bg-white text-[#4f46e5] hover:bg-[#eef2ff]'
                    : 'border-[#7c3aed]/30 bg-white text-[#7c3aed] hover:bg-[#f5f3ff]'
                }`}
              >
                {section.secondaryCtaLabel}
              </PublicLink>
            ) : null}
          </div>
        </div>
        <div className="md:col-span-6">
          <MarketingImage url={section.imageUrl} alt={section.title} />
        </div>
      </div>
      {section.features.some((f) => f.imageUrl) ? (
        <div className="relative mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {section.features.map((feature, index) => (
            <MarketingImage key={index} url={feature.imageUrl} alt={feature.title} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function MarketingCtaBand({
  title,
  subtitle,
  primaryLabel,
  primaryHref,
  secondaryLabel,
  secondaryHref,
  ctaLabel,
  ctaHref,
}: {
  title: string;
  subtitle: string;
  primaryLabel?: string;
  primaryHref?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  const primary = primaryLabel ?? ctaLabel ?? '';
  const primaryLink = primaryHref ?? ctaHref ?? '';
  return (
    <section className="rounded-3xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-6 py-10 text-center text-white md:px-10">
      <h2 className="text-2xl font-bold md:text-3xl">{title}</h2>
      {subtitle ? <MarketingRichText value={subtitle} className="mx-auto mt-3 max-w-2xl leading-8 text-white/85" /> : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {primary && primaryLink ? (
          <PublicLink
            href={primaryLink}
            rel={/login|signup|orders/.test(primaryLink) ? 'nofollow' : undefined}
            className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#312e81] transition-colors hover:bg-[#eef2ff]"
          >
            {primary}
          </PublicLink>
        ) : null}
        {secondaryLabel && secondaryHref ? (
          <PublicLink
            href={secondaryHref}
            rel={/login|signup|orders/.test(secondaryHref) ? 'nofollow' : undefined}
            className="rounded-xl border border-white/45 bg-white/10 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-white/20"
          >
            {secondaryLabel}
          </PublicLink>
        ) : null}
      </div>
    </section>
  );
}
