import { ArrowLeft } from 'lucide-react';
import { marketingMediaUrl, type MarketingConfig, type PartnerLogo, type ShowcaseSection } from './marketing';
import { PublicLink } from './PublicLink';
import { MarketingRichText } from './MarketingRichText';

function LogoTile({ logo, decorative }: { logo: PartnerLogo; decorative: boolean }) {
  const image = (
    <img
      src={marketingMediaUrl(logo.imageUrl) ?? undefined}
      alt={decorative ? '' : logo.name}
      loading="lazy"
      className="max-h-11 max-w-36 object-contain"
    />
  );
  const classes = 'flex h-20 w-44 shrink-0 items-center justify-center rounded-2xl border border-[#e2e8f0] bg-white px-5 transition-colors hover:border-[#a5b4fc]';
  if (!logo.href) return <div className={classes}>{image}</div>;
  const internal = logo.href.startsWith('/') && !logo.href.startsWith('/admin');
  const linkProps = {
    tabIndex: decorative ? -1 : undefined,
    'aria-label': decorative ? undefined : logo.name,
    className: classes,
  };
  return internal ? (
    <PublicLink href={logo.href} {...linkProps}>{image}</PublicLink>
  ) : (
    <a
      href={logo.href}
      target="_blank"
      rel="noopener noreferrer"
      {...linkProps}
    >
      {image}
    </a>
  );
}

function LogoRow({ logos, reverse }: { logos: PartnerLogo[]; reverse: boolean }) {
  // Make each half of the track wide enough for a seamless, viewport-filling loop.
  const repeated = Array.from({ length: Math.max(1, Math.ceil(8 / logos.length)) }, () => logos).flat();
  return (
    <div className="partner-marquee overflow-hidden" aria-label={reverse ? 'شركاء إضافيون' : 'شركاؤنا'}>
      <div className={`partner-marquee-track flex w-max ${reverse ? 'partner-marquee-reverse' : ''}`}>
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1 ? true : undefined} className={`flex shrink-0 gap-4 px-2 ${copy === 1 ? 'partner-marquee-copy' : ''}`}>
            {repeated.map((logo, index) => (
              <div key={`${copy}-${index}`} aria-hidden={copy === 1 || index >= logos.length ? true : undefined}>
                <LogoTile logo={logo} decorative={copy === 1 || index >= logos.length} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PartnersMarquee({ partners }: { partners: MarketingConfig['partners'] }) {
  const logos = partners.logos.filter((logo) => logo.imageUrl && logo.name);
  if (!logos.length) return null;
  const first = logos.filter((_, index) => index % 2 === 0);
  const second = logos.filter((_, index) => index % 2 === 1);
  return (
    <section id="partners" aria-label={partners.title || 'شركاؤنا'} className="scroll-mt-24 overflow-hidden bg-white py-12">
      {partners.title ? <h2 className="mb-8 px-4 text-center text-2xl font-bold text-[#1e1b4b] md:text-3xl">{partners.title}</h2> : null}
      <div className="space-y-4">
        <LogoRow logos={first} reverse={false} />
        <LogoRow logos={second.length ? second : first} reverse />
      </div>
    </section>
  );
}

export function ShowcaseSections({ sections }: { sections: ShowcaseSection[] }) {
  const published = sections.filter((section) => section.imageUrl && section.title);
  if (!published.length) return null;
  return (
    <div id="showcase" className="scroll-mt-24 space-y-6">
      {published.map((section, index) => {
        const imageLeft = section.imageSide === 'left';
        return (
          <section
            key={`${section.title}-${index}`}
            className={`grid min-w-0 items-center gap-8 overflow-hidden rounded-3xl border border-[#c7d2fe] px-6 py-8 md:grid-cols-2 md:gap-12 md:px-10 md:py-12 ${index % 2 ? 'bg-white' : 'bg-gradient-to-bl from-[#f5f3ff] to-white'}`}
          >
            <div className={`order-1 min-w-0 space-y-5 ${imageLeft ? 'md:order-1' : 'md:order-2'}`}>
              <h2 className="text-2xl font-bold leading-snug text-[#1e1b4b] md:text-3xl">{section.title}</h2>
              {section.body ? <MarketingRichText value={section.body} className="text-base leading-8 text-[#475569]" /> : null}
              {section.ctaLabel && section.ctaHref ? (
                <PublicLink href={section.ctaHref} className="inline-flex items-center gap-2 rounded-xl bg-[#4f46e5] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#312e81]">
                  {section.ctaLabel}<ArrowLeft aria-hidden="true" className="h-4 w-4" />
                </PublicLink>
              ) : null}
            </div>
            <div className={`order-2 flex min-w-0 items-center justify-center ${imageLeft ? 'md:order-2' : 'md:order-1'}`}>
              <img
                src={marketingMediaUrl(section.imageUrl) ?? undefined}
                alt={`لقطة شاشة: ${section.title}`}
                loading="lazy"
                className="h-auto max-h-[440px] w-full object-contain"
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}
