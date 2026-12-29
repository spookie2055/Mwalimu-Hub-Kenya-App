import { useMemo, useState, type FormEvent } from 'react';
import { Calendar, Plus, Trophy } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../../ui';
import {
  COCURRICULAR_ACTIVITIES,
  DEFAULT_FRIDAY_ROTATION,
  resolveFridayRotationWeek,
  type CocurricularActivityType,
  type FridayRotationConfig,
} from '../../../lib/workspaceConstants';
import type { LearnerTrendSummary } from '../../../lib/workspaceIntelligence';
import type {
  CocurricularEventRecord,
  CocurricularParticipationRecord,
} from '../../../lib/teacherWorkspaceStore';

interface WorkspaceCocurricularSectionProps {
  schoolId: string;
  grade: string;
  teacherId: string;
  learners: ReadonlyArray<LearnerTrendSummary>;
  events: ReadonlyArray<CocurricularEventRecord>;
  participation: ReadonlyArray<CocurricularParticipationRecord>;
  rotationConfig: FridayRotationConfig | null;
  canEditRotation: boolean;
  migrationPending: boolean;
  onSaveRotation: (config: FridayRotationConfig) => Promise<void>;
  onCreateEvent: (
    payload: Omit<CocurricularEventRecord, 'id'> & { created_by?: string | null }
  ) => Promise<void>;
  onCreateParticipation: (
    payload: Omit<CocurricularParticipationRecord, 'id' | 'recorded_at'>
  ) => Promise<void>;
}

