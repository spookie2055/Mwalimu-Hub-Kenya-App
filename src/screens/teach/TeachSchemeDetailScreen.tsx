import './teachPrint.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Info,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3';
import { AdminApprovalRolePicker } from '../../components/teach/AdminApprovalRolePicker';
import { SchemeLessonPlanModal } from '../../components/teach/SchemeLessonPlanModal';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  ConfirmSheet,
  EmptyState,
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
import { triggerPdfDownload } from '../../lib/download';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { formatShortDate, getSafeExternalUrl, parseDateMs } from '../../lib/learnHelpers';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { SchoolBadge } from '../../components/brand/SchoolBadge';
import {
  buildSchemeTemplateFromSchoolScheme,
  evaluateSchemeQuality,
  generateSchemeBody,
  getDefaultReferenceBooks,
  getLessonPlan,
  getLessonPlanKey,
  getSubjectDisplayName,
  hasLessonPlanContent,
  sortSpecialByDate,
  type LessonPlanData,
  type SchemeBook,
  type SchemeLibRef,
  type SchemeRow,
  type SchemeSpecialItem,
  type SchemeStatus,
  type TermCalendarInput,
} from '../../lib/schemes';
import {
  SCHEME_COLUMNS,
  applyWeekGrouping,
  buildSchemeTemplatePdfBlob,
  formatTermYearLabel,
  getSchemeFilenameSlug,
  getSchemeFooterTitle,
  getSchemeRunningHeader,
  prepareSchemeTemplateAssets,
} from '../../lib/schemeTemplatePdf';
import { PRODUCT_ATTRIBUTION } from '../../lib/brand';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { resolveSubjectTeacherForDoc } from '../../lib/subjectTeacher';
import {
  canControlAcademic,
  formatGradeLabel,
  gradesMatch,
  isDosOrHeadTeacher,
  isLearnerArchived,
} from '../../lib/teachHelpers';
import type { DocRecord, UserProfile } from '../../types/app';

function renderBookLabel(book: string | SchemeBook): string {
  if (typeof book === 'string') return book;
  return [book.title, book.author, book.publisher].filter(Boolean).join(' · ');
}

function normalizeLibRef(item: string | SchemeLibRef): SchemeLibRef {
  if (typeof item === 'string') {
    return { path: item, title: item };
  }
  return item;
}

function computeDays(fromStr: string, toStr: string): number {
  const f = parseDateMs(fromStr);
  const t = parseDateMs(toStr || fromStr);
  if (f === null || t === null) return 1;
  return Math.max(1, Math.round(Math.abs(t - f) / 86_400_000) + 1);
}

type SchemePrintTarget =
  | null
  | { mode: 'single'; row: SchemeRow; plan: LessonPlanData }
  | { mode: 'week'; week: number; plansSnapshot: Record<string, LessonPlanData> }
  | { mode: 'term'; plansSnapshot: Record<string, LessonPlanData> };

