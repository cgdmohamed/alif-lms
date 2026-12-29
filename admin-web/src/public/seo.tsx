import { useEffect } from 'react';
import { absoluteUrl, isNoIndexPath, MARKETING_API_ORIGIN } from './site';

export type MetaInput = {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  noIndex?: boolean;
  type?: 'website' | 'article';
  structuredData?: Record<string, unknown> | Array<Record<string, unknown>>;
};

export const SITE_NAME = 'ألف المستقبل';
const DEFAULT_IMAGE = '/brand/alif-icon.png';

function upsertMeta(selector: string, attrs: Record<string, string>, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function toAbsoluteAsset(url: string | null | undefined): string {
  const value = url || DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/media/')) return `${MARKETING_API_ORIGIN}${value}`;
  return absoluteUrl(value);
}

export function robotsFor(path: string, noIndex?: boolean): string {
  return noIndex || isNoIndexPath(path)
    ? 'noindex,follow'
    : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';
}

export function stripRichText(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(text: string, max = 160): string {
  const clean = stripRichText(text);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Updates head tags on client-side navigation; static HTML carries the same tags initially. */
export function PublicPageMeta({ title, description, path, image, noIndex, type = 'website', structuredData }: MetaInput) {
  useEffect(() => {
    const url = absoluteUrl(path);
    const imageUrl = toAbsoluteAsset(image);
    document.title = title;
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    upsertMeta('meta[name="description"]', { name: 'description' }, description);
    upsertMeta('meta[name="robots"]', { name: 'robots' }, robotsFor(path, noIndex));
    upsertMeta('meta[property="og:locale"]', { property: 'og:locale' }, 'ar_SA');
    upsertMeta('meta[property="og:type"]', { property: 'og:type' }, type);
    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, SITE_NAME);
    upsertMeta('meta[property="og:title"]', { property: 'og:title' }, title);
    upsertMeta('meta[property="og:description"]', { property: 'og:description' }, description);
    upsertMeta('meta[property="og:url"]', { property: 'og:url' }, url);
    upsertMeta('meta[property="og:image"]', { property: 'og:image' }, imageUrl);
    upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, image ? 'summary_large_image' : 'summary');
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, title);
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, description);
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, imageUrl);
    upsertLink('canonical', url);

    const id = 'public-structured-data';
    const existing = document.head.querySelector<HTMLScriptElement>(`script#${id}`);
    if (!structuredData) {
      existing?.remove();
      return;
    }
    const script = existing ?? document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    script.text = JSON.stringify(structuredData);
    if (!existing) document.head.appendChild(script);
  }, [title, description, path, image, noIndex, type, structuredData]);

  return null;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Pure head markup generator used by the build-time prerenderer. */
export function renderHeadMeta(input: MetaInput): string {
  const { title, description, path, image, noIndex, type = 'website', structuredData } = input;
  const url = absoluteUrl(path);
  const imageUrl = toAbsoluteAsset(image);
  const meta = (attrs: Record<string, string>) =>
    `<meta ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ')} />`;
  const tags = [
    `<title>${escapeAttr(title)}</title>`,
    meta({ name: 'description', content: description }),
    meta({ name: 'robots', content: robotsFor(path, noIndex) }),
    `<link rel="canonical" href="${escapeAttr(url)}" />`,
    meta({ property: 'og:locale', content: 'ar_SA' }),
    meta({ property: 'og:type', content: type }),
    meta({ property: 'og:site_name', content: SITE_NAME }),
    meta({ property: 'og:title', content: title }),
    meta({ property: 'og:description', content: description }),
    meta({ property: 'og:url', content: url }),
    meta({ property: 'og:image', content: imageUrl }),
    meta({ name: 'twitter:card', content: image ? 'summary_large_image' : 'summary' }),
    meta({ name: 'twitter:title', content: title }),
    meta({ name: 'twitter:description', content: description }),
    meta({ name: 'twitter:image', content: imageUrl }),
  ];
  if (structuredData) {
    const json = JSON.stringify(structuredData).replace(/</g, '\\u003c');
    tags.push(`<script id="public-structured-data" type="application/ld+json">${json}</script>`);
  }
  return tags.join('\n    ');
}

export function organizationSchema(config?: { contact?: { phone?: string; email?: string; address?: string } }) {
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: absoluteUrl('/'),
    logo: toAbsoluteAsset('/brand/alif-icon.png'),
  };
  const contact: Record<string, string> = {};
  if (config?.contact?.phone) contact.telephone = config.contact.phone;
  if (config?.contact?.email) contact.email = config.contact.email;
  if (config?.contact?.address) contact.address = config.contact.address;
  if (Object.keys(contact).length) schema.contactPoint = { '@type': 'ContactPoint', ...contact };
  return schema;
}

export function websiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: absoluteUrl('/'),
    inLanguage: 'ar',
  };
}

export function breadcrumbSchema(items: Array<{ name: string; path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
