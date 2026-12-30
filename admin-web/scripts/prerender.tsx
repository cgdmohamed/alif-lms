import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import defaultMarketingConfig from '../src/public/defaultMarketingConfig.json';
import type { MarketingConfig } from '../src/public/marketing';
import { MarketingLayout, MarketingPage } from '../src/public/PublicApp';
import { renderHeadMeta, SITE_NAME } from '../src/public/seo';
import { MARKETING_ROUTES, siteOrigin } from '../src/public/site';
import { pageMeta } from '../src/public/pageMeta';
import { ROUTE_PATHS, type PublicRoute } from '../src/public/route';

const config = defaultMarketingConfig as MarketingConfig;
const PRERENDER_ROUTES: PublicRoute[] = ['home', 'for-individuals', 'for-schools', 'about', 'faq', 'contact'];

function stripExistingHead(html: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+[^>]*name="(?:description|robots)"[^>]*\/?>/gi, '')
    .replace(/<link\s+[^>]*rel="canonical"[^>]*\/?>/gi, '')
    .replace(/<script\s+id="public-structured-data"[\s\S]*?<\/script>/gi, '');
}

function buildHtml(template: string, head: string, body: string): string {
  return stripExistingHead(template)
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generates static, indexable HTML for each public marketing route from the
 * same React components and SEO descriptors used by the client app. Owner
 * edits are loaded from the settings API after hydration and update head tags.
 */
export function prerender(distDir: string): void {
  const indexFile = resolve(distDir, 'index.html');
  const template = readFileSync(indexFile, 'utf8');
  const origin = siteOrigin();
  const today = new Date().toISOString().slice(0, 10);

  // Neutral SPA shells: the client sets canonical/robots/JSON-LD from live settings.
  writeFileSync(
    resolve(distDir, 'shell.html'),
    buildHtml(
      template,
      `<title>${SITE_NAME}</title>\n    <meta name="description" content="ألف المستقبل | برامج تعليمية وتدريبية تفاعلية للأفراد والمدارس" />`,
      '',
    ),
    'utf8',
  );
  writeFileSync(
    resolve(distDir, 'admin.html'),
    buildHtml(
      template,
      `<title>لوحة منصة ألف</title>\n    <meta name="description" content="لوحة إدارة منصة ألف للمدارس والمحتوى والفوترة واللقاءات المباشرة." />\n    <meta name="robots" content="noindex, nofollow" />`,
      '',
    ),
    'utf8',
  );

  for (const route of PRERENDER_ROUTES) {
    const meta = pageMeta(route, config);
    const body = renderToStaticMarkup(
      <MarketingLayout route={route} config={config}>
        <MarketingPage route={route} config={config} />
      </MarketingLayout>,
    );
    const html = buildHtml(template, renderHeadMeta(meta), body);
    const path = ROUTE_PATHS[route];
    writeFileSync(path === '/' ? indexFile : resolve(distDir, `${path.slice(1)}.html`), html, 'utf8');
  }

  const notFoundMeta = pageMeta('not-found', config);
  const notFoundBody = renderToStaticMarkup(
    <MarketingLayout route="not-found" config={config}>
      <MarketingPage route="not-found" config={config} />
    </MarketingLayout>,
  );
  writeFileSync(resolve(distDir, '404.html'), buildHtml(template, renderHeadMeta(notFoundMeta), notFoundBody), 'utf8');

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    MARKETING_ROUTES.map((item) => `  <url>\n    <loc>${escapeXml(`${origin}${item.path}`)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${item.changefreq}</changefreq>\n    <priority>${item.priority}</priority>\n  </url>`).join('\n')
  }\n</urlset>\n`;
  writeFileSync(resolve(distDir, 'sitemap.xml'), sitemap, 'utf8');

  const robots = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /individuals/',
    // Single-course pages are indexable; customer/auth/order routes stay blocked.
    'Allow: /individuals/courses/',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
  writeFileSync(resolve(distDir, 'robots.txt'), robots, 'utf8');
}
