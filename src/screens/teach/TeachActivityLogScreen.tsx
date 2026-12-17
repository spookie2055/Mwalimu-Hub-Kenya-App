import './teachPrint.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  LogIn,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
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
  ConfirmSheet,
  EmptyState,
  GlassCard,
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
  type PillTone,
} from '../../components/ui';
import { triggerPdfDownload } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { supabase } from '../../lib/supabase';
import { isHeadTeacher } from '../../lib/teachHelpers';

type FlagLevel = 'red' | 'orange' | 'yellow' | 'info';
type ActivityTab = 'audit' | 'integrity' | 'logins';

interface NormalizedAuditRow {
  id: string;
  flag: FlagLevel;
  action: string;
  actor: string;
  target: string;
  detail: string;
  timestamp: string;
  raw: Record<string, unknown>;
}

interface IntegrityCheckItem {
  id: string;
  key?: string;
  title: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  expected?: string;
  actual?: string;
}

interface LoginHistoryItem {
  id: string;
  username: string;
  name: string;
  role: string;
  ok: boolean;
  statusLabel: string;
  ip: string;
  detail: string;
  timestamp: string;
}

const AUDIT_PAGE_SIZE = 50;
const LOGIN_PAGE_STEP = 50;

const FLAG_STYLES: Record<
  FlagLevel,
  { label: string; tone: PillTone; dot: string }
> = {
  red: {
    label: 'Red',
    tone: 'be',
    dot: 'bg-[var(--mh-be)]',
  },
  orange: {
    label: 'Orange',
    tone: 'ae',
    dot: 'bg-[var(--mh-ae)]',
  },
  yellow: {
    label: 'Yellow',
    tone: 'ae',
    dot: 'bg-[var(--mh-ae)]',
  },
  info: {
    label: 'Info',
    tone: 'me',
    dot: 'bg-[var(--mh-primary)]',
  },
};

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

function isRpcSignatureMismatch(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code ?? '');
  const msg = String(e.message ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('function') && msg.includes('does not exist')
  );
}

function resolveFlagLevel(row: Record<string, unknown>): FlagLevel {
  const explicit = String(
    row.flag ?? row.severity ?? row.level ?? row.risk ?? ''
  )
    .trim()
    .toLowerCase();

  if (
    explicit === 'red' ||
    explicit === 'critical' ||
    explicit === 'high' ||
    explicit === 'danger' ||
    explicit === 'error' ||
    explicit === 'alert'
  ) {
    return 'red';
  }
  if (explicit === 'orange' || explicit === 'elevated') {
    return 'orange';
  }
  if (explicit === 'yellow' || explicit === 'warn' || explicit === 'warning' || explicit === 'medium') {
    return 'yellow';
  }
  if (explicit === 'info' || explicit === 'low' || explicit === 'normal' || explicit === 'ok') {
    return 'info';
  }

  const actionText = String(
    row.action ?? row.event ?? row.op ?? row.type ?? row.message ?? ''
  ).toLowerCase();

  if (
    /(delete|remove|clear|wipe|fail|denied|tamper|breach|unauthoriz|integrity_fail|blocked)/.test(
      actionText
    )
  ) {
    return 'red';
  }
  if (
    /(reopen|reset|restore|password|promote|undo|role|pwreq|security|export|backup)/.test(
      actionText
    )
  ) {
    return 'orange';
  }
  if (/(edit|update|archive|modify|setting|change|suspend)/.test(actionText)) {
    return 'yellow';
  }
  return 'info';
}

function formatDetailPayload(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .slice(0, 6)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
    return entries.join(' · ');
  }
  return String(raw);
}

function normalizeAuditRow(row: Record<string, unknown>, idx: number): NormalizedAuditRow {
  const action = String(
    row.action ?? row.event ?? row.op ?? row.type ?? row.summary ?? 'Activity event'
  ).trim();
  const actor = String(
    row.actor_name ??
      row.actor ??
      row.by_name ??
      row.byName ??
      row.username ??
      row.user_name ??
      row.by ??
      row.user_id ??
      'System'
  ).trim();
  const target = String(
    row.target ?? row.path ?? row.resource ?? row.entity ?? row.table_name ?? ''
  ).trim();
  const detail =
    formatDetailPayload(row.detail ?? row.details ?? row.meta ?? row.note ?? row.message) ||
    '';
  const tsRaw = row.created_at ?? row.ts ?? row.at ?? row.timestamp;
  const timestamp = tsRaw ? String(tsRaw) : '';

  return {
    id: String(row.id ?? `${idx}-${action}-${timestamp}`),
    flag: resolveFlagLevel(row),
    action,
    actor,
    target,
    detail,
    timestamp,
    raw: row,
  };
}

