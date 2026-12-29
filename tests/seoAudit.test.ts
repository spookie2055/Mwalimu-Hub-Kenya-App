import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_ORIGIN,
  PUBLIC_SEO_PAGES,
  buildAiCatalogManifest,
  buildArdManifest,
  buildBaseGraphJsonLd,
  buildBreadcrumbJsonLd,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  isPrivateNoindexPath,
  resolveEffectiveMeta,
} from '../src/lib/seoConfig.ts';

const rootDir = path.resolve(process.cwd());

const URN_AIR_RE =
  /^urn:air:[a-zA-Z0-9.-]+:(?:[a-zA-Z0-9._~!$&'()*+,;=@/-]|%[0-9a-fA-F]{2})+(:(?:[a-zA-Z0-9._~!$&'()*+,;=@/-]|%[0-9a-fA-F]{2})+)?$/;
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function assertValidAiCatalogManifest(manifest: Record<string, unknown>, label: string) {
  const allowedRoot = new Set(['specVersion', 'host', 'entries']);
  for (const key of Object.keys(manifest)) {
    assert.ok(allowedRoot.has(key), `${label}: unexpected root property "${key}"`);
  }
  assert.equal(manifest.specVersion, '1.0', `${label}: specVersion must be "1.0"`);

  const host = manifest.host as Record<string, unknown>;
  assert.ok(host && typeof host === 'object', `${label}: host must be an object`);
  const allowedHost = new Set(['displayName', 'identifier', 'documentationUrl', 'logoUrl', 'trustManifest']);
  for (const key of Object.keys(host)) {
    assert.ok(allowedHost.has(key), `${label}: unexpected host property "${key}"`);
  }
  assert.equal(typeof host.displayName, 'string', `${label}: host.displayName required`);

  const entries = manifest.entries as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(entries) && entries.length > 0, `${label}: entries must be non-empty array`);
  const seenIds = new Set<string>();
  for (const entry of entries) {
    assert.equal(typeof entry.identifier, 'string');
    assert.match(entry.identifier as string, URN_AIR_RE, `${label}: invalid urn:air identifier ${entry.identifier}`);
    assert.ok(!seenIds.has(entry.identifier as string), `${label}: duplicate identifier ${entry.identifier}`);
    seenIds.add(entry.identifier as string);
    assert.equal(typeof entry.displayName, 'string');
    assert.equal(typeof entry.type, 'string');
    assert.match(entry.type as string, /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i, `${label}: invalid media type ${entry.type}`);
    const hasUrl = typeof entry.url === 'string' && entry.url.length > 0;
    const hasData = 'data' in entry && entry.data !== undefined;
    assert.ok(hasUrl !== hasData, `${label}: entry ${entry.identifier} must set url XOR data`);
    if (hasUrl) {
      assert.ok((entry.url as string).startsWith(`${CANONICAL_ORIGIN}/`), `${label}: non-canonical URL ${entry.url}`);
      assert.ok(!isPrivateNoindexPath((entry.url as string).replace(CANONICAL_ORIGIN, '')), `${label}: private URL leaked ${entry.url}`);
    }
    const queries = entry.representativeQueries as string[];
    assert.ok(Array.isArray(queries) && queries.length >= 2 && queries.length <= 5, `${label}: representativeQueries must have 2-5 items`);
    assert.match(String(entry.updatedAt || ''), RFC3339_RE, `${label}: updatedAt must be RFC 3339`);
  }
}

