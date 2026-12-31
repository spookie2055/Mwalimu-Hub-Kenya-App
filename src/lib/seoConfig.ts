export const CANONICAL_ORIGIN = 'https://mwalimuhubtool.online';
export const BRAND_OWNER = 'Hart Technologies Kenya';
export const BRAND_SITE_NAME = 'Mwalimu Hub Kenya';
export const BRAND_ALTERNATE_NAME = 'Mwalimu Hub';
export const DEFAULT_LOGO_URL = `${CANONICAL_ORIGIN}/logo.png`;
export const DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/logo.png`;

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
    title: 'Mwalimu Hub Kenya | CBC School Management & Exam Results',
    description:
      'Mwalimu Hub Kenya helps Kenyan schools manage CBC assessments, examination results, digital report cards, merit lists, teacher workflows and secure parent results verification.',
    h1: 'Mwalimu Hub Kenya',
    lastmod: '2026-12-29',
    includeInSitemap: true,
  },
  {
    path: '/about',
    label: 'About',
    title: 'About Mwalimu Hub Kenya | CBC School Platform',
    description:
      'Learn how Mwalimu Hub Kenya supports schools, teachers, and parents with CBC exam results, merit lists, digital report cards, and daily classroom workflows.',
    h1: 'About Mwalimu Hub Kenya',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'About',
  },
  {
    path: '/contact',
    label: 'Contact',
    title: 'Contact Mwalimu Hub Kenya | Support & School Inquiries',
    description:
      'Contact Mwalimu Hub Kenya for school onboarding, parent report card help, account assistance, privacy requests, and general platform inquiries.',
    h1: 'Contact Mwalimu Hub Kenya',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Contact',
  },
  {
    path: '/library',
    label: 'Public Learning Library',
    title: 'Public Learning Library | CBC Resources, Schemes & Past Papers | Mwalimu Hub Kenya',
    description:
      'Explore Kenyan CBC learning resources, schemes of work, lesson plans, revision materials, and past papers shared for teachers, learners, and parents.',
    h1: 'Public Learning Library',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Public Library',
  },
  {
    path: '/library/teaching-resources',
    label: 'Teaching Resources',
    title: 'Teaching Resources Kenya | Schemes, Lesson Plans & Notes | Mwalimu Hub',
    description:
      'Explore verified teaching resources for Kenyan educators on Mwalimu Hub Library: CBC schemes of work, lesson plans, teaching notes, records of work, aids, and teacher e-courses.',
    h1: 'Teaching Resources for Kenyan Educators',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Teaching Resources',
  },
  {
    path: '/library/learning-resources',
    label: 'Learning Resources',
    title: 'Learning Resources Kenya | Textbooks, Set Books & Past Papers | Mwalimu Hub',
    description:
      'Discover verified learning resources for Kenyan learners and parents on Mwalimu Hub Library: textbooks, set books, past papers, termly exams, revision papers, and study notes.',
    h1: 'Learning Resources for Kenyan Learners & Parents',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Learning Resources',
  },
  {
    path: '/library/schemes-of-work',
    label: 'CBC Schemes of Work',
    title: 'Schemes of Work for CBC Kenya | Mwalimu Hub',
    description:
      'Explore CBC schemes of work for Kenyan teachers. Discover structured teaching plans, learning outcomes, suggested activities and educational resources with Mwalimu Hub.',
    h1: 'Schemes of Work for CBC Kenya',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Schemes of Work',
  },
  {
    path: '/library/lesson-plans',
    label: 'CBC Lesson Plans',
    title: 'CBC Lesson Plans for Kenyan Teachers | Mwalimu Hub',
    description:
      'Explore CBC lesson planning resources for Kenyan teachers, including learning outcomes, learning experiences, assessment strategies and structured lesson preparation.',
    h1: 'CBC Lesson Plans for Kenyan Teachers',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Lesson Plans',
  },
  {
    path: '/library/revision-resources',
    label: 'Revision Resources',
    title: 'CBC Revision Papers & Practice Packs Kenya | Mwalimu Hub Library',
    description:
      'Explore targeted CBC revision papers, holiday assignments, and topical practice packs for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Revision Papers & Topical Practice Packs',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Revision Papers',
  },
  {
    path: '/library/marking-schemes',
    label: 'Marking Schemes',
    title: 'CBC Marking Schemes & Answer Guides Kenya | Mwalimu Hub Library',
    description:
      'Access verified marking schemes, worked solutions, and scoring rubrics for Kenyan examinations and past papers on Mwalimu Hub Library.',
    h1: 'Marking Schemes & Worked Answer Guides',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Marking Schemes',
  },
  {
    path: '/library/study-notes',
    label: 'Study Notes',
    title: 'Student Study Notes & Summaries Kenya | Mwalimu Hub Library',
    description:
      'Discover concise student study notes, concept summaries, and revision booklets for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Study Notes & Concise Concept Summaries',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Study Notes',
  },
  {
    path: '/library/ebooks',
    label: 'E-Books',
    title: 'Educational E-Books Kenya | Mwalimu Hub Library',
    description:
      'Browse educational e-books, storybooks, and digital reading titles for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Educational E-Books & Digital Readers',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'E-Books',
  },
  {
    path: '/library/learner-courses',
    label: 'Learner E-Courses',
    title: 'Online E-Courses for Learners Kenya | Mwalimu Hub Library',
    description:
      'Join structured online e-courses covering study skills, digital literacy, and CBC subject mastery for Kenyan learners on Mwalimu Hub Library.',
    h1: 'Online E-Courses for Kenyan Learners',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Learner E-Courses',
  },
  {
    path: '/library/other-learning',
    label: 'Other Learning Materials',
    title: 'Other Learning Materials Kenya | Mwalimu Hub Library',
    description:
      'Explore supplementary worksheets, career guidance booklets, and general learning materials on Mwalimu Hub Library.',
    h1: 'Other Learning Materials & Reference Guides',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Other Learning Materials',
  },
  {
    path: '/library/teacher-development',
    label: 'Teacher Development',
    title: 'Teacher Professional Development Resources Kenya | Mwalimu Hub Library',
    description:
      'Explore teacher professional development guides, classroom leadership toolkits, and reflective practice resources for Kenyan educators on Mwalimu Hub Library.',
    h1: 'Teacher Professional Development Resources',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Teacher Development',
  },
  {
    path: '/library/teacher-courses',
    label: 'Teacher E-Courses',
    title: 'Teacher E-Courses & Online Training Kenya | Mwalimu Hub Library',
    description:
      'Join self-paced teacher e-courses covering CBC pedagogy, digital literacy, and educational technology on Mwalimu Hub Library.',
    h1: 'E-Courses for Kenyan Teachers',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Teacher E-Courses',
  },
  {
    path: '/library/online-courses',
    label: 'Online Courses',
    title: 'Online Courses & Digital Learning Kenya | Mwalimu Hub Library',
    description:
      'Explore online teacher training, digital literacy, and learner e-courses built for Kenya on Mwalimu Hub Library by Hart Technologies Kenya.',
    h1: 'E-Courses & Online Learning on Mwalimu Hub',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Online Courses',
  },
  {
    path: '/wafula',
    label: 'Wafula AI Assistant',
    title: 'Wafula AI | Kenyan CBC Study & Teaching Assistant | Mwalimu Hub Kenya',
    description:
      'Use Wafula AI for Kenyan CBC lesson preparation, educational research, homework explanations, and revision guidance built for teachers and learners.',
    h1: 'Wafula AI Assistant',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Wafula AI',
  },
  {
    path: '/results',
    label: 'Exam Results Portal',
    title: 'Online School Exam Results Portal | Mwalimu Hub Kenya',
    description:
      'Verify and view official Kenyan CBC examination results and downloadable PDF report cards published by partner schools on Mwalimu Hub Kenya.',
    h1: 'Online Exam Results Portal',
    lastmod: '2026-12-29',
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
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Results Portal',
  },
  {
    path: '/support',
    label: 'Support & Onboarding',
    title: 'Support & School Onboarding | Mwalimu Hub Kenya',
    description:
      'Get technical support, customer assistance, and CBC school onboarding guidance for Mwalimu Hub Kenya.',
    h1: 'Mwalimu Hub Support Centre',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Support',
  },
  {
    path: '/privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy & Learner Data Protection | Mwalimu Hub Kenya',
    description:
      'Read how Mwalimu Hub Kenya safeguards school records, teacher accounts, and learner personal data under the Kenya Data Protection Act, 2019.',
    h1: 'Privacy Policy',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Privacy Policy',
  },
  {
    path: '/terms',
    label: 'Terms & Conditions',
    title: 'Terms & Conditions | Mwalimu Hub Kenya',
    description:
      'Review the terms of service governing schools, teachers, parents, and public visitors using Mwalimu Hub Kenya.',
    h1: 'Terms & Conditions',
    lastmod: '2026-12-29',
    includeInSitemap: true,
    breadcrumbName: 'Terms & Conditions',
  },
] as const;

export const PRIVATE_NOINDEX_PREFIXES = [
  '/login',
  '/admin',
  '/teach',
  '/learn',
  '/api',
  '/pay',
  '/change-password',
  '/ref',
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
  if (PRIVATE_NOINDEX_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`))) {
    return true;
  }
  // Individual school/exam/learner report paths under /results/:slug are never indexable
  if (clean.startsWith('/results/')) {
    return true;
  }
  return false;
}

