import { storeApi, storefrontMediaUrl } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';

export type Cta = { label: string; href: string };
export type Feature = { title: string; body: string; imageUrl: string | null };
export type AudienceSection = {
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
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
export type LearningStep = { title: string; body: string };
export type FooterLink = { label: string; href: string };
export type FooterLinkGroup = { title: string; links: FooterLink[] };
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
  learningJourney: {
    title: string;
    subtitle: string;
    steps: LearningStep[];
    ctaLabel: string;
    ctaHref: string;
  };
  appDownload: {
    eyebrow: string;
    title: string;
    subtitle: string;
    appStoreLabel: string;
    appStoreHref: string;
    googlePlayLabel: string;
    googlePlayHref: string;
    webLabel: string;
    webHref: string;
    imageUrl: string | null;
  };
  finalCta: {
    title: string;
    subtitle: string;
    primaryCta: Cta;
    secondaryCta: Cta;
  };
  footer: {
    bio: string;
    contact: { phone: string; email: string; address: string };
    linkedinUrl: string;
    xUrl: string;
    instagramUrl: string;
    linkGroups: FooterLinkGroup[];
  };
  legal: {
    terms: string;
    privacy: string;
    refundPolicy?: string;
    registrationPolicy: string;
    recordingPolicy: string;
    digitalConduct: string;
  };
  about: { title: string; body: string; imageUrl: string | null };
  faqTitle: string;
  faqSubtitle: string;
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

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href) || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('/admin');
}

/**
 * Internal public paths stay client-side. External links and `/admin` do a full
 * load because `main.tsx` picks the public vs admin bundle from the initial URL.
 */
export function go(href: string): void {
  if (!href) return;
  if (isExternalHref(href)) {
    window.location.href = href;
    return;
  }
  const [pathPart, hash] = href.split('#');
  const path = pathPart || window.location.pathname;
  if (hash) {
    navigate(path.startsWith('/') ? path : `/${path}`);
    requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return;
  }
  navigate(path.startsWith('/') ? path : `/${path}`);
}