function normalizeIntegrityReport(data: unknown): {
  checks: IntegrityCheckItem[];
  summaryText: string;
} {
  const rawList: Array<Record<string, unknown>> = [];

  if (Array.isArray(data)) {
    data.forEach((item) => {
      if (item && typeof item === 'object') rawList.push(item as Record<string, unknown>);
    });
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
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
    } else if (Object.keys(obj).length > 0) {
      rawList.push(obj);
    }
  }

  const checks: IntegrityCheckItem[] = rawList.map((item, idx) => {
    const statusRaw = String(item.status ?? item.severity ?? item.state ?? '').toLowerCase();
    const okBool =
      item.ok === true ||
      item.passed === true ||
      item.valid === true ||
      statusRaw === 'ok' ||
      statusRaw === 'pass' ||
      statusRaw === 'passed' ||
      statusRaw === 'clean' ||
      statusRaw === 'good';
    const failBool =
      item.ok === false ||
      item.passed === false ||
      item.valid === false ||
      statusRaw === 'fail' ||
      statusRaw === 'failed' ||
      statusRaw === 'error' ||
      statusRaw === 'red' ||
      statusRaw === 'mismatch' ||
      statusRaw === 'changed';

    const status: 'pass' | 'warn' | 'fail' = okBool
      ? 'pass'
      : failBool
      ? 'fail'
      : 'warn';

    const title = String(
      item.title ?? item.name ?? item.check ?? item.key ?? item.file ?? item.path ?? `Check ${idx + 1}`
    );
    const detail = String(
      item.detail ?? item.message ?? item.description ?? item.note ?? (status === 'pass' ? 'Verified' : 'Difference detected')
    );

    return {
      id: String(item.id ?? item.key ?? `chk-${idx}`),
      key: item.key ? String(item.key) : item.id ? String(item.id) : undefined,
      title,
      status,
      detail,
      expected: item.expected !== undefined ? String(item.expected) : undefined,
      actual: item.actual !== undefined ? String(item.actual) : undefined,
    };
  });

  const summaryText =
    data && typeof data === 'object' && !Array.isArray(data)
      ? String((data as Record<string, unknown>).summary ?? (data as Record<string, unknown>).message ?? '')
      : '';

  return { checks, summaryText };
}

function normalizeLoginHistory(data: unknown): LoginHistoryItem[] {
  const arr = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
    ? (data as Record<string, unknown>).rows ??
      (data as Record<string, unknown>).items ??
      (data as Record<string, unknown>).history ??
      (data as Record<string, unknown>).data
    : [];

  if (!Array.isArray(arr)) return [];

  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const ok =
        item.ok !== false &&
        item.success !== false &&
        String(item.status ?? '').toLowerCase() !== 'failed' &&
        String(item.status ?? '').toLowerCase() !== 'error';

      return {
        id: String(item.id ?? `${idx}-${item.created_at ?? item.ts ?? ''}`),
        username: String(item.username ?? item.user ?? item.email ?? 'Unknown'),
        name: String(item.name ?? item.user_name ?? ''),
        role: String(item.role ?? ''),
        ok,
        statusLabel: String(item.status ?? (ok ? 'Signed in' : 'Failed')),
        ip: String(item.ip ?? item.ip_address ?? ''),
        detail: String(item.user_agent ?? item.device ?? item.reason ?? item.detail ?? ''),
        timestamp: String(item.created_at ?? item.ts ?? item.at ?? item.login_at ?? ''),
      };
    });
}

