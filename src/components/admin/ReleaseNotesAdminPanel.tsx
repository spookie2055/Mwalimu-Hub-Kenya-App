import { useCallback, useEffect, useState } from 'react';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { wafulaApi, type AppReleaseRecord } from '../../lib/wafulaApi';
import { GlassCard } from '../ui/GlassCard';

export function ReleaseNotesAdminPanel() {
  const { showToast: toast } = useToast();
  const [releases, setReleases] = useState<AppReleaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [version, setVersion] = useState('');
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [newFeaturesText, setNewFeaturesText] = useState('');
  const [improvementsText, setImprovementsText] = useState('');
  const [bugFixesText, setBugFixesText] = useState('');
  const [targetAudience, setTargetAudience] = useState<AppReleaseRecord['targetAudience']>('all');
  const [expiresAt, setExpiresAt] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [isPublished, setIsPublished] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await wafulaApi.listAdminReleases();
      if (res.ok) setReleases(res.releases ?? []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load release notes.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const splitLines = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

  const handleCreate = async () => {
    if (!version.trim() || !title.trim()) {
      toast('Version and title are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await wafulaApi.createAdminRelease({
        version: version.trim(),
        title: title.trim(),
        shortDescription: shortDescription.trim(),
        newFeatures: splitLines(newFeaturesText),
        improvements: splitLines(improvementsText),
        bugFixes: splitLines(bugFixesText),
        targetAudience,
        targetRoles: [targetAudience === 'all' ? 'all' : targetAudience],
        isMandatory,
        isPublished,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      if (res.ok) {
        toast('Release created.', 'success');
        setVersion('');
        setTitle('');
        setShortDescription('');
        setNewFeaturesText('');
        setImprovementsText('');
        setBugFixesText('');
        setExpiresAt('');
        setIsMandatory(false);
        setIsPublished(false);
        void load();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create release.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePublished = async (r: AppReleaseRecord) => {
    try {
      await wafulaApi.updateAdminRelease(r.id, { isPublished: !r.isPublished });
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await wafulaApi.deleteAdminRelease(id);
      toast('Release deleted.', 'success');
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
            Create In-App Release Note
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="Version (e.g. 2.1.0) *" className="!min-h-[40px] !text-xs" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Release title *" className="!min-h-[40px] !text-xs sm:col-span-2" />
          <select value={targetAudience} onChange={(e) => setTargetAudience(e.target.value as AppReleaseRecord['targetAudience'])} className="!min-h-[40px] !text-xs">
            <option value="all">All Users</option>
            <option value="teachers">Teachers &amp; Admins</option>
            <option value="learners">Learners</option>
            <option value="school_admins">School Admins</option>
            <option value="platform_admins">Platform Admins</option>
          </select>
        </div>
        <input value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} placeholder="Short summary" className="w-full !min-h-[40px] !text-xs" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <textarea rows={3} value={newFeaturesText} onChange={(e) => setNewFeaturesText(e.target.value)} placeholder="New features (one per line)" className="!text-xs" />
          <textarea rows={3} value={improvementsText} onChange={(e) => setImprovementsText(e.target.value)} placeholder="Improvements (one per line)" className="!text-xs" />
          <textarea rows={3} value={bugFixesText} onChange={(e) => setBugFixesText(e.target.value)} placeholder="Bug fixes (one per line)" className="!text-xs" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} /> Publish now</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={isMandatory} onChange={(e) => setIsMandatory(e.target.checked)} /> Mandatory notice</label>
            <label className="inline-flex items-center gap-1.5">
              <span>Expires:</span>
              <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="!min-h-[34px] !text-xs" />
            </label>
          </div>
          <button type="button" disabled={saving} onClick={() => void handleCreate()} className="btn-primary !min-h-[40px] !px-4 !text-xs inline-flex items-center gap-1">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {saving ? 'Saving…' : 'Create Release'}
          </button>
        </div>
      </GlassCard>

      <GlassCard padding="md" className="space-y-2.5">
        <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">Published &amp; Draft Releases</h3>
        {loading ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)] py-4">Loading…</p>
        ) : releases.length === 0 ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)] py-4">No releases yet.</p>
        ) : (
          <div className="space-y-2">
            {releases.map((r) => (
              <div key={r.id} className="p-3 rounded-xl border border-[var(--mh-line)] bg-white flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)]">
                    v{r.version} — {r.title} {r.isMandatory ? '· Mandatory' : ''}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Audience: {r.targetAudience} · Acknowledged by {r.acknowledgedCount ?? 0} users
                    {r.expiresAt ? ` · Expires ${new Date(r.expiresAt).toLocaleDateString('en-KE')}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void togglePublished(r)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${r.isPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}
                  >
                    {r.isPublished ? 'Published' : 'Draft'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(r.id)}
                    className="h-8 w-8 min-h-0 rounded-lg bg-rose-50 text-rose-600 inline-flex items-center justify-center"
                    aria-label="Delete release"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
