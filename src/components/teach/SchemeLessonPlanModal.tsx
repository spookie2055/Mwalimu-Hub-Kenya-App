import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { normalizeGradeToCode } from '../../lib/cbcCurriculumDefaults';
import { logTeachingRecord } from '../../lib/curriculumApi';
import {
  buildDefaultLessonPlanSteps,
  getLevelLessonMinutes,
  validateLessonPlanMinutes,
  type LessonPlanStep,
} from '../../lib/kicdCurriculum';
import {
  CBC_CORE_COMPETENCIES,
  CBC_PCIS,
  CBC_VALUES,
  getLessonPlan,
  getLessonPlanKey,
  hasLessonPlanContent,
  type LessonPlanData,
  type SchemeRow,
} from '../../lib/schemes';
import { formatGradeLabel } from '../../lib/teachHelpers';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard } from '../ui';

interface SchemeLessonPlanModalProps {
  rows: ReadonlyArray<SchemeRow>;
  activeRow: SchemeRow;
  plans: Record<string, LessonPlanData>;
  grade: string;
  subjName: string;
  term: string;
  year: string;
  classRollCount?: number;
  schoolSettings?: Record<string, unknown> | null;
  canEdit: boolean;
  saving: boolean;
  onSelectLesson: (row: SchemeRow) => void;
  onClose: () => void;
  onSave: (planKey: string, plan: LessonPlanData, silent?: boolean) => Promise<void>;
  onPrintSingle: (row: SchemeRow, draftPlan: LessonPlanData) => void;
  onPrintWeek: (week: number, activeRow: SchemeRow, draftPlan: LessonPlanData) => void;
  onPrintTerm: (activeRow: SchemeRow, draftPlan: LessonPlanData) => void;
}

function appendCommaToken(current: string, token: string): string {
  const parts = current
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.some((p) => p.toLowerCase() === token.toLowerCase())) {
    return current;
  }
  return [...parts, token].join(', ');
}

function formatStepsToDevText(steps: LessonPlanStep[]): string {
  return steps
    .map(
      (s, i) =>
        `${i + 1}. ${s.title} (${s.minutes} min)\nTeacher: ${s.teacherActivity}\nLearner: ${s.learnerActivity}`
    )
    .join('\n\n');
}

