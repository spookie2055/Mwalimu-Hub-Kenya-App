import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { AdminApprovalRolePicker } from '../../components/teach/AdminApprovalRolePicker';
import {
  Chip,
  EmptyState,
  Fab,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { formatStampAuthor } from '../../lib/approvalRoles';
import { saveDoc } from '../../lib/docs';
import { formatShortDate } from '../../lib/learnHelpers';
import { supabase } from '../../lib/supabase';
import { canControlAcademic, isHeadTeacher } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

const DOC_CATEGORIES = [
  'Circular',
  'Policy',
  'Fee structure',
  'Calendar / Memo',
  'Form',
  'Other',
] as const;

type DocVisibility = 'all' | 'staff' | 'learners';

function getSafeDocUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

// [7] Signatories & Approvals integrated into Documents (DOS/Admin stamp saved signature + name + role + date)
export function TeachDocumentsScreen() {
  const { profile, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: docItems, loading, error: docsError, refetch } = useDocs('documents');
  const { docs: schoolDocs } = useDocs('school');
  const { docs: sigDocs } = useDocs('signatories');

  const headTeacher = isHeadTeacher(profile);
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const canApprove = canControlAcademic(profile, settingsDoc?.body);

  const mySignatureDoc = useMemo(
    () =>
      profile
        ? sigDocs.find((d) => d.path === `signatories/sig_${profile.id}`) ?? null
        : null,
    [sigDocs, profile]
  );

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Circular');
  const [visibility, setVisibility] = useState<DocVisibility>('all');
  const [url, setUrl] = useState('');
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [approvalRole, setApprovalRole] = useState('Platform Admin');
  const [approvingPath, setApprovingPath] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...docItems]
      .sort((a, b) => Number(b.body?.ts ?? 0) - Number(a.body?.ts ?? 0))
      .filter((doc) => {
        const b = doc.body ?? {};
        if (categoryFilter !== 'ALL' && String(b.category ?? '') !== categoryFilter) {
          return false;
        }
        if (!q) return true;
        return (
          String(b.title ?? '').toLowerCase().includes(q) ||
          String(b.desc ?? '').toLowerCase().includes(q) ||
          String(b.category ?? '').toLowerCase().includes(q)
        );
      });
  }, [docItems, search, categoryFilter]);

  const approvedCount = useMemo(
    () => docItems.filter((d) => d.body?.approvalStatus === 'approved').length,
    [docItems]
  );

  const openModal = () => {
    setTitle('');
    setCategory('Circular');
    setVisibility('all');
    setUrl('');
    setDesc('');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!title.trim()) {
      showError('Enter a document title.');
      return;
    }
    const safeUrl = getSafeDocUrl(url);
    if (!safeUrl) {
      showError('Enter a valid https:// or http:// document link.');
      return;
    }

    setSaving(true);
    try {
      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await saveDoc(`documents/doc_${uid}`, {
        title: title.trim(),
        category,
        visibility,
        url: safeUrl,
        desc: desc.trim(),
        approvalStatus: 'pending',
        by: profile.id,
        byName: profile.name || profile.username,
        ts: Date.now(),
      });
      showSuccess('Document added (pending DOS/Admin approval).');
      setModalOpen(false);
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndStamp = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!canApprove || !profile) return;
    setApprovingPath(doc.path);
    try {
      const isAlreadyApproved = doc.body?.approvalStatus === 'approved';
      const sigDataUrl =
        typeof mySignatureDoc?.body?.dataUrl === 'string' ? mySignatureDoc.body.dataUrl : null;
      const defaultRoleLabel =
        typeof mySignatureDoc?.body?.roleLabel === 'string'
          ? mySignatureDoc.body.roleLabel
          : profile.role === 'admin'
          ? 'Head Teacher'
          : 'Director of Studies (DOS)';
      const roleLabel = isPlatformAdmin ? approvalRole : defaultRoleLabel;
      const rawApproverName = profile.name || profile.username || 'Approver';
      const stampedApproverName = isPlatformAdmin
        ? formatStampAuthor(rawApproverName, approvalRole)
        : rawApproverName;

      const patch = isAlreadyApproved
        ? {
            approvalStatus: 'pending',
            approvedBy: null,
            approvedByName: null,
            approvedByRole: null,
            approvedAt: null,
            approvedSignature: null,
          }
        : {
            approvalStatus: 'approved',
            approvedBy: profile.id,
            approvedByName: stampedApproverName,
            approvedByRole: roleLabel,
            approvedAt: Date.now(),
            approvedSignature: sigDataUrl,
          };

      await saveDoc(doc.path, patch);
      showSuccess(
        isAlreadyApproved
          ? 'Document approval revoked.'
          : sigDataUrl
          ? 'Document approved and stamped with your saved signature.'
          : 'Document approved (tip: draw your signature in More > Account/Teachers to stamp visually).'
      );
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setApprovingPath(null);
    }
  };

  const handleDelete = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!activeSchoolId) return;
    setDeletingPath(doc.path);
    const snapshot = { ...(doc.body ?? {}) };
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', doc.path);
      if (error) throw error;
      showSuccess('Document removed.', {
        actionLabel: 'Undo',
        onAction: () => {
          void saveDoc(doc.path, snapshot)
            .then(() => refetch())
            .then(() => showSuccess('Document restored.'))
            .catch(showError);
        },
      });
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setDeletingPath(null);
    }
  };

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="space-y-4 pb-20 min-w-0">
        {/* 1. Category chips + Search */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {(['ALL', ...DOC_CATEGORIES] as const).map((cat) => (
              <Chip
                key={cat}
                selected={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat === 'ALL' ? 'All documents' : cat}
              </Chip>
            ))}
          </div>

          <div className="relative">
            <Search
              className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search documents..."
              aria-label="Search documents"
              className="w-full !pl-10 !text-sm"
            />
          </div>
        </div>

        {/* 2. Summary row */}
        <StatGrid>
          <StatTile icon={Eye} label="Showing" value={filtered.length} />
          <StatTile icon={CheckCircle2} label="Approved & stamped" value={approvedCount} />
          <StatTile icon={FileText} label="Total documents" value={docItems.length} />
        </StatGrid>

        {isPlatformAdmin && canApprove && (
          <AdminApprovalRolePicker
            visible={isPlatformAdmin}
            value={approvalRole}
            onChange={setApprovalRole}
            label="Approve & stamp documents as"
          />
        )}

        {docsError && (
          <QueryErrorBanner
            error={docsError}
            title="Could not load documents"
            onRetry={() => void refetch()}
          />
        )}

        {/* 3. Document cards */}
        {loading ? (
          <Skeleton variant="listRow" count={4} />
        ) : docsError && filtered.length === 0 ? null : filtered.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents yet"
            description="Tap the + button to add links to term circulars, fee structures, or staff policy documents."
          />
        ) : (
          <div
            style={{
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
            }}
            className="grid gap-3"
          >
            {filtered.map((doc) => {
              const b = doc.body ?? {};
              const itemTitle = String(b.title ?? 'Document');
              const safeUrl = getSafeDocUrl(b.url);
              const canDelete = headTeacher || b.by === profile?.id;
              const isApproved = b.approvalStatus === 'approved';
              const sigUrl =
                typeof b.approvedSignature === 'string' ? b.approvedSignature : null;
              const visLabel =
                b.visibility === 'staff'
                  ? 'Staff only'
                  : b.visibility === 'learners'
                  ? 'Learners & Parents'
                  : 'All roles';

              return (
                <GlassCard key={doc.path} padding="none" className="overflow-hidden">
                    <article className="p-4 flex flex-col justify-between gap-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--mh-muted)]">
                          {Boolean(b.category) && <Pill tone="me">{String(b.category)}</Pill>}
                          <Pill tone={isApproved ? 'ee' : 'ae'}>
                            {isApproved ? 'Approved ✓' : 'Pending approval'}
                          </Pill>
                          <Pill tone="neutral">{visLabel}</Pill>
                        </div>

                        <h3
                          className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words"
                          style={{ fontFamily: 'var(--font-head)' }}
                        >
                          {itemTitle}
                        </h3>

                        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          {b.byName ? `Added by ${String(b.byName)}` : ''}
                          {formatShortDate(b.ts) ? ` · ${formatShortDate(b.ts)}` : ''}
                        </p>

                        {typeof b.desc === 'string' && b.desc.trim() && (
                          <p className="text-xs sm:text-sm text-[var(--mh-muted)] line-clamp-2 break-words">
                            {b.desc}
                          </p>
                        )}

                        {/* [7] Stamped Signatory Block */}
                        {isApproved && (
                          <div className="rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)]/55 p-2.5 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-[11px] font-extrabold text-[var(--mh-ee)] truncate">
                                Signed by {String(b.approvedByName || 'Approver')}
                              </p>
                              <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] truncate">
                                {String(b.approvedByRole || 'DOS / Admin')} ·{' '}
                                {formatShortDate(b.approvedAt)}
                              </p>
                            </div>
                            {sigUrl && (
                              <img
                                src={sigUrl}
                                alt="Approver signature stamp"
                                className="h-10 w-auto max-w-[110px] object-contain bg-white rounded-[8px] px-1.5 py-0.5 border border-[var(--mh-line)] shrink-0"
                              />
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--mh-line)]">
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary flex-1 !min-h-[46px] !px-3.5 !text-xs inline-flex items-center justify-center gap-1.5"
                          >
                            <span>Open</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </a>
                        )}

                        {canApprove && (
                          <button
                            type="button"
                            disabled={approvingPath === doc.path}
                            onClick={() => void handleApproveAndStamp(doc)}
                            className={`!min-h-[46px] !px-3.5 rounded-[14px] text-xs font-extrabold inline-flex items-center gap-1.5 border ${
                              isApproved
                                ? 'btn-tonal'
                                : 'bg-[var(--mh-ee)] text-white border-transparent'
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {approvingPath === doc.path
                                ? 'Stamping...'
                                : isApproved
                                ? 'Revoke'
                                : 'Approve & Stamp'}
                            </span>
                          </button>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingPath === doc.path}
                            onClick={() => void handleDelete(doc)}
                            aria-label={`Delete ${itemTitle}`}
                            className="min-h-[46px] min-w-[46px] flex items-center justify-center rounded-[14px] border border-[rgba(168,42,34,.25)] bg-[var(--mh-be-bg)] text-[var(--mh-be)] disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </article>
                </GlassCard>
              );
            })}
          </div>
        )}

        <Fab icon={Plus} label="Add document" onClick={openModal} />

        {/* [UX] Add Document Sheet (starts collapsed) */}
        <Sheet
          open={modalOpen}
          onClose={() => {
            if (!saving) setModalOpen(false);
          }}
          title="Add school document"
        >
          <form onSubmit={handleSave} className="space-y-4" noValidate>
            <div className="space-y-1">
              <label className="mh-label block">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Term 1 Opening Circular 2026"
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="mh-label block">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full !text-sm"
                >
                  {DOC_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="mh-label block">Who can open when approved?</label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as DocVisibility)}
                  className="w-full !text-sm"
                >
                  <option value="all">Everyone (Learners, Parents &amp; Staff)</option>
                  <option value="learners">Learners &amp; Parents</option>
                  <option value="staff">Staff only</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="mh-label block">Document URL</label>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <label className="mh-label block">Description (optional)</label>
              <textarea
                rows={3}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Brief summary for staff or parents..."
                className="w-full !text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="btn-tonal !min-h-[48px] !px-4 disabled:opacity-50"
              >
                Cancel
              </button>
              <SaveButton
                type="submit"
                saving={saving}
                idleLabel="Save document"
                savingLabel="Saving..."
              />
            </div>
          </form>
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
