import fs from 'node:fs';
import path from 'node:path';
import {
  BRAND_OWNER,
  BRAND_SITE_NAME,
  CANONICAL_ORIGIN,
  DEFAULT_LOGO_URL,
  PUBLIC_SEO_PAGES,
  buildAiCatalogManifest,
  buildArdManifest,
  buildBaseGraphJsonLd,
  buildBreadcrumbJsonLd,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
} from '../src/lib/seoConfig.ts';
import {
  MARKETPLACE_AUDIENCES,
  MARKETPLACE_DESCRIPTION,
  MARKETPLACE_NAME,
  MARKETPLACE_TAGLINE,
  buildCategoryFaqJsonLd,
  buildCollectionPageJsonLd,
  buildMarketplaceAudienceBreadcrumbJsonLd,
  getCategoriesForAudience,
  getMarketplaceCategoryBySlug,
} from '../src/lib/marketplaceSeo.ts';

const rootDir = path.resolve(process.cwd());
const distDir = path.join(rootDir, 'dist');
const templatePath = path.join(distDir, 'index.html');
const seoOutDir = path.join(distDir, 'seo');

const PRERENDER_CATEGORY_SLUGS = [
  'schemes-of-work',
  'lesson-plans',
  'revision-resources',
  'marking-schemes',
  'study-notes',
  'ebooks',
  'learner-courses',
  'other-learning',
  'teacher-development',
  'teacher-courses',
  'online-courses',
];

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripContext(node) {
  if (!node || typeof node !== 'object') return node;
  const { '@context': _ctx, ...rest } = node;
  return rest;
}

function replaceTag(html, regex, replacement) {
  return regex.test(html) ? html.replace(regex, replacement) : html;
}