function PrintableLessonPlanCard({
  row,
  plan,
}: {
  row: SchemeRow;
  plan: LessonPlanData;
}) {
  const support = plan.diffSupport || plan.diff?.support || '';
  const core = plan.diffCore || plan.diff?.core || '';
  const enrichment = plan.diffEnrichment || plan.diff?.enrichment || '';
  const hasDiff = Boolean(support || core || enrichment);

  return (
    <div className="print-avoid-break space-y-2.5 text-xs border border-slate-300 rounded-lg p-3">
      <div className="grid grid-cols-3 gap-3 border-b border-slate-300 pb-2">
        <div>
          <p className="text-slate-500">Week / Lesson</p>
          <p className="font-semibold">
            Week {row.w}, Lesson {row.l}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Date & Duration</p>
          <p className="font-semibold">
            {plan.date ? formatShortDate(plan.date) : '—'} · {plan.duration || '—'}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Roll</p>
          <p className="font-semibold">{plan.roll || '—'}</p>
        </div>
      </div>

      <table className="w-full border border-slate-300 text-xs">
        <tbody className="divide-y divide-slate-300">
          <tr>
            <th className="w-44 p-2 text-left bg-slate-100 font-semibold align-top">
              Strand & Sub-strand
            </th>
            <td className="p-2">
              <span className="font-semibold">{row.strand || '—'}</span>
              {row.sub ? ` — ${row.sub}` : ''}
            </td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Specific Learning Outcome
            </th>
            <td className="p-2">{row.outcome || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Learning Experiences
            </th>
            <td className="p-2">{row.ex || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Learning Resources
            </th>
            <td className="p-2">{plan.resources || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Core Competencies
            </th>
            <td className="p-2">{plan.competencies || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Values
            </th>
            <td className="p-2">{plan.values || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Pertinent & Contemporary Issues (PCIs)
            </th>
            <td className="p-2">{plan.pcis || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Differentiation
            </th>
            <td className="p-2 space-y-1">
              {hasDiff ? (
                <>
                  {support && (
                    <p>
                      <span className="font-semibold">Support:</span> {support}
                    </p>
                  )}
                  {core && (
                    <p>
                      <span className="font-semibold">Core:</span> {core}
                    </p>
                  )}
                  {enrichment && (
                    <p>
                      <span className="font-semibold">Enrichment:</span> {enrichment}
                    </p>
                  )}
                </>
              ) : (
                '—'
              )}
            </td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Introduction
            </th>
            <td className="p-2 whitespace-pre-line">{plan.intro || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Lesson Development Steps
            </th>
            <td className="p-2 whitespace-pre-line">{plan.dev || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Conclusion
            </th>
            <td className="p-2 whitespace-pre-line">{plan.conc || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Assessment
            </th>
            <td className="p-2 whitespace-pre-line">{plan.assess || '—'}</td>
          </tr>
          <tr>
            <th className="p-2 text-left bg-slate-100 font-semibold align-top">
              Teacher Reflection
            </th>
            <td className="p-2 whitespace-pre-line">{plan.refl || '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function TeachSchemeDetailScreen() {
  const { schemeId } = useParams<{ schemeId: string }>();
  const navigate = useNavigate();
  const { profile, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();

  const { docs: schoolDocs } = useDocs('school');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: examDocs } = useDocs('exams');
  const { docs: libraryDocs } = useDocs('library');
  const { docs: sigDocs } = useDocs('signatories');
  const brand = useSchoolBrandSettings(schoolDocs);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const schemePath = useMemo(() => {
    const raw = schemeId ? decodeURIComponent(schemeId) : '';
    if (!raw) return '';
    return raw.startsWith('schemes/') ? raw : `schemes/${raw}`;
  }, [schemeId]);

  const [doc, setDoc] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [schoolTeachers, setSchoolTeachers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSchoolId) {
      setSchoolTeachers([]);
      return;
    }
    let active = true;
    fetchAllRows<UserProfile>((from, to) =>
      supabase
        .from('profiles')
        .select('id, school_id, name, username, role, assign, trole, cgrade, must_change, photo, learner_id, tsc')
        .eq('school_id', activeSchoolId)
        .range(from, to)
    )
      .then((rows) => {
        if (!active) return;
        setSchoolTeachers(rows.filter((r) => r.role !== 'student'));
      })
      .catch(() => {
        if (active) setSchoolTeachers([]);
      });
    return () => {
      active = false;
    };
  }, [activeSchoolId]);

  const fetchScheme = useCallback(async () => {
    if (!activeSchoolId || !schemePath) {
      setDoc(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from('docs')
        .select('school, path, coll, body, updated_at')
        .eq('school', activeSchoolId)
        .eq('path', schemePath)
        .maybeSingle();

      if (error) throw error;
      setDoc((data as DocRecord<Record<string, unknown>> | null) ?? null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setLoadError(formatServerError(err));
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId, schemePath]);

  useEffect(() => {
    void fetchScheme();
  }, [fetchScheme]);

  const body = useMemo(() => doc?.body ?? {}, [doc]);
  const ownerId = body.owner ? String(body.owner) : '';
  const ownerName = body.ownerName ? String(body.ownerName) : '';
  const isOwner = Boolean(profile && ownerId === profile.id);
  const isSupervisor = useMemo(
    () => isDosOrHeadTeacher(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const canApproveScheme = useMemo(
    () => canControlAcademic(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const canView = isOwner || isSupervisor;
  const canEdit = isOwner;

  const grade = body.grade ? String(body.grade) : '';
  const subj = body.subj ? String(body.subj) : '';
  const subjName = body.subjName ? String(body.subjName) : getSubjectDisplayName(subj);
  const classRollCount = useMemo(() => {
    if (!grade) return 0;
    return learnerDocs.filter(
      (d) =>
        !isLearnerArchived(d.body) &&
        gradesMatch(d.body?.grade ? String(d.body.grade) : '', grade)
    ).length;
  }, [learnerDocs, grade]);
  const term = body.term ? String(body.term) : '';
  const year = body.year ? String(body.year) : '';
  const weeks = Math.max(1, Number(body.weeks ?? 12));
  const lpw = Math.max(1, Number(body.lpw ?? 5));
  const rev = Math.max(0, Number(body.rev ?? 0));
  const half = Math.max(0, Number(body.half ?? 0));
  const status: SchemeStatus = body.status === 'approved' ? 'approved' : 'draft';
  const dosApprovedName = body.dosApprovedName ? String(body.dosApprovedName) : null;
  const dosApprovedAt = body.dosApprovedAt ? Number(body.dosApprovedAt) : null;

  // Editable draft state
  const [rows, setRows] = useState<SchemeRow[]>([]);
  const [special, setSpecial] = useState<SchemeSpecialItem[]>([]);
  const [books, setBooks] = useState<string[]>([]);
  const [noBook, setNoBook] = useState<boolean>(false);
  const [libRefs, setLibRefs] = useState<SchemeLibRef[]>([]);
  const [plans, setPlans] = useState<Record<string, LessonPlanData>>({});

  const [filterWeek, setFilterWeek] = useState<string>('all');
  const [booksOpen, setBooksOpen] = useState(false); // Collapsed by default
  const [specialOpen, setSpecialOpen] = useState(true);
  const [lessonPlansDrawerOpen, setLessonPlansDrawerOpen] = useState(false);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Confirmations & busy states
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [togglingDos, setTogglingDos] = useState(false);
  const [approveSheetOpen, setApproveSheetOpen] = useState(false);
  const [approvalRole, setApprovalRole] = useState('Platform Admin');

  // Add special week inline inputs
  const [newSpecialLabel, setNewSpecialLabel] = useState('');
  const [newSpecialFrom, setNewSpecialFrom] = useState('');
  const [newSpecialTo, setNewSpecialTo] = useState('');
  const [newSpecialWeek, setNewSpecialWeek] = useState(1);
  const [addingSpecial, setAddingSpecial] = useState(false);

  // Lesson plan modal state
  const [planTarget, setPlanTarget] = useState<SchemeRow | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [drawerPrintWeek, setDrawerPrintWeek] = useState<number>(1);

  // Print target: null = full Scheme of Work; otherwise single/week/term lesson plans
  const [printTarget, setPrintTarget] = useState<SchemePrintTarget>(null);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintTarget(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Hydrate draft state whenever doc loads or path changes
  const hydratedPathRef = useRef<string | null>(null);
  useEffect(() => {
    if (!doc) return;
    if (hydratedPathRef.current === doc.path && dirty) return;
    hydratedPathRef.current = doc.path;

    const b = doc.body ?? {};
    const parsedRows = Array.isArray(b.rows)
      ? (b.rows as Array<Partial<SchemeRow>>).map((r) => ({
          w: Number(r.w ?? 1),
          l: Number(r.l ?? 1),
          strand: String(r.strand ?? ''),
          sub: String(r.sub ?? ''),
          outcome: String(r.outcome ?? ''),
          ex: String(r.ex ?? ''),
          ...(r.kiq !== undefined ? { kiq: String(r.kiq ?? '') } : {}),
          ...(r.resources !== undefined ? { resources: String(r.resources ?? '') } : {}),
          ...(r.assess !== undefined ? { assess: String(r.assess ?? '') } : {}),
          ...(r.reflection !== undefined ? { reflection: String(r.reflection ?? '') } : {}),
          ...(r.lessonSpan === 2 ? { lessonSpan: 2 as const } : {}),
          ...(r.rowKind ? { rowKind: r.rowKind } : {}),
        }))
      : [];
    setRows(parsedRows);

    setSpecial(
      Array.isArray(b.special)
        ? sortSpecialByDate((b.special as SchemeSpecialItem[]).map((s) => ({ ...s })))
        : []
    );

    setBooks(
      Array.isArray(b.books)
        ? (b.books as Array<string | SchemeBook>).map(renderBookLabel).filter(Boolean)
        : []
    );
    setNoBook(b.noBook === true);
    setLibRefs(
      Array.isArray(b.libRefs)
        ? (b.libRefs as Array<string | SchemeLibRef>).map(normalizeLibRef)
        : []
    );
    setPlans(
      b.plans && typeof b.plans === 'object'
        ? ({ ...(b.plans as Record<string, LessonPlanData>) })
        : {}
    );
    setDirty(false);
    setFilterWeek('all');
  }, [doc, dirty]);

  const sortedRows = useMemo(
    () =>
      rows
        .map((row, idx) => ({ row, idx }))
        .sort((a, b) => a.row.w - b.row.w || a.row.l - b.row.l || a.idx - b.idx),
    [rows]
  );

  const weekNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const r of rows) set.add(r.w);
    return Array.from(set).sort((a, b) => a - b);
  }, [rows]);

  useEffect(() => {
    if (weekNumbers.length > 0 && !weekNumbers.includes(drawerPrintWeek)) {
      setDrawerPrintWeek(weekNumbers[0]);
    }
  }, [weekNumbers, drawerPrintWeek]);

  const visibleRows = useMemo(() => {
    if (filterWeek === 'all') return sortedRows;
    const targetW = Number(filterWeek);
    return sortedRows.filter((item) => item.row.w === targetW);
  }, [sortedRows, filterWeek]);

  const sortedSpecial = useMemo(() => sortSpecialByDate(special), [special]);

  const calRoot = useMemo(() => {
    const raw = settingsDoc?.body?.cal;
    return raw && typeof raw === 'object'
      ? (raw as Record<string, Record<string, TermCalendarInput>>)
      : {};
  }, [settingsDoc]);

  const termCalendar = useMemo(() => calRoot[year]?.[term] ?? null, [calRoot, year, term]);
  const hasCalendarDates = Boolean(termCalendar?.open && termCalendar?.close);

  const plannedEntries = useMemo(() => {
    return sortedRows
      .map(({ row }) => ({
        row,
        plan: getLessonPlan(plans, row.w, row.l),
      }))
      .filter((entry): entry is { row: SchemeRow; plan: LessonPlanData } =>
        hasLessonPlanContent(entry.plan)
      );
  }, [sortedRows, plans]);

  const quality = useMemo(
    () =>
      evaluateSchemeQuality(
        {
          weeks,
          lpw,
          books,
          noBook,
          libRefs,
          rows,
          special: sortedSpecial,
          plans,
          status,
          dosApprovedName,
        },
        hasCalendarDates
      ),
    [weeks, lpw, books, noBook, libRefs, rows, sortedSpecial, plans, status, dosApprovedName, hasCalendarDates]
  );

  const persistChanges = useCallback(
    async (
      nextRows: SchemeRow[],
      nextSpecial: SchemeSpecialItem[],
      nextBooks: string[],
      nextNoBook: boolean,
      nextLibRefs: SchemeLibRef[],
      nextPlans: Record<string, LessonPlanData>,
      silent = false
    ) => {
      if (!canEdit || !doc) return;
      setSaving(true);
      try {
        const orderedRows = [...nextRows].sort((a, b) => a.w - b.w || a.l - b.l);
        const orderedSpecial = sortSpecialByDate(nextSpecial);
        const cleanBooks = nextNoBook ? [] : nextBooks.map((b) => b.trim()).filter(Boolean);
        const planCount = Object.values(nextPlans).filter(hasLessonPlanContent).length;

        await saveDoc(doc.path, {
          rows: orderedRows,
          special: orderedSpecial,
          books: cleanBooks,
          noBook: nextNoBook,
          libRefs: nextLibRefs,
          plans: nextPlans,
          rowCount: orderedRows.length,
          planCount,
          updated: Date.now(),
        });

        setDirty(false);
        setLastSavedAt(
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );
        if (!silent) {
          showSuccess('Scheme of work saved.');
        }
      } catch (err) {
        showError(err);
      } finally {
        setSaving(false);
      }
    },
    [canEdit, doc, showError, showSuccess]
  );

  // Debounced autosave (900ms) when dirty
  const latestStateRef = useRef({ rows, special, books, noBook, libRefs, plans });
  latestStateRef.current = { rows, special, books, noBook, libRefs, plans };

  useEffect(() => {
    if (!dirty || !canEdit || !doc) return;
    const timer = window.setTimeout(() => {
      const curr = latestStateRef.current;
      void persistChanges(
        curr.rows,
        curr.special,
        curr.books,
        curr.noBook,
        curr.libRefs,
        curr.plans,
        true
      );
    }, 900);
    return () => window.clearTimeout(timer);
  }, [dirty, canEdit, doc, rows, special, books, noBook, libRefs, persistChanges]);

  const handleBack = async () => {
    if (dirty && canEdit && doc) {
      const curr = latestStateRef.current;
      await persistChanges(
        curr.rows,
        curr.special,
        curr.books,
        curr.noBook,
        curr.libRefs,
        curr.plans,
        true
      );
    }
    navigate('/teach/schemes');
  };

  const updateRow = (idx: number, patch: Partial<SchemeRow>) => {
    if (!canEdit) return;
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const handleAddLesson = () => {
    if (!canEdit) return;
    const targetW =
      filterWeek === 'all' ? weekNumbers[weekNumbers.length - 1] ?? 1 : Number(filterWeek);
    const sameWeekRows = rows.filter((r) => r.w === targetW);
    const nextL = sameWeekRows.reduce((max, r) => Math.max(max, r.l), 0) + 1;

    setRows((prev) => [
      ...prev,
      {
        w: targetW,
        l: nextL,
        strand: '',
        sub: '',
        outcome: '',
        ex: '',
      },
    ]);
    setDirty(true);
  };

  const handleRemoveRow = (idx: number) => {
    if (!canEdit) return;
    setRows((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const handleAddSpecial = () => {
    if (!canEdit) return;
    if (!newSpecialLabel.trim() || !newSpecialFrom) {
      showError('Enter a label and start date for the calendar event.');
      return;
    }
    const toDate = newSpecialTo || newSpecialFrom;
    const entry: SchemeSpecialItem = {
      id: `sp_${Date.now().toString(36)}`,
      label: newSpecialLabel.trim(),
      from: newSpecialFrom,
      to: toDate,
      days: computeDays(newSpecialFrom, toDate),
      w: Math.max(1, Math.min(weeks, Number(newSpecialWeek) || 1)),
    };
    setSpecial((prev) => sortSpecialByDate([...prev, entry]));
    setNewSpecialLabel('');
    setNewSpecialFrom('');
    setNewSpecialTo('');
    setAddingSpecial(false);
    setDirty(true);
  };

  const handleRemoveSpecial = (id: string) => {
    if (!canEdit) return;
    setSpecial((prev) => prev.filter((item) => item.id !== id));
    setDirty(true);
  };

  const handleSaveLessonPlan = async (
    planKey: string,
    planData: LessonPlanData,
    silent = false
  ) => {
    if (!canEdit || !doc) return;
    setSavingPlan(true);
    try {
      const nextPlans = { ...plans, [planKey]: planData };
      const planCount = Object.values(nextPlans).filter(hasLessonPlanContent).length;
      setPlans(nextPlans);
      await saveDoc(doc.path, {
        plans: { [planKey]: planData },
        planCount,
        updated: Date.now(),
      });
      setLastSavedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      if (!silent) {
        showSuccess('Lesson plan saved.');
      }
    } catch (err) {
      showError(err);
    } finally {
      setSavingPlan(false);
    }
  };

  const handleToggleDosApproval = async (overrideRole?: string) => {
    if (!canApproveScheme || !profile || !doc) return;
    const nextApproved = status !== 'approved';
    if (nextApproved && isPlatformAdmin && !overrideRole) {
      setApproveSheetOpen(true);
      return;
    }

    setTogglingDos(true);
    try {
      const mySig = sigDocs.find((d) => d.path === `signatories/sig_${profile.id}`);
      const sigUrl = typeof mySig?.body?.dataUrl === 'string' ? mySig.body.dataUrl : null;
      const defaultRoleLabel =
        typeof mySig?.body?.roleLabel === 'string'
          ? mySig.body.roleLabel
          : profile.role === 'admin'
          ? 'Head Teacher'
          : 'Director of Studies (DOS)';
      const chosenRole = overrideRole || approvalRole;
      const roleLabel = isPlatformAdmin ? chosenRole : defaultRoleLabel;
      const rawName = profile.name || profile.username || 'Approver';
      const stampedName = isPlatformAdmin ? formatStampAuthor(rawName, chosenRole) : rawName;

      const patch = nextApproved
        ? {
            status: 'approved',
            dosApprovedBy: profile.id,
            dosApprovedName: stampedName,
            dosApprovedRole: roleLabel,
            dosSignature: sigUrl,
            dosApprovedAt: Date.now(),
            updated: Date.now(),
          }
        : {
            status: 'draft',
            dosApprovedBy: null,
            dosApprovedName: null,
            dosApprovedRole: null,
            dosSignature: null,
            dosApprovedAt: null,
            updated: Date.now(),
          };

      const saved = await saveDoc(doc.path, patch);
      if (saved) {
        setDoc(saved);
      } else {
        setDoc((prev) => (prev ? { ...prev, body: { ...prev.body, ...patch } } : prev));
      }
      setApproveSheetOpen(false);
      showSuccess(nextApproved ? 'Scheme approved and stamped with signature.' : 'DOS approval removed.');
    } catch (err) {
      showError(err);
    } finally {
      setTogglingDos(false);
    }
  };

  const handleRegenerateRows = async () => {
    if (!canEdit || !doc || !profile) return;
    setRegenerating(true);
    try {
      const regen = generateSchemeBody({
        owner: ownerId || profile.id,
        ownerName: ownerName || profile.name || profile.username,
        grade,
        subj,
        subjName,
        term,
        year,
        lpw,
        weeksFallback: weeks,
        revFallback: rev,
        books: noBook ? [] : books.length > 0 ? books : getDefaultReferenceBooks(grade, subj),
        noBook,
        libRefs,
        termCalendar,
        examDocs,
      });

      const planCount = Object.values(plans).filter(hasLessonPlanContent).length;
      const patch = {
        weeks: regen.weeks,
        lpw: regen.lpw,
        rev: regen.rev,
        half: regen.half,
        special: regen.special,
        rows: regen.rows,
        rowCount: regen.rows.length,
        planCount,
        updated: Date.now(),
      };

      const saved = await saveDoc(doc.path, patch);
      setRows(regen.rows);
      setSpecial(regen.special);
      setDirty(false);
      setConfirmRegenerate(false);
      if (saved) setDoc(saved);
      setLastSavedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      showSuccess('Scheme rows regenerated from term calendar.');
    } catch (err) {
      showError(err);
    } finally {
      setRegenerating(false);
    }
  };

  const handleDeleteScheme = async () => {
    if (!canEdit || !activeSchoolId || !doc) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', doc.path);
      if (error) throw error;
      showSuccess('Scheme of work deleted.');
      navigate('/teach/schemes', { replace: true });
    } catch (err) {
      showError(err);
      setDeleting(false);
    }
  };

  const [exportingPdf, setExportingPdf] = useState(false);

  const resolvedSubjectTeacher = useMemo(
    () =>
      resolveSubjectTeacherForDoc({
        grade,
        subjectCode: subj,
        subjectName: subjName,
        teachers: schoolTeachers,
        ownerId,
        ownerName,
        currentUser: profile,
      }),
    [grade, subj, subjName, schoolTeachers, ownerId, ownerName, profile]
  );

  const resolvedTeacherTsc = useMemo(() => {
    if (resolvedSubjectTeacher.id) {
      const matched = schoolTeachers.find((t) => String(t.id) === String(resolvedSubjectTeacher.id));
      if (matched?.tsc) return String(matched.tsc);
    }
    if (resolvedSubjectTeacher.id && profile?.id === resolvedSubjectTeacher.id && profile?.tsc) {
      return String(profile.tsc);
    }
    return '';
  }, [resolvedSubjectTeacher.id, schoolTeachers, profile?.id, profile?.tsc]);

  const schemeTemplateDoc = useMemo(
    () =>
      buildSchemeTemplateFromSchoolScheme({
        schoolName: brand.schoolName,
        schoolLogoUrl: brand.badgeUrl,
        schoolInitials: brand.initials,
        teacherName: resolvedSubjectTeacher.name,
        teacherTsc: resolvedTeacherTsc,
        learningArea: subjName,
        gradeLabel: formatGradeLabel(grade),
        term,
        year,
        rows,
        special: sortedSpecial,
        books: noBook ? [] : books,
        approverLabel: typeof body.dosApprovedRole === 'string' && body.dosApprovedRole.trim()
          ? body.dosApprovedRole.includes('DOS') || body.dosApprovedRole.toLowerCase().includes('director')
            ? 'DOS'
            : body.dosApprovedRole
          : 'DOS',
        approverName: dosApprovedName,
        approvedAt: dosApprovedAt,
        approverSignatureUrl: typeof body.dosSignature === 'string' ? body.dosSignature : null,
      }),
    [
      brand.schoolName,
      brand.badgeUrl,
      brand.initials,
      resolvedSubjectTeacher.name,
      resolvedTeacherTsc,
      subjName,
      grade,
      term,
      year,
      rows,
      sortedSpecial,
      noBook,
      books,
      body.dosApprovedRole,
      body.dosSignature,
      dosApprovedName,
      dosApprovedAt,
    ]
  );

  const groupedTemplateRows = useMemo(
    () => applyWeekGrouping(schemeTemplateDoc.rows),
    [schemeTemplateDoc.rows]
  );

  const handleDownloadSchemePdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const assets = await prepareSchemeTemplateAssets(schemeTemplateDoc);
      const blob = buildSchemeTemplatePdfBlob(schemeTemplateDoc, assets);
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = `${getSchemeFilenameSlug(schemeTemplateDoc)}.pdf`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      showSuccess('Scheme of work PDF downloaded.');
    } catch (err) {
      showError(err);
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintScheme = () => {
    flushSync(() => setPrintTarget(null));
    triggerPdfDownload(() => window.print());
  };

  const handlePrintSinglePlan = (row: SchemeRow, draftPlan: LessonPlanData) => {
    flushSync(() => setPrintTarget({ mode: 'single', row, plan: draftPlan }));
    triggerPdfDownload(() => window.print());
  };

  const handlePrintWeekPlans = (
    week: number,
    activeRow?: SchemeRow | null,
    draftPlan?: LessonPlanData | null
  ) => {
    const plansSnapshot: Record<string, LessonPlanData> = {
      ...plans,
      ...(activeRow && draftPlan
        ? { [getLessonPlanKey(activeRow.w, activeRow.l)]: draftPlan }
        : {}),
    };
    flushSync(() => setPrintTarget({ mode: 'week', week, plansSnapshot }));
    triggerPdfDownload(() => window.print());
  };

  const handlePrintTermPlans = (
    activeRow?: SchemeRow | null,
    draftPlan?: LessonPlanData | null
  ) => {
    const plansSnapshot: Record<string, LessonPlanData> = {
      ...plans,
      ...(activeRow && draftPlan
        ? { [getLessonPlanKey(activeRow.w, activeRow.l)]: draftPlan }
        : {}),
    };
    flushSync(() => setPrintTarget({ mode: 'term', plansSnapshot }));
    triggerPdfDownload(() => window.print());
  };

  const toggleLibraryRef = (libDoc: DocRecord<Record<string, unknown>>) => {
    if (!canEdit) return;
    const b = libDoc.body ?? {};
    const ref: SchemeLibRef = {
      path: libDoc.path,
      title: String(b.title ?? libDoc.path),
      kind: b.kind ? String(b.kind) : undefined,
      url: b.url ? String(b.url) : undefined,
      grade: b.grade ? String(b.grade) : undefined,
      subj: b.subj ? String(b.subj) : undefined,
    };
    setLibRefs((prev) => {
      const exists = prev.some((item) => item.path === ref.path);
      return exists ? prev.filter((item) => item.path !== ref.path) : [...prev, ref];
    });
    setDirty(true);
  };

  if (loading) {
    return <Skeleton variant="listRow" count={4} />;
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/teach/schemes')}
          className="btn-tonal !px-4 text-xs"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to schemes</span>
        </button>
        <QueryErrorBanner
          error={loadError}
          title="Could not load scheme of work"
          onRetry={() => void fetchScheme()}
        />
      </div>
    );
  }

  if (!doc) {
    return (
      <EmptyState
        icon={BookOpen}
        title="Scheme of work not found"
        description="This scheme may have been deleted or replaced."
        action={
          <button
            type="button"
            onClick={() => navigate('/teach/schemes')}
            className="btn-primary !min-h-[46px] !px-4 !rounded-[14px] !text-xs"
          >
            Back to schemes
          </button>
        }
      />
    );
  }

  if (!canView) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Access restricted"
        description="Only the scheme owner, DOS, or Head Teacher may open this scheme of work."
        action={
          <button
            type="button"
            onClick={() => navigate('/teach/schemes')}
            className="btn-primary !min-h-[46px] !px-4 !rounded-[14px] !text-xs"
          >
            Back to schemes
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* PRINT SHELL: Watermark, Letterhead & Footer */}
      <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

      <div
        className={`hidden print-only print-page-body text-slate-900 ${
          printTarget ? 'kicd-print-plan space-y-4' : 'kicd-print-scheme'
        }`}
      >
        {printTarget ? (
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle={
              printTarget.mode === 'single'
                ? `LESSON PLAN - ${formatGradeLabel(grade).toUpperCase()} - ${subjName.toUpperCase()} - ${term.toUpperCase()} ${year}`
                : printTarget.mode === 'week'
                ? `LESSON PLANS - WEEK ${printTarget.week} - ${formatGradeLabel(grade).toUpperCase()} - ${subjName.toUpperCase()}`
                : `LESSON PLANS - ${term.toUpperCase()} ${year} - ${formatGradeLabel(grade).toUpperCase()} - ${subjName.toUpperCase()}`
            }
            subtitle={`${brand.schoolName} · ${formatGradeLabel(grade)} · ${subjName}${
              subj && subjName.toUpperCase() !== subj.toUpperCase() ? ` (${subj})` : ''
            } · ${term} ${year}`.trim()}
            rightMeta={[
              resolvedSubjectTeacher.name ? `Teacher: ${resolvedSubjectTeacher.name}` : null,
              resolvedTeacherTsc ? `TSC No: ${resolvedTeacherTsc}` : null,
              status === 'approved'
                ? `Checked by: ${dosApprovedName || 'Head Teacher'}`
                : 'Draft',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ) : null}

        {printTarget?.mode === 'single' ? (
          <PrintableLessonPlanCard row={printTarget.row} plan={printTarget.plan} />
        ) : printTarget?.mode === 'week' ? (
          (() => {
            const weekRows = sortedRows
              .map((item) => item.row)
              .filter((r) => r.w === printTarget.week);
            const preparedCount = weekRows.filter((r) =>
              hasLessonPlanContent(getLessonPlan(printTarget.plansSnapshot, r.w, r.l))
            ).length;
            return (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-4 border border-slate-300 rounded-lg px-3 py-2 bg-slate-50">
                  <span>Week: {printTarget.week}</span>
                  <span>Lessons in week: {weekRows.length}</span>
                  <span>Plans prepared: {preparedCount}</span>
                </div>

                {weekRows.length === 0 ? (
                  <p className="text-slate-600">No lessons found for Week {printTarget.week}.</p>
                ) : (
                  weekRows.map((r) => {
                    const p = getLessonPlan(printTarget.plansSnapshot, r.w, r.l);
                    if (p && hasLessonPlanContent(p)) {
                      return (
                        <PrintableLessonPlanCard
                          key={`print-wk-${r.w}-${r.l}`}
                          row={r}
                          plan={p}
                        />
                      );
                    }
                    return (
                      <div
                        key={`print-wk-${r.w}-${r.l}`}
                        className="print-avoid-break border border-slate-300 rounded-lg p-3 space-y-1"
                      >
                        <p className="font-semibold">
                          Week {r.w}, Lesson {r.l} — {r.strand || '—'}
                          {r.sub ? ` (${r.sub})` : ''}
                        </p>
                        <p className="text-slate-600">{r.outcome || 'No outcome recorded.'}</p>
                        <p className="italic text-slate-500">Lesson plan not yet prepared.</p>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()
        ) : printTarget?.mode === 'term' ? (
          (() => {
            const termPlanned = sortedRows
              .map(({ row }) => ({
                row,
                plan: getLessonPlan(printTarget.plansSnapshot, row.w, row.l),
              }))
              .filter((entry): entry is { row: SchemeRow; plan: LessonPlanData } =>
                hasLessonPlanContent(entry.plan)
              );
            return (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-4 border border-slate-300 rounded-lg px-3 py-2 bg-slate-50">
                  <span>Prepared lesson plans: {termPlanned.length}</span>
                  <span>Total lessons in scheme: {sortedRows.length}</span>
                </div>

                {termPlanned.length === 0 ? (
                  <p className="text-slate-600">
                    No lesson plans have been prepared for this term yet.
                  </p>
                ) : (
                  termPlanned.map(({ row, plan }) => (
                    <PrintableLessonPlanCard
                      key={`print-term-${row.w}-${row.l}`}
                      row={row}
                      plan={plan}
                    />
                  ))
                )}
              </div>
            );
          })()
        ) : (
          <div>
            {/* PAGE 1: SINGLE-LINE FRAMED COVER PAGE (no watermark) */}
            <div className="scheme-cover-page">
              <div className="scheme-cover-inner">
                <p style={{ fontSize: '14pt', fontWeight: 700, letterSpacing: '0.5pt', color: '#222222', marginBottom: '26pt' }}>
                  SCHEME OF WORK
                </p>
                <div style={{ marginBottom: '18pt' }}>
                  <SchoolBadge
                    size={130}
                    badge={brand.badgeUrl}
                    name={brand.schoolName}
                    initials={brand.initials}
                  />
                </div>
                <p style={{ fontSize: '23pt', fontWeight: 700, textTransform: 'uppercase', marginBottom: '20pt', color: '#000000' }}>
                  {brand.schoolName}
                </p>
                <p style={{ fontSize: '13pt', marginBottom: '12pt' }}>
                  Teacher: {schemeTemplateDoc.teacherName || '—'}
                </p>
                <p style={{ fontSize: '13pt', marginBottom: '12pt' }}>
                  Learning area: {schemeTemplateDoc.learningArea} - {schemeTemplateDoc.gradeLabel}
                </p>
                <p style={{ fontSize: '13pt' }}>
                  {formatTermYearLabel(schemeTemplateDoc.term, schemeTemplateDoc.year)}
                </p>
              </div>
            </div>

            {/* PAGES 2..N: RUNNING HEADER + 10-COLUMN SOLID-BLACK-HEADER TABLE */}
            <p className="scheme-running-header">{getSchemeRunningHeader(schemeTemplateDoc)}</p>

            <table>
              <thead>
                <tr>
                  {SCHEME_COLUMNS.map((c) => (
                    <th key={c.key} style={{ width: `${(c.pct * 100).toFixed(1)}%` }}>
                      {c.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groupedTemplateRows.map((entry, idx) => {
                  if (entry.kind === 'milestone') {
                    return (
                      <tr key={`ms-${entry.week}-${idx}`} className="scheme-milestone-row">
                        <td style={{ textAlign: 'center' }}>
                          Week
                          <br />
                          {entry.week}
                        </td>
                        <td />
                        <td />
                        <td>{entry.title}</td>
                        <td colSpan={6}>{entry.dateRange}</td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={`ls-${entry.week}-${entry.lesson}-${idx}`}>
                      <td style={{ textAlign: 'center' }}>
                        {entry.showWeek === false ? '' : entry.week}
                      </td>
                      <td style={{ textAlign: 'center' }}>{entry.lesson}</td>
                      <td>{entry.strand}</td>
                      <td>{entry.subStrand}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.outcomes}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.experience}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.kiq}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.resources}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.assessment}</td>
                      <td style={{ whiteSpace: 'pre-line' }}>{entry.reflection}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* SIGNATURE & APPROVAL BLOCK */}
            <div className="kicd-print-sign-block" style={{ fontSize: '9.5pt', paddingTop: '14pt' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.3fr 0.7fr', gap: '12pt', alignItems: 'end', marginBottom: '18pt' }}>
                <p>Prepared by: {schemeTemplateDoc.teacherName || ''}</p>
                <p>Signature: ___________________________</p>
                <p>Date: {schemeTemplateDoc.preparedDate || '_____________'}</p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.3fr 0.7fr', gap: '12pt', alignItems: 'end' }}>
                <p>
                  Approved by ({schemeTemplateDoc.approverLabel || 'DOS'}):{' '}
                  {schemeTemplateDoc.approverName || ''}
                </p>
                <p>
                  Signature:{' '}
                  {schemeTemplateDoc.approverSignatureUrl ? (
                    <img
                      src={schemeTemplateDoc.approverSignatureUrl}
                      alt="Approver signature"
                      style={{ height: '22pt', display: 'inline-block', verticalAlign: 'bottom', marginLeft: '4pt' }}
                    />
                  ) : (
                    '___________________________'
                  )}
                </p>
                <p>Date: {schemeTemplateDoc.approvedDate || '_____________'}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {printTarget ? (
        <SchoolPrintFooter
          brand={brand}
          note={`${formatGradeLabel(grade)} ${subjName} · ${term} ${year}`}
        />
      ) : (
        <footer className="print-footer scheme-print-footer">
          <span className="text-left italic truncate" style={{ gridColumn: '1', paddingTop: '9pt' }}>
            {getSchemeFooterTitle(schemeTemplateDoc)}
          </span>
          <span className="text-center whitespace-nowrap font-bold" style={{ gridColumn: '2', alignSelf: 'start' }}>
            {PRODUCT_ATTRIBUTION}
          </span>
          <span className="text-right italic whitespace-nowrap print-page-counter" style={{ gridColumn: '3', paddingTop: '9pt' }} />
        </footer>
      )}

      <M3PullToRefresh onRefresh={fetchScheme}>
        <div className="space-y-4">
          {/* SCREEN HEADER */}
      <div className="no-print flex flex-col gap-3 w-full min-w-0">
        <div className="space-y-1.5 min-w-0 w-full">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleBack()}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to schemes</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              style={{ fontFamily: 'var(--font-head)' }}
              className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words"
            >
              {subjName}
              {subj && subjName.toUpperCase() !== subj.toUpperCase() ? ` (${subj})` : ''}
            </h2>

            <Pill
              tone={status === 'approved' ? 'ee' : 'neutral'}
              className="inline-flex items-center gap-1"
            >
              {status === 'approved' && <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>
                {status === 'approved'
                  ? dosApprovedName
                    ? `DOS approved (${dosApprovedName})`
                    : 'DOS approved'
                  : 'Draft'}
              </span>
            </Pill>
          </div>

          <p className="text-xs font-semibold text-[var(--mh-muted)] num">
            {[
              formatGradeLabel(grade),
              `${term} ${year}`.trim(),
              `${weeks} weeks`,
              `${lpw} lessons/wk`,
              `${sortedRows.length} lessons`,
              ownerName ? `Owner: ${ownerName}` : null,
              !canEdit ? 'Read-only (owner edits)' : null,
              lastSavedAt ? `Autosaved ${lastSavedAt}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        {/* Action Toolbar — wraps cleanly on all viewports so no button next to Print ever clips off-screen */}
        <div className="w-full min-w-0 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleDownloadSchemePdf()}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm shrink-0 disabled:opacity-60"
          >
            <Download className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <span>{exportingPdf ? 'Building PDF...' : 'Download scheme PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintScheme}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm shrink-0"
            aria-label="Print scheme of work"
          >
            <Printer className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <span>Print</span>
          </button>

          <button
            type="button"
            aria-expanded={lessonPlansDrawerOpen}
            aria-label={`Open lesson plans (${plannedEntries.length} prepared)`}
            onClick={() => setLessonPlansDrawerOpen(true)}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm num shrink-0"
          >
            <FileText className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <span>Lesson plans ({plannedEntries.length})</span>
          </button>

          {canApproveScheme && (
            <button
              type="button"
              disabled={togglingDos}
              onClick={() => void handleToggleDosApproval()}
              className={`min-h-[46px] px-4 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60 ${
                status === 'approved'
                  ? 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {!togglingDos && <Award className="h-4 w-4" aria-hidden="true" />}
              <span>
                {togglingDos
                  ? 'Updating...'
                  : status === 'approved'
                  ? 'Remove approval'
                  : 'Approve as DOS'}
              </span>
            </button>
          )}

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  setConfirmRegenerate(true);
                  setConfirmDelete(false);
                }}
                className="btn-tonal !px-3.5 text-xs sm:text-sm"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Regenerate rows</span>
              </button>

              <SaveButton
                saving={saving}
                idleLabel={dirty ? 'Save changes' : 'Saved'}
                savingLabel="Saving..."
                onClick={() =>
                  void persistChanges(rows, special, books, noBook, libRefs, plans, false)
                }
                icon={<Save className="h-4 w-4" aria-hidden="true" />}
              />

              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(true);
                  setConfirmRegenerate(false);
                }}
                aria-label="Delete scheme"
                className="min-h-[46px] px-3.5 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* SUMMARY TILES */}
      <StatGrid className="no-print">
        <StatTile icon={BookOpen} label="Lessons" value={sortedRows.length} />
        <StatTile icon={FileText} label="Plans prepared" value={plannedEntries.length} />
        <StatTile icon={CheckCircle2} label="Quality score" value={`${quality.scorePct}%`} />
      </StatGrid>

      {/* QUALITY CHECK BANNER */}
      <section
        aria-label="Scheme quality check"
        className={`no-print rounded-[20px] p-4 space-y-2.5 ${
          quality.level === 'good'
            ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
            : quality.level === 'warn'
            ? 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
            : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {quality.level === 'good' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : quality.level === 'warn' ? (
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <h3 style={{ fontFamily: 'var(--font-head)' }} className="text-sm font-bold">
              Quality check: {quality.headline}
            </h3>
          </div>
          <span className="text-xs font-extrabold num">
            Score {quality.scorePct}%
            {dosApprovedAt ? ` · Approved ${formatShortDate(dosApprovedAt)}` : ''}
          </span>
        </div>

        {quality.issues.length > 0 && (
          <ul className="list-disc list-inside space-y-0.5 text-xs font-semibold opacity-95">
            {quality.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}

        {quality.passed.length > 0 && (
          <p className="text-xs font-semibold opacity-85">
            {quality.passed.join(' · ')}
          </p>
        )}

        {status === 'approved' && typeof doc?.body?.dosSignature === 'string' && doc.body.dosSignature && (
          <div className="pt-2 border-t border-current/15 flex items-center justify-between gap-3">
            <div className="text-xs font-bold">
              <p>{dosApprovedName || 'DOS'} · {String(doc.body?.dosApprovedRole || 'Director of Studies')}</p>
              {dosApprovedAt && <p className="opacity-80">Approved {formatShortDate(dosApprovedAt)}</p>}
            </div>
            <img
              src={doc.body.dosSignature}
              alt="DOS Signature Stamp"
              className="h-10 w-auto max-w-[130px] object-contain bg-white rounded-[8px] px-2 py-0.5"
            />
          </div>
        )}
      </section>

      {/* LESSON PLANS OVERVIEW SHEET */}
      <Sheet
        open={lessonPlansDrawerOpen}
        onClose={() => setLessonPlansDrawerOpen(false)}
        title={`Lesson plans (${plannedEntries.length} prepared)`}
        subtitle="Open any lesson to write a CBC lesson plan, or export PDFs for a week or the whole term."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {sortedRows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLessonPlansDrawerOpen(false);
                  setPlanTarget(plannedEntries[0]?.row ?? sortedRows[0].row);
                }}
                className="btn-primary !min-h-[46px] !px-4 !rounded-[14px] !text-xs"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Open lesson plan editor</span>
              </button>
            )}

            {weekNumbers.length > 0 && (
              <div className="inline-flex items-center gap-1.5">
                <select
                  aria-label="Week for PDF export"
                  value={drawerPrintWeek}
                  onChange={(e) => setDrawerPrintWeek(Number(e.target.value))}
                  className="!min-h-[46px] !text-xs num"
                >
                  {weekNumbers.map((w) => (
                    <option key={w} value={w}>
                      Wk {w}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handlePrintWeekPlans(drawerPrintWeek)}
                  className="btn-tonal !px-3.5 text-xs"
                >
                  <Printer className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>Plans for this week</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => handlePrintTermPlans()}
              className="btn-tonal !px-3.5 text-xs"
            >
              <Printer className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>Plans for the whole term</span>
            </button>
          </div>

          {plannedEntries.length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)] py-2">
              No lesson plans have been filled in yet. Select Open lesson plan editor or any lesson row’s Plan button to create one.
            </p>
          ) : (
            <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
              {plannedEntries.map(({ row, plan }) => (
                <div
                  key={`lp-${row.w}-${row.l}`}
                  className="min-w-0 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                      W{row.w}·L{row.l} — {row.sub || row.strand}
                    </p>
                    <p className="text-xs text-[var(--mh-muted)] truncate">
                      {[
                        plan.date ? formatShortDate(plan.date) : null,
                        plan.duration || null,
                        plan.roll ? `Roll ${plan.roll}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Draft saved'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setLessonPlansDrawerOpen(false);
                        setPlanTarget(row);
                      }}
                      className="btn-tonal !min-h-[42px] !px-3 text-xs"
                    >
                      {canEdit ? 'Edit' : 'View'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintSinglePlan(row, plan)}
                      className="btn-primary !min-h-[42px] !px-3 !rounded-[14px] !text-xs"
                    >
                      PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Sheet>

      {/* SPECIAL WEEKS SORTED BY DATE */}
      <GlassCard as="section" padding="md" className="no-print space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={specialOpen}
            onClick={() => setSpecialOpen((prev) => !prev)}
            className="min-h-[48px] flex items-center gap-1.5 text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
          >
            {specialOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>Term calendar events, half-term & exams ({sortedSpecial.length})</span>
          </button>

          {canEdit && specialOpen && (
            <button
              type="button"
              onClick={() => setAddingSpecial((prev) => !prev)}
              className="btn-tonal !px-3.5 text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add date</span>
            </button>
          )}
        </div>

        {specialOpen && (
          <div className="space-y-2.5">
            {sortedSpecial.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">
                No half-term, holidays, or exam weeks recorded for this term.
              </p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)]">
                {sortedSpecial.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-bold text-[var(--mh-text)] break-words">
                        {item.label}
                      </p>
                      <p className="text-xs text-[var(--mh-muted)] num">
                        {formatShortDate(item.from)}
                        {item.to && item.to !== item.from
                          ? ` – ${formatShortDate(item.to)}`
                          : ''}{' '}
                        · {item.days} {item.days === 1 ? 'day' : 'days'} · Week {item.w}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSpecial(item.id)}
                        aria-label={`Remove ${item.label}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] text-[var(--mh-be)] shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canEdit && addingSpecial && (
              <div className="pt-3 border-t border-[var(--mh-line)] grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label className="mh-label block">Label</label>
                  <input
                    type="text"
                    value={newSpecialLabel}
                    onChange={(e) => setNewSpecialLabel(e.target.value)}
                    placeholder="e.g. Mid-Term Exams"
                    className="w-full !min-h-[44px] !text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="mh-label block">From</label>
                  <input
                    type="date"
                    value={newSpecialFrom}
                    onChange={(e) => setNewSpecialFrom(e.target.value)}
                    className="w-full !min-h-[44px] !text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="mh-label block">To</label>
                  <input
                    type="date"
                    value={newSpecialTo}
                    onChange={(e) => setNewSpecialTo(e.target.value)}
                    className="w-full !min-h-[44px] !text-xs"
                  />
                </div>
                <div className="flex items-end gap-1.5">
                  <div className="w-16 space-y-1">
                    <label className="mh-label block">Week</label>
                    <input
                      type="number"
                      min={1}
                      max={weeks}
                      value={newSpecialWeek}
                      onChange={(e) => setNewSpecialWeek(Number(e.target.value))}
                      className="w-full !min-h-[44px] !px-2 !text-xs num"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSpecial}
                    className="btn-primary flex-1 !min-h-[44px] !px-3 !rounded-[14px] !text-xs"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* REFERENCE BOOKS & LIBRARY RESOURCES (COLLAPSED BY DEFAULT) */}
      <GlassCard as="section" padding="md" className="no-print space-y-2.5">
        <button
          type="button"
          aria-expanded={booksOpen}
          onClick={() => setBooksOpen((prev) => !prev)}
          className="min-h-[48px] flex items-center gap-1.5 text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
        >
          {booksOpen ? (
            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            Reference books & library resources ({noBook && books.length === 0 ? 'No book' : books.length}{' '}
            {libRefs.length > 0 ? `+ ${libRefs.length} library` : ''})
          </span>
        </button>

        {booksOpen && (
          <div className="space-y-4 pt-1">
            {canEdit ? (
              <>
                <label className="flex items-center gap-2 text-xs font-bold text-[var(--mh-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noBook}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setNoBook(checked);
                      if (checked) setBooks([]);
                      setDirty(true);
                    }}
                    className="h-4 w-4 rounded accent-[var(--mh-primary)]"
                  />
                  <span>I don’t have a reference book</span>
                </label>

                {!noBook && (
                  <div className="space-y-1.5">
                    <label className="mh-label block">
                      Reference books (one per line)
                    </label>
                    <textarea
                      rows={3}
                      value={books.join('\n')}
                      onChange={(e) => {
                        setBooks(e.target.value.split('\n'));
                        setDirty(true);
                      }}
                      className="w-full !text-xs sm:!text-sm"
                    />
                  </div>
                )}

                {libraryDocs.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="mh-label">Linked library resources</p>
                    <div className="max-h-40 overflow-y-auto space-y-1 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/60 dark:bg-white/5 p-3">
                      {libraryDocs.map((ld) => {
                        const checked = libRefs.some((r) => r.path === ld.path);
                        return (
                          <label
                            key={ld.path}
                            className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-text)] cursor-pointer py-0.5"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLibraryRef(ld)}
                              className="h-3.5 w-3.5 rounded accent-[var(--mh-primary)]"
                            />
                            <span className="truncate">
                              {String(ld.body?.title ?? ld.path)}
                              {ld.body?.kind ? ` · ${String(ld.body.kind)}` : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2 text-xs sm:text-sm text-[var(--mh-text)]">
                {noBook && books.length === 0 ? (
                  <p>No reference textbook listed.</p>
                ) : books.length === 0 ? (
                  <p className="text-[var(--mh-muted)]">No reference books listed.</p>
                ) : (
                  <ul className="list-disc list-inside space-y-1">
                    {books.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}

                {libRefs.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <p className="mh-label">Library resources</p>
                    <ul className="list-disc list-inside space-y-1 text-xs">
                      {libRefs.map((ref) => {
                        const safe = getSafeExternalUrl(ref.url);
                        return (
                          <li key={ref.path}>
                            {safe ? (
                              <a
                                href={safe}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[var(--mh-primary)] underline"
                              >
                                {ref.title}
                              </a>
                            ) : (
                              ref.title
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* WEEK FILTER & ADD LESSON BAR */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <label htmlFor="scheme-week-filter" className="mh-label">
            Week
          </label>
          <select
            id="scheme-week-filter"
            value={filterWeek}
            onChange={(e) => setFilterWeek(e.target.value)}
            className="!min-h-[46px] !text-xs sm:!text-sm num"
          >
            <option value="all">All weeks ({sortedRows.length})</option>
            {weekNumbers.map((w) => (
              <option key={w} value={String(w)}>
                Week {w}
              </option>
            ))}
          </select>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={handleAddLesson}
            className="btn-tonal !px-4 text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add a lesson</span>
          </button>
        )}
      </div>

      {/* EDITABLE ROWS: MOBILE STACK (< md) */}
      <GlassCard padding="none" className="no-print md:hidden divide-y divide-[var(--mh-line)]">
        {visibleRows.length === 0 ? (
          <p className="p-6 text-center text-xs text-[var(--mh-muted)]">
            No lessons in this view.
          </p>
        ) : (
          visibleRows.map(({ row, idx }) => {
            const planData = getLessonPlan(plans, row.w, row.l);
            const hasPlan = hasLessonPlanContent(planData);
            return (
              <div key={`mob-${idx}`} className="p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="mh-label flex items-center gap-1">
                      <span>Wk</span>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        disabled={!canEdit}
                        value={row.w}
                        onChange={(e) =>
                          updateRow(idx, { w: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-14 !min-h-[42px] !px-2 !text-xs num"
                      />
                    </label>
                    <label className="mh-label flex items-center gap-1">
                      <span>Lsn</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        disabled={!canEdit}
                        value={row.l}
                        onChange={(e) =>
                          updateRow(idx, { l: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-14 !min-h-[42px] !px-2 !text-xs num"
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPlanTarget(row)}
                      className={
                        hasPlan
                          ? 'btn-primary !min-h-[42px] !px-3.5 !rounded-[14px] !text-xs'
                          : 'btn-tonal !min-h-[42px] !px-3.5 text-xs'
                      }
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      <span>{hasPlan ? 'Plan ✓' : 'Plan'}</span>
                    </button>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        aria-label={`Remove week ${row.w} lesson ${row.l}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] text-[var(--mh-be)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={row.strand}
                    onChange={(e) => updateRow(idx, { strand: e.target.value })}
                    placeholder="Strand"
                    aria-label="Strand"
                    className="w-full !min-h-[40px] !text-xs font-bold"
                  />
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={row.sub}
                    onChange={(e) => updateRow(idx, { sub: e.target.value })}
                    placeholder="Sub-strand"
                    aria-label="Sub-strand"
                    className="w-full !min-h-[40px] !text-xs"
                  />
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={row.outcome}
                    onChange={(e) => updateRow(idx, { outcome: e.target.value })}
                    placeholder="Specific learning outcome"
                    aria-label="Specific learning outcome"
                    className="w-full !min-h-0 !p-2.5 !text-xs"
                  />
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={row.ex}
                    onChange={(e) => updateRow(idx, { ex: e.target.value })}
                    placeholder="Learning experiences / exercises"
                    aria-label="Learning experiences"
                    className="w-full !min-h-0 !p-2.5 !text-xs"
                  />
                </div>
              </div>
            );
          })
        )}
      </GlassCard>

      {/* EDITABLE ROWS: DESKTOP TABLE (md+) */}
      <GlassCard padding="none" className="no-print hidden md:block overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--mh-line)] text-[var(--mh-muted)]">
              <th className="py-3 px-2.5 font-bold w-14">Wk</th>
              <th className="py-3 px-2.5 font-bold w-14">Lsn</th>
              <th className="py-3 px-2.5 font-bold w-40">Strand</th>
              <th className="py-3 px-2.5 font-bold w-40">Sub-strand</th>
              <th className="py-3 px-2.5 font-bold">Specific learning outcome</th>
              <th className="py-3 px-2.5 font-bold w-52">Learning experiences / Ref</th>
              <th className="py-3 px-2.5 font-bold w-24 text-right">Lesson plan</th>
              {canEdit && <th className="py-3 px-2.5 w-10" aria-label="Remove" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--mh-line)]">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={canEdit ? 8 : 7}
                  className="py-8 text-center text-[var(--mh-muted)]"
                >
                  No lessons in this view.
                </td>
              </tr>
            ) : (
              visibleRows.map(({ row, idx }) => {
                const planData = getLessonPlan(plans, row.w, row.l);
                const hasPlan = hasLessonPlanContent(planData);
                return (
                  <tr key={`desk-${idx}`} className="align-top">
                    <td className="p-2">
                      <input
                        type="number"
                        min={1}
                        max={24}
                        disabled={!canEdit}
                        value={row.w}
                        onChange={(e) =>
                          updateRow(idx, { w: Math.max(1, Number(e.target.value) || 1) })
                        }
                        aria-label="Week number"
                        className="w-12 !min-h-[40px] !px-2 !text-xs num"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={1}
                        max={15}
                        disabled={!canEdit}
                        value={row.l}
                        onChange={(e) =>
                          updateRow(idx, { l: Math.max(1, Number(e.target.value) || 1) })
                        }
                        aria-label="Lesson number"
                        className="w-12 !min-h-[40px] !px-2 !text-xs num"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={row.strand}
                        onChange={(e) => updateRow(idx, { strand: e.target.value })}
                        placeholder="Strand"
                        aria-label="Strand"
                        className="w-full !min-h-[40px] !px-2.5 !text-xs font-bold"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={row.sub}
                        onChange={(e) => updateRow(idx, { sub: e.target.value })}
                        placeholder="Sub-strand"
                        aria-label="Sub-strand"
                        className="w-full !min-h-[40px] !px-2.5 !text-xs"
                      />
                    </td>
                    <td className="p-2">
                      <textarea
                        rows={2}
                        disabled={!canEdit}
                        value={row.outcome}
                        onChange={(e) => updateRow(idx, { outcome: e.target.value })}
                        placeholder="Specific learning outcome"
                        aria-label="Specific learning outcome"
                        className="w-full !min-h-0 !p-2 !text-xs"
                      />
                    </td>
                    <td className="p-2">
                      <textarea
                        rows={2}
                        disabled={!canEdit}
                        value={row.ex}
                        onChange={(e) => updateRow(idx, { ex: e.target.value })}
                        placeholder="Learning experiences / exercises"
                        aria-label="Learning experiences"
                        className="w-full !min-h-0 !p-2 !text-xs"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => setPlanTarget(row)}
                        className={
                          hasPlan
                            ? 'btn-primary !min-h-[42px] !px-3 !rounded-[14px] !text-xs whitespace-nowrap'
                            : 'btn-tonal !min-h-[42px] !px-3 text-xs whitespace-nowrap'
                        }
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{hasPlan ? 'Edit plan' : 'Plan'}</span>
                      </button>
                    </td>
                    {canEdit && (
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          aria-label={`Remove week ${row.w} lesson ${row.l}`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[14px] text-[var(--mh-be)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </GlassCard>
        </div>
      </M3PullToRefresh>

      <ConfirmSheet
        open={Boolean(canEdit && confirmRegenerate)}
        onClose={() => {
          if (!regenerating) setConfirmRegenerate(false);
        }}
        onConfirm={() => void handleRegenerateRows()}
        title="Regenerate all scheme rows?"
        description="This rebuilds lesson rows from the latest Term calendar and Reference books. Saved lesson plans will be kept."
        confirmLabel="Confirm regenerate"
        busy={regenerating}
      />

      <ConfirmSheet
        open={Boolean(canEdit && confirmDelete)}
        onClose={() => {
          if (!deleting) setConfirmDelete(false);
        }}
        onConfirm={() => void handleDeleteScheme()}
        title="Delete this scheme of work permanently?"
        description="All lesson rows and lesson plans inside this scheme will be deleted."
        confirmLabel="Delete scheme"
        destructive
        busy={deleting}
      />

      <Sheet
        open={Boolean(isPlatformAdmin && canApproveScheme && approveSheetOpen)}
        onClose={() => {
          if (!togglingDos) setApproveSheetOpen(false);
        }}
        title="Approve & stamp scheme"
        subtitle="Select the role label that appears on this scheme's approval stamp."
      >
        <div className="space-y-4">
          <AdminApprovalRolePicker
            visible={isPlatformAdmin}
            value={approvalRole}
            onChange={setApprovalRole}
            label="Approve & stamp scheme as"
          />
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={togglingDos}
              onClick={() => setApproveSheetOpen(false)}
              className="btn-tonal !min-h-[46px] !px-4 text-sm"
            >
              Cancel
            </button>
            <SaveButton
              type="button"
              saving={togglingDos}
              onClick={() => void handleToggleDosApproval(approvalRole)}
              idleLabel="Approve & stamp"
              savingLabel="Stamping..."
              className="!min-h-[46px] !px-5 text-sm"
            />
          </div>
        </div>
      </Sheet>

      {/* LESSON PLAN MODAL */}
      {planTarget && (
        <SchemeLessonPlanModal
          rows={sortedRows.map((x) => x.row)}
          activeRow={planTarget}
          plans={plans}
          grade={grade}
          subjName={subjName}
          term={term}
          year={year}
          classRollCount={classRollCount}
          schoolSettings={(settingsDoc?.body ?? null) as Record<string, unknown> | null}
          canEdit={canEdit}
          saving={savingPlan}
          onSelectLesson={(r) => setPlanTarget(r)}
          onClose={() => setPlanTarget(null)}
          onSave={handleSaveLessonPlan}
          onPrintSingle={handlePrintSinglePlan}
          onPrintWeek={handlePrintWeekPlans}
          onPrintTerm={handlePrintTermPlans}
        />
      )}
    </div>
  );
}
