import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  LayoutGrid,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  generateClassArrangementPlans,
  type ArrangementGroup,
  type ArrangementPlanId,
  type ClassArrangementPlan,
} from '../../../lib/classArrangementPlanner';
import type {
  CareerPortfolioRecord,
  CocurricularParticipationRecord,
  InterventionRecord,
  TuesdayReferralRecord,
} from '../../../lib/teacherWorkspaceStore';
import type { DocRecord } from '../../../types/app';
import { Chip, EmptyState, GlassCard, Pill } from '../../ui';

interface WorkspaceArrangementSectionProps {
  schoolId: string;
  schoolName: string;
  grade: string;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  interventions: ReadonlyArray<InterventionRecord>;
  tuesdayReferrals: ReadonlyArray<TuesdayReferralRecord>;
  cocurricularParticipation: ReadonlyArray<CocurricularParticipationRecord>;
  careerPortfolios: ReadonlyArray<CareerPortfolioRecord>;
  onNotify: (message: string) => void;
}

interface SavedArrangementMeta {
  planId: ArrangementPlanId;
  seed: number;
  savedAt: string;
}

function storageKey(schoolId: string, grade: string): string {
  return `mh_class_arrangement_${schoolId}_${grade.toLowerCase().replace(/\s+/g, '_')}`;
}

