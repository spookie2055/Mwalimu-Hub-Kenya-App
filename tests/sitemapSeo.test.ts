import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import worker from '../worker/index.js';
import {
  BRAND_OWNER,
  CANONICAL_ORIGIN,
  PUBLIC_SEO_PAGES,
  buildBaseGraphJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  isPrivateNoindexPath,
} from '../src/lib/seoConfig.ts';

const rootDir = path.resolve(process.cwd());
const distDir = path.join(rootDir, 'dist');

const FORBIDDEN_PUBLIC_PATTERNS = [
  /supabase\.co/i,
  /SERVICE_ROLE/i,
  /ANON_KEY/i,
  /GEMINI_API_KEY/i,
  /DARAJA_/i,
  /BACKEND_ORIGIN/i,
  /sb_secret_/i,
  /sb_publishable_/i,
  /AIzaSy[0-9A-Za-z_-]{20,}/,
  /postgres(ql)?:\/\//i,
  /wrangler/i,
  /\.workers\.dev/i,
];

const PRIVATE_PREFIXES = [
  '/login',
  '/admin',
  '/teach',
  '/learn',
  '/api',
  '/pay',
  '/change-password',
  '/results/',
  '/seo',
  '/ref',
];

function extractSitemapLocs(xml: string): string[] {
  return Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
}

test('sitemap XML escapes special characters, deduplicates entries, and excludes private/referral routes', () => {
  const xml = buildSitemapXml(null, [
    { loc: '/library/resource/grade-4-math&science', lastmod: '2026-12-30T10:00:00Z' },
    { loc: '/library/resource/grade-4-math&science', lastmod: '2026-12-31T10:00:00Z' },
    { loc: '/ref/ABC123' },
    { loc: '/admin/dashboard' },
    { loc: '/results/school-a-term-1' },
    { loc: 'https://evil.example.com/phish' },
    { loc: '/guides/cbc-lesson-planning', lastmod: '2026-12-28' },
  ]);

  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(xml.includes('grade-4-math&amp;science'), 'ampersands must be XML-escaped');
  assert.ok(xml.includes(`${CANONICAL_ORIGIN}/guides/cbc-lesson-planning`));
  assert.ok(!xml.includes('/ref/ABC123'), 'referral redirect URLs must be excluded');
  assert.ok(!xml.includes('/admin/dashboard'), 'admin URLs must be excluded');
  assert.ok(!xml.includes('/results/school-a-term-1'), 'individual learner result URLs must be excluded');
  assert.ok(!xml.includes('evil.example.com'), 'non-canonical hosts must be excluded');

  const locs = extractSitemapLocs(xml);
  assert.equal(new Set(locs).size, locs.length, 'sitemap must not contain duplicate <loc> entries');
});

test('Hart Technologies Kenya Organization and Mwalimu Hub SoftwareApplication JSON-LD are truthful and consistent', () => {
  const graph = (buildBaseGraphJsonLd()['@graph'] ?? []) as Array<Record<string, unknown>>;
  const org = graph.find((n) => n['@type'] === 'Organization');
  const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
  const site = graph.find((n) => n['@type'] === 'WebSite');

  assert.ok(org, 'Organization node missing');
  assert.equal(org.name, 'Hart Technologies Kenya');
  assert.equal(org.url, 'https://mwalimuhubtool.online');
  assert.equal(CANONICAL_ORIGIN, 'https://mwalimuhubtool.online');
  assert.equal(BRAND_OWNER, 'Hart Technologies Kenya');

  assert.ok(app, 'SoftwareApplication node missing');
  assert.equal(app.name, 'Mwalimu Hub Kenya');
  assert.match(String(app.description || ''), /Hart Technologies Kenya/);
  assert.deepEqual(app.creator, { '@id': `${CANONICAL_ORIGIN}/#organization` });
  assert.deepEqual(app.publisher, { '@id': `${CANONICAL_ORIGIN}/#organization` });
  // No invented ratings, reviews, street addresses, or pricing
  assert.equal(app.aggregateRating, undefined);
  assert.equal(app.review, undefined);
  assert.equal(app.offers, undefined);
  assert.equal(org.address, undefined);

  assert.ok(site, 'WebSite node missing');
  assert.deepEqual(site.publisher, { '@id': `${CANONICAL_ORIGIN}/#organization` });
});

