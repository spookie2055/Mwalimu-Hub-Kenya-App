import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  LifeBuoy,
  Lock,
  Mail,
  MailOpen,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
  type PillTone,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  cancelEmailQueueItem,
  getEmailAdminStatus,
  getEmailDeliveryLogsForQueueItem,
  isSecurityOtpEmailItem,
  listEmailAliases,
  listEmailQueue,
  listSupportTickets,
  retryEmailQueueItem,
  setActiveEmailProvider,
  sendAdminTestEmail,
  updateEmailAlias,
  verifyEmailProviderConnection,
  type EmailAdminStatusResponse,
  type EmailAliasRecord,
  type EmailDeliveryLogItem,
  type EmailQueueItem,
  type SupportTicketSummary,
} from '../../lib/emailService';
import {
  getImapStatus,
  listIncomingEmails,
  syncIncomingEmails,
  updateIncomingEmail,
  type IncomingEmailCounts,
  type IncomingEmailItem,
  type IncomingEmailPriority,
  type IncomingEmailStatus,
} from '../../lib/emailImapClient';
import { formatShortDate } from '../../lib/learnHelpers';

type AdminEmailTab = 'overview' | 'incoming' | 'config' | 'queue';

const INCOMING_PRIORITY_META: Record<
  IncomingEmailPriority,
  { label: string; tone: PillTone; hint: string }
> = {
  critical: { label: 'Critical', tone: 'be', hint: 'Security, outage, safeguarding, or payment failure' },
  urgent: { label: 'Urgent', tone: 'ae', hint: 'Time-sensitive issue, lockout, or complaint' },
  high: { label: 'High', tone: 'me', hint: 'Support, billing, or bug report' },
  normal: { label: 'Normal', tone: 'neutral', hint: 'General correspondence' },
};

const EMPTY_INCOMING_COUNTS: IncomingEmailCounts = {
  total: 0,
  unread: 0,
  critical: 0,
  urgent: 0,
  high: 0,
  normal: 0,
};