export function SchemeLessonPlanModal({
  rows,
  activeRow,
  plans,
  grade,
  subjName,
  term,
  year,
  classRollCount,
  schoolSettings,
  canEdit,
  saving,
  onSelectLesson,
  onClose,
  onSave,
  onPrintSingle,
  onPrintWeek,
  onPrintTerm,
}: SchemeLessonPlanModalProps) {
  const { activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const [loggingTaught, setLoggingTaught] = useState(false);
  const [markedTaughtKey, setMarkedTaughtKey] = useState<string | null>(null);
  const baseLessonMinutes = getLevelLessonMinutes(grade, schoolSettings);
  const expectedMinutes = activeRow.lessonSpan === 2 ? baseLessonMinutes * 2 : baseLessonMinutes;
  const autoRollStr =
    typeof classRollCount === 'number' && classRollCount > 0 ? String(classRollCount) : '';

  const initialPlan = useMemo(
    () => getLessonPlan(plans, activeRow.w, activeRow.l),
    [plans, activeRow.w, activeRow.l]
  );

  const [date, setDate] = useState(initialPlan?.date ?? '');
  const [time, setTime] = useState(initialPlan?.time ?? '');
  const [rollBoys, setRollBoys] = useState(initialPlan?.rollBoys ?? '');
  const [rollGirls, setRollGirls] = useState(initialPlan?.rollGirls ?? '');
  const [roll, setRoll] = useState(initialPlan?.roll || autoRollStr);
  const [resources, setResources] = useState(initialPlan?.resources ?? activeRow.resources ?? '');
  const [organisation, setOrganisation] = useState(
    initialPlan?.organisation ?? 'Whole class introduction, small group collaboration, individual practice.'
  );
  const [competencies, setCompetencies] = useState(initialPlan?.competencies ?? '');
  const [values, setValues] = useState(initialPlan?.values ?? '');
  const [pcis, setPcis] = useState(initialPlan?.pcis ?? '');
  const [steps, setSteps] = useState<LessonPlanStep[]>(() =>
    initialPlan?.steps && initialPlan.steps.length > 0
      ? initialPlan.steps
      : buildDefaultLessonPlanSteps(expectedMinutes)
  );
  const [extendedActivity, setExtendedActivity] = useState(initialPlan?.extendedActivity ?? '');
  const [assess, setAssess] = useState(initialPlan?.assess ?? activeRow.assess ?? '');
  const [assessmentTool, setAssessmentTool] = useState(initialPlan?.assessmentTool ?? '');
  const [refl, setRefl] = useState(initialPlan?.refl ?? '');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const p = getLessonPlan(plans, activeRow.w, activeRow.l);
    setDate(p?.date ?? '');
    setTime(p?.time ?? '');
    setRollBoys(p?.rollBoys ?? '');
    setRollGirls(p?.rollGirls ?? '');
    setRoll(p?.roll || autoRollStr);
    setResources(p?.resources ?? activeRow.resources ?? '');
    setOrganisation(
      p?.organisation ?? 'Whole class introduction, small group collaboration, individual practice.'
    );
    setCompetencies(p?.competencies ?? '');
    setValues(p?.values ?? '');
    setPcis(p?.pcis ?? '');
    setSteps(
      p?.steps && p.steps.length > 0 ? p.steps : buildDefaultLessonPlanSteps(expectedMinutes)
    );
    setExtendedActivity(p?.extendedActivity ?? '');
    setAssess(p?.assess ?? activeRow.assess ?? '');
    setAssessmentTool(p?.assessmentTool ?? '');
    setRefl(p?.refl ?? '');
    setDirty(false);
  }, [activeRow.w, activeRow.l, activeRow.resources, activeRow.assess, plans, expectedMinutes, autoRollStr]);

  // Auto-sum boys + girls into total roll when both provided
  const computedTotalRoll = useMemo(() => {
    const b = Number.parseInt(rollBoys, 10);
    const g = Number.parseInt(rollGirls, 10);
    if (Number.isFinite(b) && Number.isFinite(g) && b >= 0 && g >= 0 && (rollBoys !== '' || rollGirls !== '')) {
      return String((Number.isFinite(b) ? b : 0) + (Number.isFinite(g) ? g : 0));
    }
    return roll;
  }, [rollBoys, rollGirls, roll]);

  const minuteCheck = useMemo(
    () => validateLessonPlanMinutes(steps, expectedMinutes),
    [steps, expectedMinutes]
  );

  const buildDraft = (): LessonPlanData => {
    const introStep = steps[0];
    const concStep = steps[steps.length - 1];
    const devSteps = steps.length > 2 ? steps.slice(1, -1) : steps;
    return {
      date: date.trim(),
      time: time.trim(),
      duration: `${expectedMinutes} mins`,
      roll: computedTotalRoll.trim(),
      rollBoys: rollBoys.trim(),
      rollGirls: rollGirls.trim(),
      resources: resources.trim(),
      organisation: organisation.trim(),
      competencies: competencies.trim(),
      values: values.trim(),
      pcis: pcis.trim(),
      intro: introStep
        ? `${introStep.title} (${introStep.minutes} min) — Teacher: ${introStep.teacherActivity} | Learner: ${introStep.learnerActivity}`
        : '',
      dev: formatStepsToDevText(devSteps),
      conc: concStep
        ? `${concStep.title} (${concStep.minutes} min) — Teacher: ${concStep.teacherActivity} | Learner: ${concStep.learnerActivity}`
        : '',
      steps,
      extendedActivity: extendedActivity.trim(),
      assess: assess.trim(),
      assessmentTool: assessmentTool.trim(),
      refl: refl.trim(),
      updated: Date.now(),
    };
  };

  const weekOptions = useMemo(() => {
    const set = new Set<number>();
    rows.forEach((r) => set.add(r.w));
    return Array.from(set).sort((a, b) => a - b);
  }, [rows]);

  const lessonsInSelectedWeek = useMemo(
    () => rows.filter((r) => r.w === activeRow.w),
    [rows, activeRow.w]
  );

  const currentIdx = useMemo(
    () => rows.findIndex((r) => r.w === activeRow.w && r.l === activeRow.l),
    [rows, activeRow.w, activeRow.l]
  );
  const prevRow = currentIdx > 0 ? rows[currentIdx - 1] : null;
  const nextRow =
    currentIdx >= 0 && currentIdx < rows.length - 1 ? rows[currentIdx + 1] : null;

  const updateStep = (id: string, patch: Partial<LessonPlanStep>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const addDevStep = () => {
    const insertAt = Math.max(1, steps.length - 1);
    const devNum = Math.max(1, steps.length - 1);
    const newStep: LessonPlanStep = {
      id: `dev-${Date.now()}`,
      title: `Step ${devNum}: Learning Activity`,
      minutes: 5,
      teacherActivity: '',
      learnerActivity: '',
    };
    setSteps((prev) => [...prev.slice(0, insertAt), newStep, ...prev.slice(insertAt)]);
    setDirty(true);
  };

  const removeStep = (id: string) => {
    if (steps.length <= 2) return;
    setSteps((prev) => prev.filter((s) => s.id !== id));
    setDirty(true);
  };

  const switchToRow = async (target: SchemeRow | null) => {
    if (!target) return;
    if (dirty && canEdit && minuteCheck.valid) {
      await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), true);
    }
    onSelectLesson(target);
  };

  const saveExplicit = async () => {
    if (!canEdit) return;
    if (!minuteCheck.valid) {
      showError(minuteCheck.message);
      return;
    }
    await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), false);
    setDirty(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveExplicit();
  };

  const handleClose = async () => {
    if (dirty && canEdit && minuteCheck.valid) {
      await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), true);
    }
    onClose();
  };

  const inputClass = 'w-full disabled:opacity-70 !text-sm';

  return (
    <M3FullScreenPage
      open
      onClose={() => void handleClose()}
      title={`KICD Lesson Plan — Wk ${activeRow.w}, L${activeRow.l}`}
      subtitle={`${formatGradeLabel(grade)} · ${subjName} · ${term} ${year} · ${expectedMinutes} min`}
      onSave={canEdit ? () => void saveExplicit() : undefined}
      saveLabel={minuteCheck.valid ? 'Save plan' : 'Fix minutes'}
      saving={saving}
    >
      <div className="space-y-4">
        {/* Week & Lesson Picker + Previous / Next */}
        <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <label className="flex items-center gap-1.5 mh-label min-w-0">
              <span className="shrink-0">Week</span>
              <select
                aria-label="Select week"
                disabled={saving}
                value={activeRow.w}
                onChange={(e) => {
                  const firstInWeek = rows.find((r) => r.w === Number(e.target.value));
                  if (firstInWeek) void switchToRow(firstInWeek);
                }}
                className="!min-h-[42px] min-w-0 !text-xs font-mono tabular-nums"
              >
                {weekOptions.map((w) => (
                  <option key={w} value={w}>
                    Week {w}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 mh-label min-w-0 max-w-full">
              <span className="shrink-0">Lesson</span>
              <select
                aria-label="Select lesson"
                disabled={saving}
                value={activeRow.l}
                onChange={(e) => {
                  const target = rows.find(
                    (r) => r.w === activeRow.w && r.l === Number(e.target.value)
                  );
                  if (target) void switchToRow(target);
                }}
                className="!min-h-[42px] min-w-0 max-w-full sm:max-w-[240px] !text-xs"
              >
                {lessonsInSelectedWeek.map((r) => {
                  const planned = hasLessonPlanContent(getLessonPlan(plans, r.w, r.l));
                  return (
                    <option key={`${r.w}-${r.l}`} value={r.l}>
                      L{r.l} {planned ? '✓ ' : ''}— {r.sub || r.strand || 'Lesson'}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!prevRow || saving}
              onClick={() => void switchToRow(prevRow)}
              className="btn-tonal !min-h-[40px] !px-3 !text-xs"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={!nextRow || saving}
              onClick={() => void switchToRow(nextRow)}
              className="btn-tonal !min-h-[40px] !px-3 !text-xs"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </GlassCard>

        {/* Running total banner */}
        <div
          role={minuteCheck.valid ? 'status' : 'alert'}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-[16px] px-4 py-3 border text-xs sm:text-sm font-bold ${
            minuteCheck.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-300 text-red-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {minuteCheck.valid ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {minuteCheck.message}
          </span>
          {!minuteCheck.valid && canEdit && (
            <button
              type="button"
              onClick={() => {
                setSteps(buildDefaultLessonPlanSteps(expectedMinutes));
                setDirty(true);
              }}
              className="rounded-full bg-white border border-red-300 px-3 py-1 text-xs font-extrabold text-red-800 hover:bg-red-100"
            >
              Reset to {expectedMinutes} min
            </button>
          )}
        </div>

        {/* Print controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPrintSingle(activeRow, buildDraft())}
            className="btn-tonal !min-h-[40px] !px-3 !text-xs"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Print lesson plan (A4 Portrait)</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintWeek(activeRow.w, activeRow, buildDraft())}
            className="btn-tonal !min-h-[40px] !px-3 !text-xs"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Week {activeRow.w} plans</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintTerm(activeRow, buildDraft())}
            className="btn-tonal !min-h-[40px] !px-3 !text-xs"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Whole term plans</span>
          </button>
        </div>

        {/* Section 2, 3, 4: Strand/Sub-strand, Outcomes, KIQ */}
        <GlassCard padding="sm" className="px-4 py-3.5 text-xs text-[var(--mh-muted)] space-y-1.5">
          <p>
            <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              2. Strand &amp; Sub-strand:{' '}
            </strong>
            {activeRow.strand || '—'} {activeRow.sub ? `— ${activeRow.sub}` : ''}
          </p>
          <p className="whitespace-pre-line">
            <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              3. Specific Learning Outcomes:{' '}
            </strong>
            {activeRow.outcome || 'Not specified'}
          </p>
          <p className="whitespace-pre-line">
            <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              4. Key Inquiry Question(s):{' '}
            </strong>
            {activeRow.kiq || 'From curriculum design'}
          </p>
        </GlassCard>

        <GlassCard as="form" padding="md" onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Section 1: Header (Date, Time, Roll Boys/Girls/Total) */}
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              1. Header &amp; Class Roll ({expectedMinutes} min level duration)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="mh-label block mb-1">Date</label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setDirty(true);
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mh-label block mb-1">Time (timetable)</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="08:00 – 08:40"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mh-label block mb-1">Boys</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={rollBoys}
                  onChange={(e) => {
                    setRollBoys(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="22"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mh-label block mb-1">Girls</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={rollGirls}
                  onChange={(e) => {
                    setRollGirls(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="20"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mh-label block mb-1">Total Roll</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={computedTotalRoll}
                  onChange={(e) => {
                    setRoll(e.target.value);
                    setRollBoys('');
                    setRollGirls('');
                    setDirty(true);
                  }}
                  placeholder={autoRollStr || '42'}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Section 5: Core Competencies, Values, PCIs */}
          <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/45 p-3.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              5. Core Competencies, Values &amp; PCIs
            </h3>
            <div className="space-y-1">
              <label className="mh-label block">Core competencies</label>
              <input
                type="text"
                disabled={!canEdit}
                value={competencies}
                onChange={(e) => {
                  setCompetencies(e.target.value);
                  setDirty(true);
                }}
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1">
                  {CBC_CORE_COMPETENCIES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setCompetencies((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="rounded-full bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] px-2.5 py-1 text-[11px] font-semibold"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Values</label>
              <input
                type="text"
                disabled={!canEdit}
                value={values}
                onChange={(e) => {
                  setValues(e.target.value);
                  setDirty(true);
                }}
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1">
                  {CBC_VALUES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setValues((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="rounded-full bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] px-2.5 py-1 text-[11px] font-semibold"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1">
              <label className="mh-label block">PCIs</label>
              <input
                type="text"
                disabled={!canEdit}
                value={pcis}
                onChange={(e) => {
                  setPcis(e.target.value);
                  setDirty(true);
                }}
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1">
                  {CBC_PCIS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setPcis((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="rounded-full bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] px-2.5 py-1 text-[11px] font-semibold"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Section 6 & 7 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">6. Learning Resources</label>
              <input
                type="text"
                disabled={!canEdit}
                value={resources}
                onChange={(e) => {
                  setResources(e.target.value);
                  setDirty(true);
                }}
                placeholder="Approved KICD textbook, charts, realia..."
                className={inputClass}
              />
            </div>
            <div>
              <label className="mh-label block mb-1">7. Organisation of Learning</label>
              <input
                type="text"
                disabled={!canEdit}
                value={organisation}
                onChange={(e) => {
                  setOrganisation(e.target.value);
                  setDirty(true);
                }}
                className={inputClass}
              />
            </div>
          </div>

          {/* Sections 8, 9, 10: Timed Steps */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                8–10. Introduction, Lesson Development &amp; Conclusion (must equal {expectedMinutes} min)
              </h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={addDevStep}
                  className="btn-tonal !min-h-[34px] !px-3 text-xs inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add step
                </button>
              )}
            </div>

            {steps.map((step, idx) => (
              <div
                key={step.id}
                className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/40 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold text-[var(--mh-primary)] shrink-0">
                    #{idx + 1}
                  </span>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={step.title}
                    onChange={(e) => updateStep(step.id, { title: e.target.value })}
                    className="flex-1 min-w-[160px] !text-xs font-bold"
                  />
                  <label className="flex items-center gap-1 text-xs font-bold shrink-0">
                    <input
                      type="number"
                      min={1}
                      max={expectedMinutes}
                      disabled={!canEdit}
                      value={step.minutes}
                      onChange={(e) =>
                        updateStep(step.id, {
                          minutes: Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0),
                        })
                      }
                      className="w-16 text-center !text-xs font-mono"
                    />
                    <span>min</span>
                  </label>
                  {canEdit && steps.length > 2 && idx > 0 && idx < steps.length - 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${step.title}`}
                      onClick={() => removeStep(step.id)}
                      className="p-1.5 rounded-full text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={step.teacherActivity}
                    onChange={(e) => updateStep(step.id, { teacherActivity: e.target.value })}
                    placeholder="Teacher activity..."
                    className="w-full !text-xs"
                  />
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={step.learnerActivity}
                    onChange={(e) => updateStep(step.id, { learnerActivity: e.target.value })}
                    placeholder="Learner activity..."
                    className="w-full !text-xs"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Section 11, 12, 13 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">11. Extended Activity / Homework</label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={extendedActivity}
                onChange={(e) => {
                  setExtendedActivity(e.target.value);
                  setDirty(true);
                }}
                placeholder="Take-home practice or community link..."
                className="w-full !text-sm"
              />
            </div>
            <div>
              <label className="mh-label block mb-1">12. Assessment Method &amp; Tool</label>
              <input
                type="text"
                disabled={!canEdit}
                value={assess}
                onChange={(e) => {
                  setAssess(e.target.value);
                  setDirty(true);
                }}
                placeholder="Method: Oral questions, observation, written quiz"
                className={`${inputClass} mb-2`}
              />
              <input
                type="text"
                disabled={!canEdit}
                value={assessmentTool}
                onChange={(e) => {
                  setAssessmentTool(e.target.value);
                  setDirty(true);
                }}
                placeholder="Tool: Checklist, rubric, marking scheme"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="mh-label block mb-1">13. Reflection</label>
            <textarea
              rows={2}
              disabled={!canEdit}
              value={refl}
              onChange={(e) => {
                setRefl(e.target.value);
                setDirty(true);
              }}
              placeholder="Post-lesson reflection (strengths, learners needing support, next action)..."
              className="w-full !text-sm"
            />
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
              <span className="text-xs font-semibold text-[var(--mh-muted)]">
                {minuteCheck.valid
                  ? dirty
                    ? 'Ready to save'
                    : 'Saved'
                  : 'Saving is blocked until step minutes equal the exact lesson length.'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loggingTaught || markedTaughtKey === getLessonPlanKey(activeRow.w, activeRow.l)}
                  onClick={async () => {
                    const key = getLessonPlanKey(activeRow.w, activeRow.l);
                    setLoggingTaught(true);
                    try {
                      const gCode = normalizeGradeToCode(grade);
                      const laCode = subjName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'GEN';
                      const subKey = `${gCode}:${laCode}:${String(activeRow.sub || activeRow.strand || key).trim().slice(0, 40)}`;
                      const res = await logTeachingRecord({
                        schoolId: activeSchoolId ?? undefined,
                        gradeCode: gCode,
                        learningAreaCode: laCode,
                        strandName: String(activeRow.strand || ''),
                        subStrandKey: subKey,
                        subStrandName: String(activeRow.sub || activeRow.strand || 'Lesson'),
                        taughtDate: date || new Date().toISOString().slice(0, 10),
                        lessonKey: key,
                        notes: refl.trim() || undefined,
                      });
                      setMarkedTaughtKey(key);
                      showSuccess(
                        res.queuedOffline
                          ? 'Saved offline — will sync to Coverage Dashboard when online.'
                          : res.deduplicated
                          ? 'This lesson is already logged in Curriculum Coverage.'
                          : 'Lesson recorded in Curriculum Coverage.'
                      );
                    } catch (err) {
                      showError(err);
                    } finally {
                      setLoggingTaught(false);
                    }
                  }}
                  className="btn-tonal !min-h-[42px] !px-4 text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {markedTaughtKey === getLessonPlanKey(activeRow.w, activeRow.l)
                    ? 'Logged as taught'
                    : loggingTaught
                    ? 'Logging...'
                    : 'Mark lesson taught'}
                </button>
                <button
                  type="submit"
                  disabled={saving || !minuteCheck.valid}
                  className="btn-primary !min-h-[42px] !px-5 text-xs disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save lesson plan'}
                </button>
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </M3FullScreenPage>
  );
}