test('built dist/sitemap.xml, dist/robots.txt, and prerendered HTML pass all 10 indexing checks', () => {
  const sitemapPath = path.join(distDir, 'sitemap.xml');
  const robotsPath = path.join(distDir, 'robots.txt');
  const indexPath = path.join(distDir, 'index.html');

  assert.ok(fs.existsSync(sitemapPath), 'dist/sitemap.xml missing — run npm run build first');
  assert.ok(fs.existsSync(robotsPath), 'dist/robots.txt missing — run npm run build first');
  assert.ok(fs.existsSync(indexPath), 'dist/index.html missing — run npm run build first');

  const xml = fs.readFileSync(sitemapPath, 'utf8');
  const robots = fs.readFileSync(robotsPath, 'utf8');

  assert.equal(xml.trim(), buildSitemapXml().trim(), 'dist/sitemap.xml must match shared generator');
  assert.equal(robots.trim(), buildRobotsTxt().trim(), 'dist/robots.txt must match shared generator');

  const locs = extractSitemapLocs(xml);
  assert.equal(locs.length, PUBLIC_SEO_PAGES.filter((p) => p.includeInSitemap).length);
  assert.equal(new Set(locs).size, locs.length, 'dist/sitemap.xml has duplicate URLs');

  for (const loc of locs) {
    assert.ok(loc.startsWith(`${CANONICAL_ORIGIN}/`), `non-canonical URL in dist/sitemap.xml: ${loc}`);
    const pathname = new URL(loc).pathname;
    assert.ok(!isPrivateNoindexPath(pathname), `private URL leaked into sitemap: ${pathname}`);
    for (const prefix of PRIVATE_PREFIXES) {
      if (prefix.endsWith('/')) {
        assert.ok(!pathname.startsWith(prefix), `forbidden prefix ${prefix} leaked: ${pathname}`);
      } else {
        assert.ok(
          pathname !== prefix && !pathname.startsWith(`${prefix}/`),
          `forbidden route ${prefix} leaked: ${pathname}`
        );
      }
    }
  }

  assert.ok(robots.includes(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`));
  for (const disallow of ['/api/', '/admin/', '/teach/', '/learn/', '/login', '/pay/', '/change-password', '/results/', '/seo/', '/ref/']) {
    assert.ok(robots.includes(`Disallow: ${disallow}`), `dist/robots.txt missing Disallow: ${disallow}`);
  }

  // Ensure every prerendered page + root index.html has matching canonical, valid JSON-LD, no doubled Kenya Kenya, and zero leaked secrets
  const htmlFiles = [
    indexPath,
    ...fs
      .readdirSync(path.join(distDir, 'seo'))
      .filter((f) => f.endsWith('.html'))
      .map((f) => path.join(distDir, 'seo', f)),
  ];

  const locSet = new Set(locs);
  for (const file of htmlFiles) {
    const html = fs.readFileSync(file, 'utf8');
    const rel = path.relative(distDir, file);
    assert.ok(!/Hart Technologies Kenya Kenya/i.test(html), `${rel} contains duplicated "Kenya Kenya"`);

    const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i);
    assert.ok(canonicalMatch, `${rel} missing canonical link`);
    const canonical = canonicalMatch[1];
    assert.ok(canonical.startsWith(`${CANONICAL_ORIGIN}/`), `${rel} has non-canonical href: ${canonical}`);
    assert.ok(locSet.has(canonical), `${rel} canonical URL ${canonical} is missing from dist/sitemap.xml`);

    const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    assert.ok(ldMatch, `${rel} missing JSON-LD`);
    const parsed = JSON.parse(ldMatch[1]) as { '@graph'?: Array<Record<string, unknown>> };
    assert.ok(Array.isArray(parsed['@graph']) && parsed['@graph'].length >= 3, `${rel} invalid @graph`);

    for (const pattern of FORBIDDEN_PUBLIC_PATTERNS) {
      assert.ok(!pattern.test(html), `${rel} leaked forbidden pattern ${pattern}`);
    }
  }

  for (const pattern of FORBIDDEN_PUBLIC_PATTERNS) {
    assert.ok(!pattern.test(xml), `dist/sitemap.xml leaked forbidden pattern ${pattern}`);
    assert.ok(!pattern.test(robots), `dist/robots.txt leaked forbidden pattern ${pattern}`);
  }
});

test('worker blocks staging/preview indexing and excludes /ref/* from search indexing', async () => {
  const env = {
    APP_ENV: 'production',
    ASSETS: {
      fetch: async (req: Request) => {
        const pathname = new URL(req.url).pathname;
        if (pathname === '/robots.txt') {
          return new Response(buildRobotsTxt(), {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
        if (pathname === '/sitemap.xml') {
          return new Response(buildSitemapXml(), {
            status: 200,
            headers: { 'Content-Type': 'application/xml; charset=utf-8' },
          });
        }
        return new Response(
          `<!doctype html><html><head><link rel="canonical" href="${CANONICAL_ORIGIN}/" /></head><body><h1>Mwalimu Hub Kenya</h1></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      },
    },
  };

  // Production /ref/:code must send noindex, nofollow
  const refRes = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/ref/MHAB1234`), env);
  assert.equal(refRes.status, 200);
  assert.equal(refRes.headers.get('x-robots-tag'), 'noindex, nofollow');

  // Production / must return clean UTF-8 HTML 200 with single Cache-Control
  const homeRes = await worker.fetch(new Request(`${CANONICAL_ORIGIN}/`), env);
  assert.equal(homeRes.status, 200);
  assert.equal(homeRes.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(homeRes.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');

  // Preview hostname (*.workers.dev) must Disallow all in robots.txt and send noindex on HTML & sitemap
  const previewRobots = await worker.fetch(new Request('https://mwalimuhubtool-dev.example.workers.dev/robots.txt'), {
    ...env,
    APP_ENV: 'development',
  });
  assert.equal(previewRobots.status, 200);
  assert.equal(await previewRobots.text(), 'User-agent: *\nDisallow: /\n');
  assert.equal(previewRobots.headers.get('x-robots-tag'), 'noindex, nofollow');

  const previewHtml = await worker.fetch(new Request('https://mwalimuhubtool-dev.example.workers.dev/library/schemes-of-work'), {
    ...env,
    APP_ENV: 'development',
  });
  assert.equal(previewHtml.status, 200);
  assert.equal(previewHtml.headers.get('x-robots-tag'), 'noindex, nofollow');

  const previewSitemap = await worker.fetch(new Request('https://mwalimuhubtool-dev.example.workers.dev/sitemap.xml'), {
    ...env,
    APP_ENV: 'development',
  });
  assert.equal(previewSitemap.status, 200);
  assert.equal(previewSitemap.headers.get('x-robots-tag'), 'noindex, nofollow');
});
