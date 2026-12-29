import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FlaskConical,
  Layers,
  NotebookPen,
  Pencil,
  PlayCircle,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  LibraryHubLayout,
  type LibraryCardModel,
  type LibraryContributorItem,
  type LibraryGroupItem,
  type LibraryHighlightItem,
  type LibraryNavTab,
} from '../../components/library/LibraryHubLayout';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  LabAddResourceModal,
  type LabResourcePayload,
} from '../../components/teach/LabAddResourceModal';
import { LabReaderModal } from '../../components/teach/LabReaderModal';
import { ConfirmSheet, Fab } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatShortDate } from '../../lib/learnHelpers';
import { wafulaApi } from '../../lib/wafulaApi';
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
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [hubNavTab, setHubNavTab] = useState<string>('all');
  const [filterAuthor, setFilterAuthor] = useState<string>('all');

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

      const publishesToPublic =
        payload.publishDestination === 'public_library' || payload.publishDestination === 'both';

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
        publishDestination: payload.publishDestination,
        publicPricingMode: payload.publicPricingMode,
        publicPriceKes: payload.publicPriceKes,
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

      let publicPublishedNote = '';
      if (publishesToPublic) {
        const category =
          payload.kind === 'Past paper' || payload.kind === 'Revision quiz'
            ? 'learner_revision'
            : payload.kind === 'Learner notes' || payload.kind === 'Literature'
            ? 'digital_textbooks'
            : payload.kind === 'Video lesson'
            ? 'interactive_learning'
            : 'teacher_resources';
        try {
          await wafulaApi.publishTeacherPublicLibrary({
            sourceSchoolDocPath: targetPath,
            sellerName: profile.name || profile.username || 'Mwalimu Hub Educator',
            title: payload.title,
            shortDescription: (payload.desc || payload.notes || payload.title).slice(0, 300),
            fullDescription: payload.desc || payload.notes || '',
            fullContentText: payload.notes || '',
            previewText: (payload.notes || payload.desc || '').slice(0, 600),
            category,
            gradeLevel: payload.grade || 'All Grades',
            learningArea: formatLabSubjectLabel(payload.subj || 'GEN'),
            format: payload.file ? 'PDF' : payload.url ? 'Video' : 'Notes',
            externalUrl: payload.url || '',
            fileName: payload.fileName || (payload.file ? 'resource.pdf' : ''),
            fileBase64: payload.file || undefined,
            pricingMode: payload.publicPricingMode,
            priceKes: payload.publicPriceKes,
          });
          publicPublishedNote =
            payload.publicPricingMode === 'paid'
              ? ` Published to Public Library (view-only, KSh ${payload.publicPriceKes}).`
              : ' Published to Public Library (free view-only).';
        } catch (pubErr) {
          const pubMsg =
            pubErr instanceof Error ? pubErr.message : 'Public Library sync unavailable right now.';
          showError(`Saved to Teachers Lab, but Public Library publish failed: ${pubMsg}`);
        }
      }

      showSuccess(
        (editingDoc
          ? shouldAutoApprove
            ? 'Resource updated.'
            : 'Resource updated and awaiting DOS review.'
          : shouldAutoApprove
          ? allowLearnersLive
            ? 'Saved and published to Learners Library.'
            : 'Saved to Teachers Lab (staff only).'
          : 'Posted to Teachers Lab. DOS must read and publish it before learners can view.') +
          publicPublishedNote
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

  const navTabs = useMemo<LibraryNavTab[]>(
    () => [
      { id: 'all', label: 'All Lab', icon: FlaskConical },
      { id: 'pending', label: 'Pending DOS', icon: Clock },
      { id: 'approved', label: 'Approved', icon: ShieldCheck },
      { id: 'saved', label: 'Saved', icon: Bookmark },
    ],
    []
  );

  const handleNavTabChange = (tabId: string) => {
    setHubNavTab(tabId);
    if (tabId === 'pending') setFilterApproval('pending');
    else if (tabId === 'approved') setFilterApproval('approved');
    else setFilterApproval('all');
  };

  const groups = useMemo<LibraryGroupItem[]>(() => {
    const accents = [
      { bg: 'bg-sky-50', text: 'text-sky-600', icon: Layers },
      { bg: 'bg-indigo-50', text: 'text-indigo-600', icon: FileText },
      { bg: 'bg-rose-50', text: 'text-rose-600', icon: PlayCircle },
      { bg: 'bg-teal-50', text: 'text-teal-600', icon: BookOpen },
      { bg: 'bg-amber-50', text: 'text-amber-600', icon: NotebookPen },
      { bg: 'bg-cyan-50', text: 'text-cyan-600', icon: FlaskConical },
    ];
    return LAB_FILTER_CHIPS.map((chip, idx) => {
      const a = accents[idx % accents.length];
      return {
        id: chip,
        label: chip === 'All' ? 'All Lab' : chip,
        count: chipCounts[chip] ?? 0,
        icon: a.icon,
        accentBg: a.bg,
        accentText: a.text,
      };
    });
  }, [chipCounts]);

  const contributors = useMemo<LibraryContributorItem[]>(() => {
    const counts = new Map<string, number>();
    for (const d of libraryDocs) {
      const name = String(d.body?.byName ?? '').trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, count]) => ({
        id: name,
        name,
        subtitle: `${count} ${count === 1 ? 'resource' : 'resources'}`,
        active: true,
      }));
  }, [libraryDocs]);

  const highlights = useMemo<LibraryHighlightItem[]>(() => {
    const palette = [
      { ring: 'ring-sky-400', bg: 'bg-sky-100', text: 'text-sky-800' },
      { ring: 'ring-cyan-400', bg: 'bg-cyan-100', text: 'text-cyan-800' },
      { ring: 'ring-indigo-400', bg: 'bg-indigo-100', text: 'text-indigo-800' },
      { ring: 'ring-teal-400', bg: 'bg-teal-100', text: 'text-teal-800' },
      { ring: 'ring-rose-400', bg: 'bg-rose-100', text: 'text-rose-800' },
      { ring: 'ring-amber-400', bg: 'bg-amber-100', text: 'text-amber-800' },
    ];
    const items: LibraryHighlightItem[] = [
      {
        id: 'all',
        label: 'All Grades',
        initials: 'ALL',
        ringClass: 'ring-[#1e40af]',
        bgClass: 'bg-[#1e40af]',
        textClass: 'text-white',
      },
    ];
    gradeChoices.slice(0, 8).forEach((g, idx) => {
      const p = palette[idx % palette.length];
      const label = formatGradeLabel(g);
      const compact = label.replace(/^Grade\s*/i, 'G').slice(0, 3).toUpperCase();
      items.push({
        id: g,
        label,
        initials: compact,
        ringClass: p.ring,
        bgClass: p.bg,
        textClass: p.text,
      });
    });
    return items;
  }, [gradeChoices]);

  const authorFilteredDocs = useMemo(() => {
    if (filterAuthor === 'all') return filteredDocs;
    return filteredDocs.filter(
      (d) => String(d.body?.byName ?? '').trim().toLowerCase() === filterAuthor.toLowerCase()
    );
  }, [filteredDocs, filterAuthor]);

  const docById = useMemo(() => {
    const map = new Map<string, DocRecord<Record<string, unknown>>>();
    for (const d of authorFilteredDocs) map.set(d.path, d);
    return map;
  }, [authorFilteredDocs]);

  const cardItems = useMemo<LibraryCardModel[]>(() => {
    const tones: LibraryCardModel['coverTone'][] = ['cyan', 'sky', 'teal', 'cobalt', 'indigo', 'coral'];
    return authorFilteredDocs.map((doc, idx) => {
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
      const byName = body.byName ? String(body.byName) : 'Staff';
      const dateLabel = body.ts ? formatShortDate(body.ts) : '';
      const isLearners = body.learners === true;
      const isApproved = body.approved === true;

      const gradeBadgeTop = itemGrade === 'All Grades' ? 'ALL' : itemGrade.split(/\s+/)[0].slice(0, 5).toUpperCase();
      const gradeBadgeBottom = itemGrade === 'All Grades' ? 'CBC' : itemGrade.split(/\s+/).slice(1).join(' ') || 'LAB';

      const statusText = isApproved
        ? isLearners
          ? 'DOS Live'
          : 'Staff Only'
        : 'Pending DOS';

      const metaParts = [
        hasPdf ? `PDF ${totalPages}p` : null,
        hasYouTube ? 'YouTube' : null,
        objectives.length > 0 ? `${objectives.length} obj.` : null,
        mode === 'course' && checkpoints.length > 0 ? `${checkpoints.length} checkpoints` : null,
        revisionQuiz ? `${revisionQuiz.questions.length} Qs` : null,
      ].filter(Boolean);

      return {
        id: doc.path,
        title: itemTitle,
        subtitle: [formatLabSubjectLabel(itemSubj), itemKind, dateLabel].filter(Boolean).join(' · '),
        description:
          rawDesc ||
          notesText ||
          (books.length > 0 ? `Setbooks: ${books.join(', ')}` : 'Open to inspect this teaching resource.'),
        badgeTop: gradeBadgeTop,
        badgeBottom: gradeBadgeBottom,
        coverTone: hasYouTube ? 'coral' : tones[idx % tones.length],
        formatLabel: itemKind,
        authorName: byName,
        authorRole: statusText,
        primaryCtaLabel: canApproveAsDos && !isLearners ? 'Read & publish' : 'Open resource',
        metaRight: metaParts.join(' · ') || itemGrade,
        pinnedNote:
          objectives[0] ||
          (mode === 'course' && checkpoints.length > 0
            ? `Course with ${checkpoints.length} checkpoints on Pg ${checkpoints.map((c) => c.afterPage).join(', ')}.`
            : rawDesc || `Shared by ${byName} for ${itemGrade}.`),
        accessLabel: statusText,
        isFeatured: !isApproved,
        badgeSlot: (
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
              isApproved
                ? isLearners
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-sky-50 text-sky-700'
                : 'bg-amber-50 text-amber-800'
            }`}
          >
            {statusText}
          </span>
        ),
      };
    });
  }, [authorFilteredDocs, canApproveAsDos]);

  const topBannerNode = (
    <>
      {libraryError && (
        <QueryErrorBanner
          error={libraryError}
          title="Could not load Teachers Lab"
          onRetry={() => void refetch()}
        />
      )}

      {dosAssignedElsewhere && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 flex items-start gap-2.5 text-xs text-sky-900">
          <ShieldCheck className="h-4 w-4 text-[#1e40af] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-medium leading-relaxed">
            Academic publishing to Learners Library is controlled by the appointed Director of Studies (DOS). You can inspect every resource in read-only mode here.
          </p>
        </div>
      )}

      {canApproveAsDos && pendingCount > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-amber-950">
                  Awaiting DOS Review ({pendingCount})
                </p>
                <p className="text-[11px] text-amber-800">
                  Read each submission before publishing it to learners.
                </p>
              </div>
            </div>
            {filterApproval !== 'pending' && (
              <button
                type="button"
                onClick={() => handleNavTabChange('pending')}
                className="min-h-[34px] px-3 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 hover:bg-amber-100/60"
              >
                Show pending
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingDocs.slice(0, 3).map((pDoc) => (
              <button
                key={`pending-${pDoc.path}`}
                type="button"
                onClick={() => setReaderDoc(pDoc)}
                className="px-3 py-1.5 rounded-xl bg-white border border-amber-200 hover:border-amber-400 text-xs font-semibold text-slate-800 truncate max-w-full sm:max-w-[260px]"
              >
                Review: {String(pDoc.body?.title ?? 'Untitled')}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="min-w-0 w-full">
        <LibraryHubLayout
          exitTo="/teach"
          exitLabel="Exit Library"
          brandTitle="Teachers Lab"
          brandSubtitle="CBC Staff Library"
          brandHomeTo="/teach/library"
          searchQuery={query}
          onSearchChange={setQuery}
          searchPlaceholder="Search PDFs, videos, notes..."
          navTabs={navTabs}
          activeNavTab={hubNavTab}
          onNavTabChange={handleNavTabChange}
          groupsTitle="Collections"
          groups={groups}
          activeGroupId={activeChip}
          onGroupChange={(id) => handleChipClick(id as LabFilterChip)}
          contributorsTitle="Contributors"
          contributors={contributors}
          activeContributorId={filterAuthor}
          onContributorChange={(id) => setFilterAuthor((prev) => (prev === id ? 'all' : id))}
          highlights={highlights}
          activeHighlightId={filterGrade}
          onHighlightChange={setFilterGrade}
          items={cardItems}
          selectedId={selectedCardId}
          onSelectItem={(item) => setSelectedCardId(item.id)}
          onOpenItem={(item) => {
            const doc = docById.get(item.id);
            if (doc) setReaderDoc(doc);
          }}
          loading={loading}
          emptyTitle="Nothing here yet"
          emptyDescription="Tap Add Resource to upload PDFs, videos, or teaching notes, or clear your filters."
          currentUserName={profile?.name || profile?.username || 'Teacher'}
          currentUserRole={canApproveAsDos ? 'DOS / Academic' : 'Teacher'}
          bookmarksStorageKey={`mh_teach_lab_bookmarks_${activeSchoolId ?? 'default'}`}
          filterBookmarkedOnly={hubNavTab === 'saved'}
          topBanner={topBannerNode}
          headerRight={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditingDoc(null);
                  setAddModalTab('teaching');
                }}
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 shrink-0"
                title="Create teaching notes"
              >
                <NotebookPen className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
                <span className="hidden sm:inline">Notes</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingDoc(null);
                  setAddModalTab('upload');
                }}
                className="min-h-[36px] px-3 rounded-lg bg-[#1e40af] text-white text-xs font-bold hover:bg-[#1e3a8a] inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Add Resource</span>
              </button>
            </div>
          }
          subHeaderSlot={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by subject"
                value={filterSubj}
                onChange={(e) => setFilterSubj(e.target.value)}
                className="min-h-[36px] !py-1.5 !px-2.5 !rounded-xl !text-xs !bg-slate-50 !border-slate-200 text-slate-700"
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
                className="min-h-[36px] !py-1.5 !px-2.5 !rounded-xl !text-xs !bg-slate-50 !border-slate-200 text-slate-700"
              >
                <option value="all">All types</option>
                {typeFilterOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              {(hasActiveFilters || filterAuthor !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    resetFilters();
                    setFilterAuthor('all');
                    setHubNavTab('all');
                  }}
                  className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                >
                  Clear filters
                </button>
              )}

              <span className="ml-auto text-[11px] font-semibold text-slate-500">
                {authorFilteredDocs.length} showing · {pendingCount} pending DOS
              </span>
            </div>
          }
          cardActionsExtra={(item) => {
            const doc = docById.get(item.id);
            if (!doc) return null;
            const body = doc.body ?? {};
            const isLearners = body.learners === true;
            const isApproved = body.approved === true;
            const canManage = canApproveAsDos || body.owner === profile?.id;
            const isBusy = busyPath === doc.path;
            const itemTitle = String(body.title ?? 'resource');

            return (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDownload(doc);
                  }}
                  aria-label={`Download ${itemTitle}`}
                  title="Download resource"
                  className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {canApproveAsDos && isApproved && isLearners && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleUnpublishFromLearners(doc);
                    }}
                    title="Unpublish from learners"
                    className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Live</span>
                  </button>
                )}

                {canManage && (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingDoc(doc);
                        setAddModalTab('upload');
                      }}
                      aria-label={`Edit ${itemTitle}`}
                      title="Edit resource"
                      className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteDoc(doc);
                      }}
                      aria-label={`Delete ${itemTitle}`}
                      title="Delete resource"
                      className="h-8 w-8 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            );
          }}
        />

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
