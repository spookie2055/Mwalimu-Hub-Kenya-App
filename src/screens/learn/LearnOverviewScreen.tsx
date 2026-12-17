import { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Calendar,
  CalendarDays,
  ClipboardList,
  Compass,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { LiveOverviewFunWidget } from '../../components/LiveOverviewFunWidget';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  EmptyState,
  GlassCard,
  ListRow,
  ListStack,
  Pill,
  SectionHeader,
  Skeleton,
  StatGrid,
  StatTile,
  TopHero,
} from '../../components/ui';
import { useAppShell } from '../../context/AppShellContext';
import { useAuth } from '../../context/AuthContext';
import { useLowData } from '../../context/LowDataContext';
import { useDocs } from '../../hooks/useDocs';
import { getSchoolBrand } from '../../lib/brand';
import {
  extractTodayLessons,
  getDueLabel,
  getTodayWeekdayLabel,
  isNoticeRead,
  parseDateMs,
} from '../../lib/learnHelpers';
import { getSubjectCoverTheme } from '../../lib/libraryHelpers';
import { isLiveClassForLearner, parseLiveClassDoc } from '../../lib/liveClassHelpers';
import { computeProfileCompletion } from '../../lib/profileCompletion';
import { isItemRead, useReadReceiptsVersion } from '../../lib/readStateStore';
import { gradesMatch } from '../../lib/teachHelpers';

