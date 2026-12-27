import { storeApi, storefrontMediaUrl } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';

export type Cta = { label: string; href: string };
export type Feature = { title: string; body: string; imageUrl: string | null };
export type AudienceSection = {
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  imageUrl: string | null;
  features: Feature[];
};
export type ShowcaseSection = {
  title: string;
  body: string;
  imageUrl: string | null;
  imageSide: 'left' | 'right';
  ctaLabel: string;
  ctaHref: string;
};
export type PartnerLogo = { name: string; imageUrl: string | null; href: string };
export type MarketingConfig = {
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: Cta;
    secondaryCta: Cta;
    imageUrl: string | null;
    videoUrl: string | null;
  };
  partners: { title: string; logos: PartnerLogo[] };
  showcaseSections: ShowcaseSection[];
  whyAlif: { title: string; subtitle: string; items: Feature[] };
  individualsSection: AudienceSection;
  schoolsSection: AudienceSection;
  footer: {
    bio: string;
    contact: { phone: string; email: string; address: string };
    linkedinUrl: string;
    xUrl: string;
    instagramUrl: string;
  };
  legal: { terms: string; privacy: string };
  about: { title: string; body: string; imageUrl: string | null };
  faq: Array<{ category: string; question: string; answer: string }>;
};

/** Uploaded files live on the API; bundled /brand assets stay on the web origin. */
export function marketingMediaUrl(value: string | null): string | null {
  return value?.startsWith('/media/') ? storefrontMediaUrl(value) : value;
}

/** Public endpoint; no staff or customer token required. */
export function loadMarketingConfig(): Promise<MarketingConfig> {
  return storeApi<{ config: MarketingConfig; updatedAt: string | null }>('/settings/marketing', {
    auth: false,
  }).then((result) => result.config);
}

/**
 * Internal public paths stay client-side. External links and `/admin` do a full
 * load because `main.tsx` picks the public vs admin bundle from the initial URL.
 */
export function go(href: string): void {
  if (!href) return;
  if (/^https?:\/\//i.test(href) || href.startsWith('/admin')) {
    window.location.href = href;
    return;
  }
  navigate(href.startsWith('/') ? href : `/${href}`);
}
