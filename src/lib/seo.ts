interface RouteSeoMeta {
  title: string;
  description: string;
  robots?: string;
}

const DEFAULT_META: RouteSeoMeta = {
  title: 'Mwalimu Hub Kenya – CBC School Management & AI Platform',
  description:
    "Kenya's all-in-one CBC school management platform with exam results, learner analytics, digital library, bulk SMS, and Wafula AI assistant for schools.",
  robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
};

const ROUTE_SEO_MAP: Array<{ match: (path: string) => boolean; meta: RouteSeoMeta }> = [
  {
    match: (p) => p === '/library' || p.startsWith('/library/'),
    meta: {
      title: 'Public Learning Library – CBC Notes, Past Papers & Books | Mwalimu Hub',
      description:
        'Browse CBC notes, schemes of work, revision papers, and digital textbooks shared by Kenyan educators on Mwalimu Hub Kenya.',
    },
  },
  {
    match: (p) => p === '/wafula' || p === '/library-assistant',
    meta: {
      title: 'Wafula AI – Free Kenyan CBC Study & Teaching Assistant | Mwalimu Hub',
      description:
        'Ask Wafula AI for CBC lesson ideas, homework guidance, revision help, and research notes — free for learners, teachers, and parents.',
    },
  },
  {
    match: (p) =>
      p === '/results' ||
      p === '/results-portal' ||
      p === '/portal' ||
      p.startsWith('/results/'),
    meta: {
      title: 'Official Exam Results Portal | Mwalimu Hub Kenya',
      description:
        'Check official Kenyan CBC exam results, performance levels, and downloadable report slips securely with admission number and first name.',
    },
  },
  {
    match: (p) => p === '/login',
    meta: {
      title: 'Sign In – School Staff & Learner Portal | Mwalimu Hub Kenya',
      description:
        'Sign in to Mwalimu Hub Kenya to manage classes, enter marks, generate CBC report cards, access your school library, and connect with parents.',
    },
  },
  {
    match: (p) => p.startsWith('/teach') || p.startsWith('/learn'),
    meta: {
      title: 'Mwalimu Hub Kenya – School Workspace',
      description:
        "Kenya's all-in-one CBC school management workspace for teachers, school leaders, and learners.",
      robots: 'noindex, nofollow',
    },
  },
];

function upsertMeta(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export const CANONICAL_ORIGIN = 'https://www.mwalimuhubtool.online';

export function buildCanonicalUrl(pathname: string): string {
  const raw = (pathname || '/').trim();
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  const cleanPath = withSlash === '/' ? '/' : withSlash.replace(/\/+$/, '');
  return `${CANONICAL_ORIGIN}${cleanPath}`;
}

export function applyRouteSeo(pathname: string): void {
  if (typeof document === 'undefined') return;

  const entry = ROUTE_SEO_MAP.find((r) => r.match(pathname));
  const meta = entry?.meta ?? DEFAULT_META;
  const canonicalUrl = buildCanonicalUrl(pathname);

  document.title = meta.title;
  upsertMeta('meta[name="description"]', 'name', 'description', meta.description);
  upsertMeta('meta[name="robots"]', 'name', 'robots', meta.robots ?? DEFAULT_META.robots!);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', meta.title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', meta.description);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);

  let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalUrl);
}
