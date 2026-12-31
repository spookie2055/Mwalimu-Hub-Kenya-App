import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Calendar, Sparkles, User } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { GlassCard } from '../components/ui';
import type { EducationalGuideArticle } from '../lib/guidesTypes';
import { MARKETPLACE_CATEGORY_BY_SLUG, MARKETPLACE_POSITIONING } from '../lib/marketplaceSeo';
import { applyCustomRouteSeo } from '../lib/seo';
import { BRAND_OWNER, BRAND_SITE_NAME, CANONICAL_ORIGIN, DEFAULT_OG_IMAGE } from '../lib/seoConfig';

export function GuidesScreen() {
  const { slug } = useParams<{ slug?: string }>();
  const [articles, setArticles] = useState<EducationalGuideArticle[]>([]);
  const [activeArticle, setActiveArticle] = useState<EducationalGuideArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    setLoading(true);
    setNotFound(false);

    if (slug) {
      fetch(`/api/guides/${encodeURIComponent(slug)}`)
        .then(async (res) => {
          if (!res.ok) {
            setNotFound(true);
            setActiveArticle(null);
            applyCustomRouteSeo({
              title: `Guide Not Found | ${BRAND_SITE_NAME}`,
              description: 'This educational guide could not be found.',
              canonicalUrl: `${CANONICAL_ORIGIN}/guides`,
              robots: 'noindex, nofollow',
            });
            return;
          }
          const data = (await res.json()) as { article?: EducationalGuideArticle };
          const art = data.article ?? null;
          setActiveArticle(art);
          if (art) {
            const url = `${CANONICAL_ORIGIN}/guides/${encodeURIComponent(art.slug)}`;
            applyCustomRouteSeo({
              title: art.seoTitle || `${art.title} | ${BRAND_SITE_NAME}`,
              description: art.seoDescription || art.excerpt,
              canonicalUrl: url,
              robots: 'index, follow, max-image-preview:large',
              schemas: [
                {
                  '@context': 'https://schema.org',
                  '@type': 'Article',
                  headline: art.title,
                  description: art.seoDescription || art.excerpt,
                  image: art.featuredImageUrl || DEFAULT_OG_IMAGE,
                  datePublished: art.publishedAt || art.createdAt,
                  dateModified: art.updatedAt,
                  author: { '@type': 'Person', name: art.authorName || BRAND_OWNER },
                  publisher: {
                    '@type': 'Organization',
                    '@id': `${CANONICAL_ORIGIN}/#organization`,
                    name: BRAND_OWNER,
                    logo: DEFAULT_OG_IMAGE,
                  },
                  mainEntityOfPage: url,
                },
                {
                  '@context': 'https://schema.org',
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: BRAND_SITE_NAME, item: `${CANONICAL_ORIGIN}/` },
                    { '@type': 'ListItem', position: 2, name: 'Educational Guides', item: `${CANONICAL_ORIGIN}/guides` },
                    { '@type': 'ListItem', position: 3, name: art.title, item: url },
                  ],
                },
              ],
            });
          }
        })
        .catch(() => setNotFound(true))
        .finally(() => setLoading(false));
      return;
    }

    fetch('/api/guides')
      .then((res) => res.json())
      .then((data: { articles?: EducationalGuideArticle[] }) => {
        const list = data.articles ?? [];
        setArticles(list);
        applyCustomRouteSeo({
          title: `CBC Educational Guides & Teacher Articles | ${BRAND_SITE_NAME}`,
          description:
            'Practical Kenyan CBC guides on schemes of work, lesson plans, termly examinations, digital teaching resources, and responsible AI in education.',
          canonicalUrl: `${CANONICAL_ORIGIN}/guides`,
          robots: list.length > 0 ? 'index, follow, max-image-preview:large' : 'noindex, follow',
          schemas: [
            {
              '@context': 'https://schema.org',
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: BRAND_SITE_NAME, item: `${CANONICAL_ORIGIN}/` },
                { '@type': 'ListItem', position: 2, name: 'Educational Guides', item: `${CANONICAL_ORIGIN}/guides` },
              ],
            },
          ],
        });
      })
      .catch(() => setArticles([]))
      .finally(() => setLoading(false));
  }, [slug]);

  return (
    <div className="min-h-dvh bg-[var(--mh-bg)] text-[var(--mh-text)] flex flex-col">
      <header className="sticky top-0 z-20 border-b border-[var(--mh-line)] bg-[var(--mh-surface)]/90 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 py-3 flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 min-w-0">
            <ProductLogo
              variant="wide"
              className="!border-0 !bg-transparent !shadow-none !p-0"
              imgClassName="h-7 w-auto object-contain"
            />
          </Link>
          <nav aria-label="Primary navigation" className="flex items-center gap-2 text-xs font-bold">
            <Link to="/library" className="btn-tonal !min-h-[36px] !px-3 !text-xs">
              Library
            </Link>
            <Link to="/wafula" className="btn-tonal !min-h-[36px] !px-3 !text-xs">
              Wafula AI
            </Link>
            <Link to="/login" className="btn-primary !min-h-[36px] !px-3.5 !text-xs">
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 py-8 space-y-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
          <Link to={slug ? '/guides' : '/'} className="inline-flex items-center gap-1 hover:text-[var(--mh-primary)]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{slug ? 'All Guides' : 'Home'}</span>
          </Link>
          {slug && activeArticle && (
            <>
              <span aria-hidden="true">/</span>
              <span className="text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate max-w-[240px]">
                {activeArticle.title}
              </span>
            </>
          )}
        </nav>

        {loading ? (
          <GlassCard padding="lg">
            <p className="text-sm font-semibold text-[var(--mh-muted)]">Loading educational guides…</p>
          </GlassCard>
        ) : slug ? (
          notFound || !activeArticle ? (
            <GlassCard padding="lg" className="space-y-3">
              <h1 className="font-[var(--font-head)] text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Article not found
              </h1>
              <p className="text-sm text-[var(--mh-muted)]">
                This guide may have been unpublished or moved. Browse the Public Library for active resources.
              </p>
              <Link to="/library" className="btn-primary !min-h-[40px] !px-4 !text-xs inline-flex">
                Open Public Library
              </Link>
            </GlassCard>
          ) : (
            <article className="space-y-5">
              <GlassCard padding="lg" className="space-y-4">
                <div className="space-y-2">
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-50 text-[#1e40af] text-[11px] font-extrabold">
                    {activeArticle.category}
                  </span>
                  <h1 className="font-[var(--font-head)] text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] tracking-tight">
                    {activeArticle.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[var(--mh-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                      {activeArticle.authorName} · {activeArticle.authorRole}
                    </span>
                    {activeArticle.publishedAt && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        {activeArticle.publishedAt.slice(0, 10)}
                      </span>
                    )}
                  </div>
                </div>

                {activeArticle.featuredImageUrl && (
                  <img
                    src={activeArticle.featuredImageUrl}
                    alt={activeArticle.title}
                    className="w-full max-h-80 object-cover rounded-2xl border border-[var(--mh-line)]"
                  />
                )}

                <div className="text-sm leading-relaxed text-[var(--mh-text)] whitespace-pre-wrap">
                  {activeArticle.content}
                </div>
              </GlassCard>

              {activeArticle.relatedCategorySlugs.length > 0 && (
                <GlassCard padding="md" className="space-y-2.5">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                    Explore related Library resources
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {activeArticle.relatedCategorySlugs.map((catSlug) => {
                      const cat = MARKETPLACE_CATEGORY_BY_SLUG.get(catSlug);
                      if (!cat) return null;
                      return (
                        <Link
                          key={cat.slug}
                          to={cat.path}
                          className="px-3 py-1.5 rounded-full bg-blue-50 text-[#1e40af] text-xs font-bold hover:bg-blue-100"
                        >
                          {cat.label}
                        </Link>
                      );
                    })}
                  </div>
                </GlassCard>
              )}
            </article>
          )
        ) : (
          <div className="space-y-5">
            <section className="space-y-2">
              <h1 className="font-[var(--font-head)] text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] tracking-tight">
                Educational Guides &amp; CBC Teacher Resources
              </h1>
              <p className="text-sm text-[var(--mh-muted)] max-w-2xl leading-relaxed">
                Practical articles published by {BRAND_OWNER} on CBC schemes of work, lesson preparation, classroom assessment, termly examinations, and educational technology in Kenya.
              </p>
            </section>

            {articles.length === 0 ? (
              <GlassCard padding="lg" className="space-y-3">
                <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  No guides published yet
                </h2>
                <p className="text-sm text-[var(--mh-muted)] leading-relaxed">
                  Editorial articles appear here once authored and published by Mwalimu Hub administrators. This page remains excluded from search indexing until genuine guides are live.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link to="/library" className="btn-primary !min-h-[40px] !px-4 !text-xs inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Browse Public Library
                  </Link>
                  <Link to="/wafula" className="btn-tonal !min-h-[40px] !px-4 !text-xs inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Ask Wafula AI
                  </Link>
                </div>
              </GlassCard>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {articles.map((art) => (
                  <Link key={art.id} to={`/guides/${encodeURIComponent(art.slug)}`} className="block group">
                    <GlassCard padding="md" className="h-full space-y-2 group-hover:border-[var(--mh-primary)] transition-colors">
                      <span className="inline-block px-2 py-0.5 rounded-full bg-blue-50 text-[#1e40af] text-[10.5px] font-extrabold">
                        {art.category}
                      </span>
                      <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] group-hover:text-[var(--mh-primary)]">
                        {art.title}
                      </h2>
                      <p className="text-xs text-[var(--mh-muted)] leading-relaxed line-clamp-3">
                        {art.excerpt}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] pt-1">
                        {art.authorName} · {art.publishedAt ? art.publishedAt.slice(0, 10) : art.updatedAt.slice(0, 10)}
                      </p>
                    </GlassCard>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-[var(--mh-line)] bg-[var(--mh-surface)]/70 py-5">
        <div className="mx-auto max-w-4xl px-4 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-[var(--mh-muted)]">
          <span>{MARKETPLACE_POSITIONING} &copy; {new Date().getFullYear()} {BRAND_OWNER}</span>
          <div className="flex flex-wrap gap-4">
            <Link to="/library" className="hover:text-[var(--mh-primary)]">Library</Link>
            <Link to="/support" className="hover:text-[var(--mh-primary)]">Support</Link>
            <Link to="/privacy" className="hover:text-[var(--mh-primary)]">Privacy</Link>
            <Link to="/terms" className="hover:text-[var(--mh-primary)]">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
