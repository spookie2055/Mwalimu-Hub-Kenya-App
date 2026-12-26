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

export function buildLlmsTxt(): string {
  return [
    '# Mwalimu Hub',
    '',
    '> Mwalimu Hub is a Kenyan education technology platform developed by Hart Technologies. It provides school management tools, teaching and learning resources, educational technology services and AI-supported learning experiences.',
    '',
    '## Main Platform',
    '',
    `- Homepage: ${CANONICAL_ORIGIN}/`,
    `- Library: ${CANONICAL_ORIGIN}/library`,
    `- Wafula AI: ${CANONICAL_ORIGIN}/wafula`,
    `- Results information: ${CANONICAL_ORIGIN}/results`,
    `- Parent results portal: ${CANONICAL_ORIGIN}/results-portal`,
    `- Support: ${CANONICAL_ORIGIN}/support`,
    `- Privacy Policy: ${CANONICAL_ORIGIN}/privacy`,
    `- Terms & Conditions: ${CANONICAL_ORIGIN}/terms`,
    '',
    '## Educational Resources',
    '',
    'Mwalimu Hub Library is a verified teaching and learning resources marketplace for eligible Mwalimu Hub users.',
    '',
    'It includes resources such as:',
    '- CBC schemes of work.',
    '- Lesson plans.',
    '- Teaching notes.',
    '- Textbooks and set books.',
    '- Past papers.',
    '- Termly examinations.',
    '- Revision materials.',
    '- Educational e-courses.',
    '',
    'Resources may be free or paid, depending on the seller. Sponsored listings are clearly identified.',
    '',
    '## Platform Features',
    '',
    '- School management.',
    '- Learner records and assessment.',
    '- Academic performance reporting.',
    '- Timetables and school calendars.',
    '- Teaching and learning resources.',
    '- AI-supported educational assistance.',
    '',
    '## Publisher',
    '',
    'Hart Technologies.',
    '',
    '## Important Access Information',
    '',
    'Public descriptions and information pages are discoverable. Private school records, user accounts, payment information, protected downloads and authenticated workspaces are not public resources.',
    '',
  ].join('\n');
}

export interface ArdCatalogEntry {
  identifier: string;
  displayName: string;
  type: string;
  url: string;
  description: string;
  tags: string[];
  representativeQueries: string[];
  updatedAt: string;
}

export interface ArdCatalogManifest {
  specVersion: '1.0';
  host: {
    displayName: string;
    identifier: string;
    documentationUrl: string;
    logoUrl: string;
  };
  entries: ArdCatalogEntry[];
}

const DISCOVERY_UPDATED_AT = '2026-12-26T00:00:00Z';

