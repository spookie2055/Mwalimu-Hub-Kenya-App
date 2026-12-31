import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Compass,
  FileBarChart2,
  FlaskConical,
  HeartHandshake,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { EmptyState, GlassCard, Pill, Skeleton } from '../../components/ui';
import { WorkspaceActionQueue } from '../../components/teach/workspace/WorkspaceActionQueue';
import { WorkspaceArrangementSection } from '../../components/teach/workspace/WorkspaceArrangementSection';
import { WorkspaceCocurricularSection } from '../../components/teach/workspace/WorkspaceCocurricularSection';
import { WorkspaceGncSection } from '../../components/teach/workspace/WorkspaceGncSection';
import { WorkspaceInterventionsSection } from '../../components/teach/workspace/WorkspaceInterventionsSection';
import { WorkspacePlannerSection } from '../../components/teach/workspace/WorkspacePlannerSection';
import { WorkspaceReportsSection } from '../../components/teach/workspace/WorkspaceReportsSection';
import { WorkspaceTuesdaySection } from '../../components/teach/workspace/WorkspaceTuesdaySection';
import { WorkspaceWafulaPanel } from '../../components/teach/workspace/WorkspaceWafulaPanel';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import type { TermCalendarStored } from '../../lib/calendarHelpers';
import { getStaffRolesMap } from '../../lib/staffRoles';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { formatGradeLabel, getAssignEntries, gradesMatch, isLearnerArchived, sortGrades } from '../../lib/teachHelpers';
import {
  resolveWorkspaceAccess,
} from '../../lib/teacherWorkspaceAccess';
import {
  fetchConfidentialGncRecords,
  fetchWorkspaceBundle,
  saveCareerPortfolio,
  saveCocurricularEvent,
  saveCocurricularParticipation,
  saveConfidentialGncRecord,
  saveFridayRotation,
  saveGncSession,
  saveIntervention,
  savePlannerEvent,
  saveTuesdayReferral,
  updateInterventionEvaluation,
  updateTuesdayStatus,
  type GncConfidentialRecord,
  type WorkspaceLoadBundle,
} from '../../lib/teacherWorkspaceStore';
import {
  DEFAULT_FRIDAY_ROTATION,
  type FridayRotationConfig,
} from '../../lib/workspaceConstants';
import {
  buildActionableIntelligenceQueue,
  computeClassPerformanceSnapshot,
  type ActionableIntelligenceItem,
} from '../../lib/workspaceIntelligence';
import type { UserProfile } from '../../types/app';

type WorkspaceTab =
  | 'overview'
  | 'classes'
  | 'arrangement'
  | 'performance'
  | 'teaching'
  | 'planner'
  | 'tuesday'
  | 'gnc'
  | 'cocurricular'
  | 'library'
  | 'reports';

const TABS: ReadonlyArray<{ id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Action Queue', icon: LayoutDashboard },
  { id: 'classes', label: 'My Classes', icon: Users },
  { id: 'arrangement', label: 'Arrangement', icon: LayoutGrid },
  { id: 'performance', label: 'Performance', icon: ClipboardCheck },
  { id: 'teaching', label: 'Teaching', icon: BookOpen },
  { id: 'planner', label: 'Class Planner', icon: CalendarDays },
  { id: 'tuesday', label: 'Tuesday Dev', icon: HeartHandshake },
  { id: 'gnc', label: 'GNC & Careers', icon: Compass },
  { id: 'cocurricular', label: 'Co-curricular', icon: Trophy },
  { id: 'library', label: 'My Library', icon: FlaskConical },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
];

