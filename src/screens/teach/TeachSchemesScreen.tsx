import './teachPrint.css';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BookMarked,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  Fab,
  GlassCard,
  PaginationBar,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
  useResponsivePageSize,
} from '../../components/ui';
import { CurriculumLibraryModal } from '../../components/teach/CurriculumLibraryModal';
import {
  curriculumDocPath,
  generateKicdSchemeRows,
  getLessonsPerWeekForSubject,
  isPracticalSubject,
  missingCurriculumMessage,
  type CurriculumDesignDoc,
} from '../../lib/kicdCurriculum';
import { resolveSchemeDesignForGeneration } from '../../lib/curriculumApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc, subscribeCollection } from '../../lib/docs';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { formatShortDate } from '../../lib/learnHelpers';
import {
  generateSchemeBody,
  getDefaultLessonsPerWeek,
  getDefaultReferenceBooks,
  getReferenceBookChoices,
  getSubjectDisplayName,
  getSubjectOptionsForScheme,
  isSameSchemeKey,
  parseSchemeTimestamp,
  sortSpecialByDate,
  type SchemeBook,
  type SchemeLibRef,
  type SchemeSpecialItem,
  type SchemeSummary,
  type TermCalendarInput,
} from '../../lib/schemes';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { fetchAllRows, supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  gradesMatch,
  isDosOrHeadTeacher,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;
const DEFAULT_GRADES = [
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
] as const;

interface RawSchemeSummaryRow {
  path: string;
  updated_at?: string | null;
  owner?: string | null;
  ownerName?: string | null;
  grade?: string | null;
  subj?: string | null;
  subjName?: string | null;
  term?: string | null;
  year?: string | null;
  weeks?: unknown;
  lpw?: unknown;
  rev?: unknown;
  half?: unknown;
  status?: string | null;
  dosApprovedName?: string | null;
  rowCount?: unknown;
  planCount?: unknown;
  noBook?: unknown;
  books?: unknown;
  libRefs?: unknown;
  special?: unknown;
  created?: unknown;
  updated?: unknown;
}

interface BatchTarget {
  key: string;
  grade: string;
  subj: string;
  subjName: string;
}

function renderBookLabel(book: string | SchemeBook): string {
  if (typeof book === 'string') return book;
  return [book.title, book.author, book.publisher].filter(Boolean).join(' · ');
}

function renderLibRefLabel(ref: string | SchemeLibRef): string {
  if (typeof ref === 'string') return ref;
  return ref.title || ref.path;
}

function toSchemeSummary(row: RawSchemeSummaryRow): SchemeSummary {
  const subj = row.subj ? String(row.subj) : '';
  const subjName = row.subjName ? String(row.subjName) : getSubjectDisplayName(subj);
  const rawRowCount = row.rowCount !== null && row.rowCount !== undefined ? Number(row.rowCount) : null;
  const rawPlanCount = row.planCount !== null && row.planCount !== undefined ? Number(row.planCount) : null;

  return {
    path: row.path,
    updated_at: row.updated_at ?? null,
    owner: row.owner ? String(row.owner) : '',
    ownerName: row.ownerName ? String(row.ownerName) : '',
    grade: row.grade ? String(row.grade) : '',
    subj,
    subjName,
    term: row.term ? String(row.term) : '',
    year: row.year ? String(row.year) : '',
    weeks: Number(row.weeks ?? 0),
    lpw: Number(row.lpw ?? 0),
    rev: Number(row.rev ?? 0),
    half: Number(row.half ?? 0),
    status: row.status === 'approved' ? 'approved' : 'draft',
    dosApprovedName: row.dosApprovedName ? String(row.dosApprovedName) : null,
    rowCount: rawRowCount !== null && Number.isFinite(rawRowCount) ? rawRowCount : null,
    planCount: rawPlanCount !== null && Number.isFinite(rawPlanCount) ? rawPlanCount : null,
    books: Array.isArray(row.books) ? (row.books as Array<string | SchemeBook>) : [],
    noBook: row.noBook === true || String(row.noBook) === 'true',
    libRefs: Array.isArray(row.libRefs) ? (row.libRefs as Array<string | SchemeLibRef>) : [],
    special: Array.isArray(row.special)
      ? sortSpecialByDate(row.special as SchemeSpecialItem[])
      : [],
    created: parseSchemeTimestamp(row.created) || parseSchemeTimestamp(row.updated_at),
    updated: parseSchemeTimestamp(row.updated) || parseSchemeTimestamp(row.updated_at),
  };
}

function SchemeCard({
  item,
  currentUserId,
  showOwner,
  onOpen,
  onRequestDelete,
}: {
  item: SchemeSummary;
  currentUserId: string;
  showOwner: boolean;
  onOpen: (path: string) => void;
  onRequestDelete: (item: SchemeSummary) => void;
}) {
  // Reference books section collapsed by default
  const [booksOpen, setBooksOpen] = useState(false);

  const isOwner = item.owner === currentUserId;
  const gradeLabel = item.grade ? formatGradeLabel(item.grade) : '';
  const createdLabel = item.created ? formatShortDate(item.created) : null;
  const estimatedLessons =
    item.rowCount !== null
      ? item.rowCount
      : item.weeks > 0 && item.lpw > 0
      ? item.weeks * item.lpw
      : null;

  const metaParts = [
    gradeLabel,
    `${item.term} ${item.year}`.trim(),
    item.weeks > 0 ? `${item.weeks} weeks` : null,
    item.lpw > 0 ? `${item.lpw} lessons/wk` : null,
    estimatedLessons !== null ? `${estimatedLessons} lessons` : null,
    item.planCount && item.planCount > 0
      ? `${item.planCount} ${item.planCount === 1 ? 'plan' : 'plans'}`
      : null,
    item.half > 0 ? `Half-term Wk ${item.half}` : null,
    item.rev > 0 ? `${item.rev} rev/exam wk` : null,
    showOwner && item.ownerName ? `By ${item.ownerName}` : null,
    createdLabel ? `Created ${createdLabel}` : null,
  ].filter(Boolean);

  return (
      <GlassCard as="article" padding="md" className="sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Pill
                tone={item.status === 'approved' ? 'ee' : 'neutral'}
                className="inline-flex items-center gap-1"
              >
                {item.status === 'approved' && <ShieldCheck className="h-3 w-3" aria-hidden="true" />}
                <span>
                  {item.status === 'approved'
                    ? item.dosApprovedName
                      ? `DOS approved (${item.dosApprovedName})`
                      : 'DOS approved'
                    : 'Draft'}
                </span>
              </Pill>

              <p className="text-xs font-semibold text-[var(--mh-muted)] num break-words">
                {metaParts.join(' · ')}
              </p>
            </div>

            <h3
              style={{ fontFamily: 'var(--font-head)' }}
              className="text-base sm:text-lg font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words"
            >
              <button
                type="button"
                onClick={() => onOpen(item.path)}
                className="min-h-[48px] text-left flex items-center"
              >
                {item.subjName}
                {item.subj && item.subjName.toUpperCase() !== item.subj.toUpperCase()
                  ? ` (${item.subj})`
                  : ''}
              </button>
            </h3>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={() => onRequestDelete(item)}
              aria-label={`Delete scheme for ${gradeLabel} ${item.subjName}`}
              className="min-h-[46px] min-w-[46px] shrink-0 flex items-center justify-center rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {item.special.length > 0 && (
          <p className="text-xs font-semibold text-[var(--mh-muted)] num">
            Term dates:{' '}
            {item.special
              .map((s) => `${formatShortDate(s.from)} ${s.label} (Wk ${s.w})`)
              .join(' · ')}
          </p>
        )}

        <div className="border-t border-[var(--mh-line)] pt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={booksOpen}
              onClick={() => setBooksOpen((prev) => !prev)}
              className="btn-tonal !px-3.5 text-xs"
            >
              {booksOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                Reference books (
                {item.noBook && item.books.length === 0 ? 'None' : item.books.length}
                {item.libRefs.length > 0 ? ` + ${item.libRefs.length} library` : ''})
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpen(item.path)}
              className="btn-primary !min-h-[46px] !px-4 !rounded-[14px] !text-xs"
            >
              {isOwner ? (
                <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{isOwner ? 'Open scheme' : 'View & review'}</span>
            </button>
          </div>

          {booksOpen && (
            <div className="pt-1 pl-1 space-y-2">
              {item.noBook && item.books.length === 0 ? (
                <p className="text-xs text-[var(--mh-muted)]">
                  Marked as “I don’t have a reference book”.
                </p>
              ) : item.books.length === 0 ? (
                <p className="text-xs text-[var(--mh-muted)]">
                  No reference books listed.
                </p>
              ) : (
                <ul className="list-disc list-inside space-y-1 text-xs font-semibold text-[var(--mh-text)]">
                  {item.books.map((book, idx) => (
                    <li key={idx} className="break-words">
                      {renderBookLabel(book)}
                    </li>
                  ))}
                </ul>
              )}

              {item.libRefs.length > 0 && (
                <div className="text-xs text-[var(--mh-muted)]">
                  <span className="font-bold text-[var(--mh-text)]">Library resources: </span>
                  {item.libRefs.map(renderLibRefLabel).join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>
      </GlassCard>
  );
}

export function TeachSchemesScreen() {
  const navigate = useNavigate();
  const { profile, activeSchoolId, schoolsLoading } = useAuth();
  const { showError, showSuccess } = useToast();

  const { docs: schoolDocs } = useDocs('school');
  const { docs: examDocs } = useDocs('exams');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: markDocs } = useDocs('marks');
  const { docs: libraryDocs } = useDocs('library');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const headTeacher = isHeadTeacher(profile);
  const canViewAll = useMemo(
    () => isDosOrHeadTeacher(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);
  const currentYear = String(new Date().getFullYear());

  // Lightweight fetch for schemes list: only path, body->created, and summary fields (NEVER rows or plans)
  const { docs: rawCurriculumDocs } = useDocs<Record<string, unknown>>('curriculum');
  const curriculumDocs = useMemo(
    () => rawCurriculumDocs.map((d) => ({ ...d, body: d.body as unknown as CurriculumDesignDoc })),
    [rawCurriculumDocs]
  );
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const pageSize = useResponsivePageSize(10, 20);
  const [schemePage, setSchemePage] = useState(1);
  const [schemes, setSchemes] = useState<SchemeSummary[]>([]);
  const [loadingSchemes, setLoadingSchemes] = useState(true);
  const [schemesError, setSchemesError] = useState<string | null>(null);

  const fetchSchemeSummaries = useCallback(async () => {
    if (!activeSchoolId) {
      setSchemes([]);
      setLoadingSchemes(schoolsLoading);
      setSchemesError(null);
      return;
    }

    setLoadingSchemes(true);
    setSchemesError(null);
    try {
      const rawRows = await fetchAllRows<RawSchemeSummaryRow>((from, to) =>
        supabase
          .from('docs')
          .select(
            'path, updated_at, owner:body->>owner, ownerName:body->>ownerName, grade:body->>grade, subj:body->>subj, subjName:body->>subjName, term:body->>term, year:body->>year, weeks:body->>weeks, lpw:body->>lpw, rev:body->>rev, half:body->>half, status:body->>status, dosApprovedName:body->>dosApprovedName, rowCount:body->>rowCount, planCount:body->>planCount, noBook:body->>noBook, books:body->books, libRefs:body->libRefs, special:body->special, created:body->created, updated:body->updated'
          )
          .eq('school', activeSchoolId)
          .eq('coll', 'schemes')
          .range(from, to)
      );

      const mapped = rawRows.map(toSchemeSummary);
      // Sort NEWEST FIRST by body.created
      mapped.sort((a, b) => b.created - a.created);
      setSchemes(mapped);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      const msg = formatServerError(err);
      setSchemesError(msg);
      showError(err);
    } finally {
      setLoadingSchemes(false);
    }
  }, [activeSchoolId, schoolsLoading, showError]);

  useEffect(() => {
    void fetchSchemeSummaries();
  }, [fetchSchemeSummaries]);

  useEffect(() => {
    return subscribeCollection('schemes', () => {
      void fetchSchemeSummaries();
    });
  }, [fetchSchemeSummaries]);

  const calRoot = useMemo(() => {
    const raw = settingsDoc?.body?.cal;
    return raw && typeof raw === 'object'
      ? (raw as Record<string, Record<string, TermCalendarInput>>)
      : {};
  }, [settingsDoc]);

  const yearOptions = useMemo(() => {
    const set = new Set<string>([
      String(Number(currentYear) - 1),
      currentYear,
      String(Number(currentYear) + 1),
      ...Object.keys(calRoot),
    ]);
    return Array.from(set).sort();
  }, [calRoot, currentYear]);

  // Grade options for generating a single subject:
  // Teachers see ONLY their allocated grades; Head teacher sees all grades.
  const gradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };

    if (!headTeacher) {
      assignEntries.forEach((e) => {
        if (e.subjects.length > 0) add(e.grade);
      });
      return sortGrades(Array.from(map.values()));
    }

    assignEntries.forEach((e) => add(e.grade));
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        add(String(doc.body.grade));
      }
    }
    DEFAULT_GRADES.forEach(add);
    return sortGrades(Array.from(map.values()));
  }, [assignEntries, headTeacher, learnerDocs]);

  // Filter schemes: owner sees own; head teacher & DOS view all. Sorted NEWEST FIRST by body.created.
  const visibleSchemes = useMemo(() => {
    if (!profile) return [];
    return schemes
      .filter((item) => (canViewAll ? true : item.owner === profile.id))
      .sort((a, b) => b.created - a.created);
  }, [schemes, profile, canViewAll]);

  const [filterGrade, setFilterGrade] = useState<string>('all');
  const filteredSchemes = useMemo(() => {
    if (filterGrade === 'all') return visibleSchemes;
    return visibleSchemes.filter((item) => gradesMatch(item.grade, filterGrade));
  }, [visibleSchemes, filterGrade]);

  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchemeSummary | null>(null);

  // ==================== SINGLE SUBJECT GENERATE MODAL ====================
  const [singleOpen, setSingleOpen] = useState(false);
  const [grade, setGrade] = useState('');
  const [subj, setSubj] = useState('');
  const [customSubj, setCustomSubj] = useState('');
  const [term, setTerm] = useState<string>('Term 1');
  const [year, setYear] = useState<string>(currentYear);
  const [lpw, setLpw] = useState<number>(5);
  const [weeksFallback, setWeeksFallback] = useState<number>(12);

  // Collapsed Reference books state
  const [modalBooksOpen, setModalBooksOpen] = useState(false);
  const [selectedBooks, setSelectedBooks] = useState<string[]>([]);
  const [noBook, setNoBook] = useState(false);
  const [otherBook, setOtherBook] = useState('');
  const [selectedLibPaths, setSelectedLibPaths] = useState<string[]>([]);

  // Replace existing prompt ("Replace the existing scheme? Yes / Keep")
  const [replacePromptTarget, setReplacePromptTarget] = useState<SchemeSummary | null>(null);
  const [generating, setGenerating] = useState(false);

  const subjectOptionsForSelectedGrade = useMemo(() => {
    if (!grade) return [];
    const assigned = assignEntries.find((e) => gradesMatch(e.grade, grade))?.subjects ?? [];
    return getSubjectOptionsForScheme(grade, assigned, markDocs, !headTeacher);
  }, [grade, assignEntries, markDocs, headTeacher]);

  const effectiveSubj = useMemo(
    () => (subj === '__custom__' ? customSubj.trim().toUpperCase() : subj),
    [subj, customSubj]
  );

  const availableBookChoices = useMemo(() => {
    if (!grade || !effectiveSubj) return [];
    return getReferenceBookChoices(grade, effectiveSubj);
  }, [grade, effectiveSubj]);

  const sortedLibraryChoices = useMemo(() => {
    return [...libraryDocs].sort((a, b) => {
      const aMatch =
        gradesMatch(String(a.body?.grade ?? ''), grade) &&
        String(a.body?.subj ?? '').toUpperCase() === effectiveSubj.toUpperCase();
      const bMatch =
        gradesMatch(String(b.body?.grade ?? ''), grade) &&
        String(b.body?.subj ?? '').toUpperCase() === effectiveSubj.toUpperCase();
      if (aMatch && !bMatch) return -1;
      if (!aMatch && bMatch) return 1;
      return String(a.body?.title ?? '').localeCompare(String(b.body?.title ?? ''));
    });
  }, [libraryDocs, grade, effectiveSubj]);

  useEffect(() => {
    if (!singleOpen || !effectiveSubj) return;
    setLpw(getDefaultLessonsPerWeek(effectiveSubj));
    if (!noBook) {
      setSelectedBooks(getDefaultReferenceBooks(grade, effectiveSubj));
    }
    setReplacePromptTarget(null);
  }, [grade, effectiveSubj, singleOpen, noBook]);

  const selectedTermCal = useMemo(() => calRoot[year]?.[term] ?? null, [calRoot, year, term]);

  const existingSingleMatch = useMemo(() => {
    if (!profile || !grade || !effectiveSubj) return null;
    return (
      schemes.find(
        (item) =>
          item.owner === profile.id &&
          isSameSchemeKey(
            {
              grade: item.grade,
              subj: item.subj,
              term: item.term,
              year: item.year,
            },
            grade,
            effectiveSubj,
            term,
            year
          )
      ) ?? null
    );
  }, [schemes, profile, grade, effectiveSubj, term, year]);

  const openSingleModal = () => {
    const initialGrade = gradeOptions[0] ?? '';
    const assigned =
      assignEntries.find((e) => gradesMatch(e.grade, initialGrade))?.subjects ?? [];
    const subs = initialGrade
      ? getSubjectOptionsForScheme(initialGrade, assigned, markDocs, !headTeacher)
      : [];
    const initialSubj = subs[0] ?? (headTeacher ? 'MAT' : '');

    setGrade(initialGrade);
    setSubj(subs.length > 0 ? initialSubj : headTeacher ? '__custom__' : '');
    setCustomSubj(subs.length === 0 && headTeacher ? 'MAT' : '');
    setTerm('Term 1');
    setYear(currentYear);
    setLpw(initialSubj ? getDefaultLessonsPerWeek(initialSubj) : 5);
    setWeeksFallback(12);
    setNoBook(false);
    setOtherBook('');
    setSelectedBooks(
      initialGrade && initialSubj ? getDefaultReferenceBooks(initialGrade, initialSubj) : []
    );
    setSelectedLibPaths([]);
    setModalBooksOpen(false); // Always collapsed initially
    setReplacePromptTarget(null);
    setSingleOpen(true);
  };

  const handleSingleGradeChange = (nextGrade: string) => {
    setGrade(nextGrade);
    const assigned =
      assignEntries.find((e) => gradesMatch(e.grade, nextGrade))?.subjects ?? [];
    const subs = getSubjectOptionsForScheme(nextGrade, assigned, markDocs, !headTeacher);
    if (subs.length > 0) {
      if (!subs.includes(subj)) setSubj(subs[0]);
    } else {
      setSubj(headTeacher ? '__custom__' : '');
    }
    setReplacePromptTarget(null);
  };

  const executeSingleGenerate = async (existingToDelete: SchemeSummary | null) => {
    if (!profile || !activeSchoolId) return;
    setGenerating(true);
    try {
      if (existingToDelete) {
        const { error: delErr } = await supabase
          .from('docs')
          .delete()
          .eq('school', activeSchoolId)
          .eq('path', existingToDelete.path);
        if (delErr) throw delErr;
      }

      const booksList = noBook
        ? []
        : Array.from(
            new Set([
              ...selectedBooks.map((b) => b.trim()).filter(Boolean),
              ...(otherBook.trim() ? [otherBook.trim()] : []),
            ])
          );

      const libRefs: SchemeLibRef[] = libraryDocs
        .filter((ld) => selectedLibPaths.includes(ld.path))
        .map((ld) => ({
          path: ld.path,
          title: String(ld.body?.title ?? ld.path),
          kind: ld.body?.kind ? String(ld.body.kind) : undefined,
          url: ld.body?.url ? String(ld.body.url) : undefined,
          grade: ld.body?.grade ? String(ld.body.grade) : undefined,
          subj: ld.body?.subj ? String(ld.body.subj) : undefined,
        }));

      const subjLabel = getSubjectDisplayName(effectiveSubj);
      const expectedPath = curriculumDocPath(grade, subjLabel);
      let loadedDesign =
        curriculumDocs.find((d) => d.path === expectedPath)?.body ??
        curriculumDocs.find(
          (d) =>
            gradesMatch(`Grade ${d.body.grade}`, grade) &&
            d.body.learningArea.trim().toLowerCase() === subjLabel.trim().toLowerCase()
        )?.body;

      let effectiveOverrideLpw: number | null = null;
      if (!loadedDesign || !loadedDesign.subStrands?.length) {
        const resolved = await resolveSchemeDesignForGeneration(grade, subjLabel, activeSchoolId);
        if (resolved.design) {
          loadedDesign = resolved.design;
          effectiveOverrideLpw = resolved.effectiveArea?.lessonsPerWeek ?? null;
        }
      }

      if (!loadedDesign || !loadedDesign.subStrands?.length) {
        showError(missingCurriculumMessage(grade, subjLabel));
        setGenerating(false);
        return;
      }

      const allocCheck = getLessonsPerWeekForSubject(
        grade,
        subjLabel,
        (settingsDoc?.body ?? null) as Record<string, unknown> | null
      );
      if (allocCheck.error && effectiveOverrideLpw === null) {
        showError(allocCheck.error);
        setGenerating(false);
        return;
      }

      const effectiveLpw = effectiveOverrideLpw ?? allocCheck.lessonsPerWeek ?? lpw;
      const calcWeeks = (() => {
        if (selectedTermCal?.open && selectedTermCal?.close) {
          const ms = Date.parse(selectedTermCal.close) - Date.parse(selectedTermCal.open);
          if (Number.isFinite(ms) && ms > 0) {
            return Math.max(1, Math.round(ms / (7 * 24 * 60 * 60 * 1000)));
          }
        }
        return Number(weeksFallback) || 12;
      })();
      const totalTermWeeks = calcWeeks;
      const kicdGen = generateKicdSchemeRows({
        design: loadedDesign,
        grade,
        learningArea: subjLabel,
        lessonsPerWeek: effectiveLpw,
        totalWeeks: totalTermWeeks,
        mergePracticalDoubles: isPracticalSubject(subjLabel, effectiveSubj),
      });
      if (kicdGen.error) {
        showError(kicdGen.error);
        setGenerating(false);
        return;
      }

      const generated = generateSchemeBody({
        owner: profile.id,
        ownerName: profile.name || profile.username,
        grade,
        subj: effectiveSubj,
        term,
        year,
        lpw: effectiveLpw,
        weeksFallback: totalTermWeeks,
        books: booksList,
        noBook,
        libRefs,
        termCalendar: selectedTermCal,
        examDocs,
      });

      generated.rows = kicdGen.rows.map((kr) => ({
        w: kr.week,
        l: kr.lesson,
        strand: kr.strand,
        sub: kr.subStrand,
        outcome: kr.outcomes,
        ex: kr.learningExperiences,
        kiq: kr.keyInquiryQuestions,
        resources: kr.learningResources,
        assess: kr.assessmentMethods,
        reflection: '',
        lessonSpan: kr.lessonSpan,
        rowKind: kr.rowKind,
      }));
      (generated as unknown as Record<string, unknown>).rowCount = generated.rows.length;
      (generated as unknown as Record<string, unknown>).coverage = {
        covered: kicdGen.coveredSubStrands,
        total: kicdGen.totalSubStrands,
        uncovered: kicdGen.uncoveredSubStrands,
      };
      (generated as unknown as Record<string, unknown>).warnings = kicdGen.warnings;

      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      const id = `sch_${uid}`;
      const newPath = `schemes/${id}`;
      await saveDoc(newPath, generated as unknown as Record<string, unknown>);

      showSuccess(
        existingToDelete
          ? `Existing scheme replaced (${kicdGen.coveredSubStrands} of ${kicdGen.totalSubStrands} sub-strands covered).`
          : `Scheme generated (${kicdGen.coveredSubStrands} of ${kicdGen.totalSubStrands} sub-strands covered).`
      );
      setSingleOpen(false);
      setReplacePromptTarget(null);
      await fetchSchemeSummaries();
      navigate(`/teach/schemes/${encodeURIComponent(id)}`);
    } catch (err) {
      showError(err);
    } finally {
      setGenerating(false);
    }
  };

  const handleSingleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!grade) {
      showError('Select a grade.');
      return;
    }
    if (!effectiveSubj) {
      showError('Select or enter a subject.');
      return;
    }

    if (existingSingleMatch) {
      setReplacePromptTarget(existingSingleMatch);
      return;
    }

    await executeSingleGenerate(null);
  };

  // ==================== GENERATE ALL MY SUBJECTS MODAL ====================
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchTerm, setBatchTerm] = useState<string>('Term 1');
  const [batchYear, setBatchYear] = useState<string>(currentYear);
  const [batchGradeForHead, setBatchGradeForHead] = useState<string>('Grade 4');
  const [batchUseDefaultLpw, setBatchUseDefaultLpw] = useState(true);
  const [batchCustomLpw, setBatchCustomLpw] = useState(5);
  const [batchWeeksFallback, setBatchWeeksFallback] = useState(12);
  const [batchBooksOpen, setBatchBooksOpen] = useState(false); // Collapsed by default
  const [batchNoBook, setBatchNoBook] = useState(false);
  const [batchOtherBook, setBatchOtherBook] = useState('');
  const [batchLibPaths, setBatchLibPaths] = useState<string[]>([]);
  const [batchSelectedKeys, setBatchSelectedKeys] = useState<string[]>([]);
  const [batchReplacePrompt, setBatchReplacePrompt] = useState<{
    selected: BatchTarget[];
    existing: Array<{ target: BatchTarget; summary: SchemeSummary }>;
  } | null>(null);
  const [batchGenerating, setBatchGenerating] = useState(false);

  const batchTargets = useMemo<BatchTarget[]>(() => {
    const out: BatchTarget[] = [];
    const seen = new Set<string>();

    if (assignEntries.length > 0) {
      for (const entry of assignEntries) {
        const gLabel = formatGradeLabel(entry.grade);
        for (const s of entry.subjects) {
          const code = s.trim().toUpperCase();
          if (!code) continue;
          const key = `${normalizeGradeKey(gLabel)}|${code}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            key,
            grade: gLabel,
            subj: code,
            subjName: getSubjectDisplayName(code),
          });
        }
      }
      return out;
    }

    if (headTeacher) {
      const subs = getSubjectOptionsForScheme(batchGradeForHead, [], markDocs, false);
      for (const s of subs) {
        const code = s.trim().toUpperCase();
        if (!code) continue;
        const key = `${normalizeGradeKey(batchGradeForHead)}|${code}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          key,
          grade: formatGradeLabel(batchGradeForHead),
          subj: code,
          subjName: getSubjectDisplayName(code),
        });
      }
    }

    return out;
  }, [assignEntries, headTeacher, batchGradeForHead, markDocs]);

  const openBatchModal = () => {
    const defaultHeadGrade = gradeOptions[0] ?? 'Grade 4';
    setBatchGradeForHead(defaultHeadGrade);
    setBatchTerm('Term 1');
    setBatchYear(currentYear);
    setBatchUseDefaultLpw(true);
    setBatchCustomLpw(5);
    setBatchWeeksFallback(12);
    setBatchNoBook(false);
    setBatchOtherBook('');
    setBatchLibPaths([]);
    setBatchBooksOpen(false); // Collapsed by default
    setBatchReplacePrompt(null);

    if (assignEntries.length > 0) {
      const keys: string[] = [];
      for (const entry of assignEntries) {
        const gLabel = formatGradeLabel(entry.grade);
        for (const s of entry.subjects) {
          const code = s.trim().toUpperCase();
          if (code) keys.push(`${normalizeGradeKey(gLabel)}|${code}`);
        }
      }
      setBatchSelectedKeys(Array.from(new Set(keys)));
    } else if (headTeacher) {
      const subs = getSubjectOptionsForScheme(defaultHeadGrade, [], markDocs, false);
      setBatchSelectedKeys(
        subs.map((s) => `${normalizeGradeKey(defaultHeadGrade)}|${s.trim().toUpperCase()}`)
      );
    } else {
      setBatchSelectedKeys([]);
    }

    setBatchOpen(true);
  };

  useEffect(() => {
    if (!batchOpen || assignEntries.length > 0 || !headTeacher) return;
    setBatchSelectedKeys(batchTargets.map((t) => t.key));
  }, [batchOpen, assignEntries.length, headTeacher, batchTargets]);

  const batchExistingMap = useMemo(() => {
    const map = new Map<string, SchemeSummary>();
    if (!profile) return map;
    for (const t of batchTargets) {
      const match = schemes.find(
        (item) =>
          item.owner === profile.id &&
          isSameSchemeKey(
            {
              grade: item.grade,
              subj: item.subj,
              term: item.term,
              year: item.year,
            },
            t.grade,
            t.subj,
            batchTerm,
            batchYear
          )
      );
      if (match) map.set(t.key, match);
    }
    return map;
  }, [batchTargets, schemes, profile, batchTerm, batchYear]);

  const executeBatchGenerate = async (
    targetsToCreate: BatchTarget[],
    replaceExisting: boolean
  ) => {
    if (!profile || !activeSchoolId) return;
    if (targetsToCreate.length === 0) {
      setBatchOpen(false);
      setBatchReplacePrompt(null);
      showSuccess('Kept existing schemes unchanged.');
      return;
    }

    setBatchGenerating(true);
    try {
      const termCal = calRoot[batchYear]?.[batchTerm] ?? null;
      const libRefs: SchemeLibRef[] = libraryDocs
        .filter((ld) => batchLibPaths.includes(ld.path))
        .map((ld) => ({
          path: ld.path,
          title: String(ld.body?.title ?? ld.path),
          kind: ld.body?.kind ? String(ld.body.kind) : undefined,
          url: ld.body?.url ? String(ld.body.url) : undefined,
          grade: ld.body?.grade ? String(ld.body.grade) : undefined,
          subj: ld.body?.subj ? String(ld.body.subj) : undefined,
        }));

      let createdCount = 0;

      for (const target of targetsToCreate) {
        const existing = batchExistingMap.get(target.key);
        if (existing) {
          if (!replaceExisting) continue;
          const { error: delErr } = await supabase
            .from('docs')
            .delete()
            .eq('school', activeSchoolId)
            .eq('path', existing.path);
          if (delErr) throw delErr;
        }

        const booksList = batchNoBook
          ? []
          : Array.from(
              new Set([
                ...getDefaultReferenceBooks(target.grade, target.subj),
                ...(batchOtherBook.trim() ? [batchOtherBook.trim()] : []),
              ])
            );

        const subjLabel = getSubjectDisplayName(target.subj);
        let loadedDesign =
          curriculumDocs.find((d) => d.path === curriculumDocPath(target.grade, subjLabel))?.body ??
          curriculumDocs.find(
            (d) =>
              gradesMatch(`Grade ${d.body.grade}`, target.grade) &&
              d.body.learningArea.trim().toLowerCase() === subjLabel.trim().toLowerCase()
          )?.body;

        let effectiveOverrideLpw: number | null = null;
        if (!loadedDesign || !loadedDesign.subStrands?.length) {
          const resolved = await resolveSchemeDesignForGeneration(target.grade, subjLabel, activeSchoolId);
          if (resolved.design) {
            loadedDesign = resolved.design;
            effectiveOverrideLpw = resolved.effectiveArea?.lessonsPerWeek ?? null;
          }
        }

        if (!loadedDesign || !loadedDesign.subStrands?.length) {
          showError(missingCurriculumMessage(target.grade, subjLabel));
          continue;
        }

        const allocCheck = getLessonsPerWeekForSubject(
          target.grade,
          subjLabel,
          (settingsDoc?.body ?? null) as Record<string, unknown> | null
        );
        if (allocCheck.error && effectiveOverrideLpw === null) {
          showError(allocCheck.error);
          continue;
        }

        const effectiveLpw = batchUseDefaultLpw
          ? effectiveOverrideLpw ?? allocCheck.lessonsPerWeek ?? getDefaultLessonsPerWeek(target.subj)
          : batchCustomLpw;
        const totalTermWeeks = (() => {
          if (termCal?.open && termCal?.close) {
            const ms = Date.parse(termCal.close) - Date.parse(termCal.open);
            if (Number.isFinite(ms) && ms > 0) {
              return Math.max(1, Math.round(ms / (7 * 24 * 60 * 60 * 1000)));
            }
          }
          return Number(batchWeeksFallback) || 12;
        })();
        const kicdGen = generateKicdSchemeRows({
          design: loadedDesign,
          grade: target.grade,
          learningArea: subjLabel,
          lessonsPerWeek: effectiveLpw,
          totalWeeks: totalTermWeeks,
          mergePracticalDoubles: isPracticalSubject(subjLabel, target.subj),
        });
        if (kicdGen.error) {
          showError(kicdGen.error);
          continue;
        }

        const body = generateSchemeBody({
          owner: profile.id,
          ownerName: profile.name || profile.username,
          grade: target.grade,
          subj: target.subj,
          term: batchTerm,
          year: batchYear,
          lpw: effectiveLpw,
          weeksFallback: totalTermWeeks,
          books: booksList,
          noBook: batchNoBook,
          libRefs,
          termCalendar: termCal,
          examDocs,
        });
        body.rows = kicdGen.rows.map((kr) => ({
          w: kr.week,
          l: kr.lesson,
          strand: kr.strand,
          sub: kr.subStrand,
          outcome: kr.outcomes,
          ex: kr.learningExperiences,
          kiq: kr.keyInquiryQuestions,
          resources: kr.learningResources,
          assess: kr.assessmentMethods,
          reflection: '',
          lessonSpan: kr.lessonSpan,
          rowKind: kr.rowKind,
        }));
        (body as unknown as Record<string, unknown>).rowCount = body.rows.length;
        (body as unknown as Record<string, unknown>).coverage = {
          covered: kicdGen.coveredSubStrands,
          total: kicdGen.totalSubStrands,
          uncovered: kicdGen.uncoveredSubStrands,
        };

        const uid =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

        await saveDoc(`schemes/sch_${uid}`, body as unknown as Record<string, unknown>);
        createdCount += 1;
      }

      setBatchOpen(false);
      setBatchReplacePrompt(null);
      await fetchSchemeSummaries();
      showSuccess(
        `Generated ${createdCount} ${createdCount === 1 ? 'scheme' : 'schemes'} of work.`
      );
    } catch (err) {
      showError(err);
    } finally {
      setBatchGenerating(false);
    }
  };

  const handleBatchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const selected = batchTargets.filter((t) => batchSelectedKeys.includes(t.key));
    if (selected.length === 0) {
      showError('Select at least one subject to generate.');
      return;
    }

    const existing = selected
      .map((t) => {
        const s = batchExistingMap.get(t.key);
        return s ? { target: t, summary: s } : null;
      })
      .filter((x): x is { target: BatchTarget; summary: SchemeSummary } => Boolean(x));

    if (existing.length > 0) {
      setBatchReplacePrompt({ selected, existing });
      return;
    }

    await executeBatchGenerate(selected, false);
  };

  const handleDelete = async (item: SchemeSummary) => {
    if (!profile || !activeSchoolId) return;
    if (item.owner !== profile.id) {
      showError('Only the owner of a scheme may delete it.');
      return;
    }

    setDeletingPath(item.path);
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', item.path);
      if (error) throw error;
      setDeleteTarget(null);
      showSuccess('Scheme of work deleted.');
      await fetchSchemeSummaries();
    } catch (err) {
      showError(err);
    } finally {
      setDeletingPath(null);
    }
  };

  const openSchemePage = (path: string) => {
    const id = getDocIdFromPath(path);
    navigate(`/teach/schemes/${encodeURIComponent(id)}`);
  };

  const batchTermCal = useMemo(
    () => calRoot[batchYear]?.[batchTerm] ?? null,
    [calRoot, batchYear, batchTerm]
  );

  const approvedCount = useMemo(
    () => visibleSchemes.filter((item) => item.status === 'approved').length,
    [visibleSchemes]
  );
  const totalPlansCount = useMemo(
    () => visibleSchemes.reduce((sum, item) => sum + (item.planCount ?? 0), 0),
    [visibleSchemes]
  );

  return (
    <>
      <M3PullToRefresh onRefresh={fetchSchemeSummaries}>
        <div className="space-y-4 pb-20">
          {/* One row of filter chips & batch action */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {visibleSchemes.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full no-scrollbar">
                <Chip
                  selected={filterGrade === 'all'}
                  onClick={() => setFilterGrade('all')}
                  count={visibleSchemes.length}
                >
                  All grades
                </Chip>
                {sortGrades(
                  Array.from(new Set(visibleSchemes.map((d) => d.grade).filter(Boolean)))
                ).map((g) => (
                  <Chip
                    key={g}
                    selected={gradesMatch(filterGrade, g)}
                    onClick={() => setFilterGrade(g)}
                  >
                    {formatGradeLabel(g)}
                  </Chip>
                ))}
              </div>
            ) : (
              <span />
            )}

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLibraryModalOpen(true)}
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm"
              >
                <BookMarked className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span>CBC Curriculum</span>
              </button>
              <button
                type="button"
                onClick={openBatchModal}
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm shrink-0"
              >
                <Layers className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span>Generate all my subjects</span>
              </button>
            </div>
          </div>

          {/* Summary row */}
          <StatGrid>
            <StatTile icon={BookMarked} label="Schemes" value={visibleSchemes.length} />
            <StatTile icon={ShieldCheck} label="DOS approved" value={approvedCount} />
            <StatTile icon={FileText} label="Lesson plans" value={totalPlansCount} />
          </StatGrid>

          {schemesError && (
            <QueryErrorBanner
              error={schemesError}
              title="Could not load schemes of work"
              onRetry={() => void fetchSchemeSummaries()}
            />
          )}

          {loadingSchemes ? (
            <Skeleton variant="listRow" count={3} />
          ) : schemesError && filteredSchemes.length === 0 ? null : filteredSchemes.length === 0 ? (
            <EmptyState
              icon={BookMarked}
              title="No schemes of work yet"
              description="Tap + to generate a CBC scheme for one subject, or batch-generate all your subjects above."
            />
          ) : (
            <div className="space-y-3">
              {filteredSchemes
                .slice(
                  (Math.min(schemePage, Math.max(1, Math.ceil(filteredSchemes.length / pageSize))) - 1) * pageSize,
                  Math.min(schemePage, Math.max(1, Math.ceil(filteredSchemes.length / pageSize))) * pageSize
                )
                .map((item) => (
                  <SchemeCard
                    key={item.path}
                    item={item}
                    currentUserId={profile?.id ?? ''}
                    showOwner={canViewAll}
                    onOpen={openSchemePage}
                    onRequestDelete={setDeleteTarget}
                  />
                ))}
              <PaginationBar
                page={Math.min(schemePage, Math.max(1, Math.ceil(filteredSchemes.length / pageSize)))}
                totalPages={Math.max(1, Math.ceil(filteredSchemes.length / pageSize))}
                totalItems={filteredSchemes.length}
                pageSize={pageSize}
                onPageChange={setSchemePage}
                itemLabel="schemes"
              />
            </div>
          )}
        </div>
      </M3PullToRefresh>

      <Fab
        icon={Plus}
        label="Generate this subject"
        onClick={openSingleModal}
      />

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingPath) setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget);
        }}
        title="Delete scheme of work?"
        description={
          deleteTarget
            ? `Permanently delete ${formatGradeLabel(deleteTarget.grade)} ${deleteTarget.subjName} (${deleteTarget.term} ${deleteTarget.year}) and its lesson plans?`
            : ''
        }
        confirmLabel="Delete scheme"
        destructive
        busy={Boolean(deletingPath)}
      />

      {/* ==================== GENERATE THIS SUBJECT SHEET ==================== */}
      <Sheet
        open={singleOpen}
        onClose={() => {
          if (!generating) setSingleOpen(false);
        }}
        title="Generate this subject"
        subtitle="Aligns CBC lessons to the school term calendar"
      >

            {!headTeacher && gradeOptions.length === 0 ? (
              <div className="rounded-[18px] bg-[var(--mh-ae-bg)] p-4 text-xs sm:text-sm text-[var(--mh-ae)] space-y-2">
                <p className="font-bold">No subject allocation found</p>
                <p>
                  Your profile does not have any grades or subjects assigned yet. Ask the head teacher to assign your teaching subjects in the Teachers section.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSingleSubmit} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Grade</label>
                    <select
                      value={grade}
                      onChange={(e) => handleSingleGradeChange(e.target.value)}
                      className="w-full !text-sm"
                    >
                      {gradeOptions.map((g) => (
                        <option key={g} value={g}>
                          {formatGradeLabel(g)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Subject</label>
                    <select
                      value={subj}
                      onChange={(e) => {
                        setSubj(e.target.value);
                        setReplacePromptTarget(null);
                      }}
                      className="w-full !text-sm"
                    >
                      {subjectOptionsForSelectedGrade.map((s) => (
                        <option key={s} value={s}>
                          {s} · {getSubjectDisplayName(s)}
                        </option>
                      ))}
                      {headTeacher && <option value="__custom__">Other subject...</option>}
                    </select>
                  </div>
                </div>

                {headTeacher && subj === '__custom__' && (
                  <div className="space-y-1.5">
                    <label className="mh-label block">
                      Subject code (e.g. INT, PRE, CAS)
                    </label>
                    <input
                      type="text"
                      required
                      value={customSubj}
                      onChange={(e) => setCustomSubj(e.target.value)}
                      placeholder="e.g. INT"
                      className="w-full !text-sm"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Term</label>
                    <select
                      value={term}
                      onChange={(e) => {
                        setTerm(e.target.value);
                        setReplacePromptTarget(null);
                      }}
                      className="w-full !text-sm"
                    >
                      {TERMS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Year</label>
                    <select
                      value={year}
                      onChange={(e) => {
                        setYear(e.target.value);
                        setReplacePromptTarget(null);
                      }}
                      className="w-full !text-sm num"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Lessons per week</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={lpw}
                      onChange={(e) => setLpw(Number(e.target.value))}
                      className="w-full !text-sm num"
                    />
                  </div>

                  {!selectedTermCal?.open || !selectedTermCal?.close ? (
                    <div className="space-y-1.5 min-w-0">
                      <label className="mh-label block">Weeks (calendar fallback)</label>
                      <input
                        type="number"
                        min={4}
                        max={20}
                        value={weeksFallback}
                        onChange={(e) => setWeeksFallback(Number(e.target.value))}
                        className="w-full !text-sm num"
                      />
                    </div>
                  ) : (
                    <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 px-3.5 py-2.5 flex flex-col justify-center">
                      <p className="mh-label">Term calendar</p>
                      <p className="text-xs font-bold num text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
                        {formatShortDate(selectedTermCal.open)} –{' '}
                        {formatShortDate(selectedTermCal.close)}
                      </p>
                    </div>
                  )}
                </div>

                {/* COLLAPSED Reference books section */}
                <div className="border-t border-[var(--mh-line)] pt-3 space-y-3">
                  <button
                    type="button"
                    aria-expanded={modalBooksOpen}
                    onClick={() => setModalBooksOpen((prev) => !prev)}
                    className="btn-tonal !px-3.5 text-xs"
                  >
                    {modalBooksOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      Reference books (
                      {noBook
                        ? 'None'
                        : selectedBooks.length + (otherBook.trim() ? 1 : 0)}
                      {selectedLibPaths.length > 0 ? ` + ${selectedLibPaths.length} library` : ''})
                    </span>
                  </button>

                  {modalBooksOpen && (
                    <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 p-3.5">
                      <label className="flex items-center gap-2 text-xs font-bold text-[var(--mh-text)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={noBook}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setNoBook(checked);
                            if (checked) {
                              setSelectedBooks([]);
                              setOtherBook('');
                            } else if (grade && effectiveSubj) {
                              setSelectedBooks(getDefaultReferenceBooks(grade, effectiveSubj));
                            }
                          }}
                          className="h-4 w-4 rounded accent-[var(--mh-primary)]"
                        />
                        <span>I don’t have a reference book</span>
                      </label>

                      {!noBook && (
                        <>
                          <div className="space-y-1.5">
                            <p className="mh-label">Tick reference books</p>
                            <div className="space-y-1">
                              {availableBookChoices.map((book) => {
                                const checked = selectedBooks.includes(book);
                                return (
                                  <label
                                    key={book}
                                    className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-text)] cursor-pointer py-0.5"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedBooks((prev) =>
                                          prev.includes(book)
                                            ? prev.filter((b) => b !== book)
                                            : [...prev, book]
                                        )
                                      }
                                      className="h-3.5 w-3.5 rounded accent-[var(--mh-primary)]"
                                    />
                                    <span>{book}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="mh-label block">Other book (optional)</label>
                            <input
                              type="text"
                              value={otherBook}
                              onChange={(e) => setOtherBook(e.target.value)}
                              placeholder="Enter another reference book title..."
                              className="w-full !min-h-[42px] !text-xs"
                            />
                          </div>
                        </>
                      )}

                      <div className="space-y-1.5 pt-2 border-t border-[var(--mh-line)]">
                        <p className="mh-label">
                          Library resources ({libraryDocs.length})
                        </p>
                        {sortedLibraryChoices.length === 0 ? (
                          <p className="text-xs text-[var(--mh-muted)]">
                            No library links saved yet.
                          </p>
                        ) : (
                          <div className="max-h-32 overflow-y-auto space-y-1">
                            {sortedLibraryChoices.map((ld) => {
                              const checked = selectedLibPaths.includes(ld.path);
                              return (
                                <label
                                  key={ld.path}
                                  className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-text)] cursor-pointer py-0.5"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedLibPaths((prev) =>
                                        prev.includes(ld.path)
                                          ? prev.filter((p) => p !== ld.path)
                                          : [...prev, ld.path]
                                      )
                                    }
                                    className="h-3.5 w-3.5 rounded accent-[var(--mh-primary)]"
                                  />
                                  <span className="truncate">
                                    {String(ld.body?.title ?? ld.path)}
                                    {ld.body?.grade ? ` · ${formatGradeLabel(ld.body.grade)}` : ''}
                                    {ld.body?.subj ? ` · ${String(ld.body.subj)}` : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Replace existing prompt: Replace the existing scheme? Yes / Keep */}
                {replacePromptTarget ? (
                  <div className="rounded-[18px] bg-[var(--mh-ae-bg)] p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-[var(--mh-ae)]">
                      <RefreshCw className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold">Replace the existing scheme?</p>
                        <p className="mt-0.5 opacity-90">
                          A scheme for {formatGradeLabel(grade)} · {effectiveSubj} · {term} {year} already exists.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => {
                          setReplacePromptTarget(null);
                          setSingleOpen(false);
                        }}
                        className="btn-tonal !px-4 text-xs"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => void executeSingleGenerate(replacePromptTarget)}
                        className="min-h-[46px] px-4 rounded-[14px] bg-amber-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <span>{generating ? 'Replacing...' : 'Yes'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSingleOpen(false)}
                      className="btn-tonal !px-4 text-sm"
                    >
                      Cancel
                    </button>
                    <SaveButton
                      type="submit"
                      saving={generating}
                      idleLabel="Generate scheme"
                      savingLabel="Generating..."
                    />
                  </div>
                )}
              </form>
            )}
      </Sheet>

      {/* ==================== GENERATE ALL MY SUBJECTS SHEET ==================== */}
      <Sheet
        open={batchOpen}
        onClose={() => {
          if (!batchGenerating) setBatchOpen(false);
        }}
        title="Generate all my subjects"
        subtitle="Batch-generate CBC schemes aligned to term dates"
      >

            {batchTargets.length === 0 ? (
              <div className="rounded-[18px] bg-[var(--mh-ae-bg)] p-4 text-xs sm:text-sm text-[var(--mh-ae)] space-y-2">
                <p className="font-bold">No subject allocation found</p>
                <p>
                  Your profile does not have any grades or subjects allocated yet. Ask the head teacher to set your subject allocations in Teachers.
                </p>
              </div>
            ) : (
              <form onSubmit={handleBatchSubmit} className="space-y-4" noValidate>
                {assignEntries.length === 0 && headTeacher && (
                  <div className="space-y-1.5">
                    <label className="mh-label block">
                      Grade (all subjects in this grade)
                    </label>
                    <select
                      value={batchGradeForHead}
                      onChange={(e) => {
                        setBatchGradeForHead(e.target.value);
                        setBatchReplacePrompt(null);
                      }}
                      className="w-full !text-sm"
                    >
                      {gradeOptions.map((g) => (
                        <option key={g} value={g}>
                          {formatGradeLabel(g)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Term</label>
                    <select
                      value={batchTerm}
                      onChange={(e) => {
                        setBatchTerm(e.target.value);
                        setBatchReplacePrompt(null);
                      }}
                      className="w-full !text-sm"
                    >
                      {TERMS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Year</label>
                    <select
                      value={batchYear}
                      onChange={(e) => {
                        setBatchYear(e.target.value);
                        setBatchReplacePrompt(null);
                      }}
                      className="w-full !text-sm num"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="flex items-center gap-2 text-xs font-bold text-[var(--mh-text)] cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={batchUseDefaultLpw}
                        onChange={(e) => setBatchUseDefaultLpw(e.target.checked)}
                        className="h-4 w-4 rounded accent-[var(--mh-primary)]"
                      />
                      <span>Use CBC lessons/wk per subject</span>
                    </label>
                    {!batchUseDefaultLpw && (
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={batchCustomLpw}
                        onChange={(e) => setBatchCustomLpw(Number(e.target.value))}
                        aria-label="Lessons per week"
                        className="w-full !min-h-[44px] !text-sm num"
                      />
                    )}
                  </div>

                  {!batchTermCal?.open || !batchTermCal?.close ? (
                    <div className="space-y-1.5 min-w-0">
                      <label className="mh-label block">Weeks fallback</label>
                      <input
                        type="number"
                        min={4}
                        max={20}
                        value={batchWeeksFallback}
                        onChange={(e) => setBatchWeeksFallback(Number(e.target.value))}
                        className="w-full !min-h-[44px] !text-sm num"
                      />
                    </div>
                  ) : (
                    <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 px-3.5 py-2.5 flex flex-col justify-center">
                      <p className="mh-label">Term calendar</p>
                      <p className="text-xs font-bold num text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
                        {formatShortDate(batchTermCal.open)} – {formatShortDate(batchTermCal.close)}
                      </p>
                    </div>
                  )}
                </div>

                {/* Subject checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="mh-label">
                      Subjects ({batchSelectedKeys.length}/{batchTargets.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchSelectedKeys((prev) =>
                          prev.length === batchTargets.length ? [] : batchTargets.map((t) => t.key)
                        )
                      }
                      className="text-[var(--mh-primary)] font-bold text-xs min-h-[36px] px-2"
                    >
                      {batchSelectedKeys.length === batchTargets.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>

                  <div className="max-h-44 overflow-y-auto rounded-[16px] border border-[var(--mh-line)] divide-y divide-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5">
                    {batchTargets.map((target) => {
                      const checked = batchSelectedKeys.includes(target.key);
                      const hasExisting = batchExistingMap.has(target.key);
                      return (
                        <label
                          key={target.key}
                          className="min-h-[48px] flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setBatchSelectedKeys((prev) =>
                                  prev.includes(target.key)
                                    ? prev.filter((k) => k !== target.key)
                                    : [...prev, target.key]
                                );
                                setBatchReplacePrompt(null);
                              }}
                              className="h-4 w-4 rounded accent-[var(--mh-primary)]"
                            />
                            <span className="font-semibold text-[var(--mh-text)] truncate">
                              {target.grade} · {target.subj} ({target.subjName})
                            </span>
                          </span>
                          {hasExisting && <Pill tone="ae">Exists</Pill>}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* COLLAPSED Reference books section */}
                <div className="border-t border-[var(--mh-line)] pt-3 space-y-2">
                  <button
                    type="button"
                    aria-expanded={batchBooksOpen}
                    onClick={() => setBatchBooksOpen((prev) => !prev)}
                    className="btn-tonal !px-3.5 text-xs"
                  >
                    {batchBooksOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      Reference books ({batchNoBook ? 'No book' : 'Recommended KICD/KLB'}
                      {batchLibPaths.length > 0 ? ` + ${batchLibPaths.length} library` : ''})
                    </span>
                  </button>

                  {batchBooksOpen && (
                    <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 p-3.5">
                      <label className="flex items-center gap-2 text-xs font-bold text-[var(--mh-text)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={batchNoBook}
                          onChange={(e) => setBatchNoBook(e.target.checked)}
                          className="h-4 w-4 rounded accent-[var(--mh-primary)]"
                        />
                        <span>I don’t have a reference book</span>
                      </label>

                      {!batchNoBook && (
                        <div className="space-y-1">
                          <label className="mh-label block">
                            Other book to include in all generated schemes (optional)
                          </label>
                          <input
                            type="text"
                            value={batchOtherBook}
                            onChange={(e) => setBatchOtherBook(e.target.value)}
                            placeholder="Optional extra book title..."
                            className="w-full !min-h-[42px] !text-xs"
                          />
                        </div>
                      )}

                      {libraryDocs.length > 0 && (
                        <div className="space-y-1.5 pt-2 border-t border-[var(--mh-line)]">
                          <p className="mh-label">Library resources</p>
                          <div className="max-h-28 overflow-y-auto space-y-1">
                            {libraryDocs.map((ld) => (
                              <label
                                key={ld.path}
                                className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-text)] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={batchLibPaths.includes(ld.path)}
                                  onChange={() =>
                                    setBatchLibPaths((prev) =>
                                      prev.includes(ld.path)
                                        ? prev.filter((p) => p !== ld.path)
                                        : [...prev, ld.path]
                                    )
                                  }
                                  className="h-3.5 w-3.5 rounded accent-[var(--mh-primary)]"
                                />
                                <span className="truncate">{String(ld.body?.title ?? ld.path)}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {batchReplacePrompt ? (
                  <div className="rounded-[18px] bg-[var(--mh-ae-bg)] p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-[var(--mh-ae)]">
                      <RefreshCw className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold">Replace the existing scheme?</p>
                        <p className="mt-0.5 opacity-90">
                          {batchReplacePrompt.existing.length} selected{' '}
                          {batchReplacePrompt.existing.length === 1 ? 'subject already has' : 'subjects already have'}{' '}
                          a scheme for {batchTerm} {batchYear}. Choose Yes to replace or Keep to preserve existing ones.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={batchGenerating}
                        onClick={() => {
                          const existingKeys = new Set(
                            batchReplacePrompt.existing.map((e) => e.target.key)
                          );
                          const remaining = batchReplacePrompt.selected.filter(
                            (t) => !existingKeys.has(t.key)
                          );
                          void executeBatchGenerate(remaining, false);
                        }}
                        className="btn-tonal !px-4 text-xs"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        disabled={batchGenerating}
                        onClick={() => void executeBatchGenerate(batchReplacePrompt.selected, true)}
                        className="min-h-[46px] px-4 rounded-[14px] bg-amber-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <span>{batchGenerating ? 'Generating...' : 'Yes'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setBatchOpen(false)}
                      className="btn-tonal !px-4 text-sm"
                    >
                      Cancel
                    </button>
                    <SaveButton
                      type="submit"
                      saving={batchGenerating}
                      idleLabel={`Generate (${batchSelectedKeys.length})`}
                      savingLabel="Generating..."
                      icon={<Check className="h-4 w-4" aria-hidden="true" />}
                    />
                  </div>
                )}
              </form>
            )}
      </Sheet>

      <CurriculumLibraryModal
        open={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        defaultGrade={grade || 'Grade 7'}
        defaultLearningArea={effectiveSubj && effectiveSubj !== '__custom__' ? getSubjectDisplayName(effectiveSubj) : ''}
      />
    </>
  );
}
