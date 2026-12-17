import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Filter,
  GraduationCap,
  ListChecks,
  PlayCircle,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { LabReaderModal } from '../../components/teach/LabReaderModal';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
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
  getSubjectCoverTheme,
  getYouTubeVideoId,
  isResourceApprovedForLearners,
  loadLabProgress,
  normalizeLabKind,
} from '../../lib/libraryHelpers';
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
        teacherName: String(sb.gradedBy ?? ab.byName ?? 'Teacher'),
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
        teacherName: String(rb.ownerName ?? 'Teacher'),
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
        body.byName ?? body.author,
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

  return (
    <M3PullToRefresh
      onRefresh={() =>
        Promise.all([refetch(), refetchAssignments(), refetchSubmissions(), refetchRats()])
      }
    >
      <div className="space-y-4 pb-20">
        {/* Top Switcher: DOS Library Resources vs My Revision Library */}
        <div
          role="tablist"
          aria-label="Library sections"
          className="inline-flex flex-wrap gap-1.5 rounded-[16px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'resources'}
            onClick={() => setSectionTab('resources')}
            className={`min-h-[40px] px-3.5 rounded-[12px] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              sectionTab === 'resources'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)]'
            }`}
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Study Resources ({approvedDocs.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === 'revision'}
            onClick={() => setSectionTab('revision')}
            className={`min-h-[40px] px-3.5 rounded-[12px] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              sectionTab === 'revision'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)]'
            }`}
          >
            <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
            <span>My Revision Library ({revisionEntries.length})</span>
          </button>
        </div>

        {/* Search & Subject Filter (shared across tabs) */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                sectionTab === 'revision'
                  ? 'Search CATs, assignments, corrections, revision notes...'
                  : 'Search PDFs, videos, courses, objectives...'
              }
              aria-label="Search library"
              className="w-full !pl-10 !pr-10 !text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[var(--mh-muted)] absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className={`grid gap-2.5 ${sectionTab === 'resources' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <select
              aria-label="Filter by subject"
              value={selectedSubj}
              onChange={(e) => setSelectedSubj(e.target.value)}
              className="w-full min-w-0 !text-sm"
            >
              <option value="all">All subjects</option>
              {subjectOptions.map((subj) => (
                <option key={subj.code} value={subj.code}>
                  {subj.label}
                </option>
              ))}
            </select>

            {sectionTab === 'resources' && (
              <select
                aria-label="Filter by type"
                value={selectedKind}
                onChange={(e) => setSelectedKind(e.target.value)}
                className="w-full min-w-0 !text-sm"
              >
                <option value="all">All types</option>
                {kindOptions.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* MY REVISION LIBRARY TAB */}
        {sectionTab === 'revision' ? (
          <div className="space-y-4">
            <p className="mh-label">
              Past quizzes, scanned written assignments &amp; RATs stored with marks, corrections, marking schemes &amp; revision notes
            </p>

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
                      className="flex flex-col justify-between gap-3"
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

                        <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words font-[var(--font-head)]">
                          {entry.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[var(--mh-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{entry.doneDate}</span>
                          </span>
                          {entry.released && typeof entry.score === 'number' && (
                            <span className="inline-flex items-center gap-1 font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
                              <ClipboardCheck className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                              <span>
                                {entry.score} / {entry.maxScore} marks
                              </span>
                            </span>
                          )}
                        </div>

                        {entry.revisionNotes && (
                          <p className="text-xs text-[var(--mh-muted)] line-clamp-2">
                            {entry.revisionNotes}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedRevision(entry)}
                        className={`${
                          hasNotes ? 'btn-primary' : 'btn-tonal'
                        } !min-h-[44px] w-full text-xs inline-flex items-center justify-center gap-1.5`}
                      >
                        <BookOpenCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {hasNotes
                            ? 'Open corrections & notes'
                            : 'View score & work'}
                        </span>
                      </button>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <>
            <p className="mh-label">
              DOS-approved PDFs, video lessons, courses &amp; revision notes
            </p>

            {/* Mode Filter Chips */}
            {approvedDocs.length > 0 && (
              <div
                role="group"
                aria-label="Filter library by format"
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
              >
                <Chip
                  selected={modeFilter === 'all'}
                  onClick={() => setModeFilter('all')}
                  count={modeCounts.all}
                >
                  All
                </Chip>
                <Chip
                  selected={modeFilter === 'course'}
                  onClick={() => setModeFilter('course')}
                  count={modeCounts.course}
                >
                  Courses
                </Chip>
                <Chip
                  selected={modeFilter === 'video'}
                  onClick={() => setModeFilter('video')}
                  count={modeCounts.video}
                >
                  Videos
                </Chip>
                <Chip
                  selected={modeFilter === 'free'}
                  onClick={() => setModeFilter('free')}
                  count={modeCounts.free}
                >
                  Free reading
                </Chip>
              </div>
            )}

            {/* Summary Strip */}
            {!loading && approvedDocs.length > 0 && (
              <StatGrid>
                <StatTile
                  icon={BookOpen}
                  label="Approved"
                  value={approvedDocs.length}
                />
                <StatTile
                  icon={Filter}
                  label="Showing"
                  value={filteredDocs.length}
                  gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
                />
              </StatGrid>
            )}

            {loading ? (
              <Skeleton variant="card" count={3} />
            ) : filteredDocs.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title={
                  approvedDocs.length === 0
                    ? 'No approved resources yet'
                    : 'No matching resources'
                }
                description={
                  approvedDocs.length === 0
                    ? 'Resources posted by teachers appear here once approved by the DOS.'
                    : 'Try clearing your search or choosing another filter.'
                }
                actionLabel={hasFilters ? 'Reset filters' : undefined}
                onAction={hasFilters ? resetFilters : undefined}
              />
            ) : (
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
                {filteredDocs.map((doc) => {
                  const body = doc.body ?? {};
                  const title = String(body.title ?? 'Untitled resource');
                  const subj = body.subj ? String(body.subj).trim() : '';
                  const kind = normalizeLabKind(body.kind, body);
                  const gradeLabel = body.grade ? formatGradeLabel(String(body.grade)) : '';
                  const rawDesc = body.desc ?? body.description;
                  const desc = rawDesc ? String(rawDesc).trim() : '';
                  const objectives = extractObjectivesList(body.objectives);
                  const mode = extractNavigationMode(body);
                  const checkpoints = extractCourseCheckpoints(body.checkpoints);
                  const revisionQuiz = extractRevisionQuiz(body.revisionQuiz);
                  const hasPdf = Boolean(extractPdfDataUrl(body.file));
                  const totalPages = hasPdf
                    ? extractTotalPages(body, extractPdfDataUrl(body.file))
                    : 0;
                  const hasYouTube = Boolean(getYouTubeVideoId(body.url));
                  const theme = getSubjectCoverTheme(subj);

                  const progress =
                    progressTick >= 0
                      ? loadLabProgress(activeSchoolId, userId, doc.path)
                      : null;
                  const passedCount = progress
                    ? checkpoints.filter((cp) => progress.passedCheckpoints.includes(cp.id)).length
                    : 0;
                  const isCourseDone =
                    mode === 'course' &&
                    checkpoints.length > 0 &&
                    passedCount >= checkpoints.length;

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

                  return (
                    <GlassCard
                      key={doc.path}
                      as="article"
                      padding="none"
                      className="overflow-hidden flex flex-col justify-between"
                    >
                      <div className="min-w-0">
                        <div className={`${theme.stripClass} p-4 text-white flex items-center justify-between gap-3`}>
                          <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                            <span className="inline-block text-[11px] font-extrabold uppercase tracking-[0.04em] bg-white/20 px-2.5 py-0.5 rounded-full">
                              {subj || kind || 'Resource'}
                            </span>
                            {gradeLabel && (
                              <span className="inline-block text-[11px] font-extrabold bg-black/20 px-2.5 py-0.5 rounded-full num">
                                {gradeLabel}
                              </span>
                            )}
                          </div>
                          <span className="h-10 w-10 rounded-[12px] bg-white/20 inline-flex items-center justify-center shrink-0">
                            {hasYouTube ? (
                              <PlayCircle className="h-5 w-5 text-white" aria-hidden="true" />
                            ) : mode === 'course' ? (
                              <GraduationCap className="h-5 w-5 text-white" aria-hidden="true" />
                            ) : (
                              <BookOpen className="h-5 w-5 text-white" aria-hidden="true" />
                            )}
                          </span>
                        </div>

                        <div className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="neutral">{kind}</Pill>
                            {mode === 'course' && checkpoints.length > 0 ? (
                              <Pill tone={isCourseDone ? 'ee' : 'primary'}>
                                {isCourseDone
                                  ? 'Course completed'
                                  : `Course · ${passedCount}/${checkpoints.length} checkpoints`}
                              </Pill>
                            ) : (
                              revisionQuiz && (
                                <Pill tone="gold">
                                  Optional revision · {revisionQuiz.questions.length} Qs
                                </Pill>
                              )
                            )}
                          </div>

                          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-2 break-words font-[var(--font-head)]">
                            {title}
                          </h3>

                          {desc && (
                            <p className="text-sm font-semibold text-[var(--mh-muted)] line-clamp-2 break-words">
                              {desc}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-bold text-[var(--mh-muted)]">
                            {hasPdf && (
                              <span className="inline-flex items-center gap-1 num">
                                <FileText className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                                <span>In-app PDF ({totalPages}p)</span>
                              </span>
                            )}
                            {hasYouTube && (
                              <span className="inline-flex items-center gap-1">
                                <PlayCircle className="h-3.5 w-3.5 text-[var(--mh-be)]" aria-hidden="true" />
                                <span>YouTube lesson</span>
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
                                <span>Checkpoints: Pg {checkpoints.map((c) => c.afterPage).join(', ')}</span>
                              </span>
                            )}
                          </div>

                          {mode === 'course' && checkpoints.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              <div className="h-1.5 rounded-full bg-[var(--mh-bg-2)] dark:bg-[#10182e] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-[#1b5cff] to-[#0b6e47] transition-all"
                                  style={{
                                    width: `${Math.round((passedCount / checkpoints.length) * 100)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="px-4 pb-4 pt-2 border-t border-[var(--mh-line)]">
                        <button
                          type="button"
                          onClick={() => setReaderDoc(doc)}
                          className={`${
                            mode === 'course' || hasYouTube ? 'btn-primary' : 'btn-tonal'
                          } !min-h-[48px] w-full !px-4 inline-flex items-center justify-center gap-2`}
                        >
                          {isCourseDone ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : hasYouTube && !hasPdf ? (
                            <PlayCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : mode === 'free' && revisionQuiz ? (
                            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : (
                            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          <span>{ctaLabel}</span>
                        </button>
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}

            {/* [7] DOS/Admin Approved & Signed School Circulars / Documents */}
            {approvedSchoolCirculars.length > 0 && (
              <section className="space-y-3 pt-2">
                <div className="flex items-center gap-2 px-1">
                  <ShieldCheck className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                  <h3 className="mh-label">Approved school documents ({approvedSchoolCirculars.length})</h3>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {approvedSchoolCirculars.map((doc) => {
                    const b = doc.body ?? {};
                    const docUrl = typeof b.url === 'string' && /^https?:\/\//i.test(b.url) ? b.url : null;
                    const sigUrl = typeof b.approvedSignature === 'string' ? b.approvedSignature : null;
                    return (
                      <GlassCard key={doc.path} padding="md" className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <Pill tone="ee">{String(b.category || 'Circular')}</Pill>
                            <h4 className="mt-1.5 text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                              {String(b.title ?? 'Official document')}
                            </h4>
                          </div>
                          {docUrl && (
                            <a
                              href={docUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-primary !min-h-[42px] !px-3.5 !text-xs inline-flex items-center gap-1 shrink-0"
                            >
                              <span>Open</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                        {typeof b.desc === 'string' && b.desc.trim() && (
                          <p className="text-xs text-[var(--mh-muted)]">{b.desc}</p>
                        )}
                        <div className="rounded-[12px] bg-[var(--mh-ee-bg)]/60 border border-[var(--mh-ee)]/20 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[var(--mh-ee)] truncate">
                            Approved · {String(b.approvedByName || 'Administration')} ({String(b.approvedByRole || 'DOS / Admin')})
                          </span>
                          {sigUrl && (
                            <img
                              src={sigUrl}
                              alt="Official signature stamp"
                              className="h-7 w-auto max-w-[85px] object-contain bg-white rounded px-1"
                            />
                          )}
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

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

