import { useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../../ui';
import {
  evaluateInterventionDelta,
  type ClassPerformanceSnapshot,
} from '../../../lib/workspaceIntelligence';
import type { InterventionRecord } from '../../../lib/teacherWorkspaceStore';

interface WorkspaceInterventionsSectionProps {
  schoolId: string;
  grade: string;
  teacherId: string;
  teacherName: string;
  snapshot: ClassPerformanceSnapshot;
  interventions: ReadonlyArray<InterventionRecord>;
  migrationPending: boolean;
  onCreate: (payload: Omit<InterventionRecord, 'id' | 'created_at'> & { created_by?: string | null }) => Promise<void>;
  onEvaluate: (params: {
    id: string;
    post_score: number | null;
    status: InterventionRecord['status'];
    outcome_summary: string;
  }) => Promise<void>;
}

export function WorkspaceInterventionsSection({
  schoolId,
  grade,
  teacherId,
  teacherName,
  snapshot,
  interventions,
  migrationPending,
  onCreate,
  onEvaluate,
}: WorkspaceInterventionsSectionProps) {
  const [learnerId, setLearnerId] = useState(snapshot.decliningLearners[0]?.learnerId ?? snapshot.learners[0]?.learnerId ?? '');
  const [subjectCode, setSubjectCode] = useState('ALL');
  const [identifiedIssue, setIdentifiedIssue] = useState('');
  const [actionPlan, setActionPlan] = useState('');
  const [baselineScore, setBaselineScore] = useState('');
  const [targetScore, setTargetScore] = useState('');
  const [reassessmentDate, setReassessmentDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [evalTargetId, setEvalTargetId] = useState<string | null>(null);
  const [evalScore, setEvalScore] = useState('');
  const [evalSummary, setEvalSummary] = useState('');
  const [savingEval, setSavingEval] = useState(false);

  const gradeInterventions = interventions.filter((i) => i.grade === grade || i.grade.toLowerCase() === grade.toLowerCase());

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const learner = snapshot.learners.find((l) => l.learnerId === learnerId);
    if (!learner || !identifiedIssue.trim() || !actionPlan.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        school_id: schoolId,
        grade,
        learner_id: learner.learnerId,
        learner_name: learner.name,
        subject_code: subjectCode.trim().toUpperCase() || 'ALL',
        intervention_type: 'academic',
        identified_issue: identifiedIssue.trim(),
        root_cause_notes: '',
        action_plan: actionPlan.trim(),
        responsible_teacher_name: teacherName,
        baseline_score: baselineScore ? Number(baselineScore) : learner.latestAvgPct,
        target_score: targetScore ? Number(targetScore) : null,
        post_score: null,
        reassessment_date: reassessmentDate || null,
        follow_up_date: reassessmentDate || null,
        status: reassessmentDate ? 'reassessment_scheduled' : 'active',
        outcome_summary: '',
        created_by: teacherId,
      });
      setIdentifiedIssue('');
      setActionPlan('');
      setBaselineScore('');
      setTargetScore('');
      setReassessmentDate('');
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEval = async (item: InterventionRecord) => {
    setSavingEval(true);
    try {
      await onEvaluate({
        id: item.id,
        post_score: evalScore !== '' ? Number(evalScore) : null,
        status: 'evaluated',
        outcome_summary: evalSummary.trim(),
      });
      setEvalTargetId(null);
      setEvalScore('');
      setEvalSummary('');
    } finally {
      setSavingEval(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Period Comparison Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
            Latest class avg
          </p>
          <p className="text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
            {snapshot.latestClassAvgPct !== null ? `${snapshot.latestClassAvgPct}%` : '—'}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
            {snapshot.latestExamTitle ?? 'No exam recorded'}
          </p>
        </GlassCard>

        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
            Period change
          </p>
          <p
            className={`text-xl font-extrabold num flex items-center gap-1 ${
              snapshot.classDeltaPct === null
                ? 'text-[var(--mh-muted)]'
                : snapshot.classDeltaPct >= 0
                ? 'text-[var(--mh-ee)]'
                : 'text-[var(--mh-be)]'
            }`}
          >
            {snapshot.classDeltaPct !== null ? (
              <>
                {snapshot.classDeltaPct >= 0 ? (
                  <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {snapshot.classDeltaPct > 0 ? '+' : ''}
                  {snapshot.classDeltaPct}%
                </span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
            vs {snapshot.previousExamTitle ?? 'previous exam'}
          </p>
        </GlassCard>

        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
            Declining learners
          </p>
          <p className="text-xl font-extrabold text-[var(--mh-ae)] num">
            {snapshot.decliningLearners.length}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)]">Drop &ge; 5%</p>
        </GlassCard>

        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
            Incomplete marks
          </p>
          <p className="text-xl font-extrabold text-[var(--mh-be)] num">
            {snapshot.missingMarksTotal}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
            {snapshot.incompleteLearners.length} learner(s)
          </p>
        </GlassCard>
      </div>

      {/* Header + Add Intervention */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Targeted Interventions &amp; Reassessments
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Compare baseline vs post-intervention reassessment results. Academic support is restorative, never punitive.
          </p>
        </div>

        <button
          type="button"
          disabled={migrationPending}
          onClick={() => setShowForm((prev) => !prev)}
          className="btn-primary !min-h-[42px] !px-3.5 !text-xs shrink-0 disabled:opacity-50"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{showForm ? 'Close form' : 'New intervention'}</span>
        </button>
      </div>

      {showForm && (
        <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block min-w-0">
              <span className="mh-label block">Learner</span>
              <select
                required
                value={learnerId}
                onChange={(e) => setLearnerId(e.target.value)}
                className="w-full"
              >
                <option value="">Select learner...</option>
                {snapshot.learners.map((l) => (
                  <option key={l.learnerId} value={l.learnerId}>
                    {l.name} ({l.adm}){l.latestAvgPct !== null ? ` — ${l.latestAvgPct}%` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block min-w-0">
              <span className="mh-label block">Learning area / Subject code</span>
              <input
                type="text"
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                placeholder="ALL, MAT, ENG, KIS..."
                className="w-full uppercase"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="mh-label block">Identified learning gap</span>
            <input
              type="text"
              required
              value={identifiedIssue}
              onChange={(e) => setIdentifiedIssue(e.target.value)}
              placeholder="e.g. Difficulty with fractions and word problems"
              className="w-full"
            />
          </label>

          <label className="space-y-1 block">
            <span className="mh-label block">Supportive action plan</span>
            <textarea
              required
              rows={2}
              value={actionPlan}
              onChange={(e) => setActionPlan(e.target.value)}
              placeholder="Describe remedial sessions, peer coaching, or practice materials..."
              className="w-full"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 block">
              <span className="mh-label block">Baseline score (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={baselineScore}
                onChange={(e) => setBaselineScore(e.target.value)}
                placeholder="Auto from latest"
                className="w-full"
              />
            </label>
            <label className="space-y-1 block">
              <span className="mh-label block">Target score (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={targetScore}
                onChange={(e) => setTargetScore(e.target.value)}
                placeholder="e.g. 65"
                className="w-full"
              />
            </label>
            <label className="space-y-1 block">
              <span className="mh-label block">Reassessment date</span>
              <input
                type="date"
                value={reassessmentDate}
                onChange={(e) => setReassessmentDate(e.target.value)}
                className="w-full"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowForm(false)} className="btn-tonal !min-h-[42px] !text-xs">
              Cancel
            </button>
            <SaveButton saving={saving} idleLabel="Save intervention" savingLabel="Saving..." className="!min-h-[42px] !text-xs" />
          </div>
        </GlassCard>
      )}

      {/* Existing Interventions */}
      {gradeInterventions.length === 0 ? (
        <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
          No interventions recorded for {grade} yet. Create a plan when a learner needs targeted academic support.
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {gradeInterventions.map((item) => {
            const evalResult = evaluateInterventionDelta({
              baselineScore: item.baseline_score,
              targetScore: item.target_score,
              postScore: item.post_score,
            });
            const isEditingEval = evalTargetId === item.id;

            return (
              <GlassCard key={item.id} padding="md" className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                      {item.learner_name} · {item.subject_code}
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)] break-words">
                      {item.identified_issue}
                    </p>
                  </div>
                  <Pill tone={item.status === 'evaluated' ? 'ee' : item.status === 'reassessment_scheduled' ? 'me' : 'ae'}>
                    {item.status.replace('_', ' ')}
                  </Pill>
                </div>

                <p className="text-xs font-semibold text-[var(--mh-text)] break-words">
                  Plan: {item.action_plan}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[var(--mh-muted)]">
                  <span>Baseline: <strong className="num text-[var(--mh-text)]">{item.baseline_score ?? '—'}%</strong></span>
                  <span>Target: <strong className="num text-[var(--mh-text)]">{item.target_score ?? '—'}%</strong></span>
                  <span>Post: <strong className="num text-[var(--mh-text)]">{item.post_score ?? '—'}%</strong></span>
                  <span className="text-[var(--mh-primary)] font-bold">{evalResult.label}</span>
                  {item.reassessment_date && <span>Reassess: {item.reassessment_date}</span>}
                </div>

                {!isEditingEval ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={migrationPending}
                      onClick={() => {
                        setEvalTargetId(item.id);
                        setEvalScore(item.post_score !== null ? String(item.post_score) : '');
                        setEvalSummary(item.outcome_summary || '');
                      }}
                      className="btn-tonal !min-h-[38px] !px-3 !text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Record reassessment</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        value={evalScore}
                        onChange={(e) => setEvalScore(e.target.value)}
                        placeholder="Post-intervention score (%)"
                        className="w-full !min-h-[44px]"
                      />
                      <input
                        type="text"
                        value={evalSummary}
                        onChange={(e) => setEvalSummary(e.target.value)}
                        placeholder="Outcome summary"
                        className="w-full !min-h-[44px]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEvalTargetId(null)} className="btn-tonal !min-h-[38px] !text-xs">
                        Cancel
                      </button>
                      <SaveButton
                        type="button"
                        saving={savingEval}
                        idleLabel="Save outcome"
                        savingLabel="Saving..."
                        onClick={() => void handleSaveEval(item)}
                        className="!min-h-[38px] !text-xs"
                      />
                    </div>
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
