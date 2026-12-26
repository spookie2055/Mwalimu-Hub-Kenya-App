import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_ORIGIN,
  PUBLIC_SEO_PAGES,
  buildBaseGraphJsonLd,
  buildBreadcrumbJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  isPrivateNoindexPath,
  resolveEffectiveMeta,
} from '../src/lib/seoConfig.ts';

const rootDir = path.resolve(process.cwd());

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
  assert.ok(txt.includes(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`));
  assert.ok(!txt.includes('mwalimuhubkenya.co.ke'));
  assert.ok(txt.includes('Disallow: /api/'));
  assert.ok(txt.includes('Disallow: /teach/'));
  assert.ok(txt.includes('Disallow: /learn/'));
  assert.ok(txt.includes('Disallow: /login'));
  assert.ok(txt.includes('Disallow: /pay/'));
  assert.ok(txt.includes('Disallow: /change-password'));
});

test('public/_headers enforces X-Robots-Tag noindex, nofollow on private paths', () => {
  const headers = fs.readFileSync(path.join(rootDir, 'public/_headers'), 'utf8');
  for (const route of ['/login', '/teach/*', '/learn/*', '/api/*', '/pay/*', '/change-password']) {
    assert.ok(headers.includes(route), `missing header rule for ${route}`);
  }
  assert.ok(headers.includes('X-Robots-Tag: noindex, nofollow'));
});

test('index.html has canonical URL, truthful JSON-LD without fake offers, and noscript links', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(html.includes(`<link rel="canonical" href="${CANONICAL_ORIGIN}/" />`));
  assert.ok(html.includes('<noscript>'), 'index.html should include noscript fallback HTML');
  assert.ok(html.includes('href="https://www.mwalimuhubtool.online/library"'));
  assert.ok(html.includes('href="https://www.mwalimuhubtool.online/support"'));
  assert.ok(html.includes('href="https://www.mwalimuhubtool.online/privacy"'));
  assert.ok(html.includes('href="https://www.mwalimuhubtool.online/terms"'));

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'missing JSON-LD script in index.html');
  const parsed = JSON.parse(ldMatch[1]) as { '@graph': Array<Record<string, unknown>> };
  const expected = buildBaseGraphJsonLd() as { '@graph': Array<Record<string, unknown>> };
  assert.deepEqual(parsed['@graph'], expected['@graph']);

  const org = parsed['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org?.name, 'Hart Technologies');
  const app = parsed['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
  assert.ok(app, 'missing SoftwareApplication schema');
  assert.equal(app.offers, undefined, 'SoftwareApplication must not fabricate price/offers');
});

test('private routes resolve to noindex, nofollow and breadcrumbs exclude / and private paths', () => {
  for (const p of ['/login', '/teach', '/teach/overview', '/learn/results', '/api/health', '/pay/abc', '/change-password']) {
    assert.equal(isPrivateNoindexPath(p), true, `${p} must be private`);
    assert.equal(resolveEffectiveMeta(p).robots, 'noindex, nofollow');
    assert.equal(resolveEffectiveMeta(p).isIndexable, false);
    assert.equal(buildBreadcrumbJsonLd(p), null);
  }

  assert.equal(buildBreadcrumbJsonLd('/'), null);
  const libCrumb = buildBreadcrumbJsonLd('/library');
  assert.equal(libCrumb?.['@type'], 'BreadcrumbList');
  assert.equal(resolveEffectiveMeta('/support').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/privacy').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/terms').isIndexable, true);
  assert.equal(resolveEffectiveMeta('/portal').canonicalUrl, `${CANONICAL_ORIGIN}/results-portal`);
});
