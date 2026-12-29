import {
  Activity,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Cpu,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  wafulaApi,
  type WafulaAiAnalytics,
  type WafulaFeatureFlags,
  type WafulaProviderInfo,
} from '../../lib/wafulaApi';
import { ReleaseNotesAdminPanel } from '../admin/ReleaseNotesAdminPanel';
import { PublicLibraryAdminPanel } from '../publicLibrary/PublicLibraryAdminPanel';
import { GlassCard, WafulaAvatar } from '../ui';

type AdminTab =
  | 'providers'
  | 'analytics'
  | 'usage'
  | 'health'
  | 'releases'
  | 'public_library'
  | 'safeguarding'
  | 'knowledge'
  | 'features';

export function WafulaAdminCentre() {
  const [tab, setTab] = useState<AdminTab>('providers');
  const [toast, setToast] = useState('');
  const [providers, setProviders] = useState<WafulaProviderInfo[]>([]);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [usage, setUsage] = useState<{
    totals: { requests: number; totalTokensIn: number; totalTokensOut: number; avgLatencyMs: number; errorCount: number };
    recent: Array<{ provider_key: string; tokens_in: number; tokens_out: number; latency_ms: number; status: string; created_at: string }>;
    migrationRequired: boolean;
  } | null>(null);
  const [analytics, setAnalytics] = useState<WafulaAiAnalytics | null>(null);
  const [health, setHealth] = useState<{
    databaseMigrationApplied: boolean;
    databaseMessage: string;
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    groqConfigured: boolean;
    serviceRoleConfigured: boolean;
    searchConfigured: boolean;
    search?: {
      configured: boolean;
      provider: string;
      providerDisplayName: string;
      credentialsConfigured: boolean;
      credentialsStatus: 'configured' | 'missing';
      keySource: string;
      bindingDiscrepancy?: boolean;
      providerInferred?: boolean;
      endpointHost: string;
      serviceStatus: 'unconfigured' | 'disabled' | 'untested' | 'operational' | 'failed';
      lastVerifiedAt: string | null;
      lastSuccessfulSearchAt: string | null;
      lastErrorCode: string | null;
      lastErrorMessage: string | null;
      lastLatencyMs: number | null;
      lastResultCount: number;
    };
    voice: { sttProvider: string; ttsProvider: string };
  } | null>(null);
  const [testingSearch, setTestingSearch] = useState(false);
  const [lastSearchTestMessage, setLastSearchTestMessage] = useState<string>('');
  const [policy, setPolicy] = useState({
    enabled: true,
    notificationsEnabled: false,
    designatedOfficerName: '',
    designatedOfficerContact: '',
    schoolCounsellorContact: '',
    emergencyNote: '',
  });
  const [sgEvents, setSgEvents] = useState<Array<Record<string, unknown>>>([]);
  const [sgLogs, setSgLogs] = useState<Array<Record<string, unknown>>>([]);
  const [sources, setSources] = useState<Array<Record<string, unknown>>>([]);
  const [newSource, setNewSource] = useState({
    title: '',
    sourceType: 'kicd_curriculum',
    authority: 'KICD',
    subject: '',
    gradeLevel: '',
    content: '',
  });
  const [features, setFeatures] = useState<WafulaFeatureFlags | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3500);
  }, []);

  const loadTab = useCallback(async (active: AdminTab) => {
    try {
      if (active === 'providers') {
        const res = await wafulaApi.getProviders();
        setProviders(res.providers);
      } else if (active === 'analytics') {
        const res = await wafulaApi.getAnalytics(30);
        setAnalytics(res.analytics);
      } else if (active === 'usage') {
        const res = await wafulaApi.getUsage();
        setUsage(res);
      } else if (active === 'health') {
        const res = await wafulaApi.getHealth();
        setHealth(res.health);
      } else if (active === 'safeguarding') {
        const res = await wafulaApi.getSafeguarding();
        setPolicy(res.policy);
        setSgEvents(res.events);
        setSgLogs(res.accessLogs);
      } else if (active === 'knowledge') {
        const res = await wafulaApi.listKnowledge();
        setSources(res.sources);
      } else if (active === 'features') {
        const res = await wafulaApi.getFeatures();
        setFeatures(res.features);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load admin data.');
    }
  }, [notify]);

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

  return (
    <div className="space-y-4 pb-8">
      <GlassCard padding="md" className="bg-gradient-to-r from-[#eef6ff] to-white border-[#cde3ff]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WafulaAvatar size={52} state="teacher_assistance" showStateBadge />
            <div>
              <h1 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
                Wafula AI Control Centre
              </h1>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Manage providers, usage, system health, safeguarding policy, knowledge sources, and feature flags.
              </p>
            </div>
          </div>
          <Link to="/teach/wafula" className="btn-tonal !rounded-xl !text-xs">
            Back to Workspace
          </Link>
        </div>
      </GlassCard>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'providers', label: 'AI Providers', icon: Cpu },
            { id: 'analytics', label: 'AI Analytics', icon: Activity },
            { id: 'releases', label: 'Releases', icon: Megaphone },
            { id: 'public_library', label: 'Public Library', icon: BookOpen },
            { id: 'usage', label: 'Usage Logs', icon: Activity },
            { id: 'health', label: 'System Health', icon: CheckCircle2 },
            { id: 'safeguarding', label: 'Safeguarding', icon: ShieldAlert },
            { id: 'knowledge', label: 'Knowledge Base', icon: BookMarked },
            { id: 'features', label: 'Features', icon: Sliders },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-extrabold ${
                active ? 'bg-[#0029b7] text-white' : 'bg-white border border-[var(--mh-line)] text-[var(--mh-navy)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {toast && (
        <div className="rounded-xl bg-[#0d1b5e] text-white px-3.5 py-2 text-xs font-bold">
          {toast}
        </div>
      )}

      {tab === 'providers' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {providers.map((p) => (
            <GlassCard key={p.providerKey} padding="md" className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    {p.displayName}
                  </h2>
                  <p className="text-[11px] font-mono text-[var(--mh-muted)]">{p.secretEnvName}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    p.credentialsConfigured
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {p.credentialsConfigured ? 'Key Set' : 'Missing Key'}
                </span>
              </div>

              <label className="block space-y-1">
                <span className="text-[10.5px] font-bold text-[var(--mh-muted)]">Model</span>
                <input
                  value={p.defaultModel}
                  onChange={(e) =>
                    setProviders((prev) =>
                      prev.map((item) =>
                        item.providerKey === p.providerKey ? { ...item, defaultModel: e.target.value } : item
                      )
                    )
                  }
                  className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-2.5 py-1.5 text-xs font-semibold"
                />
              </label>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-bold text-[var(--mh-muted)]">Timeout ms</span>
                  <input
                    type="number"
                    min={3000}
                    max={90000}
                    value={p.timeoutMs}
                    onChange={(e) =>
                      setProviders((prev) =>
                        prev.map((item) =>
                          item.providerKey === p.providerKey ? { ...item, timeoutMs: Number(e.target.value) || 25000 } : item
                        )
                      )
                    }
                    className="w-full !min-h-[34px] !px-2 !text-[11px]"
                  />
                </label>
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-bold text-[var(--mh-muted)]">Max tokens</span>
                  <input
                    type="number"
                    min={128}
                    max={8192}
                    value={p.maxOutputTokens ?? 2048}
                    onChange={(e) =>
                      setProviders((prev) =>
                        prev.map((item) =>
                          item.providerKey === p.providerKey
                            ? { ...item, maxOutputTokens: Number(e.target.value) || 2048 }
                            : item
                        )
                      )
                    }
                    className="w-full !min-h-[34px] !px-2 !text-[11px]"
                  />
                </label>
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-bold text-[var(--mh-muted)]">Priority</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={p.priority}
                    onChange={(e) =>
                      setProviders((prev) =>
                        prev.map((item) =>
                          item.providerKey === p.providerKey ? { ...item, priority: Number(e.target.value) || 1 } : item
                        )
                      )
                    }
                    className="w-full !min-h-[34px] !px-2 !text-[11px]"
                  />
                </label>
              </div>

              <div className="flex items-center gap-3 text-[11px] font-bold text-[var(--mh-navy)]">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={p.isEnabled}
                    onChange={(e) =>
                      setProviders((prev) =>
                        prev.map((item) =>
                          item.providerKey === p.providerKey ? { ...item, isEnabled: e.target.checked } : item
                        )
                      )
                    }
                  />
                  Enabled
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={p.isFallback}
                    onChange={(e) =>
                      setProviders((prev) =>
                        prev.map((item) =>
                          item.providerKey === p.providerKey ? { ...item, isFallback: e.target.checked } : item
                        )
                      )
                    }
                  />
                  Backup
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await wafulaApi.updateProvider({
                      providerKey: p.providerKey,
                      defaultModel: p.defaultModel,
                      isActive: p.isActive,
                      isEnabled: p.isEnabled,
                      isFallback: p.isFallback,
                      timeoutMs: p.timeoutMs,
                      maxOutputTokens: p.maxOutputTokens,
                      priority: p.priority,
                    });
                    setProviders(res.providers);
                    notify(`Saved ${p.displayName} settings.`);
                  }}
                  className="btn-tonal !rounded-xl !text-xs flex-1"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await wafulaApi.updateProvider({
                      providerKey: p.providerKey,
                      defaultModel: p.defaultModel,
                      isActive: true,
                      isEnabled: true,
                      timeoutMs: p.timeoutMs,
                      maxOutputTokens: p.maxOutputTokens,
                      priority: p.priority,
                    });
                    setProviders(res.providers);
                    notify(`Activated ${p.displayName}.`);
                  }}
                  className={p.isActive ? 'btn-primary !rounded-xl !text-xs flex-1' : 'btn-tonal !rounded-xl !text-xs flex-1'}
                >
                  {p.isActive ? 'Default' : 'Set Default'}
                </button>
                <button
                  type="button"
                  disabled={testingKey === p.providerKey}
                  onClick={async () => {
                    setTestingKey(p.providerKey);
                    try {
                      const res = await wafulaApi.testProvider(p.providerKey);
                      notify(res.result.message);
                    } finally {
                      setTestingKey(null);
                    }
                  }}
                  className="btn-tonal !rounded-xl !text-xs inline-flex items-center gap-1"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingKey === p.providerKey ? 'animate-spin' : ''}`} />
                  Test
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {tab === 'analytics' && analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Total Requests (30d)', value: analytics.totalRequests },
              { label: 'Est. Cost (USD)', value: `$${analytics.totalEstimatedCostUsd.toFixed(4)}` },
              { label: 'Fallback Switches', value: analytics.fallbackSwitches },
              { label: 'Avg Latency', value: `${analytics.avgLatencyMs}ms` },
            ].map((s) => (
              <GlassCard key={s.label} padding="md">
                <p className="text-[11px] font-bold text-[var(--mh-muted)]">{s.label}</p>
                <p className="font-[var(--font-head)] text-xl font-extrabold text-[var(--mh-navy)] mt-1">{s.value}</p>
              </GlassCard>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <GlassCard padding="md" className="space-y-2">
              <h3 className="text-xs font-extrabold text-[var(--mh-navy)]">By Provider (no chat text stored)</h3>
              {analytics.byProvider.length === 0 ? (
                <p className="text-xs text-[var(--mh-muted)]">No requests recorded yet.</p>
              ) : (
                analytics.byProvider.map((row) => (
                  <div key={row.providerKey} className="text-xs flex justify-between border-b border-[var(--mh-line)] pb-1">
                    <span className="font-bold uppercase">{row.providerKey}</span>
                    <span className="text-[var(--mh-muted)]">
                      {row.requests} req · {row.failures} err · {row.avgLatencyMs}ms · ${row.estimatedCostUsd.toFixed(4)}
                    </span>
                  </div>
                ))
              )}
            </GlassCard>
            <GlassCard padding="md" className="space-y-2">
              <h3 className="text-xs font-extrabold text-[var(--mh-navy)]">By Task &amp; User Category</h3>
              {analytics.byTaskType.map((row) => (
                <div key={row.taskType} className="text-xs flex justify-between border-b border-[var(--mh-line)] pb-1">
                  <span className="font-bold">{row.taskType}</span>
                  <span className="text-[var(--mh-muted)]">{row.requests}</span>
                </div>
              ))}
              {analytics.byUserCategory.map((row) => (
                <div key={row.userCategory} className="text-xs flex justify-between border-b border-[var(--mh-line)] pb-1">
                  <span className="font-bold capitalize">{row.userCategory}</span>
                  <span className="text-[var(--mh-muted)]">{row.requests}</span>
                </div>
              ))}
            </GlassCard>
          </div>
        </div>
      )}

      {tab === 'releases' && <ReleaseNotesAdminPanel />}

      {tab === 'public_library' && <PublicLibraryAdminPanel />}

      {tab === 'usage' && usage && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Requests', value: usage.totals.requests },
              { label: 'Tokens In', value: usage.totals.totalTokensIn.toLocaleString() },
              { label: 'Tokens Out', value: usage.totals.totalTokensOut.toLocaleString() },
              { label: 'Avg Latency', value: `${usage.totals.avgLatencyMs}ms` },
            ].map((stat) => (
              <GlassCard key={stat.label} padding="md">
                <p className="text-[11px] font-bold text-[var(--mh-muted)]">{stat.label}</p>
                <p className="font-[var(--font-head)] text-xl font-extrabold text-[var(--mh-navy)] mt-1">
                  {stat.value}
                </p>
              </GlassCard>
            ))}
          </div>
          {usage.migrationRequired && (
            <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Run the Wafula SQL migration in Supabase to persist usage logs.
            </p>
          )}
        </div>
      )}

      {tab === 'health' && health && (
        <div className="space-y-3">
          <GlassCard padding="md" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: 'Supabase Wafula Migration', ok: health.databaseMigrationApplied, detail: health.databaseMessage },
              { label: 'GEMINI_API_KEY', ok: health.geminiConfigured, detail: health.geminiConfigured ? 'Configured on server' : 'Missing in Settings → Secrets' },
              { label: 'OPENAI_API_KEY', ok: health.openaiConfigured, detail: health.openaiConfigured ? 'Configured on server' : 'Missing in Settings → Secrets' },
              { label: 'GROQ_API_KEY', ok: health.groqConfigured, detail: health.groqConfigured ? 'Configured on server' : 'Missing in Settings → Secrets' },
              { label: 'Server Service Role Key', ok: health.serviceRoleConfigured, detail: health.serviceRoleConfigured ? 'Audit & safeguarding writes enabled' : 'Recommended for restricted logs' },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-2.5 rounded-2xl border border-[var(--mh-line)] bg-white p-3">
                {row.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="text-xs font-extrabold text-[var(--mh-navy)]">{row.label}</p>
                  <p className="text-[11px] font-medium text-[var(--mh-muted)]">{row.detail}</p>
                </div>
              </div>
            ))}
          </GlassCard>

          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Live Web Search ({health.search?.providerDisplayName || 'Not Configured'})
                </h2>
                <p className="text-[11px] font-medium text-[var(--mh-muted)]">
                  Service status becomes Operational only after a verified live search succeeds.
                </p>
              </div>
              <button
                type="button"
                disabled={testingSearch}
                onClick={async () => {
                  setTestingSearch(true);
                  try {
                    const res = await wafulaApi.testSearch();
                    setLastSearchTestMessage(res.result.message);
                    setHealth((prev) =>
                      prev
                        ? {
                            ...prev,
                            searchConfigured: Boolean(res.search?.configured ?? prev.searchConfigured),
                            search: res.search ?? prev.search,
                          }
                        : prev
                    );
                    notify(res.result.message);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Search verification failed.';
                    setLastSearchTestMessage(msg);
                    notify(msg);
                  } finally {
                    setTestingSearch(false);
                  }
                }}
                className="btn-tonal !rounded-xl !text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingSearch ? 'animate-spin' : ''}`} />
                {testingSearch ? 'Testing…' : 'Test Live Search'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5">
                <p className="text-[10px] font-bold text-[var(--mh-muted)] uppercase">Search Provider</p>
                <p className="text-xs font-extrabold text-[var(--mh-navy)] mt-0.5">
                  {health.search?.providerDisplayName || 'None'}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5">
                <p className="text-[10px] font-bold text-[var(--mh-muted)] uppercase">Search Credentials</p>
                <p
                  className={`text-xs font-extrabold mt-0.5 ${
                    health.search?.credentialsStatus === 'configured' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {health.search?.credentialsStatus === 'configured' ? 'Configured' : 'Missing'}
                </p>
                {health.search?.bindingDiscrepancy && (
                  <p className="text-[10px] text-amber-700 mt-0.5">
                    Matched via {health.search.keySource}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5">
                <p className="text-[10px] font-bold text-[var(--mh-muted)] uppercase">Search Service</p>
                <p
                  className={`text-xs font-extrabold mt-0.5 capitalize ${
                    health.search?.serviceStatus === 'operational'
                      ? 'text-emerald-700'
                      : health.search?.serviceStatus === 'failed'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                  }`}
                >
                  {health.search?.serviceStatus === 'operational'
                    ? 'Operational'
                    : health.search?.serviceStatus === 'failed'
                      ? 'Failed'
                      : health.search?.serviceStatus === 'untested'
                        ? 'Untested'
                        : health.search?.serviceStatus === 'disabled'
                          ? 'Disabled'
                          : 'Unconfigured'}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5">
                <p className="text-[10px] font-bold text-[var(--mh-muted)] uppercase">Last Successful Search</p>
                <p className="text-xs font-extrabold text-[var(--mh-navy)] mt-0.5">
                  {health.search?.lastSuccessfulSearchAt
                    ? new Date(health.search.lastSuccessfulSearchAt).toLocaleString()
                    : 'Not verified yet'}
                </p>
              </div>
            </div>

            {(lastSearchTestMessage || health.search?.lastErrorMessage) && (
              <p
                className={`text-[11px] font-medium rounded-xl px-3 py-2 border ${
                  health.search?.serviceStatus === 'operational'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : health.search?.serviceStatus === 'failed'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {lastSearchTestMessage || health.search?.lastErrorMessage}
              </p>
            )}
          </GlassCard>
        </div>
      )}

      {tab === 'safeguarding' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GlassCard padding="md" className="space-y-3">
            <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              School Safeguarding Policy
            </h2>
            <p className="text-[11px] font-medium text-[var(--mh-muted)]">
              Notifications remain disabled by default until you save a verified designated safeguarding officer contact.
            </p>
            <input
              value={policy.designatedOfficerName}
              onChange={(e) => setPolicy((p) => ({ ...p, designatedOfficerName: e.target.value }))}
              placeholder="Designated Officer Name"
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
            />
            <input
              value={policy.designatedOfficerContact}
              onChange={(e) => setPolicy((p) => ({ ...p, designatedOfficerContact: e.target.value }))}
              placeholder="Officer Phone or Email"
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
            />
            <input
              value={policy.schoolCounsellorContact}
              onChange={(e) => setPolicy((p) => ({ ...p, schoolCounsellorContact: e.target.value }))}
              placeholder="Guidance & Counselling Contact"
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
            />
            <label className="flex items-center gap-2 text-xs font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={policy.notificationsEnabled}
                onChange={(e) => setPolicy((p) => ({ ...p, notificationsEnabled: e.target.checked }))}
              />
              Enable internal escalation alerts (requires verified contact above)
            </label>
            <button
              type="button"
              onClick={async () => {
                await wafulaApi.updateSafeguarding(policy);
                notify('Safeguarding policy saved.');
              }}
              className="btn-primary !rounded-xl !text-xs"
            >
              Save Policy
            </button>
          </GlassCard>

          <GlassCard padding="md" className="space-y-2.5">
            <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Recent Events ({sgEvents.length}) &amp; Access Audit ({sgLogs.length})
            </h2>
            {sgEvents.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No Level 2 or Level 3 safeguarding events recorded.</p>
            ) : (
              sgEvents.slice(0, 8).map((ev, idx) => (
                <div key={String(ev.id ?? idx)} className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs">
                  <p className="font-extrabold text-amber-900">
                    Level {String(ev.risk_level)} · {String(ev.category)}
                  </p>
                  <p className="text-[11px] text-amber-800">{String(ev.trigger_summary)}</p>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {tab === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GlassCard padding="md" className="space-y-2.5">
            <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Add Approved Knowledge Source
            </h2>
            <input
              value={newSource.title}
              onChange={(e) => setNewSource((s) => ({ ...s, title: e.target.value }))}
              placeholder="Title (e.g. Grade 8 Science Notes — Ecosystems)"
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={newSource.authority}
                onChange={(e) => setNewSource((s) => ({ ...s, authority: e.target.value }))}
                placeholder="Authority (e.g. KICD)"
                className="rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
              />
              <input
                value={newSource.subject}
                onChange={(e) => setNewSource((s) => ({ ...s, subject: e.target.value }))}
                placeholder="Subject"
                className="rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
            <textarea
              rows={4}
              value={newSource.content}
              onChange={(e) => setNewSource((s) => ({ ...s, content: e.target.value }))}
              placeholder="Paste verified reference summary to chunk for Wafula RAG grounding…"
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-medium"
            />
            <button
              type="button"
              onClick={async () => {
                if (!newSource.title.trim() || !newSource.content.trim()) return;
                const res = await wafulaApi.addKnowledge(newSource);
                if (res.migrationRequired) {
                  notify('Run the Wafula SQL migration first.');
                } else {
                  notify(`Added source (${res.chunkCount ?? 0} chunks).`);
                  setNewSource({ title: '', sourceType: 'kicd_curriculum', authority: 'KICD', subject: '', gradeLevel: '', content: '' });
                  void loadTab('knowledge');
                }
              }}
              className="btn-primary !rounded-xl !text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Index Source
            </button>
          </GlassCard>

          <GlassCard padding="md" className="space-y-2.5">
            <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Indexed Sources ({sources.length})
            </h2>
            {sources.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No curated knowledge sources added yet.</p>
            ) : (
              sources.map((src) => (
                <div key={String(src.id)} className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[var(--mh-navy)]">{String(src.title)}</p>
                    <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                      {String(src.authority)} · {String(src.subject || 'General')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await wafulaApi.deleteKnowledge(String(src.id));
                      setSources((prev) => prev.filter((item) => item.id !== src.id));
                    }}
                    className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {tab === 'features' && features && (
        <GlassCard padding="md" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              ['enabled', 'Master Wafula AI Switch'],
              ['learnerModeEnabled', 'Learner Socratic Tutor Mode'],
              ['teacherModeEnabled', 'Teacher CBC Assistant Mode'],
              ['researchModeEnabled', 'Research Engine Mode'],
              ['documentUploadEnabled', 'Document Upload & RAG'],
              ['careerExplorerEnabled', 'Career Explorer'],
              ['libraryNoLoginEnabled', 'Public Library No-Login Mode'],
            ] as Array<[keyof WafulaFeatureFlags, string]>
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--mh-line)] bg-white px-3.5 py-2.5 text-xs font-bold text-[var(--mh-navy)]"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={features[key]}
                onChange={async (e) => {
                  const res = await wafulaApi.updateFeatures({ [key]: e.target.checked });
                  setFeatures(res.features);
                  notify('Feature setting updated.');
                }}
              />
            </label>
          ))}
        </GlassCard>
      )}
    </div>
  );
}