function buildPageHtml(template, opts) {
  const {
    title,
    description,
    canonicalUrl,
    ogType = 'website',
    robots = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    jsonLdGraph,
    bodyHtml,
  } = opts;

  let html = template;

  html = replaceTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = replaceTag(
    html,
    /<meta\s+name="description"[\s\S]*?\/?>/i,
    `<meta name="description" content="${escapeHtml(description)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+name="robots"[\s\S]*?\/?>/i,
    `<meta name="robots" content="${escapeHtml(robots)}" />`
  );
  html = replaceTag(
    html,
    /<link\s+rel="canonical"[\s\S]*?\/?>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
  );

  html = replaceTag(
    html,
    /<meta\s+property="og:type"[\s\S]*?\/?>/i,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+property="og:title"[\s\S]*?\/?>/i,
    `<meta property="og:title" content="${escapeHtml(title)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+property="og:description"[\s\S]*?\/?>/i,
    `<meta property="og:description" content="${escapeHtml(description)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+property="og:url"[\s\S]*?\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+property="og:image"[\s\S]*?\/?>/i,
    `<meta property="og:image" content="${escapeHtml(DEFAULT_LOGO_URL)}" />`
  );

  html = replaceTag(
    html,
    /<meta\s+name="twitter:title"[\s\S]*?\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`
  );
  html = replaceTag(
    html,
    /<meta\s+name="twitter:description"[\s\S]*?\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`
  );

  const jsonLdScript = `<script type="application/ld+json">\n      ${JSON.stringify(jsonLdGraph)}\n    </script>`;
  html = replaceTag(
    html,
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    jsonLdScript
  );

  const rootMarker = /<div id="root">[\s\S]*?<\/div>\s*(?=<noscript>)/i;
  if (!rootMarker.test(html)) {
    throw new Error('Could not locate <div id="root">...</div> before <noscript> in dist/index.html');
  }
  html = html.replace(rootMarker, `<div id="root">\n      ${bodyHtml}\n    </div>\n    `);

  return html;
}

function buildPublicHeaderNav() {
  return `<nav aria-label="Public pages" style="margin-bottom:1.25rem;font-size:0.9rem">
        <a href="${CANONICAL_ORIGIN}/">Home</a> ·
        <a href="${CANONICAL_ORIGIN}/library">Public Library</a> ·
        <a href="${CANONICAL_ORIGIN}/library/schemes-of-work">Schemes of Work</a> ·
        <a href="${CANONICAL_ORIGIN}/library/lesson-plans">Lesson Plans</a> ·
        <a href="${CANONICAL_ORIGIN}/library/revision-resources">Revision Papers</a> ·
        <a href="${CANONICAL_ORIGIN}/library/marking-schemes">Marking Schemes</a> ·
        <a href="${CANONICAL_ORIGIN}/library/study-notes">Study Notes</a> ·
        <a href="${CANONICAL_ORIGIN}/library/ebooks">E-Books</a> ·
        <a href="${CANONICAL_ORIGIN}/library/online-courses">Online Courses</a> ·
        <a href="${CANONICAL_ORIGIN}/wafula">Wafula AI</a> ·
        <a href="${CANONICAL_ORIGIN}/results-portal">Results Portal</a>
      </nav>`;
}

function buildPublicFooterNav() {
  return `<footer style="margin-top:2rem;padding-top:1rem;border-top:1px solid #e5e7eb;font-size:0.875rem;color:#4b5563">
        <p>${escapeHtml(BRAND_SITE_NAME)} is a CBC school management and educational technology platform developed by ${escapeHtml(BRAND_OWNER)}.</p>
        <p>
          <a href="${CANONICAL_ORIGIN}/about">About</a> ·
          <a href="${CANONICAL_ORIGIN}/contact">Contact</a> ·
          <a href="${CANONICAL_ORIGIN}/support">Support</a> ·
          <a href="${CANONICAL_ORIGIN}/privacy">Privacy Policy</a> ·
          <a href="${CANONICAL_ORIGIN}/terms">Terms &amp; Conditions</a>
        </p>
      </footer>`;
}

function buildCategoryBodyHtml(category) {
  const isTeaching = category.audience === 'teaching';
  const audienceUrl = isTeaching
    ? `${CANONICAL_ORIGIN}/library/teaching-resources`
    : `${CANONICAL_ORIGIN}/library/learning-resources`;
  const audienceLabel = isTeaching ? 'Teaching Resources' : 'Learning Resources';

  const sectionsHtml = (category.sections ?? [])
    .map((sec) => {
      const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n          ');
      const bullets =
        sec.bullets && sec.bullets.length > 0
          ? `<ul>\n            ${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('\n            ')}\n          </ul>`
          : '';
      return `<section style="margin-top:1.5rem">
          <h2>${escapeHtml(sec.heading)}</h2>
          ${paras}
          ${bullets}
        </section>`;
    })
    .join('\n        ');

  const faqsHtml = category.faqs
    .map(
      (faq) => `<div style="margin-top:0.75rem">
            <h3>${escapeHtml(faq.question)}</h3>
            <p>${escapeHtml(faq.answer)}</p>
          </div>`
    )
    .join('\n          ');

  const relatedLinks = category.relatedCategorySlugs
    .map((slug) => getMarketplaceCategoryBySlug(slug))
    .filter(Boolean)
    .map(
      (rel) =>
        `<a href="${CANONICAL_ORIGIN}${rel.path}">${escapeHtml(
          rel.slug === 'schemes-of-work'
            ? 'CBC Schemes of Work'
            : rel.slug === 'lesson-plans'
              ? 'CBC Lesson Plans'
              : rel.label
        )}</a>`
    )
    .join(' · ');

  return `<main style="max-width:780px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <nav aria-label="Breadcrumb" style="font-size:0.85rem;color:#4b5563;margin-bottom:0.75rem">
          <a href="${CANONICAL_ORIGIN}/">Home</a> /
          <a href="${CANONICAL_ORIGIN}/library">${escapeHtml(MARKETPLACE_NAME)}</a> /
          <a href="${audienceUrl}">${audienceLabel}</a> /
          <span>${escapeHtml(category.label)}</span>
        </nav>
        <h1>${escapeHtml(category.h1)}</h1>
        <p>${escapeHtml(category.intro)}</p>
        <section style="margin-top:1.25rem">
          <h2>Who Benefits</h2>
          <ul>
            ${category.whoBenefits.map((w) => `<li>${escapeHtml(w)}</li>`).join('\n            ')}
          </ul>
          <h2>Grades &amp; Learning Areas</h2>
          <p>${escapeHtml(category.cbcGradesSummary)}</p>
          <p>${escapeHtml(category.learningAreasSummary)}</p>
          <h2>How to Access Available Resources</h2>
          <p>${escapeHtml(category.purchaseHowTo)}</p>
        </section>
        ${sectionsHtml}
        <section style="margin-top:1.75rem">
          <h2>Frequently Asked Questions</h2>
          ${faqsHtml}
        </section>
        <section style="margin-top:1.5rem">
          <h2>Related ${audienceLabel}</h2>
          <p>${relatedLinks}</p>
        </section>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildAudienceBodyHtml(audience) {
  const categories = getCategoriesForAudience(audience.id);
  const catList = categories
    .map(
      (cat) =>
        `<li><a href="${CANONICAL_ORIGIN}${cat.path}">${escapeHtml(cat.label)}</a> — ${escapeHtml(cat.seoDescription)}</li>`
    )
    .join('\n            ');
  const faqsHtml = audience.faqs
    .map(
      (faq) => `<div style="margin-top:0.75rem">
            <h3>${escapeHtml(faq.question)}</h3>
            <p>${escapeHtml(faq.answer)}</p>
          </div>`
    )
    .join('\n          ');

  return `<main style="max-width:780px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <nav aria-label="Breadcrumb" style="font-size:0.85rem;color:#4b5563;margin-bottom:0.75rem">
          <a href="${CANONICAL_ORIGIN}/">Home</a> /
          <a href="${CANONICAL_ORIGIN}/library">${escapeHtml(MARKETPLACE_NAME)}</a> /
          <span>${escapeHtml(audience.label)}</span>
        </nav>
        <h1>${escapeHtml(audience.h1)}</h1>
        <p>${escapeHtml(audience.intro)}</p>
        <section style="margin-top:1.25rem">
          <h2>Key Highlights</h2>
          <ul>
            ${audience.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('\n            ')}
          </ul>
        </section>
        <section style="margin-top:1.5rem">
          <h2>Browse ${escapeHtml(audience.label)} Categories</h2>
          <ul>
            ${catList}
          </ul>
        </section>
        <section style="margin-top:1.75rem">
          <h2>Frequently Asked Questions</h2>
          ${faqsHtml}
        </section>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildLibraryBodyHtml() {
  const teachingLinks = getCategoriesForAudience('teaching')
    .map(
      (cat) =>
        `<li><a href="${CANONICAL_ORIGIN}${cat.path}">${escapeHtml(
          cat.slug === 'schemes-of-work'
            ? 'CBC Schemes of Work'
            : cat.slug === 'lesson-plans'
              ? 'CBC Lesson Plans'
              : cat.label
        )}</a></li>`
    )
    .join('\n            ');
  const learningLinks = getCategoriesForAudience('learning')
    .map((cat) => `<li><a href="${CANONICAL_ORIGIN}${cat.path}">${escapeHtml(cat.label)}</a></li>`)
    .join('\n            ');

  return `<main style="max-width:780px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>${escapeHtml(MARKETPLACE_NAME)}</h1>
        <p><strong>${escapeHtml(MARKETPLACE_TAGLINE)}</strong></p>
        <p>${escapeHtml(MARKETPLACE_DESCRIPTION)}</p>
        <section style="margin-top:1.5rem">
          <h2><a href="${CANONICAL_ORIGIN}/library/teaching-resources">Teaching Resources for Kenyan Teachers</a></h2>
          <ul>
            ${teachingLinks}
          </ul>
        </section>
        <section style="margin-top:1.5rem">
          <h2><a href="${CANONICAL_ORIGIN}/library/learning-resources">Learning Resources for Kenyan Learners &amp; Parents</a></h2>
          <ul>
            ${learningLinks}
          </ul>
        </section>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildResultsPortalBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Parent Results Portal</h1>
        <p>Access official Kenyan Competency-Based Curriculum (CBC) examination results and downloadable PDF report cards published by partner schools on ${escapeHtml(BRAND_SITE_NAME)}.</p>
        <section style="margin-top:1.25rem">
          <h2>How Parents &amp; Guardians Check Published Results</h2>
          <ol>
            <li>Open the <a href="${CANONICAL_ORIGIN}/results">Online Exam Results Portal</a> lookup page.</li>
            <li>Select your child’s school or open the direct link shared by the school office.</li>
            <li>Verify using the learner admission number and first name to view published assessments securely.</li>
          </ol>
        </section>
        <section style="margin-top:1.25rem">
          <h2>Learner Privacy &amp; Data Protection</h2>
          <p>Individual learner exam results, report cards, and school assessment records are strictly private and excluded from search engine indexing. Only this public overview and lookup screen are discoverable online.</p>
        </section>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildResultsLookupBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Online Exam Results Portal</h1>
        <p>Verify and view official Kenyan CBC examination results and downloadable PDF report cards published by partner schools on ${escapeHtml(BRAND_SITE_NAME)}.</p>
        <p>Parents and guardians need the school’s published portal details together with the learner’s admission number and first name. Individual learner records are never indexed by search engines.</p>
        <p>New to checking results online? Read the <a href="${CANONICAL_ORIGIN}/results-portal">Parent Results Portal guide</a> or visit <a href="${CANONICAL_ORIGIN}/support">Support</a>.</p>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildWafulaBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Wafula AI Assistant</h1>
        <p>Wafula AI is the Kenyan CBC study and teaching assistant on ${escapeHtml(BRAND_SITE_NAME)}. It supports educators with lesson planning, activity ideas, and curriculum research, and helps learners revise topics step by step.</p>
        <section style="margin-top:1.25rem">
          <h2>What Wafula Helps With</h2>
          <ul>
            <li>Drafting CBC schemes of work ideas, lesson activities, and formative assessment prompts.</li>
            <li>Explaining difficult concepts clearly in English and Kiswahili for learners.</li>
            <li>Supporting homework guidance, revision quizzes, and structured study routines.</li>
          </ul>
        </section>
        <p>Explore published educator materials in the <a href="${CANONICAL_ORIGIN}/library">Mwalimu Hub Library</a>, including <a href="${CANONICAL_ORIGIN}/library/schemes-of-work">Schemes of Work</a> and <a href="${CANONICAL_ORIGIN}/library/lesson-plans">Lesson Plans</a>.</p>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildAboutBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>About Mwalimu Hub Kenya</h1>
        <p>${escapeHtml(BRAND_SITE_NAME)} is a CBC school management and educational technology platform developed by ${escapeHtml(BRAND_OWNER)}. It brings together assessment management, examination results, digital report cards, merit lists, class timetables, and day-to-day teacher workflows for Kenyan schools.</p>
        <section style="margin-top:1.25rem">
          <h2>Who We Serve</h2>
          <ul>
            <li><strong>School Leaders:</strong> Manage classes, staff allocations, term calendars, exam publication, and school-wide performance summaries.</li>
            <li><strong>Teachers &amp; Learners:</strong> Prepare CBC schemes of work and lesson plans, record assessments, generate class reports, and study with guided educational tools.</li>
            <li><strong>Parents &amp; Guardians:</strong> Verify published exam results privately online and download official PDF report cards when released by the school.</li>
          </ul>
        </section>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildContactBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Contact Mwalimu Hub Kenya</h1>
        <p>Reach our team for school onboarding, parent results portal assistance, privacy requests, or general questions.</p>
        <ul>
          <li><strong>Technical Support Desk:</strong> <a href="mailto:supportdesk@mwalimuhubkenya.co.ke">supportdesk@mwalimuhubkenya.co.ke</a></li>
          <li><strong>General Inquiries:</strong> <a href="mailto:info@mwalimuhubkenya.co.ke">info@mwalimuhubkenya.co.ke</a></li>
          <li><strong>School Onboarding:</strong> <a href="mailto:schools@mwalimuhubkenya.co.ke">schools@mwalimuhubkenya.co.ke</a></li>
          <li><strong>Customer Service:</strong> <a href="mailto:customerservice@mwalimuhubkenya.co.ke">customerservice@mwalimuhubkenya.co.ke</a></li>
        </ul>
        <p>Parents checking published results can open the <a href="${CANONICAL_ORIGIN}/results-portal">Parent Results Portal</a> and verify using the learner admission number and first name.</p>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildSupportBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Mwalimu Hub Support Centre</h1>
        <p>Get technical support, customer assistance, and CBC school onboarding guidance for ${escapeHtml(BRAND_SITE_NAME)}.</p>
        <ul>
          <li><strong>School Onboarding:</strong> <a href="mailto:schools@mwalimuhubkenya.co.ke">schools@mwalimuhubkenya.co.ke</a></li>
          <li><strong>Technical Helpdesk:</strong> <a href="mailto:supportdesk@mwalimuhubkenya.co.ke">supportdesk@mwalimuhubkenya.co.ke</a></li>
          <li><strong>Parent Results Guidance:</strong> Visit the <a href="${CANONICAL_ORIGIN}/results-portal">Parent Results Portal</a>.</li>
        </ul>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildPrivacyBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Privacy Policy</h1>
        <p>${escapeHtml(BRAND_SITE_NAME)}, operated by ${escapeHtml(BRAND_OWNER)}, safeguards school records, teacher accounts, and learner personal data in alignment with the Kenya Data Protection Act, 2019.</p>
        <p>Authenticated school workspaces, individual learner marks, report cards, staff accounts, wallet transactions, and private messages are never indexed by search engines. Private routes enforce authentication and <code>noindex, nofollow</code> directives.</p>
        <p>For privacy requests, contact <a href="mailto:info@mwalimuhubkenya.co.ke">info@mwalimuhubkenya.co.ke</a>.</p>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildTermsBodyHtml() {
  return `<main style="max-width:760px;margin:2rem auto;padding:1.5rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;color:#111827">
        ${buildPublicHeaderNav()}
        <h1>Terms &amp; Conditions</h1>
        <p>These terms govern access to ${escapeHtml(BRAND_SITE_NAME)}, including partner school workspaces, the Parent Results Portal, Wafula AI, and the Mwalimu Hub Library operated by ${escapeHtml(BRAND_OWNER)}.</p>
        <p>For account or licensing inquiries, reach us via the <a href="${CANONICAL_ORIGIN}/contact">Contact page</a>.</p>
        ${buildPublicFooterNav()}
      </main>`;
}

function buildJsonLd(extraNodes) {
  const baseGraph = buildBaseGraphJsonLd()['@graph'] ?? [];
  return {
    '@context': 'https://schema.org',
    '@graph': [...baseGraph, ...extraNodes.filter(Boolean).map(stripContext)],
  };
}

function main() {
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Missing built template at ${templatePath}. Run vite build first.`);
  }
  const template = fs.readFileSync(templatePath, 'utf8');
  fs.mkdirSync(seoOutDir, { recursive: true });

  const outputs = [];

  for (const slug of PRERENDER_CATEGORY_SLUGS) {
    const category = getMarketplaceCategoryBySlug(slug);
    if (!category) throw new Error(`Missing marketplace category config for ${slug}`);
    const pageHtml = buildPageHtml(template, {
      title: category.seoTitle,
      description: category.seoDescription,
      canonicalUrl: `${CANONICAL_ORIGIN}${category.path}`,
      jsonLdGraph: buildJsonLd([
        buildCollectionPageJsonLd(category),
        buildBreadcrumbJsonLd(category.path),
        buildCategoryFaqJsonLd(category),
      ]),
      bodyHtml: buildCategoryBodyHtml(category),
    });
    const outPath = path.join(seoOutDir, `${slug}.html`);
    fs.writeFileSync(outPath, pageHtml, 'utf8');
    outputs.push(outPath);
  }

  for (const audience of MARKETPLACE_AUDIENCES) {
    const outPath = path.join(seoOutDir, `${audience.slug}.html`);
    fs.writeFileSync(
      outPath,
      buildPageHtml(template, {
        title: audience.seoTitle,
        description: audience.seoDescription,
        canonicalUrl: `${CANONICAL_ORIGIN}${audience.path}`,
        jsonLdGraph: buildJsonLd([
          {
            '@type': 'CollectionPage',
            '@id': `${CANONICAL_ORIGIN}${audience.path}#collectionpage`,
            name: audience.h1,
            description: audience.seoDescription,
            url: `${CANONICAL_ORIGIN}${audience.path}`,
            inLanguage: 'en-KE',
            publisher: {
              '@type': 'Organization',
              '@id': `${CANONICAL_ORIGIN}/#organization`,
              name: BRAND_OWNER,
              alternateName: BRAND_SITE_NAME,
              url: CANONICAL_ORIGIN,
            },
          },
          buildMarketplaceAudienceBreadcrumbJsonLd(audience),
          buildCategoryFaqJsonLd(audience),
        ]),
        bodyHtml: buildAudienceBodyHtml(audience),
      }),
      'utf8'
    );
    outputs.push(outPath);
  }

  const staticPages = [
    {
      path: '/library',
      file: 'library.html',
      title: `${MARKETPLACE_NAME} | ${MARKETPLACE_TAGLINE}`,
      description: MARKETPLACE_DESCRIPTION,
      extraJsonLd: [
        {
          '@type': 'CollectionPage',
          '@id': `${CANONICAL_ORIGIN}/library#collectionpage`,
          name: MARKETPLACE_NAME,
          description: MARKETPLACE_DESCRIPTION,
          url: `${CANONICAL_ORIGIN}/library`,
          inLanguage: 'en-KE',
          publisher: {
            '@type': 'Organization',
            '@id': `${CANONICAL_ORIGIN}/#organization`,
            name: BRAND_OWNER,
            alternateName: BRAND_SITE_NAME,
            url: CANONICAL_ORIGIN,
          },
        },
        buildBreadcrumbJsonLd('/library'),
      ],
      bodyHtml: buildLibraryBodyHtml(),
    },
    { path: '/results-portal', file: 'results-portal.html', bodyHtml: buildResultsPortalBodyHtml() },
    { path: '/results', file: 'results.html', bodyHtml: buildResultsLookupBodyHtml() },
    { path: '/wafula', file: 'wafula.html', bodyHtml: buildWafulaBodyHtml() },
    { path: '/about', file: 'about.html', bodyHtml: buildAboutBodyHtml() },
    { path: '/contact', file: 'contact.html', bodyHtml: buildContactBodyHtml() },
    { path: '/support', file: 'support.html', bodyHtml: buildSupportBodyHtml() },
    { path: '/privacy', file: 'privacy.html', bodyHtml: buildPrivacyBodyHtml() },
    { path: '/terms', file: 'terms.html', bodyHtml: buildTermsBodyHtml() },
  ];

  for (const spec of staticPages) {
    const cfg = PUBLIC_SEO_PAGES.find((p) => p.path === spec.path);
    if (!cfg) continue;
    const outPath = path.join(seoOutDir, spec.file);
    fs.writeFileSync(
      outPath,
      buildPageHtml(template, {
        title: spec.title || cfg.title,
        description: spec.description || cfg.description,
        canonicalUrl: `${CANONICAL_ORIGIN}${spec.path}`,
        jsonLdGraph: buildJsonLd(spec.extraJsonLd || [buildBreadcrumbJsonLd(spec.path)]),
        bodyHtml: spec.bodyHtml,
      }),
      'utf8'
    );
    outputs.push(outPath);
  }

  // Refresh canonical discovery files in dist/ so builds always match src/lib/seoConfig.ts
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), buildSitemapXml(), 'utf8');
  fs.writeFileSync(path.join(distDir, 'robots.txt'), buildRobotsTxt(), 'utf8');
  fs.writeFileSync(path.join(distDir, 'llms.txt'), buildLlmsTxt(), 'utf8');
  const wellKnownDist = path.join(distDir, '.well-known');
  fs.mkdirSync(wellKnownDist, { recursive: true });
  fs.writeFileSync(path.join(wellKnownDist, 'ard.json'), `${JSON.stringify(buildArdManifest(), null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(wellKnownDist, 'ai-catalog.json'), `${JSON.stringify(buildAiCatalogManifest(), null, 2)}\n`, 'utf8');

  console.log(`Prerendered ${outputs.length} SEO HTML pages into dist/seo/ and refreshed discovery files`);
}

main();
