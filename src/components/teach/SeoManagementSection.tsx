import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  RefreshCw,
  Save,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { setSeoOverridesCache } from '../../lib/seo';
import { CANONICAL_ORIGIN, type SeoOverrides } from '../../lib/seoConfig';
import { supabase } from '../../lib/supabase';

interface SeoPageReport {
  path: string;
  label: string;
  defaultTitle: string;
  defaultDescription: string;
  overrideTitle: string;
  overrideDescription: string;
  effectiveTitle: string;
  effectiveDescription: string;
  canonicalUrl: string;
  includeInSitemap: boolean;
  isIndexable: boolean;
  lastmod: string;
  hasBreadcrumbSchema: boolean;
}

interface SeoConfigApiResponse {
  overrides: SeoOverrides;
  pages: SeoPageReport[];
  sitemapXml: string;
  robotsTxt: string;
  sitemapUrlCount: number;
  marketplaceProductCount?: number;
  marketplaceCategories?: Array<{
    slug: string;
    path: string;
    label: string;
    count: number;
    isIndexable: boolean;
    lastmod: string | null;
  }>;
  marketplaceEvents?: Record<string, number>;
  publishedGuideCount?: number;
  lastSitemapUpdate: string | null;
  completenessPct: number;
  searchConsoleConfigured: boolean;
  structuredDataStatus: {
    organization: string;
    website: boolean;
    softwareApplication: boolean;
    productAndCourseSchemas?: boolean;
    fabricatedPricingRemoved: boolean;
    breadcrumbsEnabled: boolean;
  };
}

