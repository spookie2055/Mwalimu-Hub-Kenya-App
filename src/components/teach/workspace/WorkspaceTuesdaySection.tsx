import { useState, type FormEvent } from 'react';
import { CheckCircle2, Info, Plus } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../../ui';
import {
  guardAcademicNotMisconduct,
  TUESDAY_CATEGORIES,
  TUESDAY_CATEGORY_MAP,
  type TuesdayCategory,
} from '../../../lib/workspaceConstants';
import type { LearnerTrendSummary } from '../../../lib/workspaceIntelligence';
import type { TuesdayReferralRecord } from '../../../lib/teacherWorkspaceStore';

interface WorkspaceTuesdaySectionProps {
  schoolId: string;
  grade: string;
  teacherId: string;
  teacherName: string;
  learners: ReadonlyArray<LearnerTrendSummary>;
  referrals: ReadonlyArray<TuesdayReferralRecord>;
  migrationPending: boolean;
  onCreate: (
    payload: Omit<TuesdayReferralRecord, 'id' | 'created_at'> & { created_by?: string | null }
  ) => Promise<void>;
  onUpdateStatus: (params: {
    id: string;
    completion_status: TuesdayReferralRecord['completion_status'];
    outcome?: string;
    follow_up_date?: string | null;
  }) => Promise<void>;
}

