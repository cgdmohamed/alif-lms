import type { AudienceSection, Feature } from './marketing';
import { go } from './marketing';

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
      src={url}
      alt={alt}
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
    <section className="space-y-6">
      <div className="max-w-2xl">
        <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">{title}</h2>
        {subtitle ? <p className="mt-2 text-base text-[#6c757d]">{subtitle}</p> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {items.map((item, index) => (
          <article
            key={`${item.title}-${index}`}
            className={`flex flex-col justify-between overflow-hidden rounded-2xl border border-[#c7d2fe] bg-white p-6 shadow-sm ${
              index === 0
                ? 'bg-gradient-to-bl from-[#eef2ff] to-white md:col-span-7'
                : BENTO_SPANS[index % BENTO_SPANS.length]
            }`}
          >
            <div className="space-y-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#eef2ff] text-sm font-bold text-[#4f46e5]">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h3 className="text-lg font-bold text-[#1e1b4b]">{item.title}</h3>
              {item.body ? <p className="text-sm leading-7 text-[#6c757d]">{item.body}</p> : null}
            </div>
            <MarketingImage url={item.imageUrl} alt={item.title} className="mt-5" />
          </article>
        ))}
      </div>
    </section>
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
  return (
    <section
      className={`overflow-hidden rounded-3xl border border-[#c7d2fe] p-6 shadow-sm md:p-10 ${
        featured
          ? 'bg-gradient-to-bl from-[#eef2ff] via-white to-white'
          : 'bg-gradient-to-bl from-[#f5f3ff] via-white to-white'
      }`}
    >
      <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-12">
        <div className="space-y-5 md:col-span-6">
          <span
            className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
              featured ? 'bg-[#4f46e5]/10 text-[#4f46e5]' : 'bg-[#7c3aed]/10 text-[#7c3aed]'
            }`}
          >
            {featured ? 'مسار الأفراد والعائلات' : 'مسار المدارس'}
          </span>
          <h2 className="text-2xl font-bold text-[#1e1b4b] md:text-3xl">{section.title}</h2>
          {section.subtitle ? <p className="text-base leading-8 text-[#6c757d]">{section.subtitle}</p> : null}
          {section.features.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {section.features.map((feature, index) => (
                <div key={`${feature.title}-${index}`} className="rounded-xl border border-[#c7d2fe]/80 bg-white/80 p-4">
                  <h3 className="text-sm font-bold text-[#1e1b4b]">{feature.title}</h3>
                  {feature.body ? <p className="mt-1 text-xs leading-6 text-[#6c757d]">{feature.body}</p> : null}
                </div>
              ))}
            </div>
          ) : null}
          {section.ctaLabel ? (
            <button
              type="button"
              onClick={() => go(section.ctaHref)}
              className={`rounded-xl px-5 py-3 text-sm font-bold text-white transition-colors ${
                featured ? 'bg-[#4f46e5] hover:bg-[#312e81]' : 'bg-[#7c3aed] hover:bg-[#5b21b6]'
              }`}
            >
              {section.ctaLabel}
            </button>
          ) : null}
        </div>
        <div className="md:col-span-6">
          <MarketingImage url={section.imageUrl} alt={section.title} />
        </div>
      </div>
      {section.features.some((f) => f.imageUrl) ? (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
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
  ctaLabel,
  ctaHref,
}: {
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
}) {
  return (
    <section className="rounded-3xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-6 py-10 text-center text-white md:px-10">
      <h2 className="text-2xl font-bold md:text-3xl">{title}</h2>
      {subtitle ? <p className="mx-auto mt-3 max-w-2xl text-white/85">{subtitle}</p> : null}
      {ctaLabel ? (
        <button
          type="button"
          onClick={() => go(ctaHref)}
          className="mt-6 rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#312e81] transition-colors hover:bg-[#eef2ff]"
        >
          {ctaLabel}
        </button>
      ) : null}
    </section>
  );
}
