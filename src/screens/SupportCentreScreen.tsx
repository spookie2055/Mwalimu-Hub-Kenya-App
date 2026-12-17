import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  LifeBuoy,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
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
import { formatShortDate } from '../lib/learnHelpers';
import { supabase } from '../lib/supabase';

interface SupportReply {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  isPlatformAdmin: boolean;
  message: string;
  ts: number;
}

interface SupportTicket {
  id: string;
  schoolId: string;
  schoolName: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderRole: string;
  category: string;
  priority: 'normal' | 'high' | 'urgent';
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: number;
  updatedAt: number;
  replies: SupportReply[];
}

const STATUS_META: Record<SupportTicket['status'], { label: string; tone: PillTone }> = {
  open: { label: 'Open', tone: 'ae' },
  in_progress: { label: 'In Progress', tone: 'me' },
  resolved: { label: 'Resolved', tone: 'ee' },
};

const CATEGORIES = [
  'General help',
  'App update / APK',
  'SMS & Payments',
  'Exam results & Portal',
  'Bug report',
  'Account & Login',
];

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in required.');
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(anonKey ? { 'x-supabase-apikey': anonKey } : {}),
  };
}

export function SupportCentreScreen() {
  const { profile, isPlatformAdmin, activeSchool, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicket['status']>('all');

  // [UX] Collapsed compose support ticket form opened via modal/sheet
  const [composeOpen, setComposeOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Thread viewer & reply sheet
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support/tickets', { headers });
      const data = (await res.json().catch(() => ({}))) as {
        tickets?: SupportTicket[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load support tickets.');
      const next = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(next);
      setSelectedTicket((prev) =>
        prev ? next.find((t) => t.id === prev.id) ?? null : null
      );
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const t of tickets) {
      if (t.status === 'open') open += 1;
      else if (t.status === 'in_progress') inProgress += 1;
      else resolved += 1;
    }
    return { open, inProgress, resolved };
  }, [tickets]);

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      showError('Enter a subject and description of how we can help.');
      return;
    }
    setSubmitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject: subject.trim(),
          category,
          priority,
          message: message.trim(),
          schoolId: activeSchoolId || profile?.school_id || 'platform',
          schoolName: activeSchool?.name || 'Mwalimu Hub School',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ticket?: SupportTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || 'Could not send support message.');
      }
      setSubject('');
      setMessage('');
      setPriority('normal');
      setComposeOpen(false);
      showSuccess('Message sent directly to the Platform Admin.');
      await loadTickets();
    } catch (err) {
      showError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setReplying(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(selectedTicket.id)}/reply`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: replyText.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ticket?: SupportTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || 'Could not send reply.');
      }
      setReplyText('');
      setSelectedTicket(data.ticket);
      setTickets((prev) =>
        prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t))
      );
      showSuccess('Reply sent.');
    } catch (err) {
      showError(err);
    } finally {
      setReplying(false);
    }
  };

  const handleStatusChange = async (
    ticketId: string,
    nextStatus: SupportTicket['status']
  ) => {
    setUpdatingStatus(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ticket?: SupportTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || 'Could not update status.');
      }
      setSelectedTicket(data.ticket);
      setTickets((prev) =>
        prev.map((t) => (t.id === data.ticket!.id ? data.ticket! : t))
      );
      showSuccess(`Ticket marked ${STATUS_META[nextStatus].label}.`);
    } catch (err) {
      showError(err);
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <M3PullToRefresh onRefresh={loadTickets}>
      <div className="space-y-4 pb-24 min-w-0">
        {/* Header Card */}
        <GlassCard as="section" padding="md" className="space-y-3.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="h-11 w-11 rounded-[14px] bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white inline-flex items-center justify-center shrink-0">
              {isPlatformAdmin ? (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              ) : (
                <LifeBuoy className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug break-words">
                {isPlatformAdmin ? 'Platform Admin Support Inbox' : 'Support Centre'}
              </h2>
              <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5 leading-relaxed break-words">
                {isPlatformAdmin
                  ? 'Review customer support messages from schools, reply, and resolve issues.'
                  : 'Send questions, bug reports, or update requests straight to the Platform Admin.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end sm:shrink-0">
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="btn-tonal !min-h-[44px] !px-3.5 !text-xs shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="btn-primary !min-h-[44px] !px-4 !text-xs flex-1 sm:flex-initial whitespace-nowrap"
            >
              <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>New support message</span>
            </button>
          </div>
        </GlassCard>

        {/* Summary Stats */}
        <StatGrid columns={3}>
          <StatTile icon={LifeBuoy} label="Open" value={counts.open} />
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

        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
            <Chip
              key={st}
              selected={statusFilter === st}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all' ? 'All' : STATUS_META[st].label}
            </Chip>
          ))}
        </div>

        {/* Tickets List */}
        {loading && tickets.length === 0 ? (
          <Skeleton variant="card" count={3} />
        ) : filteredTickets.length === 0 ? (
          <EmptyState
            icon={LifeBuoy}
            title={
              isPlatformAdmin
                ? 'No support messages in this view'
                : 'No support messages yet'
            }
            description={
              isPlatformAdmin
                ? 'Messages submitted by schools, teachers, or learners appear here.'
                : 'Tap "New support message" whenever you need Platform Admin assistance.'
            }
            action={
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="btn-primary !min-h-[44px] !px-4 !text-xs"
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                <span>Message Platform Admin</span>
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredTickets.map((t) => {
              const meta = STATUS_META[t.status];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTicket(t)}
                  className="w-full text-left block"
                >
                  <GlassCard
                    padding="md"
                    className="space-y-2 hover:border-[var(--mh-primary)]/40 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <Pill tone={meta.tone} className="!text-[10px]">
                          {meta.label}
                        </Pill>
                        <Pill tone="neutral" className="!text-[10px]">
                          {t.category}
                        </Pill>
                        {t.priority !== 'normal' && (
                          <Pill tone="be" className="!text-[10px] uppercase">
                            {t.priority}
                          </Pill>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--mh-muted)] num shrink-0">
                        {formatShortDate(t.updatedAt)}
                      </span>
                    </div>

                    <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] break-words">
                      {t.subject}
                    </h3>
                    <p className="text-xs text-[var(--mh-muted)] line-clamp-2 break-words">
                      {t.message}
                    </p>

                    <div className="flex flex-col min-[440px]:flex-row min-[440px]:items-center justify-between gap-1.5 pt-1 text-[11px] font-semibold text-[var(--mh-muted)]">
                      <span className="truncate">
                        {t.senderName} ({t.senderRole}) · {t.schoolName}
                      </span>
                      <span className="text-[var(--mh-primary)] font-bold shrink-0">
                        {t.replies.length}{' '}
                        {t.replies.length === 1 ? 'reply' : 'replies'} ›
                      </span>
                    </div>
                  </GlassCard>
                </button>
              );
            })}
          </div>
        )}

        {/* [UX] Collapsed Compose Support Message Sheet */}
        <Sheet
          open={composeOpen}
          onClose={() => {
            if (!submitting) setComposeOpen(false);
          }}
          title="Message Platform Admin"
          subtitle="Customer Support Centre · Sent directly to Platform Admin"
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
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Approve latest APK update or help with SMS balance"
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="support-category" className="mh-label block">
                  Topic
                </label>
                <select
                  id="support-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="support-priority" className="mh-label block">
                  Urgency
                </label>
                <select
                  id="support-priority"
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as 'normal' | 'high' | 'urgent')
                  }
                  className="w-full"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="support-message" className="mh-label block">
                How can Platform Admin help?
              </label>
              <textarea
                id="support-message"
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what you need the Platform Admin to check or do..."
                className="w-full"
              />
            </div>

            <SaveButton
              type="submit"
              saving={submitting}
              idleLabel="Send to Platform Admin"
              savingLabel="Sending..."
              icon={<Send className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            />
          </form>
        </Sheet>

        {/* Ticket Conversation Sheet */}
        <Sheet
          open={Boolean(selectedTicket)}
          onClose={() => {
            if (!replying && !updatingStatus) {
              setSelectedTicket(null);
              setReplyText('');
            }
          }}
          title={selectedTicket?.subject ?? 'Support thread'}
          subtitle={
            selectedTicket
              ? `${selectedTicket.senderName} (${selectedTicket.senderRole}) · ${selectedTicket.schoolName}`
              : ''
          }
        >
          {selectedTicket && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Pill tone={STATUS_META[selectedTicket.status].tone}>
                    {STATUS_META[selectedTicket.status].label}
                  </Pill>
                  <Pill tone="neutral">{selectedTicket.category}</Pill>
                </div>

                {isPlatformAdmin && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['open', 'in_progress', 'resolved'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingStatus || selectedTicket.status === st}
                        onClick={() => void handleStatusChange(selectedTicket.id, st)}
                        className={
                          selectedTicket.status === st
                            ? 'btn-primary !min-h-[36px] !px-2.5 !text-[11px]'
                            : 'btn-tonal !min-h-[36px] !px-2.5 !text-[11px]'
                        }
                      >
                        {STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Conversation Thread */}
              <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1">
                <div className="rounded-[16px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--mh-muted)]">
                    <span>{selectedTicket.senderName}</span>
                    <span className="num">{formatShortDate(selectedTicket.createdAt)}</span>
                  </div>
                  <p className="text-sm text-[var(--mh-text)] whitespace-pre-wrap leading-relaxed">
                    {selectedTicket.message}
                  </p>
                </div>

                {selectedTicket.replies.map((rep) => (
                  <div
                    key={rep.id}
                    className={`rounded-[16px] p-3.5 space-y-1 border ${
                      rep.isPlatformAdmin
                        ? 'bg-[#0038c7]/8 border-[#0038c7]/25 ml-4'
                        : 'bg-[var(--mh-bg)] border-[var(--mh-line)] mr-4'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span
                        className={
                          rep.isPlatformAdmin
                            ? 'text-[var(--mh-primary)]'
                            : 'text-[var(--mh-muted)]'
                        }
                      >
                        {rep.isPlatformAdmin ? 'Platform Admin' : rep.senderName}
                      </span>
                      <span className="text-[var(--mh-muted)] num">
                        {formatShortDate(rep.ts)}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--mh-text)] whitespace-pre-wrap leading-relaxed">
                      {rep.message}
                    </p>
                  </div>
                ))}
              </div>

              {/* Reply Composer */}
              <form onSubmit={handleSendReply} className="space-y-2.5 border-t border-[var(--mh-line)] pt-3" noValidate>
                <label htmlFor="support-reply-input" className="mh-label block">
                  {isPlatformAdmin ? 'Reply as Platform Admin' : 'Add follow-up note'}
                </label>
                <textarea
                  id="support-reply-input"
                  rows={3}
                  required
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a reply..."
                  className="w-full"
                />
                <SaveButton
                  type="submit"
                  saving={replying}
                  idleLabel="Send reply"
                  savingLabel="Sending..."
                  icon={<Send className="h-4 w-4" aria-hidden="true" />}
                  className="w-full"
                />
              </form>
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
