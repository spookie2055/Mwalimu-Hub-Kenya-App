import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Clock,
  Compass,
  Eye,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TimerOff,
  Users,
  WifiOff,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  SectionHeader,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import {
  fetchAnalyticsSummary,
  type AnalyticsSummaryResponse,
  type SurveillanceSession,
} from '../../lib/analyticsTracker';

const DAY_OPTIONS = [7, 14, 30] as const;

type RoleFilter = 'all' | 'teacher' | 'student' | 'admin';
type MonitorViewTab = 'surveillance' | 'overview';
type SurveillanceStatusFilter = 'all' | 'frozen_assessment' | 'timed_out' | 'active' | 'logged_out';

function formatDateTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Date(ts).toLocaleString('en-KE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatTimeOnly(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Date(ts).toLocaleTimeString('en-KE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatDurationMs(ms: number): string {
  if (!ms || ms < 1000) return '< 1s';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) return `${hrs}h ${remMins}m`;
  return `${mins}m ${secs}s`;
}

function formatDayShort(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function roleLabel(role: string, trole?: string): string {
  if (role === 'platform_admin') return 'Platform Admin';
  if (role === 'admin') return 'Head Teacher';
  if (role === 'teacher') {
    if (trole === 'class') return 'Class Teacher';
    if (trole && trole !== 'subject') return trole;
    return 'Subject Teacher';
  }
  if (role === 'student') return 'Learner';
  return role || 'User';
}

function endStatusMeta(status: SurveillanceSession['endStatus']): {
  label: string;
  tone: 'ee' | 'me' | 'ae' | 'be' | 'neutral';
} {
  switch (status) {
    case 'logged_out':
      return { label: 'Logged out', tone: 'neutral' };
    case 'timed_out':
      return { label: 'Timed out', tone: 'be' };
    case 'frozen':
      return { label: 'Network frozen', tone: 'ae' };
    default:
      return { label: 'Active session', tone: 'ee' };
  }
}

function eventPillTone(
  type: SurveillanceSession['timeline'][number]['type']
): 'ee' | 'me' | 'ae' | 'be' | 'primary' | 'neutral' {
  switch (type) {
    case 'login':
      return 'ee';
    case 'logout':
      return 'neutral';
    case 'network_frozen':
    case 'assessment_timeout':
    case 'session_timeout':
      return 'be';
    case 'network_resumed':
      return 'me';
    case 'assessment_start':
    case 'assessment_save':
    case 'assessment_submit':
      return 'primary';
    default:
      return 'neutral';
  }
}

export function TeachUserAnalyticsScreen() {
  const { isPlatformAdmin, schools } = useAuth();

  const [viewTab, setViewTab] = useState<MonitorViewTab>('surveillance');
  const [statusFilter, setStatusFilter] = useState<SurveillanceStatusFilter>('all');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  const [days, setDays] = useState<number>(14);
  const [schoolFilter, setSchoolFilter] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [search, setSearch] = useState<string>('');
  const [showAllRecent, setShowAllRecent] = useState(false);

  const [summary, setSummary] = useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const schoolNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of schools) {
      map.set(s.id, s.name);
    }
    map.set('platform', 'Platform Admin');
    return map;
  }, [schools]);

  const loadSummary = useCallback(async () => {
    if (!isPlatformAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAnalyticsSummary({
        days,
        schoolId: schoolFilter || undefined,
      });
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load monitor telemetry.');
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin, days, schoolFilter]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const filteredUsers = useMemo(() => {
    const list = summary?.perUserSummary ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((u) => {
      if (roleFilter === 'teacher' && u.role !== 'teacher') return false;
      if (roleFilter === 'student' && u.role !== 'student') return false;
      if (roleFilter === 'admin' && u.role !== 'admin' && u.role !== 'platform_admin') return false;
      if (!q) return true;
      const schoolName = (schoolNameById.get(u.schoolId) || '').toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.trole.toLowerCase().includes(q) ||
        schoolName.includes(q)
      );
    });
  }, [summary?.perUserSummary, roleFilter, search, schoolNameById]);

  const allSessions = useMemo(
    () => summary?.surveillanceSessions ?? [],
    [summary?.surveillanceSessions]
  );

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSessions.filter((ses) => {
      if (roleFilter === 'teacher' && ses.role !== 'teacher') return false;
      if (roleFilter === 'student' && ses.role !== 'student') return false;
      if (roleFilter === 'admin' && ses.role !== 'admin' && ses.role !== 'platform_admin') {
        return false;
      }

      if (statusFilter === 'frozen_assessment' && !ses.frozenDuringAssessment && ses.frozenWindows.length === 0) {
        return false;
      }
      if (statusFilter === 'timed_out' && ses.endStatus !== 'timed_out') return false;
      if (statusFilter === 'active' && ses.endStatus !== 'active') return false;
      if (statusFilter === 'logged_out' && ses.endStatus !== 'logged_out') return false;

      if (!q) return true;
      const schoolName = (schoolNameById.get(ses.schoolId) || '').toLowerCase();
      return (
        ses.name.toLowerCase().includes(q) ||
        ses.username.toLowerCase().includes(q) ||
        ses.role.toLowerCase().includes(q) ||
        schoolName.includes(q) ||
        ses.timeline.some(
          (t) =>
            t.label.toLowerCase().includes(q) ||
            t.path.toLowerCase().includes(q) ||
            t.feature.toLowerCase().includes(q)
        )
      );
    });
  }, [allSessions, roleFilter, statusFilter, search, schoolNameById]);

  const surveillanceCounts = useMemo(() => {
    let frozenMidTest = 0;
    let timedOut = 0;
    let loggedOut = 0;
    for (const s of allSessions) {
      if (s.frozenDuringAssessment || s.frozenWindows.length > 0) frozenMidTest += 1;
      if (s.endStatus === 'timed_out') timedOut += 1;
      if (s.endStatus === 'logged_out') loggedOut += 1;
    }
    return {
      total: allSessions.length,
      frozenMidTest,
      timedOut,
      loggedOut,
    };
  }, [allSessions]);

  const maxDailyVisits = useMemo(() => {
    const series = summary?.dailySeries ?? [];
    return Math.max(1, ...series.map((d) => d.visits));
  }, [summary?.dailySeries]);

  const recentEvents = useMemo(() => {
    const all = summary?.recentEvents ?? [];
    return showAllRecent ? all : all.slice(0, 20);
  }, [summary?.recentEvents, showAllRecent]);

  if (!isPlatformAdmin) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Platform Admin access required"
        description="Session surveillance, login-to-logout timelines, and behavior logs are restricted to the Platform Admin account."
      />
    );
  }

  return (
    <M3PullToRefresh onRefresh={loadSummary}>
      <div className="space-y-4 pb-8 min-w-0">
        {/* Top Monitor Mode Switch + Controls */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="Monitor views"
              className="inline-grid grid-cols-2 rounded-[14px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewTab === 'surveillance'}
                onClick={() => setViewTab('surveillance')}
                className={`min-h-[38px] px-3.5 rounded-[10px] text-xs font-extrabold transition-all inline-flex items-center justify-center gap-1.5 ${
                  viewTab === 'surveillance'
                    ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                    : 'text-[var(--mh-muted)] hover:text-[var(--mh-navy)] dark:hover:text-[var(--mh-text)]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Surveillance</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewTab === 'overview'}
                onClick={() => setViewTab('overview')}
                className={`min-h-[38px] px-3.5 rounded-[10px] text-xs font-extrabold transition-all inline-flex items-center justify-center gap-1.5 ${
                  viewTab === 'overview'
                    ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                    : 'text-[var(--mh-muted)] hover:text-[var(--mh-navy)] dark:hover:text-[var(--mh-text)]'
                }`}
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Insights</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {DAY_OPTIONS.map((opt) => (
                <Chip
                  key={opt}
                  selected={days === opt}
                  onClick={() => setDays(opt)}
                >
                  {opt}d
                </Chip>
              ))}
              <button
                type="button"
                onClick={() => void loadSummary()}
                disabled={loading}
                className="btn-tonal !min-h-[40px] !px-3.5 text-xs"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="ua-school" className="mh-label block">
                School filter
              </label>
              <select
                id="ua-school"
                value={schoolFilter}
                onChange={(e) => setSchoolFilter(e.target.value)}
                className="w-full !text-sm"
              >
                <option value="">All schools ({schools.length})</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="platform">Platform Admin account</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="ua-search" className="mh-label block">
                Search user, exam, or activity
              </label>
              <div className="relative">
                <Search
                  className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  id="ua-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, username, or assessment title..."
                  className="w-full !pl-10 !text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All roles' },
                { id: 'student', label: 'Learners' },
                { id: 'teacher', label: 'Teachers' },
                { id: 'admin', label: 'Admins / Heads' },
              ] as const
            ).map((opt) => (
              <Chip
                key={opt.id}
                selected={roleFilter === opt.id}
                onClick={() => setRoleFilter(opt.id)}
              >
                {opt.label}
              </Chip>
            ))}
          </div>
        </GlassCard>

        {error && (
          <QueryErrorBanner
            error={error}
            title="Could not load session monitor"
            onRetry={() => void loadSummary()}
          />
        )}

        {loading && !summary ? (
          <Skeleton variant="card" count={3} />
        ) : viewTab === 'surveillance' ? (
          /* SURVEILLANCE MODE */
          <div className="space-y-4">
            <StatGrid>
              <StatTile
                icon={Eye}
                label="Sessions"
                value={surveillanceCounts.total}
              />
              <StatTile
                icon={WifiOff}
                label="Frozen / offline"
                value={surveillanceCounts.frozenMidTest}
                gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
              />
              <StatTile
                icon={TimerOff}
                label="Timed out"
                value={surveillanceCounts.timedOut}
                gradientClass="bg-gradient-to-b from-[#dc2626] to-[#991b1b]"
              />
              <StatTile
                icon={LogOut}
                label="Logged out"
                value={surveillanceCounts.loggedOut}
              />
            </StatGrid>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All sessions' },
                  { id: 'frozen_assessment', label: 'Frozen / network drops' },
                  { id: 'timed_out', label: 'Timed out' },
                  { id: 'active', label: 'Active' },
                  { id: 'logged_out', label: 'Logged out' },
                ] as const
              ).map((opt) => (
                <Chip
                  key={opt.id}
                  selected={statusFilter === opt.id}
                  onClick={() => setStatusFilter(opt.id)}
                >
                  {opt.label}
                </Chip>
              ))}
            </div>

            {filteredSessions.length === 0 ? (
              <EmptyState
                icon={Eye}
                title="No matching sessions recorded"
                description="Login times, quiz starts, internet disconnect windows, timeouts, and logouts appear here as users interact with the app."
              />
            ) : (
              <div className="space-y-3">
                {filteredSessions.map((ses) => {
                  const isOpen = expandedSessionId === ses.sessionId;
                  const statusMeta = endStatusMeta(ses.endStatus);
                  const schoolLabel = schoolNameById.get(ses.schoolId) || ses.schoolId;
                  return (
                    <GlassCard key={ses.sessionId} padding="md" className="space-y-3 mh-card-smooth">
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                              {ses.name}
                            </p>
                            <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
                            {ses.frozenDuringAssessment && (
                              <Pill tone="be" className="inline-flex items-center gap-1">
                                <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Frozen mid-assessment</span>
                              </Pill>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                            @{ses.username || 'user'} · {roleLabel(ses.role, ses.trole)} · {schoolLabel}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionId(isOpen ? null : ses.sessionId)
                          }
                          aria-expanded={isOpen}
                          className="btn-tonal !min-h-[38px] !px-3 text-xs shrink-0 inline-flex items-center gap-1.5"
                        >
                          <span>{isOpen ? 'Hide timeline' : `Timeline (${ses.timeline.length})`}</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-300 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      {/* Login / Activity / Logout & Freeze Metrics */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-[14px] bg-[var(--mh-surface-low)] p-3 text-xs">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                            Logged in
                          </p>
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num mt-0.5">
                            {formatDateTime(ses.loginAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                            Last activity
                          </p>
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num mt-0.5">
                            {formatDateTime(ses.lastActivityAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                            {ses.endStatus === 'timed_out' ? 'Timed out' : 'Logged out'}
                          </p>
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num mt-0.5">
                            {ses.logoutAt ? formatDateTime(ses.logoutAt) : 'Still open'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                            Assessments / Freeze
                          </p>
                          <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num mt-0.5">
                            {ses.assessmentCount} task{ses.assessmentCount === 1 ? '' : 's'}
                            {ses.totalFrozenMs > 0
                              ? ` · ${formatDurationMs(ses.totalFrozenMs)} frozen`
                              : ' · 0 drops'}
                          </p>
                        </div>
                      </div>

                      {/* Highlighted Internet Freeze Intervals */}
                      {ses.frozenWindows.length > 0 && (
                        <div className="rounded-[14px] border border-[var(--mh-ae)]/40 bg-[#fff9ec] dark:bg-[#2a210f] px-3.5 py-2.5 space-y-1 text-xs">
                          {ses.frozenWindows.map((fw, idx) => (
                            <p
                              key={`${ses.sessionId}-fw-${idx}`}
                              className="flex items-start gap-2 font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num"
                            >
                              <WifiOff
                                className="h-3.5 w-3.5 text-[var(--mh-ae)] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>
                                Network frozen from <strong>{formatTimeOnly(fw.frozenAt)}</strong> to{' '}
                                <strong>{fw.resumedAt ? formatTimeOnly(fw.resumedAt) : 'timeout/end'}</strong>{' '}
                                ({formatDurationMs(fw.durationMs)})
                                {fw.duringAssessment ? ' — occurred during an active assessment' : ''}
                              </span>
                            </p>
                          ))}
                        </div>
                      )}

                      {/* Smooth Accordion Session Timeline */}
                      <div className="mh-accordion" data-open={isOpen ? 'true' : 'false'}>
                        <div className="mh-accordion-inner">
                          <div className="pt-2 border-t border-[var(--mh-line)] space-y-2">
                            <p className="mh-label">Step-by-step activity log</p>
                            <div className="divide-y divide-[var(--mh-line)]">
                              {ses.timeline.map((ev) => (
                                <div
                                  key={ev.id}
                                  className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Pill tone={eventPillTone(ev.type)} className="!text-[10px]">
                                        {ev.type.replace(/_/g, ' ')}
                                      </Pill>
                                      {ev.feature && (
                                        <span className="font-bold text-[var(--mh-primary)]">
                                          {ev.feature.replace(/_/g, ' ')}
                                        </span>
                                      )}
                                      {ev.label && (
                                        <span className="font-semibold text-[var(--mh-text)]">
                                          {ev.label}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] font-mono text-[var(--mh-muted)] truncate">
                                      {ev.path}
                                    </p>
                                  </div>
                                  <span className="text-[11px] font-bold text-[var(--mh-muted)] num shrink-0">
                                    {formatDateTime(ev.ts)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* OVERVIEW INSIGHTS MODE */
          <>
            <StatGrid>
              <StatTile
                icon={Users}
                label="Active today"
                value={summary?.activeUsersToday ?? 0}
              />
              <StatTile
                icon={LogIn}
                label="Total logins"
                value={summary?.totalLogins ?? 0}
              />
              <StatTile
                icon={Activity}
                label="Tracked events"
                value={summary?.totalEvents ?? 0}
              />
              <StatTile
                icon={Sparkles}
                label="Unique users"
                value={summary?.uniqueUsersCount ?? 0}
              />
            </StatGrid>

            {/* Daily visit cadence */}
            {summary && summary.dailySeries.length > 0 && (
              <section className="space-y-2.5">
                <SectionHeader
                  title={`Daily visits (last ${summary.days} days)`}
                  className="!mt-0"
                />
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex items-end gap-1.5 h-32 overflow-x-auto pb-1">
                    {summary.dailySeries.map((day) => {
                      const pct = Math.max(6, Math.round((day.visits / maxDailyVisits) * 100));
                      return (
                        <div
                          key={day.date}
                          className="min-w-[26px] flex-1 flex flex-col items-center justify-end gap-1 h-full"
                          title={`${day.date}: ${day.visits} events · ${day.activeUsers} users`}
                        >
                          <span className="text-[10px] font-bold text-[var(--mh-muted)] num">
                            {day.visits > 0 ? day.visits : ''}
                          </span>
                          <div className="w-full flex-1 flex items-end">
                            <div
                              style={{ height: `${day.visits > 0 ? pct : 4}%` }}
                              className={`w-full rounded-t-[6px] transition-all ${
                                day.visits > 0
                                  ? 'bg-gradient-to-t from-[#0029b7] to-[#3b66ff]'
                                  : 'bg-[var(--mh-line)]'
                              }`}
                            />
                          </div>
                          <span className="text-[10px] font-semibold text-[var(--mh-muted)] num">
                            {formatDayShort(day.date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </GlassCard>
              </section>
            )}

            {/* Top Screens & Top Features */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <GlassCard padding="md" className="space-y-3">
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Most visited screens
                  </h3>
                </div>
                {!summary || summary.topScreens.length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    No page visit events recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {summary.topScreens.slice(0, 8).map((item) => (
                      <div
                        key={item.path}
                        className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--mh-line)] last:border-0"
                      >
                        <span className="font-mono font-semibold text-[var(--mh-text)] truncate">
                          {item.path}
                        </span>
                        <Pill tone="primary" className="num shrink-0">
                          {item.count}
                        </Pill>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>

              <GlassCard padding="md" className="space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
                  <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Most used features
                  </h3>
                </div>
                {!summary || summary.topFeatures.length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Feature actions will appear here as staff and learners use tools.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {summary.topFeatures.slice(0, 8).map((item) => (
                      <div
                        key={item.feature}
                        className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--mh-line)] last:border-0"
                      >
                        <span className="font-semibold text-[var(--mh-text)] truncate">
                          {item.feature.replace(/_/g, ' ')}
                        </span>
                        <Pill tone="ee" className="num shrink-0">
                          {item.count}
                        </Pill>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>
            </div>

            {/* Per-user behavior summary */}
            <section className="space-y-2.5">
              <SectionHeader title={`Users activity (${filteredUsers.length})`} />
              {filteredUsers.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No matching user activity yet"
                  description="As users sign in and navigate screens, their login counts and favorite tools appear here."
                />
              ) : (
                <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))]">
                  {filteredUsers.map((u) => {
                    const schoolLabel = schoolNameById.get(u.schoolId) || u.schoolId;
                    return (
                      <GlassCard key={u.userId} padding="md" className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                              {u.name}
                            </p>
                            <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                              @{u.username || 'user'} · {schoolLabel}
                            </p>
                          </div>
                          <Pill
                            tone={
                              u.role === 'platform_admin' || u.role === 'admin'
                                ? 'primary'
                                : u.role === 'teacher'
                                ? 'ee'
                                : 'me'
                            }
                            className="shrink-0"
                          >
                            {roleLabel(u.role, u.trole)}
                          </Pill>
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-[12px] bg-[var(--mh-surface-low)] p-2.5 text-center">
                          <div>
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
                              {u.loginCount}
                            </p>
                            <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                              Logins
                            </p>
                          </div>
                          <div>
                            <p className="text-sm font-extrabold text-[var(--mh-ee)] num">
                              {u.todayVisits}
                            </p>
                            <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                              Today
                            </p>
                          </div>
                          <div>
                            <p className="text-sm font-extrabold text-[var(--mh-primary)] num">
                              {u.visitsWindow}
                            </p>
                            <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                              {days}d hits
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1 text-[11px] font-semibold text-[var(--mh-muted)]">
                          <p className="flex items-center justify-between gap-2">
                            <span>Last seen:</span>
                            <span className="text-[var(--mh-text)] num">
                              {formatDateTime(u.lastSeenAt)}
                            </span>
                          </p>
                          <p className="flex items-center justify-between gap-2">
                            <span>Last login:</span>
                            <span className="text-[var(--mh-text)] num">
                              {formatDateTime(u.lastLoginAt)}
                            </span>
                          </p>
                          {u.topScreen && (
                            <p className="flex items-center justify-between gap-2">
                              <span>Top screen:</span>
                              <span className="font-mono text-[var(--mh-text)] truncate max-w-[170px]">
                                {u.topScreen}
                              </span>
                            </p>
                          )}
                          {u.topFeature && (
                            <p className="flex items-center justify-between gap-2">
                              <span>Top feature:</span>
                              <span className="text-[var(--mh-text)] truncate max-w-[170px]">
                                {u.topFeature.replace(/_/g, ' ')}
                              </span>
                            </p>
                          )}
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recent events stream */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <SectionHeader title="Recent activity timeline" className="!mt-0" />
                {(summary?.recentEvents.length ?? 0) > 20 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRecent((p) => !p)}
                    className="btn-tonal !min-h-[38px] !px-3 text-xs"
                  >
                    {showAllRecent ? 'Show top 20' : `Show all (${summary?.recentEvents.length})`}
                  </button>
                )}
              </div>

              {recentEvents.length === 0 ? (
                <GlassCard padding="md">
                  <p className="text-xs font-semibold text-[var(--mh-muted)] text-center py-4">
                    No activity events recorded in the window yet.
                  </p>
                </GlassCard>
              ) : (
                <GlassCard padding="none" className="divide-y divide-[var(--mh-line)]">
                  {recentEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {ev.name}
                          </span>
                          <Pill
                            tone={eventPillTone(ev.type)}
                            className="!text-[10px]"
                          >
                            {ev.type.replace(/_/g, ' ')}
                          </Pill>
                          {ev.feature && (
                            <span className="font-semibold text-[var(--mh-primary)]">
                              {ev.feature.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                          <span className="font-mono">{ev.path}</span>
                          {ev.label ? ` · ${ev.label}` : ''}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--mh-muted)] num shrink-0">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatDateTime(ev.ts)}
                      </span>
                    </div>
                  ))}
                </GlassCard>
              )}
            </section>
          </>
        )}
      </div>
    </M3PullToRefresh>
  );
}