export function WorkspaceCocurricularSection({
  schoolId,
  grade,
  teacherId,
  learners,
  events,
  participation,
  rotationConfig,
  canEditRotation,
  migrationPending,
  onSaveRotation,
  onCreateEvent,
  onCreateParticipation,
}: WorkspaceCocurricularSectionProps) {
  const effectiveRotation = rotationConfig ?? DEFAULT_FRIDAY_ROTATION;
  const [rotDraft, setRotDraft] = useState<FridayRotationConfig>(effectiveRotation);
  const [savingRot, setSavingRot] = useState(false);

  const [evTitle, setEvTitle] = useState('');
  const [evType, setEvType] = useState<CocurricularActivityType>('spelling_bee');
  const [evDate, setEvDate] = useState('');
  const [evVenue, setEvVenue] = useState('');
  const [savingEv, setSavingEv] = useState(false);

  const [pLearnerId, setPLearnerId] = useState(learners[0]?.learnerId ?? '');
  const [pType, setPType] = useState<CocurricularActivityType>('sports');
  const [pRole, setPRole] = useState('Participant');
  const [pAchievement, setPAchievement] = useState('');
  const [savingP, setSavingP] = useState(false);

  const thisWeekRotation = useMemo(
    () => resolveFridayRotationWeek(new Date().toISOString().slice(0, 10), effectiveRotation),
    [effectiveRotation]
  );

  const handleSaveRot = async (e: FormEvent) => {
    e.preventDefault();
    setSavingRot(true);
    try {
      await onSaveRotation(rotDraft);
    } finally {
      setSavingRot(false);
    }
  };

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim() || !evDate) return;
    const rot = resolveFridayRotationWeek(evDate, effectiveRotation);
    setSavingEv(true);
    try {
      await onCreateEvent({
        school_id: schoolId,
        grade,
        activity_type: evType,
        title: evTitle.trim(),
        event_date: evDate,
        friday_rotation_week: rot.week,
        venue: evVenue.trim(),
        results_summary: '',
        created_by: teacherId,
      });
      setEvTitle('');
      setEvDate('');
      setEvVenue('');
    } finally {
      setSavingEv(false);
    }
  };

  const handleAddParticipation = async (e: FormEvent) => {
    e.preventDefault();
    const learner = learners.find((l) => l.learnerId === pLearnerId);
    if (!learner) return;
    setSavingP(true);
    try {
      await onCreateParticipation({
        school_id: schoolId,
        grade,
        learner_id: learner.learnerId,
        learner_name: learner.name,
        activity_type: pType,
        role_or_team: pRole.trim() || 'Participant',
        achievement: pAchievement.trim(),
        observation: '',
      });
      setPAchievement('');
    } finally {
      setSavingP(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Co-curricular &amp; Friday 3-Week Rotation
        </h3>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Track games, clubs, Spelling Bee, Debate, Kiswahili Mjadala, music, drama, science fairs &amp; talent.
        </p>
      </div>

      {/* Configurable 3-week Friday rotation */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <span>School Friday Rotation Cycle</span>
          </p>
          <Pill tone="me">Current cycle: Week {thisWeekRotation.week} · {thisWeekRotation.activity}</Pill>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {[
            { wk: 1, label: 'Week 1', value: effectiveRotation.week1Activity },
            { wk: 2, label: 'Week 2', value: effectiveRotation.week2Activity },
            { wk: 3, label: 'Week 3', value: effectiveRotation.week3Activity },
          ].map((slot) => (
            <div
              key={slot.wk}
              className={`rounded-[12px] p-3 border ${
                thisWeekRotation.week === slot.wk
                  ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)]/60'
                  : 'border-[var(--mh-line)] bg-[var(--mh-bg)]'
              }`}
            >
              <p className="font-extrabold uppercase tracking-wider text-[10px] text-[var(--mh-muted)]">
                {slot.label} Friday
              </p>
              <p className="font-extrabold text-sm text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
                {slot.value}
              </p>
            </div>
          ))}
        </div>

        {canEditRotation && (
          <form onSubmit={handleSaveRot} className="pt-2 border-t border-[var(--mh-line)] space-y-2.5">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Customize rotation activities (school-wide)</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={rotDraft.week1Activity}
                onChange={(e) => setRotDraft((d) => ({ ...d, week1Activity: e.target.value }))}
                aria-label="Week 1 activity"
                className="w-full !min-h-[42px] !text-xs"
              />
              <input
                type="text"
                value={rotDraft.week2Activity}
                onChange={(e) => setRotDraft((d) => ({ ...d, week2Activity: e.target.value }))}
                aria-label="Week 2 activity"
                className="w-full !min-h-[42px] !text-xs"
              />
              <input
                type="text"
                value={rotDraft.week3Activity}
                onChange={(e) => setRotDraft((d) => ({ ...d, week3Activity: e.target.value }))}
                aria-label="Week 3 activity"
                className="w-full !min-h-[42px] !text-xs"
              />
            </div>
            <div className="flex justify-end">
              <SaveButton saving={savingRot} disabled={migrationPending} idleLabel="Save rotation" savingLabel="Saving..." className="!min-h-[40px] !text-xs" />
            </div>
          </form>
        )}
      </GlassCard>

      {/* Schedule Activity Event + Learner Participation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleAddEvent}>
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <span>Schedule co-curricular event</span>
          </p>
          <input type="text" required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="e.g. Inter-house Spelling Bee" className="w-full" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select value={evType} onChange={(e) => setEvType(e.target.value as CocurricularActivityType)} className="w-full">
              {COCURRICULAR_ACTIVITIES.map((a) => (
                <option key={a.id} value={a.id}>{a.label}</option>
              ))}
            </select>
            <input type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="w-full" />
          </div>
          <input type="text" value={evVenue} onChange={(e) => setEvVenue(e.target.value)} placeholder="Venue (optional)" className="w-full" />
          <div className="flex justify-end">
            <SaveButton saving={savingEv} disabled={migrationPending} idleLabel="Add event" savingLabel="Saving..." className="!min-h-[40px] !text-xs" />
          </div>
        </GlassCard>

        <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleAddParticipation}>
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
            <Trophy className="h-4 w-4 text-[var(--mh-ae)] shrink-0" aria-hidden="true" />
            <span>Log learner participation</span>
          </p>
          <select required value={pLearnerId} onChange={(e) => setPLearnerId(e.target.value)} className="w-full">
            <option value="">Select learner...</option>
            {learners.map((l) => (
              <option key={l.learnerId} value={l.learnerId}>{l.name} ({l.adm})</option>
            ))}
          </select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select value={pType} onChange={(e) => setPType(e.target.value as CocurricularActivityType)} className="w-full">
              {COCURRICULAR_ACTIVITIES.map((a) => (
                <option key={a.id} value={a.id}>{a.label}</option>
              ))}
            </select>
            <input type="text" value={pRole} onChange={(e) => setPRole(e.target.value)} placeholder="Role / Team" className="w-full" />
          </div>
          <input type="text" value={pAchievement} onChange={(e) => setPAchievement(e.target.value)} placeholder="Achievement / observation" className="w-full" />
          <div className="flex justify-end">
            <SaveButton saving={savingP} disabled={migrationPending} idleLabel="Log participation" savingLabel="Saving..." className="!min-h-[40px] !text-xs" />
          </div>
        </GlassCard>
      </div>

      {/* Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard padding="md" className="space-y-2">
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Upcoming &amp; past events ({events.length})</p>
          {events.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">No events recorded yet.</p>
          ) : (
            <div className="space-y-1.5">
              {events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="rounded-[10px] bg-[var(--mh-bg)] px-3 py-2 text-xs">
                  <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{ev.title}</p>
                  <p className="font-semibold text-[var(--mh-muted)]">
                    {ev.event_date} · {ev.activity_type.replace('_', ' ')}
                    {ev.friday_rotation_week ? ` · Cycle Wk ${ev.friday_rotation_week}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard padding="md" className="space-y-2">
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Participation log ({participation.filter((p) => p.grade.toLowerCase() === grade.toLowerCase()).length})
          </p>
          {participation.filter((p) => p.grade.toLowerCase() === grade.toLowerCase()).length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">No participation logs for {grade} yet.</p>
          ) : (
            <div className="space-y-1.5">
              {participation
                .filter((p) => p.grade.toLowerCase() === grade.toLowerCase())
                .slice(0, 8)
                .map((p) => (
                  <div key={p.id} className="rounded-[10px] bg-[var(--mh-bg)] px-3 py-2 text-xs">
                    <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {p.learner_name} · {p.activity_type.replace('_', ' ')}
                    </p>
                    <p className="font-semibold text-[var(--mh-muted)]">
                      {p.role_or_team}
                      {p.achievement ? ` · ${p.achievement}` : ''}
                    </p>
                  </div>
                ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
