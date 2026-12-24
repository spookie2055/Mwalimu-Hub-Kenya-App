import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  GraduationCap,
  Layers,
  PlayCircle,
  ShieldCheck,
} from 'lucide-react';
import {
  LibraryHubLayout,
  type LibraryCardModel,
  type LibraryContributorItem,
  type LibraryGroupItem,
  type LibraryHighlightItem,
  type LibraryNavTab,
} from '../../components/library/LibraryHubLayout';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { LabReaderModal } from '../../components/teach/LabReaderModal';
import {
  EmptyState,
  GlassCard,
  Pill,
  Sheet,
  Skeleton,
  levelToPillTone,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { markToCbc } from '../../lib/cbc';
import { normalizeFormConfig } from '../../lib/formQuizTypes';
import { formatShortDate } from '../../lib/learnHelpers';
import {
  extractCourseCheckpoints,
  extractNavigationMode,
  extractObjectivesList,
  extractPdfDataUrl,
  extractRevisionQuiz,
  extractTotalPages,
  formatLabSubjectLabel,
  getYouTubeVideoId,
  isResourceApprovedForLearners,
  loadLabProgress,
  normalizeLabKind,
} from '../../lib/libraryHelpers';
import { formatSubjectRoleLabel } from '../../lib/teacherRoleLabel';
import { formatGradeLabel, gradesMatch } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

type LibrarySectionTab = 'resources' | 'revision';
type LearnerModeFilter = 'all' | 'course' | 'video' | 'free';

interface RevisionEntry {
  id: string;
  kind: 'RAT / CAT' | 'Written Scan' | 'Online Quiz' | 'Assignment Form';
  title: string;
  subject: string;
  doneDate: string;
  sortMs: number;
  score: number | string | null;
  maxScore: number;
  percentage: number | null;
  released: boolean;
  remark: string;
  corrections: string;
  markingScheme: string;
  revisionNotes: string;
  scannedPages: string[];
  writtenNotes: string;
  teacherName: string;
  qaSummary: Array<{ prompt: string; answer: string }>;
}

export function LearnLibraryScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { docs: libraryDocs, loading, refetch } = useDocs('library');
  const { docs: schoolDocsList } = useDocs('documents');
  const {
    docs: assignmentDocs,
    loading: loadingAssignments,
    refetch: refetchAssignments,
  } = useDocs('assignments');
  const {
    docs: submissionDocs,
    loading: loadingSubmissions,
    refetch: refetchSubmissions,
  } = useDocs('submissions');
  const {
    docs: ratDocs,
    loading: loadingRats,
    refetch: refetchRats,
  } = useDocs('rats');

  const [sectionTab, setSectionTab] = useState<LibrarySectionTab>('resources');
  const [query, setQuery] = useState('');
  const [selectedSubj, setSelectedSubj] = useState('all');
  const [selectedKind, setSelectedKind] = useState('all');
  const [modeFilter, setModeFilter] = useState<LearnerModeFilter>('all');
  const [readerDoc, setReaderDoc] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [selectedRevision, setSelectedRevision] = useState<RevisionEntry | null>(null);
  const [progressTick, setProgressTick] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [hubNavTab, setHubNavTab] = useState<string>('study');
  const [filterAuthor, setFilterAuthor] = useState<string>('all');

  const userId = profile?.learner_id || profile?.id || profile?.username || 'anon';

  // Learners see ONLY DOS-approved resources shared with learners
  const approvedDocs = useMemo(() => {
    return libraryDocs
      .filter((doc) => isResourceApprovedForLearners(doc.body))
      .sort((a, b) => Number(b.body?.ts ?? 0) - Number(a.body?.ts ?? 0));
  }, [libraryDocs]);

  // [7] Approved school circulars, fee structures, and letters permitted for learners/parents
  const approvedSchoolCirculars = useMemo(() => {
    return schoolDocsList
      .filter((d) => {
        const b = d.body ?? {};
        if (b.approvalStatus !== 'approved') return false;
        const vis = String(b.visibility ?? 'all');
        return vis === 'all' || vis === 'learners';
      })
      .sort((a, b) => Number(b.body?.approvedAt ?? b.body?.ts ?? 0) - Number(a.body?.approvedAt ?? a.body?.ts ?? 0));
  }, [schoolDocsList]);

  // [Revision Library] Aggregate learner submissions (quizzes, written scans) + released RATs
  const revisionEntries = useMemo<RevisionEntry[]>(() => {
    const candidateIds = new Set(
      [profile?.id, profile?.learner_id].filter((v): v is string => Boolean(v))
    );
    const assignmentsById = new Map<string, DocRecord<Record<string, unknown>>>();
    for (const asg of assignmentDocs) {
      const id = asg.path.replace(/^assignments\//, '');
      assignmentsById.set(id, asg);
    }

    const items: RevisionEntry[] = [];

    for (const sub of submissionDocs) {
      const sb = sub.body ?? {};
      const subLid = sb.learnerId ? String(sb.learnerId) : '';
      const subDocLid = sb.learnerDocId ? String(sb.learnerDocId) : '';
      if (!candidateIds.has(subLid) && (!subDocLid || !candidateIds.has(subDocLid))) {
        continue;
      }

      const asgId = String(sb.assignmentId ?? '');
      const parentAsg = assignmentsById.get(asgId);
      const ab = parentAsg?.body ?? {};
      const cfg = normalizeFormConfig(ab.formConfig);

      const isScan = sb.mode === 'scan';
      const kind: RevisionEntry['kind'] = isScan
        ? 'Written Scan'
        : cfg?.isQuiz || ab.isFormQuiz
        ? 'Online Quiz'
        : 'Assignment Form';

      const released = sb.released === true;
      const maxScore = Math.max(
        1,
        Number(sb.maxScore ?? ab.totalMarks ?? 20) || 20
      );
      const rawScore = sb.totalScore;
      const numericScore =
        typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;
      const pct =
        released && numericScore !== null
          ? Math.min(100, Math.round((numericScore / maxScore) * 100))
          : null;

      const submittedAt = String(sb.submittedAt ?? ab.due ?? '');
      const sortMs = submittedAt ? Date.parse(submittedAt) || Number(ab.ts ?? 0) : Number(ab.ts ?? 0);

      const scannedPages = Array.isArray(sb.scannedPages)
        ? (sb.scannedPages as unknown[]).filter(
            (x): x is string => typeof x === 'string' && x.startsWith('data:image/')
          )
        : [];

      const qaSummary: Array<{ prompt: string; answer: string }> = [];
      if (cfg && sb.answers && typeof sb.answers === 'object') {
        const ansObj = sb.answers as Record<string, { value?: string; values?: string[]; fileName?: string }>;
        for (const q of cfg.questions) {
          const a = ansObj[q.id];
          const answerText =
            q.type === 'checkboxes'
              ? (a?.values ?? []).join(', ') || '—'
              : q.type === 'file_upload'
              ? a?.fileName || 'Uploaded file'
              : a?.value || '—';
          qaSummary.push({ prompt: q.prompt, answer: answerText });
        }
      }

      items.push({
        id: sub.path,
        kind,
        title: String(sb.title ?? ab.title ?? 'Assignment'),
        subject: String(sb.subj ?? ab.subj ?? 'General'),
        doneDate: submittedAt ? formatShortDate(submittedAt) : 'Submitted',
        sortMs: Number.isFinite(sortMs) ? sortMs : 0,
        score: released ? numericScore : null,
        maxScore,
        percentage: pct,
        released,
        remark: String(sb.remark ?? ''),
        corrections: String(
          (typeof sb.corrections === 'string' && sb.corrections.trim())
            ? sb.corrections
            : ab.corrections ?? ''
        ),
        markingScheme: String(
          (typeof sb.markingScheme === 'string' && sb.markingScheme.trim())
            ? sb.markingScheme
            : ab.markingScheme ?? ''
        ),
        revisionNotes: String(
          (typeof sb.revisionNotes === 'string' && sb.revisionNotes.trim())
            ? sb.revisionNotes
            : ab.revisionNotes ?? ''
        ),
        scannedPages,
        writtenNotes: String(sb.writtenNotes ?? ''),
        teacherName: formatSubjectRoleLabel(ab.subj, ab.byRoleLabel),
        qaSummary,
      });
    }

    const myGrade = profile?.cgrade;
    for (const rat of ratDocs) {
      const rb = rat.body ?? {};
      if (rb.released !== true) continue;
      if (myGrade && rb.grade && !gradesMatch(String(rb.grade), myGrade)) continue;

      const scoresObj =
        rb.scores && typeof rb.scores === 'object'
          ? (rb.scores as Record<string, { score?: number | string | null; remark?: string }>)
          : {};
      let matchedEntry: { score?: number | string | null; remark?: string } | undefined;
      for (const cid of candidateIds) {
        if (scoresObj[cid]) {
          matchedEntry = scoresObj[cid];
          break;
        }
      }
      // Include released RAT for the learner's class even if they were absent or notes are shared
      const maxScore = Math.max(1, Number(rb.maxScore ?? 100) || 100);
      const rawScore = matchedEntry?.score ?? null;
      const pct =
        typeof rawScore === 'number' && Number.isFinite(rawScore)
          ? Math.min(100, Math.round((rawScore / maxScore) * 100))
          : null;

      const doneRaw = String(rb.date ?? '');
      const sortMs = doneRaw ? Date.parse(doneRaw) || Number(rb.ts ?? 0) : Number(rb.ts ?? 0);

      items.push({
        id: rat.path,
        kind: 'RAT / CAT',
        title: String(rb.title ?? 'Random Assessment Test'),
        subject: String(rb.subj ?? 'General'),
        doneDate: doneRaw ? formatShortDate(doneRaw) : 'Recent',
        sortMs: Number.isFinite(sortMs) ? sortMs : 0,
        score: rawScore,
        maxScore,
        percentage: pct,
        released: true,
        remark: String(matchedEntry?.remark ?? ''),
        corrections: String(rb.corrections ?? ''),
        markingScheme: String(rb.markingScheme ?? ''),
        revisionNotes: String(rb.revisionNotes ?? ''),
        scannedPages: [],
        writtenNotes: '',
        teacherName: formatSubjectRoleLabel(rb.subj, rb.byRoleLabel),
        qaSummary: [],
      });
    }

    return items.sort((a, b) => b.sortMs - a.sortMs);
  }, [assignmentDocs, submissionDocs, ratDocs, profile?.id, profile?.learner_id, profile?.cgrade]);

  const filteredRevisionEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return revisionEntries.filter((entry) => {
      if (selectedSubj !== 'all' && entry.subject.toUpperCase() !== selectedSubj.toUpperCase()) {
        return false;
      }
      if (!q) return true;
      const hay = [
        entry.title,
        entry.subject,
        entry.kind,
        entry.corrections,
        entry.markingScheme,
        entry.revisionNotes,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [revisionEntries, query, selectedSubj]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of approvedDocs) {
      const raw = typeof doc.body?.subj === 'string' ? doc.body.subj.trim() : '';
      if (raw && !map.has(raw.toUpperCase())) {
        map.set(raw.toUpperCase(), formatLabSubjectLabel(raw));
      }
    }
    for (const rev of revisionEntries) {
      const raw = rev.subject.trim();
      if (raw && !map.has(raw.toUpperCase())) {
        map.set(raw.toUpperCase(), formatLabSubjectLabel(raw));
      }
    }
    return Array.from(map.entries())
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [approvedDocs, revisionEntries]);

  const kindOptions = useMemo(() => {
    const set = new Set<string>();
    for (const doc of approvedDocs) {
      const kind = normalizeLabKind(doc.body?.kind, doc.body);
      if (kind) set.add(kind);
    }
    return Array.from(set).sort();
  }, [approvedDocs]);

  const modeCounts = useMemo(() => {
    let course = 0;
    let video = 0;
    let free = 0;
    for (const doc of approvedDocs) {
      const body = doc.body ?? {};
      const m = extractNavigationMode(body);
      if (m === 'course') course += 1;
      else free += 1;
      if (getYouTubeVideoId(body.url)) video += 1;
    }
    return { all: approvedDocs.length, course, video, free };
  }, [approvedDocs]);

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return approvedDocs.filter((doc) => {
      const body = doc.body ?? {};
      const subj = typeof body.subj === 'string' ? body.subj.trim() : '';
      const kind = normalizeLabKind(body.kind, body);
      const navMode = extractNavigationMode(body);
      const hasVideo = Boolean(getYouTubeVideoId(body.url));

      if (selectedSubj !== 'all' && subj.toUpperCase() !== selectedSubj.toUpperCase()) {
        return false;
      }
      if (selectedKind !== 'all' && kind !== selectedKind) return false;
      if (modeFilter === 'course' && navMode !== 'course') return false;
      if (modeFilter === 'free' && navMode !== 'free') return false;
      if (modeFilter === 'video' && !hasVideo) return false;

      if (!q) return true;
      const objectives = extractObjectivesList(body.objectives);
      const haystack = [
        body.title,
        body.desc ?? body.description,
        subj,
        formatLabSubjectLabel(subj),
        kind,
        body.grade,
        formatSubjectRoleLabel(subj, body.byRoleLabel),
        ...objectives,
      ]
        .filter(Boolean)
        .map(String)
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [approvedDocs, query, selectedSubj, selectedKind, modeFilter]);

  const hasFilters =
    Boolean(query.trim()) ||
    selectedSubj !== 'all' ||
    selectedKind !== 'all' ||
    modeFilter !== 'all';

  const resetFilters = () => {
    setQuery('');
    setSelectedSubj('all');
    setSelectedKind('all');
    setModeFilter('all');
  };

  const navTabs = useMemo<LibraryNavTab[]>(
    () => [
      { id: 'study', label: 'Study', icon: BookOpen },
      { id: 'course', label: 'Courses', icon: GraduationCap },
      { id: 'video', label: 'Videos', icon: PlayCircle },
      { id: 'revision', label: 'Revision', icon: BookOpenCheck },
      { id: 'saved', label: 'Saved', icon: Bookmark },
    ],
    []
  );

  const handleNavTabChange = (tabId: string) => {
    setHubNavTab(tabId);
    if (tabId === 'revision') {
      setSectionTab('revision');
      setModeFilter('all');
    } else {
      setSectionTab('resources');
      if (tabId === 'course') setModeFilter('course');
      else if (tabId === 'video') setModeFilter('video');
      else setModeFilter('all');
    }
  };

  const groups = useMemo<LibraryGroupItem[]>(() => {
    const accents = [
      { bg: 'bg-sky-50', text: 'text-sky-600' },
      { bg: 'bg-indigo-50', text: 'text-indigo-600' },
      { bg: 'bg-teal-50', text: 'text-teal-600' },
      { bg: 'bg-cyan-50', text: 'text-cyan-600' },
      { bg: 'bg-rose-50', text: 'text-rose-600' },
      { bg: 'bg-amber-50', text: 'text-amber-600' },
    ];
    const items: LibraryGroupItem[] = [
      {
        id: 'all',
        label: 'All Subjects',
        count: sectionTab === 'revision' ? revisionEntries.length : approvedDocs.length,
        icon: Layers,
        accentBg: 'bg-sky-50',
        accentText: 'text-[#1e40af]',
      },
    ];
    subjectOptions.forEach((subj, idx) => {
      const a = accents[idx % accents.length];
      const count =
        sectionTab === 'revision'
          ? revisionEntries.filter(
              (r) => r.subject.trim().toUpperCase() === subj.code.toUpperCase()
            ).length
          : approvedDocs.filter(
              (d) =>
                String(d.body?.subj ?? '').trim().toUpperCase() === subj.code.toUpperCase()
            ).length;
      items.push({
        id: subj.code,
        label: subj.label,
        count,
        icon: BookOpen,
        accentBg: a.bg,
        accentText: a.text,
      });
    });
    return items;
  }, [subjectOptions, sectionTab, approvedDocs, revisionEntries]);

  const contributors = useMemo<LibraryContributorItem[]>(() => {
    const counts = new Map<string, number>();
    for (const d of approvedDocs) {
      const name = formatSubjectRoleLabel(d.body?.subj, d.body?.byRoleLabel).trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, count]) => ({
        id: name,
        name,
        subtitle: `${count} ${count === 1 ? 'lesson' : 'lessons'}`,
        active: true,
      }));
  }, [approvedDocs]);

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
        label: 'All',
        initials: 'ALL',
        ringClass: 'ring-[#1e40af]',
        bgClass: 'bg-[#1e40af]',
        textClass: 'text-white',
      },
    ];
    subjectOptions.slice(0, 8).forEach((subj, idx) => {
      const p = palette[idx % palette.length];
      items.push({
        id: subj.code,
        label: subj.label,
        initials: subj.code.slice(0, 3).toUpperCase(),
        ringClass: p.ring,
        bgClass: p.bg,
        textClass: p.text,
      });
    });
    return items;
  }, [subjectOptions]);

  const authorFilteredDocs = useMemo(() => {
    if (filterAuthor === 'all') return filteredDocs;
    return filteredDocs.filter((d) => {
      const name = formatSubjectRoleLabel(d.body?.subj, d.body?.byRoleLabel).trim().toLowerCase();
      return name === filterAuthor.toLowerCase();
    });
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
      const title = String(body.title ?? 'Untitled resource');
      const subj = body.subj ? String(body.subj).trim() : '';
      const kind = normalizeLabKind(body.kind, body);
      const gradeLabel = body.grade ? formatGradeLabel(String(body.grade)) : 'All Grades';
      const rawDesc = body.desc ?? body.description;
      const desc = rawDesc ? String(rawDesc).trim() : '';
      const objectives = extractObjectivesList(body.objectives);
      const mode = extractNavigationMode(body);
      const checkpoints = extractCourseCheckpoints(body.checkpoints);
      const revisionQuiz = extractRevisionQuiz(body.revisionQuiz);
      const hasPdf = Boolean(extractPdfDataUrl(body.file));
      const totalPages = hasPdf ? extractTotalPages(body, extractPdfDataUrl(body.file)) : 0;
      const hasYouTube = Boolean(getYouTubeVideoId(body.url));
      const byName = formatSubjectRoleLabel(subj, body.byRoleLabel);

      const progress =
        progressTick >= 0 ? loadLabProgress(activeSchoolId, userId, doc.path) : null;
      const passedCount = progress
        ? checkpoints.filter((cp) => progress.passedCheckpoints.includes(cp.id)).length
        : 0;
      const isCourseDone =
        mode === 'course' && checkpoints.length > 0 && passedCount >= checkpoints.length;

      const ctaLabel =
        mode === 'course' && checkpoints.length > 0
          ? passedCount > 0 && !isCourseDone
            ? 'Continue course'
            : isCourseDone
            ? 'Review course'
            : 'Start course'
          : hasYouTube && !hasPdf
          ? 'Watch video'
          : 'Open & read';

      const gradeTop = gradeLabel === 'All Grades' ? 'ALL' : gradeLabel.split(/\s+/)[0].slice(0, 5).toUpperCase();
      const gradeBottom = gradeLabel === 'All Grades' ? 'CBC' : gradeLabel.split(/\s+/).slice(1).join(' ') || 'READ';

      const metaParts = [
        hasPdf ? `PDF ${totalPages}p` : null,
        hasYouTube ? 'Video lesson' : null,
        mode === 'course' && checkpoints.length > 0
          ? `${passedCount}/${checkpoints.length} done`
          : null,
        mode === 'free' && revisionQuiz ? `${revisionQuiz.questions.length} Qs` : null,
      ].filter(Boolean);

      return {
        id: doc.path,
        title,
        subtitle: [formatLabSubjectLabel(subj), kind, gradeLabel].filter(Boolean).join(' · '),
        description: desc || objectives[0] || 'DOS-approved study resource ready for reading.',
        badgeTop: gradeTop,
        badgeBottom: gradeBottom,
        coverTone: hasYouTube ? 'coral' : tones[idx % tones.length],
        formatLabel: kind,
        authorName: byName,
        authorRole: 'DOS Approved',
        primaryCtaLabel: ctaLabel,
        metaRight: metaParts.join(' · ') || kind,
        pinnedNote:
          objectives[0] ||
          (mode === 'course' && checkpoints.length > 0
            ? `Progress: ${passedCount} of ${checkpoints.length} checkpoints passed.`
            : desc || 'Open to read full content and take study notes.'),
        accessLabel: isCourseDone ? 'Completed' : 'DOS Approved',
        isFeatured: mode === 'course' && !isCourseDone,
        badgeSlot: isCourseDone ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            Done
          </span>
        ) : mode === 'course' && checkpoints.length > 0 ? (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-50 text-[#1e40af]">
            {passedCount}/{checkpoints.length} done
          </span>
        ) : undefined,
      };
    });
  }, [authorFilteredDocs, progressTick, activeSchoolId, userId]);

  const approvedCircularsBanner =
    sectionTab === 'resources' && approvedSchoolCirculars.length > 0 ? (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <p className="text-xs font-extrabold text-emerald-950">
            Approved school documents ({approvedSchoolCirculars.length})
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {approvedSchoolCirculars.map((doc) => {
            const b = doc.body ?? {};
            const docUrl = typeof b.url === 'string' && /^https?:\/\//i.test(b.url) ? b.url : null;
            const sigUrl = typeof b.approvedSignature === 'string' ? b.approvedSignature : null;
            return (
              <div
                key={doc.path}
                className="rounded-xl bg-white border border-emerald-200/80 px-3 py-2.5 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    {String(b.category || 'Circular')}
                  </p>
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {String(b.title ?? 'Official document')}
                  </p>
                  <p className="text-[10px] text-slate-500 truncate">
                    {String(b.approvedByName || 'Administration')} ({String(b.approvedByRole || 'DOS')})
                  </p>
                </div>
                {sigUrl && (
                  <img
                    src={sigUrl}
                    alt="Official signature"
                    className="h-6 w-auto max-w-[60px] object-contain shrink-0"
                  />
                )}
                {docUrl && (
                  <a
                    href={docUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#1e40af] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 hover:bg-[#1e3a8a]"
                  >
                    <span>Open</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      </div>
    ) : undefined;

  const revisionContent =
    sectionTab === 'revision' ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">My Revision Library</h2>
            <p className="text-xs text-slate-500">
              Past quizzes, scanned written assignments &amp; released RATs with marks and corrections.
            </p>
          </div>
          <span className="text-xs font-bold text-[#1e40af] bg-sky-50 px-2.5 py-1 rounded-full">
            {filteredRevisionEntries.length} items
          </span>
        </div>

        {loadingAssignments || loadingSubmissions || loadingRats ? (
          <Skeleton variant="card" count={3} />
        ) : filteredRevisionEntries.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title={
              revisionEntries.length === 0
                ? 'No revision items saved yet'
                : 'No matching revision items'
            }
            description={
              revisionEntries.length === 0
                ? 'Completed quizzes, scanned assignments, and released RATs/CATs with marks and corrections appear here automatically.'
                : 'Try clearing your search or choosing another subject.'
            }
            actionLabel={query || selectedSubj !== 'all' ? 'Reset filters' : undefined}
            onAction={query || selectedSubj !== 'all' ? resetFilters : undefined}
          />
        ) : (
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(270px,100%),1fr))]">
            {filteredRevisionEntries.map((entry) => {
              const cbc = entry.percentage !== null ? markToCbc(entry.percentage) : null;
              const tone = cbc ? levelToPillTone(cbc.level) : 'neutral';
              const hasNotes = Boolean(
                entry.corrections.trim() ||
                  entry.markingScheme.trim() ||
                  entry.revisionNotes.trim()
              );

              return (
                <GlassCard
                  key={entry.id}
                  as="article"
                  padding="md"
                  className="flex flex-col justify-between gap-3 border border-slate-200/80 bg-white"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone="me">{entry.subject}</Pill>
                        <Pill tone="primary">{entry.kind}</Pill>
                      </div>
                      {cbc ? (
                        <Pill tone={tone} className="num">
                          {cbc.level} · {entry.percentage}%
                        </Pill>
                      ) : entry.score === 'A' ? (
                        <Pill tone="ae">Absent</Pill>
                      ) : !entry.released ? (
                        <Pill tone="neutral">Pending mark</Pill>
                      ) : null}
                    </div>

                    <h3 className="text-base font-extrabold text-slate-900 break-words font-[var(--font-head)]">
                      {entry.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{entry.doneDate}</span>
                      </span>
                      {entry.released && typeof entry.score === 'number' && (
                        <span className="inline-flex items-center gap-1 font-extrabold text-slate-900 num">
                          <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          <span>
                            {entry.score} / {entry.maxScore} marks
                          </span>
                        </span>
                      )}
                    </div>

                    {entry.revisionNotes && (
                      <p className="text-xs text-slate-600 line-clamp-2">{entry.revisionNotes}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedRevision(entry)}
                    className={`${
                      hasNotes ? 'bg-[#1e40af] text-white hover:bg-[#1e3a8a]' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                    } min-h-[42px] w-full rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors`}
                  >
                    <BookOpenCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {hasNotes ? 'Open corrections & notes' : 'View score & work'}
                    </span>
                  </button>
                </GlassCard>
              );
            })}
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <M3PullToRefresh
      onRefresh={() =>
        Promise.all([refetch(), refetchAssignments(), refetchSubmissions(), refetchRats()])
      }
    >
      <div className="w-full min-w-0">
        <LibraryHubLayout
          exitTo="/learn"
          exitLabel="Exit Library"
          brandTitle="Study Library"
          brandSubtitle="DOS-Approved CBC"
          brandHomeTo="/learn/library"
          searchQuery={query}
          onSearchChange={setQuery}
          searchPlaceholder={
            sectionTab === 'revision'
              ? 'Search CATs, corrections, notes...'
              : 'Search PDFs, videos, courses...'
          }
          navTabs={navTabs}
          activeNavTab={hubNavTab}
          onNavTabChange={handleNavTabChange}
          groupsTitle="Subjects"
          groups={groups}
          activeGroupId={selectedSubj}
          onGroupChange={setSelectedSubj}
          contributorsTitle="Teachers"
          contributors={contributors}
          activeContributorId={filterAuthor}
          onContributorChange={(id) => setFilterAuthor((prev) => (prev === id ? 'all' : id))}
          highlights={highlights}
          activeHighlightId={selectedSubj}
          onHighlightChange={setSelectedSubj}
          items={cardItems}
          selectedId={selectedCardId}
          onSelectItem={(item) => setSelectedCardId(item.id)}
          onOpenItem={(item) => {
            const doc = docById.get(item.id);
            if (doc) setReaderDoc(doc);
          }}
          loading={loading}
          emptyTitle={
            approvedDocs.length === 0 ? 'No approved resources yet' : 'No matching resources'
          }
          emptyDescription={
            approvedDocs.length === 0
              ? 'Resources posted by teachers appear here once approved by the DOS.'
              : 'Try clearing your search or choosing another filter.'
          }
          currentUserName={profile?.name || profile?.username || 'Learner'}
          currentUserRole="Learner"
          bookmarksStorageKey={`mh_learn_lib_bookmarks_${activeSchoolId ?? 'default'}_${userId}`}
          filterBookmarkedOnly={hubNavTab === 'saved'}
          topBanner={approvedCircularsBanner}
          customCenterContent={revisionContent}
          headerRight={
            <button
              type="button"
              onClick={() => handleNavTabChange(sectionTab === 'revision' ? 'study' : 'revision')}
              className="min-h-[36px] px-3 rounded-lg bg-[#1e40af] text-white text-xs font-bold hover:bg-[#1e3a8a] inline-flex items-center gap-1.5 shrink-0"
            >
              {sectionTab === 'revision' ? (
                <>
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Study ({approvedDocs.length})</span>
                </>
              ) : (
                <>
                  <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Revision ({revisionEntries.length})</span>
                </>
              )}
            </button>
          }
          subHeaderSlot={
            <div className="flex flex-wrap items-center gap-2">
              {sectionTab === 'resources' && (
                <select
                  aria-label="Filter by type"
                  value={selectedKind}
                  onChange={(e) => setSelectedKind(e.target.value)}
                  className="min-h-[36px] !py-1.5 !px-2.5 !rounded-xl !text-xs !bg-slate-50 !border-slate-200 text-slate-700"
                >
                  <option value="all">All types</option>
                  {kindOptions.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
              )}

              {(hasFilters || filterAuthor !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    resetFilters();
                    setFilterAuthor('all');
                    setHubNavTab(sectionTab === 'revision' ? 'revision' : 'study');
                  }}
                  className="min-h-[36px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                >
                  Clear filters
                </button>
              )}

              <span className="ml-auto text-[11px] font-semibold text-slate-500">
                {sectionTab === 'revision'
                  ? `${filteredRevisionEntries.length} revision items`
                  : `${authorFilteredDocs.length} approved · ${modeCounts.course} courses`}
              </span>
            </div>
          }
        />

        {/* Full-Screen In-App Resource Reader */}
        {readerDoc && (
          <LabReaderModal
            doc={readerDoc}
            learnerMode
            onClose={() => setReaderDoc(null)}
            onProgressChange={() => setProgressTick((n) => n + 1)}
          />
        )}

        {/* Revision Library Detail Sheet */}
        <Sheet
          open={Boolean(selectedRevision)}
          onClose={() => setSelectedRevision(null)}
          title={selectedRevision?.title ?? 'Revision pack'}
          subtitle={
            selectedRevision
              ? `${selectedRevision.subject} · ${selectedRevision.kind} · ${selectedRevision.doneDate}`
              : undefined
          }
          maxWidthClass="min-[600px]:max-w-2xl"
        >
          {selectedRevision && (
            <div className="space-y-4">
              {/* Score & Status Summary */}
              <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="mh-label">Marks gotten</p>
                  {selectedRevision.released && typeof selectedRevision.score === 'number' ? (
                    <p className="text-2xl font-extrabold text-[var(--mh-primary)] num">
                      {selectedRevision.score} / {selectedRevision.maxScore}{' '}
                      <span className="text-sm font-bold text-[var(--mh-muted)]">
                        ({selectedRevision.percentage}%)
                      </span>
                    </p>
                  ) : selectedRevision.score === 'A' ? (
                    <p className="text-base font-extrabold text-[var(--mh-ae)]">Marked Absent</p>
                  ) : (
                    <p className="text-sm font-bold text-[var(--mh-muted)]">
                      Submitted · Awaiting teacher release
                    </p>
                  )}
                </div>

                {selectedRevision.percentage !== null && (() => {
                  const cbc = markToCbc(selectedRevision.percentage);
                  return cbc ? (
                    <Pill tone={levelToPillTone(cbc.level)}>
                      CBC {cbc.level} ({cbc.points} pts)
                    </Pill>
                  ) : null;
                })()}
              </GlassCard>

              {selectedRevision.remark && (
                <GlassCard padding="sm" className="space-y-1">
                  <p className="mh-label">Teacher remark</p>
                  <p className="text-sm font-semibold text-[var(--mh-text)] whitespace-pre-line">
                    {selectedRevision.remark}
                  </p>
                </GlassCard>
              )}

              {/* Corrections */}
              <GlassCard padding="sm" className="space-y-1.5">
                <p className="mh-label">Corrections</p>
                <p className="text-sm text-[var(--mh-text)] whitespace-pre-line leading-relaxed">
                  {selectedRevision.corrections.trim() || 'No corrections posted yet for this item.'}
                </p>
              </GlassCard>

              {/* Marking Scheme */}
              <GlassCard padding="sm" className="space-y-1.5">
                <p className="mh-label">Marking scheme</p>
                <p className="text-sm text-[var(--mh-text)] whitespace-pre-line leading-relaxed">
                  {selectedRevision.markingScheme.trim() || 'No marking scheme posted yet for this item.'}
                </p>
              </GlassCard>

              {/* Revision Notes */}
              <GlassCard padding="sm" className="space-y-1.5">
                <p className="mh-label">Revision notes</p>
                <p className="text-sm text-[var(--mh-text)] whitespace-pre-line leading-relaxed">
                  {selectedRevision.revisionNotes.trim() || 'No extra revision notes added yet.'}
                </p>
              </GlassCard>

              {/* Scanned Written Pages */}
              {selectedRevision.scannedPages.length > 0 && (
                <GlassCard padding="sm" className="space-y-2.5">
                  <p className="mh-label">
                    Your scanned submission ({selectedRevision.scannedPages.length} page
                    {selectedRevision.scannedPages.length === 1 ? '' : 's'})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selectedRevision.scannedPages.map((pUrl, pIdx) => (
                      <img
                        key={pIdx}
                        src={pUrl}
                        alt={`Submitted page ${pIdx + 1}`}
                        className="w-full max-h-80 rounded-[12px] border border-[var(--mh-line)] bg-white object-contain"
                      />
                    ))}
                  </div>
                </GlassCard>
              )}

              {selectedRevision.writtenNotes && (
                <GlassCard padding="sm" className="space-y-1">
                  <p className="mh-label">Your written notes</p>
                  <p className="text-sm text-[var(--mh-text)] whitespace-pre-line">
                    {selectedRevision.writtenNotes}
                  </p>
                </GlassCard>
              )}

              {selectedRevision.qaSummary.length > 0 && (
                <GlassCard padding="sm" className="space-y-2">
                  <p className="mh-label">Your quiz responses</p>
                  <div className="space-y-2">
                    {selectedRevision.qaSummary.map((qa, idx) => (
                      <div key={idx} className="rounded-[10px] bg-[var(--mh-bg)]/60 p-2.5 text-xs space-y-1">
                        <p className="font-bold text-[var(--mh-text)]">
                          Q{idx + 1}. {qa.prompt}
                        </p>
                        <p className="text-[var(--mh-muted)]">
                          Answer: <strong className="text-[var(--mh-text)]">{qa.answer}</strong>
                        </p>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}