const QUEUE_STATUS_META: Record<string, { label: string; tone: PillTone }> = {
  QUEUED: { label: 'Queued', tone: 'me' },
  PROCESSING: { label: 'Processing', tone: 'me' },
  SENT: { label: 'Sent', tone: 'ee' },
  RETRYING: { label: 'Retrying', tone: 'ae' },
  FAILED: { label: 'Failed', tone: 'be' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

const PROVIDER_OPTIONS: ReadonlyArray<{
  value: 'spacemail' | 'smtp' | 'resend';
  label: string;
  hint: string;
}> = [
  {
    value: 'spacemail',
    label: 'Spacemail SMTP',
    hint: 'Uses SMTP host, port, username and password stored in Supabase Secrets',
  },
  {
    value: 'smtp',
    label: 'Custom SMTP Relay',
    hint: 'Any standard TLS/STARTTLS SMTP server configured in Supabase Secrets',
  },
  {
    value: 'resend',
    label: 'Resend API',
    hint: 'Provider-independent HTTPS API relay configured in Supabase Secrets',
  },
];

export function TeachEmailAdminScreen() {
  const { isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();

  const [activeTab, setActiveTab] = useState<AdminEmailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState<EmailAdminStatusResponse | null>(null);
  const [aliases, setAliases] = useState<EmailAliasRecord[]>([]);
  const [queueItems, setQueueItems] = useState<EmailQueueItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);

  // Overview actions
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [testAlias, setTestAlias] = useState('info');
  const [sendingTest, setSendingTest] = useState(false);

  // Configuration actions
  const [savingProvider, setSavingProvider] = useState(false);
  const [busyAliasKey, setBusyAliasKey] = useState<string | null>(null);

  // Queue filters
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [aliasFilter, setAliasFilter] = useState<string>('ALL');
  const [templateFilter, setTemplateFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [searchRecipient, setSearchRecipient] = useState<string>('');
  const [busyQueueId, setBusyQueueId] = useState<string | null>(null);

  // Delivery log sheet
  const [logTarget, setLogTarget] = useState<EmailQueueItem | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<EmailDeliveryLogItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  // Incoming IMAP mailbox state
  const [imapStatus, setImapStatus] = useState<IncomingEmailStatus | null>(null);
  const [incomingMessages, setIncomingMessages] = useState<IncomingEmailItem[]>([]);
  const [incomingCounts, setIncomingCounts] = useState<IncomingEmailCounts>(EMPTY_INCOMING_COUNTS);
  const [incomingPriorityFilter, setIncomingPriorityFilter] = useState<'all' | IncomingEmailPriority>('all');
  const [incomingUnreadOnly, setIncomingUnreadOnly] = useState(false);
  const [incomingAliasFilter, setIncomingAliasFilter] = useState<string>('all');
  const [incomingSearch, setIncomingSearch] = useState('');
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [selectedIncoming, setSelectedIncoming] = useState<IncomingEmailItem | null>(null);
  const [updatingIncomingId, setUpdatingIncomingId] = useState<string | null>(null);

  const loadIncoming = useCallback(async () => {
    if (!isPlatformAdmin) return;
    try {
      const [st, list] = await Promise.all([
        getImapStatus(),
        listIncomingEmails().catch(() => ({
          messages: [] as IncomingEmailItem[],
          counts: EMPTY_INCOMING_COUNTS,
          lastSyncAt: null,
          lastSyncError: null,
        })),
      ]);
      setImapStatus(st);
      setIncomingMessages(list.messages);
      setIncomingCounts(list.counts ?? st.counts ?? EMPTY_INCOMING_COUNTS);
    } catch {
      // Keep UI calm if live IMAP server is not yet attached
    }
  }, [isPlatformAdmin]);

  const loadAll = useCallback(async () => {
    if (!isPlatformAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [statusRes, aliasesRes, queueRes, ticketRes] = await Promise.all([
        getEmailAdminStatus().catch((err) => {
          showError(err);
          return null;
        }),
        listEmailAliases().catch(() => [] as EmailAliasRecord[]),
        listEmailQueue({ limit: 200 }).catch(() => [] as EmailQueueItem[]),
        listSupportTickets().catch(() => [] as SupportTicketSummary[]),
      ]);
      if (statusRes) setStatusData(statusRes);
      setAliases(aliasesRes);
      setQueueItems(queueRes);
      setTickets(ticketRes);
      await loadIncoming();
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [isPlatformAdmin, loadIncoming, showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSyncInbox = async () => {
    setSyncingInbox(true);
    try {
      const res = await syncIncomingEmails();
      showSuccess(
        res.added > 0
          ? `Synced ${res.added} new incoming message${res.added === 1 ? '' : 's'}.`
          : 'Inbox is already up to date.'
      );
      await loadIncoming();
    } catch (err) {
      showError(err);
      await loadIncoming();
    } finally {
      setSyncingInbox(false);
    }
  };

  const handleOpenIncoming = async (msg: IncomingEmailItem) => {
    setSelectedIncoming(msg);
    if (!msg.read) {
      try {
        const res = await updateIncomingEmail(msg.id, { read: true });
        setSelectedIncoming(res.message);
        setIncomingCounts(res.counts);
        setIncomingMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      } catch {
        // Keep drawer open even if read-sync fails
      }
    }
  };

  const handleUpdateIncoming = async (
    msg: IncomingEmailItem,
    patch: { read?: boolean; manualPriority?: IncomingEmailPriority | null }
  ) => {
    setUpdatingIncomingId(msg.id);
    try {
      const res = await updateIncomingEmail(msg.id, patch);
      setIncomingCounts(res.counts);
      setIncomingMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      if (selectedIncoming?.id === msg.id) {
        setSelectedIncoming(res.message);
      }
    } catch (err) {
      showError(err);
    } finally {
      setUpdatingIncomingId(null);
    }
  };

  const handleVerifyConnection = async () => {
    setVerifying(true);
    try {
      const result = await verifyEmailProviderConnection();
      setVerifyResult(result);
      if (result.ok) {
        showSuccess('SMTP / provider connection verified.');
      } else {
        showError(result.detail || 'Provider connection check reported not ready.');
      }
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setVerifying(false);
    }
  };

  const handleSendTestEmail = async (e: FormEvent) => {
    e.preventDefault();
    const clean = testTo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
      showError('Enter a valid destination email address.');
      return;
    }
    setSendingTest(true);
    try {
      const res = await sendAdminTestEmail({ to: clean, alias: testAlias });
      showSuccess(res.message || `Test email requested for ${clean}.`);
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setSendingTest(false);
    }
  };

  const handleProviderChange = async (provider: 'spacemail' | 'smtp' | 'resend') => {
    setSavingProvider(true);
    try {
      await setActiveEmailProvider({ provider });
      showSuccess(`Active email provider updated to ${provider}.`);
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleAliasToggle = async (
    alias: EmailAliasRecord,
    patch: { enabled?: boolean; verified?: boolean }
  ) => {
    setBusyAliasKey(alias.key);
    try {
      await updateEmailAlias({ key: alias.key, ...patch });
      showSuccess(`Updated ${alias.address}.`);
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusyAliasKey(null);
    }
  };

  const handleOpenLogs = async (item: EmailQueueItem) => {
    setLogTarget(item);
    setDeliveryLogs([]);
    setLogsLoading(true);
    try {
      const rows = await getEmailDeliveryLogsForQueueItem(item.id);
      setDeliveryLogs(rows);
    } catch (err) {
      showError(err);
    } finally {
      setLogsLoading(false);
    }
  };

  const handleRetryItem = async (item: EmailQueueItem) => {
    if (isSecurityOtpEmailItem(item)) return;
    setBusyQueueId(item.id);
    try {
      await retryEmailQueueItem(item.id);
      showSuccess(`Queued retry for ${item.recipient_email}.`);
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusyQueueId(null);
    }
  };

  const handleCancelItem = async (item: EmailQueueItem) => {
    if (isSecurityOtpEmailItem(item)) return;
    setBusyQueueId(item.id);
    try {
      await cancelEmailQueueItem(item.id);
      showSuccess(`Cancelled queued email for ${item.recipient_email}.`);
      await loadAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusyQueueId(null);
    }
  };

  const templateOptions = useMemo(() => {
    const set = new Set<string>();
    for (const q of queueItems) {
      if (q.template_key) set.add(q.template_key);
    }
    return Array.from(set).sort();
  }, [queueItems]);

  const filteredQueue = useMemo(() => {
    const needle = searchRecipient.trim().toLowerCase();
    return queueItems.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (aliasFilter !== 'ALL' && item.sender_alias !== aliasFilter) return false;
      if (templateFilter !== 'ALL' && (item.template_key ?? '') !== templateFilter) return false;
      if (priorityFilter === 'HIGH' && Number(item.priority) > 2) return false;
      if (priorityFilter === 'NORMAL' && Number(item.priority) <= 2) return false;
      if (dateFilter && !String(item.created_at).startsWith(dateFilter)) return false;
      if (needle) {
        const hay = `${item.recipient_email} ${item.subject} ${item.ref ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [
    aliasFilter,
    dateFilter,
    priorityFilter,
    queueItems,
    searchRecipient,
    statusFilter,
    templateFilter,
  ]);

  const supportStats = useMemo(() => {
    let open = 0;
    let urgent = 0;
    let critical = 0;
    for (const t of tickets) {
      if (t.status !== 'RESOLVED' && t.status !== 'CLOSED') {
        open += 1;
        if (t.priority === 'CRITICAL') critical += 1;
        if (t.priority === 'URGENT') urgent += 1;
      }
    }
    return { open, urgent, critical, urgentOrCritical: urgent + critical };
  }, [tickets]);

  const incomingAliasOptions = useMemo(() => {
    const set = new Set<string>(['admin', 'support', 'info', 'billing', 'schools', 'complaints', 'security', 'noreply']);
    for (const m of incomingMessages) {
      if (m.recipientAlias) set.add(m.recipientAlias);
    }
    return Array.from(set).sort();
  }, [incomingMessages]);

  const filteredIncoming = useMemo(() => {
    const needle = incomingSearch.trim().toLowerCase();
    return incomingMessages.filter((m) => {
      if (incomingPriorityFilter !== 'all' && m.priority !== incomingPriorityFilter) return false;
      if (incomingUnreadOnly && m.read) return false;
      if (incomingAliasFilter !== 'all' && m.recipientAlias !== incomingAliasFilter) return false;
      if (needle) {
        const hay = `${m.fromName} ${m.fromAddress} ${m.subject} ${m.snippet} ${m.recipientAlias}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [incomingAliasFilter, incomingMessages, incomingPriorityFilter, incomingSearch, incomingUnreadOnly]);

  const openFilteredInbox = (priority: 'all' | IncomingEmailPriority, unread = false) => {
    setIncomingPriorityFilter(priority);
    setIncomingUnreadOnly(unread);
    setActiveTab('incoming');
  };

  if (!isPlatformAdmin) {
    return (
      <GlassCard padding="lg" className="space-y-2">
        <div className="flex items-center gap-2 text-[var(--mh-be)]">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          <h2 className="font-[var(--font-head)] text-base font-extrabold">
            Platform Admin access required
          </h2>
        </div>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Email infrastructure settings, sender aliases, and delivery queues are strictly restricted to Mwalimu Hub Platform Administrators.
        </p>
      </GlassCard>
    );
  }

  return (
    <M3PullToRefresh onRefresh={loadAll}>
      <div className="space-y-4 pb-24 min-w-0">
        {/* Header Card */}
        <GlassCard
          as="section"
          padding="md"
          className="space-y-3 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="h-11 w-11 rounded-[14px] bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white inline-flex items-center justify-center shrink-0">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Platform Email Management
              </h2>
              <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                Provider-independent email relay, 8 official @mwalimuhubkenya.co.ke aliases, queue & delivery logs.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="btn-tonal !min-h-[44px] !px-3.5 !text-xs shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </GlassCard>

        {/* Sub-Navigation */}
        <div className="flex flex-wrap items-center gap-2">
          <Chip selected={activeTab === 'overview'} onClick={() => setActiveTab('overview')}>
            Overview
          </Chip>
          <Chip selected={activeTab === 'incoming'} onClick={() => setActiveTab('incoming')}>
            Incoming Inbox ({incomingCounts.total})
          </Chip>
          <Chip selected={activeTab === 'config'} onClick={() => setActiveTab('config')}>
            Provider & Aliases
          </Chip>
          <Chip selected={activeTab === 'queue'} onClick={() => setActiveTab('queue')}>
            Queue & Delivery Logs
          </Chip>
        </div>

        {loading && !statusData && !imapStatus ? (
          <Skeleton variant="card" count={3} />
        ) : (
          <>
            {activeTab === 'overview' && (
              <div className="space-y-4">
                <StatGrid columns={4}>
                  <StatTile
                    icon={Clock}
                    label="Queued"
                    value={statusData?.queue?.QUEUED ?? 0}
                  />
                  <StatTile
                    icon={RefreshCw}
                    label="Retrying"
                    value={statusData?.queue?.RETRYING ?? 0}
                    gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
                  />
                  <StatTile
                    icon={XCircle}
                    label="Failed"
                    value={statusData?.queue?.FAILED ?? 0}
                    gradientClass="bg-gradient-to-b from-[#b42318] to-[#87170e]"
                  />
                  <StatTile
                    icon={CheckCircle2}
                    label="Sent"
                    value={statusData?.queue?.SENT ?? 0}
                    gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
                  />
                </StatGrid>

                {/* Clickable Urgent & Critical Message Tiles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <StatTile
                    icon={AlertOctagon}
                    label="Critical Messages"
                    value={incomingCounts.critical + supportStats.critical}
                    sublabel={`${incomingCounts.critical} incoming email${incomingCounts.critical === 1 ? '' : 's'} · ${supportStats.critical} open ticket${supportStats.critical === 1 ? '' : 's'}`}
                    delta={incomingCounts.critical + supportStats.critical > 0 ? 'Action now' : 'Clear'}
                    deltaTone={incomingCounts.critical + supportStats.critical > 0 ? 'be' : 'ee'}
                    gradientClass="bg-gradient-to-b from-[#d92d20] to-[#912018]"
                    onClick={() => openFilteredInbox('critical')}
                  />
                  <StatTile
                    icon={AlertTriangle}
                    label="Urgent Messages"
                    value={incomingCounts.urgent + supportStats.urgent}
                    sublabel={`${incomingCounts.urgent} incoming email${incomingCounts.urgent === 1 ? '' : 's'} · ${supportStats.urgent} open ticket${supportStats.urgent === 1 ? '' : 's'}`}
                    delta={incomingCounts.urgent + supportStats.urgent > 0 ? 'Review' : 'Clear'}
                    deltaTone={incomingCounts.urgent + supportStats.urgent > 0 ? 'ae' : 'ee'}
                    gradientClass="bg-gradient-to-b from-[#f79009] to-[#b54708]"
                    onClick={() => openFilteredInbox('urgent')}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Connection & Provider Health */}
                  <GlassCard padding="md" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                        <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Email Provider Status
                        </h3>
                      </div>
                      <Pill tone={statusData?.connection?.ok ? 'ee' : 'ae'}>
                        {statusData?.connection?.ok ? 'Connected' : 'Configuration needed'}
                      </Pill>
                    </div>

                    <div className="rounded-[14px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[var(--mh-muted)]">Active provider</span>
                        <span className="font-extrabold uppercase text-[var(--mh-text)]">
                          {statusData?.provider?.provider ?? '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[var(--mh-muted)]">Delivery toggle</span>
                        <span className="font-bold text-[var(--mh-text)]">
                          {statusData?.email_enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[var(--mh-muted)]">Credentials</span>
                        <span className="font-bold text-[var(--mh-text)]">
                          {statusData?.provider?.username_set && statusData?.provider?.password_set
                            ? 'Configured in Supabase Secrets'
                            : statusData?.config_missing
                              ? `Missing secret: ${statusData.config_missing}`
                              : 'Pending setup'}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] pt-1 border-t border-[var(--mh-line)]">
                        {verifyResult?.detail ?? statusData?.connection?.detail ?? 'Run connection check to verify live SMTP/relay reachability.'}
                      </p>
                    </div>

                    {!statusData?.connection?.ok && statusData?.config_missing && (
                      <div className="rounded-[12px] border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/35 p-2.5 text-[11px] text-amber-950 dark:text-amber-100 leading-relaxed space-y-1">
                        <p className="font-extrabold">Outbound email setup (Supabase Edge Function Secrets):</p>
                        <p>
                          Add your Spacemail SMTP username, mailbox password, host (<span className="font-mono font-bold">mail.spacemail.com</span>), and port (<span className="font-mono font-bold">465</span>) in{' '}
                          <span className="font-bold">Supabase Dashboard → Edge Functions → Secrets</span>, then tap Verify below.
                        </p>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={verifying}
                      onClick={() => void handleVerifyConnection()}
                      className="btn-primary w-full !min-h-[44px] text-xs justify-center"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{verifying ? 'Verifying connection...' : 'Verify provider connection'}</span>
                    </button>
                  </GlassCard>

                  {/* Support Inbox Snapshot + Test Email */}
                  <div className="space-y-4">
                    <GlassCard padding="md" className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <LifeBuoy className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                          <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            Support & Complaints Snapshot
                          </h3>
                        </div>
                        <Pill tone={supportStats.urgentOrCritical > 0 ? 'be' : 'me'}>
                          {supportStats.urgentOrCritical} urgent/critical
                        </Pill>
                      </div>
                      <p className="text-xs font-semibold text-[var(--mh-muted)]">
                        {supportStats.open} open or active tickets across Technical Support, Customer Service, and Complaints Desk.
                      </p>
                    </GlassCard>

                    <GlassCard padding="md" className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Send className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                        <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Send Admin Test Email
                        </h3>
                      </div>

                      <form onSubmit={handleSendTestEmail} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="email"
                            value={testTo}
                            onChange={(e) => setTestTo(e.target.value)}
                            placeholder="admin@mwalimuhubkenya.co.ke"
                            className="w-full !text-xs"
                            aria-label="Test recipient email"
                          />
                          <select
                            value={testAlias}
                            onChange={(e) => setTestAlias(e.target.value)}
                            className="w-full !text-xs"
                            aria-label="Sender alias for test"
                          >
                            {aliases.map((a) => (
                              <option key={a.key} value={a.key}>
                                {a.address}
                              </option>
                            ))}
                          </select>
                        </div>
                        <SaveButton
                          type="submit"
                          saving={sendingTest}
                          idleLabel="Send test email"
                          savingLabel="Sending test..."
                          icon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
                          className="w-full !min-h-[42px] text-xs"
                        />
                      </form>
                    </GlassCard>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'incoming' && (
              <div className="space-y-4">
                {/* IMAP Connection & Sync Card */}
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-primary)]/12 text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                        <Inbox className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Incoming Mailbox (IMAP)
                        </h3>
                        <p className="text-[11.5px] font-semibold text-[var(--mh-muted)] truncate">
                          {imapStatus?.configured
                            ? `${imapStatus.mailbox} · ${imapStatus.host}:${imapStatus.port}${imapStatus.lastSyncAt ? ` · Last synced ${formatShortDate(imapStatus.lastSyncAt)}` : ''}`
                            : 'Connect Spacemail IMAP to pull incoming messages and sort urgent/critical alerts.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Pill tone={imapStatus?.configured ? 'ee' : 'ae'}>
                        {imapStatus?.configured ? 'Connected' : 'IMAP setup needed'}
                      </Pill>
                      <button
                        type="button"
                        disabled={syncingInbox || !imapStatus?.configured}
                        onClick={() => void handleSyncInbox()}
                        className="btn-primary !min-h-[38px] !px-3.5 !text-xs"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncingInbox ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>{syncingInbox ? 'Syncing…' : 'Sync inbox now'}</span>
                      </button>
                    </div>
                  </div>

                  {!imapStatus?.configured && (
                    <div className="rounded-[14px] border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/35 p-3 text-xs text-amber-950 dark:text-amber-100 space-y-1.5 leading-relaxed">
                      <p className="font-extrabold">
                        App server IMAP secrets needed: {(imapStatus?.missing ?? ['IMAP_HOST', 'IMAP_USERNAME', 'IMAP_PASSWORD']).join(', ')}
                      </p>
                      <p className="text-[11.5px]">
                        Supabase Edge Function secrets only feed outbound sending. To read incoming mail inside this screen, add{' '}
                        <span className="font-mono font-bold">IMAP_HOST=mail.spacemail.com</span>,{' '}
                        <span className="font-mono font-bold">IMAP_PORT=993</span>,{' '}
                        <span className="font-mono font-bold">IMAP_SECURE=true</span>,{' '}
                        <span className="font-mono font-bold">IMAP_USERNAME</span>, and{' '}
                        <span className="font-mono font-bold">IMAP_PASSWORD</span> in <span className="font-bold">Settings → Secrets</span>.
                      </p>
                    </div>
                  )}

                  {imapStatus?.lastSyncError && (
                    <p className="text-xs font-bold text-[var(--mh-be)] flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Last sync error: {imapStatus.lastSyncError}</span>
                    </p>
                  )}
                </GlassCard>

                {/* Priority Filter Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <StatTile
                    icon={AlertOctagon}
                    label="Critical"
                    value={incomingCounts.critical}
                    gradientClass="bg-gradient-to-b from-[#d92d20] to-[#912018]"
                    onClick={() => {
                      setIncomingPriorityFilter('critical');
                      setIncomingUnreadOnly(false);
                    }}
                  />
                  <StatTile
                    icon={AlertTriangle}
                    label="Urgent"
                    value={incomingCounts.urgent}
                    gradientClass="bg-gradient-to-b from-[#f79009] to-[#b54708]"
                    onClick={() => {
                      setIncomingPriorityFilter('urgent');
                      setIncomingUnreadOnly(false);
                    }}
                  />
                  <StatTile
                    icon={Mail}
                    label="Unread"
                    value={incomingCounts.unread}
                    onClick={() => {
                      setIncomingPriorityFilter('all');
                      setIncomingUnreadOnly(true);
                    }}
                  />
                  <StatTile
                    icon={Inbox}
                    label="All Inbox"
                    value={incomingCounts.total}
                    gradientClass="bg-gradient-to-b from-[#344054] to-[#1d2939]"
                    onClick={() => {
                      setIncomingPriorityFilter('all');
                      setIncomingUnreadOnly(false);
                    }}
                  />
                </div>

                {/* Search & Filters */}
                <GlassCard padding="sm" className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'critical', 'urgent', 'high', 'normal'] as const).map((p) => (
                      <Chip
                        key={p}
                        selected={!incomingUnreadOnly && incomingPriorityFilter === p}
                        onClick={() => {
                          setIncomingPriorityFilter(p);
                          setIncomingUnreadOnly(false);
                        }}
                      >
                        {p === 'all' ? 'All' : INCOMING_PRIORITY_META[p].label}
                      </Chip>
                    ))}
                    <Chip
                      selected={incomingUnreadOnly}
                      onClick={() => setIncomingUnreadOnly((v) => !v)}
                    >
                      Unread only
                    </Chip>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="search"
                      value={incomingSearch}
                      onChange={(e) => setIncomingSearch(e.target.value)}
                      placeholder="Search sender, subject, or message…"
                      className="w-full !text-xs"
                      aria-label="Search incoming emails"
                    />
                    <select
                      value={incomingAliasFilter}
                      onChange={(e) => setIncomingAliasFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter incoming emails by alias"
                    >
                      <option value="all">All recipient aliases</option>
                      {incomingAliasOptions.map((a) => (
                        <option key={a} value={a}>
                          {a}@mwalimuhubkenya.co.ke
                        </option>
                      ))}
                    </select>
                  </div>
                </GlassCard>

                {/* Incoming Message List */}
                {filteredIncoming.length === 0 ? (
                  <EmptyState
                    icon={Inbox}
                    title={incomingMessages.length === 0 ? 'No incoming emails synced yet' : 'No messages match these filters'}
                    description={
                      incomingMessages.length === 0
                        ? 'Once IMAP secrets are configured on the server, tap "Sync inbox now" to pull messages and auto-flag urgent or critical alerts.'
                        : 'Try clearing the search query or switching to All.'
                    }
                  />
                ) : (
                  <div className="space-y-2.5">
                    {filteredIncoming.map((msg) => {
                      const meta = INCOMING_PRIORITY_META[msg.priority];
                      return (
                        <button
                          key={msg.id}
                          type="button"
                          onClick={() => void handleOpenIncoming(msg)}
                          className={`w-full text-left rounded-[18px] border p-3.5 transition-colors space-y-1.5 ${
                            msg.read
                              ? 'border-[var(--mh-line)] bg-white/80 dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-900'
                              : 'border-[var(--mh-primary)]/35 bg-sky-50/60 dark:bg-sky-950/25 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <Pill tone={meta.tone} className="!text-[10px]">
                                {meta.label}
                              </Pill>
                              <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                                {msg.recipientAlias}@mwalimuhubkenya.co.ke
                              </span>
                              {!msg.read && (
                                <span className="text-[10.5px] font-extrabold text-[var(--mh-primary)]">
                                  · Unread
                                </span>
                              )}
                              {msg.attachments.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--mh-muted)]">
                                  <Paperclip className="h-3 w-3" aria-hidden="true" />
                                  {msg.attachments.length}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold text-[var(--mh-muted)] num shrink-0">
                              {formatShortDate(msg.date)}
                            </span>
                          </div>

                          <p className={`text-sm break-words ${msg.read ? 'font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]' : 'font-extrabold text-slate-950 dark:text-white'}`}>
                            {msg.subject}
                          </p>
                          <p className="text-[11.5px] font-semibold text-[var(--mh-muted)] truncate">
                            From: {msg.fromName} &lt;{msg.fromAddress}&gt;
                          </p>
                          {msg.snippet && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                              {msg.snippet}
                            </p>
                          )}
                          <p className="text-[10.5px] font-semibold text-[var(--mh-muted)]">
                            {msg.manualPriority ? 'Priority set manually' : msg.classificationReason}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'config' && (
              <div className="space-y-4">
                <GlassCard padding="md" className="space-y-3">
                  <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Active Outbound Email Provider
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Switch outbound transport cleanly without changing application logic. SMTP passwords and API keys stay exclusively inside Supabase Edge Function Secrets (never stored in the frontend or database).
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {PROVIDER_OPTIONS.map((opt) => {
                      const active = statusData?.provider?.provider === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={savingProvider}
                          onClick={() => void handleProviderChange(opt.value)}
                          className={`rounded-[16px] border p-3 text-left transition-colors ${
                            active
                              ? 'border-[var(--mh-primary)] bg-[var(--mh-primary)]/10'
                              : 'border-[var(--mh-line)] bg-[var(--mh-bg)]/60 hover:border-[var(--mh-primary)]/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {opt.label}
                            </span>
                            {active && (
                              <Pill tone="ee" className="!text-[10px]">
                                Active
                              </Pill>
                            )}
                          </div>
                          <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-1 leading-relaxed">
                            {opt.hint}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </GlassCard>

                <GlassCard padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Sender Aliases (@mwalimuhubkenya.co.ke)
                    </h3>
                    <Pill tone="neutral">{aliases.length} configured aliases</Pill>
                  </div>

                  {aliases.length === 0 ? (
                    <EmptyState
                      icon={Mail}
                      title="No aliases returned"
                      description="Check email-admin backend configuration."
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {aliases.map((alias) => {
                        const busy = busyAliasKey === alias.key;
                        return (
                          <div
                            key={alias.key}
                            className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-mono">
                                  {alias.address}
                                </span>
                                <Pill tone={alias.enabled ? 'ee' : 'neutral'} className="!text-[10px]">
                                  {alias.enabled ? 'Enabled' : 'Disabled'}
                                </Pill>
                                <Pill tone={alias.verified ? 'me' : 'ae'} className="!text-[10px]">
                                  {alias.verified ? 'Domain Verified' : 'Unverified'}
                                </Pill>
                              </div>
                              <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                                {alias.display_name} · {alias.purpose}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAliasToggle(alias, { enabled: !alias.enabled })
                                }
                                className="btn-tonal !min-h-[36px] !px-3 !text-[11px]"
                              >
                                {alias.enabled ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAliasToggle(alias, { verified: !alias.verified })
                                }
                                className="btn-tonal !min-h-[36px] !px-3 !text-[11px]"
                              >
                                {alias.verified ? 'Mark unverified' : 'Mark verified'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </GlassCard>
              </div>
            )}

            {activeTab === 'queue' && (
              <div className="space-y-4">
                <GlassCard padding="sm" className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    <input
                      type="search"
                      value={searchRecipient}
                      onChange={(e) => setSearchRecipient(e.target.value)}
                      placeholder="Filter by recipient, subject or ref..."
                      className="w-full !text-xs"
                      aria-label="Filter queue by recipient"
                    />
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter queue by status"
                    >
                      <option value="ALL">All queue statuses</option>
                      {Object.keys(QUEUE_STATUS_META).map((st) => (
                        <option key={st} value={st}>
                          {QUEUE_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={aliasFilter}
                      onChange={(e) => setAliasFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter queue by sender alias"
                    >
                      <option value="ALL">All sender aliases</option>
                      {aliases.map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.address}
                        </option>
                      ))}
                    </select>
                    <select
                      value={templateFilter}
                      onChange={(e) => setTemplateFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter queue by category or template"
                    >
                      <option value="ALL">All templates / categories</option>
                      {templateOptions.map((tpl) => (
                        <option key={tpl} value={tpl}>
                          {tpl}
                        </option>
                      ))}
                    </select>
                    <select
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter queue by priority"
                    >
                      <option value="ALL">All priorities</option>
                      <option value="HIGH">High priority (1–2)</option>
                      <option value="NORMAL">Standard priority (3+)</option>
                    </select>
                    <input
                      type="date"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      className="w-full !text-xs"
                      aria-label="Filter queue by date"
                    />
                  </div>
                </GlassCard>

                {filteredQueue.length === 0 ? (
                  <EmptyState
                    icon={Mail}
                    title="No queued emails match these filters"
                    description="Outbound transactional emails queued via support, announcements, or admin tests appear here."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {filteredQueue.map((item) => {
                      const meta = QUEUE_STATUS_META[item.status] ?? {
                        label: item.status,
                        tone: 'neutral' as PillTone,
                      };
                      const isOtp = isSecurityOtpEmailItem(item);
                      const canRetry =
                        !isOtp && (item.status === 'FAILED' || item.status === 'RETRYING');
                      const canCancel =
                        !isOtp && (item.status === 'QUEUED' || item.status === 'RETRYING');
                      const busy = busyQueueId === item.id;

                      return (
                        <GlassCard key={item.id} padding="md" className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Pill tone={meta.tone} className="!text-[10px]">
                                {meta.label}
                              </Pill>
                              <Pill tone="neutral" className="!text-[10px]">
                                {item.sender_alias}
                              </Pill>
                              {item.template_key && (
                                <Pill tone="me" className="!text-[10px]">
                                  {item.template_key}
                                </Pill>
                              )}
                              {isOtp && (
                                <Pill tone="ae" className="!text-[10px]">
                                  <Lock className="h-3 w-3" aria-hidden="true" />
                                  <span>OTP Protected</span>
                                </Pill>
                              )}
                            </div>
                            <span className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                              {formatShortDate(item.created_at)}
                            </span>
                          </div>

                          <div className="space-y-0.5">
                            <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                              {isOtp ? 'Security verification email (redacted)' : item.subject}
                            </p>
                            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                              To: <span className="font-mono">{item.recipient_email}</span> · Attempts:{' '}
                              {item.attempt_count}/{item.max_attempts}
                            </p>
                            {item.last_error && (
                              <p className="text-[11px] font-bold text-[var(--mh-be)] flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{item.last_error}</span>
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleOpenLogs(item)}
                              className="btn-tonal !min-h-[36px] !px-3 !text-[11px]"
                            >
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Delivery logs</span>
                            </button>

                            {canRetry && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRetryItem(item)}
                                className="btn-tonal !min-h-[36px] !px-3 !text-[11px]"
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Retry send</span>
                              </button>
                            )}

                            {canCancel && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleCancelItem(item)}
                                className="btn-tonal !min-h-[36px] !px-3 !text-[11px] !text-[var(--mh-be)]"
                              >
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Cancel</span>
                              </button>
                            )}

                            {isOtp && (
                              <span className="text-[10px] font-semibold text-[var(--mh-muted)]">
                                Security OTP emails cannot be edited or resent from logs.
                              </span>
                            )}
                          </div>
                        </GlassCard>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Delivery Attempt Logs Sheet */}
        <Sheet
          open={Boolean(logTarget)}
          onClose={() => {
            setLogTarget(null);
            setDeliveryLogs([]);
          }}
          title="Email Delivery Attempt Logs"
          subtitle={logTarget ? `${logTarget.recipient_email} · ${logTarget.sender_alias}` : ''}
        >
          {logTarget && (
            <div className="space-y-3">
              {logsLoading ? (
                <Skeleton variant="card" count={2} />
              ) : deliveryLogs.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No delivery attempts logged yet"
                  description="Attempt details appear here once the email worker dispatches this queued item."
                />
              ) : (
                <div className="space-y-2.5">
                  {deliveryLogs.map((log) => (
                    <GlassCard key={log.id} padding="sm" className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Attempt #{log.attempt_number} · {log.provider ?? 'Unknown provider'}
                        </span>
                        <Pill
                          tone={log.delivery_status === 'SENT' ? 'ee' : 'be'}
                          className="!text-[10px]"
                        >
                          {log.delivery_status}
                        </Pill>
                      </div>
                      {log.provider_message_id && (
                        <p className="text-[11px] font-mono text-[var(--mh-muted)]">
                          Message ID: {log.provider_message_id}
                        </p>
                      )}
                      {log.error_message && (
                        <p className="text-[11px] font-bold text-[var(--mh-be)]">
                          {log.error_message}
                        </p>
                      )}
                      <p className="text-[10px] font-semibold text-[var(--mh-muted)] num">
                        {formatShortDate(log.created_at)}
                      </p>
                    </GlassCard>
                  ))}
                </div>
              )}
            </div>
          )}
        </Sheet>
        {/* Incoming Email Safe Plain-Text Reader Sheet */}
        <Sheet
          open={Boolean(selectedIncoming)}
          onClose={() => setSelectedIncoming(null)}
          title={selectedIncoming?.subject || 'Incoming Message'}
          subtitle={
            selectedIncoming
              ? `From ${selectedIncoming.fromName} <${selectedIncoming.fromAddress}>`
              : ''
          }
        >
          {selectedIncoming && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Pill tone={INCOMING_PRIORITY_META[selectedIncoming.priority].tone}>
                    {INCOMING_PRIORITY_META[selectedIncoming.priority].label}
                  </Pill>
                  <span className="text-[var(--mh-muted)] font-semibold">
                    To: {selectedIncoming.recipientAlias}@mwalimuhubkenya.co.ke · {formatShortDate(selectedIncoming.date)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={updatingIncomingId === selectedIncoming.id}
                  onClick={() =>
                    void handleUpdateIncoming(selectedIncoming, { read: !selectedIncoming.read })
                  }
                  className="btn-tonal !min-h-[34px] !px-3 !text-[11px]"
                >
                  {selectedIncoming.read ? (
                    <>
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark unread</span>
                    </>
                  ) : (
                    <>
                      <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark read</span>
                    </>
                  )}
                </button>
              </div>

              {/* Priority override controls */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-[var(--mh-muted)]">
                  Priority classification ({selectedIncoming.manualPriority ? 'manual override' : selectedIncoming.classificationReason})
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['critical', 'urgent', 'high', 'normal'] as const).map((p) => (
                    <Chip
                      key={p}
                      selected={selectedIncoming.priority === p}
                      onClick={() =>
                        void handleUpdateIncoming(selectedIncoming, { manualPriority: p })
                      }
                    >
                      {INCOMING_PRIORITY_META[p].label}
                    </Chip>
                  ))}
                  {selectedIncoming.manualPriority && (
                    <button
                      type="button"
                      disabled={updatingIncomingId === selectedIncoming.id}
                      onClick={() =>
                        void handleUpdateIncoming(selectedIncoming, { manualPriority: null })
                      }
                      className="text-[11px] font-bold text-[var(--mh-primary)] hover:underline px-1.5"
                    >
                      Reset to auto
                    </button>
                  )}
                </div>
              </div>

              {/* Safe plain-text email body rendered strictly as React text */}
              <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-4 text-[13.5px] leading-relaxed text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-pre-wrap break-words max-h-[420px] overflow-y-auto">
                {selectedIncoming.textBody || 'No readable text content found in this email.'}
              </div>

              {selectedIncoming.attachments.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)] flex items-center gap-1">
                    <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Attachments (metadata only)</span>
                  </p>
                  <div className="space-y-1">
                    {selectedIncoming.attachments.map((att, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--mh-line)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                          {att.filename}
                        </span>
                        <span className="text-[11px] text-[var(--mh-muted)] shrink-0 num">
                          {Math.max(1, Math.round(att.size / 1024))} KB
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