export function getPublicSeoPage(pathname: string): PublicSeoPageConfig | null {
  const clean = normalizeSeoPath(pathname);
  if (clean === '/portal') {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/results-portal') ?? null;
  }
  if (clean === '/library-assistant') {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/wafula') ?? null;
  }
  const exact = PUBLIC_SEO_PAGES.find((p) => p.path === clean);
  if (exact) {
    return exact;
  }
  if (clean.startsWith('/library/')) {
    return PUBLIC_SEO_PAGES.find((p) => p.path === '/library') ?? null;
  }
  if (clean.startsWith('/results/')) {
    return null;
  }
  return null;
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
    const isIndividualResult = clean.startsWith('/results/');
    return {
      title: isIndividualResult
        ? 'Learner Exam Report | Mwalimu Hub Kenya'
        : isLogin
          ? 'Sign In | Mwalimu Hub Kenya'
          : 'Workspace | Mwalimu Hub Kenya',
      description: isIndividualResult
        ? 'Private learner exam report verification on Mwalimu Hub Kenya. Individual learner reports are not indexed by search engines.'
        : isLogin
          ? 'Sign in to your Mwalimu Hub Kenya school workspace for teachers, school leaders, and learners.'
          : 'Private authenticated workspace for Mwalimu Hub Kenya.',
      canonicalUrl: isIndividualResult ? buildCanonicalUrl('/results') : buildCanonicalUrl(clean),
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

  const TEACHING_SUB_PATHS = new Set([
    '/library/schemes-of-work',
    '/library/lesson-plans',
    '/library/teacher-development',
    '/library/teacher-courses',
    '/library/online-courses',
  ]);
  const LEARNING_SUB_PATHS = new Set([
    '/library/revision-resources',
    '/library/marking-schemes',
    '/library/study-notes',
    '/library/ebooks',
    '/library/learner-courses',
    '/library/other-learning',
  ]);

  if (page.path === '/library/teaching-resources' || page.path === '/library/learning-resources') {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: BRAND_SITE_NAME,
          item: `${CANONICAL_ORIGIN}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Mwalimu Hub Library',
          item: `${CANONICAL_ORIGIN}/library`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: page.breadcrumbName,
          item: buildCanonicalUrl(page.path),
        },
      ],
    };
  }

  if (TEACHING_SUB_PATHS.has(page.path) || LEARNING_SUB_PATHS.has(page.path)) {
    const isTeaching = TEACHING_SUB_PATHS.has(page.path);
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: BRAND_SITE_NAME,
          item: `${CANONICAL_ORIGIN}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Mwalimu Hub Library',
          item: `${CANONICAL_ORIGIN}/library`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: isTeaching ? 'Teaching Resources' : 'Learning Resources',
          item: `${CANONICAL_ORIGIN}${isTeaching ? '/library/teaching-resources' : '/library/learning-resources'}`,
        },
        {
          '@type': 'ListItem',
          position: 4,
          name: page.breadcrumbName,
          item: buildCanonicalUrl(page.path),
        },
      ],
    };
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: BRAND_SITE_NAME,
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