test('public/sitemap.xml matches generator and only includes canonical public URLs', () => {
  const xml = fs.readFileSync(path.join(rootDir, 'public/sitemap.xml'), 'utf8');
  assert.equal(xml.trim(), buildSitemapXml().trim());
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.ok(!xml.includes('mwalimuhubkenya.co.ke'), 'sitemap must not reference legacy .co.ke domain');
  assert.ok(!xml.includes('<changefreq>'), 'sitemap should omit changefreq');
  assert.ok(!xml.includes('<priority>'), 'sitemap should omit priority');

  const locs = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
  assert.equal(locs.length, PUBLIC_SEO_PAGES.filter((p) => p.includeInSitemap).length);
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${CANONICAL_ORIGIN}/`), `unexpected sitemap origin: ${loc}`);
    assert.ok(!loc.includes('/login'), 'sitemap must exclude /login');
    assert.ok(!loc.includes('/teach'), 'sitemap must exclude /teach');
    assert.ok(!loc.includes('/learn'), 'sitemap must exclude /learn');
    assert.ok(!loc.includes('/api/'), 'sitemap must exclude /api/');
    assert.ok(!loc.includes('/pay/'), 'sitemap must exclude /pay/');
    assert.ok(!loc.includes('/change-password'), 'sitemap must exclude /change-password');
  }
});

test('public/robots.txt matches generator and points to .online sitemap', () => {
  const txt = fs.readFileSync(path.join(rootDir, 'public/robots.txt'), 'utf8');
  assert.equal(txt.trim(), buildRobotsTxt().trim());
  assert.equal(CANONICAL_ORIGIN, 'https://mwalimuhubtool.online');
  assert.ok(txt.includes(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`));
  assert.ok(!txt.includes('mwalimuhubkenya.co.ke'));
  assert.ok(!txt.includes('www.mwalimuhubtool.online'));
  assert.ok(txt.includes('Disallow: /api/'));
  assert.ok(txt.includes('Disallow: /admin/'));
  assert.ok(txt.includes('Disallow: /teach/'));
  assert.ok(txt.includes('Disallow: /learn/'));
  assert.ok(txt.includes('Disallow: /login'));
  assert.ok(txt.includes('Disallow: /pay/'));
  assert.ok(txt.includes('Disallow: /change-password'));
  assert.ok(txt.includes('Disallow: /results/'));
});

