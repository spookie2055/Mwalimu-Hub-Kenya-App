import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Calendar,
  Check,
  CheckCircle2,
  Eraser,
  Eye,
  Link2,
  LockOpen,
  Pencil,
  PenTool,
  Plus,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { QueryErrorBanner } from '../QueryErrorBanner';
import { AdminApprovalRolePicker } from './AdminApprovalRolePicker';
import { ShareParentPortalSheet } from './ShareParentPortalSheet';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { formatStampAuthor } from '../../lib/approvalRoles';
import { LOWER_PRIMARY_SUBJECTS, UPPER_PRIMARY_SUBJECTS } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import { buildParentPortalUrl, syncExamToParentPortal } from '../../lib/portalSync';
import {
  getExamApprovalInfo,
  getExamTimestamp,
  getExamVisibility,
  type ExamVisibility,
} from '../../lib/resultsHelpers';
import { fetchAllRows, supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  isDosOfficer,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import {
  EXAM_CATEGORY_LABELS,
  inferExamCategory,
  type ExamCategory,
} from '../../lib/weightedProgress';
import type { DocRecord } from '../../types/app';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  type PillTone,
} from '../ui';

const DEFAULT_CBC_GRADES = [
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
];

const JSS_AND_EXTRA_SUBJECTS = [
  'INT',
  'CAS',
  'PRE',
  'IRE',
  'FRE',
  'COM',
  'HSc',
  'ART',
  'MUS',
] as const;

const VISIBILITY_META: Record<
  ExamVisibility,
  { label: string; tone: PillTone }
> = {
  draft: {
    label: 'Draft (hidden)',
    tone: 'ae',
  },
  teachers: {
    label: 'Teachers only',
    tone: 'me',
  },
  all: {
    label: 'Learners and teachers',
    tone: 'ee',
  },
};

// [10] Exam scope modes mapped cleanly into exam grades[] + metadata
export type ExamScopeMode = 'single' | 'multiple' | 'school' | 'level' | 'custom';
export type CbcSchoolLevel = 'lower' | 'upper' | 'jss';

const SCOPE_MODE_LABELS: Record<ExamScopeMode, string> = {
  single: 'Single class',
  multiple: 'Multiple classes',
  school: 'Whole school',
  level: 'By CBC level',
  custom: 'Custom selection',
};

const CBC_LEVEL_LABELS: Record<CbcSchoolLevel, string> = {
  lower: 'Lower Primary (PP1–Grade 3)',
  upper: 'Upper Primary (Grade 4–6)',
  jss: 'Junior School / JSS (Grade 7–9)',
};

function matchesCbcLevel(gradeStr: string, level: CbcSchoolLevel): boolean {
  const norm = gradeStr.trim().toLowerCase();
  if (level === 'lower') {
    if (norm.startsWith('pp')) return true;
    const m = norm.match(/\d+/);
    const n = m ? Number(m[0]) : 0;
    return n >= 1 && n <= 3;
  }
  if (level === 'upper') {
    const m = norm.match(/\d+/);
    const n = m ? Number(m[0]) : 0;
    return n >= 4 && n <= 6;
  }
  const m = norm.match(/\d+/);
  const n = m ? Number(m[0]) : 0;
  return n >= 7 && n <= 9;
}

