import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { GUIDE_TOPIC_CATEGORIES, type EducationalGuideArticle } from '../../lib/guidesTypes';
import { MARKETPLACE_CATEGORIES } from '../../lib/marketplaceSeo';
import { supabase } from '../../lib/supabase';

export function GuidesAdminSection() {
  const { isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();

  const [articles, setArticles] = useState<EducationalGuideArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(GUIDE_TOPIC_CATEGORIES[0]);
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [featuredImageUrl, setFeaturedImageUrl] = useState('');
  const [authorName, setAuthorName] = useState('Hart Technologies Editorial Team');
  const [authorRole, setAuthorRole] = useState('Mwalimu Hub Educator');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [relatedCategorySlugs, setRelatedCategorySlugs] = useState<string[]>([]);
  const [status, setStatus] = useState<'draft' | 'published'>('draft');

  const getToken = async (): Promise<string> => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const loadArticles = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/guides', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = (await res.json()) as { articles?: EducationalGuideArticle[] };
      setArticles(data.articles ?? []);
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  if (!isPlatformAdmin) return null;

  const toggleCategorySlug = (slug: string) => {
    setRelatedCategorySlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  const handleCreate = async () => {
    if (!title.trim() || !content.trim()) {
      showError('Enter both article title and content.');
      return;
    }
    setSaving(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/guides', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: title.trim(),
          category,
          excerpt: excerpt.trim(),
          content: content.trim(),
          featuredImageUrl: featuredImageUrl.trim(),
          authorName: authorName.trim(),
          authorRole: authorRole.trim(),
          seoTitle: seoTitle.trim(),
          seoDescription: seoDescription.trim(),
          relatedCategorySlugs,
          status,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not save guide article.');
      }
      showSuccess(status === 'published' ? 'Guide published and added to sitemap.' : 'Guide draft saved.');
      setTitle('');
      setExcerpt('');
      setContent('');
      setFeaturedImageUrl('');
      setSeoTitle('');
      setSeoDescription('');
      setRelatedCategorySlugs([]);
      setStatus('draft');
      await loadArticles();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (art: EducationalGuideArticle) => {
    try {
      const token = await getToken();
      const nextStatus = art.status === 'published' ? 'draft' : 'published';
      const res = await fetch(`/api/admin/guides/${encodeURIComponent(art.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Could not update article status.');
      showSuccess(nextStatus === 'published' ? 'Article published.' : 'Article moved to draft.');
      await loadArticles();
    } catch (err) {
      showError(err);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const token = await getToken();
      const res = await fetch(`/api/admin/guides/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Could not delete article.');
      showSuccess('Article deleted.');
      await loadArticles();
    } catch (err) {
      showError(err);
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Educational Guides &amp; Editorial Publishing
          </h3>
        </div>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Publish genuine CBC teacher articles at /guides linked to Library categories. Drafts stay hidden from search engines.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Article title *"
          className="w-full !text-xs"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full !text-xs"
        >
          {GUIDE_TOPIC_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          placeholder="Author name"
          className="w-full !text-xs"
        />
        <input
          value={authorRole}
          onChange={(e) => setAuthorRole(e.target.value)}
          placeholder="Author role"
          className="w-full !text-xs"
        />
        <input
          value={featuredImageUrl}
          onChange={(e) => setFeaturedImageUrl(e.target.value)}
          placeholder="Featured image URL (optional)"
          className="w-full !text-xs"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
          className="w-full !text-xs"
        >
          <option value="draft">Save as Draft</option>
          <option value="published">Publish Immediately</option>
        </select>
        <input
          value={seoTitle}
          onChange={(e) => setSeoTitle(e.target.value)}
          placeholder="SEO title override (optional)"
          className="w-full !text-xs"
        />
        <input
          value={seoDescription}
          onChange={(e) => setSeoDescription(e.target.value)}
          placeholder="SEO meta description override (optional)"
          className="w-full !text-xs"
        />
      </div>

      <input
        value={excerpt}
        onChange={(e) => setExcerpt(e.target.value)}
        placeholder="Short article summary / excerpt"
        className="w-full !text-xs"
      />
      <textarea
        rows={4}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Write genuine educational article content…"
        className="w-full !text-xs"
      />

      <div className="space-y-1.5">
        <p className="text-[11px] font-bold text-[var(--mh-muted)]">Link to related Library categories:</p>
        <div className="flex flex-wrap gap-1.5">
          {MARKETPLACE_CATEGORIES.map((cat) => {
            const active = relatedCategorySlugs.includes(cat.slug);
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => toggleCategorySlug(cat.slug)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                  active
                    ? 'bg-[var(--mh-primary)] text-white border-[var(--mh-primary)]'
                    : 'bg-[var(--mh-bg)] text-[var(--mh-text)] border-[var(--mh-line)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end">
        <SaveButton
          type="button"
          onClick={() => void handleCreate()}
          saving={saving}
          idleLabel="Save Guide Article"
          savingLabel="Saving…"
          icon={<Plus className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      <div className="border-t border-[var(--mh-line)] pt-3 space-y-2">
        <p className="mh-label">Existing articles ({articles.length})</p>
        {loading ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)]">Loading…</p>
        ) : articles.length === 0 ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            No articles created yet.
          </p>
        ) : (
          <div className="space-y-2">
            {articles.map((art) => (
              <div
                key={art.id}
                className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {art.title}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    /guides/{art.slug} · {art.category}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Pill tone={art.status === 'published' ? 'ee' : 'ae'}>
                    {art.status === 'published' ? 'Published' : 'Draft'}
                  </Pill>
                  <button
                    type="button"
                    onClick={() => void togglePublish(art)}
                    className="btn-tonal !min-h-[32px] !px-2.5 !text-[11px]"
                  >
                    {art.status === 'published' ? 'Unpublish' : 'Publish'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(art.id)}
                    aria-label={`Delete ${art.title}`}
                    className="h-8 w-8 rounded-lg text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </GlassCard>
  );
}
