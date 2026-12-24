import './teachPrint.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  Chip,
  EmptyState,
  GlassCard,
  SaveButton,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { triggerPdfDownload } from '../../lib/download';
import {
  ERROR_DICTIONARY,
  searchErrorDictionary,
  type ErrorCategory,
} from '../../lib/errorDictionary';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { formatGradeLabel, isHeadTeacher } from '../../lib/teachHelpers';

type AuditStatus = 'passed' | 'check' | 'failed';
type OnlineTab = 'teachers' | 'learners';

interface AuditItem {
  id: string;
  title: string;
  detail: string;
  status: AuditStatus;
}

interface PreviousAuditRecord {
  path: string;
  at: number;
  score: number;
  items: AuditItem[];
}

interface OnlineProfileRow {
  id: string;
  name?: string | null;
  username?: string | null;
  role?: string | null;
  trole?: string | null;
  cgrade?: string | null;
  last_seen?: string | number | null;
}

const ONLINE_WINDOW_MS = 2 * 60 * 1000;

function isRpcSignatureMismatch(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code ?? '');
  const msg = String(e.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code ?? '');
  const msg = String(e.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
}

function normalizeStatus(raw: Record<string, unknown>): AuditStatus {
  const statusRaw = String(raw.status ?? raw.severity ?? raw.state ?? '').trim().toLowerCase();
  const isOk =
    raw.ok === true ||
    raw.passed === true ||
    raw.valid === true ||
    statusRaw === 'ok' ||
    statusRaw === 'pass' ||
    statusRaw === 'passed' ||
    statusRaw === 'clean' ||
    statusRaw === 'good';
  if (isOk) return 'passed';

  const isFail =
    raw.ok === false ||
    raw.passed === false ||
    raw.valid === false ||
    statusRaw === 'fail' ||
    statusRaw === 'failed' ||
    statusRaw === 'error' ||
    statusRaw === 'red' ||
    statusRaw === 'mismatch' ||
    statusRaw === 'changed' ||
    statusRaw === 'critical';
  if (isFail) return 'failed';

  return 'check';
}

function computeAuditScore(items: ReadonlyArray<AuditItem>, explicitScore?: unknown): number {
  const num = Number(explicitScore);
  if (Number.isFinite(num) && explicitScore !== undefined && explicitScore !== null && explicitScore !== '') {
    return Math.min(100, Math.max(0, Math.round(num)));
  }
  if (items.length === 0) return 100;
  let points = 0;
  for (const item of items) {
    if (item.status === 'passed') points += 1;
    else if (item.status === 'check') points += 0.5;
  }
  return Math.round((points / items.length) * 100);
}

