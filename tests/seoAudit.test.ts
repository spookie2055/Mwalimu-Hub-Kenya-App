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

const REQUIRED_PUBLIC_URLS = [
  '/library/revision-resources',
  '/library/marking-schemes',
  '/library/study-notes',
  '/library/ebooks',
  '/library/learner-courses',
  '/library/other-learning',
  '/results-portal',
  '/library/teacher-development',
  '/library/teacher-courses',
  '/library/online-courses',
  '/library/schemes-of-work',
  '/library/lesson-plans',
] as const;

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

test('public/sitemap.xml matches generator and only includes canonical apex URLs', () => {
  const xml = fs.readFileSync(path.join(rootDir, 'public/sitemap.xml'), 'utf8');
  assert.equal(xml.trim(), buildSitemapXml().trim());
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.ok(!xml.includes('www.mwalimuhubtool.online'), 'sitemap must not include www URLs');
  assert.ok(!xml.includes('mwalimuhubkenya.co.ke'), 'sitemap must not reference legacy .co.ke domain');
  assert.ok(!xml.includes('<changefreq>'), 'sitemap should omit changefreq');
  assert.ok(!xml.includes('<priority>'), 'sitemap should omit priority');

  const locs = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
  assert.equal(locs.length, PUBLIC_SEO_PAGES.filter((p) => p.includeInSitemap).length);
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${CANONICAL_ORIGIN}/`), `unexpected sitemap origin: ${loc}`);
    const pathname = new URL(loc).pathname;
    assert.ok(pathname !== '/login' && !pathname.startsWith('/login/'), 'sitemap must exclude /login');
    assert.ok(pathname !== '/teach' && !pathname.startsWith('/teach/'), 'sitemap must exclude /teach');
    assert.ok(pathname !== '/learn' && !pathname.startsWith('/learn/'), 'sitemap must exclude /learn');
    assert.ok(!pathname.startsWith('/api/'), 'sitemap must exclude /api/');
    assert.ok(!pathname.startsWith('/pay/'), 'sitemap must exclude /pay/');
    assert.ok(pathname !== '/change-password' && !pathname.startsWith('/change-password/'), 'sitemap must exclude /change-password');
    assert.ok(!pathname.startsWith('/results/'), 'sitemap must exclude individual /results/* reports');
    assert.ok(!pathname.startsWith('/seo/'), 'sitemap must exclude internal /seo/* templates');
  }
  for (const requiredPath of REQUIRED_PUBLIC_URLS) {
    assert.ok(locs.includes(`${CANONICAL_ORIGIN}${requiredPath}`), `sitemap missing required URL ${requiredPath}`);
  }
});

test('public/robots.txt matches generator and points to canonical apex sitemap', () => {
  const txt = fs.readFileSync(path.join(rootDir, 'public/robots.txt'), 'utf8');
  assert.equal(txt.trim(), buildRobotsTxt().trim());
  assert.equal(CANONICAL_ORIGIN, 'https://mwalimuhubtool.online');
  assert.ok(txt.includes(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`));
  assert.ok(!txt.includes('www.mwalimuhubtool.online'), 'robots.txt must point to apex sitemap');
  assert.ok(!txt.includes('mwalimuhubkenya.co.ke'));
  assert.ok(txt.includes('Allow: /library/'));
  assert.ok(txt.includes('Disallow: /api/'));
  assert.ok(txt.includes('Disallow: /admin/'));
  assert.ok(txt.includes('Disallow: /teach/'));
  assert.ok(txt.includes('Disallow: /learn/'));
  assert.ok(txt.includes('Disallow: /login'));
  assert.ok(txt.includes('Disallow: /pay/'));
  assert.ok(txt.includes('Disallow: /change-password'));
  assert.ok(txt.includes('Disallow: /results/'));
  assert.ok(txt.includes('Disallow: /seo/'));
  assert.ok(txt.includes('Disallow: /ref/'));
});

