export const CANONICAL_ORIGIN = 'https://www.mwalimuhubtool.online';
export const BRAND_OWNER = 'Hart Technologies';
export const BRAND_SITE_NAME = 'Mwalimu Hub Kenya';
export const DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/icon-512.png`;

export interface PublicSeoPageConfig {
  path: string;
  label: string;
  title: string;
  description: string;
  h1: string;
  lastmod: string;
  includeInSitemap: boolean;
  breadcrumbName?: string;
  keywordsHint?: string;
}

export interface SeoOverrides {
  globalTitle?: string;
  globalDescription?: string;
  pages?: Record<string, { title?: string; description?: string }>;
  searchConsoleVerified?: boolean;
  verificationHint?: string;
  updatedAt?: string;
}

export const PUBLIC_SEO_PAGES: readonly PublicSeoPageConfig[] = [
  {
    path: '/',
    label: 'Homepage',
    title: 'Mwalimu Hub Kenya | CBC School Management System & AI Tools',
    description:
      'Manage your Kenyan school with Mwalimu Hub. Simplify CBC assessments, learner records, report cards, school administration and teacher workflows with practical digital tools and AI-powered educational support.',
    h1: 'Mwalimu Hub Kenya — CBC School Management System',
    lastmod: '2026-12-26',
    includeInSitemap: true,
  },
  {
    path: '/library',
    label: 'Public Learning Library',
    title: 'Public Learning Library | CBC Resources, Schemes & Past Papers | Mwalimu Hub',
    description:
      'Explore Kenyan CBC learning resources, schemes of work, lesson plans, revision materials, and past papers shared for teachers, learners, and parents on Mwalimu Hub.',
    h1: 'Public Learning Library',
    lastmod: '2026-12-25',
    includeInSitemap: true,
    breadcrumbName: 'Public Library',
  },
  {
    path: '/wafula',
    label: 'Wafula AI Assistant',
    title: 'Wafula AI | Kenyan CBC Study & Teaching Assistant | Mwalimu Hub',
    description:
      'Use Wafula AI for Kenyan CBC lesson preparation, educational research, homework explanations, and revision guidance — built by Hart Technologies for teachers and learners.',
    h1: 'Wafula AI Assistant',
    lastmod: '2026-12-25',
    includeInSitemap: true,
    breadcrumbName: 'Wafula AI',
  },
  {
    path: '/results',
    label: 'Exam Results Portal',
    title: 'Online School Exam Results Portal | Mwalimu Hub Kenya',
    description:
      'Secure online Kenyan CBC examination results portal. Parents and guardians verify learner details to view official performance levels and downloadable PDF report cards.',
    h1: 'Online Exam Results Portal',
    lastmod: '2026-12-25',
    includeInSitemap: true,
    breadcrumbName: 'Exam Results Portal',
  },
  {
    path: '/results-portal',
    label: 'Parent Results Landing',
    title: 'Parent & Guardian Results Portal | Mwalimu Hub Kenya',
    description:
      'Access official CBC assessment slips and report cards published by your school on Mwalimu Hub Kenya using the learner admission number and first name.',
    h1: 'Parent Results Portal',
    lastmod: '2026-12-25',
    includeInSitemap: true,
    breadcrumbName: 'Results Portal',
  },
  {
    path: '/support',
    label: 'Support & Onboarding',
    title: 'Support & School Onboarding | Mwalimu Hub Kenya',
    description:
      'Get technical support, customer assistance, and CBC school onboarding guidance for Mwalimu Hub Kenya, developed and supported by Hart Technologies.',
    h1: 'Mwalimu Hub Support Centre',
    lastmod: '2026-12-26',
    includeInSitemap: true,
    breadcrumbName: 'Support',
  },
  {
    path: '/privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy & Learner Data Protection | Mwalimu Hub Kenya',
    description:
      'Read how Mwalimu Hub Kenya by Hart Technologies safeguards school records, teacher accounts, and learner personal data under the Kenya Data Protection Act, 2019.',
    h1: 'Privacy Policy',
    lastmod: '2026-12-26',
    includeInSitemap: true,
    breadcrumbName: 'Privacy Policy',
  },
  {
    path: '/terms',
    label: 'Terms & Conditions',
    title: 'Terms & Conditions | Mwalimu Hub Kenya',
    description:
      'Review the terms of service governing schools, teachers, parents, and public library visitors using Mwalimu Hub Kenya by Hart Technologies.',
    h1: 'Terms & Conditions',
    lastmod: '2026-12-26',
    includeInSitemap: true,
    breadcrumbName: 'Terms & Conditions',
  },
] as const;

export const PRIVATE_NOINDEX_PREFIXES = [
  '/login',
  '/teach',
  '/learn',
  '/api',
  '/pay',
  '/change-password',
] as const;

export function normalizeSeoPath(pathname: string): string {
  const raw = String(pathname || '/').split('?')[0].split('#')[0].trim();
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  if (withSlash === '/') return '/';
  return withSlash.replace(/\/+$/, '') || '/';
}

export function buildCanonicalUrl(pathname: string): string {
  return `${CANONICAL_ORIGIN}${normalizeSeoPath(pathname)}`;
}

export function isPrivateNoindexPath(pathname: string): boolean {
  const clean = normalizeSeoPath(pathname).toLowerCase();
  return PRIVATE_NOINDEX_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function getPublicSeoPage(pathname: string): PublicSeoPageConfig | null {
  const clean = normalizeSeoPath(pathname);
  if (clean === '/portal') {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/results-portal') ?? null;
  }
  if (clean === '/library-assistant') {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/wafula') ?? null;
  }
  if (clean.startsWith('/library/')) {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/library') ?? null;
  }
  if (clean.startsWith('/results/')) {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/results') ?? null;
  }
  return PUBLIC_SEO_PAGES.find((p) => p.path === clean) ?? null;
}

export function resolveEffectiveMeta(
  pathname: string,
  overrides?: SeoOverrides | null
): {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  isIndexable: boolean;
  pageConfig: PublicSeoPageConfig | null;
} {
  const clean = normalizeSeoPath(pathname);

  if (isPrivateNoindexPath(clean)) {
    const isLogin = clean === '/login';
    return {
      title: isLogin
        ? 'Sign In | Mwalimu Hub Kenya'
        : 'Workspace | Mwalimu Hub Kenya',
      description: isLogin
        ? 'Sign in to your Mwalimu Hub Kenya school workspace for teachers, school leaders, and learners.'
        : 'Private authenticated workspace for Mwalimu Hub Kenya.',
      canonicalUrl: isLogin ? buildCanonicalUrl('/login') : buildCanonicalUrl(clean),
      robots: 'noindex, nofollow',
      isIndexable: false,
      pageConfig: null,
    };
  }

  const pageConfig = getPublicSeoPage(clean);
  if (pageConfig) {
    const pageOverride = overrides?.pages?.[pageConfig.path];
    const isAlias =
      clean === '/portal' || clean === '/library-assistant';
    const canonicalPath = isAlias ? pageConfig.path : clean;
    const title =
      pageOverride?.title?.trim() ||
      (pageConfig.path === '/' ? overrides?.globalTitle?.trim() : '') ||
      pageConfig.title;
    const description =
      pageOverride?.description?.trim() ||
      (pageConfig.path === '/' ? overrides?.globalDescription?.trim() : '') ||
      pageConfig.description;

    return {
      title,
      description,
      canonicalUrl: buildCanonicalUrl(canonicalPath),
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      isIndexable: true,
      pageConfig,
    };
  }

  return {
    title: overrides?.globalTitle?.trim() || PUBLIC_SEO_PAGES[0].title,
    description: overrides?.globalDescription?.trim() || PUBLIC_SEO_PAGES[0].description,
    canonicalUrl: buildCanonicalUrl('/'),
    robots: 'noindex, follow',
    isIndexable: false,
    pageConfig: null,
  };
}

export function buildBreadcrumbJsonLd(pathname: string): Record<string, unknown> | null {
  const clean = normalizeSeoPath(pathname);
  if (clean === '/' || isPrivateNoindexPath(clean)) return null;
  const page = getPublicSeoPage(clean);
  if (!page || !page.breadcrumbName) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Mwalimu Hub Kenya',
        item: `${CANONICAL_ORIGIN}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: page.breadcrumbName,
        item: buildCanonicalUrl(page.path),
      },
    ],
  };
}