function normalizeIntegrityData(data: unknown): {
  items: AuditItem[];
  score: number;
  summary: string;
} {
  const rawList: Array<Record<string, unknown>> = [];
  let explicitScore: unknown;
  let summary = '';

  if (Array.isArray(data)) {
    data.forEach((item) => {
      if (item && typeof item === 'object') rawList.push(item as Record<string, unknown>);
    });
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    explicitScore = obj.score;
    summary = String(obj.summary ?? obj.message ?? '');
    const candidate =
      obj.checks ?? obj.items ?? obj.issues ?? obj.results ?? obj.files ?? obj.rows;
    if (Array.isArray(candidate)) {
      candidate.forEach((item) => {
        if (item && typeof item === 'object') rawList.push(item as Record<string, unknown>);
      });
    } else if (candidate && typeof candidate === 'object') {
      Object.entries(candidate as Record<string, unknown>).forEach(([k, v]) => {
        if (v && typeof v === 'object') {
          rawList.push({ key: k, name: k, ...(v as Record<string, unknown>) });
        } else {
          rawList.push({ key: k, name: k, ok: Boolean(v), detail: String(v ?? '') });
        }
      });
    } else if (Object.keys(obj).length > 0 && obj.score === undefined) {
      rawList.push(obj);
    }
  }

  const items: AuditItem[] = rawList.map((item, idx) => {
    const status = normalizeStatus(item);
    const title = String(
      item.title ??
        item.name ??
        item.check ??
        item.key ??
        item.file ??
        item.path ??
        `Check ${idx + 1}`
    ).trim();
    const detail = String(
      item.detail ??
        item.message ??
        item.description ??
        item.note ??
        (status === 'passed'
          ? 'Verified'
          : status === 'failed'
          ? 'Check failed'
          : 'Needs review')
    ).trim();

    return {
      id: String(item.id ?? item.key ?? `chk_${idx}`),
      title,
      detail,
      status,
    };
  });

  return {
    items,
    score: computeAuditScore(items, explicitScore),
    summary,
  };
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw.trim());
    if (Number.isFinite(num) && num > 0) {
      return num > 1e12 ? num : num * 1000;
    }
    const parsed = Date.parse(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function formatDateTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRoleLabel(p: OnlineProfileRow): string {
  if (p.role === 'admin') return 'Head Teacher';
  if (p.role === 'teacher') {
    const base = p.trole === 'class' ? 'Class Teacher' : 'Subject Teacher';
    return p.cgrade ? `${base} · ${formatGradeLabel(p.cgrade)}` : base;
  }
  if (p.role === 'student') {
    return p.cgrade ? `Learner · ${formatGradeLabel(p.cgrade)}` : 'Learner';
  }
  return String(p.role || 'User');
}

function formatLastSeenAgo(seenMs: number | null, nowMs: number): string {
  if (seenMs === null) return 'Never seen';
  const diffMs = Math.max(0, nowMs - seenMs);
  if (diffMs <= ONLINE_WINDOW_MS) return 'Online now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

const STATUS_META: Record<
  AuditStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  passed: {
    label: 'Passed',
    dotClass: 'bg-emerald-600',
    textClass: 'text-[var(--mh-ee)]',
  },
  check: {
    label: 'To check',
    dotClass: 'bg-amber-500',
    textClass: 'text-[var(--mh-ae)]',
  },
  failed: {
    label: 'Failed',
    dotClass: 'bg-rose-600',
    textClass: 'text-[var(--mh-be)]',
  },
};

export function TeachSystemAuditScreen() {
  const { profile, isPlatformAdmin, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const allowed = isHeadTeacher(profile) || isPlatformAdmin;

  const { docs: schoolDocs } = useDocs('school');
  const {
    docs: auditDocs,
    loading: loadingHistory,
    refetch: refetchHistory,
  } = useDocs('audit');
  const brand = useSchoolBrandSettings(schoolDocs);

  // Live integrity_report state
  const [items, setItems] = useState<AuditItem[]>([]);
  const [score, setScore] = useState<number>(100);
  const [summaryText, setSummaryText] = useState<string>('');
  const [lastRunAt, setLastRunAt] = useState<number | null>(null);
  const [loadingReport, setLoadingReport] = useState<boolean>(true);
  const [runningAudit, setRunningAudit] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Previous audits expanded ID
  const [expandedAuditPath, setExpandedAuditPath] = useState<string | null>(null);

  // Who is online state
  const [onlineTab, setOnlineTab] = useState<OnlineTab>('teachers');
  const [onlineProfiles, setOnlineProfiles] = useState<OnlineProfileRow[]>([]);
  const [loadingOnline, setLoadingOnline] = useState<boolean>(true);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineNowMs, setOnlineNowMs] = useState<number>(() => Date.now());
  const [lastSeenMissing, setLastSeenMissing] = useState<boolean>(false);

  // Admin Error Code Dictionary state
  const [dictQuery, setDictQuery] = useState<string>('');
  const [dictCategory, setDictCategory] = useState<ErrorCategory | 'all'>('all');
  const [expandedCode, setExpandedCode] = useState<string | null>('PT403');

  const runIntegrityRpc = useCallback(async () => {
    let res = await supabase.rpc('integrity_report');
    if (res.error && isRpcSignatureMismatch(res.error) && activeSchoolId) {
      res = await supabase.rpc('integrity_report', { p_school: activeSchoolId });
    }
    if (res.error) throw res.error;
    return normalizeIntegrityData(res.data);
  }, [activeSchoolId]);

  const loadInitialReport = useCallback(async () => {
    if (!allowed || !activeSchoolId) {
      setItems([]);
      setLoadingReport(false);
      return;
    }
    setLoadingReport(true);
    try {
      const parsed = await runIntegrityRpc();
      setItems(parsed.items);
      setScore(parsed.score);
      setSummaryText(parsed.summary);
      setLastRunAt(Date.now());
      setReportError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setReportError(formatServerError(err));
    } finally {
      setLoadingReport(false);
    }
  }, [allowed, activeSchoolId, runIntegrityRpc]);

  const handleRunAudit = async () => {
    if (!allowed || !activeSchoolId) return;
    setRunningAudit(true);
    try {
      const parsed = await runIntegrityRpc();
      const now = Date.now();
      setItems(parsed.items);
      setScore(parsed.score);
      setSummaryText(parsed.summary);
      setLastRunAt(now);
      setReportError(null);

      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().slice(0, 12)
          : `${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      await saveDoc(`audit/aud_${uid}`, {
        at: now,
        score: parsed.score,
        items: parsed.items,
      });

      await refetchHistory();
      showSuccess(`Audit completed (score ${parsed.score}%).`);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      showError(err);
    } finally {
      setRunningAudit(false);
    }
  };

  const loadOnlineProfiles = useCallback(async () => {
    if (!allowed || !activeSchoolId) {
      setOnlineProfiles([]);
      setLoadingOnline(false);
      return;
    }
    setLoadingOnline(true);
    try {
      let rows: OnlineProfileRow[];
      let hasLastSeen = true;
      try {
        rows = await fetchAllRows<OnlineProfileRow>((from, to) =>
          supabase
            .from('profiles')
            .select('id, name, username, role, trole, cgrade, last_seen')
            .eq('school_id', activeSchoolId)
            .range(from, to)
        );
      } catch (err) {
        if (!isMissingColumnError(err)) throw err;
        hasLastSeen = false;
        rows = await fetchAllRows<OnlineProfileRow>((from, to) =>
          supabase
            .from('profiles')
            .select('id, name, username, role, trole, cgrade')
            .eq('school_id', activeSchoolId)
            .range(from, to)
        );
      }
      setLastSeenMissing(!hasLastSeen);
      setOnlineProfiles(rows);
      setOnlineNowMs(Date.now());
      setOnlineError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setOnlineError(formatServerError(err));
    } finally {
      setLoadingOnline(false);
    }
  }, [allowed, activeSchoolId]);

  useEffect(() => {
    void loadInitialReport();
  }, [loadInitialReport]);

  useEffect(() => {
    void loadOnlineProfiles();
  }, [loadOnlineProfiles]);

  const counts = useMemo(() => {
    let passed = 0;
    let check = 0;
    let failed = 0;
    for (const item of items) {
      if (item.status === 'passed') passed += 1;
      else if (item.status === 'failed') failed += 1;
      else check += 1;
    }
    return { passed, check, failed };
  }, [items]);

  const previousAudits = useMemo<PreviousAuditRecord[]>(() => {
    return auditDocs
      .map((doc) => {
        const b = doc.body ?? {};
        const at = Number(b.at ?? 0) || (doc.updated_at ? Date.parse(doc.updated_at) : 0) || 0;
        const rawItems = Array.isArray(b.items) ? b.items : [];
        const parsedItems: AuditItem[] = rawItems
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x, idx) => ({
            id: String(x.id ?? `item_${idx}`),
            title: String(x.title ?? `Check ${idx + 1}`),
            detail: String(x.detail ?? ''),
            status:
              x.status === 'passed' || x.status === 'failed' || x.status === 'check'
                ? x.status
                : normalizeStatus(x),
          }));
        const docScore = computeAuditScore(parsedItems, b.score);
        return {
          path: doc.path,
          at,
          score: docScore,
          items: parsedItems,
        };
      })
      .sort((a, b) => b.at - a.at);
  }, [auditDocs]);

  const { teacherUsers, learnerUsers } = useMemo(() => {
    const isOnline = (seenMs: number | null) =>
      seenMs !== null &&
      onlineNowMs - seenMs <= ONLINE_WINDOW_MS &&
      seenMs <= onlineNowMs + 60_000;

    const enrich = (p: OnlineProfileRow) => {
      const seenMs = parseTimestampMs(p.last_seen);
      return {
        ...p,
        displayName: String(p.name || p.username || 'User').trim(),
        roleLabel: formatRoleLabel(p),
        seenMs,
        online: isOnline(seenMs),
      };
    };

    const sortList = <T extends ReturnType<typeof enrich>>(list: T[]) =>
      list.sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        if ((a.seenMs ?? 0) !== (b.seenMs ?? 0)) return (b.seenMs ?? 0) - (a.seenMs ?? 0);
        return a.displayName.localeCompare(b.displayName);
      });

    const teachersList = sortList(
      onlineProfiles
        .filter((p) => p.role === 'teacher' || p.role === 'admin')
        .map(enrich)
    );
    const learnersList = sortList(
      onlineProfiles.filter((p) => p.role === 'student').map(enrich)
    );

    return { teacherUsers: teachersList, learnerUsers: learnersList };
  }, [onlineProfiles, onlineNowMs]);

  const activeOnlineList = onlineTab === 'teachers' ? teacherUsers : learnerUsers;
  const teachersOnlineCount = teacherUsers.filter((u) => u.online).length;
  const learnersOnlineCount = learnerUsers.filter((u) => u.online).length;

  const filteredErrorCodes = useMemo(
    () => searchErrorDictionary(dictQuery, dictCategory),
    [dictQuery, dictCategory]
  );

  if (!allowed) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Administrator access only"
        description="System audit checks are available to the head teacher and platform administrators."
      />
    );
  }

  if (!activeSchoolId) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Select a school first"
        description="Choose an active school from the selector above to run a system audit and view online users."
      />
    );
  }

  // Health Score Ring SVG math
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference * (1 - score / 100);
  const ringStroke =
    score >= 80 ? '#16a34a' : score >= 50 ? '#d97706' : '#dc2626';
  const healthLabel =
    score >= 80 ? 'Healthy' : score >= 50 ? 'Needs review' : 'Attention required';

  return (
    <>
      <M3PullToRefresh
        onRefresh={async () => {
          await Promise.all([loadInitialReport(), refetchHistory(), loadOnlineProfiles()]);
        }}
      >
        <div className="space-y-5 no-print">
          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <SaveButton
              saving={runningAudit}
              disabled={loadingReport}
              idleLabel="Run audit"
              savingLabel="Running audit..."
              onClick={() => void handleRunAudit()}
              icon={<Play className="h-4 w-4" aria-hidden="true" />}
            />

            <button
              type="button"
              disabled={loadingReport}
              onClick={() => triggerPdfDownload(() => window.print())}
              className="btn-tonal !px-4 text-sm"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Download report (PDF)</span>
            </button>
          </div>

          {reportError && (
            <QueryErrorBanner
              error={reportError}
              title="Could not run integrity report"
              onRetry={() => void loadInitialReport()}
            />
          )}

          {/* Health Score Ring + Passed / To check / Failed Counters */}
          {loadingReport ? (
            <Skeleton variant="listRow" count={4} />
          ) : (
            <>
              <GlassCard
                padding="md"
                className="sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-5"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <svg
                    viewBox="0 0 120 120"
                    className="h-24 w-24 sm:h-28 sm:w-28 shrink-0"
                    role="img"
                    aria-label={`System health score ${score}%`}
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="10"
                      className="text-[var(--mh-line)]"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke={ringStroke}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeOffset}
                      transform="rotate(-90 60 60)"
                    />
                    <text
                      x="60"
                      y="60"
                      textAnchor="middle"
                      dominantBaseline="central"
                      style={{ fontFamily: 'var(--font-head)' }}
                      className="fill-[var(--mh-navy)] dark:fill-[var(--mh-text)] text-[22px] font-extrabold num"
                    >
                      {score}%
                    </text>
                  </svg>

                  <div className="min-w-0 space-y-1">
                    <p className="mh-label">System health score</p>
                    <h3
                      style={{ fontFamily: 'var(--font-head)' }}
                      className="text-lg font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate"
                    >
                      {healthLabel}
                    </h3>
                    {summaryText && (
                      <p className="text-xs text-[var(--mh-muted)] break-words">
                        {summaryText}
                      </p>
                    )}
                    {lastRunAt && (
                      <p className="text-xs text-[var(--mh-muted)] num">
                        Checked {formatDateTime(lastRunAt)}
                      </p>
                    )}
                  </div>
                </div>

                <StatGrid className="w-full flex-1">
                  <StatTile icon={CheckCircle2} label="Passed" value={counts.passed} />
                  <StatTile icon={AlertTriangle} label="To check" value={counts.check} />
                  <StatTile icon={ShieldAlert} label="Failed" value={counts.failed} />
                </StatGrid>
              </GlassCard>

            {/* Checks from integrity_report */}
            <section className="space-y-3">
              <h3
                style={{ fontFamily: 'var(--font-head)' }}
                className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                Integrity checks ({items.length})
              </h3>
              {items.length === 0 ? (
                <GlassCard padding="md" className="p-5 text-xs text-[var(--mh-muted)]">
                  No integrity checks returned by the server. Click &quot;Run audit&quot; to
                  record a fresh check.
                </GlassCard>
              ) : (
                <GlassCard padding="none" className="divide-y divide-[var(--mh-line)]">
                  {items.map((item) => {
                    const meta = STATUS_META[item.status];
                    return (
                      <div
                        key={item.id}
                        className="px-4 py-3.5 min-h-[56px] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span
                            className={`h-2.5 w-2.5 rounded-full shrink-0 mt-1.5 ${meta.dotClass}`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {item.title}
                            </p>
                            <p className="text-xs text-[var(--mh-muted)] break-words">
                              {item.detail}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-xs font-bold shrink-0 sm:pl-4 ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                    );
                  })}
                </GlassCard>
              )}
            </section>
          </>
        )}

        {/* Two-column lower section: Previous audits + Read-only Who is online */}
        <div className="grid gap-5 lg:grid-cols-2 items-start">
          {/* Previous Audits */}
          <GlassCard as="section" padding="md" className="min-w-0 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <h3
                  style={{ fontFamily: 'var(--font-head)' }}
                  className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  Previous audits ({previousAudits.length})
                </h3>
              </div>
            </div>

            {loadingHistory ? (
              <Skeleton variant="listRow" count={3} />
            ) : previousAudits.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)] py-4">
                No audit snapshots saved yet. Click &quot;Run audit&quot; above to save an
                audit record.
              </p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] border-t border-[var(--mh-line)]">
                {previousAudits.map((run) => {
                  const isExpanded = expandedAuditPath === run.path;
                  const pCount = run.items.filter((i) => i.status === 'passed').length;
                  const cCount = run.items.filter((i) => i.status === 'check').length;
                  const fCount = run.items.filter((i) => i.status === 'failed').length;

                  return (
                    <div key={run.path} className="py-1.5 space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAuditPath(isExpanded ? null : run.path)
                        }
                        className="w-full min-h-[56px] flex items-center justify-between gap-3 text-left py-2 rounded-[14px] px-2 active:bg-[var(--mh-line)] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--mh-text)] num">
                            {formatDateTime(run.at)}
                          </p>
                          <p className="text-xs text-[var(--mh-muted)] num">
                            {pCount} passed · {cCount} to check · {fCount} failed
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {run.score}%
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-[var(--mh-muted)]" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-[var(--mh-muted)]" aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {isExpanded && run.items.length > 0 && (
                        <div className="ml-2 pl-3 border-l border-[var(--mh-line)] space-y-1.5 pb-2">
                          {run.items.map((it) => {
                            const meta = STATUS_META[it.status];
                            return (
                              <div
                                key={it.id}
                                className="flex items-start justify-between gap-2 text-xs"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`}
                                    aria-hidden="true"
                                  />
                                  <span className="text-[var(--mh-text)] truncate">
                                    {it.title}
                                  </span>
                                </span>
                                <span className={`font-bold shrink-0 ${meta.textClass}`}>
                                  {meta.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>

          {/* Read-only "Who is online" Card */}
          <GlassCard as="section" padding="md" className="min-w-0 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <div>
                  <h3
                    style={{ fontFamily: 'var(--font-head)' }}
                    className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  >
                    Who is online
                  </h3>
                  <p className="text-xs text-[var(--mh-muted)]">
                    Active within the last 2 minutes
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={loadingOnline}
                onClick={() => void loadOnlineProfiles()}
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{loadingOnline ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>

            {/* Teachers / Learners Tabs */}
            <div className="flex flex-wrap gap-2">
              <Chip
                selected={onlineTab === 'teachers'}
                onClick={() => setOnlineTab('teachers')}
                count={`${teachersOnlineCount}/${teacherUsers.length}`}
              >
                Teachers
              </Chip>
              <Chip
                selected={onlineTab === 'learners'}
                onClick={() => setOnlineTab('learners')}
                count={`${learnersOnlineCount}/${learnerUsers.length}`}
              >
                Learners
              </Chip>
            </div>

            {onlineError && (
              <QueryErrorBanner
                error={onlineError}
                title="Could not load user activity"
                onRetry={() => void loadOnlineProfiles()}
              />
            )}

            {lastSeenMissing && (
              <p className="text-xs text-[var(--mh-ae)] bg-[var(--mh-ae-bg)] rounded-[14px] px-3.5 py-2.5 font-semibold">
                Presence timestamp column (last_seen) is not available on profiles yet.
              </p>
            )}

            {loadingOnline ? (
              <Skeleton variant="listRow" count={3} />
            ) : activeOnlineList.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)] py-4 text-center">
                No {onlineTab} found for this school.
              </p>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-[var(--mh-line)]">
                {activeOnlineList.map((u) => (
                  <div
                    key={u.id}
                    className="py-2.5 min-h-[56px] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {u.displayName}
                      </p>
                      <p className="text-xs text-[var(--mh-muted)] truncate">
                        {u.roleLabel}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 text-xs">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          u.online ? 'bg-emerald-500' : 'bg-[var(--mh-muted)] opacity-50'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`font-bold num ${
                          u.online
                            ? 'text-[var(--mh-ee)]'
                            : 'text-[var(--mh-muted)]'
                        }`}
                      >
                        {u.online ? 'Online' : formatLastSeenAgo(u.seenMs, onlineNowMs)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>

        {/* Admin Error Code Dictionary */}
        <GlassCard as="section" padding="md" className="min-w-0 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
              <div>
                <h3
                  style={{ fontFamily: 'var(--font-head)' }}
                  className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  Error Code Dictionary ({filteredErrorCodes.length}/{ERROR_DICTIONARY.length})
                </h3>
                <p className="text-xs text-[var(--mh-muted)]">
                  Look up system codes such as PT403, 42501, or PGRST301 to see cause and fix.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="h-4 w-4 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={dictQuery}
                onChange={(e) => setDictQuery(e.target.value)}
                placeholder="Search code (e.g. PT403, 42501, 23505) or keyword..."
                aria-label="Search error code dictionary"
                className="w-full !pl-9 !min-h-[42px] text-xs sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'permissions', label: 'Permissions' },
                  { id: 'database', label: 'Database' },
                  { id: 'auth', label: 'Auth' },
                  { id: 'network', label: 'Network' },
                  { id: 'http', label: 'HTTP' },
                ] as Array<{ id: ErrorCategory | 'all'; label: string }>
              ).map((cat) => (
                <Chip
                  key={cat.id}
                  selected={dictCategory === cat.id}
                  onClick={() => setDictCategory(cat.id)}
                >
                  {cat.label}
                </Chip>
              ))}
            </div>
          </div>

          {filteredErrorCodes.length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)] py-4 text-center">
              No error codes match &quot;{dictQuery}&quot;.
            </p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)] border-t border-[var(--mh-line)]">
              {filteredErrorCodes.map((entry) => {
                const isOpen = expandedCode === entry.code;
                const badgeClass =
                  entry.severity === 'critical'
                    ? 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                    : entry.severity === 'warning'
                    ? 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
                    : 'bg-[var(--mh-me-bg)] text-[var(--mh-primary)]';

                return (
                  <div key={entry.code} className="py-1">
                    <button
                      type="button"
                      onClick={() => setExpandedCode(isOpen ? null : entry.code)}
                      className="w-full min-h-[52px] flex items-center justify-between gap-3 text-left py-2 px-2 rounded-[12px] hover:bg-[var(--mh-bg)]/60 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-extrabold num shrink-0 ${badgeClass}`}
                        >
                          {entry.code}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                            {entry.title}
                          </p>
                          <p className="text-[11px] text-[var(--mh-muted)] capitalize">
                            {entry.category} · {entry.severity}
                          </p>
                        </div>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="mx-2 mb-3 rounded-[14px] bg-[var(--mh-bg)]/70 border border-[var(--mh-line)] p-3.5 space-y-2 text-xs">
                        <p className="text-[var(--mh-text)] leading-relaxed">
                          <span className="font-bold">Meaning: </span>
                          {entry.meaning}
                        </p>
                        <p className="text-[var(--mh-text)] leading-relaxed">
                          <span className="font-bold">Likely cause: </span>
                          {entry.likelyCause}
                        </p>
                        <p className="text-[var(--mh-ee)] leading-relaxed font-semibold">
                          <span>Recommended admin action: </span>
                          {entry.adminAction}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
        </div>
      </M3PullToRefresh>

      {/* Printable System Audit PDF Report */}
      <div className="hidden print-only">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />
        <div className="print-page-body">
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle="System Integrity Audit Report"
            subtitle={
              lastRunAt ? `Run ${formatDateTime(lastRunAt)}` : 'Live System Audit'
            }
          />

          <div className="grid grid-cols-4 gap-3 mb-4 text-xs">
            <div className="border border-slate-300 rounded px-3 py-2">
              <div className="text-[10px] text-slate-500">Health score</div>
              <div className="text-base font-bold font-mono">{score}%</div>
            </div>
            <div className="border border-slate-300 rounded px-3 py-2">
              <div className="text-[10px] text-slate-500">Passed</div>
              <div className="text-base font-bold font-mono text-emerald-800">
                {counts.passed}
              </div>
            </div>
            <div className="border border-slate-300 rounded px-3 py-2">
              <div className="text-[10px] text-slate-500">To check</div>
              <div className="text-base font-bold font-mono text-amber-800">
                {counts.check}
              </div>
            </div>
            <div className="border border-slate-300 rounded px-3 py-2">
              <div className="text-[10px] text-slate-500">Failed</div>
              <div className="text-base font-bold font-mono text-rose-800">
                {counts.failed}
              </div>
            </div>
          </div>

          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2.5 py-1.5 text-left w-28">
                  Status
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">
                  Check
                </th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="border border-slate-300 px-2.5 py-2 text-center text-slate-500"
                  >
                    No checks returned.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                      {STATUS_META[item.status].label}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
                      {item.title}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5">
                      {item.detail}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <SchoolPrintFooter brand={brand} note={`System Audit · Health ${score}%`} />
      </div>
    </>
  );
}
