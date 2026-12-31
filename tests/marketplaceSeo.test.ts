import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MARKETPLACE_AUDIENCES,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_DESCRIPTION,
  MARKETPLACE_NAME,
  MARKETPLACE_TAGLINE,
  RESERVED_MARKETPLACE_SLUGS,
  buildCategoryFaqJsonLd,
  buildMarketplaceAudienceBreadcrumbJsonLd,
  buildMarketplaceAudienceStatus,
  buildMarketplaceBreadcrumbJsonLd,
  buildMarketplaceCategoryStatus,
  buildProductCanonicalUrl,
  buildProductJsonLd,
  buildProductPath,
  buildProductSeoDescription,
  buildProductSeoTitle,
  isDuplicateFilterQuery,
  isMarketplaceCourse,
  slugifyMarketplaceSegment,
} from '../src/lib/marketplaceSeo.ts';
import { CANONICAL_ORIGIN, buildSitemapXml } from '../src/lib/seoConfig.ts';

test('official Mwalimu Hub Library marketplace identity and audiences are configured', () => {
  assert.equal(MARKETPLACE_NAME, 'Mwalimu Hub Library');
  assert.equal(
    MARKETPLACE_TAGLINE,
    "Kenya's Verified Marketplace for Teaching and Learning Resources."
  );
  assert.ok(MARKETPLACE_DESCRIPTION.includes('CBC schemes of work'));
  assert.ok(MARKETPLACE_DESCRIPTION.includes('textbooks'));
  assert.ok(MARKETPLACE_DESCRIPTION.includes('set books'));

  assert.deepEqual(
    MARKETPLACE_AUDIENCES.map((a) => a.path),
    ['/library/teaching-resources', '/library/learning-resources']
  );
  for (const aud of MARKETPLACE_AUDIENCES) {
    assert.ok(aud.seoTitle.length >= 20);
    assert.ok(aud.seoDescription.length >= 60);
    const bc = buildMarketplaceAudienceBreadcrumbJsonLd(aud);
    assert.equal(bc['@type'], 'BreadcrumbList');
    assert.equal((bc.itemListElement as Array<unknown>).length, 3);
  }
});

test('all required Teaching and Learning SEO category URLs exist with valid metadata and FAQs', () => {
  const requiredSlugs = [
    'schemes-of-work',
    'lesson-plans',
    'teaching-notes',
    'textbooks',
    'set-books',
    'past-papers',
    'examinations',
    'revision-resources',
    'teacher-courses',
    'online-courses',
  ];
  const configuredSlugs = new Set(MARKETPLACE_CATEGORIES.map((c) => c.slug));
  for (const slug of requiredSlugs) {
    assert.ok(configuredSlugs.has(slug), `Missing required category slug: ${slug}`);
  }
  for (const cat of MARKETPLACE_CATEGORIES) {
    assert.equal(cat.path, `/library/${cat.slug}`);
    assert.ok(cat.audience === 'teaching' || cat.audience === 'learning');
    assert.ok(cat.seoTitle.length >= 20);
    assert.ok(cat.seoDescription.length >= 60);
    assert.ok(cat.faqs.length >= 1);
    const faqSchema = buildCategoryFaqJsonLd(cat);
    assert.equal(faqSchema['@type'], 'FAQPage');
  }
});

test('empty, unpublished, pending, and rejected items are excluded from indexability', () => {
  const emptyCats = buildMarketplaceCategoryStatus([]);
  assert.ok(emptyCats.every((s) => s.count === 0 && !s.isIndexable));
  const emptyAuds = buildMarketplaceAudienceStatus([]);
  assert.ok(emptyAuds.every((s) => s.count === 0 && !s.isIndexable));

  const sample = [
    {
      category: 'schemes_of_work',
      isPublished: true,
      verificationStatus: 'verified',
      updatedAt: '2026-12-26T00:00:00Z',
    },
    {
      category: 'lesson_plans',
      isPublished: true,
      verificationStatus: 'pending',
      updatedAt: '2026-12-26T00:00:00Z',
    },
    {
      category: 'set_books',
      isPublished: true,
      verificationStatus: 'rejected',
      updatedAt: '2026-12-26T00:00:00Z',
    },
    {
      category: 'digital_textbooks',
      isPublished: false,
      verificationStatus: 'verified',
      updatedAt: '2026-12-26T00:00:00Z',
    },
  ];
  const catStatuses = buildMarketplaceCategoryStatus(sample);
  assert.equal(catStatuses.find((s) => s.config.id === 'schemes_of_work')?.isIndexable, true);
  assert.equal(catStatuses.find((s) => s.config.id === 'lesson_plans')?.isIndexable, false);
  assert.equal(catStatuses.find((s) => s.config.id === 'set_books')?.isIndexable, false);
  assert.equal(catStatuses.find((s) => s.config.id === 'digital_textbooks')?.isIndexable, false);

  const audStatuses = buildMarketplaceAudienceStatus(sample);
  assert.equal(audStatuses.find((s) => s.config.id === 'teaching')?.isIndexable, true);
  assert.equal(audStatuses.find((s) => s.config.id === 'teaching')?.count, 1);
  assert.equal(audStatuses.find((s) => s.config.id === 'learning')?.isIndexable, false);
  assert.equal(audStatuses.find((s) => s.config.id === 'learning')?.count, 0);
});

