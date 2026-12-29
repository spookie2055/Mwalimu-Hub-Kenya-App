import { useState, type FormEvent } from 'react';
import { Compass, Lock, Plus, ShieldCheck } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../../ui';
import { GNC_WEEKLY_TOPICS } from '../../../lib/workspaceConstants';
import type { LearnerTrendSummary } from '../../../lib/workspaceIntelligence';
import type {
  CareerPortfolioRecord,
  GncConfidentialRecord,
  GncSessionRecord,
} from '../../../lib/teacherWorkspaceStore';

interface WorkspaceGncSectionProps {
  schoolId: string;
  grade: string;
  teacherId: string;
  teacherName: string;
  learners: ReadonlyArray<LearnerTrendSummary>;
  sessions: ReadonlyArray<GncSessionRecord>;
  portfolios: ReadonlyArray<CareerPortfolioRecord>;
  canAccessConfidentialGnc: boolean;
  confidentialRecords: ReadonlyArray<GncConfidentialRecord>;
  confidentialDenied: boolean;
  migrationPending: boolean;
  onCreateSession: (
    payload: Omit<GncSessionRecord, 'id'> & { created_by?: string | null }
  ) => Promise<void>;
  onCreatePortfolio: (
    payload: Omit<CareerPortfolioRecord, 'id'> & { updated_by?: string | null }
  ) => Promise<void>;
  onCreateConfidential: (
    payload: Omit<GncConfidentialRecord, 'id'> & { recorded_by: string }
  ) => Promise<void>;
}

