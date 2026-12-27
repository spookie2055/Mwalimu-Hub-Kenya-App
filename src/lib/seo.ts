import {
  CANONICAL_ORIGIN,
  buildBreadcrumbJsonLd,
  buildCanonicalUrl,
  resolveEffectiveMeta,
  type SeoOverrides,
} from './seoConfig';

export { CANONICAL_ORIGIN, buildCanonicalUrl };

let cachedOverrides: SeoOverrides | null = null;
let loadedOnce = false;
let inFlightOverrides: Promise<SeoOverrides | null> | null = null;

const SEARCH_CRAWLER_RE =
  /googlebot|adsbot-google|mediapartners-google|google-inspectiontool|bingbot|slurp|duckduckbot|baiduspider|yandexbot|sogou|exabot|facebot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|applebot|crawler|spider|headlesschrome/i;

export function isSearchCrawler(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return SEARCH_CRAWLER_RE.test(ua);
}

export function setSeoOverridesCache(next: SeoOverrides | null): void {
  cachedOverrides = next;
  loadedOnce = true;
}

export async function loadPublicSeoOverrides(): Promise<SeoOverrides | null> {
  if (loadedOnce) return cachedOverrides;
  if (typeof window === 'undefined') return null;
  if (isSearchCrawler()) {
    loadedOnce = true;
    return null;
  }
  if (inFlightOverrides) return inFlightOverrides;
  inFlightOverrides = (async () => {
    try {
      const res = await fetch('/api/seo/public', { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        loadedOnce = true;
        return null;
      }
      const json = (await res.json()) as SeoOverrides;
      cachedOverrides = json && typeof json === 'object' ? json : null;
      loadedOnce = true;
      return cachedOverrides;
    } catch {
      loadedOnce = true;
      return null;
    } finally {
      inFlightOverrides = null;
    }
  })();
  return inFlightOverrides;
}

function upsertMeta(
  selector: string,
  attr: 'name' | 'property',
  key: string,
  content: string
): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertRouteJsonLd(schema: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('mh-route-jsonld');
  if (!schema) {
    existing?.remove();
    return;
  }
  const script = existing ?? document.createElement('script');
  script.id = 'mh-route-jsonld';
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(schema);
  if (!existing) {
    document.head.appendChild(script);
  }
}

export function applyRouteSeo(pathname: string): void {
  if (typeof document === 'undefined') return;

  const resolved = resolveEffectiveMeta(pathname, cachedOverrides);

  document.title = resolved.title;
  upsertMeta('meta[name="description"]', 'name', 'description', resolved.description);
  upsertMeta('meta[name="robots"]', 'name', 'robots', resolved.robots);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', resolved.title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', resolved.description);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', resolved.canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', resolved.title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', resolved.description);

  // Enforce exactly one canonical link tag
  const existingCanonicals = Array.from(
    document.head.querySelectorAll('link[rel="canonical"]')
  ) as HTMLLinkElement[];
  const canonical = existingCanonicals[0] ?? document.createElement('link');
  canonical.setAttribute('rel', 'canonical');
  canonical.setAttribute('href', resolved.canonicalUrl);
  if (existingCanonicals.length === 0) {
    document.head.appendChild(canonical);
  }
  for (let i = 1; i < existingCanonicals.length; i += 1) {
    existingCanonicals[i].remove();
  }

  upsertRouteJsonLd(buildBreadcrumbJsonLd(pathname));
}

export function applyCustomRouteSeo(opts: {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  schemas?: Array<Record<string, unknown>>;
}): void {
  if (typeof document === 'undefined') return;
  document.title = opts.title;
  upsertMeta('meta[name="description"]', 'name', 'description', opts.description);
  upsertMeta('meta[name="robots"]', 'name', 'robots', opts.robots);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', opts.title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', opts.description);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', opts.canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', opts.title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', opts.description);

  const existingCanonicals = Array.from(
    document.head.querySelectorAll('link[rel="canonical"]')
  ) as HTMLLinkElement[];
  const canonical = existingCanonicals[0] ?? document.createElement('link');
  canonical.setAttribute('rel', 'canonical');
  canonical.setAttribute('href', opts.canonicalUrl);
  if (existingCanonicals.length === 0) {
    document.head.appendChild(canonical);
  }
  for (let i = 1; i < existingCanonicals.length; i += 1) {
    existingCanonicals[i].remove();
  }

  const schemas = opts.schemas?.filter(Boolean) ?? [];
  if (schemas.length === 0) {
    upsertRouteJsonLd(null);
  } else if (schemas.length === 1) {
    upsertRouteJsonLd(schemas[0]);
  } else {
    upsertRouteJsonLd({
      '@context': 'https://schema.org',
      '@graph': schemas.map(({ '@context': _ctx, ...rest }) => rest),
    });
  }
}