function formatDateTime(raw: string): string {
  if (!raw) return '—';
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  return new Date(ms).toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TeachActivityLogScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: schoolDocs } = useDocs('school');
  const brand = useSchoolBrandSettings(schoolDocs);
  const headTeacher = isHeadTeacher(profile);

  const [activeTab, setActiveTab] = useState<ActivityTab>('audit');

  // Audit feed state
  const [auditRows, setAuditRows] = useState<NormalizedAuditRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [loadingMoreAudit, setLoadingMoreAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [hasMoreAudit, setHasMoreAudit] = useState(false);
  const [flagFilter, setFlagFilter] = useState<'all' | FlagLevel>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const auditSchemaRef = useRef<{ schoolCol: 'school' | 'school_id' | null; orderCol: 'created_at' | 'ts' | null }>({
    schoolCol: 'school',
    orderCol: 'created_at',
  });

  // Integrity report state
  const [integrityChecks, setIntegrityChecks] = useState<IntegrityCheckItem[]>([]);
  const [integritySummary, setIntegritySummary] = useState('');
  const [loadingIntegrity, setLoadingIntegrity] = useState(true);
  const [integrityError, setIntegrityError] = useState<string | null>(null);
  const [confirmAcceptAll, setConfirmAcceptAll] = useState(false);
  const [acceptingKey, setAcceptingKey] = useState<string | null>(null);

  // Sign-ins state
  const [loginItems, setLoginItems] = useState<LoginHistoryItem[]>([]);
  const [loadingLogins, setLoadingLogins] = useState(true);
  const [loginsError, setLoginsError] = useState<string | null>(null);
  const [loginVisibleCount, setLoginVisibleCount] = useState(LOGIN_PAGE_STEP);

  const fetchAuditPage = useCallback(
    async (offset: number, append: boolean) => {
      if (!headTeacher || !activeSchoolId) {
        setAuditRows([]);
        setHasMoreAudit(false);
        setLoadingAudit(false);
        return;
      }

      if (append) setLoadingMoreAudit(true);
      else setLoadingAudit(true);

      const schoolOptions: Array<'school' | 'school_id' | null> = [
        auditSchemaRef.current.schoolCol as 'school' | 'school_id' | null,
        'school',
        'school_id',
        null,
      ];
      const schoolCandidates = schoolOptions.filter((v, idx, arr) => arr.indexOf(v) === idx);

      const orderOptions: Array<'created_at' | 'ts' | null> = [
        auditSchemaRef.current.orderCol as 'created_at' | 'ts' | null,
        'created_at',
        'ts',
        null,
      ];
      const orderCandidates = orderOptions.filter((v, idx, arr) => arr.indexOf(v) === idx);

      try {
        let fetched: Record<string, unknown>[] | null = null;
        let lastErr: unknown = null;

        outer: for (const sCol of schoolCandidates) {
          for (const oCol of orderCandidates) {
            let query = supabase.from('audit').select('*');
            if (sCol) query = query.eq(sCol, activeSchoolId);
            if (oCol) query = query.order(oCol, { ascending: false });
            const { data, error } = await query.range(offset, offset + AUDIT_PAGE_SIZE - 1);

            if (!error) {
              auditSchemaRef.current = { schoolCol: sCol, orderCol: oCol };
              fetched = (data ?? []) as Record<string, unknown>[];
              break outer;
            }
            lastErr = error;
            if (!isMissingColumnError(error)) {
              throw error;
            }
          }
        }

        if (fetched === null) {
          throw lastErr ?? new Error('Unable to read audit table.');
        }

        const normalized = fetched.map((r, i) => normalizeAuditRow(r, offset + i));
        setHasMoreAudit(fetched.length === AUDIT_PAGE_SIZE);
        setAuditRows((prev) => (append ? [...prev, ...normalized] : normalized));
        setAuditError(null);
      } catch (err) {
        if (isSessionExpiredError(err)) {
          notifySessionExpired();
          return;
        }
        setAuditError(formatServerError(err));
      } finally {
        setLoadingAudit(false);
        setLoadingMoreAudit(false);
      }
    },
    [headTeacher, activeSchoolId]
  );

  const loadIntegrityReport = useCallback(async () => {
    if (!headTeacher || !activeSchoolId) {
      setIntegrityChecks([]);
      setLoadingIntegrity(false);
      return;
    }

    setLoadingIntegrity(true);
    try {
      let res = await supabase.rpc('integrity_report');
      if (res.error && isRpcSignatureMismatch(res.error)) {
        res = await supabase.rpc('integrity_report', { p_school: activeSchoolId });
      }
      if (res.error) throw res.error;

      const parsed = normalizeIntegrityReport(res.data);
      setIntegrityChecks(parsed.checks);
      setIntegritySummary(parsed.summaryText);
      setIntegrityError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setIntegrityError(formatServerError(err));
    } finally {
      setLoadingIntegrity(false);
    }
  }, [headTeacher, activeSchoolId]);

  const loadLoginHistory = useCallback(async () => {
    if (!headTeacher || !activeSchoolId) {
      setLoginItems([]);
      setLoadingLogins(false);
      return;
    }

    setLoadingLogins(true);
    try {
      let res = await supabase.rpc('login_history');
      if (res.error && isRpcSignatureMismatch(res.error)) {
        res = await supabase.rpc('login_history', { p_school: activeSchoolId });
      }
      if (res.error && isRpcSignatureMismatch(res.error)) {
        res = await supabase.rpc('login_history', { p_limit: 200 });
      }
      if (res.error) throw res.error;

      setLoginItems(normalizeLoginHistory(res.data));
      setLoginVisibleCount(LOGIN_PAGE_STEP);
      setLoginsError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setLoginsError(formatServerError(err));
    } finally {
      setLoadingLogins(false);
    }
  }, [headTeacher, activeSchoolId]);

  const refreshAll = useCallback(() => {
    void fetchAuditPage(0, false);
    void loadIntegrityReport();
    void loadLoginHistory();
  }, [fetchAuditPage, loadIntegrityReport, loadLoginHistory]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleIntegrityAccept = async (itemKey?: string) => {
    const busyId = itemKey ?? '__ALL__';
    setAcceptingKey(busyId);
    try {
      let res = itemKey
        ? await supabase.rpc('integrity_accept', { p_key: itemKey })
        : await supabase.rpc('integrity_accept');

      if (res.error && isRpcSignatureMismatch(res.error)) {
        res = itemKey
          ? await supabase.rpc('integrity_accept', { p_id: itemKey })
          : await supabase.rpc('integrity_accept', { p_school: activeSchoolId });
      }
      if (res.error && itemKey && isRpcSignatureMismatch(res.error)) {
        res = await supabase.rpc('integrity_accept');
      }
      if (res.error) throw res.error;

      setConfirmAcceptAll(false);
      showSuccess('Security baseline accepted as known good.');
      await Promise.all([loadIntegrityReport(), fetchAuditPage(0, false)]);
    } catch (err) {
      showError(err);
    } finally {
      setAcceptingKey(null);
    }
  };

  const flagCounts = useMemo(() => {
    const counts: Record<'all' | FlagLevel, number> = {
      all: auditRows.length,
      red: 0,
      orange: 0,
      yellow: 0,
      info: 0,
    };
    for (const r of auditRows) {
      counts[r.flag] += 1;
    }
    return counts;
  }, [auditRows]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditRows.filter((row) => {
      if (flagFilter !== 'all' && row.flag !== flagFilter) return false;
      if (!q) return true;
      return (
        row.action.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.target.toLowerCase().includes(q) ||
        row.detail.toLowerCase().includes(q)
      );
    });
  }, [auditRows, flagFilter, auditSearch]);

  const integrityAlertCount = useMemo(
    () => integrityChecks.filter((c) => c.status !== 'pass').length,
    [integrityChecks]
  );

  if (!headTeacher) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Head teacher access only"
        description="Activity logs, security checks, and sign-in history are restricted to the school administrator."
      />
    );
  }

  const refreshing = loadingAudit || loadingIntegrity || loadingLogins;
  const visibleLogins = loginItems.slice(0, loginVisibleCount);

  return (
    <div className="space-y-5">
      <div className="no-print">
        <M3PullToRefresh onRefresh={refreshAll}>
          <div className="space-y-4">
            {/* Section Tabs & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full pb-0.5">
                <Chip
                  selected={activeTab === 'audit'}
                  onClick={() => setActiveTab('audit')}
                  count={auditRows.length}
                >
                  Audit feed
                </Chip>

                <Chip
                  selected={activeTab === 'integrity'}
                  onClick={() => setActiveTab('integrity')}
                  count={integrityAlertCount > 0 ? integrityAlertCount : undefined}
                >
                  Security checks
                </Chip>

                <Chip
                  selected={activeTab === 'logins'}
                  onClick={() => setActiveTab('logins')}
                  count={loginItems.length}
                >
                  Sign-ins
                </Chip>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={refreshAll}
                  disabled={refreshing}
                  className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => triggerPdfDownload(() => window.print())}
                  className="btn-primary !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Save as PDF</span>
                </button>
              </div>
            </div>

            {/* Summary Row */}
            <StatGrid>
              <StatTile
                icon={Activity}
                label="Audit events"
                value={auditRows.length}
              />
              <StatTile
                icon={ShieldCheck}
                label="Security checks"
                value={integrityChecks.length}
                delta={integrityAlertCount > 0 ? `${integrityAlertCount} flagged` : 'Verified'}
                deltaTone={integrityAlertCount > 0 ? 'be' : 'ee'}
                gradientClass="bg-gradient-to-b from-[#178b5c] to-[#0b6e47]"
              />
              <StatTile
                icon={LogIn}
                label="Sign-ins"
                value={loginItems.length}
                gradientClass="bg-gradient-to-b from-[#233a99] to-[#0d1b5e]"
              />
            </StatGrid>

            {/* TAB 1: AUDIT FEED */}
            {activeTab === 'audit' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar min-w-0">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'red', label: 'Red' },
                        { id: 'orange', label: 'Orange' },
                        { id: 'yellow', label: 'Yellow' },
                        { id: 'info', label: 'Info' },
                      ] as const
                    ).map((f) => (
                      <Chip
                        key={f.id}
                        selected={flagFilter === f.id}
                        onClick={() => setFlagFilter(f.id)}
                        count={flagCounts[f.id]}
                      >
                        {f.label}
                      </Chip>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-64 shrink-0">
                    <Search
                      className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter audit entries..."
                      className="w-full !pl-10 !text-xs sm:!text-sm"
                    />
                  </div>
                </div>

                {auditError && (
                  <QueryErrorBanner
                    error={auditError}
                    title="Could not load audit feed"
                    onRetry={() => void fetchAuditPage(0, false)}
                  />
                )}

                {loadingAudit ? (
                  <Skeleton variant="listRow" count={5} />
                ) : auditError && filteredAudit.length === 0 ? null : filteredAudit.length === 0 ? (
                  <EmptyState
                    icon={Activity}
                    title="No matching audit entries"
                    description="Security and data events recorded in the audit table will appear here."
                  />
                ) : (
                  <GlassCard
                    as="section"
                    padding="none"
                    className="divide-y divide-[var(--mh-line)] overflow-hidden"
                  >
                    {filteredAudit.map((row) => {
                      const style = FLAG_STYLES[row.flag];
                      return (
                        <div
                          key={row.id}
                          className="min-h-[64px] px-4 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Pill tone={style.tone}>
                                <span className={`h-1.5 w-1.5 rounded-full mr-1 ${style.dot}`} />
                                <span>{style.label}</span>
                              </Pill>
                              <span className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                                {row.action}
                              </span>
                            </div>

                            <p className="text-xs font-semibold text-[var(--mh-muted)] break-words">
                              {[
                                row.actor ? `By ${row.actor}` : null,
                                row.target ? `Target: ${row.target}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>

                            {row.detail && (
                              <p className="text-xs text-[var(--mh-muted)] break-words">
                                {row.detail}
                              </p>
                            )}
                          </div>

                          <span className="text-xs font-semibold num text-[var(--mh-muted)] shrink-0">
                            {formatDateTime(row.timestamp)}
                          </span>
                        </div>
                      );
                    })}

                    {hasMoreAudit && (
                      <div className="p-4 flex justify-center">
                        <button
                          type="button"
                          disabled={loadingMoreAudit}
                          onClick={() => void fetchAuditPage(auditRows.length, true)}
                          className="btn-tonal !min-h-[48px] !px-5 !text-xs inline-flex items-center gap-2 disabled:opacity-60"
                        >
                          <span>{loadingMoreAudit ? 'Loading...' : 'Show more'}</span>
                        </button>
                      </div>
                    )}
                  </GlassCard>
                )}
              </div>
            )}

            {/* TAB 2: SECURITY & CODE CHECKS */}
            {activeTab === 'integrity' && (
              <div className="space-y-4">
                <GlassCard as="section" padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        Security and code checks
                      </h3>
                      <p className="text-xs text-[var(--mh-muted)]">
                        {integritySummary ||
                          (loadingIntegrity
                            ? 'Running integrity report...'
                            : integrityAlertCount === 0
                            ? 'All code and security checks match the accepted baseline'
                            : `${integrityAlertCount} check${integrityAlertCount === 1 ? '' : 's'} differ from the known-good baseline`)}
                      </p>
                    </div>

                    {!loadingIntegrity && !integrityError && integrityChecks.length > 0 && (
                      <button
                        type="button"
                        disabled={acceptingKey !== null}
                        onClick={() => setConfirmAcceptAll(true)}
                        className="btn-tonal !min-h-[48px] !px-4 !text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                        <span>Accept as known good</span>
                      </button>
                    )}
                  </div>

                  {integrityError && (
                    <QueryErrorBanner
                      error={integrityError}
                      title="Could not run integrity report"
                      onRetry={() => void loadIntegrityReport()}
                    />
                  )}

                  {loadingIntegrity ? (
                    <Skeleton variant="listRow" count={4} />
                  ) : !integrityError && integrityChecks.length === 0 ? (
                    <div className="rounded-[16px] border border-dashed border-[var(--mh-line)] p-6 text-center text-xs text-[var(--mh-muted)]">
                      No security or code check items returned.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--mh-line)] rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/35 overflow-hidden">
                      {integrityChecks.map((chk) => (
                        <div
                          key={chk.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {chk.status === 'pass' ? (
                              <CheckCircle2
                                className="h-5 w-5 text-[var(--mh-ee)] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            ) : (
                              <AlertTriangle
                                className={`h-5 w-5 shrink-0 mt-0.5 ${
                                  chk.status === 'fail'
                                    ? 'text-[var(--mh-be)]'
                                    : 'text-[var(--mh-ae)]'
                                }`}
                                aria-hidden="true"
                              />
                            )}

                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                  {chk.title}
                                </span>
                                <Pill
                                  tone={
                                    chk.status === 'pass'
                                      ? 'ee'
                                      : chk.status === 'fail'
                                      ? 'be'
                                      : 'ae'
                                  }
                                >
                                  {chk.status === 'pass'
                                    ? 'Passed'
                                    : chk.status === 'fail'
                                    ? 'Flagged'
                                    : 'Warning'}
                                </Pill>
                              </div>
                              <p className="text-xs text-[var(--mh-muted)] break-words">
                                {chk.detail}
                              </p>
                              {(chk.expected || chk.actual) && (
                                <p className="text-[11px] font-semibold num text-[var(--mh-muted)] break-all">
                                  {chk.expected ? `Expected: ${chk.expected}` : ''}{' '}
                                  {chk.actual ? `· Actual: ${chk.actual}` : ''}
                                </p>
                              )}
                            </div>
                          </div>

                          {chk.status !== 'pass' && chk.key && (
                            <button
                              type="button"
                              disabled={acceptingKey !== null}
                              onClick={() => void handleIntegrityAccept(chk.key)}
                              className="btn-tonal !min-h-[48px] !px-3.5 !text-xs inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                            >
                              <span>
                                {acceptingKey === chk.key ? 'Accepting...' : 'Accept as known good'}
                              </span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </div>
            )}

            {/* TAB 3: SIGN-INS (rpc login_history) */}
            {activeTab === 'logins' && (
              <div className="space-y-4">
                {loginsError && (
                  <QueryErrorBanner
                    error={loginsError}
                    title="Could not load sign-in history"
                    onRetry={() => void loadLoginHistory()}
                  />
                )}

                {loadingLogins ? (
                  <Skeleton variant="listRow" count={5} />
                ) : loginsError && loginItems.length === 0 ? null : loginItems.length === 0 ? (
                  <EmptyState
                    icon={LogIn}
                    title="No sign-in records yet"
                    description="Recent sign-ins for staff and learners will appear here."
                  />
                ) : (
                  <GlassCard
                    as="section"
                    padding="none"
                    className="divide-y divide-[var(--mh-line)] overflow-hidden"
                  >
                    {visibleLogins.map((item) => (
                      <div
                        key={item.id}
                        className="min-h-[64px] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Pill tone={item.ok ? 'ee' : 'be'}>
                              {item.statusLabel}
                            </Pill>
                            <span className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {item.name || item.username}
                            </span>
                            {item.name && item.username && (
                              <span className="text-xs font-semibold text-[var(--mh-muted)]">
                                @{item.username}
                              </span>
                            )}
                            {item.role && (
                              <span className="text-xs text-[var(--mh-muted)] capitalize">· {item.role}</span>
                            )}
                          </div>

                          {(item.ip || item.detail) && (
                            <p className="text-xs text-[var(--mh-muted)] truncate">
                              {[item.ip ? `IP ${item.ip}` : null, item.detail || null]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>

                        <span className="text-xs font-semibold num text-[var(--mh-muted)] shrink-0">
                          {formatDateTime(item.timestamp)}
                        </span>
                      </div>
                    ))}

                    {loginVisibleCount < loginItems.length && (
                      <div className="p-4 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setLoginVisibleCount((c) => c + LOGIN_PAGE_STEP)}
                          className="btn-tonal !min-h-[48px] !px-5 !text-xs"
                        >
                          Show more ({loginItems.length - loginVisibleCount} remaining)
                        </button>
                      </div>
                    )}
                  </GlassCard>
                )}
              </div>
            )}
          </div>
        </M3PullToRefresh>
      </div>

      <ConfirmSheet
        open={confirmAcceptAll}
        onClose={() => {
          if (acceptingKey === null) setConfirmAcceptAll(false);
        }}
        onConfirm={() => void handleIntegrityAccept()}
        title="Accept current baseline as known good?"
        description="This marks the current code and security checks as your verified baseline."
        confirmLabel="Confirm baseline"
        busy={acceptingKey === '__ALL__'}
      />

      {/* PRINT VIEW FOR SAVE AS PDF */}
      <section className="hidden print-only print-page-body text-slate-900 space-y-5">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

        <SchoolPrintLetterhead
          brand={brand}
          reportTitle="Activity & Security Log"
          subtitle={`${auditRows.length} audit events · ${integrityChecks.length} integrity checks · ${loginItems.length} sign-ins`}
        />

        {/* Integrity Checks */}
        {integrityChecks.length > 0 && (
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Security & Code Integrity Checks
            </h3>
            <table className="w-full text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="py-1.5 px-2.5 text-left font-bold">Check</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Status</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {integrityChecks.map((chk) => (
                  <tr key={chk.id}>
                    <td className="py-1.5 px-2.5 font-semibold">{chk.title}</td>
                    <td className="py-1.5 px-2.5 uppercase font-bold">{chk.status}</td>
                    <td className="py-1.5 px-2.5">{chk.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Audit Feed */}
        <div className="space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Audit Feed ({filteredAudit.length})
          </h3>
          {filteredAudit.length === 0 ? (
            <p className="text-xs text-slate-600">No audit entries loaded.</p>
          ) : (
            <table className="w-full text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="py-1.5 px-2.5 text-left font-bold">Flag</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Action</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">By</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Details</th>
                  <th className="py-1.5 px-2.5 text-right font-bold">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredAudit.map((row) => (
                  <tr key={row.id}>
                    <td className="py-1.5 px-2.5 font-bold uppercase">{row.flag}</td>
                    <td className="py-1.5 px-2.5 font-semibold">{row.action}</td>
                    <td className="py-1.5 px-2.5">{row.actor}</td>
                    <td className="py-1.5 px-2.5">
                      {[row.target, row.detail].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatDateTime(row.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Sign-ins Summary */}
        {loginItems.length > 0 && (
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Recent Sign-ins ({Math.min(loginItems.length, 50)})
            </h3>
            <table className="w-full text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="py-1.5 px-2.5 text-left font-bold">User</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Role</th>
                  <th className="py-1.5 px-2.5 text-left font-bold">Status</th>
                  <th className="py-1.5 px-2.5 text-right font-bold">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loginItems.slice(0, 50).map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 px-2.5">{l.name || l.username}</td>
                    <td className="py-1.5 px-2.5 capitalize">{l.role || '—'}</td>
                    <td className="py-1.5 px-2.5">{l.statusLabel}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatDateTime(l.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <SchoolPrintFooter brand={brand} note="Activity & Security Audit Report" />
      </section>
    </div>
  );
}