export function WorkspaceGncSection({
  schoolId,
  grade,
  teacherId,
  teacherName,
  learners,
  sessions,
  portfolios,
  canAccessConfidentialGnc,
  confidentialRecords,
  confidentialDenied,
  migrationPending,
  onCreateSession,
  onCreatePortfolio,
  onCreateConfidential,
}: WorkspaceGncSectionProps) {
  const [subTab, setSubTab] = useState<'sessions' | 'careers' | 'vault'>('sessions');

  // Session form
  const [sessionDate, setSessionDate] = useState('');
  const [topic, setTopic] = useState(GNC_WEEKLY_TOPICS[0]);
  const [summary, setSummary] = useState('');
  const [attendanceCount, setAttendanceCount] = useState('');
  const [savingSession, setSavingSession] = useState(false);

  // Career portfolio form
  const [portfolioLearnerId, setPortfolioLearnerId] = useState(learners[0]?.learnerId ?? '');
  const [interests, setInterests] = useState('');
  const [pathway, setPathway] = useState('');
  const [researchNotes, setResearchNotes] = useState('');
  const [savingPortfolio, setSavingPortfolio] = useState(false);

  // Confidential vault form (only rendered if authorised)
  const [confLearnerId, setConfLearnerId] = useState(learners[0]?.learnerId ?? '');
  const [confSensitivity, setConfSensitivity] = useState<'confidential' | 'safeguarding'>('confidential');
  const [confNote, setConfNote] = useState('');
  const [confReferral, setConfReferral] = useState('');
  const [confFollowUp, setConfFollowUp] = useState('');
  const [savingConf, setSavingConf] = useState(false);

  const visibleSessions = sessions.filter(
    (s) => s.grade === 'ALL' || s.grade.toLowerCase() === grade.toLowerCase()
  );
  const visiblePortfolios = portfolios.filter(
    (p) => p.grade.toLowerCase() === grade.toLowerCase()
  );

  const handleSaveSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionDate || !topic.trim()) return;
    setSavingSession(true);
    try {
      await onCreateSession({
        school_id: schoolId,
        grade,
        session_date: sessionDate,
        topic: topic.trim(),
        theme_category: 'guidance',
        facilitator_name: teacherName,
        summary_non_confidential: summary.trim(),
        attendance_count: attendanceCount ? Number(attendanceCount) : 0,
        follow_up_date: null,
        created_by: teacherId,
      });
      setSessionDate('');
      setSummary('');
      setAttendanceCount('');
    } finally {
      setSavingSession(false);
    }
  };

  const handleSavePortfolio = async (e: FormEvent) => {
    e.preventDefault();
    const learner = learners.find((l) => l.learnerId === portfolioLearnerId);
    if (!learner || !interests.trim()) return;
    setSavingPortfolio(true);
    try {
      await onCreatePortfolio({
        school_id: schoolId,
        grade,
        learner_id: learner.learnerId,
        learner_name: learner.name,
        career_interests: interests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        recommended_pathway: pathway.trim(),
        strengths_summary: '',
        training_opportunities: '',
        research_notes: researchNotes.trim(),
        presentation_status: 'researching',
        follow_up_date: null,
        updated_by: teacherId,
      });
      setInterests('');
      setPathway('');
      setResearchNotes('');
    } finally {
      setSavingPortfolio(false);
    }
  };

  const handleSaveConfidential = async (e: FormEvent) => {
    e.preventDefault();
    if (!canAccessConfidentialGnc) return;
    const learner = learners.find((l) => l.learnerId === confLearnerId);
    if (!learner || !confNote.trim()) return;
    setSavingConf(true);
    try {
      await onCreateConfidential({
        school_id: schoolId,
        grade,
        learner_id: learner.learnerId,
        learner_name: learner.name,
        record_date: new Date().toISOString().slice(0, 10),
        sensitivity_level: confSensitivity,
        counselling_note: confNote.trim(),
        referral_made_to: confReferral.trim(),
        follow_up_date: confFollowUp || null,
        recorded_by: teacherId,
        recorded_by_name: teacherName,
      });
      setConfNote('');
      setConfReferral('');
      setConfFollowUp('');
    } finally {
      setSavingConf(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Guidance, Counselling &amp; Career Development (GNC)
        </h3>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Weekly sessions and career portfolios are separate from the strictly restricted confidential counselling vault.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('sessions')}
          className={`min-h-[40px] px-3.5 rounded-[12px] text-xs font-extrabold border ${
            subTab === 'sessions'
              ? 'bg-[var(--mh-primary)] text-white border-transparent'
              : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
          }`}
        >
          GNC Sessions ({visibleSessions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('careers')}
          className={`min-h-[40px] px-3.5 rounded-[12px] text-xs font-extrabold border inline-flex items-center gap-1.5 ${
            subTab === 'careers'
              ? 'bg-[var(--mh-primary)] text-white border-transparent'
              : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
          }`}
        >
          <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Career Portfolios ({visiblePortfolios.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('vault')}
          className={`min-h-[40px] px-3.5 rounded-[12px] text-xs font-extrabold border inline-flex items-center gap-1.5 ${
            subTab === 'vault'
              ? 'bg-[var(--mh-navy)] text-white border-transparent'
              : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
          }`}
        >
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Confidential Vault</span>
        </button>
      </div>

      {subTab === 'sessions' && (
        <div className="space-y-4">
          <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSaveSession}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1 block">
                <span className="mh-label block">Session date</span>
                <input type="date" required value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} className="w-full" />
              </label>
              <label className="space-y-1 block sm:col-span-2">
                <span className="mh-label block">Weekly topic</span>
                <input
                  list="gnc-weekly-topics"
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full"
                />
                <datalist id="gnc-weekly-topics">
                  {GNC_WEEKLY_TOPICS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1 block sm:col-span-2">
                <span className="mh-label block">Non-confidential session summary</span>
                <input type="text" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Key takeaways only — no private counselling notes here" className="w-full" />
              </label>
              <label className="space-y-1 block">
                <span className="mh-label block">Learners attended</span>
                <input type="number" min={0} value={attendanceCount} onChange={(e) => setAttendanceCount(e.target.value)} className="w-full" />
              </label>
            </div>
            <div className="flex justify-end">
              <SaveButton saving={savingSession} disabled={migrationPending} idleLabel="Log GNC session" savingLabel="Saving..." className="!min-h-[42px] !text-xs" />
            </div>
          </GlassCard>

          <div className="space-y-2.5">
            {visibleSessions.length === 0 ? (
              <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
                No GNC sessions logged for {grade} yet.
              </GlassCard>
            ) : (
              visibleSessions.map((s) => (
                <GlassCard key={s.id} padding="sm" className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">{s.topic}</p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      {s.session_date} · {s.facilitator_name || 'Staff'} · {s.attendance_count} attended
                    </p>
                    {s.summary_non_confidential && (
                      <p className="text-xs text-[var(--mh-text)] mt-1">{s.summary_non_confidential}</p>
                    )}
                  </div>
                  <Pill tone="me">GNC</Pill>
                </GlassCard>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'careers' && (
        <div className="space-y-4">
          <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSavePortfolio}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="mh-label block">Learner</span>
                <select required value={portfolioLearnerId} onChange={(e) => setPortfolioLearnerId(e.target.value)} className="w-full">
                  <option value="">Select learner...</option>
                  {learners.map((l) => (
                    <option key={l.learnerId} value={l.learnerId}>{l.name} ({l.adm})</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 block">
                <span className="mh-label block">Senior pathway / Track</span>
                <input type="text" value={pathway} onChange={(e) => setPathway(e.target.value)} placeholder="STEM, Social Sciences, Arts & Sports" className="w-full" />
              </label>
            </div>
            <label className="space-y-1 block">
              <span className="mh-label block">Career interests (comma-separated)</span>
              <input type="text" required value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="e.g. Software Engineering, Agriculture, Medicine" className="w-full" />
            </label>
            <label className="space-y-1 block">
              <span className="mh-label block">Research &amp; presentation notes</span>
              <textarea rows={2} value={researchNotes} onChange={(e) => setResearchNotes(e.target.value)} className="w-full" />
            </label>
            <div className="flex justify-end">
              <SaveButton saving={savingPortfolio} disabled={migrationPending} idleLabel="Save career portfolio" savingLabel="Saving..." className="!min-h-[42px] !text-xs" />
            </div>
          </GlassCard>

          <div className="space-y-2.5">
            {visiblePortfolios.length === 0 ? (
              <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
                No career portfolios recorded for {grade} yet.
              </GlassCard>
            ) : (
              visiblePortfolios.map((p) => (
                <GlassCard key={p.id} padding="sm" className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{p.learner_name}</p>
                    <Pill tone="ee">{p.recommended_pathway || p.presentation_status}</Pill>
                  </div>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Interests: {p.career_interests.join(', ')}
                  </p>
                  {p.research_notes && <p className="text-xs text-[var(--mh-text)]">{p.research_notes}</p>}
                </GlassCard>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'vault' && (
        <div className="space-y-4">
          {!canAccessConfidentialGnc || confidentialDenied ? (
            <GlassCard padding="md" className="flex items-start gap-3">
              <Lock className="h-5 w-5 text-[var(--mh-be)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Confidential Counselling Vault — Restricted
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                  Only this school&apos;s authorised Guidance &amp; Counselling officer (or explicitly delegated Headteacher) may view or add confidential counselling records. Regular teachers, learners, and platform administrators do not have automatic access, and these notes are never included in academic reports or Wafula AI summaries.
                </p>
              </div>
            </GlassCard>
          ) : (
            <>
              <div className="rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-ee)] flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Authorised safeguarding access active. Records stored here are strictly isolated from academic reports, public interfaces, and Wafula AI prompts.
                </span>
              </div>

              <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSaveConfidential}>
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
                  <Plus className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span>Add confidential counselling note</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="mh-label block">Learner</span>
                    <select required value={confLearnerId} onChange={(e) => setConfLearnerId(e.target.value)} className="w-full">
                      <option value="">Select learner...</option>
                      {learners.map((l) => (
                        <option key={l.learnerId} value={l.learnerId}>{l.name} ({l.adm})</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="mh-label block">Sensitivity</span>
                    <select value={confSensitivity} onChange={(e) => setConfSensitivity(e.target.value as 'confidential' | 'safeguarding')} className="w-full">
                      <option value="confidential">Confidential</option>
                      <option value="safeguarding">Safeguarding (Urgent)</option>
                    </select>
                  </label>
                </div>
                <label className="space-y-1 block">
                  <span className="mh-label block">Restricted counselling note</span>
                  <textarea required rows={3} value={confNote} onChange={(e) => setConfNote(e.target.value)} className="w-full" />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="mh-label block">Authorised referral (optional)</span>
                    <input type="text" value={confReferral} onChange={(e) => setConfReferral(e.target.value)} className="w-full" />
                  </label>
                  <label className="space-y-1 block">
                    <span className="mh-label block">Follow-up date</span>
                    <input type="date" value={confFollowUp} onChange={(e) => setConfFollowUp(e.target.value)} className="w-full" />
                  </label>
                </div>
                <div className="flex justify-end">
                  <SaveButton saving={savingConf} disabled={migrationPending} idleLabel="Save confidential record" savingLabel="Saving..." className="!min-h-[42px] !text-xs" />
                </div>
              </GlassCard>

              <div className="space-y-2.5">
                {confidentialRecords.length === 0 ? (
                  <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
                    No confidential counselling records recorded.
                  </GlassCard>
                ) : (
                  confidentialRecords.map((rec) => (
                    <GlassCard key={rec.id} padding="md" className="space-y-1.5 border border-[var(--mh-be)]/25">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {rec.learner_name} · {rec.grade}
                        </p>
                        <Pill tone={rec.sensitivity_level === 'safeguarding' ? 'be' : 'ae'}>
                          {rec.sensitivity_level}
                        </Pill>
                      </div>
                      <p className="text-xs text-[var(--mh-text)] whitespace-pre-wrap break-words">{rec.counselling_note}</p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                        {rec.record_date} · Logged by {rec.recorded_by_name}
                        {rec.referral_made_to ? ` · Referral: ${rec.referral_made_to}` : ''}
                        {rec.follow_up_date ? ` · Follow-up: ${rec.follow_up_date}` : ''}
                      </p>
                    </GlassCard>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
