import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileWarning,
  Headphones,
  LifeBuoy,
  Lock,
  Mail,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Star,
  UserCheck,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { M3PullToRefresh } from '../components/m3/M3PullToRefresh';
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
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  SUPPORT_BUCKET_MISSING_MESSAGE,
  SUPPORT_CATEGORY_OPTIONS,
  SUPPORT_DEPARTMENT_OPTIONS,
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  buildComplaintReferenceLabel,
  createSupportTicket,
  getSupportTicketDetail,
  listCustomerFeedback,
  listSupportTickets,
  replySupportTicket,
  submitTicketFeedback,
  updateSupportTicket,
  type CustomerFeedbackItem,
  type SupportMessageItem,
  type SupportTicketDetailResponse,
  type SupportTicketSummary,
  type TicketCategory,
  type TicketDepartment,
  type TicketPriority,
  type TicketStatus,
} from '../lib/emailService';
import { formatShortDate } from '../lib/learnHelpers';

type SupportTab = 'all' | 'customer_service' | 'complaints' | 'feedback';

const PRIORITY_RANK: Record<TicketPriority, number> = {
  CRITICAL: 0,
  URGENT: 1,
  IMPORTANT: 2,
  NORMAL: 3,
};

const ALL_STATUSES: TicketStatus[] = [
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'WAITING_FOR_USER',
  'RESOLVED',
  'CLOSED',
];

const ALL_PRIORITIES: TicketPriority[] = ['NORMAL', 'IMPORTANT', 'URGENT', 'CRITICAL'];