function escapeXmlValue(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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
    entries.push(`  <url>\n    <loc>${escapeXmlValue(loc)}</loc>\n    <lastmod>${escapeXmlValue(lastmod)}</lastmod>\n  </url>`);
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
          ? `  <url>\n    <loc>${escapeXmlValue(loc)}</loc>\n    <lastmod>${escapeXmlValue(lm)}</lastmod>\n  </url>`
          : `  <url>\n    <loc>${escapeXmlValue(loc)}</loc>\n  </url>`
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function buildRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /about',
    'Allow: /contact',
    'Allow: /library',
    'Allow: /library/',
    'Allow: /library/schemes-of-work',
    'Allow: /library/lesson-plans',
    'Allow: /wafula',
    'Allow: /results',
    'Allow: /results-portal',
    'Allow: /support',
    'Allow: /privacy',
    'Allow: /terms',
    'Allow: /assets/',
    'Allow: /brand/',
    '',
    '# Private authenticated workspaces & internal routes',
    'Disallow: /api/',
    'Disallow: /admin/',
    'Disallow: /teach/',
    'Disallow: /learn/',
    'Disallow: /login',
    'Disallow: /pay/',
    'Disallow: /change-password',
    'Disallow: /results/',
    'Disallow: /seo/',
    'Disallow: /ref/',
    '',
    `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildLlmsTxt(): string {
  return [
    '# Mwalimu Hub Kenya',
    '',
    '> Mwalimu Hub Kenya is a CBC school management and educational technology platform developed by Hart Technologies Kenya. It supports Kenyan schools with assessment management, examinations, digital report cards, merit lists, teacher workflows, learning resources, Wafula AI, and secure parent results verification.',
    '',
    '## About the Platform',
    '',
    '- Platform: Mwalimu Hub Kenya (also known as Mwalimu Hub)',
    '- Developer and owner: Hart Technologies Kenya',
    `- Official website: ${CANONICAL_ORIGIN}/`,
    '- Focus: Kenyan Competency-Based Curriculum (CBC) schools, teachers, learners, and parents/guardians.',
    '',
    '## Main Public Pages',
    '',
    `- Homepage: ${CANONICAL_ORIGIN}/`,
    `- About: ${CANONICAL_ORIGIN}/about`,
    `- Contact: ${CANONICAL_ORIGIN}/contact`,
    `- Library: ${CANONICAL_ORIGIN}/library`,
    `- Teaching Resources: ${CANONICAL_ORIGIN}/library/teaching-resources`,
    `- Learning Resources: ${CANONICAL_ORIGIN}/library/learning-resources`,
    `- CBC Schemes of Work: ${CANONICAL_ORIGIN}/library/schemes-of-work`,
    `- CBC Lesson Plans: ${CANONICAL_ORIGIN}/library/lesson-plans`,
    `- Revision Papers: ${CANONICAL_ORIGIN}/library/revision-resources`,
    `- Marking Schemes: ${CANONICAL_ORIGIN}/library/marking-schemes`,
    `- Study Notes: ${CANONICAL_ORIGIN}/library/study-notes`,
    `- E-Books: ${CANONICAL_ORIGIN}/library/ebooks`,
    `- Teacher Development: ${CANONICAL_ORIGIN}/library/teacher-development`,
    `- Teacher E-Courses: ${CANONICAL_ORIGIN}/library/teacher-courses`,
    `- Learner E-Courses: ${CANONICAL_ORIGIN}/library/learner-courses`,
    `- Online Courses: ${CANONICAL_ORIGIN}/library/online-courses`,
    `- Other Learning Materials: ${CANONICAL_ORIGIN}/library/other-learning`,
    `- Wafula AI: ${CANONICAL_ORIGIN}/wafula`,
    `- Results portal lookup: ${CANONICAL_ORIGIN}/results`,
    `- Parent results landing: ${CANONICAL_ORIGIN}/results-portal`,
    `- Support: ${CANONICAL_ORIGIN}/support`,
    `- Privacy Policy: ${CANONICAL_ORIGIN}/privacy`,
    `- Terms & Conditions: ${CANONICAL_ORIGIN}/terms`,
    '',
    '## Core Capabilities & Educational Resources',
    '',
    'Mwalimu Hub Kenya serves school leaders, teachers, learners, and parents with:',
    '- School management: assessment tracking, examination processing, merit lists, digital report cards, and class workflows.',
    '- Teacher tools: structured CBC schemes of work, lesson plans, and daily classroom preparation.',
    '- Mwalimu Hub Library: CBC schemes of work, lesson plans, teaching notes, textbooks and set books, past papers, marking schemes, termly examinations, revision materials, study notes, e-books, and online e-courses.',
    '- Wafula AI: educational assistant for Kenyan CBC lesson preparation, explanations, and revision guidance.',
    '- Public results information: overview and secure lookup entry for parents and guardians to verify school-published reports.',
    '',
    '## Access Boundaries & Privacy',
    '',
    'Only public informational pages and verified public resource listings are discoverable. Individual learner reports, private school records, user accounts, payment records, referral redirects, and authenticated workspaces are protected by server-side authentication and authorization and are never indexed.',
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

const DISCOVERY_UPDATED_AT = '2026-12-29T00:00:00Z';

function buildSharedCatalogEntries(): ArdCatalogEntry[] {
  return [
    {
      identifier: 'urn:air:mwalimuhubtool.online:llms-guide:documentation',
      displayName: 'Mwalimu Hub Kenya Overview (llms.txt)',
      type: 'text/markdown',
      url: `${CANONICAL_ORIGIN}/llms.txt`,
      description:
        'Concise Markdown overview of Mwalimu Hub Kenya covering public pages, CBC school features, and privacy boundaries.',
      tags: ['education', 'kenya', 'cbc', 'overview', 'documentation'],
      representativeQueries: [
        'What is Mwalimu Hub Kenya?',
        'List the public pages and features of Mwalimu Hub Kenya',
        'How does Mwalimu Hub Kenya protect learner results?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:about:page',
      displayName: 'About Mwalimu Hub Kenya',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/about`,
      description:
        'Plain overview of how Mwalimu Hub Kenya supports CBC school exam results, teacher workflows, and parent report verification.',
      tags: ['about', 'kenya', 'cbc', 'schools'],
      representativeQueries: [
        'About Mwalimu Hub Kenya platform',
        'Who uses Mwalimu Hub Kenya?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:contact:page',
      displayName: 'Contact Mwalimu Hub Kenya',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/contact`,
      description:
        'Contact details and support instructions for school onboarding, parent report card assistance, and privacy requests.',
      tags: ['contact', 'support', 'schools'],
      representativeQueries: [
        'How to contact Mwalimu Hub Kenya support',
        'Get school onboarding help from Mwalimu Hub Kenya',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:library:catalog',
      displayName: 'Mwalimu Hub Library — Teaching & Learning Resources',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/library`,
      description:
        'Public catalogue for Kenyan CBC schemes of work, lesson plans, teaching notes, textbooks, past papers, termly examinations, and revision materials.',
      tags: ['marketplace', 'cbc', 'schemes-of-work', 'lesson-plans', 'past-papers'],
      representativeQueries: [
        'Find Kenyan CBC schemes of work and lesson plans',
        'Browse past papers and revision materials on Mwalimu Hub Library',
        'Discover verified teaching notes in Kenya',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:library:schemes-of-work',
      displayName: 'Schemes of Work for CBC Kenya',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/library/schemes-of-work`,
      description:
        'Structured Kenyan CBC schemes of work guide covering termly planning, strands, learning outcomes, learning areas, grade coverage, and published teacher resources.',
      tags: ['schemes-of-work', 'cbc', 'kenya', 'teachers'],
      representativeQueries: [
        'Schemes of work for CBC Kenya teachers',
        'How to prepare a Kenyan CBC scheme of work on Mwalimu Hub',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:library:lesson-plans',
      displayName: 'CBC Lesson Plans for Kenyan Teachers',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/library/lesson-plans`,
      description:
        'CBC lesson planning guide for Kenyan teachers covering essential components, learning outcomes, learning experiences, assessment strategies, and published lesson plans.',
      tags: ['lesson-plans', 'cbc', 'kenya', 'teachers'],
      representativeQueries: [
        'CBC lesson plans for Kenyan teachers',
        'Essential components of a Kenyan CBC lesson plan',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:wafula:assistant',
      displayName: 'Wafula AI — Kenyan CBC Study & Teaching Assistant',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/wafula`,
      description:
        'Public web interface for Wafula AI, supporting Kenyan CBC lesson preparation, educational research, homework explanations, and revision guidance.',
      tags: ['ai-assistant', 'cbc', 'study-help', 'lesson-preparation'],
      representativeQueries: [
        'Get Kenyan CBC study and revision help from Wafula AI',
        'Prepare a CBC lesson explanation or practice quiz',
        'Open the Wafula AI assistant on Mwalimu Hub Kenya',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:results-portal:web',
      displayName: 'Mwalimu Hub Online Exam Results Portal',
      type: 'text/html',
      url: `${CANONICAL_ORIGIN}/results`,
      description:
        'Public lookup page where parents and guardians verify learner details to view school-published CBC examination results and report cards.',
      tags: ['exam-results', 'parents', 'report-cards', 'cbc'],
      representativeQueries: [
        'Check school CBC exam results on Mwalimu Hub Kenya',
        'Find the Mwalimu Hub parent results portal',
        'How do parents verify published report cards on Mwalimu Hub Kenya?',
      ],
      updatedAt: DISCOVERY_UPDATED_AT,
    },
    {
      identifier: 'urn:air:mwalimuhubtool.online:sitemap:index',
      displayName: 'Mwalimu Hub XML Sitemap',
      type: 'application/xml',
      url: `${CANONICAL_ORIGIN}/sitemap.xml`,
      description:
        'Canonical XML sitemap listing publicly accessible, indexable pages of Mwalimu Hub Kenya.',
      tags: ['sitemap', 'xml', 'discovery', 'seo'],
      representativeQueries: [
        'Fetch the Mwalimu Hub Kenya XML sitemap',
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
      identifier: 'did:web:mwalimuhubtool.online',
      documentationUrl: `${CANONICAL_ORIGIN}/llms.txt`,
      logoUrl: DEFAULT_LOGO_URL,
    },
    entries: buildSharedCatalogEntries(),
  };
}

export function buildAiCatalogManifest(): ArdCatalogManifest {
  return {
    specVersion: '1.0',
    host: {
      displayName: BRAND_SITE_NAME,
      identifier: 'did:web:mwalimuhubtool.online',
      documentationUrl: `${CANONICAL_ORIGIN}/support`,
      logoUrl: DEFAULT_LOGO_URL,
    },
    entries: [
      {
        identifier: 'urn:air:mwalimuhubtool.online:ard:manifest',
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
        '@type': 'WebSite',
        '@id': `${CANONICAL_ORIGIN}/#website`,
        name: BRAND_SITE_NAME,
        alternateName: BRAND_ALTERNATE_NAME,
        url: CANONICAL_ORIGIN,
        inLanguage: 'en-KE',
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${CANONICAL_ORIGIN}/library?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'Organization',
        '@id': `${CANONICAL_ORIGIN}/#organization`,
        name: BRAND_OWNER,
        alternateName: BRAND_SITE_NAME,
        url: CANONICAL_ORIGIN,
        logo: DEFAULT_LOGO_URL,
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
        '@type': 'SoftwareApplication',
        '@id': `${CANONICAL_ORIGIN}/#software`,
        name: BRAND_SITE_NAME,
        alternateName: [BRAND_ALTERNATE_NAME, 'mwalimuhubtool.online'],
        url: CANONICAL_ORIGIN,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web browser',
        description:
          'Mwalimu Hub Kenya is a CBC school management and educational technology platform developed by Hart Technologies Kenya providing school administration, assessment management, examinations, digital report cards, merit lists, teacher workflows, and secure parent results verification.',
        creator: { '@id': `${CANONICAL_ORIGIN}/#organization` },
        publisher: { '@id': `${CANONICAL_ORIGIN}/#organization` },
      },
    ],
  };
}