test('Product and Course JSON-LD use truthful KES offers and guard KICD approval claims', () => {
  const product = {
    id: 'pl_test_1',
    slug: 'grade-8-mathematics-schemes-term-1',
    title: 'Grade 8 Mathematics Schemes of Work – Term 1',
    shortDescription: 'Complete Term 1 CBC Grade 8 Mathematics scheme of work aligned to curriculum strands.',
    category: 'schemes_of_work',
    gradeLevel: 'Grade 8',
    learningArea: 'Mathematics',
    term: 'Term 1',
    academicYear: '2026',
    priceKes: 250,
    sellerName: 'Hart Technologies',
    isSponsored: true,
    adType: 'sponsored',
    verificationStatus: 'unverified',
    kicdApproved: true,
    kicdApprovalRef: '',
  };
  const ld = buildProductJsonLd(product) as Record<string, unknown>;
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.sku, 'pl_test_1');
  assert.equal((ld.brand as Record<string, unknown>).name, 'Mwalimu Hub Library');
  assert.equal(ld.aggregateRating, undefined);
  assert.equal(ld.review, undefined);
  // Without documented reference, KICD approval must NOT appear in schema
  assert.equal(ld.additionalProperty, undefined);
  const offer = ld.offers as Record<string, unknown>;
  assert.equal(offer.priceCurrency, 'KES');
  assert.equal(offer.price, '250.00');
  assert.equal(offer.availability, 'https://schema.org/InStock');

  // With documented reference, KICD property appears accurately
  const approvedLd = buildProductJsonLd({
    ...product,
    kicdApproved: true,
    kicdApprovalRef: 'KICD-REF-2026-0412',
  }) as Record<string, unknown>;
  assert.ok(Array.isArray(approvedLd.additionalProperty));

  assert.equal(isMarketplaceCourse(product), false);
  assert.equal(
    buildProductPath(product),
    '/library/resource/grade-8-mathematics-schemes-term-1'
  );
  assert.equal(
    buildProductCanonicalUrl(product),
    `${CANONICAL_ORIGIN}/library/resource/grade-8-mathematics-schemes-term-1`
  );
  assert.ok(buildProductSeoTitle(product).includes('Grade 8 Mathematics'));
  assert.ok(buildProductSeoDescription(product).length >= 50);

  const courseItem = {
    ...product,
    id: 'pl_course_1',
    slug: 'digital-literacy-teachers',
    category: 'teacher_courses',
    productType: 'online_course' as const,
    priceKes: 1500,
  };
  assert.equal(isMarketplaceCourse(courseItem), true);
  assert.equal(buildProductPath(courseItem), '/library/course/digital-literacy-teachers');
  assert.equal(
    buildProductCanonicalUrl(courseItem),
    `${CANONICAL_ORIGIN}/library/course/digital-literacy-teachers`
  );
  const courseLd = buildProductJsonLd(courseItem) as Record<string, unknown>;
  assert.equal(courseLd['@type'], 'Course');
  assert.equal((courseLd.provider as Record<string, unknown>).name, 'Hart Technologies Kenya');

  assert.ok(RESERVED_MARKETPLACE_SLUGS.has('resource'));
  assert.ok(RESERVED_MARKETPLACE_SLUGS.has('course'));
  assert.ok(RESERVED_MARKETPLACE_SLUGS.has('schemes-of-work'));
  assert.equal(slugifyMarketplaceSegment('Grade 8 English – Term 1!'), 'grade-8-english-term-1');
});

test('breadcrumbs include audience hub, duplicate filter guard works, and sitemap skips private routes', () => {
  const cat = MARKETPLACE_CATEGORIES[0];
  const bc = buildMarketplaceBreadcrumbJsonLd(cat, {
    id: 'pl_1',
    slug: 'test-item',
    title: 'Test Item',
    category: 'schemes_of_work',
    priceKes: 100,
  });
  assert.equal(bc['@type'], 'BreadcrumbList');
  // Home > Mwalimu Hub Library > Teaching Resources > Schemes of Work > Product
  assert.equal((bc.itemListElement as Array<unknown>).length, 5);

  assert.equal(isDuplicateFilterQuery('sort=popular'), true);
  assert.equal(isDuplicateFilterQuery('q=grade+8'), true);
  assert.equal(isDuplicateFilterQuery('verified=true'), true);
  assert.equal(isDuplicateFilterQuery('utm_source=google'), true);
  assert.equal(isDuplicateFilterQuery(''), false);

  const xml = buildSitemapXml(null, [
    { loc: '/library/teaching-resources', lastmod: '2026-12-26' },
    { loc: '/library/schemes-of-work', lastmod: '2026-12-26' },
    { loc: '/library/resource/test-item', lastmod: '2026-12-26' },
    { loc: '/library/course/cbc-teaching-methods', lastmod: '2026-12-26' },
    { loc: '/teach/secret', lastmod: '2026-12-26' },
    { loc: '/library/schemes-of-work', lastmod: '2026-12-26' },
  ]);
  assert.ok(xml.includes(`${CANONICAL_ORIGIN}/library/teaching-resources`));
  assert.ok(xml.includes(`${CANONICAL_ORIGIN}/library/schemes-of-work`));
  assert.ok(xml.includes(`${CANONICAL_ORIGIN}/library/resource/test-item`));
  assert.ok(xml.includes(`${CANONICAL_ORIGIN}/library/course/cbc-teaching-methods`));
  assert.ok(!xml.includes('/teach/secret'));
  const occurrences = xml.match(/\/library\/schemes-of-work/g)?.length ?? 0;
  assert.equal(occurrences, 1);
});