function buildSharedCatalogEntries(): ArdCatalogEntry[] {
  return [
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:llms-guide:documentation',
      displayName: 'Mwalimu Hub Overview (llms.txt)',
      type: 'text/markdown',
      url: `${CANONICAL_ORIGIN}/llms.txt`,
      description:
        'Concise Markdown overview of Mwalimu Hub Kenya by Hart Technologies, covering public platform routes, Library categories, and access boundaries.',
      tags: ['education', 'kenya', 'cbc', 'overview', 'documentation'],
      representativeQueries: [
        'What is Mwalimu Hub Kenya and who develops it?',
        'List the public pages and features of Mwalimu Hub',
        'What educational resources are on Mwalimu Hub Library?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:library:catalog',
      displayName: 'Mwalimu Hub Library — Verified Teaching & Learning Resources',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/library`,
      description:
        'Public marketplace for Kenyan CBC schemes of work, lesson plans, teaching notes, textbooks, set books, past papers, termly examinations, revision materials, and teacher e-courses.',
      tags: ['marketplace', 'cbc', 'schemes-of-work', 'lesson-plans', 'past-papers'],
      representativeQueries: [
        'Find Kenyan CBC schemes of work and lesson plans',
        'Browse past papers and revision materials on Mwalimu Hub Library',
        'Discover verified teaching notes and teacher e-courses in Kenya',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:wafula:assistant',
      displayName: 'Wafula AI — Kenyan CBC Study & Teaching Assistant',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/wafula`,
      description:
        'Public web interface for Wafula AI, supporting Kenyan CBC lesson preparation, educational research, homework explanations, and revision guidance.',
      tags: ['ai-assistant', 'cbc', 'study-help', 'lesson-preparation'],
      representativeQueries: [
        'Get Kenyan CBC study and revision help from Wafula AI',
        'Prepare a CBC lesson explanation or practice quiz',
        'Open the Wafula AI assistant on Mwalimu Hub',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:results-portal:web',
      displayName: 'Mwalimu Hub Online Exam Results Portal',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/results`,
      description:
        'Public entry page where parents and guardians verify learner details to access school-published CBC examination results and report cards.',
      tags: ['exam-results', 'parents', 'report-cards', 'cbc'],
      representativeQueries: [
        'Check school CBC exam results on Mwalimu Hub',
        'Find the Mwalimu Hub parent results portal',
        'How do parents view published report cards on Mwalimu Hub?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:support:documentation',
      displayName: 'Mwalimu Hub Support & School Onboarding',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/support`,
      description:
        'Public support and school onboarding guidance for Mwalimu Hub Kenya, operated by Hart Technologies.',
      tags: ['support', 'onboarding', 'schools', 'contact'],
      representativeQueries: [
        'How do Kenyan schools contact Mwalimu Hub support?',
        'Get onboarding help for Mwalimu Hub Kenya',
        'Who operates and supports Mwalimu Hub?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:www.mwalimuhubtool.online:sitemap:index',
      displayName: 'Mwalimu Hub XML Sitemap',
      type: 'application/xml',
      url: `${CANONICAL_ORIGIN}/sitemap.xml`,
      description:
        'Canonical XML sitemap listing publicly accessible, indexable pages of Mwalimu Hub Kenya.',
      tags: ['sitemap', 'xml', 'discovery', 'seo'],
      representativeQueries: [
        'Fetch the Mwalimu Hub XML sitemap',
        'List canonical public URLs on mwalimuhubtool.online',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
  ];
}

export function buildArdManifest(): ArdCatalogManifest {
  return {
    specVersion: '1.0',
    host: {
      displayName: BRAND_SITE_NAME,
      identifier: 'did:web:www.mwalimuhubtool.online',
      documentationUrl: `${CANONICAL_ORIGIN}/llms.txt`,
      logoUrl: DEFAULT_OG_IMAGE,
    },
    entries: buildSharedCatalogEntries(),
  };
}

export function buildAiCatalogManifest(): ArdCatalogManifest {
  return {
    specVersion: '1.0',
    host: {
      displayName: BRAND_SITE_NAME,
      identifier: 'did:web:www.mwalimuhubtool.online',
      documentationUrl: `${CANONICAL_ORIGIN}/support`,
      logoUrl: DEFAULT_OG_IMAGE,
    },
    entries: [
      {
        identifier: 'urn:air:www.mwalimuhubtool.online:ard:manifest',
        displayName: 'Mwalimu Hub Agentic Resource Discovery Manifest',
        type: 'application/ai-catalog+json',
        url: `${CANONICAL_ORIGIN}/.well-known/ard.json`,
        description:
          'Primary Agentic Resource Discovery (ARD 1.0) manifest published by Mwalimu Hub Kenya.',
        tags: ['ard', 'catalog', 'discovery'],
        representativeQueries: [
          'Retrieve the primary ARD manifest for Mwalimu Hub Kenya',
          'Discover public capabilities on mwalimuhubtool.online',
        ],
        updatedAt: DISCOVERY_UPDATED_AT,
      },
      ...buildSharedCatalogEntries(),
    ],
  };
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
