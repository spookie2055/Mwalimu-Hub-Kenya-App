import { useMemo, useState, type FormEvent } from 'react';
import {
  Calculator,
  ChevronRight,
  Download,
  Link2,
  Pencil,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { markToCbc } from '../../lib/cbc';
import { deleteDoc, saveDoc } from '../../lib/docs';
import { downloadReportPdf } from '../../lib/download';
import type { PdfBrandInfo } from '../../lib/pdfGenerator';
import {
  formatGradeLabel,
  getDocIdFromPath,
  getLearnerIdFromPath,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { LearnerRef } from '../../lib/resultsHelpers';
import {
  EXAM_CATEGORY_LABELS,
  applyStandardCbcPreset,
  balanceComponentWeights,
  buildAssignmentMarksByLearner,
  buildExamScoresBySource,
  buildWeightedProgressPdfSpec,
  computeWeightedProgress,
  getTotalWeightPct,
  inferExamCategory,
  normalizeExamCategory,
  type ExamCategory,
  type WeightedComponent,
  type WeightedLearnerRow,
  type WeightedProgressConfig,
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
  StatGrid,
  StatTile,
  levelToPillTone,
} from '../ui';

const TERM_OPTIONS = ['Term 1', 'Term 2', 'Term 3', 'Full Year'] as const;

function parseConfigDoc(doc: DocRecord<Record<string, unknown>>): WeightedProgressConfig | null {
  const b = doc.body ?? {};
  const id = String(b.id ?? getDocIdFromPath(doc.path)).trim();
  if (!id) return null;
  const rawComponents = Array.isArray(b.components) ? b.components : [];
  const components: WeightedComponent[] = rawComponents
    .map((item, idx): WeightedComponent | null => {
      if (!item || typeof item !== 'object') return null;
      const c = item as Record<string, unknown>;
      const sourceId = String(c.sourceId ?? '').trim();
      if (!sourceId) return null;
      const comp: WeightedComponent = {
        id: String(c.id ?? `cmp_${idx}_${sourceId}`),
        sourceKind: c.sourceKind === 'assignment' ? 'assignment' : 'exam',
        sourceId,
        label: String(c.label ?? sourceId),
        type: normalizeExamCategory(c.type),
        weightPct: Number(c.weightPct ?? 0) || 0,
      };
      if (typeof c.altSourceId === 'string' && c.altSourceId.trim()) {
        comp.altSourceId = c.altSourceId.trim();
      }
      return comp;
    })
    .filter((x): x is WeightedComponent => x !== null);

  return {
    id,
    title: String(b.title ?? 'Weighted Progress Report'),
    term: String(b.term ?? 'Term 3'),
    year: String(b.year ?? new Date().getFullYear()),
    grades: Array.isArray(b.grades) ? b.grades.map(String).filter(Boolean) : [],
    components,
    notes: typeof b.notes === 'string' ? b.notes : undefined,
    createdAt: String(b.createdAt ?? new Date().toISOString()),
    updatedAt: String(b.updatedAt ?? new Date().toISOString()),
    createdBy: typeof b.createdBy === 'string' ? b.createdBy : undefined,
  };
}

function makeUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function WeightedProgressPanel({
  examDocs,
  learnerDocs,
  markDocs,
  brand,
  levelsOnly,
  canEdit,
}: {
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  brand: PdfBrandInfo;
  levelsOnly: boolean;
  canEdit: boolean;
}) {
  const { profile } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: progressDocs, refetch: refetchProgress } = useDocs('progress_links');
  const { docs: assignmentDocs } = useDocs('assignments');
  const { docs: submissionDocs } = useDocs('submissions');

  const savedConfigs = useMemo(() => {
    return progressDocs
      .map(parseConfigDoc)
      .filter((c): c is WeightedProgressConfig => c !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [progressDocs]);

  const [selectedConfigId, setSelectedConfigId] = useState<string>('');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [detailRow, setDetailRow] = useState<WeightedLearnerRow | null>(null);

  // Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTerm, setDraftTerm] = useState<string>('Term 3');
  const [draftYear, setDraftYear] = useState<string>(String(new Date().getFullYear()));
  const [draftGrades, setDraftGrades] = useState<string[]>([]);
  const [draftComponents, setDraftComponents] = useState<WeightedComponent[]>([]);
  const [draftNotes, setDraftNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WeightedProgressConfig | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeConfig = useMemo(() => {
    if (savedConfigs.length === 0) return null;
    if (selectedConfigId) {
      const match = savedConfigs.find((c) => c.id === selectedConfigId);
      if (match) return match;
    }
    return savedConfigs[0];
  }, [savedConfigs, selectedConfigId]);

  const allLearners = useMemo<LearnerRef[]>(() => {
    return learnerDocs
      .filter((doc) => !isLearnerArchived(doc.body))
      .map((doc) => {
        const b = doc.body ?? {};
        return {
          id: getLearnerIdFromPath(doc.path, b),
          name: String(b.name ?? 'Unnamed'),
          adm: b.adm ? String(b.adm) : '—',
          grade: String(b.grade ?? ''),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [learnerDocs]);

  const learnerCountByGrade = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of allLearners) {
      const key = normalizeGradeKey(l.grade);
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [allLearners]);

  const availableGrades = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of allLearners) {
      const key = normalizeGradeKey(l.grade);
      if (key && !map.has(key)) map.set(key, formatGradeLabel(l.grade));
    }
    for (const e of examDocs) {
      const gs = Array.isArray(e.body?.grades) ? (e.body?.grades as unknown[]).map(String) : [];
      for (const g of gs) {
        const key = normalizeGradeKey(g);
        if (key && !map.has(key)) map.set(key, formatGradeLabel(g));
      }
    }
    return sortGrades(Array.from(map.values()));
  }, [allLearners, examDocs]);

  const activeGradesWithLearners = useMemo(
    () =>
      availableGrades.filter(
        (g) => (learnerCountByGrade.get(normalizeGradeKey(g)) ?? 0) > 0
      ),
    [availableGrades, learnerCountByGrade]
  );

  // Build normalized score maps for exams/CATs and graded quizzes/assignments
  const examScoresById = useMemo(
    () => buildExamScoresBySource(examDocs, markDocs),
    [examDocs, markDocs]
  );

  const assignmentScoresById = useMemo(() => {
    const map = new Map<string, Map<string, Record<string, number>>>();
    for (const asg of assignmentDocs) {
      const asgId = getDocIdFromPath(asg.path);
      const altId = String(asg.body?.id ?? asgId);
      const parsed = buildAssignmentMarksByLearner(asg, submissionDocs, allLearners);
      map.set(asgId, parsed);
      if (altId && altId !== asgId) map.set(altId, parsed);
    }
    return map;
  }, [assignmentDocs, submissionDocs, allLearners]);

  // Graded assignments/quizzes that actually have scored submissions
  const linkableAssignments = useMemo(() => {
    return assignmentDocs
      .map((doc) => {
        const asgId = getDocIdFromPath(doc.path);
        const altId = String(doc.body?.id ?? asgId);
        const scoredMap = assignmentScoresById.get(asgId);
        const scoredCount = scoredMap?.size ?? 0;
        return {
          id: asgId,
          altId,
          title: String(doc.body?.title ?? 'Untitled Quiz'),
          subj: String(doc.body?.subj ?? '').toUpperCase(),
          scoredCount,
        };
      })
      .filter((item) => item.scoredCount > 0 || item.title.toLowerCase().includes('quiz'));
  }, [assignmentDocs, assignmentScoresById]);

  const report = useMemo(() => {
    if (!activeConfig) return null;
    return computeWeightedProgress({
      config: activeConfig,
      learners: allLearners,
      examScoresById,
      assignmentScoresById,
      gradeFilter,
      subjectFilter,
    });
  }, [activeConfig, allLearners, examScoresById, assignmentScoresById, gradeFilter, subjectFilter]);

  const draftTotalWeight = getTotalWeightPct(draftComponents);

  const openNewBuilder = () => {
    setEditingId(null);
    setDraftTitle('');
    setDraftTerm('Term 3');
    setDraftYear(String(new Date().getFullYear()));
    setDraftGrades(
      activeGradesWithLearners.length > 0 ? [...activeGradesWithLearners] : [...availableGrades]
    );
    setDraftComponents([]);
    setDraftNotes('');
    setBuilderOpen(true);
  };

  const openEditBuilder = (cfg: WeightedProgressConfig) => {
    setEditingId(cfg.id);
    setDraftTitle(cfg.title);
    setDraftTerm(cfg.term);
    setDraftYear(cfg.year);
    setDraftGrades([...cfg.grades]);
    setDraftComponents(cfg.components.map((c) => ({ ...c })));
    setDraftNotes(cfg.notes ?? '');
    setBuilderOpen(true);
  };

  const toggleDraftGrade = (g: string) => {
    setDraftGrades((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : sortGrades([...prev, g])
    );
  };

  const addExamComponent = (examDoc: DocRecord<Record<string, unknown>>) => {
    const sourceId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
    const altSourceId = getDocIdFromPath(examDoc.path);
    if (draftComponents.some((c) => c.sourceKind === 'exam' && c.sourceId === sourceId)) {
      return;
    }
    const label = String(examDoc.body?.title ?? examDoc.body?.name ?? sourceId);
    const type = inferExamCategory(examDoc.body);
    setDraftComponents((prev) =>
      applyStandardCbcPreset([
        ...prev,
        {
          id: makeUid('cmp'),
          sourceKind: 'exam',
          sourceId,
          altSourceId,
          label,
          type,
          weightPct: 0,
        },
      ])
    );
  };

  const addAssignmentComponent = (item: {
    id: string;
    altId: string;
    title: string;
    subj: string;
  }) => {
    if (draftComponents.some((c) => c.sourceKind === 'assignment' && c.sourceId === item.id)) {
      return;
    }
    setDraftComponents((prev) =>
      applyStandardCbcPreset([
        ...prev,
        {
          id: makeUid('cmp'),
          sourceKind: 'assignment',
          sourceId: item.id,
          altSourceId: item.altId,
          label: item.subj ? `${item.title} (${item.subj})` : item.title,
          type: 'quiz',
          weightPct: 0,
        },
      ])
    );
  };

  const updateComponent = (id: string, patch: Partial<WeightedComponent>) => {
    setDraftComponents((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeComponent = (id: string) => {
    setDraftComponents((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) {
      showError('Enter a report title (e.g. Term 3 Final Progress Report).');
      return;
    }
    if (draftComponents.length === 0) {
      showError('Link at least one exam, CAT, or quiz.');
      return;
    }
    const total = getTotalWeightPct(draftComponents);
    if (Math.abs(total - 100) > 0.01) {
      showError(`Component weights must total 100% (currently ${total}%).`);
      return;
    }
    if (draftGrades.length === 0) {
      showError('Select at least one class for this progress report.');
      return;
    }

    setSaving(true);
    try {
      const id = editingId ?? makeUid('prog');
      const now = new Date().toISOString();
      const existing = editingId ? savedConfigs.find((c) => c.id === editingId) : null;
      const payload: WeightedProgressConfig = {
        id,
        title,
        term: draftTerm,
        year: draftYear.trim() || String(new Date().getFullYear()),
        grades: draftGrades,
        components: draftComponents,
        notes: draftNotes.trim() || undefined,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        createdBy: existing?.createdBy ?? (profile?.name || profile?.username || 'Teacher'),
      };
      await saveDoc(`progress_links/${id}`, payload as unknown as Record<string, unknown>);
      setSelectedConfigId(id);
      setGradeFilter('all');
      setSubjectFilter('all');
      setBuilderOpen(false);
      showSuccess('Weighted progress report saved.');
      await refetchProgress();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfig = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(`progress_links/${deleteTarget.id}`);
      if (selectedConfigId === deleteTarget.id) setSelectedConfigId('');
      setDeleteTarget(null);
      showSuccess('Progress report removed.');
      await refetchProgress();
    } catch (err) {
      showError(err);
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    const scopeLabel =
      gradeFilter !== 'all'
        ? formatGradeLabel(gradeFilter)
        : report.participatingGrades.length > 0
        ? report.participatingGrades.join(', ')
        : undefined;
    const spec = buildWeightedProgressPdfSpec({
      report,
      brand,
      levelsOnly,
      scopeLabel,
    });
    const safeName = (report.config.title || 'weighted_progress')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    downloadReportPdf(`${safeName}_${report.config.term.replace(/\s+/g, '_')}.pdf`, spec);
  };

  return (
    <section className="space-y-4">
      {/* Header & Saved Report Switcher */}
      <GlassCard padding="md" className="no-print space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                <Link2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Linked Averages &amp; Progress Reports
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Combine exams, CATs, and in-class quizzes with custom % weights (e.g. 60% / 30% / 10%)
                </p>
              </div>
            </div>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={openNewBuilder}
              className="btn-primary !min-h-[42px] !px-4 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New progress report</span>
            </button>
          )}
        </div>

        {savedConfigs.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            {savedConfigs.map((cfg) => (
              <Chip
                key={cfg.id}
                selected={activeConfig?.id === cfg.id}
                count={cfg.components.length}
                onClick={() => {
                  setSelectedConfigId(cfg.id);
                  setGradeFilter('all');
                  setSubjectFilter('all');
                }}
              >
                {cfg.title}
              </Chip>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Empty State */}
      {!activeConfig || !report ? (
        <EmptyState
          icon={Calculator}
          title="No linked progress reports yet"
          description="Link an end-of-term exam with CATs and in-class quizzes (e.g. 60% Exam + 30% CAT + 10% Quiz) to generate weighted final results."
          action={
            canEdit ? (
              <button
                type="button"
                onClick={openNewBuilder}
                className="btn-primary !min-h-[44px] !px-5 text-sm inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Create weighted report</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Active Report Summary Card */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone="me">
                    {activeConfig.term} {activeConfig.year}
                  </Pill>
                  <Pill tone={Math.abs(report.totalWeightPct - 100) < 0.01 ? 'ee' : 'ae'}>
                    Total weight {report.totalWeightPct}%
                  </Pill>
                </div>
                <h4 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {activeConfig.title}
                </h4>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  {activeConfig.components
                    .map((c) => `${c.weightPct}% ${c.label} (${EXAM_CATEGORY_LABELS[c.type]})`)
                    .join('  ·  ')}
                </p>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditBuilder(activeConfig)}
                      className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(activeConfig)}
                      className="btn-tonal !min-h-[40px] !px-3 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  disabled={report.rows.length === 0}
                  onClick={handleDownloadPdf}
                  className="btn-primary !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download PDF</span>
                </button>
              </div>
            </div>

            {report.excludedGrades.length > 0 && (
              <p className="rounded-[12px] bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-2 text-[11px] font-semibold text-[var(--mh-muted)]">
                Non-participating classes with zero entries excluded from report:{' '}
                <strong className="text-[var(--mh-text)]">{report.excludedGrades.join(', ')}</strong>
              </p>
            )}
          </GlassCard>

          <StatGrid columns={4}>
            <StatTile
              variant="centered"
              icon={Link2}
              label="Classes"
              value={report.participatingGrades.length}
              iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
              iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
            />
            <StatTile
              variant="centered"
              icon={Calculator}
              label="Assessed"
              value={report.rows.filter((r) => r.subjectsWithScores > 0).length}
              iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
              iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
            />
            <StatTile
              variant="centered"
              icon={Calculator}
              label="Overall Mean"
              value={
                !levelsOnly && report.overallMeanMark !== null
                  ? `${report.overallMeanMark.toFixed(1)}%`
                  : report.overallMeanLevel ?? '—'
              }
              iconBgClass="bg-[#12874b]"
              iconTextClass="text-white"
            />
            <StatTile
              variant="centered"
              icon={Calculator}
              label="EE + ME"
              value={
                report.overallEeMeRatePct !== null ? `${report.overallEeMeRatePct.toFixed(0)}%` : '—'
              }
              iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
              iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
            />
          </StatGrid>

          {/* Participating Class Summary */}
          {report.classSummaries.length > 0 && (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Participating Classes Summary
                </h4>
                <span className="text-xs font-semibold text-[var(--mh-muted)] num">
                  {report.classSummaries.length} {report.classSummaries.length === 1 ? 'class' : 'classes'}
                </span>
              </div>
              <div className="divide-y divide-[var(--mh-line)]">
                {report.classSummaries.map((cs) => (
                  <div
                    key={cs.gradeLabel}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {cs.gradeLabel}
                        </span>
                        <span className="text-xs font-semibold text-[var(--mh-muted)] num">
                          {cs.assessedCount}/{cs.learnerCount} assessed
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                        {cs.topSubject ? `Best: ${cs.topSubject}` : '—'}
                        {cs.weakSubject ? ` · Focus: ${cs.weakSubject}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {cs.eeMeRatePct !== null && (
                        <span className="text-xs font-bold text-[var(--mh-ee)] num">
                          {cs.eeMeRatePct.toFixed(0)}% EE/ME
                        </span>
                      )}
                      {!levelsOnly && cs.meanMark !== null && (
                        <span className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {cs.meanMark.toFixed(1)}%
                        </span>
                      )}
                      {cs.meanLevel && (
                        <Pill tone={levelToPillTone(cs.meanLevel)}>{cs.meanLevel}</Pill>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          {/* Filters */}
          {(report.participatingGrades.length > 1 || report.subjects.length > 1) && (
            <div className="no-print space-y-2">
              {report.participatingGrades.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <Chip
                    selected={gradeFilter === 'all'}
                    onClick={() => setGradeFilter('all')}
                  >
                    All participating classes
                  </Chip>
                  {report.participatingGrades.map((g) => (
                    <Chip
                      key={g}
                      selected={gradeFilter === g}
                      onClick={() => setGradeFilter(g)}
                    >
                      {g}
                    </Chip>
                  ))}
                </div>
              )}
              {report.subjects.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <Chip
                    selected={subjectFilter === 'all'}
                    onClick={() => setSubjectFilter('all')}
                  >
                    All subjects average
                  </Chip>
                  {report.subjects.map((subj) => (
                    <Chip
                      key={subj}
                      selected={subjectFilter === subj}
                      onClick={() => setSubjectFilter(subj)}
                    >
                      {subj}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Weighted Results Table */}
          {report.rows.length === 0 ? (
            <EmptyState
              icon={Calculator}
              title="No entries found yet"
              description="No marks have been recorded yet in the linked assessments for the selected classes."
            />
          ) : (
            <GlassCard padding="none" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-[var(--mh-navy)] text-white">
                      <th className="py-2.5 px-3 font-extrabold text-center w-12">Pos</th>
                      <th className="py-2.5 px-3 font-extrabold">Learner</th>
                      <th className="py-2.5 px-2.5 font-extrabold hidden sm:table-cell">Class</th>
                      {activeConfig.components.map((c) => (
                        <th key={c.id} className="py-2.5 px-2.5 font-extrabold text-center whitespace-nowrap">
                          <span className="block truncate max-w-[110px] mx-auto">{c.label}</span>
                          <span className="block text-[10px] font-bold text-white/75">
                            {c.weightPct}% {EXAM_CATEGORY_LABELS[c.type]}
                          </span>
                        </th>
                      ))}
                      {!levelsOnly && (
                        <th className="py-2.5 px-2.5 font-extrabold text-center whitespace-nowrap">
                          Final %
                        </th>
                      )}
                      <th className="py-2.5 px-2.5 font-extrabold text-center">Level</th>
                      <th className="py-2.5 px-2.5 font-extrabold text-center">Pts</th>
                      <th className="no-print py-2.5 px-2 w-8" aria-label="Details" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mh-line)]">
                    {report.rows.map((row) => (
                      <tr
                        key={row.learner.id}
                        onClick={() => setDetailRow(row)}
                        className="cursor-pointer hover:bg-[var(--mh-bg)]/80 transition-colors"
                      >
                        <td className="py-2.5 px-3 text-center num font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {row.position ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 min-w-[150px]">
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                            {row.learner.name}
                          </p>
                          <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                            Adm {row.learner.adm}
                            <span className="sm:hidden"> · {formatGradeLabel(row.learner.grade)}</span>
                          </p>
                        </td>
                        <td className="py-2.5 px-2.5 hidden sm:table-cell text-xs font-semibold text-[var(--mh-muted)] whitespace-nowrap">
                          {formatGradeLabel(row.learner.grade)}
                        </td>
                        {activeConfig.components.map((c) => {
                          const val = row.componentMeans[c.id];
                          if (val === null || val === undefined) {
                            return (
                              <td key={c.id} className="py-2.5 px-2.5 text-center text-[var(--mh-muted)]">
                                —
                              </td>
                            );
                          }
                          const cbc = markToCbc(Math.round(val));
                          return (
                            <td key={c.id} className="py-2.5 px-2.5 text-center num font-semibold whitespace-nowrap">
                              {levelsOnly ? (
                                cbc ? <Pill tone={levelToPillTone(cbc.level)}>{cbc.level}</Pill> : '—'
                              ) : (
                                `${val.toFixed(1)}%`
                              )}
                            </td>
                          );
                        })}
                        {!levelsOnly && (
                          <td className="py-2.5 px-2.5 text-center num font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap">
                            {row.meanMark !== null ? `${row.meanMark.toFixed(1)}%` : '—'}
                          </td>
                        )}
                        <td className="py-2.5 px-2.5 text-center">
                          {row.meanLevel ? (
                            <Pill tone={levelToPillTone(row.meanLevel)}>{row.meanLevel}</Pill>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-center num font-bold text-[var(--mh-text)]">
                          {row.subjectsWithScores > 0 ? row.totalPoints : '—'}
                        </td>
                        <td className="no-print py-2.5 px-2 text-[var(--mh-muted)]">
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          )}
        </>
      )}

      {/* Learner Subject Breakdown Modal */}
      <Sheet
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title={detailRow ? detailRow.learner.name : ''}
        subtitle={
          detailRow
            ? `${formatGradeLabel(detailRow.learner.grade)} · Adm ${detailRow.learner.adm}${
                detailRow.meanMark !== null && !levelsOnly
                  ? ` · Final ${detailRow.meanMark.toFixed(1)}%`
                  : ''
              }${detailRow.meanLevel ? ` (${detailRow.meanLevel})` : ''}`
            : undefined
        }
      >
        {detailRow && (
          <div className="space-y-3">
            {Object.values(detailRow.subjectResults).length === 0 ? (
              <p className="text-sm font-semibold text-[var(--mh-muted)]">
                No scores recorded yet across the linked assessments.
              </p>
            ) : (
              Object.values(detailRow.subjectResults)
                .sort((a, b) => a.subject.localeCompare(b.subject))
                .map((sr) => (
                  <div
                    key={sr.subject}
                    className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {sr.subject}
                      </span>
                      <div className="flex items-center gap-2">
                        {!levelsOnly && sr.finalMark !== null && (
                          <span className="num text-sm font-extrabold text-[var(--mh-primary)]">
                            {sr.finalMark.toFixed(1)}%
                          </span>
                        )}
                        {sr.level && (
                          <Pill tone={levelToPillTone(sr.level)}>{sr.level}</Pill>
                        )}
                      </div>
                    </div>
                    <div className="grid gap-1 text-xs">
                      {sr.contributions.map((ct) => (
                        <div key={ct.componentId} className="flex items-center justify-between gap-2 text-[var(--mh-muted)]">
                          <span className="truncate">
                            {ct.label} ({ct.weightPct}% {EXAM_CATEGORY_LABELS[ct.type]})
                          </span>
                          <span className="num font-bold text-[var(--mh-text)] shrink-0">
                            {ct.rawMark !== null
                              ? levelsOnly
                                ? markToCbc(Math.round(ct.rawMark))?.level ?? '—'
                                : `${ct.rawMark.toFixed(1)}% → ${ct.weightedContribution?.toFixed(1) ?? '—'} pts`
                              : 'No entry'}
                          </span>
                        </div>
                      ))}
                    </div>
                    {sr.weightUsedPct < 100 && (
                      <p className="text-[11px] font-semibold text-[var(--mh-ae)]">
                        Normalized over {sr.weightUsedPct}% of linked assessments recorded for this learner.
                      </p>
                    )}
                  </div>
                ))
            )}
          </div>
        )}
      </Sheet>

      {/* Builder Sheet */}
      <Sheet
        open={builderOpen}
        onClose={() => {
          if (!saving) setBuilderOpen(false);
        }}
        title={editingId ? 'Edit weighted progress report' : 'Link exams, CATs & quizzes'}
        subtitle="Combine assessments with percentage weights summing to 100%"
      >
        <form onSubmit={handleSaveConfig} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3 space-y-1.5">
              <label htmlFor="wp-title" className="mh-label block">
                Report title
              </label>
              <input
                id="wp-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="e.g. Term 3 Final Progress Report 2026"
                className="w-full"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="wp-term" className="mh-label block">
                Period
              </label>
              <select
                id="wp-term"
                value={draftTerm}
                onChange={(e) => setDraftTerm(e.target.value)}
                className="w-full"
              >
                {TERM_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wp-year" className="mh-label block">
                Year
              </label>
              <input
                id="wp-year"
                type="text"
                value={draftYear}
                onChange={(e) => setDraftYear(e.target.value)}
                placeholder="2026"
                className="w-full"
              />
            </div>
          </div>

          {/* Participating Classes */}
          <div className="space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="mh-label">Participating classes ({draftGrades.length})</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setDraftGrades(
                      activeGradesWithLearners.length > 0
                        ? [...activeGradesWithLearners]
                        : [...availableGrades]
                    )
                  }
                  className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                >
                  Active
                </button>
                <span className="text-[var(--mh-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => setDraftGrades([...availableGrades])}
                  className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                >
                  All
                </button>
                <span className="text-[var(--mh-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => setDraftGrades([])}
                  className="text-[11px] font-bold text-[var(--mh-muted)]"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableGrades.map((g) => (
                <Chip
                  key={g}
                  selected={draftGrades.includes(g)}
                  count={learnerCountByGrade.get(normalizeGradeKey(g)) ?? 0}
                  onClick={() => toggleDraftGrade(g)}
                >
                  {g}
                </Chip>
              ))}
            </div>
          </div>

          {/* Add Exams / CATs */}
          <div className="space-y-2">
            <span className="mh-label block">Pick exams &amp; CATs to link</span>
            {examDocs.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No exams created yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {examDocs.map((doc) => {
                  const sid = String(doc.body?.id ?? getDocIdFromPath(doc.path));
                  const label = String(doc.body?.title ?? doc.body?.name ?? sid);
                  const added = draftComponents.some(
                    (c) => c.sourceKind === 'exam' && c.sourceId === sid
                  );
                  return (
                    <Chip
                      key={doc.path}
                      selected={added}
                      count={EXAM_CATEGORY_LABELS[inferExamCategory(doc.body)]}
                      onClick={() => {
                        if (added) {
                          setDraftComponents((prev) =>
                            prev.filter((c) => !(c.sourceKind === 'exam' && c.sourceId === sid))
                          );
                        } else {
                          addExamComponent(doc);
                        }
                      }}
                    >
                      {label}
                    </Chip>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add In-class Quizzes / Assignments */}
          {linkableAssignments.length > 0 && (
            <div className="space-y-2">
              <span className="mh-label block">Pick in-class quizzes &amp; assignments</span>
              <div className="flex flex-wrap gap-1.5">
                {linkableAssignments.map((item) => {
                  const added = draftComponents.some(
                    (c) => c.sourceKind === 'assignment' && c.sourceId === item.id
                  );
                  return (
                    <Chip
                      key={item.id}
                      selected={added}
                      count={`${item.scoredCount} graded`}
                      onClick={() => {
                        if (added) {
                          setDraftComponents((prev) =>
                            prev.filter(
                              (c) => !(c.sourceKind === 'assignment' && c.sourceId === item.id)
                            )
                          );
                        } else {
                          addAssignmentComponent(item);
                        }
                      }}
                    >
                      {item.subj ? `${item.title} (${item.subj})` : item.title}
                    </Chip>
                  );
                })}
              </div>
            </div>
          )}

          {/* Weights Editor */}
          <div className="space-y-2.5 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="mh-label">Weights</span>
                <Pill tone={Math.abs(draftTotalWeight - 100) < 0.01 ? 'ee' : 'ae'} className="num">
                  Total {draftTotalWeight}%
                </Pill>
              </div>
              {draftComponents.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftComponents((prev) => applyStandardCbcPreset(prev))}
                    className="text-[11px] font-extrabold text-[var(--mh-primary)]"
                  >
                    60/30/10 preset
                  </button>
                  <span className="text-[var(--mh-muted)]">·</span>
                  <button
                    type="button"
                    onClick={() => setDraftComponents((prev) => balanceComponentWeights(prev))}
                    className="text-[11px] font-bold text-[var(--mh-muted)]"
                  >
                    Even split
                  </button>
                </div>
              )}
            </div>

            {draftComponents.length === 0 ? (
              <p className="text-xs font-semibold text-[var(--mh-muted)] py-1">
                Select one or more exams, CATs, or quizzes above to assign percentage weights.
              </p>
            ) : (
              <div className="space-y-2">
                {draftComponents.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-[12px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] p-2.5 flex flex-wrap items-center gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {c.label}
                      </p>
                    </div>
                    <select
                      value={c.type}
                      onChange={(e) =>
                        updateComponent(c.id, { type: e.target.value as ExamCategory })
                      }
                      aria-label={`Category for ${c.label}`}
                      className="!min-h-[38px] !py-1 !px-2 text-xs font-bold rounded-[10px]"
                    >
                      <option value="exam">Exam</option>
                      <option value="cat">CAT</option>
                      <option value="quiz">Quiz</option>
                    </select>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={c.weightPct}
                        onChange={(e) =>
                          updateComponent(c.id, {
                            weightPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        aria-label={`Weight percentage for ${c.label}`}
                        className="w-16 !min-h-[38px] !py-1 !px-2 text-xs font-extrabold num text-right rounded-[10px]"
                      />
                      <span className="text-xs font-extrabold text-[var(--mh-muted)]">%</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeComponent(c.id)}
                      aria-label={`Remove ${c.label}`}
                      className="h-9 w-9 rounded-[10px] inline-flex items-center justify-center text-[var(--mh-be)] hover:bg-[var(--mh-be-bg)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wp-notes" className="mh-label block">
              Report note (optional)
            </label>
            <textarea
              id="wp-notes"
              rows={2}
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              placeholder="e.g. Official end-of-year composite progress average"
              className="w-full text-sm"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              disabled={saving}
              onClick={() => setBuilderOpen(false)}
              className="btn-tonal !min-h-[46px] !px-4 text-sm"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={saving}
              idleLabel={editingId ? 'Save changes' : 'Save progress report'}
              savingLabel="Saving..."
              className="!min-h-[46px] !px-5 text-sm"
            />
          </div>
        </form>
      </Sheet>

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfig()}
        title={`Delete ${deleteTarget?.title ?? 'report'}?`}
        description="This only removes the linked report configuration. Individual exam, CAT, and quiz marks stay safe."
        confirmLabel="Delete report"
        destructive
        busy={deleting}
      />
    </section>
  );
}