test('public/llms.txt matches generator and contains valid Markdown overview', () => {
  const md = fs.readFileSync(path.join(rootDir, 'public/llms.txt'), 'utf8');
  assert.equal(md.trim(), buildLlmsTxt().trim());
  assert.match(md, /^# Mwalimu Hub\b/);
  assert.ok(!/<html|<!doctype/i.test(md), 'llms.txt must not be HTML');
  assert.ok(!md.includes('mwalimuhubkenya.co.ke'), 'llms.txt must use canonical .online domain');
  for (const requiredPath of REQUIRED_PUBLIC_URLS) {
    assert.ok(md.includes(`${CANONICAL_ORIGIN}${requiredPath}`), `llms.txt missing ${requiredPath}`);
  }
});

test('ARD and legacy AI Catalog manifests strictly conform to official schema', () => {
  const ardRaw = fs.readFileSync(path.join(rootDir, 'public/.well-known/ard.json'), 'utf8');
  const ard = JSON.parse(ardRaw) as Record<string, unknown>;
  assert.deepEqual(ard, buildArdManifest());
  assert.equal((ard.host as Record<string, unknown>).identifier, 'did:web:mwalimuhubtool.online');
  assertValidAiCatalogManifest(ard, 'ard.json');

  const catalogRaw = fs.readFileSync(path.join(rootDir, 'public/.well-known/ai-catalog.json'), 'utf8');
  const catalog = JSON.parse(catalogRaw) as Record<string, unknown>;
  assert.deepEqual(catalog, buildAiCatalogManifest());
  assert.equal((catalog.host as Record<string, unknown>).identifier, 'did:web:mwalimuhubtool.online');
  assertValidAiCatalogManifest(catalog, 'ai-catalog.json');
  assert.ok(
    (catalog.entries as Array<{ url?: string }>).some((e) => e.url === `${CANONICAL_ORIGIN}/.well-known/ard.json`),
    'ai-catalog.json should reference primary ard.json'
  );
});

test('public/_headers, public/404.html, and wrangler.jsonc enforce genuine 404s and protect discovery files', () => {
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

  const notFoundHtml = fs.readFileSync(path.join(rootDir, 'public/404.html'), 'utf8');
  assert.ok(notFoundHtml.includes('noindex, nofollow'), '404.html must be noindex, nofollow');
  assert.ok(notFoundHtml.includes('Page not found'), '404.html must communicate 404 clearly');

  const wrangler = JSON.parse(fs.readFileSync(path.join(rootDir, 'wrangler.jsonc'), 'utf8')) as {
    assets?: { not_found_handling?: string; run_worker_first?: string[] };
  };
  assert.equal(wrangler.assets?.not_found_handling, '404-page', 'must return genuine 404 for missing routes/assets');
  const rwf = wrangler.assets?.run_worker_first || [];
  for (const pattern of ['/api/*', '/sitemap.xml', '/robots.txt', '/llms.txt', '/.well-known/*', '/library/*']) {
    assert.ok(rwf.includes(pattern), `wrangler.jsonc run_worker_first missing ${pattern}`);
  }
});

test('index.html has live www canonical URL, discovery links, visible semantic summary, and truthful JSON-LD', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(html.includes(`<link rel="canonical" href="${CANONICAL_ORIGIN}/" />`));
  assert.ok(html.includes(`href="${CANONICAL_ORIGIN}/llms.txt"`));
  assert.ok(html.includes(`<link rel="ard" type="application/json" href="${CANONICAL_ORIGIN}/.well-known/ard.json" />`));
  assert.ok(html.includes(`<link rel="ai-catalog" type="application/json" href="${CANONICAL_ORIGIN}/.well-known/ai-catalog.json" />`));
  assert.ok(html.includes('<noscript>'), 'index.html should include noscript fallback HTML');
  assert.ok(html.includes('<h1>Mwalimu Hub Kenya</h1>'), 'index.html should include visible H1 before hydration');

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'missing JSON-LD script in index.html');
  const parsed = JSON.parse(ldMatch[1]) as { '@graph': Array<Record<string, unknown>> };
  const expected = buildBaseGraphJsonLd() as { '@graph': Array<Record<string, unknown>> };
  assert.deepEqual(parsed['@graph'], expected['@graph']);

  const app = parsed['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
  assert.ok(app, 'missing SoftwareApplication schema');
  assert.equal(app.offers, undefined, 'SoftwareApplication must not fabricate price/offers');
});

test('all 12 requested public URLs have unique SEO metadata, indexability, and proper breadcrumb depth', () => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const p of REQUIRED_PUBLIC_URLS) {
    const meta = resolveEffectiveMeta(p);
    assert.equal(meta.isIndexable, true, `${p} must be indexable`);
    assert.match(meta.robots, /^index, follow/);
    assert.equal(meta.canonicalUrl, `${CANONICAL_ORIGIN}${p}`);
    assert.ok(!titles.has(meta.title), `duplicate title detected on ${p}: ${meta.title}`);
    assert.ok(!descriptions.has(meta.description), `duplicate description detected on ${p}`);
    titles.add(meta.title);
    descriptions.add(meta.description);

    const crumb = buildBreadcrumbJsonLd(p) as { itemListElement: unknown[] };
    assert.ok(crumb && Array.isArray(crumb.itemListElement), `${p} missing breadcrumb schema`);
    if (p.startsWith('/library/')) {
      assert.equal(crumb.itemListElement.length, 4, `${p} should have 4-level breadcrumb`);
    } else {
      assert.equal(crumb.itemListElement.length, 2, `${p} should have 2-level breadcrumb`);
    }
  }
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
  assert.equal(resolveEffectiveMeta('/portal').canonicalUrl, `${CANONICAL_ORIGIN}/results-portal`);
});