test('public/llms.txt matches generator and contains valid Markdown overview', () => {
  const md = fs.readFileSync(path.join(rootDir, 'public/llms.txt'), 'utf8');
  assert.equal(md.trim(), buildLlmsTxt().trim());
  assert.match(md, /^# Mwalimu Hub\b/);
  assert.ok(!/<html|<!doctype/i.test(md), 'llms.txt must not be HTML');
  assert.ok(!md.includes('mwalimuhubkenya.co.ke'), 'llms.txt must use canonical .online domain');
  assert.ok(!md.includes('www.mwalimuhubtool.online'), 'llms.txt must use non-www canonical origin');
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/about`));
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/contact`));
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/library`));
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/wafula`));
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/results`));
  assert.ok(md.includes(`${CANONICAL_ORIGIN}/support`));
});

test('ARD and legacy AI Catalog manifests strictly conform to official schema', () => {
  const ardRaw = fs.readFileSync(path.join(rootDir, 'public/.well-known/ard.json'), 'utf8');
  const ard = JSON.parse(ardRaw) as Record<string, unknown>;
  assert.deepEqual(ard, buildArdManifest());
  assertValidAiCatalogManifest(ard, 'ard.json');

  const catalogRaw = fs.readFileSync(path.join(rootDir, 'public/.well-known/ai-catalog.json'), 'utf8');
  const catalog = JSON.parse(catalogRaw) as Record<string, unknown>;
  assert.deepEqual(catalog, buildAiCatalogManifest());
  assertValidAiCatalogManifest(catalog, 'ai-catalog.json');
  assert.ok(
    (catalog.entries as Array<{ url?: string }>).some((e) => e.url === `${CANONICAL_ORIGIN}/.well-known/ard.json`),
    'ai-catalog.json should reference primary ard.json'
  );
});

test('public/_headers and wrangler.jsonc protect discovery files cleanly', () => {
  const headers = fs.readFileSync(path.join(rootDir, 'public/_headers'), 'utf8');
  for (const route of ['/login', '/admin/*', '/teach/*', '/learn/*', '/api/*', '/pay/*', '/change-password', '/results/*']) {
    assert.ok(headers.includes(route), `missing header rule for ${route}`);
  }
  for (const route of ['/sitemap.xml', '/robots.txt', '/llms.txt', '/.well-known/ard.json', '/.well-known/ai-catalog.json']) {
    assert.ok(headers.includes(route), `missing header rule for ${route}`);
  }
  assert.ok(headers.includes('! Cache-Control'), 'discovery rules should detach inherited Cache-Control');
  assert.ok(headers.includes('! Server'), 'should detach Server header');
  assert.ok(headers.includes('! X-Powered-By'), 'should detach X-Powered-By header');
  assert.ok(headers.includes('X-Robots-Tag: noindex, nofollow'));

  const wrangler = JSON.parse(fs.readFileSync(path.join(rootDir, 'wrangler.jsonc'), 'utf8')) as {
    assets?: { run_worker_first?: string[] };
  };
  const rwf = wrangler.assets?.run_worker_first || [];
  for (const pattern of ['/api/*', '/sitemap.xml', '/robots.txt', '/llms.txt', '/.well-known/*']) {
    assert.ok(rwf.includes(pattern), `wrangler.jsonc run_worker_first missing ${pattern}`);
  }
});

test('index.html has canonical URL, discovery links, visible semantic summary, truthful JSON-LD without fake offers, and links', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(!html.includes('www.mwalimuhubtool.online'), 'index.html must not contain www origin');
  assert.ok(html.includes(`<link rel="canonical" href="${CANONICAL_ORIGIN}/" />`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/llms.txt"`));
  assert.ok(html.includes(`<link rel="ard" type="application/json" href="${CANONICAL_ORIGIN}/.well-known/ard.json" />`));
  assert.ok(html.includes(`<link rel="ai-catalog" type="application/json" href="${CANONICAL_ORIGIN}/.well-known/ai-catalog.json" />`));
  assert.ok(html.includes('<noscript>'), 'index.html should include noscript fallback HTML');
  assert.ok(html.includes('<h1>Mwalimu Hub Kenya</h1>'), 'index.html should include visible H1 before hydration');
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/about"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/contact"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/library"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/results"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/support"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/privacy"`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/terms"`));

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'missing JSON-LD script in index.html');
  const parsed = JSON.parse(ldMatch[1]) as { '@graph': Array<Record<string, unknown>> };
  const expected = buildBaseGraphJsonLd() as { '@graph': Array<Record<string, unknown>> };
  assert.deepEqual(parsed['@graph'], expected['@graph']);

  const webSite = parsed['@graph'].find((n) => n['@type'] === 'WebSite');
  assert.equal(webSite?.name, 'Mwalimu Hub Kenya');
  assert.equal(webSite?.alternateName, 'mwalimuhubtool.online');
  assert.equal(webSite?.url, CANONICAL_ORIGIN);

  const org = parsed['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org?.name, 'Mwalimu Hub Kenya');
  assert.equal(org?.url, CANONICAL_ORIGIN);
  assert.equal(org?.logo, `${CANONICAL_ORIGIN}/logo.png`);
  assert.ok(fs.existsSync(path.join(rootDir, 'public/logo.png')), 'public/logo.png must exist');

  const app = parsed['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
  assert.ok(app, 'missing SoftwareApplication schema');
  assert.equal(app.offers, undefined, 'SoftwareApplication must not fabricate price/offers');
});