export function ExamsManagerSection() {
  const navigate = useNavigate();
  const { profile, activeSchool, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();
  const {
    docs: examDocs,
    loading: loadingExams,
    error: examsError,
    refetch: refetchExams,
  } = useDocs('exams');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: markDocs, refetch: refetchMarks } = useDocs('marks');
  const { docs: schoolDocs } = useDocs('school');
  const { docs: sigDocs } = useDocs('signatories');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const isDos = useMemo(
    () => isDosOfficer(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const mySignatureDoc = useMemo(
    () =>
      profile
        ? sigDocs.find((d) => d.path === `signatories/sig_${profile.id}`) ?? null
        : null,
    [sigDocs, profile]
  );
  const savedSignatureUrl =
    typeof mySignatureDoc?.body?.dataUrl === 'string' ? mySignatureDoc.body.dataUrl : null;

  // [UX] Collapsed create-exam modal state + [10] Exam Scope & Subjects state
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ExamCategory>('exam');
  const [scopeMode, setScopeMode] = useState<ExamScopeMode>('multiple');
  const [scopeLevel, setScopeLevel] = useState<CbcSchoolLevel>('jss');
  const [selectedGrades, setSelectedGrades] = useState<string[] | null>(null);
  const [subjectMode, setSubjectMode] = useState<'full' | 'selected'>('full');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit participating classes & category sheet
  const [editScopeTarget, setEditScopeTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [editScopeGrades, setEditScopeGrades] = useState<string[]>([]);
  const [editScopeCategory, setEditScopeCategory] = useState<ExamCategory>('exam');
  const [savingScope, setSavingScope] = useState(false);

  // Inline rename state
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Visibility, Publish signature, Reopen & delete confirmation sheets
  const [pendingVisChange, setPendingVisChange] = useState<{
    doc: DocRecord<Record<string, unknown>>;
    nextVis: ExamVisibility;
  } | null>(null);
  const [publishTarget, setPublishTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [publishVis, setPublishVis] = useState<ExamVisibility>('all');
  const [signatoryName, setSignatoryName] = useState('');
  const [approvalRole, setApprovalRole] = useState('Platform Admin');
  const [hasSigStroke, setHasSigStroke] = useState(false);
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingSigRef = useRef(false);

  const [reopenTarget, setReopenTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [sharePortalTarget, setSharePortalTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const availableGradeChoices = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        add(String(doc.body.grade));
      }
    }
    for (const entry of getAssignEntries(profile)) {
      add(entry.grade);
    }
    DEFAULT_CBC_GRADES.forEach(add);
    return sortGrades(Array.from(map.values()));
  }, [learnerDocs, profile]);

  const learnerCountByGrade = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        const key = normalizeGradeKey(String(doc.body.grade));
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [learnerDocs]);

  const gradesWithLearners = useMemo(
    () =>
      availableGradeChoices.filter(
        (g) => (learnerCountByGrade.get(normalizeGradeKey(g)) ?? 0) > 0
      ),
    [availableGradeChoices, learnerCountByGrade]
  );

  const activeNewGrades = useMemo(() => {
    if (scopeMode === 'school') {
      return gradesWithLearners.length > 0 ? gradesWithLearners : availableGradeChoices;
    }
    if (scopeMode === 'level') {
      return availableGradeChoices.filter((g) => matchesCbcLevel(g, scopeLevel));
    }
    if (scopeMode === 'single') {
      const first = selectedGrades?.[0] ?? gradesWithLearners[0] ?? availableGradeChoices[0];
      return first ? [first] : [];
    }
    return selectedGrades ?? [];
  }, [scopeMode, scopeLevel, selectedGrades, gradesWithLearners, availableGradeChoices]);

  const sortedExams = useMemo(() => {
    return [...examDocs].sort((a, b) => getExamTimestamp(b) - getExamTimestamp(a));
  }, [examDocs]);

  const clearSignaturePad = useCallback(() => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSigStroke(false);
  }, []);

  const availableSubjectChoices = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const addSubj = (raw: string) => {
      const code = raw.trim().toUpperCase();
      if (code && !seen.has(code)) {
        seen.add(code);
        list.push(code);
      }
    };
    LOWER_PRIMARY_SUBJECTS.forEach(addSubj);
    UPPER_PRIMARY_SUBJECTS.forEach(addSubj);
    JSS_AND_EXTRA_SUBJECTS.forEach(addSubj);
    for (const entry of getAssignEntries(profile)) {
      entry.subjects.forEach(addSubj);
    }
    for (const mDoc of markDocs) {
      const vObj = mDoc.body?.v;
      if (vObj && typeof vObj === 'object') {
        Object.keys(vObj as Record<string, unknown>).forEach(addSubj);
      }
    }
    selectedSubjects.forEach(addSubj);
    return list;
  }, [profile, markDocs, selectedSubjects]);

  useEffect(() => {
    if (publishTarget) {
      setSignatoryName(
        profile?.name ||
          profile?.username ||
          (isDos ? 'Director of Studies' : 'Head Teacher')
      );
      setApprovalRole(isPlatformAdmin ? 'Platform Admin' : isDos ? 'Director of Studies (DOS)' : 'Head Teacher');
      const existingVis = getExamVisibility(publishTarget.body);
      setPublishVis(existingVis === 'teachers' ? 'teachers' : 'all');
      setHasSigStroke(false);
      const timer = window.setTimeout(() => clearSignaturePad(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [publishTarget, profile?.name, profile?.username, isDos, isPlatformAdmin, clearSignaturePad]);

  const toggleCreateGrade = (g: string) => {
    if (scopeMode === 'single') {
      setSelectedGrades([g]);
      return;
    }
    const current = selectedGrades ?? [];
    const exists = current.includes(g);
    setSelectedGrades(
      exists ? current.filter((x) => x !== g) : sortGrades([...current, g])
    );
  };

  const openCreateSheet = () => {
    setNewTitle('');
    setNewCategory('exam');
    setScopeMode('multiple');
    setScopeLevel('jss');
    setSelectedGrades(
      gradesWithLearners.length > 0 ? [...gradesWithLearners] : []
    );
    setSubjectMode('full');
    setSelectedSubjects([]);
    setCustomSubjectInput('');
    setCreateOpen(true);
  };

  const openEditScopeSheet = (doc: DocRecord<Record<string, unknown>>) => {
    const body = doc.body ?? {};
    const existingGrades = Array.isArray(body.grades)
      ? (body.grades as unknown[]).map(String).filter(Boolean).map(formatGradeLabel)
      : [];
    setEditScopeTarget(doc);
    setEditScopeGrades(
      existingGrades.length > 0 ? sortGrades(existingGrades) : [...gradesWithLearners]
    );
    setEditScopeCategory(inferExamCategory(body));
  };

  const toggleEditScopeGrade = (g: string) => {
    setEditScopeGrades((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : sortGrades([...prev, g])
    );
  };

  const handleSaveEditScope = async (e: FormEvent) => {
    e.preventDefault();
    if (!editScopeTarget) return;
    if (editScopeGrades.length === 0) {
      showError('Select at least one class involved in this exam.');
      return;
    }
    setSavingScope(true);
    try {
      const nextMode: ExamScopeMode =
        editScopeGrades.length === 1
          ? 'single'
          : editScopeGrades.length === gradesWithLearners.length && gradesWithLearners.length > 0
          ? 'school'
          : 'multiple';
      await saveDoc(editScopeTarget.path, {
        grades: editScopeGrades,
        scopeMode: nextMode,
        scopeLabel:
          editScopeGrades.length === 1
            ? editScopeGrades[0]
            : `${editScopeGrades.length} classes`,
        category: editScopeCategory,
      });
      setEditScopeTarget(null);
      showSuccess('Participating classes and assessment type updated.');
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setSavingScope(false);
    }
  };

  const toggleCreateSubject = (code: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
  };

  const addCustomSubject = () => {
    const clean = customSubjectInput.trim().toUpperCase().slice(0, 12);
    if (!clean) return;
    setSelectedSubjects((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setCustomSubjectInput('');
  };

  const handleCreateExam = async (e: FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) {
      showError('Enter an exam title.');
      return;
    }
    if (activeNewGrades.length === 0) {
      showError('Select at least one class in the exam scope.');
      return;
    }
    if (subjectMode === 'selected' && selectedSubjects.length === 0) {
      showError('Pick at least one subject or choose Full exam (All subjects).');
      return;
    }

    setCreating(true);
    try {
      const examId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      const scopeLabel =
        scopeMode === 'school'
          ? 'Whole school'
          : scopeMode === 'level'
          ? CBC_LEVEL_LABELS[scopeLevel]
          : scopeMode === 'single'
          ? activeNewGrades[0]
          : `${activeNewGrades.length} classes`;

      await saveDoc(`exams/${examId}`, {
        id: examId,
        title,
        category: newCategory,
        closed: false,
        vis: 'draft',
        created: new Date().toISOString(),
        grades: activeNewGrades,
        scopeMode,
        scopeLevel: scopeMode === 'level' ? scopeLevel : null,
        scopeLabel,
        subjectMode,
        subjects: subjectMode === 'selected' ? selectedSubjects : [],
      });

      setNewTitle('');
      setCreateOpen(false);
      showSuccess('Exam created as Draft (hidden).');
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setCreating(false);
    }
  };

  const startInlineRename = (doc: DocRecord<Record<string, unknown>>) => {
    setReopenTarget(null);
    setDeleteTarget(null);
    setPublishTarget(null);
    setPendingVisChange(null);
    setRenamingPath(doc.path);
    setRenameDraft(String(doc.body?.title ?? doc.body?.name ?? ''));
  };

  const saveInlineRename = async (doc: DocRecord<Record<string, unknown>>) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      showError('Exam title cannot be empty.');
      return;
    }
    setBusyPath(doc.path);
    try {
      await saveDoc(doc.path, { title: trimmed });
      setRenamingPath(null);
      showSuccess('Exam renamed.');
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleRenameKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    doc: DocRecord<Record<string, unknown>>
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveInlineRename(doc);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setRenamingPath(null);
    }
  };

  const dispatchReleaseAlertAndSync = useCallback(
    async (examDoc: DocRecord<Record<string, unknown>>) => {
      if (!activeSchoolId) return;
      const examId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
      const title = String(examDoc.body?.title ?? examDoc.body?.name ?? examId);
      let syncedSlug: string | undefined;

      try {
        const synced = await syncExamToParentPortal({
          schoolId: activeSchoolId,
          activeSchool,
          schoolDocs,
          examDoc,
          learnerDocs,
          markDocs,
        });
        syncedSlug = synced.slug;
      } catch {
        // Non-blocking sync retry available in Share sheet
      }

      const portalUrl = buildParentPortalUrl(activeSchoolId, examId, title, syncedSlug);

      try {
        await saveDoc(`notices/ntc_rel_${examId}`, {
          title: `Results Released: ${title}`,
          text: `${title} — Mwalimu Hub Results View Link: ${portalUrl}. Parents can open this link and enter their child's Admission Number to view and download the PDF report card.`,
          aud: 'all',
          by: profile?.id ?? 'admin',
          byName:
            profile?.name ||
            profile?.username ||
            (isDos ? 'Director of Studies' : 'Head Teacher'),
          byRoleLabel: isDos ? 'Director of Studies (DOS)' : 'Head Teacher',
          role: profile?.role ?? 'admin',
          portalUrl,
          examId,
          ts: Date.now(),
        });
      } catch {
        // Non-blocking alert notice write
      }
    },
    [activeSchoolId, activeSchool, schoolDocs, learnerDocs, markDocs, profile, isDos]
  );

  const handleConfirmPublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!publishTarget) return;
    const rawApprover = signatoryName.trim();
    if (!rawApprover) {
      showError('Enter the DOS / Academic Lead name to sign approval.');
      return;
    }
    const approver = isPlatformAdmin
      ? formatStampAuthor(rawApprover, approvalRole)
      : rawApprover;

    let signatureDataUrl: string | null = null;
    if (hasSigStroke && sigCanvasRef.current) {
      signatureDataUrl = sigCanvasRef.current.toDataURL('image/png');
    } else if (savedSignatureUrl) {
      signatureDataUrl = savedSignatureUrl;
    }

    const nowIso = new Date().toISOString();
    const publishedTargetCopy = publishTarget;
    const chosenVis = publishVis;
    setBusyPath(publishTarget.path);
    try {
      await saveDoc(publishTarget.path, {
        closed: true,
        vis: chosenVis,
        visExplicit: true,
        closed_at: nowIso,
        publishedBy: approver,
        publishedRoleLabel: isPlatformAdmin ? approvalRole : isDos ? 'Director of Studies (DOS)' : 'Head Teacher',
        publishedById: profile?.id ?? null,
        publishedAt: nowIso,
        publishedSignature: signatureDataUrl,
      });
      setPublishTarget(null);
      if (chosenVis === 'all') {
        await dispatchReleaseAlertAndSync({
          ...publishedTargetCopy,
          body: {
            ...(publishedTargetCopy.body ?? {}),
            closed: true,
            vis: 'all',
            publishedBy: approver,
            publishedAt: nowIso,
          },
        });
      }
      showSuccess(
        chosenVis === 'all'
          ? 'Exam published, alert sent, and Parent PDF link synced.'
          : chosenVis === 'teachers'
          ? 'Exam published for teachers only.'
          : 'Exam published as Draft (hidden).'
      );
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleQuickReleaseAll = async (doc: DocRecord<Record<string, unknown>>) => {
    setBusyPath(doc.path);
    try {
      await saveDoc(doc.path, { vis: 'all' });
      await dispatchReleaseAlertAndSync({
        ...doc,
        body: { ...(doc.body ?? {}), vis: 'all' },
      });
      showSuccess('Exam results released, alert sent, and Parent PDF link synced.');
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmVisChange = async () => {
    if (!pendingVisChange) return;
    const { doc, nextVis } = pendingVisChange;
    setBusyPath(doc.path);
    try {
      await saveDoc(doc.path, { vis: nextVis, visExplicit: true });
      setPendingVisChange(null);
      if (nextVis === 'all' && doc.body?.closed === true) {
        await dispatchReleaseAlertAndSync({
          ...doc,
          body: { ...(doc.body ?? {}), vis: 'all' },
        });
        showSuccess('Results released, alert sent, and Parent PDF link synced.');
      } else {
        showSuccess(`Visibility updated to "${VISIBILITY_META[nextVis].label}".`);
      }
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmReopen = async () => {
    if (!reopenTarget) return;
    setBusyPath(reopenTarget.path);
    try {
      await saveDoc(reopenTarget.path, {
        closed: false,
        publishedBy: null,
        publishedById: null,
        publishedAt: null,
        publishedSignature: null,
      });
      setReopenTarget(null);
      showSuccess('Exam reopened and recorded in the audit log.');
      await refetchExams();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !activeSchoolId) return;
    const examId = String(deleteTarget.body?.id ?? getDocIdFromPath(deleteTarget.path));
    setBusyPath(deleteTarget.path);
    try {
      // Collect every marks doc where body.e equals this exam id
      const allMarks = await fetchAllRows<DocRecord<Record<string, unknown>>>((from, to) =>
        supabase
          .from('docs')
          .select('school, path, coll, body')
          .eq('school', activeSchoolId)
          .eq('coll', 'marks')
          .range(from, to)
      );

      const markPathsToDelete = allMarks
        .filter((m) => String(m.body?.e ?? '') === examId)
        .map((m) => m.path);

      const allPathsToDelete = Array.from(new Set([deleteTarget.path, ...markPathsToDelete]));

      for (let i = 0; i < allPathsToDelete.length; i += 100) {
        const batch = allPathsToDelete.slice(i, i + 100);
        const { error } = await supabase
          .from('docs')
          .delete()
          .eq('school', activeSchoolId)
          .in('path', batch);
        if (error) throw error;
      }

      setDeleteTarget(null);
      showSuccess(
        markPathsToDelete.length > 0
          ? `Exam and ${markPathsToDelete.length} marks record${
              markPathsToDelete.length === 1 ? '' : 's'
            } deleted.`
          : 'Exam deleted.'
      );
      await Promise.all([refetchExams(), refetchMarks()]);
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const deleteTargetTitle = deleteTarget
    ? String(deleteTarget.body?.title ?? deleteTarget.body?.name ?? 'this exam')
    : '';
  const reopenTargetTitle = reopenTarget
    ? String(reopenTarget.body?.title ?? reopenTarget.body?.name ?? 'this exam')
    : '';
  const publishTargetTitle = publishTarget
    ? String(publishTarget.body?.title ?? publishTarget.body?.name ?? 'this exam')
    : '';
  const todayLabel = new Date().toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const getSigCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getSigCoords(e);
    ctx.strokeStyle = '#0d1b5e';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingSigRef.current = true;
    setHasSigStroke(true);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getSigCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleSigPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current) return;
    isDrawingSigRef.current = false;
    try {
      sigCanvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Exams
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Create scoped exams, publish or reopen marks entry, or delete exams with their marks
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="me" className="num">
            {sortedExams.length} {sortedExams.length === 1 ? 'exam' : 'exams'}
          </Pill>
          <button
            type="button"
            onClick={() => navigate('/teach/results?tab=progress')}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
          >
            <Link2 className="h-4 w-4" aria-hidden="true" />
            <span>Link averages</span>
          </button>
          {/* [UX] Collapsed Create Exam Form button */}
          <button
            type="button"
            onClick={openCreateSheet}
            className="btn-primary !min-h-[44px] !px-4 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New exam</span>
          </button>
        </div>
      </div>

      {examsError && (
        <QueryErrorBanner
          error={examsError}
          title="Could not load exams"
          onRetry={() => void refetchExams()}
        />
      )}

      {loadingExams ? (
        <Skeleton variant="listRow" count={3} />
      ) : sortedExams.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title="No exams created yet"
          description="Enter an exam title above to start marks entry."
        />
      ) : (
        <div className="space-y-2.5">
          {sortedExams.map((doc) => {
            const body = doc.body ?? {};
            const title = String(body.title ?? body.name ?? 'Untitled exam');
            const isClosed = body.closed === true;
            const vis = getExamVisibility(body);
            const visMeta = VISIBILITY_META[vis];
            const approval = getExamApprovalInfo(body);
            const grades = Array.isArray(body.grades)
              ? (body.grades as unknown[]).map(String).filter(Boolean)
              : [];
            const createdRaw = body.created ?? body.created_at;
            const createdDate =
              typeof createdRaw === 'string' && createdRaw
                ? new Date(createdRaw).toLocaleDateString('en-KE', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : null;

            const isBusy = busyPath === doc.path;
            const isRenaming = renamingPath === doc.path;
            const selectId = `exam-vis-${getDocIdFromPath(doc.path)}`;

            return (
              <GlassCard key={doc.path} padding="sm" className="!rounded-[20px] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Pill tone={isClosed ? 'ee' : 'ae'}>
                        {isClosed ? 'Published (Closed)' : 'Open for marks'}
                      </Pill>

                      <Pill tone="me">
                        {EXAM_CATEGORY_LABELS[inferExamCategory(body)]}
                      </Pill>

                      <Pill tone={visMeta.tone}>
                        <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{visMeta.label}</span>
                      </Pill>

                      {createdDate && (
                        <span className="font-semibold text-[var(--mh-muted)]">{createdDate}</span>
                      )}
                    </div>

                    {isRenaming ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => handleRenameKeyDown(e, doc)}
                          autoFocus
                          aria-label="Exam title"
                          className="flex-1 min-w-[min(180px,100%)]"
                        />
                        <SaveButton
                          saving={isBusy}
                          idleLabel="Save"
                          savingLabel="Saving..."
                          icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() => void saveInlineRename(doc)}
                          className="!min-h-[48px] !px-4 text-xs"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setRenamingPath(null)}
                          aria-label="Cancel rename"
                          className="btn-tonal !min-h-[48px] !min-w-[48px] !px-0"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <h4 className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                        {title}
                      </h4>
                    )}

                    {grades.length > 0 && !isRenaming && (
                      <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                        {grades.map(formatGradeLabel).join(' · ')}
                      </p>
                    )}

                    {!isRenaming && (
                      <p className="text-[11px] font-bold text-[var(--mh-primary)] dark:text-blue-300">
                        {body.subjectMode === 'selected' &&
                        Array.isArray(body.subjects) &&
                        body.subjects.length > 0
                          ? `Selected subjects (${body.subjects.length}): ${(body.subjects as unknown[]).map(String).join(', ')}`
                          : 'Full exam · All CBC subjects'}
                      </p>
                    )}

                    {approval && !isRenaming && (
                      <p className="text-xs font-bold text-[var(--mh-ee)]">
                        Published by {approval.publishedBy}, {approval.publishedDateLabel}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons */}
                  {!isRenaming && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isClosed ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setPublishTarget(doc)}
                          className="btn-tonal !min-h-[48px] !px-4 !bg-[var(--mh-ee-bg)] !text-[var(--mh-ee)] text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusy ? 'Working...' : 'Publish'}</span>
                        </button>
                      ) : (
                        <>
                          {vis === 'draft' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickReleaseAll(doc)}
                              className="btn-primary !min-h-[48px] !px-4 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Release results</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setSharePortalTarget(doc)}
                            className="btn-tonal !min-h-[48px] !px-4 !bg-[#dce8fb] dark:!bg-[#1d2e5c] !text-[var(--mh-primary)] dark:!text-[#8eaeff] text-xs"
                          >
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Share parent link</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setReopenTarget(doc)}
                            className="btn-tonal !min-h-[48px] !px-4 !bg-[var(--mh-ae-bg)] !text-[var(--mh-ae)] text-xs"
                          >
                            <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reopen</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditScopeSheet(doc)}
                        className="btn-tonal !min-h-[48px] !px-4 text-xs"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Classes</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startInlineRename(doc)}
                        className="btn-tonal !min-h-[48px] !px-4 text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Rename</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setDeleteTarget(doc)}
                        className="btn-tonal !min-h-[48px] !px-4 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Head teacher "Who can see results" visibility selector */}
                {!isRenaming && (
                  <div className="pt-2.5 border-t border-[var(--mh-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label htmlFor={selectId} className="mh-label">
                      Learners can see
                    </label>
                    <select
                      id={selectId}
                      value={vis}
                      disabled={isBusy}
                      onChange={(e) => {
                        const nextVis = e.target.value as ExamVisibility;
                        if (nextVis !== vis) {
                          setPendingVisChange({ doc, nextVis });
                        }
                      }}
                      className="w-full sm:w-auto sm:min-w-[260px] !min-h-[48px] !text-xs sm:!text-sm"
                    >
                      <option value="draft">Draft (hidden)</option>
                      <option value="teachers">Own results only (merit list off)</option>
                      <option value="all">Own results and merit list</option>
                    </select>
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* [UX] [10] Collapsed Create Exam Modal Sheet with Scope Selector */}
      <Sheet
        open={createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title="New exam"
        subtitle="Set title and choose exam class/level scope"
      >
        <form onSubmit={handleCreateExam} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="create-exam-title" className="mh-label block">
              Exam title
            </label>
            <input
              id="create-exam-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Term 2 Opener 2026"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <span className="mh-label block">Assessment type</span>
            <div className="flex flex-wrap gap-2">
              {(['exam', 'cat', 'quiz'] as const).map((cat) => (
                <Chip
                  key={cat}
                  selected={newCategory === cat}
                  onClick={() => setNewCategory(cat)}
                >
                  {EXAM_CATEGORY_LABELS[cat]}
                </Chip>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="mh-label block">Exam scope</span>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SCOPE_MODE_LABELS) as ExamScopeMode[]).map((mode) => (
                <Chip
                  key={mode}
                  selected={scopeMode === mode}
                  onClick={() => {
                    setScopeMode(mode);
                    if (mode === 'single') {
                      const first =
                        activeNewGrades[0] ?? gradesWithLearners[0] ?? availableGradeChoices[0];
                      setSelectedGrades(first ? [first] : []);
                    } else if (mode === 'multiple' || mode === 'custom') {
                      setSelectedGrades(
                        activeNewGrades.length > 0
                          ? [...activeNewGrades]
                          : [...gradesWithLearners]
                      );
                    }
                  }}
                >
                  {SCOPE_MODE_LABELS[mode]}
                </Chip>
              ))}
            </div>
          </div>

          {scopeMode === 'level' && (
            <div className="space-y-1.5">
              <label htmlFor="create-exam-level" className="mh-label block">
                School level
              </label>
              <select
                id="create-exam-level"
                value={scopeLevel}
                onChange={(e) => setScopeLevel(e.target.value as CbcSchoolLevel)}
                className="w-full !text-sm"
              >
                {(Object.keys(CBC_LEVEL_LABELS) as CbcSchoolLevel[]).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {CBC_LEVEL_LABELS[lvl]}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="mh-label">
                {scopeMode === 'single'
                  ? 'Pick the participating class'
                  : 'Choose participating classes'}
              </p>
              {scopeMode !== 'single' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('multiple');
                      setSelectedGrades(
                        gradesWithLearners.length > 0
                          ? [...gradesWithLearners]
                          : [...availableGradeChoices]
                      );
                    }}
                    className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                  >
                    Active classes
                  </button>
                  <span className="text-[var(--mh-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('multiple');
                      setSelectedGrades([...availableGradeChoices]);
                    }}
                    className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                  >
                    All
                  </button>
                  <span className="text-[var(--mh-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setScopeMode('multiple');
                      setSelectedGrades([]);
                    }}
                    className="text-[11px] font-bold text-[var(--mh-muted)]"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {availableGradeChoices.map((g) => {
                const count = learnerCountByGrade.get(normalizeGradeKey(g)) ?? 0;
                const isSelected = activeNewGrades.includes(g);
                return (
                  <Chip
                    key={g}
                    selected={isSelected}
                    count={count}
                    onClick={() => {
                      if (scopeMode === 'school' || scopeMode === 'level') {
                        const base = [...activeNewGrades];
                        const exists = base.includes(g);
                        setScopeMode('multiple');
                        setSelectedGrades(
                          exists ? base.filter((x) => x !== g) : sortGrades([...base, g])
                        );
                      } else {
                        toggleCreateGrade(g);
                      }
                    }}
                  >
                    {g}
                  </Chip>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
              Only classes with entered marks appear in exam analysis. Classes with zero entries are automatically excluded.
            </p>
          </div>

          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Selected classes ({activeNewGrades.length}): {activeNewGrades.join(' · ') || 'None — select at least one'}
          </p>

          <div className="space-y-2">
            <span className="mh-label block">Subjects included</span>
            <div className="flex flex-wrap gap-2">
              <Chip
                selected={subjectMode === 'full'}
                onClick={() => setSubjectMode('full')}
              >
                Full exam (All subjects)
              </Chip>
              <Chip
                selected={subjectMode === 'selected'}
                onClick={() => setSubjectMode('selected')}
              >
                Select specific subjects
              </Chip>
            </div>
          </div>

          {subjectMode === 'selected' && (
            <div className="space-y-2.5 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="mh-label">Pick subjects ({selectedSubjects.length} selected)</p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedSubjects(availableSubjectChoices)}
                    className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                  >
                    Select all
                  </button>
                  <span className="text-[var(--mh-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSubjects([])}
                    className="text-[11px] font-bold text-[var(--mh-muted)]"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableSubjectChoices.map((subj) => (
                  <Chip
                    key={subj}
                    selected={selectedSubjects.includes(subj)}
                    onClick={() => toggleCreateSubject(subj)}
                  >
                    {subj}
                  </Chip>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={customSubjectInput}
                  onChange={(e) => setCustomSubjectInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomSubject();
                    }
                  }}
                  placeholder="Add custom code (e.g. BUS)"
                  className="flex-1 min-w-0 !min-h-[40px] text-xs uppercase"
                />
                <button
                  type="button"
                  onClick={addCustomSubject}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs shrink-0"
                >
                  Add
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="btn-tonal !min-h-[46px] !px-4 text-sm"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={creating}
              idleLabel="Create exam"
              savingLabel="Creating..."
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              className="!min-h-[46px] !px-5 text-sm"
            />
          </div>
        </form>
      </Sheet>

      {/* Signed Approval & Publish Bottom Sheet */}
      <Sheet
        open={Boolean(publishTarget)}
        onClose={() => setPublishTarget(null)}
        title={`Sign & publish ${publishTargetTitle}`}
      >
        {publishTarget && (
          <form onSubmit={handleConfirmPublish} className="space-y-4">
            <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
              Publishing locks marks entry, records your signed approval on the official merit list PDF, and applies the selected visibility immediately.
            </p>

            <div className="space-y-1.5">
              <label htmlFor="publish-visibility" className="mh-label block">
                Learners can see
              </label>
              <select
                id="publish-visibility"
                value={publishVis}
                onChange={(e) => setPublishVis(e.target.value as ExamVisibility)}
                className="w-full"
              >
                <option value="all">Own results and merit list (Recommended)</option>
                <option value="teachers">Own results only (merit list off)</option>
                <option value="draft">Draft (keep hidden for now)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="publish-signatory" className="mh-label block">
                DOS / Academic Lead name
              </label>
              <input
                id="publish-signatory"
                type="text"
                value={signatoryName}
                onChange={(e) => setSignatoryName(e.target.value)}
                placeholder="Enter DOS or Academic Lead name"
                className="w-full"
              />
            </div>

            <AdminApprovalRolePicker
              visible={isPlatformAdmin}
              value={approvalRole}
              onChange={setApprovalRole}
              label="Approve & stamp exam as"
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="mh-label inline-flex items-center gap-1.5">
                  <PenTool className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>Signature (draw below{savedSignatureUrl ? ' or reuse saved stamp' : ''})</span>
                </span>
                <button
                  type="button"
                  onClick={clearSignaturePad}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs"
                >
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
              <div className="rounded-[16px] border border-[var(--mh-line)] bg-white overflow-hidden shadow-[var(--mh-shadow-sm)]">
                <canvas
                  ref={sigCanvasRef}
                  width={480}
                  height={140}
                  onPointerDown={handleSigPointerDown}
                  onPointerMove={handleSigPointerMove}
                  onPointerUp={handleSigPointerUp}
                  onPointerCancel={handleSigPointerUp}
                  className="w-full h-32 touch-none block cursor-crosshair"
                />
              </div>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                Approval stamp: Published by {signatoryName.trim() || (isDos ? 'Director of Studies' : 'Head Teacher')}, {todayLabel}
                {!hasSigStroke && savedSignatureUrl ? ' · Saved signatory stamp will be attached' : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={busyPath === publishTarget.path}
                onClick={() => setPublishTarget(null)}
                className="btn-tonal !min-h-[48px] !px-4 text-sm"
              >
                Cancel
              </button>
              <SaveButton
                type="submit"
                saving={busyPath === publishTarget.path}
                idleLabel="Sign & Publish"
                savingLabel="Saving..."
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                className="!min-h-[48px] !px-5 text-sm"
              />
            </div>
          </form>
        )}
      </Sheet>

      {/* Visibility Confirmation Bottom Sheet */}
      <ConfirmSheet
        open={Boolean(pendingVisChange)}
        onClose={() => setPendingVisChange(null)}
        onConfirm={() => void handleConfirmVisChange()}
        title={
          pendingVisChange?.nextVis === 'all'
            ? 'Release results to learners?'
            : pendingVisChange?.nextVis === 'teachers'
            ? 'Share results with teachers only?'
            : 'Hide results as Draft?'
        }
        description={
          pendingVisChange?.nextVis === 'all'
            ? pendingVisChange.doc.body?.closed === true
              ? 'Learners will see these results. Continue?'
              : 'Learners will see these results once the exam is published (closed). Continue?'
            : pendingVisChange?.nextVis === 'teachers'
            ? 'Teachers will see these results, and learners will not. Continue?'
            : 'Results will be hidden from both teachers and learners. Continue?'
        }
        confirmLabel="Continue"
        busy={Boolean(pendingVisChange && busyPath === pendingVisChange.doc.path)}
      />

      {/* Reopen Bottom Sheet Confirmation */}
      <ConfirmSheet
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        onConfirm={() => void handleConfirmReopen()}
        title={`Reopen ${reopenTargetTitle}?`}
        description="Reopening allows marks to be edited again and is recorded in the audit log."
        confirmLabel="Reopen exam"
        busy={Boolean(reopenTarget && busyPath === reopenTarget.path)}
      />

      {/* Delete Bottom Sheet Confirmation */}
      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={`Delete ${deleteTargetTitle}?`}
        description="This permanently deletes the exam and all marks entered for it."
        confirmLabel="Confirm delete"
        destructive
        busy={Boolean(deleteTarget && busyPath === deleteTarget.path)}
      />

      <ShareParentPortalSheet
        open={Boolean(sharePortalTarget)}
        onClose={() => setSharePortalTarget(null)}
        examDoc={sharePortalTarget}
        schoolDocs={schoolDocs}
        learnerDocs={learnerDocs}
        markDocs={markDocs}
      />

      {/* Edit Participating Classes & Category Sheet */}
      <Sheet
        open={Boolean(editScopeTarget)}
        onClose={() => {
          if (!savingScope) setEditScopeTarget(null);
        }}
        title="Participating classes & type"
        subtitle={
          editScopeTarget
            ? String(editScopeTarget.body?.title ?? editScopeTarget.body?.name ?? '')
            : undefined
        }
      >
        <form onSubmit={handleSaveEditScope} className="space-y-4">
          <div className="space-y-1.5">
            <span className="mh-label block">Assessment type</span>
            <div className="flex flex-wrap gap-2">
              {(['exam', 'cat', 'quiz'] as const).map((cat) => (
                <Chip
                  key={cat}
                  selected={editScopeCategory === cat}
                  onClick={() => setEditScopeCategory(cat)}
                >
                  {EXAM_CATEGORY_LABELS[cat]}
                </Chip>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="mh-label">
                Classes involved ({editScopeGrades.length})
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setEditScopeGrades(
                      gradesWithLearners.length > 0
                        ? [...gradesWithLearners]
                        : [...availableGradeChoices]
                    )
                  }
                  className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                >
                  Active
                </button>
                <span className="text-[var(--mh-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => setEditScopeGrades([...availableGradeChoices])}
                  className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                >
                  All
                </button>
                <span className="text-[var(--mh-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => setEditScopeGrades([])}
                  className="text-[11px] font-bold text-[var(--mh-muted)]"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableGradeChoices.map((g) => (
                <Chip
                  key={g}
                  selected={editScopeGrades.includes(g)}
                  count={learnerCountByGrade.get(normalizeGradeKey(g)) ?? 0}
                  onClick={() => toggleEditScopeGrade(g)}
                >
                  {g}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              disabled={savingScope}
              onClick={() => setEditScopeTarget(null)}
              className="btn-tonal !min-h-[46px] !px-4 text-sm"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={savingScope}
              idleLabel="Save changes"
              savingLabel="Saving..."
              className="!min-h-[46px] !px-5 text-sm"
            />
          </div>
        </form>
      </Sheet>
    </GlassCard>
  );
}