export function TeachWorkspaceScreen() {
  const { profile, activeSchoolId, activeSchool } = useAuth();
  const { showError, showSuccess } = useToast();
  const navigate = useNavigate();

  const { docs: learnerDocs, loading: loadingLearners, error: learnersError, refetch: refetchLearners } = useDocs('learners');
  const { docs: examDocs, refetch: refetchExams } = useDocs('exams');
  const { docs: markDocs, refetch: refetchMarks } = useDocs('marks');
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactDocs } = useDocs('staff_contacts');
  const { docs: libraryDocs } = useDocs('library');

  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [showWafulaPanel, setShowWafulaPanel] = useState(false);

  const [bundle, setBundle] = useState<WorkspaceLoadBundle>({
    migrationPending: false,
    assignments: [],
    tasks: [],
    interventions: [],
    tuesdayReferrals: [],
    plannerEvents: [],
    cocurricularEvents: [],
    cocurricularParticipation: [],
    careerPortfolios: [],
    gncSessions: [],
    fridayRotation: null,
  });
  const [loadingBundle, setLoadingBundle] = useState(true);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [schoolTeachers, setSchoolTeachers] = useState<UserProfile[]>([]);

  const [confRecords, setConfRecords] = useState<GncConfidentialRecord[]>([]);
  const [confDenied, setConfDenied] = useState(false);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const schoolCalendarTerms = useMemo(() => {
    const raw = settingsDoc?.body?.cal;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, TermCalendarStored>;
    }
    return null;
  }, [settingsDoc]);
  const staffRolesMap = useMemo(() => getStaffRolesMap(staffContactDocs), [staffContactDocs]);

  const allGradesInSchool = useMemo(() => {
    const set = new Set<string>();
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        set.add(formatGradeLabel(String(doc.body.grade)));
      }
    }
    return sortGrades(Array.from(set));
  }, [learnerDocs]);

  const access = useMemo(
    () =>
      resolveWorkspaceAccess({
        profile,
        activeSchoolId,
        allGradeLabels: allGradesInSchool,
        settingsBody: settingsDoc?.body,
        classAssignments: bundle.assignments,
        staffRolesMap,
      }),
    [profile, activeSchoolId, allGradesInSchool, settingsDoc, bundle.assignments, staffRolesMap]
  );

  // Choose initial authorised class grade
  useEffect(() => {
    if (access.accessibleGrades.length === 0) {
      setSelectedGrade('');
      return;
    }
    if (!selectedGrade || !access.accessibleGrades.some((g) => gradesMatch(g, selectedGrade))) {
      setSelectedGrade(access.classTeacherGrades[0] ?? access.accessibleGrades[0]);
    }
  }, [access.accessibleGrades, access.classTeacherGrades, selectedGrade]);

  const loadWorkspace = useCallback(async () => {
    if (!activeSchoolId) {
      setLoadingBundle(false);
      return;
    }
    setLoadingBundle(true);
    setBundleError(null);
    try {
      const [loaded, teachers] = await Promise.all([
        fetchWorkspaceBundle(activeSchoolId),
        fetchAllRows<UserProfile>((from, to) =>
          supabase
            .from('profiles')
            .select('id, username, name, role, assign, must_change, school_id, photo, trole, cgrade, learner_id, tsc')
            .eq('school_id', activeSchoolId)
            .eq('role', 'teacher')
            .range(from, to)
        ).catch(() => [] as UserProfile[]),
      ]);
      setBundle(loaded);
      setSchoolTeachers(teachers);
    } catch (err) {
      setBundleError(err instanceof Error ? err.message : 'Failed to load workspace records.');
    } finally {
      setLoadingBundle(false);
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!activeSchoolId || !access.canAccessConfidentialGnc || bundle.migrationPending) {
      setConfRecords([]);
      setConfDenied(!access.canAccessConfidentialGnc);
      return;
    }
    let active = true;
    void fetchConfidentialGncRecords(activeSchoolId)
      .then((res) => {
        if (!active) return;
        setConfRecords(res.records);
        setConfDenied(res.denied);
      })
      .catch(() => {
        if (active) setConfDenied(true);
      });
    return () => {
      active = false;
    };
  }, [activeSchoolId, access.canAccessConfidentialGnc, bundle.migrationPending]);

  const activeGrade = selectedGrade || access.accessibleGrades[0] || '';

  const snapshot = useMemo(
    () =>
      activeGrade
        ? computeClassPerformanceSnapshot({
            grade: activeGrade,
            learnerDocs,
            examDocs,
            markDocs,
          })
        : null,
    [activeGrade, learnerDocs, examDocs, markDocs]
  );

  const intelligenceQueue = useMemo(() => {
    if (!snapshot) return [];
    return buildActionableIntelligenceQueue({
      snapshot,
      upcomingEvents: bundle.plannerEvents,
      schoolCalendarTerms,
    });
  }, [snapshot, bundle.plannerEvents, schoolCalendarTerms]);

  const gradeTeachers = useMemo(() => {
    if (!activeGrade) return [];
    return schoolTeachers.filter((t) => {
      if (t.trole === 'class' && t.cgrade && gradesMatch(t.cgrade, activeGrade)) return true;
      return getAssignEntries(t).some((e) => gradesMatch(e.grade, activeGrade));
    });
  }, [schoolTeachers, activeGrade]);

  const privateLibraryCount = useMemo(
    () => libraryDocs.filter((d) => d.body?.owner === profile?.id || d.body?.publishDestination !== 'public_library').length,
    [libraryDocs, profile?.id]
  );

  const handleQueueAction = (item: ActionableIntelligenceItem) => {
    if (item.actionTarget === 'interventions') setTab('performance');
    else if (item.actionTarget === 'tuesday') setTab('tuesday');
    else if (item.actionTarget === 'planner') setTab('planner');
    else if (item.actionTarget === 'marks') navigate(`/teach/exams?grade=${encodeURIComponent(activeGrade)}`);
    else if (item.actionTarget === 'register') navigate('/teach/register');
    else if (item.actionTarget === 'wafula') {
      setShowWafulaPanel(true);
      setTab('overview');
    }
  };

  if (!profile || profile.role === 'student') {
    return (
      <EmptyState
        icon={Lock}
        title="Teacher access required"
        description="Teacher's Workspace is available exclusively to authenticated teachers, deputies, and school administrators."
      />
    );
  }

  const schoolName = activeSchool?.name || 'School';
  const teacherName = profile.name || profile.username || 'Teacher';

  const handleRefresh = async () => {
    await Promise.all([refetchLearners(), refetchExams(), refetchMarks(), loadWorkspace()]);
  };

  return (
    <M3PullToRefresh onRefresh={handleRefresh}>
      <div className="space-y-4 pb-20 min-w-0">
        {/* Workspace Header + Automatic Activation State + Class Switcher */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight">
                  Teacher&apos;s Workspace
                </h2>
                <Pill tone={access.hasClassTeacherCapabilities ? 'ee' : 'me'}>
                  {access.roleTier === 'headteacher'
                    ? 'Headteacher · All classes'
                    : access.roleTier === 'platform_admin'
                    ? 'Platform Admin'
                    : access.roleTier === 'deputy'
                    ? 'Deputy (delegated)'
                    : access.roleTier === 'class_teacher'
                    ? `Class Teacher active`
                    : 'Subject Teacher'}
                </Pill>
              </div>
              <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                {access.hasClassTeacherCapabilities && access.classTeacherGrades.length > 0
                  ? `Class-management capabilities automatically activated for ${access.classTeacherGrades.join(', ')}. Changes in Staff & Teachers immediately update your access.`
                  : 'Access your assigned classes, academic interventions, planner, restorative development, co-curricular rotation, private teacher library, and reports.'}
              </p>
            </div>

            {access.accessibleGrades.length > 0 && (
              <label className="space-y-1 shrink-0 min-w-[160px] w-full sm:w-auto">
                <span className="mh-label block">Active class</span>
                <select
                  value={activeGrade}
                  onChange={(e) => setSelectedGrade(e.target.value)}
                  className="w-full !min-h-[44px] !text-sm font-bold"
                >
                  {access.accessibleGrades.map((g) => (
                    <option key={g} value={g}>
                      {g}
                      {access.classTeacherGrades.some((cg) => gradesMatch(cg, g)) ? ' (Class teacher)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </GlassCard>

        {bundle.migrationPending && (
          <div className="rounded-[16px] border border-[var(--mh-ae)]/35 bg-[var(--mh-ae-bg)] px-4 py-3 flex items-start gap-2.5 text-xs text-[var(--mh-navy)]">
            <AlertTriangle className="h-4 w-4 text-[var(--mh-ae)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-extrabold text-[var(--mh-ae)]">
                Database migration pending execution
              </p>
              <p className="font-semibold leading-relaxed">
                Live class metrics, learners, marks, and reports are active right now. To enable saving new interventions, planner events, Tuesday sessions, co-curricular logs, and confidential GNC records, execute{' '}
                <code className="font-mono text-[11px]">supabase/migrations/20261229_teachers_workspace.sql</code> in Supabase SQL Editor. No changes are silently faked.
              </p>
            </div>
          </div>
        )}

        {(learnersError || bundleError) && (
          <QueryErrorBanner
            error={learnersError || bundleError || ''}
            title="Could not load some workspace records"
            onRetry={() => void handleRefresh()}
          />
        )}

        {/* Horizontally scrollable accessible module tab strip */}
        <nav aria-label="Workspace modules" className="overflow-x-auto no-scrollbar -mx-1 px-1 pb-1">
          <div className="flex items-center gap-1.5 w-max">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`min-h-[44px] px-3.5 rounded-[14px] text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[var(--mh-primary)] text-white border-transparent shadow-[var(--mh-shadow-sm)]'
                      : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)] hover:text-[var(--mh-navy)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {loadingLearners || loadingBundle ? (
          <Skeleton variant="listRow" count={4} />
        ) : !activeGrade || !snapshot ? (
          <EmptyState
            icon={Users}
            title="No assigned classes yet"
            description="Once the Headteacher assigns you a class or learning area in Staff & Teachers, your workspace activates automatically."
          />
        ) : (
          <div className="space-y-4 min-w-0">
            {tab === 'overview' && (
              <>
                <WorkspaceActionQueue
                  items={intelligenceQueue}
                  onAction={handleQueueAction}
                  onAskWafula={() => setShowWafulaPanel((prev) => !prev)}
                />

                {showWafulaPanel && (
                  <WorkspaceWafulaPanel
                    grade={activeGrade}
                    schoolName={schoolName}
                    snapshot={snapshot}
                    openInterventionCount={
                      bundle.interventions.filter((i) => i.grade.toLowerCase() === activeGrade.toLowerCase()).length
                    }
                    tuesdaySessionCount={
                      bundle.tuesdayReferrals.filter((r) => r.grade.toLowerCase() === activeGrade.toLowerCase()).length
                    }
                    cocurricularActivity={(bundle.fridayRotation ?? DEFAULT_FRIDAY_ROTATION).week1Activity}
                  />
                )}
              </>
            )}

            {tab === 'classes' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {activeGrade} Register &amp; Teaching Team ({snapshot.learnerCount} learners)
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('arrangement')}
                      className="btn-primary !min-h-[40px] !px-3.5 !text-xs"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Recommend class arrangements</span>
                    </button>
                    <Link
                      to={`/teach/learners?grade=${encodeURIComponent(activeGrade)}`}
                      className="btn-tonal !min-h-[40px] !px-3.5 !text-xs"
                    >
                      <span>Open full learner profiles</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                <GlassCard padding="md" className="space-y-2.5">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Class &amp; subject teacher responsibilities
                  </p>
                  {gradeTeachers.length === 0 ? (
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">No teachers assigned to {activeGrade} yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {gradeTeachers.map((t) => {
                        const isCt = t.trole === 'class' && t.cgrade && gradesMatch(t.cgrade, activeGrade);
                        const subj = getAssignEntries(t).find((e) => gradesMatch(e.grade, activeGrade))?.subjects ?? [];
                        return (
                          <div key={t.id} className="rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                {t.name || t.username}
                              </span>
                              {isCt && <Pill tone="ee">Class teacher</Pill>}
                            </div>
                            <p className="font-semibold text-[var(--mh-muted)] mt-0.5">
                              @{t.username}
                              {subj.length > 0 ? ` · Subjects: ${subj.join(', ')}` : ''}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </GlassCard>

                <GlassCard padding="md" className="space-y-2">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Learner register snapshot
                  </p>
                  <div className="divide-y divide-[var(--mh-line)]">
                    {snapshot.learners.map((l) => (
                      <div key={l.learnerId} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{l.name}</p>
                          <p className="font-semibold text-[var(--mh-muted)]">Adm {l.adm}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="num font-bold text-[var(--mh-text)]">
                            {l.latestAvgPct !== null ? `${l.latestAvgPct}%` : '—'}
                          </span>
                          <Pill tone={l.bandLabel === 'EE' ? 'ee' : l.bandLabel === 'ME' ? 'me' : l.bandLabel === 'AE' ? 'ae' : l.bandLabel === 'BE' ? 'be' : 'neutral'}>
                            {l.bandLabel}
                          </Pill>
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            {tab === 'arrangement' && activeSchoolId && (
              <WorkspaceArrangementSection
                schoolId={activeSchoolId}
                schoolName={schoolName}
                grade={activeGrade}
                learnerDocs={learnerDocs}
                examDocs={examDocs}
                markDocs={markDocs}
                interventions={bundle.interventions}
                tuesdayReferrals={bundle.tuesdayReferrals}
                cocurricularParticipation={bundle.cocurricularParticipation}
                careerPortfolios={bundle.careerPortfolios}
                onNotify={(msg) => showSuccess(msg)}
              />
            )}

            {tab === 'performance' && activeSchoolId && (
              <WorkspaceInterventionsSection
                schoolId={activeSchoolId}
                grade={activeGrade}
                teacherId={profile.id}
                teacherName={teacherName}
                snapshot={snapshot}
                interventions={bundle.interventions}
                migrationPending={bundle.migrationPending}
                onCreate={async (payload) => {
                  try {
                    await saveIntervention(payload);
                    showSuccess('Intervention plan saved.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onEvaluate={async (params) => {
                  try {
                    await updateInterventionEvaluation(params);
                    showSuccess('Reassessment outcome saved.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
              />
            )}

            {tab === 'teaching' && (
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Connected directly to Mwalimu Hub&apos;s existing teaching tools (no duplicated generators).
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[
                    { title: 'Schemes of Work & Records', desc: 'Termly CBC schemes, lesson breakdown & records', to: '/teach/schemes' },
                    { title: 'Wafula Lesson Plans & Notes', desc: 'Generate CBC lesson plans & revision quizzes', to: '/teach/wafula' },
                    { title: 'Assignments & Quizzes', desc: 'Create work, Google Form quizzes & track completion', to: '/teach/assignments' },
                    { title: 'Timetable', desc: 'View daily schedule and class lessons', to: '/teach/timetable' },
                    { title: 'Class Register', desc: 'Mark attendance & punctuality daily', to: '/teach/register' },
                    { title: 'Live Class', desc: 'Interactive board & virtual lesson delivery', to: '/teach/live' },
                  ].map((item) => (
                    <Link key={item.to} to={item.to} className="block min-w-0">
                      <GlassCard padding="md" className="h-full flex flex-col justify-between gap-2.5 mh-card-lift">
                        <div>
                          <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{item.title}</p>
                          <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">{item.desc}</p>
                        </div>
                        <span className="text-xs font-extrabold text-[var(--mh-primary)] inline-flex items-center gap-1">
                          Open <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </GlassCard>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {tab === 'planner' && activeSchoolId && (
              <WorkspacePlannerSection
                schoolId={activeSchoolId}
                grade={activeGrade}
                teacherId={profile.id}
                events={bundle.plannerEvents}
                schoolCalendarTerms={schoolCalendarTerms}
                migrationPending={bundle.migrationPending}
                onCreate={async (payload) => {
                  try {
                    await savePlannerEvent(payload);
                    showSuccess('Event added to Annual Class Planner.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
              />
            )}

            {tab === 'tuesday' && activeSchoolId && (
              <WorkspaceTuesdaySection
                schoolId={activeSchoolId}
                grade={activeGrade}
                teacherId={profile.id}
                teacherName={teacherName}
                learners={snapshot.learners}
                referrals={bundle.tuesdayReferrals}
                migrationPending={bundle.migrationPending}
                onCreate={async (payload) => {
                  try {
                    await saveTuesdayReferral(payload);
                    showSuccess('Tuesday restorative session saved.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onUpdateStatus={async (params) => {
                  try {
                    await updateTuesdayStatus(params);
                    showSuccess('Tuesday session updated.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
              />
            )}

            {tab === 'gnc' && activeSchoolId && (
              <WorkspaceGncSection
                schoolId={activeSchoolId}
                grade={activeGrade}
                teacherId={profile.id}
                teacherName={teacherName}
                learners={snapshot.learners}
                sessions={bundle.gncSessions}
                portfolios={bundle.careerPortfolios}
                canAccessConfidentialGnc={access.canAccessConfidentialGnc}
                confidentialRecords={confRecords}
                confidentialDenied={confDenied}
                migrationPending={bundle.migrationPending}
                onCreateSession={async (payload) => {
                  try {
                    await saveGncSession(payload);
                    showSuccess('GNC session logged.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onCreatePortfolio={async (payload) => {
                  try {
                    await saveCareerPortfolio(payload);
                    showSuccess('Career portfolio saved.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onCreateConfidential={async (payload) => {
                  try {
                    await saveConfidentialGncRecord(payload);
                    showSuccess('Confidential counselling record saved securely.');
                    const refreshed = await fetchConfidentialGncRecords(activeSchoolId);
                    setConfRecords(refreshed.records);
                  } catch (err) {
                    showError(err);
                  }
                }}
              />
            )}

            {tab === 'cocurricular' && activeSchoolId && (
              <WorkspaceCocurricularSection
                schoolId={activeSchoolId}
                grade={activeGrade}
                teacherId={profile.id}
                learners={snapshot.learners}
                events={bundle.cocurricularEvents}
                participation={bundle.cocurricularParticipation}
                rotationConfig={bundle.fridayRotation}
                canEditRotation={access.canEditFridayRotation}
                migrationPending={bundle.migrationPending}
                onSaveRotation={async (config: FridayRotationConfig) => {
                  try {
                    await saveFridayRotation(activeSchoolId, config, profile.id);
                    showSuccess('Friday 3-week rotation updated.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onCreateEvent={async (payload) => {
                  try {
                    await saveCocurricularEvent(payload);
                    showSuccess('Co-curricular event scheduled.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
                onCreateParticipation={async (payload) => {
                  try {
                    await saveCocurricularParticipation(payload);
                    showSuccess('Participation logged.');
                    await loadWorkspace();
                  } catch (err) {
                    showError(err);
                  }
                }}
              />
            )}

            {tab === 'library' && (
              <div className="space-y-4">
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        My Teacher Library (Private)
                      </h3>
                      <p className="text-xs font-semibold text-[var(--mh-muted)]">
                        Strictly separated from the Public Learning Library (/library). Private notes, schemes, lesson plans, and learner records never appear publicly.
                      </p>
                    </div>
                    <Pill tone="ee">{privateLibraryCount} private item(s)</Pill>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link to="/teach/library" className="btn-primary !min-h-[42px] !px-4 !text-xs">
                      <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Open Teachers Lab</span>
                    </Link>
                    <Link to="/teach/schemes" className="btn-tonal !min-h-[42px] !px-4 !text-xs">
                      <span>Schemes of work</span>
                    </Link>
                    <Link to="/library" className="btn-tonal !min-h-[42px] !px-4 !text-xs">
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Browse Public Library (separate)</span>
                    </Link>
                  </div>
                </GlassCard>
              </div>
            )}

            {tab === 'reports' && (
              <WorkspaceReportsSection
                schoolName={schoolName}
                grade={activeGrade}
                snapshot={snapshot}
                interventions={bundle.interventions}
                tuesdayReferrals={bundle.tuesdayReferrals}
                portfolios={bundle.careerPortfolios}
                participation={bundle.cocurricularParticipation}
              />
            )}
          </div>
        )}
      </div>
    </M3PullToRefresh>
  );
}