test('private routes resolve to noindex, nofollow and public trust pages remain indexable', () => {
  for (const p of ['/login', '/admin', '/admin/users', '/teach', '/teach/overview', '/learn/results', '/api/health', '/pay/abc', '/change-password', '/results/term-1-2026']) {
    assert.equal(isPrivateNoindexPath(p), true, `${p} must be private`);
    assert.equal(resolveEffectiveMeta(p).robots, 'noindex, nofollow');
    assert.equal(resolveEffectiveMeta(p).isIndexable, false);
    assert.equal(buildBreadcrumbJsonLd(p), null);
  }

  assert.equal(resolveEffectiveMeta('/results/term-1-2026').canonicalUrl, `${CANONICAL_ORIGIN}/results`);
  assert.equal(resolveEffectiveMeta('/results').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/results').canonicalUrl, `${CANONICAL_ORIGIN}/results`);

  assert.equal(buildBreadcrumbJsonLd('/'), null);
  const libCrumb = buildBreadcrumbJsonLd('/library');
  assert.equal(libCrumb?.['@type'], 'BreadcrumbList');
  assert.equal(resolveEffectiveMeta('/about').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/about').canonicalUrl, `${CANONICAL_ORIGIN}/about`);
  assert.equal(resolveEffectiveMeta('/contact').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/contact').canonicalUrl, `${CANONICAL_ORIGIN}/contact`);
  assert.equal(resolveEffectiveMeta('/support').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/privacy').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/terms').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/portal').canonicalUrl, `${CANONICAL_ORIGIN}/results-portal`);
});

test('Schemes of Work and Lesson Plans have independent SEO metadata, 4-level breadcrumbs, and discovery entries', () => {
  const schemesMeta = resolveEffectiveMeta('/library/schemes-of-work');
  const lessonsMeta = resolveEffectiveMeta('/library/lesson-plans');

  assert.equal(schemesMeta.isIndexable, true);
  assert.match(schemesMeta.robots, /^index, follow/);
  assert.equal(schemesMeta.canonicalUrl, `${CANONICAL_ORIGIN}/library/schemes-of-work`);
  assert.equal(schemesMeta.title, 'Schemes of Work for CBC Kenya | Mwalimu Hub');
  assert.ok(schemesMeta.description.includes('CBC schemes of work'));

  assert.equal(lessonsMeta.isIndexable, true);
  assert.match(lessonsMeta.robots, /^index, follow/);
  assert.equal(lessonsMeta.canonicalUrl, `${CANONICAL_ORIGIN}/library/lesson-plans`);
  assert.equal(lessonsMeta.title, 'CBC Lesson Plans for Kenyan Teachers | Mwalimu Hub');
  assert.ok(lessonsMeta.description.includes('CBC lesson planning resources'));

  assert.notEqual(schemesMeta.title, lessonsMeta.title);
  assert.notEqual(schemesMeta.description, lessonsMeta.description);

  const schemesCrumb = buildBreadcrumbJsonLd('/library/schemes-of-work') as { itemListElement: unknown[] };
  assert.equal(schemesCrumb.itemListElement.length, 4);
  const lessonsCrumb = buildBreadcrumbJsonLd('/library/lesson-plans') as { itemListElement: unknown[] };
  assert.equal(lessonsCrumb.itemListElement.length, 4);

  const sitemap = fs.readFileSync(path.join(rootDir, 'public/sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes(`<loc>${CANONICAL_ORIGIN}/library/schemes-of-work</loc>`));
  assert.ok(sitemap.includes(`<loc>${CANONICAL_ORIGIN}/library/lesson-plans</loc>`));

  const robots = fs.readFileSync(path.join(rootDir, 'public/robots.txt'), 'utf8');
  assert.ok(robots.includes('Allow: /library/schemes-of-work'));
  assert.ok(robots.includes('Allow: /library/lesson-plans'));
  assert.ok(robots.includes('Disallow: /seo/'));

  const llms = fs.readFileSync(path.join(rootDir, 'public/llms.txt'), 'utf8');
  assert.ok(llms.includes(`${CANONICAL_ORIGIN}/library/schemes-of-work`));
  assert.ok(llms.includes(`${CANONICAL_ORIGIN}/library/lesson-plans`));
});

test('worker redirects www.mwalimuhubtool.online and trailing-slash SEO routes with single 301, serves prerendered HTML 200, and blocks /seo/*', async () => {
  const { default: worker } = await import('../worker/index.js');
  const distSchemes = path.join(rootDir, 'dist/seo/schemes-of-work.html');
  const distLessons = path.join(rootDir, 'dist/seo/lesson-plans.html');
  const mockSchemesHtml = fs.existsSync(distSchemes)
    ? fs.readFileSync(distSchemes, 'utf8')
    : '<!doctype html><html><head><title>Schemes of Work for CBC Kenya | Mwalimu Hub</title><link rel="canonical" href="https://mwalimuhubtool.online/library/schemes-of-work" /></head><body><div id="root"><h1>Schemes of Work for CBC Kenya</h1></div></body></html>';
  const mockLessonsHtml = fs.existsSync(distLessons)
    ? fs.readFileSync(distLessons, 'utf8')
    : '<!doctype html><html><head><title>CBC Lesson Plans for Kenyan Teachers | Mwalimu Hub</title><link rel="canonical" href="https://mwalimuhubtool.online/library/lesson-plans" /></head><body><div id="root"><h1>CBC Lesson Plans for Kenyan Teachers</h1></div></body></html>';

  const env = {
    ASSETS: {
      fetch: async (req: Request) => {
        const pathname = new URL(req.url).pathname;
        if (pathname === '/seo/schemes-of-work.html') {
          return new Response(mockSchemesHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (pathname === '/seo/lesson-plans.html') {
          return new Response(mockLessonsHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        return new Response('ok', { status: 200 });
      },
    },
  };

  const rootRes = await worker.fetch(new Request('https://www.mwalimuhubtool.online/'), env);
  assert.equal(rootRes.status, 301);
  assert.equal(rootRes.headers.get('location'), 'https://mwalimuhubtool.online/');

  const resultsRes = await worker.fetch(new Request('https://www.mwalimuhubtool.online/results?tab=lookup'), env);
  assert.equal(resultsRes.status, 301);
  assert.equal(resultsRes.headers.get('location'), 'https://mwalimuhubtool.online/results?tab=lookup');

  const wwwTrailingSchemes = await worker.fetch(new Request('https://www.mwalimuhubtool.online/library/schemes-of-work/'), env);
  assert.equal(wwwTrailingSchemes.status, 301);
  assert.equal(wwwTrailingSchemes.headers.get('location'), 'https://mwalimuhubtool.online/library/schemes-of-work');

  const trailingLessons = await worker.fetch(new Request('https://mwalimuhubtool.online/library/lesson-plans/'), env);
  assert.equal(trailingLessons.status, 301);
  assert.equal(trailingLessons.headers.get('location'), 'https://mwalimuhubtool.online/library/lesson-plans');

  const schemesRes = await worker.fetch(new Request('https://mwalimuhubtool.online/library/schemes-of-work'), env);
  assert.equal(schemesRes.status, 200);
  assert.equal(schemesRes.headers.get('x-robots-tag'), 'index, follow');
  assert.match(schemesRes.headers.get('content-type') || '', /text\/html/);
  const schemesBody = await schemesRes.text();
  assert.ok(schemesBody.includes('Schemes of Work for CBC Kenya'));
  assert.ok(schemesBody.includes('href="https://mwalimuhubtool.online/library/schemes-of-work"'));
  assert.ok(!schemesBody.includes('noindex'));

  const lessonsRes = await worker.fetch(new Request('https://mwalimuhubtool.online/library/lesson-plans'), env);
  assert.equal(lessonsRes.status, 200);
  assert.equal(lessonsRes.headers.get('x-robots-tag'), 'index, follow');
  const lessonsBody = await lessonsRes.text();
  assert.ok(lessonsBody.includes('CBC Lesson Plans for Kenyan Teachers'));
  assert.ok(lessonsBody.includes('href="https://mwalimuhubtool.online/library/lesson-plans"'));
  assert.ok(!lessonsBody.includes('noindex'));

  const blockedSeoDir = await worker.fetch(new Request('https://mwalimuhubtool.online/seo/schemes-of-work.html'), env);
  assert.equal(blockedSeoDir.status, 404);
  assert.equal(blockedSeoDir.headers.get('x-robots-tag'), 'noindex, nofollow');

  const apiRes = await worker.fetch(new Request('https://www.mwalimuhubtool.online/api/health'), env);
  assert.notEqual(apiRes.status, 301, 'API requests should not be 301 redirected from www');
});


