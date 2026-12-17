import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
} from 'lucide-react';
import { parseGradeNumber } from '../../lib/cbc';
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

export function SchemeLessonPlanModal({
  rows,
  activeRow,
  plans,
  grade,
  subjName,
  term,
  year,
  classRollCount,
  canEdit,
  saving,
  onSelectLesson,
  onClose,
  onSave,
  onPrintSingle,
  onPrintWeek,
  onPrintTerm,
}: SchemeLessonPlanModalProps) {
  const gradeNum = parseGradeNumber(grade);
  const defaultDuration = gradeNum !== null && gradeNum <= 3 ? '35 mins' : '40 mins';
  const autoRollStr =
    typeof classRollCount === 'number' && classRollCount > 0 ? String(classRollCount) : '';

  const initialPlan = useMemo(
    () => getLessonPlan(plans, activeRow.w, activeRow.l),
    [plans, activeRow.w, activeRow.l]
  );

  const [date, setDate] = useState(initialPlan?.date ?? '');
  const [duration, setDuration] = useState(initialPlan?.duration ?? defaultDuration);
  const [roll, setRoll] = useState(initialPlan?.roll || autoRollStr);
  const [resources, setResources] = useState(initialPlan?.resources ?? '');
  const [competencies, setCompetencies] = useState(initialPlan?.competencies ?? '');
  const [values, setValues] = useState(initialPlan?.values ?? '');
  const [pcis, setPcis] = useState(initialPlan?.pcis ?? '');
  const [diffSupport, setDiffSupport] = useState(
    initialPlan?.diffSupport ?? initialPlan?.diff?.support ?? ''
  );
  const [diffCore, setDiffCore] = useState(
    initialPlan?.diffCore ?? initialPlan?.diff?.core ?? ''
  );
  const [diffEnrichment, setDiffEnrichment] = useState(
    initialPlan?.diffEnrichment ?? initialPlan?.diff?.enrichment ?? ''
  );
  const [intro, setIntro] = useState(initialPlan?.intro ?? '');
  const [dev, setDev] = useState(initialPlan?.dev ?? '');
  const [conc, setConc] = useState(initialPlan?.conc ?? '');
  const [assess, setAssess] = useState(initialPlan?.assess ?? '');
  const [refl, setRefl] = useState(initialPlan?.refl ?? '');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const p = getLessonPlan(plans, activeRow.w, activeRow.l);
    setDate(p?.date ?? '');
    setDuration(p?.duration ?? defaultDuration);
    setRoll(p?.roll || autoRollStr);
    setResources(p?.resources ?? '');
    setCompetencies(p?.competencies ?? '');
    setValues(p?.values ?? '');
    setPcis(p?.pcis ?? '');
    setDiffSupport(p?.diffSupport ?? p?.diff?.support ?? '');
    setDiffCore(p?.diffCore ?? p?.diff?.core ?? '');
    setDiffEnrichment(p?.diffEnrichment ?? p?.diff?.enrichment ?? '');
    setIntro(p?.intro ?? '');
    setDev(p?.dev ?? '');
    setConc(p?.conc ?? '');
    setAssess(p?.assess ?? '');
    setRefl(p?.refl ?? '');
    setDirty(false);
  }, [activeRow.w, activeRow.l, plans, defaultDuration, autoRollStr]);

  const buildDraft = (): LessonPlanData => {
    const cleanSupport = diffSupport.trim();
    const cleanCore = diffCore.trim();
    const cleanEnrichment = diffEnrichment.trim();
    return {
      date: date.trim(),
      duration: duration.trim(),
      roll: roll.trim(),
      resources: resources.trim(),
      competencies: competencies.trim(),
      values: values.trim(),
      pcis: pcis.trim(),
      diffSupport: cleanSupport,
      diffCore: cleanCore,
      diffEnrichment: cleanEnrichment,
      diff: {
        support: cleanSupport,
        core: cleanCore,
        enrichment: cleanEnrichment,
      },
      intro: intro.trim(),
      dev: dev.trim(),
      conc: conc.trim(),
      assess: assess.trim(),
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

  const switchToRow = async (target: SchemeRow | null) => {
    if (!target) return;
    if (dirty && canEdit) {
      await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), true);
    }
    onSelectLesson(target);
  };

  const handleWeekSelect = async (nextW: number) => {
    const firstInWeek = rows.find((r) => r.w === nextW);
    if (firstInWeek) {
      await switchToRow(firstInWeek);
    }
  };

  const handleLessonSelect = async (nextL: number) => {
    const target = rows.find((r) => r.w === activeRow.w && r.l === nextL);
    if (target) {
      await switchToRow(target);
    }
  };

  const saveExplicit = async () => {
    if (!canEdit) return;
    await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), false);
    setDirty(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveExplicit();
  };

  const handleClose = async () => {
    if (dirty && canEdit) {
      await onSave(getLessonPlanKey(activeRow.w, activeRow.l), buildDraft(), true);
    }
    onClose();
  };

  const inputClass = 'w-full disabled:opacity-70 !text-sm';

  return (
    <M3FullScreenPage
      open
      onClose={() => void handleClose()}
      title={`Lesson plan — Wk ${activeRow.w}, L${activeRow.l}`}
      subtitle={`${formatGradeLabel(grade)} · ${subjName} · ${term} ${year}`}
      onSave={canEdit ? () => void saveExplicit() : undefined}
      saveLabel="Save"
      saving={saving}
    >
      <div className="space-y-4">
        {/* Week & Lesson Picker + Previous / Next Controls */}
        <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <label className="flex items-center gap-1.5 mh-label min-w-0">
              <span className="shrink-0">Week</span>
              <select
                aria-label="Select week"
                disabled={saving}
                value={activeRow.w}
                onChange={(e) => void handleWeekSelect(Number(e.target.value))}
                className="!min-h-[46px] min-w-0 !text-xs font-mono tabular-nums"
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
                onChange={(e) => void handleLessonSelect(Number(e.target.value))}
                className="!min-h-[46px] min-w-0 max-w-full sm:max-w-[220px] !text-xs"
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
              className="btn-tonal !min-h-[46px] !px-3.5 !text-xs"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={!nextRow || saving}
              onClick={() => void switchToRow(nextRow)}
              className="btn-tonal !min-h-[46px] !px-3.5 !text-xs"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </GlassCard>

        {/* PDF Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPrintSingle(activeRow, buildDraft())}
            className="btn-tonal !min-h-[46px] !text-xs"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Download this lesson plan</span>
          </button>

          <button
            type="button"
            onClick={() => onPrintWeek(activeRow.w, activeRow, buildDraft())}
            className="btn-tonal !min-h-[46px] !text-xs"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Plans for this week (Wk {activeRow.w})</span>
          </button>

          <button
            type="button"
            onClick={() => onPrintTerm(activeRow, buildDraft())}
            className="btn-tonal !min-h-[46px] !text-xs"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Plans for the whole term</span>
          </button>
        </div>

        {/* Scheme Context */}
        <GlassCard padding="sm" className="px-4 py-3.5 text-xs text-[var(--mh-muted)] space-y-1">
          <p>
            <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Strand & Sub-strand:{' '}
            </span>
            {activeRow.strand || '—'}
            {activeRow.sub ? ` — ${activeRow.sub}` : ''}
          </p>
          <p>
            <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Specific learning outcome:{' '}
            </span>
            {activeRow.outcome || 'Not specified'}
          </p>
          {activeRow.ex && (
            <p>
              <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Learning experiences / Ref:{' '}
              </span>
              {activeRow.ex}
            </p>
          )}
        </GlassCard>

        <GlassCard as="form" padding="md" onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">
                Date
              </label>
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

            <div className="space-y-1">
              <label className="mh-label block">
                Duration
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={duration}
                onChange={(e) => {
                  setDuration(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. 40 mins"
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="mh-label block">
                  Roll / Class size
                </label>
                {canEdit && autoRollStr && roll !== autoRollStr && (
                  <button
                    type="button"
                    onClick={() => {
                      setRoll(autoRollStr);
                      setDirty(true);
                    }}
                    className="text-[11px] font-bold text-[var(--mh-primary)] hover:underline"
                  >
                    Use class roll ({autoRollStr})
                  </button>
                )}
              </div>
              <input
                type="text"
                disabled={!canEdit}
                value={roll}
                onChange={(e) => {
                  setRoll(e.target.value);
                  setDirty(true);
                }}
                placeholder={autoRollStr ? `Auto: ${autoRollStr}` : 'e.g. 42'}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="mh-label block">
              Learning resources
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={resources}
              onChange={(e) => {
                setResources(e.target.value);
                setDirty(true);
              }}
              placeholder="e.g. KLB Learner's Book p.14, counters, place value chart"
              className={inputClass}
            />
          </div>

          {/* Core competencies, Values, PCIs */}
          <div className="space-y-3 rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-4">
            <div className="space-y-1.5">
              <label className="mh-label block">
                Core competencies
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={competencies}
                onChange={(e) => {
                  setCompetencies(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. Communication & collaboration, Critical thinking & problem solving"
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {CBC_CORE_COMPETENCIES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setCompetencies((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="btn-tonal !min-h-[38px] !px-3 !rounded-[12px] !text-xs"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">
                Values
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={values}
                onChange={(e) => {
                  setValues(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. Respect, Responsibility, Unity"
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {CBC_VALUES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setValues((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="btn-tonal !min-h-[38px] !px-3 !rounded-[12px] !text-xs"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">
                Pertinent and contemporary issues (PCIs)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={pcis}
                onChange={(e) => {
                  setPcis(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. Environmental conservation, Health & hygiene"
                className={inputClass}
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {CBC_PCIS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setPcis((prev) => appendCommaToken(prev, item));
                        setDirty(true);
                      }}
                      className="btn-tonal !min-h-[38px] !px-3 !rounded-[12px] !text-xs"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Differentiation */}
          <div className="space-y-2">
            <p className="mh-label">
              Differentiation
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--mh-muted)]">
                  Support
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={diffSupport}
                  onChange={(e) => {
                    setDiffSupport(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Guided scaffolding for learners needing extra help..."
                  className="w-full disabled:opacity-70 !text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="mh-label block">
                  Core
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={diffCore}
                  onChange={(e) => {
                    setDiffCore(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Standard learning activity for the class..."
                  className="w-full disabled:opacity-70 !text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="mh-label block">
                  Enrichment
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={diffEnrichment}
                  onChange={(e) => {
                    setDiffEnrichment(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Extension task for fast-finishing learners..."
                  className="w-full disabled:opacity-70 !text-sm"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="mh-label block">
              Introduction
            </label>
            <textarea
              rows={2}
              disabled={!canEdit}
              value={intro}
              onChange={(e) => {
                setIntro(e.target.value);
                setDirty(true);
              }}
              placeholder="Warm-up, link to prior knowledge, key inquiry question..."
              className="w-full disabled:opacity-70 !text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">
              Lesson development steps
            </label>
            <textarea
              rows={4}
              disabled={!canEdit}
              value={dev}
              onChange={(e) => {
                setDev(e.target.value);
                setDirty(true);
              }}
              placeholder="Step 1: ...\nStep 2: ...\nStep 3: ..."
              className="w-full disabled:opacity-70 !text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">
                Conclusion
              </label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={conc}
                onChange={(e) => {
                  setConc(e.target.value);
                  setDirty(true);
                }}
                placeholder="Summary, wrap-up, or extended activity..."
                className="w-full disabled:opacity-70 !text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="mh-label block">
                Assessment
              </label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={assess}
                onChange={(e) => {
                  setAssess(e.target.value);
                  setDirty(true);
                }}
                placeholder="Observation checklist, oral questions, written exercise..."
                className="w-full disabled:opacity-70 !text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="mh-label block">
              Reflection
            </label>
            <textarea
              rows={2}
              disabled={!canEdit}
              value={refl}
              onChange={(e) => {
                setRefl(e.target.value);
                setDirty(true);
              }}
              placeholder="Notes after delivering the lesson..."
              className="w-full disabled:opacity-70 !text-sm"
            />
          </div>

          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            {canEdit
              ? dirty
                ? 'Unsaved edits (saved automatically when switching lessons)'
                : 'Saved'
              : 'Read-only view'}
          </p>
        </GlassCard>
      </div>
    </M3FullScreenPage>
  );
}