function isRealEmailAddress(email?: string | null): boolean {
  if (!email) return false;
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

function getCategoryLabel(category: string): string {
  return SUPPORT_CATEGORY_OPTIONS.find((c) => c.value === category)?.label ?? category;
}

function getDepartmentMeta(department: string) {
  return (
    SUPPORT_DEPARTMENT_OPTIONS.find((d) => d.value === department) ?? {
      value: department as TicketDepartment,
      label: department,
      aliasKey: 'supportdesk',
      fallbackAddress: 'supportdesk@mwalimuhubkenya.co.ke',
    }
  );
}

export function SupportCentreScreen() {
  const { user, profile, isPlatformAdmin, schools, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTabParam = searchParams.get('tab');
  const resolvedInitialTab: SupportTab =
    initialTabParam === 'customer_service'
      ? 'customer_service'
      : initialTabParam === 'complaints'
        ? 'complaints'
        : initialTabParam === 'feedback' && isPlatformAdmin
          ? 'feedback'
          : 'all';

  const [activeTab, setActiveTab] = useState<SupportTab>(resolvedInitialTab);

  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TicketPriority>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState<'ALL' | TicketDepartment>('ALL');
  const [schoolFilter, setSchoolFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Customer feedback (admin review tab)
  const [feedbackRows, setFeedbackRows] = useState<CustomerFeedbackItem[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);

  // Compose sheet
  const [composeOpen, setComposeOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('general');
  const [department, setDepartment] = useState<TicketDepartment>('technical');
  const [priority, setPriority] = useState<TicketPriority>('NORMAL');
  const [contactEmail, setContactEmail] = useState(() =>
    isRealEmailAddress(user?.email) ? user!.email! : ''
  );
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastAckBanner, setLastAckBanner] = useState<{
    number: string;
    department: string;
    emailSent: boolean;
  } | null>(null);

  // Ticket detail sheet
  const [selectedSummary, setSelectedSummary] = useState<SupportTicketSummary | null>(null);
  const [ticketDetail, setTicketDetail] = useState<SupportTicketDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);
  const [replying, setReplying] = useState(false);
  const [updatingTicket, setUpdatingTicket] = useState(false);

  // Survey state inside ticket detail
  const [surveyRating, setSurveyRating] = useState<number>(5);
  const [surveyComment, setSurveyComment] = useState('');
  const [submittingSurvey, setSubmittingSurvey] = useState(false);

  useEffect(() => {
    if (isRealEmailAddress(user?.email) && !contactEmail) {
      setContactEmail(user!.email!);
    }
  }, [user?.email, contactEmail]);

  const schoolNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of schools) {
      map.set(s.id, s.name);
    }
    return map;
  }, [schools]);

  const handleTabChange = (nextTab: SupportTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'all') {
      searchParams.delete('tab');
    } else {
      searchParams.set('tab', nextTab);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const openComposeForChannel = (channel: 'support' | 'customer_service' | 'complaint') => {
    if (channel === 'complaint') {
      setCategory('complaint');
      setDepartment('complaints');
      setPriority('IMPORTANT');
    } else if (channel === 'customer_service') {
      setCategory('general');
      setDepartment('customer_service');
      setPriority('NORMAL');
    } else {
      setCategory('technical');
      setDepartment('technical');
      setPriority('NORMAL');
    }
    setComposeOpen(true);
  };

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const effectiveDepartment =
        activeTab === 'customer_service'
          ? 'customer_service'
          : activeTab === 'complaints'
            ? 'complaints'
            : departmentFilter;

      const list = await listSupportTickets({
        status: statusFilter,
        priority: priorityFilter,
        department: effectiveDepartment,
        school_id: isPlatformAdmin ? schoolFilter : undefined,
        search: searchQuery.trim() || undefined,
      });

      const sorted = [...list].sort((a, b) => {
        if (isPlatformAdmin) {
          const rankDiff = (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3);
          if (rankDiff !== 0) return rankDiff;
        }
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });

      setTickets(sorted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load support tickets.';
      setLoadError(msg);
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    departmentFilter,
    isPlatformAdmin,
    priorityFilter,
    schoolFilter,
    searchQuery,
    statusFilter,
    showError,
  ]);

  const loadFeedback = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setFeedbackLoading(true);
    try {
      const rows = await listCustomerFeedback();
      setFeedbackRows(rows);
    } catch (err) {
      showError(err);
    } finally {
      setFeedbackLoading(false);
    }
  }, [isPlatformAdmin, showError]);

  useEffect(() => {
    if (activeTab === 'feedback' && isPlatformAdmin) {
      void loadFeedback();
    } else {
      void loadTickets();
    }
  }, [activeTab, isPlatformAdmin, loadFeedback, loadTickets]);

  const openTicketDetail = useCallback(
    async (ticket: SupportTicketSummary) => {
      setSelectedSummary(ticket);
      setTicketDetail(null);
      setReplyText('');
      setReplyInternal(false);
      setSurveyRating(5);
      setSurveyComment('');
      setDetailLoading(true);
      try {
        const detail = await getSupportTicketDetail(ticket.id);
        setTicketDetail(detail);
        setSelectedSummary(detail.ticket);
      } catch (err) {
        showError(err);
      } finally {
        setDetailLoading(false);
      }
    },
    [showError]
  );

  const visibleTickets = useMemo(() => {
    if (activeTab === 'complaints') {
      return tickets.filter((t) => t.category === 'complaint' || t.department === 'complaints');
    }
    if (activeTab === 'customer_service') {
      return tickets.filter((t) => t.department === 'customer_service');
    }
    return tickets;
  }, [tickets, activeTab]);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const t of visibleTickets) {
      if (t.status === 'OPEN' || t.status === 'ACKNOWLEDGED' || t.status === 'WAITING_FOR_USER') {
        open += 1;
      } else if (t.status === 'IN_PROGRESS') {
        inProgress += 1;
      } else {
        resolved += 1;
      }
    }
    return { open, inProgress, resolved };
  }, [visibleTickets]);

  const schoolOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const s of schools) ids.add(s.id);
    for (const t of tickets) {
      if (t.school_id) ids.add(t.school_id);
    }
    return Array.from(ids);
  }, [schools, tickets]);

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedSubject = subject.trim();
    const trimmedDesc = description.trim();
    if (trimmedSubject.length < 3) {
      showError('Subject must be at least 3 characters.');
      return;
    }
    if (trimmedDesc.length < 5) {
      showError('Please provide at least a short description (5+ characters).');
      return;
    }
    if (contactEmail.trim() && !isRealEmailAddress(contactEmail)) {
      showError('Enter a valid reply email address or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await createSupportTicket({
        subject: trimmedSubject,
        description: trimmedDesc,
        category,
        department,
        priority,
        contact_email: contactEmail.trim() || undefined,
        school_id: activeSchoolId || profile?.school_id || undefined,
      });

      setSubject('');
      setDescription('');
      setComposeOpen(false);
      setLastAckBanner({
        number: result.ticket.number,
        department: result.ticket.department,
        emailSent: result.acknowledgment_email,
      });
      showSuccess(
        `Ticket ${result.ticket.number} created${result.acknowledgment_email ? ' and email acknowledgment queued' : ''}.`
      );
      await loadTickets();
    } catch (err) {
      showError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    const activeTicket = ticketDetail?.ticket ?? selectedSummary;
    if (!activeTicket || !replyText.trim()) return;
    setReplying(true);
    try {
      await replySupportTicket({
        ticket_id: activeTicket.id,
        body: replyText.trim(),
        internal: isPlatformAdmin ? replyInternal : false,
      });
      setReplyText('');
      setReplyInternal(false);
      showSuccess(
        replyInternal ? 'Internal admin note saved.' : 'Reply posted and notification queued.'
      );
      const updated = await getSupportTicketDetail(activeTicket.id);
      setTicketDetail(updated);
      setSelectedSummary(updated.ticket);
      await loadTickets();
    } catch (err) {
      showError(err);
    } finally {
      setReplying(false);
    }
  };

  const handleAdminUpdate = async (patch: {
    status?: TicketStatus;
    priority?: TicketPriority;
    assigned_to?: string | null;
    department?: TicketDepartment;
  }) => {
    const activeTicket = ticketDetail?.ticket ?? selectedSummary;
    if (!activeTicket || !isPlatformAdmin) return;
    setUpdatingTicket(true);
    try {
      await updateSupportTicket({
        ticket_id: activeTicket.id,
        ...patch,
      });
      const updated = await getSupportTicketDetail(activeTicket.id);
      setTicketDetail(updated);
      setSelectedSummary(updated.ticket);
      await loadTickets();
      showSuccess('Ticket updated.');
    } catch (err) {
      showError(err);
    } finally {
      setUpdatingTicket(false);
    }
  };

  const handleSubmitSurvey = async (e: FormEvent) => {
    e.preventDefault();
    const activeTicket = ticketDetail?.ticket ?? selectedSummary;
    if (!activeTicket) return;
    setSubmittingSurvey(true);
    try {
      await submitTicketFeedback({
        ticket_id: activeTicket.id,
        rating: surveyRating,
        comment: surveyComment.trim() || undefined,
      });
      const updated = await getSupportTicketDetail(activeTicket.id);
      setTicketDetail(updated);
      showSuccess('Thank you! Your post-resolution feedback has been recorded.');
    } catch (err) {
      showError(err);
    } finally {
      setSubmittingSurvey(false);
    }
  };

  const activeTicket = ticketDetail?.ticket ?? selectedSummary;
  const activeMessages: SupportMessageItem[] = useMemo(() => {
    const msgs = ticketDetail?.messages ?? [];
    if (isPlatformAdmin) return msgs;
    return msgs.filter((m) => !m.internal);
  }, [ticketDetail?.messages, isPlatformAdmin]);

  const feedbackAverage = useMemo(() => {
    if (feedbackRows.length === 0) return null;
    const sum = feedbackRows.reduce((acc, row) => acc + Number(row.rating || 0), 0);
    return (sum / feedbackRows.length).toFixed(1);
  }, [feedbackRows]);

  const showSurveyCard = Boolean(
    activeTicket &&
      (activeTicket.status === 'RESOLVED' || activeTicket.status === 'CLOSED') &&
      (!isPlatformAdmin || ticketDetail?.feedback)
  );

  return (
    <M3PullToRefresh
      onRefresh={activeTab === 'feedback' && isPlatformAdmin ? loadFeedback : loadTickets}
    >
      <div className="space-y-4 pb-24 min-w-0">
        {/* Header Card */}
        <GlassCard
          as="section"
          padding="md"
          className="space-y-3.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="h-11 w-11 rounded-[14px] bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white inline-flex items-center justify-center shrink-0">
              {isPlatformAdmin ? (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              ) : activeTab === 'complaints' ? (
                <FileWarning className="h-5 w-5" aria-hidden="true" />
              ) : activeTab === 'customer_service' ? (
                <Headphones className="h-5 w-5" aria-hidden="true" />
              ) : (
                <LifeBuoy className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug break-words">
                {isPlatformAdmin
                  ? 'Platform Admin Support, Service & Complaints Desk'
                  : 'Support, Customer Service & Complaints'}
              </h2>
              <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5 leading-relaxed break-words">
                {isPlatformAdmin
                  ? 'Triage technical support, customer service, formal complaints, email acknowledgments, and post-resolution surveys.'
                  : 'Track ticket numbers, contact Customer Service, or lodge a formal complaint with automatic email acknowledgment.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end sm:shrink-0">
            <button
              type="button"
              onClick={() =>
                void (activeTab === 'feedback' && isPlatformAdmin ? loadFeedback() : loadTickets())
              }
              className="btn-tonal !min-h-[44px] !px-3.5 !text-xs shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || feedbackLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() =>
                openComposeForChannel(
                  activeTab === 'complaints'
                    ? 'complaint'
                    : activeTab === 'customer_service'
                      ? 'customer_service'
                      : 'support'
                )
              }
              className="btn-primary !min-h-[44px] !px-4 !text-xs flex-1 sm:flex-initial whitespace-nowrap"
            >
              <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {activeTab === 'complaints'
                  ? 'Submit complaint'
                  : activeTab === 'customer_service'
                    ? 'Contact Customer Service'
                    : 'New support ticket'}
              </span>
            </button>
          </div>
        </GlassCard>

        {/* Channel Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <Chip selected={activeTab === 'all'} onClick={() => handleTabChange('all')}>
            Support Desk
          </Chip>
          <Chip
            selected={activeTab === 'customer_service'}
            onClick={() => handleTabChange('customer_service')}
          >
            Customer Service
          </Chip>
          <Chip
            selected={activeTab === 'complaints'}
            onClick={() => handleTabChange('complaints')}
          >
            Complaints Desk
          </Chip>
          {isPlatformAdmin && (
            <Chip
              selected={activeTab === 'feedback'}
              onClick={() => handleTabChange('feedback')}
            >
              Customer Feedback
            </Chip>
          )}
        </div>

        {/* Dedicated channel context banner */}
        {activeTab === 'customer_service' && (
          <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Headphones className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <p className="text-xs font-semibold text-[var(--mh-text)]">
                Routed to{' '}
                <span className="font-extrabold">customerservice@mwalimuhubkenya.co.ke</span> for
                billing, wallet, school onboarding, and general assistance.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openComposeForChannel('customer_service')}
              className="btn-tonal !min-h-[38px] !px-3 !text-xs shrink-0"
            >
              Message Customer Service
            </button>
          </GlassCard>
        )}

        {activeTab === 'complaints' && (
          <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileWarning className="h-4 w-4 text-[var(--mh-be)] shrink-0" aria-hidden="true" />
              <p className="text-xs font-semibold text-[var(--mh-text)]">
                Formal complaints receive a tracked reference number (<span className="font-mono">MH-SUP-...</span>) and are handled by{' '}
                <span className="font-extrabold">complaints@mwalimuhubkenya.co.ke</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openComposeForChannel('complaint')}
              className="btn-tonal !min-h-[38px] !px-3 !text-xs shrink-0"
            >
              Lodge formal complaint
            </button>
          </GlassCard>
        )}

        {/* Recent creation acknowledgment banner */}
        {lastAckBanner && (
          <GlassCard
            padding="sm"
            className="border border-[var(--mh-ee)]/35 bg-[var(--mh-ee-bg)]/40 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-text)]">
              <Mail className="h-4 w-4 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
              <span>
                Reference <strong className="font-mono">{lastAckBanner.number}</strong> submitted to{' '}
                <strong>{getDepartmentMeta(lastAckBanner.department).fallbackAddress}</strong>.
                {lastAckBanner.emailSent
                  ? ' Automated acknowledgment email queued.'
                  : ' Track updates right here in your inbox.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastAckBanner(null)}
              className="text-xs font-bold text-[var(--mh-muted)] hover:text-[var(--mh-text)]"
            >
              Dismiss
            </button>
          </GlassCard>
        )}

        {/* Feedback Review View (Admin only) */}
        {activeTab === 'feedback' && isPlatformAdmin ? (
          <div className="space-y-4">
            <StatGrid columns={2}>
              <StatTile icon={Star} label="Surveys received" value={feedbackRows.length} />
              <StatTile
                icon={CheckCircle2}
                label="Average score"
                value={feedbackAverage ? `${feedbackAverage} / 5` : '—'}
                gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
              />
            </StatGrid>

            {feedbackLoading && feedbackRows.length === 0 ? (
              <Skeleton variant="card" count={3} />
            ) : feedbackRows.length === 0 ? (
              <EmptyState
                icon={Star}
                title="No customer feedback surveys yet"
                description="Post-resolution ratings submitted by schools, teachers, and learners appear here."
              />
            ) : (
              <div className="space-y-3">
                {feedbackRows.map((item) => (
                  <GlassCard key={item.id} padding="md" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`h-4 w-4 ${
                              n <= item.rating
                                ? 'text-[#d9a21b] fill-[#d9a21b]'
                                : 'text-[var(--mh-muted)]/40'
                            }`}
                            aria-hidden="true"
                          />
                        ))}
                        <span className="ml-1.5 text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {item.rating}/5
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                        {formatShortDate(item.created_at)}
                      </span>
                    </div>
                    {item.comment ? (
                      <p className="text-xs sm:text-sm text-[var(--mh-text)] leading-relaxed">
                        {item.comment}
                      </p>
                    ) : (
                      <p className="text-xs italic text-[var(--mh-muted)]">No written comment.</p>
                    )}
                    <p className="text-[11px] font-mono text-[var(--mh-muted)]">
                      Ticket ID: {item.ticket_id}
                    </p>
                  </GlassCard>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Summary Stats */}
            <StatGrid columns={3}>
              <StatTile icon={LifeBuoy} label="Open / Active" value={counts.open} />
              <StatTile
                icon={Clock}
                label="In progress"
                value={counts.inProgress}
                gradientClass="bg-gradient-to-b from-[#d9a21b] to-[#b58107]"
              />
              <StatTile
                icon={CheckCircle2}
                label="Resolved"
                value={counts.resolved}
                gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
              />
            </StatGrid>

            {/* Filter Bar */}
            <GlassCard padding="sm" className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Chip
                  selected={statusFilter === 'ALL'}
                  onClick={() => setStatusFilter('ALL')}
                >
                  All statuses
                </Chip>
                {ALL_STATUSES.map((st) => (
                  <Chip
                    key={st}
                    selected={statusFilter === st}
                    onClick={() => setStatusFilter(st)}
                  >
                    {TICKET_STATUS_META[st].label}
                  </Chip>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="relative">
                  <Search
                    className="h-3.5 w-3.5 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search MH-SUP- or subject..."
                    className="w-full !pl-8 !text-xs"
                    aria-label="Search tickets"
                  />
                </div>

                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | TicketPriority)}
                  className="w-full !text-xs"
                  aria-label="Filter by urgency"
                >
                  <option value="ALL">All urgency levels</option>
                  {ALL_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {TICKET_PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>

                {activeTab === 'all' && (
                  <select
                    value={departmentFilter}
                    onChange={(e) =>
                      setDepartmentFilter(e.target.value as 'ALL' | TicketDepartment)
                    }
                    className="w-full !text-xs"
                    aria-label="Filter by department"
                  >
                    <option value="ALL">All departments</option>
                    {SUPPORT_DEPARTMENT_OPTIONS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                )}

                {isPlatformAdmin && (
                  <select
                    value={schoolFilter}
                    onChange={(e) => setSchoolFilter(e.target.value)}
                    className="w-full !text-xs"
                    aria-label="Filter by school"
                  >
                    <option value="ALL">All schools</option>
                    {schoolOptions.map((id) => (
                      <option key={id} value={id}>
                        {schoolNameMap.get(id) ?? id}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </GlassCard>

            {loadError && (
              <GlassCard padding="sm" className="border border-[var(--mh-be)]/35 bg-[var(--mh-be-bg)]/40">
                <p className="text-xs font-bold text-[var(--mh-be)]">{loadError}</p>
              </GlassCard>
            )}

            {/* Tickets List */}
            {loading && visibleTickets.length === 0 ? (
              <Skeleton variant="card" count={3} />
            ) : visibleTickets.length === 0 ? (
              <EmptyState
                icon={activeTab === 'complaints' ? FileWarning : LifeBuoy}
                title={
                  activeTab === 'complaints'
                    ? 'No complaints logged'
                    : isPlatformAdmin
                      ? 'No support tickets match these filters'
                      : 'No support tickets yet'
                }
                description={
                  activeTab === 'complaints'
                    ? 'Formal complaints get a tracked MH-SUP reference and review from our Complaints Desk.'
                    : 'Create a ticket whenever you need Platform Admin, Technical Support, or Customer Service help.'
                }
                action={
                  <button
                    type="button"
                    onClick={() =>
                      openComposeForChannel(
                        activeTab === 'complaints'
                          ? 'complaint'
                          : activeTab === 'customer_service'
                            ? 'customer_service'
                            : 'support'
                      )
                    }
                    className="btn-primary !min-h-[44px] !px-4 !text-xs"
                  >
                    <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {activeTab === 'complaints'
                        ? 'Submit formal complaint'
                        : 'Create support ticket'}
                    </span>
                  </button>
                }
              />
            ) : (
              <div className="space-y-3">
                {visibleTickets.map((t) => {
                  const statusMeta = TICKET_STATUS_META[t.status] ?? {
                    label: t.status,
                    tone: 'neutral' as PillTone,
                  };
                  const priorityMeta = TICKET_PRIORITY_META[t.priority] ?? {
                    label: t.priority,
                    tone: 'neutral' as PillTone,
                  };
                  const deptMeta = getDepartmentMeta(t.department);
                  const schoolLabel = t.school_id ? schoolNameMap.get(t.school_id) : null;

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => void openTicketDetail(t)}
                      className="w-full text-left block"
                    >
                      <GlassCard
                        padding="md"
                        className="space-y-2 hover:border-[var(--mh-primary)]/40 transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] font-extrabold text-[var(--mh-primary)]">
                              {buildComplaintReferenceLabel(t.number)}
                            </span>
                            <Pill tone={statusMeta.tone} className="!text-[10px]">
                              {statusMeta.label}
                            </Pill>
                            <Pill tone={priorityMeta.tone} className="!text-[10px]">
                              {priorityMeta.label}
                            </Pill>
                            <Pill tone="neutral" className="!text-[10px]">
                              {deptMeta.label}
                            </Pill>
                          </div>
                          <span className="text-[11px] font-semibold text-[var(--mh-muted)] num shrink-0">
                            {formatShortDate(t.updated_at)}
                          </span>
                        </div>

                        <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] break-words">
                          {t.subject}
                        </h3>

                        <div className="flex flex-col min-[460px]:flex-row min-[460px]:items-center justify-between gap-1.5 pt-0.5 text-[11px] font-semibold text-[var(--mh-muted)]">
                          <span className="truncate">
                            {getCategoryLabel(t.category)} · {t.user_role}
                            {schoolLabel ? ` · ${schoolLabel}` : ''}
                            {t.assigned_to ? ' · Assigned' : ''}
                          </span>
                          <span className="text-[var(--mh-primary)] font-bold shrink-0">
                            Open thread ›
                          </span>
                        </div>
                      </GlassCard>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Compose Support / Customer Service / Complaint Ticket Sheet */}
        <Sheet
          open={composeOpen}
          onClose={() => {
            if (!submitting) setComposeOpen(false);
          }}
          title={
            category === 'complaint'
              ? 'Submit Formal Complaint'
              : department === 'customer_service'
                ? 'Contact Customer Service'
                : 'New Support Ticket'
          }
          subtitle={`Routed to ${getDepartmentMeta(department).fallbackAddress} with reference number`}
        >
          <form onSubmit={handleCreateTicket} className="space-y-3.5" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="support-subject" className="mh-label block">
                Subject
              </label>
              <input
                id="support-subject"
                type="text"
                required
                maxLength={150}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={
                  category === 'complaint'
                    ? 'Brief summary of your formal complaint'
                    : 'e.g. Exam portal link help or M-Pesa wallet credit check'
                }
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="support-category" className="mh-label block">
                  Category
                </label>
                <select
                  id="support-category"
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value as TicketCategory;
                    setCategory(nextCat);
                    const matched = SUPPORT_CATEGORY_OPTIONS.find((c) => c.value === nextCat);
                    if (matched) setDepartment(matched.defaultDepartment);
                  }}
                  className="w-full"
                >
                  {SUPPORT_CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="support-department" className="mh-label block">
                  Department
                </label>
                <select
                  id="support-department"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value as TicketDepartment)}
                  className="w-full"
                >
                  {SUPPORT_DEPARTMENT_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="support-priority" className="mh-label block">
                  Priority
                </label>
                <select
                  id="support-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TicketPriority)}
                  className="w-full"
                >
                  {ALL_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {TICKET_PRIORITY_META[p].label} — {TICKET_PRIORITY_META[p].description}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="support-contact-email" className="mh-label block">
                  Reply email (optional)
                </label>
                <input
                  id="support-contact-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="name@school.ac.ke"
                  className="w-full"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="support-description" className="mh-label block">
                Description
              </label>
              <textarea
                id="support-description"
                required
                rows={4}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share clear steps, admission/reference numbers, or dates so our team can respond quickly..."
                className="w-full"
              />
            </div>

            <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 flex items-start gap-2 text-[11px] font-semibold text-[var(--mh-muted)]">
              <Paperclip className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{SUPPORT_BUCKET_MISSING_MESSAGE}</span>
            </div>

            <SaveButton
              type="submit"
              saving={submitting}
              idleLabel={
                category === 'complaint'
                  ? 'Submit formal complaint'
                  : 'Send & generate reference number'
              }
              savingLabel="Submitting..."
              icon={<Send className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            />
          </form>
        </Sheet>

        {/* Ticket Thread, Admin Controls & Post-Resolution Survey Sheet */}
        <Sheet
          open={Boolean(selectedSummary)}
          onClose={() => {
            if (!replying && !updatingTicket && !submittingSurvey) {
              setSelectedSummary(null);
              setTicketDetail(null);
              setReplyText('');
            }
          }}
          title={
            activeTicket
              ? `${activeTicket.number} · ${activeTicket.subject}`
              : 'Support thread'
          }
          subtitle={
            activeTicket
              ? `${getDepartmentMeta(activeTicket.department).fallbackAddress} · ${getCategoryLabel(activeTicket.category)}`
              : ''
          }
        >
          {activeTicket && (
            <div className="space-y-4">
              {detailLoading ? (
                <Skeleton variant="card" count={2} />
              ) : (
                <>
                  {/* Status, Priority & Metadata */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Pill tone={TICKET_STATUS_META[activeTicket.status]?.tone ?? 'neutral'}>
                        {TICKET_STATUS_META[activeTicket.status]?.label ?? activeTicket.status}
                      </Pill>
                      <Pill tone={TICKET_PRIORITY_META[activeTicket.priority]?.tone ?? 'neutral'}>
                        {TICKET_PRIORITY_META[activeTicket.priority]?.label ?? activeTicket.priority}
                      </Pill>
                      <Pill tone="neutral">{getDepartmentMeta(activeTicket.department).label}</Pill>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                      Opened {formatShortDate(activeTicket.created_at)}
                    </span>
                  </div>

                  {/* Platform Admin Triage Controls */}
                  {isPlatformAdmin && (
                    <GlassCard padding="sm" className="space-y-3 bg-[var(--mh-bg)]/60">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-1.5">
                          <ShieldCheck className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                          <span>Admin triage controls</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={updatingTicket || activeTicket.assigned_to === profile?.id}
                            onClick={() =>
                              void handleAdminUpdate({ assigned_to: profile?.id ?? null })
                            }
                            className="btn-tonal !min-h-[34px] !px-2.5 !text-[11px]"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {activeTicket.assigned_to === profile?.id
                                ? 'Assigned to you'
                                : 'Assign to me'}
                            </span>
                          </button>
                          {activeTicket.priority !== 'CRITICAL' && (
                            <button
                              type="button"
                              disabled={updatingTicket}
                              onClick={() =>
                                void handleAdminUpdate({
                                  priority:
                                    activeTicket.priority === 'URGENT' ? 'CRITICAL' : 'URGENT',
                                })
                              }
                              className="btn-tonal !min-h-[34px] !px-2.5 !text-[11px] !text-[var(--mh-be)]"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {activeTicket.priority === 'URGENT'
                                  ? 'Escalate to Critical'
                                  : 'Escalate Urgent'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label htmlFor="admin-ticket-status" className="mh-label block mb-1">
                            Status
                          </label>
                          <select
                            id="admin-ticket-status"
                            disabled={updatingTicket}
                            value={activeTicket.status}
                            onChange={(e) =>
                              void handleAdminUpdate({ status: e.target.value as TicketStatus })
                            }
                            className="w-full !text-xs"
                          >
                            {ALL_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {TICKET_STATUS_META[st].label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="admin-ticket-priority" className="mh-label block mb-1">
                            Priority
                          </label>
                          <select
                            id="admin-ticket-priority"
                            disabled={updatingTicket}
                            value={activeTicket.priority}
                            onChange={(e) =>
                              void handleAdminUpdate({
                                priority: e.target.value as TicketPriority,
                              })
                            }
                            className="w-full !text-xs"
                          >
                            {ALL_PRIORITIES.map((p) => (
                              <option key={p} value={p}>
                                {TICKET_PRIORITY_META[p].label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="admin-ticket-dept" className="mh-label block mb-1">
                            Department
                          </label>
                          <select
                            id="admin-ticket-dept"
                            disabled={updatingTicket}
                            value={activeTicket.department}
                            onChange={(e) =>
                              void handleAdminUpdate({
                                department: e.target.value as TicketDepartment,
                              })
                            }
                            className="w-full !text-xs"
                          >
                            {SUPPORT_DEPARTMENT_OPTIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </GlassCard>
                  )}

                  {/* Initial description + attachment metadata */}
                  {activeTicket.description && (
                    <div className="rounded-[16px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--mh-muted)]">
                        <span>
                          Original submission ({activeTicket.user_role}
                          {activeTicket.contact_email ? ` · ${activeTicket.contact_email}` : ''})
                        </span>
                        <span className="num">{formatShortDate(activeTicket.created_at)}</span>
                      </div>
                      <p className="text-sm text-[var(--mh-text)] whitespace-pre-wrap leading-relaxed">
                        {activeTicket.description}
                      </p>
                      {Array.isArray(activeTicket.attachments) &&
                        activeTicket.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {activeTicket.attachments.map((att, idx) => (
                              <Pill key={`${att.name}-${idx}`} tone="neutral" className="!text-[10px]">
                                <Paperclip className="h-3 w-3" aria-hidden="true" />
                                <span>{att.name}</span>
                              </Pill>
                            ))}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Conversation Thread */}
                  <div className="space-y-2.5 max-h-[38vh] overflow-y-auto pr-1">
                    {activeMessages.length === 0 ? (
                      <p className="text-xs font-semibold text-[var(--mh-muted)] px-1">
                        No replies yet. Any update from support will notify you by email if enabled in Account Settings.
                      </p>
                    ) : (
                      activeMessages.map((msg) => {
                        const isStaff = msg.sender_role === 'admin' || msg.sender_role === 'staff';
                        return (
                          <div
                            key={msg.id}
                            className={`rounded-[16px] p-3.5 space-y-1 border ${
                              msg.internal
                                ? 'bg-[#d9a21b]/12 border-[#d9a21b]/35 ml-3'
                                : isStaff
                                  ? 'bg-[#0038c7]/8 border-[#0038c7]/25 ml-3'
                                  : 'bg-[var(--mh-bg)] border-[var(--mh-line)] mr-3'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                              <span
                                className={`inline-flex items-center gap-1.5 ${
                                  msg.internal
                                    ? 'text-[#9a6e04] dark:text-[#f6c445]'
                                    : isStaff
                                      ? 'text-[var(--mh-primary)]'
                                      : 'text-[var(--mh-muted)]'
                                }`}
                              >
                                {msg.internal && <Lock className="h-3 w-3" aria-hidden="true" />}
                                <span>
                                  {msg.internal
                                    ? 'Internal staff note'
                                    : isStaff
                                      ? 'Platform Support'
                                      : 'Submitter'}
                                </span>
                              </span>
                              <span className="text-[var(--mh-muted)] num">
                                {formatShortDate(msg.created_at)}
                              </span>
                            </div>
                            <p className="text-sm text-[var(--mh-text)] whitespace-pre-wrap leading-relaxed">
                              {msg.body}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Post-Resolution Feedback Survey */}
                  {showSurveyCard && (
                    <GlassCard
                      padding="md"
                      className="space-y-3 border border-[#d9a21b]/35 bg-[#d9a21b]/8"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Star className="h-4 w-4 text-[#d9a21b] fill-[#d9a21b]" aria-hidden="true" />
                          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            Post-resolution feedback survey
                          </h4>
                        </div>
                        <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          feedback@mwalimuhubkenya.co.ke
                        </span>
                      </div>

                      {ticketDetail?.feedback ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`h-4 w-4 ${
                                  n <= ticketDetail.feedback!.rating
                                    ? 'text-[#d9a21b] fill-[#d9a21b]'
                                    : 'text-[var(--mh-muted)]/35'
                                }`}
                                aria-hidden="true"
                              />
                            ))}
                            <span className="ml-1.5 text-xs font-extrabold text-[var(--mh-text)]">
                              Rated {ticketDetail.feedback.rating}/5
                            </span>
                          </div>
                          {ticketDetail.feedback.comment && (
                            <p className="text-xs text-[var(--mh-text)]">
                              {ticketDetail.feedback.comment}
                            </p>
                          )}
                          <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                            Submitted {formatShortDate(ticketDetail.feedback.created_at)}
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitSurvey} className="space-y-2.5">
                          <p className="text-xs font-semibold text-[var(--mh-muted)]">
                            How satisfied are you with how ticket {activeTicket.number} was resolved?
                          </p>
                          <div className="flex items-center gap-1.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setSurveyRating(n)}
                                className={`h-9 w-9 rounded-[10px] border inline-flex items-center justify-center transition-colors ${
                                  n <= surveyRating
                                    ? 'border-[#d9a21b] bg-[#d9a21b]/18 text-[#9a6e04] dark:text-[#f6c445]'
                                    : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-muted)]'
                                }`}
                                aria-label={`Rate ${n} out of 5`}
                              >
                                <Star
                                  className={`h-4 w-4 ${n <= surveyRating ? 'fill-current' : ''}`}
                                  aria-hidden="true"
                                />
                              </button>
                            ))}
                          </div>
                          <textarea
                            rows={2}
                            value={surveyComment}
                            onChange={(e) => setSurveyComment(e.target.value)}
                            placeholder="Optional feedback on response speed or helpfulness..."
                            className="w-full !text-xs"
                          />
                          <SaveButton
                            type="submit"
                            saving={submittingSurvey}
                            idleLabel="Submit feedback"
                            savingLabel="Saving..."
                            className="w-full"
                          />
                        </form>
                      )}
                    </GlassCard>
                  )}

                  {/* Reply Composer */}
                  {activeTicket.status !== 'CLOSED' && (
                    <form
                      onSubmit={handleSendReply}
                      className="space-y-2.5 border-t border-[var(--mh-line)] pt-3"
                      noValidate
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="support-reply-input" className="mh-label">
                          {isPlatformAdmin ? 'Post response' : 'Add follow-up message'}
                        </label>
                        {isPlatformAdmin && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--mh-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={replyInternal}
                              onChange={(e) => setReplyInternal(e.target.checked)}
                              className="h-3.5 w-3.5 accent-[var(--mh-primary)]"
                            />
                            <span>Internal note (admin only)</span>
                          </label>
                        )}
                      </div>
                      <textarea
                        id="support-reply-input"
                        rows={3}
                        required
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={
                          replyInternal
                            ? 'Write an internal note visible only to platform staff...'
                            : 'Write a reply...'
                        }
                        className="w-full"
                      />
                      <SaveButton
                        type="submit"
                        saving={replying}
                        idleLabel={replyInternal ? 'Save internal note' : 'Send reply'}
                        savingLabel="Sending..."
                        icon={<Send className="h-4 w-4" aria-hidden="true" />}
                        className="w-full"
                      />
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