function loadSavedMeta(schoolId: string, grade: string): SavedArrangementMeta | null {
  try {
    const raw = localStorage.getItem(storageKey(schoolId, grade));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedArrangementMeta>;
    if (!parsed.planId || typeof parsed.seed !== 'number') return null;
    return {
      planId: parsed.planId,
      seed: parsed.seed,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function MetricBar({ label, value }: { label: string; value: number }) {
  const toneClass =
    value >= 82
      ? 'bg-emerald-500'
      : value >= 65
      ? 'bg-blue-500'
      : 'bg-amber-500';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-bold">
        <span className="text-[var(--mh-muted)]">{label}</span>
        <span className="num text-[var(--mh-navy)] dark:text-slate-100">{value}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700/70 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${toneClass}`}
          style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
        />
      </div>
    </div>
  );
}

function GroupCard({
  group,
  showPrivacyDetails,
}: {
  group: ArrangementGroup;
  showPrivacyDetails: boolean;
}) {
  const zoneTone =
    group.zone === 'Front Row (Teacher Focus)'
      ? 'primary'
      : group.zone === 'Middle Zone'
      ? 'me'
      : 'neutral';

  return (
    <GlassCard padding="sm" className="space-y-2.5 flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {group.label}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
            {group.genderSummary} · {group.bandSummary}
          </p>
        </div>
        <Pill tone={zoneTone}>
          {group.zone === 'Front Row (Teacher Focus)'
            ? 'Front zone'
            : group.zone === 'Middle Zone'
            ? 'Middle zone'
            : 'Back zone'}
        </Pill>
      </div>

      {group.focusSubjects.length > 0 && (
        <p className="text-[11px] font-bold text-[var(--mh-primary)]">
          Peer support focus: {group.focusSubjects.join(', ')}
        </p>
      )}

      <div className="divide-y divide-[var(--mh-line)]">
        {group.members.map((m) => (
          <div key={m.learner.learnerId} className="py-2 first:pt-0.5 last:pb-0.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100 truncate">
                  {m.learner.name}
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)]">
                  {m.role} · Adm {m.learner.adm}
                  {m.learner.gender !== 'U' ? ` · ${m.learner.gender}` : ''}
                  {m.learner.latestAvgPct !== null ? ` · ${m.learner.latestAvgPct}%` : ''}
                </p>
              </div>
              <Pill
                tone={
                  m.learner.band === 'EE'
                    ? 'ee'
                    : m.learner.band === 'ME'
                    ? 'me'
                    : m.learner.band === 'AE'
                    ? 'ae'
                    : m.learner.band === 'BE'
                    ? 'be'
                    : 'neutral'
                }
              >
                {m.learner.band === 'None' ? 'No mark' : m.learner.band}
              </Pill>
            </div>
            {showPrivacyDetails && m.rationale.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {m.rationale.slice(0, 2).map((reason) => (
                  <span
                    key={reason}
                    className="text-[10px] font-semibold text-[var(--mh-muted)] bg-[var(--mh-bg)] dark:bg-slate-800/80 border border-[var(--mh-line)] rounded-md px-1.5 py-0.5"
                  >
                    {reason}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] pt-1 border-t border-[var(--mh-line)] mt-auto">
        {group.groupRationale}
      </p>
    </GlassCard>
  );
}

export function WorkspaceArrangementSection({
  schoolId,
  schoolName,
  grade,
  learnerDocs,
  examDocs,
  markDocs,
  interventions,
  tuesdayReferrals,
  cocurricularParticipation,
  careerPortfolios,
  onNotify,
}: WorkspaceArrangementSectionProps) {
  const initialSaved = useMemo(() => loadSavedMeta(schoolId, grade), [schoolId, grade]);
  const [seed, setSeed] = useState<number>(() => initialSaved?.seed ?? 42);
  const [selectedPlanId, setSelectedPlanId] = useState<ArrangementPlanId>(
    () => initialSaved?.planId ?? 'mixed_clusters'
  );
  const [savedMeta, setSavedMeta] = useState<SavedArrangementMeta | null>(initialSaved);
  const [teacherMode, setTeacherMode] = useState(true);

  const bundle = useMemo(
    () =>
      generateClassArrangementPlans({
        grade,
        learnerDocs,
        examDocs,
        markDocs,
        interventions,
        tuesdayReferrals,
        cocurricularParticipation,
        careerPortfolios,
        seed,
      }),
    [
      grade,
      learnerDocs,
      examDocs,
      markDocs,
      interventions,
      tuesdayReferrals,
      cocurricularParticipation,
      careerPortfolios,
      seed,
    ]
  );

  const activePlan: ClassArrangementPlan | null =
    bundle.plans.find((p) => p.id === selectedPlanId) ?? bundle.plans[0] ?? null;

  const isActiveSaved = Boolean(
    savedMeta && activePlan && savedMeta.planId === activePlan.id && savedMeta.seed === seed
  );

  const handleSavePlan = () => {
    if (!activePlan) return;
    const meta: SavedArrangementMeta = {
      planId: activePlan.id,
      seed,
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(storageKey(schoolId, grade), JSON.stringify(meta));
      setSavedMeta(meta);
      onNotify(`Saved "${activePlan.title}" for ${grade}.`);
    } catch {
      onNotify(`Applied "${activePlan.title}" for this session.`);
    }
  };

  const handleRegenerate = () => {
    setSeed((prev) => prev + 29);
    onNotify('Generated a fresh balanced classroom rotation.');
  };

  const handlePrintChart = () => {
    const wasTeacherMode = teacherMode;
    // Switch to clean wall-chart mode (hiding private support flags) before printing
    setTeacherMode(false);
    window.setTimeout(() => {
      window.print();
      if (wasTeacherMode) setTeacherMode(true);
    }, 120);
  };

  if (bundle.profiles.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={`No learners in ${grade}`}
        description="Add learners to this class to generate CBC-balanced seating and collaboration plans."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-2">
              <LayoutGrid className="h-4.5 w-4.5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <span>CBC Class Arrangement Plans — {grade}</span>
            </h3>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Balances academic bands, subject strengths, gender, age, accessibility priority, active interventions, restorative structure, co-curricular leadership, and career pathways.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={handleRegenerate}
              className="btn-tonal !min-h-[40px] !px-3.5 !text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>New rotation</span>
            </button>
            <button
              type="button"
              onClick={handlePrintChart}
              className="btn-tonal !min-h-[40px] !px-3.5 !text-xs"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Print wall chart</span>
            </button>
            <button
              type="button"
              onClick={handleSavePlan}
              className="btn-primary !min-h-[40px] !px-3.5 !text-xs"
            >
              <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isActiveSaved ? 'Saved plan' : 'Save plan'}</span>
            </button>
          </div>
        </div>

        {/* Profile variables used */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <Pill tone="neutral">{bundle.completeness.totalLearners} learners</Pill>
          <Pill tone={bundle.completeness.withMarks > 0 ? 'ee' : 'ae'}>
            {bundle.completeness.withMarks} with marks
          </Pill>
          <Pill tone={bundle.completeness.withGender > 0 ? 'me' : 'neutral'}>
            {bundle.completeness.withGender} with gender
          </Pill>
          <Pill tone={bundle.completeness.withDob > 0 ? 'me' : 'neutral'}>
            {bundle.completeness.withDob} with age
          </Pill>
          {bundle.completeness.withSpecialNeedsFlag > 0 && (
            <Pill tone="primary">
              {bundle.completeness.withSpecialNeedsFlag} accessibility priority
            </Pill>
          )}
          {bundle.completeness.withInterventions > 0 && (
            <Pill tone="ae">
              {bundle.completeness.withInterventions} active support
            </Pill>
          )}
          {bundle.completeness.withCocurricular > 0 && (
            <Pill tone="ee">
              {bundle.completeness.withCocurricular} club/leadership
            </Pill>
          )}
          {bundle.completeness.withCareerPortfolio > 0 && (
            <Pill tone="primary">
              {bundle.completeness.withCareerPortfolio} career profiles
            </Pill>
          )}
        </div>

        {bundle.completeness.suggestions.length > 0 && (
          <div className="rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--mh-muted)] print:hidden">
            <span className="font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
              Tip to sharpen recommendations:{' '}
            </span>
            {bundle.completeness.suggestions[0]}
          </div>
        )}
      </GlassCard>

      {/* Plan selector cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 print:hidden">
        {bundle.plans.map((plan, idx) => {
          const isSelected = activePlan?.id === plan.id;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => setSelectedPlanId(plan.id)}
              className={`text-left rounded-[16px] border p-3.5 transition-all space-y-2 ${
                isSelected
                  ? 'border-[var(--mh-primary)] bg-[rgba(var(--mh-primary-rgb),0.08)] shadow-sm'
                  : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#11192e] hover:border-[var(--mh-primary)]/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[var(--mh-primary)] flex items-center gap-1">
                  {idx === 0 && <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  {idx === 0 ? 'Best match' : plan.layoutType}
                </span>
                <Pill tone={plan.metrics.overallBalanceScore >= 82 ? 'ee' : 'me'}>
                  {plan.metrics.overallBalanceScore}/100
                </Pill>
              </div>
              <div>
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100 leading-snug">
                  {plan.title}
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5 line-clamp-2">
                  {plan.bestFor}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected plan detail */}
      {activePlan && (
        <div className="space-y-4">
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-primary)] hidden print:block">
                  {schoolName} · {grade} Classroom Arrangement Chart
                </p>
                <h4 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-2">
                  <span>{activePlan.title}</span>
                  {isActiveSaved && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 print:hidden">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Active
                    </span>
                  )}
                </h4>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">{activePlan.subtitle}</p>
              </div>

              <div className="flex items-center gap-2 print:hidden">
                <Chip selected={teacherMode} onClick={() => setTeacherMode(true)}>
                  Teacher notes
                </Chip>
                <Chip selected={!teacherMode} onClick={() => setTeacherMode(false)}>
                  Wall-chart view
                </Chip>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
              <MetricBar label="Academic mix" value={activePlan.metrics.academicMix} />
              <MetricBar label="Gender balance" value={activePlan.metrics.genderBalance} />
              <MetricBar label="Support coverage" value={activePlan.metrics.supportCoverage} />
              <MetricBar label="Front accessibility" value={activePlan.metrics.accessibilityPriority} />
              <MetricBar label="Leadership spread" value={activePlan.metrics.leadershipSpread} />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {activePlan.cbcCompetencies.map((comp) => (
                <Pill key={comp} tone="primary">
                  {comp}
                </Pill>
              ))}
              {!teacherMode && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--mh-muted)] ml-auto">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Privacy-safe display (sensitive notes hidden)
                </span>
              )}
            </div>
          </GlassCard>

          {/* Front of class visual indicator */}
          <div className="rounded-[12px] border border-dashed border-[var(--mh-primary)]/45 bg-[rgba(var(--mh-primary-rgb),0.05)] py-2 px-4 text-center text-[11px] font-extrabold uppercase tracking-widest text-[var(--mh-primary)]">
            Front of Classroom · Board &amp; Teacher Zone
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {activePlan.groups.map((group) => (
              <GroupCard
                key={group.id}
                group={group}
                showPrivacyDetails={teacherMode}
              />
            ))}
          </div>

          {teacherMode && (
            <GlassCard padding="sm" className="space-y-1.5 print:hidden">
              <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                CBC Facilitation Notes (Teacher Copy)
              </p>
              <ul className="list-disc list-inside space-y-1 text-xs font-semibold text-[var(--mh-muted)]">
                {activePlan.teacherTips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </GlassCard>
          )}
        </div>
      )}
    </div>
  );
}
