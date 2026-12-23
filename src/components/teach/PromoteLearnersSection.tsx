import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  GraduationCap,
  History,
  RotateCcw,
  Search,
} from 'lucide-react';
import { QueryErrorBanner } from '../QueryErrorBanner';
import { extractSchoolBrandSettings } from './SchoolPrintShell';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { parseGradeNumber } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import { triggerFileDownload } from '../../lib/download';
import { formatServerError } from '../../lib/errors';
import {
  ConfirmSheet,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
} from '../ui';
import {
  buildMeritList,
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  resolveGradeSubjects,
} from '../../lib/resultsHelpers';
import {
  formatGradeLabel,
  getDocIdFromPath,
  getLearnerIdFromPath,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

interface PromotionChange {
  path: string;
  id: string;
  name: string;
  prevGrade: string;
  prevArch: boolean;
  prevArchived: boolean;
  nextGrade: string;
  nextArch: boolean;
  toSeniorSchool?: boolean;
}

interface LastPromotionRecord {
  id: string;
  at: string;
  by: string;
  examId?: string | null;
  examTitle?: string | null;
  movedCount: number;
  seniorSchoolCount: number;
  stayedCount: number;
  changes: PromotionChange[];
}

interface LearnerPromotionRow {
  doc: DocRecord<Record<string, unknown>>;
  id: string;
  name: string;
  adm: string;
  currentGrade: string;
  gradeNum: number | null;
  nextGrade: string;
  nextLabel: string;
  toSeniorSchool: boolean;
  canMove: boolean;
  totalPoints: number | null;
  maxPoints: number;
  pct: number | null;
  hasExamMarks: boolean;
  defaultDecision: 'move' | 'stay';
}

function resolveNextStep(rawGrade: string): {
  nextGrade: string;
  nextLabel: string;
  toSeniorSchool: boolean;
  canMove: boolean;
} {
  const trimmed = rawGrade.trim();
  if (/^pp\s*1$/i.test(trimmed)) {
    return { nextGrade: 'PP2', nextLabel: 'PP2', toSeniorSchool: false, canMove: true };
  }
  if (/^pp\s*2$/i.test(trimmed)) {
    return { nextGrade: 'Grade 1', nextLabel: 'Grade 1', toSeniorSchool: false, canMove: true };
  }
  const num = parseGradeNumber(trimmed);
  if (num === null) {
    return { nextGrade: trimmed, nextLabel: 'Unmapped grade', toSeniorSchool: false, canMove: false };
  }
  if (num >= 1 && num <= 8) {
    const next = `Grade ${num + 1}`;
    return { nextGrade: next, nextLabel: next, toSeniorSchool: false, canMove: true };
  }
  if (num === 9) {
    return {
      nextGrade: 'Senior School',
      nextLabel: 'To Senior School',
      toSeniorSchool: true,
      canMove: true,
    };
  }
  return {
    nextGrade: 'Senior School',
    nextLabel: 'To Senior School',
    toSeniorSchool: true,
    canMove: false,
  };
}

export function PromoteLearnersSection() {
  const { profile, activeSchool } = useAuth();
  const { showError, showSuccess } = useToast();
  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const { docs: examDocs, loading: loadingExams } = useDocs('exams');
  const { docs: markDocs, loading: loadingMarks } = useDocs('marks');
  const { docs: schoolDocs, refetch: refetchSchool } = useDocs('school');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0],
    [schoolDocs]
  );

  const brand = useMemo(
    () => extractSchoolBrandSettings(schoolDocs, activeSchool),
    [schoolDocs, activeSchool]
  );

  const promoObj = useMemo(() => {
    const raw = settingsDoc?.body?.promo;
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  }, [settingsDoc]);

  const autoPromote = promoObj.auto === true;
  const minTotalPointsPct = brand.examOpts.minTotalPointsPct;

  const lastPromotion = useMemo<LastPromotionRecord | null>(() => {
    const raw = settingsDoc?.body?.lastPromotion;
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.changes) || obj.changes.length === 0) return null;
    return obj as unknown as LastPromotionRecord;
  }, [settingsDoc]);

  const sortedExams = useMemo(
    () => [...examDocs].sort((a, b) => getExamTimestamp(b) - getExamTimestamp(a)),
    [examDocs]
  );

  const [togglingAuto, setTogglingAuto] = useState(false);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [manualOverrides, setManualOverrides] = useState<Record<string, 'move' | 'stay'>>({});

  // Confirm / Undo states
  const [confirmPromoteOpen, setConfirmPromoteOpen] = useState(false);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [promoteProgress, setPromoteProgress] = useState<string | null>(null);
  const [confirmUndoOpen, setConfirmUndoOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Clear overrides when switching exam
  useEffect(() => {
    setManualOverrides({});
  }, [selectedExamId]);

  const activeLearners = useMemo(
    () => learnerDocs.filter((doc) => !isLearnerArchived(doc.body)),
    [learnerDocs]
  );

  // Precompute exam performance by learner id when an exam is chosen
  const examScoreByLearner = useMemo(() => {
    const map = new Map<
      string,
      { totalPoints: number; maxPoints: number; pct: number | null; hasMarks: boolean }
    >();
    if (!selectedExamId) return map;

    const examMarksMap = getExamMarksMap(markDocs, selectedExamId);
    const grades = new Set<string>();
    for (const doc of activeLearners) {
      const g = formatGradeLabel(doc.body?.grade ?? '');
      if (g) grades.add(g);
    }

    for (const grade of grades) {
      const gradeLearners = extractGradeLearners(learnerDocs, grade);
      const subjects = resolveGradeSubjects(grade, gradeLearners, examMarksMap);
      const merit = buildMeritList(gradeLearners, subjects, examMarksMap);

      for (const row of merit) {
        const subjectCount = Math.max(subjects.length, row.validCount);
        const maxPoints = subjectCount * 8;
        const hasMarks = row.validCount > 0;
        const pct =
          hasMarks && maxPoints > 0
            ? Math.round((row.totalPoints / maxPoints) * 100)
            : null;
        map.set(row.learner.id, {
          totalPoints: row.totalPoints,
          maxPoints,
          pct,
          hasMarks,
        });
      }
    }

    return map;
  }, [selectedExamId, markDocs, activeLearners, learnerDocs]);

  const promotionRows = useMemo<LearnerPromotionRow[]>(() => {
    const rows: LearnerPromotionRow[] = activeLearners.map((doc) => {
      const b = doc.body ?? {};
      const id = getLearnerIdFromPath(doc.path, b);
      const currentGrade = formatGradeLabel(b.grade ?? '') || 'Unassigned';
      const gradeNum = parseGradeNumber(currentGrade);
      const step = resolveNextStep(currentGrade);
      const examScore = selectedExamId ? examScoreByLearner.get(id) : undefined;
      const hasExamMarks = Boolean(examScore?.hasMarks);
      const pct = examScore?.pct ?? null;

      let defaultDecision: 'move' | 'stay' = step.canMove ? 'move' : 'stay';
      if (selectedExamId && step.canMove) {
        if (!hasExamMarks) {
          defaultDecision = 'stay';
        } else if (minTotalPointsPct > 0) {
          defaultDecision = pct !== null && pct >= minTotalPointsPct ? 'move' : 'stay';
        } else {
          defaultDecision = 'move';
        }
      }

      return {
        doc,
        id,
        name: String(b.name ?? 'Unnamed learner'),
        adm: String(b.adm ?? '—'),
        currentGrade,
        gradeNum,
        nextGrade: step.nextGrade,
        nextLabel: step.nextLabel,
        toSeniorSchool: step.toSeniorSchool,
        canMove: step.canMove,
        totalPoints: examScore?.totalPoints ?? null,
        maxPoints: examScore?.maxPoints ?? 0,
        pct,
        hasExamMarks,
        defaultDecision,
      };
    });

    return rows.sort((a, b) => {
      const na = a.gradeNum ?? 99;
      const nb = b.gradeNum ?? 99;
      if (na !== nb) return na - nb;
      return a.name.localeCompare(b.name);
    });
  }, [activeLearners, selectedExamId, examScoreByLearner, minTotalPointsPct]);

  const gradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of promotionRows) {
      const key = normalizeGradeKey(row.currentGrade);
      if (key && !map.has(key)) map.set(key, row.currentGrade);
    }
    return sortGrades(Array.from(map.values()));
  }, [promotionRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return promotionRows.filter((r) => {
      if (gradeFilter !== 'ALL' && normalizeGradeKey(r.currentGrade) !== normalizeGradeKey(gradeFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.adm.toLowerCase().includes(q) ||
        r.currentGrade.toLowerCase().includes(q)
      );
    });
  }, [promotionRows, gradeFilter, search]);

  const counts = useMemo(() => {
    let moveRegular = 0;
    let toSeniorSchool = 0;
    let stay = 0;
    for (const row of promotionRows) {
      const d = row.canMove ? manualOverrides[row.id] ?? row.defaultDecision : 'stay';
      if (d === 'move' && row.canMove) {
        if (row.toSeniorSchool) toSeniorSchool += 1;
        else moveRegular += 1;
      } else {
        stay += 1;
      }
    }
    return {
      moveTotal: moveRegular + toSeniorSchool,
      moveRegular,
      toSeniorSchool,
      stay,
    };
  }, [promotionRows, manualOverrides]);

  const handleToggleAutoPromote = async (nextVal: boolean) => {
    setTogglingAuto(true);
    setActionError(null);
    try {
      await saveDoc('school/settings', {
        promo: { auto: nextVal },
      });
      showSuccess(nextVal ? 'Auto-promote enabled.' : 'Auto-promote disabled.');
      await refetchSchool();
    } catch (err) {
      const msg = formatServerError(err);
      setActionError(msg);
      showError(err);
    } finally {
      setTogglingAuto(false);
    }
  };

  const getDecision = (row: LearnerPromotionRow): 'move' | 'stay' => {
    if (!row.canMove) return 'stay';
    return manualOverrides[row.id] ?? row.defaultDecision;
  };

  const setAllFilteredDecision = (decision: 'move' | 'stay') => {
    setManualOverrides((prev) => {
      const next = { ...prev };
      for (const row of filteredRows) {
        if (row.canMove) {
          next[row.id] = decision;
        }
      }
      return next;
    });
  };

  const handleDownloadBackup = () => {
    triggerFileDownload('backup JSON', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        schoolName: brand.schoolName,
        totalLearners: learnerDocs.length,
        activeLearners: activeLearners.length,
        learners: learnerDocs.map((d) => ({
          path: d.path,
          body: d.body,
        })),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `learners-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupDownloaded(true);
    });
  };

  const handleConfirmPromote = async () => {
    const toMove = promotionRows.filter((r) => r.canMove && getDecision(r) === 'move');
    if (toMove.length === 0) {
      showError('Select at least one learner set to Move up.');
      return;
    }

    setPromoting(true);
    setActionError(null);
    const changes: PromotionChange[] = [];

    try {
      const batchSize = 5;
      for (let i = 0; i < toMove.length; i += batchSize) {
        const batch = toMove.slice(i, i + batchSize);
        setPromoteProgress(
          `Promoting ${Math.min(i + batch.length, toMove.length)} of ${toMove.length}...`
        );

        await Promise.all(
          batch.map(async (row) => {
            const b = row.doc.body ?? {};
            const prevGrade = String(b.grade ?? row.currentGrade);
            const prevArch = b.arch === true || String(b.arch).toLowerCase() === 'true';
            const prevArchived =
              b.archived === true || String(b.archived).toLowerCase() === 'true';

            const promoAtIso = new Date().toISOString();
            const existingHistory = Array.isArray(b.gradeHistory)
              ? (b.gradeHistory as Array<Record<string, unknown>>)
              : [];
            const nextHistory = [
              ...existingHistory.slice(-19),
              {
                from: prevGrade,
                to: row.toSeniorSchool ? 'Senior School' : row.nextGrade,
                at: promoAtIso,
                examId: selectedExamId || null,
              },
            ];

            const patch: Record<string, unknown> = row.toSeniorSchool
              ? {
                  grade: 'Senior School',
                  arch: true,
                  archived: true,
                  seniorSchool: true,
                  graduated: true,
                  promotedFrom: prevGrade,
                  promotedAt: promoAtIso,
                  gradeHistory: nextHistory,
                }
              : {
                  grade: row.nextGrade,
                  promotedFrom: prevGrade,
                  promotedAt: promoAtIso,
                  gradeHistory: nextHistory,
                };

            await saveDoc(row.doc.path, patch);

            changes.push({
              path: row.doc.path,
              id: row.id,
              name: row.name,
              prevGrade,
              prevArch,
              prevArchived,
              nextGrade: row.toSeniorSchool ? 'Senior School' : row.nextGrade,
              nextArch: row.toSeniorSchool,
              toSeniorSchool: row.toSeniorSchool,
            });
          })
        );
      }

      const selectedExamDoc = sortedExams.find(
        (ex) => String(ex.body?.id ?? getDocIdFromPath(ex.path)) === selectedExamId
      );
      const snapshot: LastPromotionRecord = {
        id: `promo_${Date.now().toString(36)}`,
        at: new Date().toISOString(),
        by: profile?.name || profile?.username || 'Head teacher',
        examId: selectedExamId || null,
        examTitle: selectedExamDoc ? String(selectedExamDoc.body?.title ?? selectedExamDoc.body?.name ?? '') : null,
        movedCount: changes.filter((c) => !c.toSeniorSchool).length,
        seniorSchoolCount: changes.filter((c) => c.toSeniorSchool).length,
        stayedCount: counts.stay,
        changes,
      };

      const existingPromoHistory = Array.isArray(settingsDoc?.body?.promotionHistory)
        ? (settingsDoc.body.promotionHistory as LastPromotionRecord[])
        : [];
      await saveDoc('school/settings', {
        lastPromotion: snapshot,
        promotionHistory: [...existingPromoHistory.slice(-19), snapshot],
      });

      setConfirmPromoteOpen(false);
      setBackupDownloaded(false);
      setManualOverrides({});
      showSuccess(
        `Promoted ${changes.length} learner${changes.length === 1 ? '' : 's'}.`
      );
      await Promise.all([refetchLearners(), refetchSchool()]);
    } catch (err) {
      const msg = formatServerError(err);
      setActionError(msg);
      showError(err);
    } finally {
      setPromoting(false);
      setPromoteProgress(null);
    }
  };

  const handleConfirmUndo = async () => {
    if (!lastPromotion || lastPromotion.changes.length === 0) return;

    setUndoing(true);
    setActionError(null);
    try {
      const list = lastPromotion.changes;
      const batchSize = 5;
      for (let i = 0; i < list.length; i += batchSize) {
        const batch = list.slice(i, i + batchSize);
        setPromoteProgress(
          `Restoring ${Math.min(i + batch.length, list.length)} of ${list.length}...`
        );
        await Promise.all(
          batch.map((c) =>
            saveDoc(c.path, {
              grade: c.prevGrade,
              arch: c.prevArch,
              archived: c.prevArchived,
              seniorSchool: false,
              graduated: false,
            })
          )
        );
      }

      await saveDoc('school/settings', {
        lastPromotion: null,
      });

      setConfirmUndoOpen(false);
      setManualOverrides({});
      showSuccess(`Restored ${list.length} learner${list.length === 1 ? '' : 's'} to previous grades.`);
      await Promise.all([refetchLearners(), refetchSchool()]);
    } catch (err) {
      const msg = formatServerError(err);
      setActionError(msg);
      showError(err);
    } finally {
      setUndoing(false);
      setPromoteProgress(null);
    }
  };

  const busy = promoting || undoing;
  const loading = loadingLearners || loadingExams || loadingMarks;

  return (
    <GlassCard as="section" padding="md" className="space-y-5">
      {/* Header + Auto Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
            <span>Promote learners</span>
          </h3>
          <p className="text-xs text-[var(--mh-muted)]">
            Advance active learners to the next grade or transition Grade 9 to Senior School
          </p>
        </div>

        <label className="min-h-[48px] inline-flex items-center gap-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e] px-3.5 py-2 cursor-pointer shrink-0">
          <div className="text-right">
            <span className="block text-xs font-bold text-[var(--mh-text)]">
              Auto-promote at year end
            </span>
            <span className="block text-[11px] text-[var(--mh-muted)]">
              {autoPromote ? 'Enabled' : 'Manual only'}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPromote}
            disabled={togglingAuto}
            onClick={() => void handleToggleAutoPromote(!autoPromote)}
            className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
              autoPromote ? 'justify-end bg-[#0029b7]' : 'justify-start bg-[var(--mh-line)]'
            }`}
          >
            <span className="inline-block h-4 w-4 rounded-full bg-white" />
          </button>
        </label>
      </div>

      {actionError && (
        <QueryErrorBanner error={actionError} title="Promotion update failed" />
      )}
      {learnersError && (
        <QueryErrorBanner
          error={learnersError}
          title="Could not load learners"
          onRetry={() => void refetchLearners()}
        />
      )}

      {/* Last promotion + Undo card */}
      {lastPromotion && (
        <div className="rounded-[18px] border border-[#0029b7]/20 dark:border-[#8da2ff]/20 bg-[var(--mh-bg)] dark:bg-[#10182e]/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <History className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Last promotion ·{' '}
                  {new Date(lastPromotion.at).toLocaleString('en-KE', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
                <p className="text-[var(--mh-muted)]">
                  {lastPromotion.movedCount} moved up
                  {lastPromotion.seniorSchoolCount > 0
                    ? ` · ${lastPromotion.seniorSchoolCount} to Senior School`
                    : ''}
                  {lastPromotion.stayedCount > 0
                    ? ` · ${lastPromotion.stayedCount} stayed`
                    : ''}
                  {lastPromotion.examTitle ? ` · Exam: ${lastPromotion.examTitle}` : ''}
                  {lastPromotion.by ? ` · By ${lastPromotion.by}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmUndoOpen(true)}
              className="btn-tonal !min-h-[46px] !text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Undo last promotion</span>
            </button>
          </div>
        </div>
      )}

      {/* Exam & Filter Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="space-y-1.5 min-w-0">
          <label htmlFor="promo-exam-select" className="mh-label block">
            Decide using an exam
          </label>
          <select
            id="promo-exam-select"
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
            disabled={loading || busy}
            className="w-full !text-sm"
          >
            <option value="">Promote all active learners</option>
            {sortedExams.map((ex) => {
              const exId = String(ex.body?.id ?? getDocIdFromPath(ex.path));
              const title = String(ex.body?.title ?? ex.body?.name ?? exId);
              return (
                <option key={ex.path} value={exId}>
                  {title} {ex.body?.closed === true ? '(Published)' : '(Draft)'}
                </option>
              );
            })}
          </select>
          {selectedExamId && (
            <p className="text-[11px] text-[var(--mh-muted)]">
              {minTotalPointsPct > 0
                ? `Passing threshold: ${minTotalPointsPct}% total points (from Learner reports)`
                : 'Learners with exam marks move up; set minimum % in Learner reports above'}
            </p>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label htmlFor="promo-grade-filter" className="mh-label block">
            Filter by grade
          </label>
          <select
            id="promo-grade-filter"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="w-full !text-sm"
          >
            <option value="ALL">All active grades ({activeLearners.length})</option>
            {gradeOptions.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 min-w-0 sm:col-span-2 lg:col-span-1">
          <label htmlFor="promo-search" className="mh-label block">
            Search learner
          </label>
          <div className="relative flex items-center">
            <Search
              className="h-4 w-4 text-[var(--mh-muted)] absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="promo-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or adm no."
              className="w-full !pl-10 !text-sm"
            />
          </div>
        </div>
      </div>

      {/* Bulk Summary & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--mh-bg)] dark:bg-[#10182e] border border-[var(--mh-line)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Pill tone="ee" className="num">Moving up: {counts.moveRegular}</Pill>
          {counts.toSeniorSchool > 0 && (
            <Pill tone="me" className="num">
              To Senior School: {counts.toSeniorSchool}
            </Pill>
          )}
          <Pill tone="ae" className="num">Staying: {counts.stay}</Pill>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || filteredRows.length === 0}
            onClick={() => setAllFilteredDecision('move')}
            className="btn-tonal !min-h-[44px] !px-3.5 !text-xs"
          >
            Move all shown
          </button>
          <button
            type="button"
            disabled={busy || filteredRows.length === 0}
            onClick={() => setAllFilteredDecision('stay')}
            className="btn-tonal !min-h-[44px] !px-3.5 !text-xs"
          >
            Stay all shown
          </button>
          {Object.keys(manualOverrides).length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setManualOverrides({})}
              className="btn-tonal !min-h-[44px] !px-3.5 !text-xs"
            >
              Reset overrides
            </button>
          )}
        </div>
      </div>

      {/* Move up / Stay Table */}
      {loading ? (
        <Skeleton variant="listRow" count={4} />
      ) : activeLearners.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          description="No active learners found to promote."
        />
      ) : (
        <div className="rounded-[18px] border border-[var(--mh-line)] overflow-hidden">
          <div className="max-h-[360px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="sticky top-0 bg-[var(--mh-bg)] dark:bg-[#10182e] border-b border-[var(--mh-line)] mh-label !text-[11px]">
                <tr>
                  <th className="py-2.5 px-4 text-left">Learner</th>
                  <th className="py-2.5 px-3 text-left">Current</th>
                  <th className="py-2.5 px-3 text-left">Next</th>
                  {selectedExamId && (
                    <th className="py-2.5 px-3 text-right">Exam score</th>
                  )}
                  <th className="py-2.5 px-4 text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mh-line)]">
                {filteredRows.map((row) => {
                  const decision = getDecision(row);
                  const isMoving = decision === 'move' && row.canMove;

                  return (
                    <tr key={row.id}>
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-[var(--mh-text)]">{row.name}</p>
                        <p className="text-[11px] font-mono text-[var(--mh-muted)]">
                          Adm {row.adm}
                        </p>
                      </td>

                      <td className="py-2.5 px-3 font-semibold text-[var(--mh-muted)] whitespace-nowrap">
                        {row.currentGrade}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {row.toSeniorSchool ? (
                          <Pill tone="me" className="inline-flex items-center gap-1">
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            <span>To Senior School</span>
                          </Pill>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--mh-text)] font-semibold">
                            <ArrowRight className="h-3 w-3 text-[var(--mh-muted)]" aria-hidden="true" />
                            <span>{row.nextLabel}</span>
                          </span>
                        )}
                      </td>

                      {selectedExamId && (
                        <td className="py-2.5 px-3 text-right num whitespace-nowrap">
                          {row.hasExamMarks ? (
                            <span className="text-[var(--mh-text)]">
                              {row.totalPoints}/{row.maxPoints}{' '}
                              <span className="text-[var(--mh-muted)]">({row.pct}%)</span>
                            </span>
                          ) : (
                            <span className="text-[var(--mh-muted)]">No marks</span>
                          )}
                        </td>
                      )}

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {row.canMove ? (
                          <div className="inline-flex rounded-[12px] border border-[var(--mh-line)] p-0.5 bg-[var(--mh-bg)] dark:bg-[#10182e]">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setManualOverrides((prev) => ({ ...prev, [row.id]: 'move' }))
                              }
                              className={`min-h-[40px] px-3 rounded-[10px] text-[11px] font-extrabold transition-colors ${
                                isMoving
                                  ? 'bg-[var(--mh-ee)] text-white'
                                  : 'text-[var(--mh-muted)]'
                              }`}
                            >
                              {row.toSeniorSchool ? 'To Senior School' : 'Move up'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setManualOverrides((prev) => ({ ...prev, [row.id]: 'stay' }))
                              }
                              className={`min-h-[40px] px-3 rounded-[10px] text-[11px] font-extrabold transition-colors ${
                                !isMoving
                                  ? 'bg-[#d9a21b] text-white'
                                  : 'text-[var(--mh-muted)]'
                              }`}
                            >
                              Stay
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--mh-muted)]">Stay</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Promote now */}
      {activeLearners.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[var(--mh-muted)]">
            Grade 9 learners moving up will be marked as{' '}
            <strong className="text-[var(--mh-text)]">To Senior School</strong>{' '}
            and archived from active rolls.
          </p>

          <button
            type="button"
            disabled={busy || counts.moveTotal === 0}
            onClick={() => setConfirmPromoteOpen(true)}
            className="btn-primary !min-h-[48px] !px-5 !text-xs sm:!text-sm"
          >
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
            <span>Promote now ({counts.moveTotal})</span>
          </button>
        </div>
      )}

      {/* Confirm Promote Bottom Sheet */}
      <Sheet
        open={confirmPromoteOpen}
        onClose={() => {
          if (!promoting) setConfirmPromoteOpen(false);
        }}
        title="Confirm learner promotion"
        subtitle={`${counts.moveTotal} moving up · ${counts.stay} staying`}
      >
        <div className="space-y-4">
          <div className="rounded-[16px] border border-[var(--mh-ae)]/30 bg-[var(--mh-ae-bg)] p-4 flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-[var(--mh-ae)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 text-xs text-[var(--mh-ae)] leading-relaxed">
              <p>
                {counts.moveRegular > 0 && `${counts.moveRegular} learners will advance one grade. `}
                {counts.toSeniorSchool > 0 &&
                  `${counts.toSeniorSchool} Grade 9 learners will move To Senior School. `}
              </p>
              <p>Download a backup copy of learner records before applying changes.</p>
            </div>
          </div>

          <button
            type="button"
            disabled={promoting}
            onClick={handleDownloadBackup}
            className="btn-tonal w-full !min-h-[48px] !text-xs sm:!text-sm"
          >
            {backupDownloaded ? (
              <CheckCircle2 className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{backupDownloaded ? 'Backup downloaded (.json)' : 'Download backup (.json)'}</span>
          </button>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={promoting}
              onClick={() => setConfirmPromoteOpen(false)}
              className="btn-tonal"
            >
              Cancel
            </button>
            <SaveButton
              saving={promoting}
              idleLabel="Confirm & promote now"
              savingLabel={promoteProgress || 'Saving...'}
              onClick={() => void handleConfirmPromote()}
              className="!min-h-[48px] !px-5"
            />
          </div>
        </div>
      </Sheet>

      {/* Undo Last Promotion Confirmation Sheet */}
      <ConfirmSheet
        open={confirmUndoOpen}
        onClose={() => {
          if (!undoing) setConfirmUndoOpen(false);
        }}
        onConfirm={() => void handleConfirmUndo()}
        title="Undo last promotion?"
        description={
          lastPromotion
            ? `Restore all ${lastPromotion.changes.length} promoted learners to their previous grades?`
            : ''
        }
        confirmLabel={promoteProgress || 'Confirm undo'}
        busy={undoing}
      />
    </GlassCard>
  );
}