export interface ExtraSitemapUrl {
  loc: string;
  lastmod?: string;
}

export function buildSitemapXml(
  overrides?: SeoOverrides | null,
  extraUrls?: ReadonlyArray<ExtraSitemapUrl>
): string {
  const lastmodFallback = overrides?.updatedAt ? overrides.updatedAt.slice(0, 10) : '';
  const seen = new Set<string>();
  const entries: string[] = [];

  for (const page of PUBLIC_SEO_PAGES.filter((p) => p.includeInSitemap)) {
    const loc = buildCanonicalUrl(page.path);
    if (seen.has(loc)) continue;
    seen.add(loc);
    const pageHasOverride = Boolean(
      overrides?.pages?.[page.path]?.title || overrides?.pages?.[page.path]?.description
    );
    const lastmod =
      pageHasOverride && lastmodFallback ? lastmodFallback : page.lastmod;
    entries.push(`  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`);
  }

  if (Array.isArray(extraUrls)) {
    for (const extra of extraUrls) {
      const loc = extra.loc.startsWith('http') ? extra.loc : buildCanonicalUrl(extra.loc);
      if (!loc.startsWith(`${CANONICAL_ORIGIN}/`) || isPrivateNoindexPath(loc.replace(CANONICAL_ORIGIN, ''))) {
        continue;
      }
      if (seen.has(loc)) continue;
      seen.add(loc);
      const lm = extra.lastmod && /^\d{4}-\d{2}-\d{2}/.test(extra.lastmod) ? extra.lastmod.slice(0, 10) : '';
      entries.push(
        lm
          ? `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lm}</lastmod>\n  </url>`
          : `  <url>\n    <loc>${loc}</loc>\n  </url>`
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function buildRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /assets/',
    'Allow: /brand/',
    'Allow: /library',
    'Allow: /wafula',
    'Allow: /results',
    'Allow: /results-portal',
    'Allow: /support',
    'Allow: /privacy',
    'Allow: /terms',
    '',
    '# Private authenticated workspaces & technical paths',
    'Disallow: /api/',
    'Disallow: /teach/',
    'Disallow: /learn/',
    'Disallow: /login',
    'Disallow: /pay/',
    'Disallow: /change-password',
    '',
    `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildBaseGraphJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${CANONICAL_ORIGIN}/#organization`,
        name: BRAND_OWNER,
        url: `${CANONICAL_ORIGIN}/`,
        logo: DEFAULT_OG_IMAGE,
        brand: {
          '@type': 'Brand',
          name: BRAND_SITE_NAME,
        },
        contactPoint: [
          {
            '@type': 'ContactPoint',
            contactType: 'customer support',
            email: 'supportdesk@mwalimuhubkenya.co.ke',
            areaServed: 'KE',
            availableLanguage: ['en', 'sw'],
          },
          {
            '@type': 'ContactPoint',
            contactType: 'general inquiries',
            email: 'info@mwalimuhubkenya.co.ke',
            areaServed: 'KE',
            availableLanguage: ['en', 'sw'],
          },
        ],
        areaServed: {
          '@type': 'Country',
          name: 'Kenya',
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${CANONICAL_ORIGIN}/#website`,
        url: `${CANONICAL_ORIGIN}/`,
        name: BRAND_SITE_NAME,
        inLanguage: 'en-KE',
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${CANONICAL_ORIGIN}/library?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${CANONICAL_ORIGIN}/#software`,
        name: 'Mwalimu Hub',
        alternateName: BRAND_SITE_NAME,
        url: `${CANONICAL_ORIGIN}/`,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web browser',
        description:
          'Kenyan CBC school management platform for assessment tracking, merit lists, report cards, timetables, digital library resources, parent results portals, and Wafula AI educational assistance.',
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      },
    ],
  };
}