export function LearnOverviewScreen() {
  const { profile, activeSchool } = useAuth();
  const { openOverflowMenu } = useAppShell();
  const { prefersReducedMotion } = useLowData();
  const readReceiptsVersion = useReadReceiptsVersion();
  const navigate = useNavigate();

  const { docs: schoolDocs, loading: loadingSchool, refetch: refetchSchool } = useDocs('school');
  const { docs: timetableDocs, loading: loadingTimetable, refetch: refetchTimetable } =
    useDocs('timetable');
  const { docs: noticeDocs, loading: loadingNotices, refetch: refetchNotices } = useDocs('notices');
  const { docs: assignmentDocs, loading: loadingAssignments, refetch: refetchAssignments } =
    useDocs('assignments');
  const { docs: submissionDocs, refetch: refetchSubmissions } = useDocs('submissions');
  const { docs: examDocs, refetch: refetchExams } = useDocs('exams');
  const { docs: liveDocs, refetch: refetchLive } = useDocs('live');
  const { docs: completionDocs, loading: loadingCompletion } = useDocs('profile_completion');
  const { docs: learnerDocs, loading: loadingLearners } = useDocs('learners');

  const schoolBrand = useMemo(
    () => getSchoolBrand(schoolDocs, activeSchool),
    [schoolDocs, activeSchool]
  );

  const completionStatus = useMemo(() => {
    const docPath = profile ? `profile_completion/user_${profile.id}` : '';
    const completionDoc = completionDocs.find((d) => d.path === docPath) ?? null;
    const learnerDoc =
      learnerDocs.find(
        (d) =>
          d.path === `learners/${profile?.learner_id}` ||
          String(d.body?.id ?? '') === String(profile?.learner_id ?? '')
      ) ?? null;
    const settingsDoc =
      schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null;
    return computeProfileCompletion({
      profile,
      completionDoc,
      learnerDoc,
      settingsDoc,
    });
  }, [profile, completionDocs, learnerDocs, schoolDocs]);

  const activeLiveClasses = useMemo(() => {
    return liveDocs
      .map((d) => parseLiveClassDoc(d))
      .filter((s) => isLiveClassForLearner(s, profile));
  }, [liveDocs, profile]);

  const todayLessons = useMemo(() => {
    const mainDoc = timetableDocs.find((d) => d.path === 'timetable/main') ?? timetableDocs[0];
    return extractTodayLessons(mainDoc?.body, profile?.cgrade);
  }, [timetableDocs, profile?.cgrade]);

  // [UX] Subscribe to immediate local read-receipt store so badges update as soon as messages are opened
  const unreadNotices = useMemo(() => {
    const uid = profile?.id;
    return noticeDocs
      .filter((doc) => !isNoticeRead(doc, profile) && !isItemRead(uid, doc.path, doc.body))
      .sort((a, b) => {
        const ta = parseDateMs(a.body?.created_at ?? a.body?.date ?? a.body?.ts) ?? 0;
        const tb = parseDateMs(b.body?.created_at ?? b.body?.date ?? b.body?.ts) ?? 0;
        return tb - ta;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeDocs, profile, readReceiptsVersion]);

  const submittedAssignmentIds = useMemo(() => {
    const set = new Set<string>();
    const myId = profile?.id ?? '';
    for (const sub of submissionDocs) {
      if (sub.body?.learnerId && String(sub.body.learnerId) !== myId) continue;
      if (sub.body?.assignmentId) set.add(String(sub.body.assignmentId));
    }
    return set;
  }, [submissionDocs, profile?.id]);

  // [11] Targeted assignments scoped to learner grade + deadline check
  const dueSoonAssignments = useMemo(() => {
    const now = Date.now();
    const horizon = now + 14 * 86_400_000;
    const myGrade = profile?.cgrade;
    return [...assignmentDocs]
      .filter((doc) => {
        const b = doc.body ?? {};
        if (myGrade) {
          const allowed = Array.isArray(b.allowedGrades)
            ? (b.allowedGrades as unknown[]).map(String).filter(Boolean)
            : b.grade
            ? [String(b.grade)]
            : [];
          if (allowed.length > 0 && !allowed.some((g) => gradesMatch(g, myGrade))) {
            return false;
          }
        }
        const ms = parseDateMs(b.due);
        return ms === null || ms <= horizon;
      })
      .sort((a, b) => {
        const ma = parseDateMs(a.body?.due) ?? Number.MAX_SAFE_INTEGER;
        const mb = parseDateMs(b.body?.due) ?? Number.MAX_SAFE_INTEGER;
        return ma - mb;
      })
      .slice(0, 5);
  }, [assignmentDocs, profile?.cgrade]);

  // [11] Targeted exams scoped to learner's grade
  const targetedOpenExams = useMemo(() => {
    const myGrade = profile?.cgrade;
    return examDocs.filter((doc) => {
      const b = doc.body ?? {};
      if (b.vis === 'draft' && b.closed !== true) return false;
      if (!myGrade) return true;
      const grades = Array.isArray(b.grades)
        ? (b.grades as unknown[]).map(String).filter(Boolean)
        : [];
      return grades.length === 0 || grades.some((g) => gradesMatch(g, myGrade));
    });
  }, [examDocs, profile?.cgrade]);

  if (!profile) return null;

  const firstName =
    (profile.name || profile.username || 'Learner').trim().split(/\s+/)[0] || 'Learner';
  const heroSubtitle = [getTodayWeekdayLabel(), profile.cgrade].filter(Boolean).join(' · ');

  const refreshAll = () =>
    Promise.all([
      refetchSchool(),
      refetchTimetable(),
      refetchNotices(),
      refetchAssignments(),
      refetchSubmissions(),
      refetchExams(),
      refetchLive(),
    ]);

  return (
    <M3PullToRefresh onRefresh={refreshAll}>
      <div className="pb-2">
        {/* [UX] No Offline / Saved indicator in TopHero */}
        <TopHero
          firstName={firstName}
          subtitle={heroSubtitle}
          schoolName={schoolBrand.name}
          schoolInitials={schoolBrand.initials}
          schoolBadgeUrl={schoolBrand.badge}
          unreadCount={unreadNotices.length}
          onBellClick={() => navigate('/learn/messages')}
          onMenuClick={openOverflowMenu}
        />

        <div className="-mt-10 px-4 sm:px-6 max-w-6xl mx-auto space-y-5">
          {!loadingCompletion &&
            !loadingLearners &&
            !loadingSchool &&
            completionStatus.pct < 100 && (
            <GlassCard
              padding="md"
              className="rise border border-[var(--mh-primary)]/20 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Profile {completionStatus.pct}% complete
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                      {completionStatus.remainingSections.length > 0
                        ? `Still needed: ${completionStatus.remainingSections.join(' · ')}`
                        : 'Finish setting up your profile'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('mh:open-profile-completion'))
                  }
                  className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0"
                >
                  Finish up
                </button>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--mh-bg-2)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0029b7] to-[#0b6e47] transition-all duration-300"
                  style={{ width: `${completionStatus.pct}%` }}
                />
              </div>
            </GlassCard>
          )}

          {/* 1. Floating "Today" Glass Card overlapping TopHero */}
          <GlassCard as="section" padding="md" className="space-y-3 rise">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-9 w-9 rounded-[12px] bg-gradient-to-b from-[var(--mh-primary-2)] to-[var(--mh-primary)] text-white inline-flex items-center justify-center shrink-0 shadow-[var(--mh-shadow-sm)]">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="font-[var(--font-head)] text-[18px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  Today
                </h2>
              </div>
              <span className="text-xs font-bold text-[var(--mh-muted)] num shrink-0">
                {todayLessons.length} {todayLessons.length === 1 ? 'lesson' : 'lessons'}
              </span>
            </div>

            {loadingTimetable ? (
              <Skeleton variant="listRow" count={2} />
            ) : todayLessons.length === 0 ? (
              <p className="text-sm font-semibold text-[var(--mh-muted)] py-2">
                No lessons scheduled for today.
              </p>
            ) : (
              <ListStack>
                {todayLessons.slice(0, 4).map((lesson) => {
                  const theme = getSubjectCoverTheme(lesson.subject);
                  return (
                    <ListRow
                      key={lesson.id}
                      className="!min-h-[64px] !rounded-[16px] !bg-[var(--mh-surface-solid)]/80 dark:!bg-[#0e1730]/75 !shadow-none"
                      leading={
                        <span
                          className={`block w-[4px] h-10 rounded-full shrink-0 ${theme.stripClass}`}
                          aria-hidden="true"
                        />
                      }
                      title={lesson.subject}
                      subtitle={
                        [lesson.teacher, lesson.room].filter(Boolean).join(' · ') ||
                        'Class lesson'
                      }
                      trailing={
                        <span className="num font-[var(--font-head)] text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap">
                          {lesson.time}
                        </span>
                      }
                    />
                  );
                })}
              </ListStack>
            )}
          </GlassCard>

          {/* 2. Summary StatTiles */}
          <StatGrid className="rise">
            <StatTile
              icon={Bell}
              label="Notices"
              value={loadingNotices ? '—' : unreadNotices.length}
              delta={unreadNotices.length > 0 ? 'New' : undefined}
              deltaTone="gold"
              to="/learn/messages"
            />

            <StatTile
              icon={ClipboardList}
              label="Due soon"
              value={loadingAssignments ? '—' : dueSoonAssignments.length}
              deltaTone="me"
              gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
              to="/learn/assignments"
            />

            <StatTile
              icon={Calendar}
              label="Exams"
              value={targetedOpenExams.length}
              deltaTone="ee"
              gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
              to="/learn/results"
            />
          </StatGrid>

          {/* 3. Live now Gradient Glass Card */}
          {activeLiveClasses.length > 0 && (
            <Link to="/learn/live" className="block min-w-0 rise" style={{ animationDelay: '70ms' }}>
              <GlassCard
                padding="md"
                className="!bg-gradient-to-r from-[#0029b7]/14 via-[#3b5bff]/10 to-[#ef4444]/12 border-[#ef4444]/25 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="inline-flex items-center gap-2 text-xs font-extrabold text-[#b91c1c] dark:text-[#fca5a5]">
                    <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                    </span>
                    <span>
                      Live now · {activeLiveClasses.length} active
                    </span>
                  </p>
                  <p className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                    {activeLiveClasses[0].title}
                  </p>
                </div>
                <span className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0">
                  <span>Join</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </GlassCard>
            </Link>
          )}

          {/* [11] Targeted Exam & Class Alerts */}
          {targetedOpenExams.length > 0 && (
            <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-9 w-9 rounded-[12px] bg-[#0b6e47]/15 text-[#0b6e47] inline-flex items-center justify-center shrink-0">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {String(targetedOpenExams[0].body?.title ?? 'School Exam')}
                  </p>
                  <p className="text-[11px] text-[var(--mh-muted)]">
                    {targetedOpenExams[0].body?.closed === true
                      ? 'Results available in Results tab'
                      : 'Exam scheduled for your class'}
                  </p>
                </div>
              </div>
              <Link to="/learn/results" className="btn-tonal !min-h-[38px] !px-3 !text-xs">
                View
              </Link>
            </GlassCard>
          )}

          {/* [11] Lively & Interactive Learning Pulse */}
          <LiveOverviewFunWidget />

          {/* Direct Wafula Career Guidance access */}
          <Link to="/learn/career" className="block min-w-0 rise" style={{ animationDelay: '90ms' }}>
            <GlassCard
              padding="md"
              className="flex items-center justify-between gap-3 active:scale-[0.99] transition-transform border border-[var(--mh-primary)]/15"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-10 w-10 rounded-[14px] bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445] inline-flex items-center justify-center shrink-0">
                  <Compass className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                    Wafula Career Guidance
                  </p>
                  <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                    Explore CBC Senior School pathways &amp; career matches
                  </p>
                </div>
              </div>
              <span className="btn-tonal !min-h-[40px] !px-3.5 text-xs shrink-0 inline-flex items-center gap-1">
                <span>Open</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </GlassCard>
          </Link>

          {/* 4. Assignments with deadline blink highlight when unsubmitted */}
          <section className="space-y-3 rise" style={{ animationDelay: '100ms' }}>
            <SectionHeader
              title="Assignments & quizzes"
              actionLabel="See all"
              actionTo="/learn/assignments"
              className="!mt-0"
            />

            {loadingAssignments ? (
              <Skeleton variant="listRow" count={2} />
            ) : dueSoonAssignments.length === 0 ? (
              <EmptyState
                icon={ClipboardList}
                title="No upcoming assignments"
                description="You have no tasks due right now."
              />
            ) : (
              <ListStack>
                {dueSoonAssignments.map((doc) => {
                  const body = doc.body ?? {};
                  const asgId = doc.path.replace(/^assignments\//, '');
                  const title = String(body.title ?? 'Untitled assignment');
                  const subj = body.subj ?? body.subject;
                  const due = getDueLabel(body.due);
                  const dueMs = parseDateMs(body.due);
                  const isSubmitted = submittedAssignmentIds.has(asgId);

                  // [11] Blink-highlight urgent unsubmitted items near deadline (respect reduced-motion)
                  const blinkHighlight =
                    !isSubmitted &&
                    ((dueMs !== null && dueMs - Date.now() <= 48 * 3_600_000) || due.urgent);

                  return (
                    <div
                      key={doc.path}
                      className={
                        blinkHighlight && !prefersReducedMotion
                          ? 'rounded-[20px] ring-2 ring-[var(--mh-be)] motion-safe:animate-pulse'
                          : blinkHighlight
                          ? 'rounded-[20px] ring-2 ring-[var(--mh-be)]'
                          : ''
                      }
                    >
                      <ListRow
                        to="/learn/assignments"
                        leadingIcon={ClipboardList}
                        leadingTone={blinkHighlight ? 'be' : 'ae'}
                        title={title}
                        subtitle={subj ? String(subj) : 'Class assignment'}
                        pill={{
                          label: isSubmitted ? 'Submitted' : due.text,
                          tone: isSubmitted ? 'ee' : due.urgent ? 'be' : 'me',
                        }}
                        showChevron
                      />
                    </div>
                  );
                })}
              </ListStack>
            )}
          </section>

          {/* Unread Notices */}
          <section className="space-y-3 rise" style={{ animationDelay: '140ms' }}>
            <SectionHeader
              title="Unread notices"
              actionLabel="See all"
              actionTo="/learn/messages"
            />

            {loadingNotices ? (
              <Skeleton variant="listRow" count={2} />
            ) : unreadNotices.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="All caught up"
                description="You have read all school notices."
              />
            ) : (
              <ListStack>
                {unreadNotices.slice(0, 3).map((doc) => {
                  const body = doc.body ?? {};
                  const title = String(body.title ?? body.subject ?? 'School notice');
                  const preview = String(body.text ?? body.message ?? body.body ?? '').trim();

                  return (
                    <ListRow
                      key={doc.path}
                      to="/learn/messages"
                      leadingIcon={Bell}
                      leadingTone="primary"
                      title={title}
                      subtitle={preview || 'Unread school notice'}
                      trailing={
                        <Pill tone="me">New</Pill>
                      }
                      showChevron
                    />
                  );
                })}
              </ListStack>
            )}
          </section>
        </div>
      </div>
    </M3PullToRefresh>
  );
}