export function SeoManagementSection() {
  const { isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<SeoConfigApiResponse | null>(null);

  const [globalTitle, setGlobalTitle] = useState('');
  const [globalDescription, setGlobalDescription] = useState('');
  const [pageDrafts, setPageDrafts] = useState<
    Record<string, { title: string; description: string }>
  >({});
  const [showXmlPreview, setShowXmlPreview] = useState(false);
  const [showRobotsPreview, setShowRobotsPreview] = useState(false);

  const getToken = async (): Promise<string> => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const fetchSeoConfig = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/seo/config', {
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not load SEO settings.');
      }
      const data = (await res.json()) as SeoConfigApiResponse;
      setReport(data);
      setGlobalTitle(data.overrides?.globalTitle || '');
      setGlobalDescription(data.overrides?.globalDescription || '');
      const nextDrafts: Record<string, { title: string; description: string }> = {};
      for (const page of data.pages) {
        nextDrafts[page.path] = {
          title: page.overrideTitle || '',
          description: page.overrideDescription || '',
        };
      }
      setPageDrafts(nextDrafts);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load SEO configuration.');
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin]);

  useEffect(() => {
    if (isPlatformAdmin) {
      void fetchSeoConfig();
    }
  }, [isPlatformAdmin, fetchSeoConfig]);

  if (!isPlatformAdmin) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const token = await getToken();
      const pagesPayload: Record<string, { title?: string; description?: string }> = {};
      for (const [pagePath, draft] of Object.entries(pageDrafts)) {
        const title = draft.title.trim();
        const description = draft.description.trim();
        if (title || description) {
          pagesPayload[pagePath] = {
            ...(title ? { title } : {}),
            ...(description ? { description } : {}),
          };
        }
      }
      const res = await fetch('/api/seo/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          globalTitle: globalTitle.trim(),
          globalDescription: globalDescription.trim(),
          pages: pagesPayload,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not save SEO configuration.');
      }
      const result = (await res.json()) as { ok: boolean; overrides: SeoOverrides };
      setSeoOverridesCache(result.overrides);
      showSuccess('SEO metadata overrides saved.');
      await fetchSeoConfig();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Google SEO &amp; Search Visibility
            </h3>
          </div>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Platform admin controls for {CANONICAL_ORIGIN}/
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchSeoConfig()}
          disabled={loading}
          className="btn-tonal !min-h-[38px] !px-3 !text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {loadError && (
        <p className="rounded-xl border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] px-3 py-2 text-xs font-semibold text-[var(--mh-be)]">
          {loadError}
        </p>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
                SEO completeness
              </p>
              <p className="text-lg font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {report.completenessPct}%
              </p>
            </div>
            <div className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
                Sitemap URLs
              </p>
              <p className="text-lg font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {report.sitemapUrlCount}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
                Last updated
              </p>
              <p className="text-xs font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {report.lastSitemapUpdate ? report.lastSitemapUpdate.slice(0, 10) : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 space-y-1">
              <p className="text-[10.5px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
                Search Console
              </p>
              <Pill tone={report.searchConsoleConfigured ? 'ee' : 'ae'}>
                {report.searchConsoleConfigured ? 'Token set' : 'Verify manually'}
              </Pill>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] px-2.5 py-1">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Schema: {report.structuredDataStatus.organization}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] px-2.5 py-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>No fake offers/pricing</span>
            </span>
            <a
              href="/sitemap.xml"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-2.5 py-1 text-[var(--mh-primary)] hover:underline"
            >
              <span>/sitemap.xml</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <a
              href="/robots.txt"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-2.5 py-1 text-[var(--mh-primary)] hover:underline"
            >
              <span>/robots.txt</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>

          {report.marketplaceCategories && (
            <div className="space-y-2 border-t border-[var(--mh-line)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="mh-label">Marketplace Category Indexability</p>
                <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  {report.marketplaceProductCount ?? 0} live products · {report.publishedGuideCount ?? 0} guides
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {report.marketplaceCategories.map((cat) => (
                  <div
                    key={cat.slug}
                    className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {cat.label}
                      </p>
                      <p className="text-[10.5px] font-mono text-[var(--mh-muted)] truncate">
                        {cat.path} ({cat.count})
                      </p>
                    </div>
                    <Pill tone={cat.isIndexable ? 'ee' : 'ae'}>
                      {cat.isIndexable ? 'In Sitemap' : 'Empty / Noindex'}
                    </Pill>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 border-t border-[var(--mh-line)] pt-4">
            <p className="mh-label">Global homepage defaults (optional override)</p>
            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1">
                <label htmlFor="seo-global-title" className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Default Title
                </label>
                <input
                  id="seo-global-title"
                  type="text"
                  maxLength={120}
                  value={globalTitle}
                  onChange={(e) => setGlobalTitle(e.target.value)}
                  placeholder="Leave blank to use default Mwalimu Hub Kenya title"
                  className="w-full !text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="seo-global-desc" className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Default Meta Description
                </label>
                <textarea
                  id="seo-global-desc"
                  rows={2}
                  maxLength={260}
                  value={globalDescription}
                  onChange={(e) => setGlobalDescription(e.target.value)}
                  placeholder="Leave blank to use default description"
                  className="w-full !text-sm"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--mh-line)] pt-4">
            <div className="flex items-center gap-2">
              <SearchCheck className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
              <p className="mh-label">Public pages &amp; canonical preview</p>
            </div>
            <div className="space-y-2.5">
              {report.pages.map((page) => {
                const draft = pageDrafts[page.path] ?? { title: '', description: '' };
                return (
                  <div
                    key={page.path}
                    className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {page.label} <span className="font-mono text-[11px] text-[var(--mh-muted)]">{page.path}</span>
                        </p>
                        <p className="text-[11px] font-medium text-[var(--mh-primary)] break-all">
                          {page.canonicalUrl}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone={page.isIndexable ? 'ee' : 'be'}>
                          {page.isIndexable ? 'Indexable' : 'Noindex'}
                        </Pill>
                        {page.hasBreadcrumbSchema && <Pill tone="me">Breadcrumb</Pill>}
                        <span className="text-[10.5px] font-semibold num text-[var(--mh-muted)]">
                          {page.lastmod}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        maxLength={120}
                        aria-label={`${page.label} SEO title override`}
                        value={draft.title}
                        onChange={(e) =>
                          setPageDrafts((prev) => ({
                            ...prev,
                            [page.path]: { ...draft, title: e.target.value },
                          }))
                        }
                        placeholder={page.defaultTitle}
                        className="w-full !text-xs"
                      />
                      <input
                        type="text"
                        maxLength={260}
                        aria-label={`${page.label} SEO description override`}
                        value={draft.description}
                        onChange={(e) =>
                          setPageDrafts((prev) => ({
                            ...prev,
                            [page.path]: { ...draft, description: e.target.value },
                          }))
                        }
                        placeholder={page.defaultDescription}
                        className="w-full !text-xs"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mh-line)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowXmlPreview((v) => !v)}
                className="btn-tonal !min-h-[38px] !px-3 !text-xs"
              >
                {showXmlPreview ? 'Hide sitemap XML' : 'Preview sitemap XML'}
              </button>
              <button
                type="button"
                onClick={() => setShowRobotsPreview((v) => !v)}
                className="btn-tonal !min-h-[38px] !px-3 !text-xs"
              >
                {showRobotsPreview ? 'Hide robots.txt' : 'Preview robots.txt'}
              </button>
            </div>
            <SaveButton
              type="button"
              onClick={() => void handleSave()}
              saving={saving}
              idleLabel="Save SEO overrides"
              savingLabel="Saving..."
              icon={<Save className="h-4 w-4" aria-hidden="true" />}
            />
          </div>

          {showXmlPreview && (
            <pre className="max-h-56 overflow-auto rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)] p-3 text-[11px] font-mono text-[var(--mh-text)]">
              {report.sitemapXml}
            </pre>
          )}
          {showRobotsPreview && (
            <pre className="max-h-56 overflow-auto rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)] p-3 text-[11px] font-mono text-[var(--mh-text)]">
              {report.robotsTxt}
            </pre>
          )}
        </>
      )}
    </GlassCard>
  );
}
