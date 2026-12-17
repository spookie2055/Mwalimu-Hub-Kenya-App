import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  FlaskConical,
  ListChecks,
  NotebookPen,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  LabAddResourceModal,
  type LabResourcePayload,
} from '../../components/teach/LabAddResourceModal';
import { LabReaderModal } from '../../components/teach/LabReaderModal';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  Fab,
  GlassCard,
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatShortDate } from '../../lib/learnHelpers';
import {
  LAB_FILTER_CHIPS,
  LAB_RESOURCE_TYPES,
  LAB_SUBJECT_OPTIONS,
  downloadLabResource,
  extractBooksList,
  extractCourseCheckpoints,
  extractNavigationMode,
  extractNotesText,
  extractObjectivesList,
  extractPdfDataUrl,
  extractRevisionQuiz,
  extractTotalPages,
  formatLabSubjectLabel,
  getResourceApprovalStatus,
  getSubjectCoverTheme,
  getYouTubeVideoId,
  normalizeLabKind,
  type LabAddTab,
  type LabFilterChip,
} from '../../lib/libraryHelpers';
import { supabase } from '../../lib/supabase';
import {
  canControlAcademic,
  formatGradeLabel,
  getAssignEntries,
  gradesMatch,
  hasAssignedDos,
  isDosOfficer,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

type ApprovalFilter = 'all' | 'pending' | 'approved';

export function TeachLibraryScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: libraryDocs, loading, error: libraryError, refetch } = useDocs('library');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: schoolDocs } = useDocs('school');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const canApproveAsDos = useMemo(
    () => canControlAcademic(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const dosAssignedElsewhere = useMemo(
    () =>
      isHeadTeacher(profile) &&
      hasAssignedDos(settingsDoc?.body) &&
      !isDosOfficer(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  const [query, setQuery] = useState('');
  const [activeChip, setActiveChip] = useState<LabFilterChip>('All');
  const [filterGrade, setFilterGrade] = useState('all');
  const [filterSubj, setFilterSubj] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [filterApproval, setFilterApproval] = useState<ApprovalFilter>('all');

  const [addModalTab, setAddModalTab] = useState<LabAddTab | null>(null);
  const [editingDoc, setEditingDoc] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [saving, setSaving] = useState(false);
  const [readerDoc, setReaderDoc] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<DocRecord<Record<string, unknown>> | null>(null);

  const gradeChoices = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && norm !== 'all grades' && !map.has(norm)) {
        map.set(norm, formatGradeLabel(g) || g.trim());
      }
    };
    assignEntries.forEach((e) => add(e.grade));
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        add(String(doc.body.grade));
      }
    }
    for (const doc of libraryDocs) {
      if (doc.body?.grade) {
        add(String(doc.body.grade));
      }
    }
    [
      'Grade 1',
      'Grade 2',
      'Grade 3',
      'Grade 4',
      'Grade 5',
      'Grade 6',
      'Grade 7',
      'Grade 8',
      'Grade 9',
    ].forEach(add);
    return sortGrades(Array.from(map.values()));
  }, [assignEntries, learnerDocs, libraryDocs]);

  const subjectFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of LAB_SUBJECT_OPTIONS) {
      map.set(opt.code.toUpperCase(), opt.label);
    }
    for (const doc of libraryDocs) {
      const raw = typeof doc.body?.subj === 'string' ? doc.body.subj.trim() : '';
      if (raw && !map.has(raw.toUpperCase())) {
        map.set(raw.toUpperCase(), formatLabSubjectLabel(raw));
      }
    }
    return Array.from(map.entries())
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [libraryDocs]);

  const typeFilterOptions = useMemo(() => {
    const set = new Set<string>(LAB_RESOURCE_TYPES);
    for (const doc of libraryDocs) {
      const kind = normalizeLabKind(doc.body?.kind, doc.body);
      if (kind) set.add(kind);
    }
    return Array.from(set);
  }, [libraryDocs]);

  const pendingDocs = useMemo(
    () =>
      libraryDocs
        .filter((d) => getResourceApprovalStatus(d.body) === 'pending')
        .sort((a, b) => Number(b.body?.ts ?? 0) - Number(a.body?.ts ?? 0)),
    [libraryDocs]
  );
  const pendingCount = pendingDocs.length;

  const activeReaderDoc = useMemo(() => {
    if (!readerDoc) return null;
    return libraryDocs.find((d) => d.path === readerDoc.path) ?? readerDoc;
  }, [libraryDocs, readerDoc]);

  // Base-filtered docs (by search, grade, subject, approval) used to compute live chip counts
  const baseFilteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...libraryDocs]
      .filter((doc) => {
        const body = doc.body ?? {};
        const docGrade = body.grade ? String(body.grade).trim() : '';
        const docSubj = typeof body.subj === 'string' ? body.subj.trim() : '';
        const approvalStatus = getResourceApprovalStatus(body);

        if (filterGrade !== 'all' && !gradesMatch(docGrade, filterGrade)) return false;
        if (filterSubj !== 'all' && docSubj.toUpperCase() !== filterSubj.toUpperCase()) return false;
        if (filterApproval !== 'all' && approvalStatus !== filterApproval) return false;

        if (!q) return true;
        const books = extractBooksList(body.books);
        const notesText = extractNotesText(body);
        const objectives = extractObjectivesList(body.objectives);
        const kindLabel = normalizeLabKind(body.kind, body);
        const haystack = [
          body.title,
          body.desc,
          notesText,
          docSubj,
          formatLabSubjectLabel(docSubj),
          kindLabel,
          docGrade,
          body.byName,
          ...objectives,
          ...books,
        ]
          .filter(Boolean)
          .map(String)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => Number(b.body?.ts ?? 0) - Number(a.body?.ts ?? 0));
  }, [libraryDocs, query, filterGrade, filterSubj, filterApproval]);

  const chipCounts = useMemo(() => {
    const counts: Record<string, number> = { All: baseFilteredDocs.length };
    for (const chip of LAB_FILTER_CHIPS) {
      if (chip !== 'All') counts[chip] = 0;
    }
    for (const doc of baseFilteredDocs) {
      const normalized = normalizeLabKind(doc.body?.kind, doc.body);
      if (normalized in counts) {
        counts[normalized] += 1;
      }
    }
    return counts;
  }, [baseFilteredDocs]);

  const filteredDocs = useMemo(() => {
    return baseFilteredDocs.filter((doc) => {
      const normalized = normalizeLabKind(doc.body?.kind, doc.body);
      if (activeChip !== 'All' && normalized !== activeChip) return false;
      if (filterType !== 'all' && normalized !== filterType) return false;
      return true;
    });
  }, [baseFilteredDocs, activeChip, filterType]);

  const hasActiveFilters =
    Boolean(query.trim()) ||
    activeChip !== 'All' ||
    filterGrade !== 'all' ||
    filterSubj !== 'all' ||
    filterType !== 'all' ||
    filterApproval !== 'all';

  const resetFilters = () => {
    setQuery('');
    setActiveChip('All');
    setFilterGrade('all');
    setFilterSubj('all');
    setFilterType('all');
    setFilterApproval('all');
  };

  const handleChipClick = (chip: LabFilterChip) => {
    setActiveChip(chip);
    setFilterType(chip === 'All' ? 'all' : chip);
  };

  const handleTypeSelect = (nextType: string) => {
    setFilterType(nextType);
    if (nextType === 'all') {
      setActiveChip('All');
    } else if ((LAB_FILTER_CHIPS as readonly string[]).includes(nextType)) {
      setActiveChip(nextType as LabFilterChip);
    } else {
      setActiveChip('All');
    }
  };

  const handleSaveResource = async (payload: LabResourcePayload) => {
    if (!profile) return;
    setSaving(true);
    try {
      const ts = Date.now();
      const targetPath = editingDoc
        ? editingDoc.path
        : `library/lib_${
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `${ts.toString(36)}_${Math.random().toString(36).slice(2, 7)}`
          }`;

      const prevBody = editingDoc?.body ?? {};
      const shouldAutoApprove = canApproveAsDos
        ? editingDoc
          ? prevBody.approved !== false
          : true
        : false;
      const allowLearnersLive = canApproveAsDos ? payload.learners : false;

      await saveDoc(targetPath, {
        title: payload.title,
        kind: payload.kind,
        subj: payload.subj,
        grade: payload.grade,
        desc: payload.desc,
        notes: payload.notes ?? '',
        url: payload.url,
        file: payload.file,
        fileName: payload.fileName ?? '',
        books: payload.books,
        learners: allowLearnersLive,
        requestedLearners: payload.learners,
        mode: payload.mode,
        totalPages: payload.totalPages ?? 1,
        objectives: payload.objectives,
        checkpoints: payload.checkpoints,
        revisionQuiz: payload.revisionQuiz ?? null,
        approved: shouldAutoApprove,
        approvedBy: shouldAutoApprove
          ? String(prevBody.approvedBy ?? profile.name ?? profile.username ?? 'DOS')
          : '',
        approvedAt: shouldAutoApprove ? Number(prevBody.approvedAt ?? ts) : null,
        owner: editingDoc ? prevBody.owner ?? profile.id : profile.id,
        byName: editingDoc
          ? prevBody.byName ?? profile.name ?? profile.username
          : profile.name || profile.username,
        ts: editingDoc ? prevBody.ts ?? ts : ts,
        updatedAt: ts,
      });

      showSuccess(
        editingDoc
          ? shouldAutoApprove
            ? 'Resource updated.'
            : 'Resource updated and awaiting DOS review.'
          : shouldAutoApprove
          ? allowLearnersLive
            ? 'Saved and published to Learners Library.'
            : 'Saved to Teachers Lab (staff only).'
          : 'Posted to Teachers Lab. DOS must read and publish it before learners can view.'
      );
      setAddModalTab(null);
      setEditingDoc(null);
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handlePublishToLearners = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!canApproveAsDos || !profile) return;
    setBusyPath(doc.path);
    try {
      const reviewerName = profile.name || profile.username || 'DOS';
      const now = Date.now();
      await saveDoc(doc.path, {
        approved: true,
        learners: true,
        approvedBy: reviewerName,
        approvedAt: now,
        dosPublishedBy: reviewerName,
        dosPublishedAt: now,
      });
      showSuccess('Published to Learners Library by DOS.');
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleUnpublishFromLearners = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!canApproveAsDos || !profile) return;
    setBusyPath(doc.path);
    try {
      await saveDoc(doc.path, {
        learners: false,
      });
      showSuccess('Unpublished from learners (staff view only).');
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleDelete = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!activeSchoolId) return;
    setBusyPath(doc.path);
    const snapshot = doc.body ?? {};
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', doc.path);
      if (error) throw error;
      setConfirmDeleteDoc(null);
      showSuccess('Resource deleted.', {
        actionLabel: 'Undo',
        onAction: () => {
          void saveDoc(doc.path, snapshot).then(() => refetch());
        },
      });
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleDownload = (doc: DocRecord<Record<string, unknown>>) => {
    const ok = downloadLabResource(doc);
    if (!ok) {
      showError('No downloadable file, notes, or link found on this resource.');
    }
  };

  const defaultGrade = assignEntries[0]?.grade ?? gradeChoices[0] ?? 'Grade 7';
  const defaultSubj = assignEntries[0]?.subjects[0] ?? 'MAT';

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="space-y-4 pb-20 min-w-0">
        {/* 1. Category Filter Chips */}
        <div
          role="group"
          aria-label="Filter resources by category"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
        >
          {LAB_FILTER_CHIPS.map((chip) => (
            <Chip
              key={chip}
              selected={activeChip === chip}
              onClick={() => handleChipClick(chip)}
              count={chipCounts[chip] ?? 0}
            >
              {chip}
            </Chip>
          ))}
        </div>

        {/* Approval Filter Row */}
        <div
          role="group"
          aria-label="Filter by DOS approval status"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar"
        >
          <Chip
            selected={filterApproval === 'all'}
            onClick={() => setFilterApproval('all')}
            count={libraryDocs.length}
          >
            All postings
          </Chip>
          <Chip
            selected={filterApproval === 'pending'}
            onClick={() => setFilterApproval('pending')}
            count={pendingCount}
          >
            Pending DOS
          </Chip>
          <Chip
            selected={filterApproval === 'approved'}
            onClick={() => setFilterApproval('approved')}
            count={libraryDocs.length - pendingCount}
          >
            DOS Approved
          </Chip>
        </div>

        {/* Search + Grade/Subject/Type selectors + Make notes action */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[min(200px,100%)]">
              <Search
                className="pointer-events-none h-4 w-4 text-[var(--mh-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search PDFs, videos, courses, notes, subjects..."
                aria-label="Search Teachers Lab resources"
                className="w-full !pl-10 !pr-10 !text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[var(--mh-muted)] active:opacity-70 absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingDoc(null);
                setAddModalTab('teaching');
              }}
              className="btn-tonal min-h-[48px] px-4 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <NotebookPen className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <span>Make notes</span>
            </button>
          </div>

          <div className="m3-tile-grid">
            <select
              aria-label="Filter by grade"
              value={filterGrade}
              onChange={(e) => setFilterGrade(e.target.value)}
              className="w-full !text-xs sm:!text-sm"
            >
              <option value="all">All grades</option>
              {gradeChoices.map((g) => (
                <option key={g} value={g}>
                  {formatGradeLabel(g)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by subject"
              value={filterSubj}
              onChange={(e) => setFilterSubj(e.target.value)}
              className="w-full !text-xs sm:!text-sm"
            >
              <option value="all">All subjects</option>
              {subjectFilterOptions.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by type"
              value={filterType}
              onChange={(e) => handleTypeSelect(e.target.value)}
              className="w-full !text-xs sm:!text-sm"
            >
              <option value="all">All types</option>
              {typeFilterOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 2. Summary row */}
        <StatGrid>
          <StatTile icon={Eye} label="Showing" value={filteredDocs.length} />
          <StatTile icon={FlaskConical} label="Total resources" value={libraryDocs.length} />
          <StatTile
            icon={Clock}
            label="Pending DOS"
            value={pendingCount}
            gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#855300]"
          />
          <StatTile
            icon={Share2}
            label="Live for learners"
            value={
              libraryDocs.filter((d) => d.body?.approved === true && d.body?.learners === true)
                .length
            }
            gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
          />
        </StatGrid>

        {libraryError && (
          <QueryErrorBanner
            error={libraryError}
            title="Could not load Teachers Lab"
            onRetry={() => void refetch()}
          />
        )}

        {dosAssignedElsewhere && (
          <GlassCard
            padding="sm"
            className="border border-[var(--mh-primary)]/20 bg-[var(--mh-primary)]/5 flex items-start gap-2.5"
          >
            <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
              Academic publishing to Learners Library is controlled by the appointed Director of Studies (DOS). You can inspect every resource in read-only mode here.
            </p>
          </GlassCard>
        )}

        {/* DOS Pending Review Queue Banner */}
        {canApproveAsDos && pendingCount > 0 && (
          <GlassCard
            padding="md"
            className="border border-[var(--mh-ae)]/35 bg-[var(--mh-ae-bg)]/45 dark:bg-[#2a2210]/60 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-5 w-5 text-[var(--mh-ae)] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                    Awaiting DOS Reading &amp; Publish ({pendingCount})
                  </p>
                  <p className="text-xs text-[var(--mh-muted)]">
                    Open and read each submission before unlocking “Publish to learners”.
                  </p>
                </div>
              </div>
              {filterApproval !== 'pending' && (
                <button
                  type="button"
                  onClick={() => setFilterApproval('pending')}
                  className="btn-tonal !min-h-[40px] !px-3 !text-xs whitespace-nowrap"
                >
                  Filter pending
                </button>
              )}
            </div>

            <div className="space-y-2">
              {pendingDocs.slice(0, 3).map((pDoc) => {
                const pBody = pDoc.body ?? {};
                return (
                  <div
                    key={`pending-${pDoc.path}`}
                    className="rounded-[14px] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] border border-[var(--mh-line)] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {String(pBody.title ?? 'Untitled resource')}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                        {[
                          pBody.byName ? `By ${String(pBody.byName)}` : null,
                          pBody.subj ? formatLabSubjectLabel(String(pBody.subj)) : null,
                          pBody.grade ? formatGradeLabel(String(pBody.grade)) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReaderDoc(pDoc)}
                      className="btn-primary !min-h-[42px] !px-3.5 !text-xs shrink-0 self-start sm:self-auto whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Read &amp; review</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        )}

        {/* 3. Resource Cards */}
        {loading ? (
          <Skeleton variant="card" count={6} />
        ) : libraryError && filteredDocs.length === 0 ? null : filteredDocs.length === 0 ? (
          <EmptyState
            icon={FlaskConical}
            title="Nothing here yet"
            description="Tap + to add a resource, or change the filters."
            action={
              hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn-tonal min-h-[48px] px-4 text-xs sm:text-sm"
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div
            style={{
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))',
            }}
            className="grid gap-3"
          >
            {filteredDocs.map((doc) => {
              const body = doc.body ?? {};
              const itemTitle = String(body.title ?? 'Untitled resource');
              const itemKind = normalizeLabKind(body.kind, body);
              const itemSubj = body.subj ? String(body.subj).trim() : '';
              const itemGrade = body.grade ? formatGradeLabel(String(body.grade)) : 'All Grades';
              const rawDesc = typeof body.desc === 'string' ? body.desc.trim() : '';
              const notesText = extractNotesText(body);
              const books = extractBooksList(body.books);
              const objectives = extractObjectivesList(body.objectives);
              const mode = extractNavigationMode(body);
              const checkpoints = extractCourseCheckpoints(body.checkpoints);
              const revisionQuiz = extractRevisionQuiz(body.revisionQuiz);
              const hasPdf = Boolean(extractPdfDataUrl(body.file));
              const totalPages = hasPdf ? extractTotalPages(body, extractPdfDataUrl(body.file)) : 0;
              const hasYouTube = Boolean(getYouTubeVideoId(body.url));

              const previewDesc =
                rawDesc ||
                notesText ||
                (books.length > 0 ? `Setbooks: ${books.join(', ')}` : '');
              const byName = body.byName ? String(body.byName) : 'Staff';
              const dateLabel = body.ts ? formatShortDate(body.ts) : '';
              const isLearners = body.learners === true;
              const isApproved = body.approved === true;
              const canManage = canApproveAsDos || body.owner === profile?.id;
              const isBusy = busyPath === doc.path;
              const theme = getSubjectCoverTheme(itemSubj);

              return (
                <GlassCard
                  key={doc.path}
                  as="article"
                  padding="none"
                  className="min-w-0 overflow-hidden flex flex-col justify-between"
                >
                  <div className="min-w-0">
                    {/* Cover-Style Gradient Tile by Subject */}
                    <div className={`${theme.stripClass} p-4 text-white flex items-center justify-between gap-3`}>
                      <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                        <span className="inline-block text-[11px] font-extrabold uppercase tracking-[0.04em] bg-white/20 px-2.5 py-0.5 rounded-full">
                          {itemKind}
                        </span>
                        <span className="inline-block text-[11px] font-extrabold bg-black/20 px-2.5 py-0.5 rounded-full num">
                          {itemGrade}
                        </span>
                      </div>
                      <span className="h-10 w-10 rounded-[12px] bg-white/20 inline-flex items-center justify-center shrink-0">
                        {hasYouTube ? (
                          <PlayCircle className="h-5 w-5 text-white" aria-hidden="true" />
                        ) : (
                          <BookOpen className="h-5 w-5 text-white" aria-hidden="true" />
                        )}
                      </span>
                    </div>

                    <div className="p-4 space-y-2.5 min-w-0">
                      {/* Approval & Mode Pills */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isApproved ? (
                          <Pill tone={isLearners ? 'ee' : 'me'}>
                            {isLearners ? 'DOS Approved · Live' : 'DOS Approved · Staff'}
                          </Pill>
                        ) : (
                          <Pill tone="ae">Pending DOS approval</Pill>
                        )}
                        {mode === 'course' && checkpoints.length > 0 && (
                          <Pill tone="primary">
                            Course · {checkpoints.length}{' '}
                            {checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'}
                          </Pill>
                        )}
                        {mode === 'free' && revisionQuiz && (
                          <Pill tone="gold">
                            Revision quiz · {revisionQuiz.questions.length} Qs
                          </Pill>
                        )}
                      </div>

                      {/* 2-line Title */}
                      <h3
                        className="text-base font-bold leading-snug text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-2 break-words"
                        style={{ fontFamily: 'var(--font-head)' }}
                      >
                        {itemTitle}
                      </h3>

                      {/* Subject and Date */}
                      <p className="text-xs text-[var(--mh-muted)] num truncate">
                        {[formatLabSubjectLabel(itemSubj), dateLabel || null]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>

                      {/* Short Description */}
                      <p className="text-xs sm:text-sm text-[var(--mh-text)] line-clamp-2 break-words">
                        {previewDesc || 'No description added.'}
                      </p>

                      {/* Content indicators */}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-[var(--mh-muted)] pt-0.5">
                        {hasPdf && (
                          <span className="inline-flex items-center gap-1 num">
                            <FileText className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                            <span>PDF ({totalPages}p)</span>
                          </span>
                        )}
                        {hasYouTube && (
                          <span className="inline-flex items-center gap-1">
                            <PlayCircle className="h-3.5 w-3.5 text-[var(--mh-be)]" aria-hidden="true" />
                            <span>YouTube</span>
                          </span>
                        )}
                        {objectives.length > 0 && (
                          <span className="inline-flex items-center gap-1 num">
                            <ListChecks className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                            <span>{objectives.length} objectives</span>
                          </span>
                        )}
                        {mode === 'course' && checkpoints.length > 0 && (
                          <span className="inline-flex items-center gap-1 num">
                            <Bookmark className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                            <span>
                              Pg {checkpoints.map((c) => c.afterPage).join(', ')}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Uploader Name + Books indicator */}
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--mh-muted)] pt-0.5 min-w-0">
                        <span className="truncate">By {byName}</span>
                        {books.length > 0 && (
                          <span className="inline-flex items-center gap-1 shrink-0 num">
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{books.length}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Actions Footer */}
                  <div className="px-4 pb-4 pt-3 border-t border-[var(--mh-line)] space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setReaderDoc(doc)}
                        className="btn-tonal flex-1 min-h-[46px] px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Open</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        className="btn-tonal flex-1 min-h-[46px] px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                        <span>Download</span>
                      </button>
                    </div>

                    {canApproveAsDos && (
                      isApproved && isLearners ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUnpublishFromLearners(doc)}
                          className="w-full min-h-[46px] px-3 rounded-[14px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]"
                          style={{ fontFamily: 'var(--font-head)' }}
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Live for learners · Unpublish</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setReaderDoc(doc)}
                          className="w-full min-h-[46px] px-3 rounded-[14px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[var(--mh-shadow-sm)]"
                          style={{ fontFamily: 'var(--font-head)' }}
                        >
                          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Read &amp; Publish to learners</span>
                        </button>
                      )
                    )}

                    {canManage && (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] font-bold text-[var(--mh-muted)] truncate flex-1 min-w-0">
                          {isApproved && isLearners
                            ? 'Published by DOS'
                            : canApproveAsDos
                            ? 'Staff view only'
                            : 'Only DOS publishes to learners'}
                        </span>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingDoc(doc);
                            setAddModalTab('upload');
                          }}
                          aria-label={`Edit ${itemTitle}`}
                          className="min-h-[46px] min-w-[46px] px-3 rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center justify-center shrink-0 active:opacity-80"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteDoc(doc)}
                          aria-label={`Delete ${itemTitle}`}
                          className="min-h-[46px] min-w-[46px] px-3 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] inline-flex items-center justify-center shrink-0 active:opacity-80"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )}

        <Fab
          icon={Plus}
          label="Add resource"
          onClick={() => {
            setEditingDoc(null);
            setAddModalTab('upload');
          }}
        />

        {/* Delete confirmation bottom sheet */}
        <ConfirmSheet
          open={Boolean(confirmDeleteDoc)}
          onClose={() => {
            if (!busyPath) setConfirmDeleteDoc(null);
          }}
          onConfirm={() => {
            if (confirmDeleteDoc) void handleDelete(confirmDeleteDoc);
          }}
          title="Delete resource?"
          description={`Remove "${String(confirmDeleteDoc?.body?.title ?? 'this resource')}" from Teachers Lab?`}
          confirmLabel="Delete"
          destructive
          busy={Boolean(busyPath)}
        />

        {/* Add / Edit Resource Modal */}
        {addModalTab && (
          <LabAddResourceModal
            initialTab={addModalTab}
            initialDoc={editingDoc}
            canApproveAsDos={canApproveAsDos}
            gradeChoices={gradeChoices}
            defaultGrade={defaultGrade}
            defaultSubj={defaultSubj}
            saving={saving}
            onClose={() => {
              setAddModalTab(null);
              setEditingDoc(null);
            }}
            onSubmit={handleSaveResource}
          />
        )}

        {/* Full-Screen Reader (teacher / DOS read-then-publish mode) */}
        {activeReaderDoc && (
          <LabReaderModal
            doc={activeReaderDoc}
            learnerMode={false}
            canApproveAsDos={canApproveAsDos}
            approvalBusy={busyPath === activeReaderDoc.path}
            onPublishToLearners={() => handlePublishToLearners(activeReaderDoc)}
            onUnpublishFromLearners={() => handleUnpublishFromLearners(activeReaderDoc)}
            onClose={() => setReaderDoc(null)}
          />
        )}
      </div>
    </M3PullToRefresh>
  );
}