export function WorkspaceTuesdaySection({
  schoolId,
  grade,
  teacherId,
  teacherName,
  learners,
  referrals,
  migrationPending,
  onCreate,
  onUpdateStatus,
}: WorkspaceTuesdaySectionProps) {
  const [filterCat, setFilterCat] = useState<'all' | TuesdayCategory>('all');
  const [category, setCategory] = useState<TuesdayCategory>('academic');
  const [learnerId, setLearnerId] = useState(learners[0]?.learnerId ?? '');
  const [reason, setReason] = useState('');
  const [observation, setObservation] = useState('');
  const [learnerExplanation, setLearnerExplanation] = useState('');
  const [agreedAction, setAgreedAction] = useState('');
  const [sessionDate, setSessionDate] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [policyWarning, setPolicyWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const visibleReferrals = referrals.filter(
    (r) =>
      r.grade.toLowerCase() === grade.toLowerCase() &&
      (filterCat === 'all' || r.category === filterCat)
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const learner = learners.find((l) => l.learnerId === learnerId);
    if (!learner || !reason.trim()) return;

    const guarded = guardAcademicNotMisconduct(category, reason);
    setPolicyWarning(guarded.warning ?? null);

    setSaving(true);
    try {
      await onCreate({
        school_id: schoolId,
        grade,
        learner_id: learner.learnerId,
        learner_name: learner.name,
        category: guarded.adjustedCategory,
        reason: reason.trim(),
        teacher_observation: observation.trim(),
        learner_explanation: learnerExplanation.trim(),
        agreed_action: agreedAction.trim(),
        responsible_teacher_name: teacherName,
        scheduled_session_date: sessionDate || null,
        completion_status: 'scheduled',
        follow_up_date: followUpDate || null,
        outcome: '',
        created_by: teacherId,
      });
      setReason('');
      setObservation('');
      setLearnerExplanation('');
      setAgreedAction('');
      setSessionDate('');
      setFollowUpDate('');
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = TUESDAY_CATEGORY_MAP[category];

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Tuesday Learner Development &amp; Accountability
        </h3>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Restorative, supportive structure across three clear categories. Academic difficulty must never be recorded as misconduct.
        </p>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilterCat('all')}
          className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold border ${
            filterCat === 'all'
              ? 'bg-[var(--mh-primary)] text-white border-transparent'
              : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
          }`}
        >
          All ({referrals.filter((r) => r.grade.toLowerCase() === grade.toLowerCase()).length})
        </button>
        {TUESDAY_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setFilterCat(cat.id)}
            className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold border ${
              filterCat === cat.id
                ? 'bg-[var(--mh-primary)] text-white border-transparent'
                : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
            }`}
          >
            {cat.shortLabel}
          </button>
        ))}
      </div>

      {/* Restorative Referral Form */}
      <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSubmit}>
        <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
          <Plus className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <span>Schedule restorative Tuesday session</span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {TUESDAY_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`min-h-[44px] px-3 py-2 rounded-[12px] text-xs font-extrabold border text-left transition-colors ${
                category === cat.id
                  ? 'border-transparent bg-[var(--mh-primary)] text-white'
                  : 'border-[var(--mh-line)] bg-[var(--mh-bg)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="rounded-[12px] bg-[var(--mh-me-bg)]/60 border border-[var(--mh-line)] px-3 py-2 text-xs font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-start gap-2">
          <Info className="h-4 w-4 text-[var(--mh-primary)] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{activeMeta.restorativeGuidance}</span>
        </div>

        {policyWarning && (
          <div className="rounded-[12px] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/30 px-3 py-2 text-xs font-bold text-[var(--mh-ae)]">
            {policyWarning}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Learner</span>
            <select required value={learnerId} onChange={(e) => setLearnerId(e.target.value)} className="w-full">
              <option value="">Select learner...</option>
              {learners.map((l) => (
                <option key={l.learnerId} value={l.learnerId}>
                  {l.name} ({l.adm})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Reason / Focus</span>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Missed homework 3 times / Goal setting"
              className="w-full"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 block">
            <span className="mh-label block">Teacher observation</span>
            <textarea rows={2} value={observation} onChange={(e) => setObservation(e.target.value)} className="w-full" />
          </label>
          <label className="space-y-1 block">
            <span className="mh-label block">Learner explanation</span>
            <textarea rows={2} value={learnerExplanation} onChange={(e) => setLearnerExplanation(e.target.value)} className="w-full" />
          </label>
        </div>

        <label className="space-y-1 block">
          <span className="mh-label block">Agreed restorative action</span>
          <input type="text" value={agreedAction} onChange={(e) => setAgreedAction(e.target.value)} className="w-full" placeholder="Next supportive step agreed with learner" />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 block">
            <span className="mh-label block">Scheduled Tuesday session</span>
            <input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} className="w-full" />
          </label>
          <label className="space-y-1 block">
            <span className="mh-label block">Follow-up date</span>
            <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="w-full" />
          </label>
        </div>

        <div className="flex justify-end">
          <SaveButton
            saving={saving}
            disabled={migrationPending}
            idleLabel="Save Tuesday session"
            savingLabel="Saving..."
            className="!min-h-[42px] !text-xs"
          />
        </div>
      </GlassCard>

      {/* Referral List */}
      <div className="space-y-2.5">
        {visibleReferrals.length === 0 ? (
          <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
            No Tuesday sessions recorded for this filter.
          </GlassCard>
        ) : (
          visibleReferrals.map((ref) => {
            const meta = TUESDAY_CATEGORY_MAP[ref.category];
            return (
              <GlassCard key={ref.id} padding="md" className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                      {ref.learner_name} · {ref.reason}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                      {ref.scheduled_session_date ? `Session: ${ref.scheduled_session_date}` : 'Date TBC'}
                      {ref.follow_up_date ? ` · Follow-up: ${ref.follow_up_date}` : ''}
                      {` · ${ref.responsible_teacher_name || 'Teacher'}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone={meta.tone}>{meta.shortLabel}</Pill>
                    <Pill tone={ref.completion_status === 'completed' ? 'ee' : 'neutral'}>
                      {ref.completion_status.replace('_', ' ')}
                    </Pill>
                  </div>
                </div>

                {(ref.teacher_observation || ref.learner_explanation || ref.agreed_action) && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                    {ref.teacher_observation && (
                      <div className="rounded-[10px] bg-[var(--mh-bg)] p-2.5">
                        <strong className="block text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Observation</strong>
                        <span className="text-[var(--mh-muted)]">{ref.teacher_observation}</span>
                      </div>
                    )}
                    {ref.learner_explanation && (
                      <div className="rounded-[10px] bg-[var(--mh-bg)] p-2.5">
                        <strong className="block text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Learner explanation</strong>
                        <span className="text-[var(--mh-muted)]">{ref.learner_explanation}</span>
                      </div>
                    )}
                    {ref.agreed_action && (
                      <div className="rounded-[10px] bg-[var(--mh-bg)] p-2.5">
                        <strong className="block text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Agreed action</strong>
                        <span className="text-[var(--mh-muted)]">{ref.agreed_action}</span>
                      </div>
                    )}
                  </div>
                )}

                {ref.completion_status !== 'completed' && !migrationPending && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateStatus({
                          id: ref.id,
                          completion_status: 'completed',
                          outcome: 'Completed restorative session',
                          follow_up_date: ref.follow_up_date,
                        })
                      }
                      className="btn-tonal !min-h-[38px] !px-3 !text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Mark completed</span>
                    </button>
                  </div>
                )}
              </GlassCard>
            );
          })
        )}
      </div>
    </div>
  );
}