test('worker redirects www and HTTP to apex, serves prerendered HTML 200 for all 12 requested URLs, returns genuine 404s, and protects private routes', async () => {
  const { default: worker } = await import('../worker/index.js');

  const env = {
    ASSETS: {
      fetch: async (req: Request) => {
        const pathname = new URL(req.url).pathname;
        if (pathname === '/404.html') {
          return new Response('<!doctype html><html><head><meta name="robots" content="noindex, nofollow" /></head><body><h1>Page not found</h1><p>HTTP 404</p></body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (pathname === '/index.html') {
          return new Response('<!doctype html><html><head><title>Mwalimu Hub Kenya</title></head><body><div id="root"></div></body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (pathname.startsWith('/seo/') && pathname.endsWith('.html')) {
          const distFile = path.join(rootDir, 'dist', pathname);
          if (fs.existsSync(distFile)) {
            return new Response(fs.readFileSync(distFile, 'utf8'), {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            });
          }
          const slug = pathname.replace('/seo/', '').replace('.html', '');
          const route = slug === 'library' ? '/library' : `/library/${slug}`;
          return new Response(
            `<!doctype html><html><head><title>${slug}</title><link rel="canonical" href="${CANONICAL_ORIGIN}${route}" /></head><body><h1>${slug}</h1></body></html>`,
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
        return new Response('<!doctype html><html><body>Page not found 404</body></html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  // www redirects cleanly to HTTPS apex in a single 301 hop
  const wwwRoot = await worker.fetch(new Request('https://www.mwalimuhubtool.online/'), env);
  assert.equal(wwwRoot.status, 301);
  assert.equal(wwwRoot.headers.get('location'), 'https://mwalimuhubtool.online/');

  const wwwTrailing = await worker.fetch(new Request('https://www.mwalimuhubtool.online/library/schemes-of-work/?ref=nav'), env);
  assert.equal(wwwTrailing.status, 301);
  assert.equal(wwwTrailing.headers.get('location'), 'https://mwalimuhubtool.online/library/schemes-of-work?ref=nav');

  // HTTP apex redirects cleanly to HTTPS apex in a single 301 hop
  const httpApex = await worker.fetch(new Request('http://mwalimuhubtool.online/library?q=grade7'), env);
  assert.equal(httpApex.status, 301);
  assert.equal(httpApex.headers.get('location'), 'https://mwalimuhubtool.online/library?q=grade7');

  // Trailing slash on apex canonical route strips cleanly in 301 hop
  const apexTrailing = await worker.fetch(new Request('https://mwalimuhubtool.online/library/lesson-plans/'), env);
  assert.equal(apexTrailing.status, 301);
  assert.equal(apexTrailing.headers.get('location'), 'https://mwalimuhubtool.online/library/lesson-plans');

  // All 12 requested public URLs return HTTP 200 indexable HTML with no redirects
  for (const p of REQUIRED_PUBLIC_URLS) {
    const res = await worker.fetch(new Request(`${CANONICAL_ORIGIN}${p}`), env);
    assert.equal(res.status, 200, `${p} must return HTTP 200`);
    assert.equal(res.headers.get('x-robots-tag'), 'index, follow', `${p} must send X-Robots-Tag: index, follow`);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    const body = await res.text();
    assert.ok(body.includes('<link rel="canonical"'), `${p} must include canonical tag`);
    assert.ok(!body.includes('<meta name="robots" content="noindex'), `${p} must not have noindex meta`);
  }

  // Genuine 404 for unknown routes & unknown library slugs & missing assets
  const missingPage = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/this-page-does-not-exist-404`), env);
  assert.equal(missingPage.status, 404);
  assert.equal(missingPage.headers.get('x-robots-tag'), 'noindex, nofollow');

  const missingLib = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/library/unknown-category-404`), env);
  assert.equal(missingLib.status, 404);
  assert.equal(missingLib.headers.get('x-robots-tag'), 'noindex, nofollow');

  const missingAsset = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/assets/missing-file-404.js`), env);
  assert.equal(missingAsset.status, 404);
  assert.equal(missingAsset.headers.get('x-robots-tag'), 'noindex, nofollow');

  // Internal /seo/* templates blocked with 404
  const blockedSeo = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/seo/schemes-of-work.html`), env);
  assert.equal(blockedSeo.status, 404);
  assert.equal(blockedSeo.headers.get('x-robots-tag'), 'noindex, nofollow');

  // Private individual learner result URL returns SPA 200 with strict X-Robots-Tag: noindex, nofollow
  const privateResult = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/results/school-exam-2026`), env);
  assert.equal(privateResult.status, 200);
  assert.equal(privateResult.headers.get('x-robots-tag'), 'noindex, nofollow');

  // API requests never 301 redirect
  const apiRes = await worker.fetch(new Request('https://www.mwalimuhubtool.online/api/health'), env);
  assert.notEqual(apiRes.status, 301);
});
