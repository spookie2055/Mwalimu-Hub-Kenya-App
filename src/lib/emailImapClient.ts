import { supabase } from './supabase';

export type IncomingEmailPriority = 'critical' | 'urgent' | 'high' | 'normal';

export interface IncomingEmailCounts {
  total: number;
  unread: number;
  critical: number;
  urgent: number;
  high: number;
  normal: number;
}

export interface IncomingEmailStatus {
  ok: boolean;
  configured: boolean;
  missing: string[];
  host: string;
  port: number;
  secure: boolean;
  mailbox: string;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  counts: IncomingEmailCounts;
  unavailable?: boolean;
}

export interface IncomingEmailItem {
  id: string;
  uid: number;
  messageId: string;
  fromName: string;
  fromAddress: string;
  toAddresses: string[];
  recipientAlias: string;
  subject: string;
  date: string;
  snippet: string;
  textBody: string;
  attachments: Array<{ filename: string; contentType: string; size: number }>;
  autoPriority: IncomingEmailPriority;
  manualPriority: IncomingEmailPriority | null;
  priority: IncomingEmailPriority;
  classificationReason: string;
  matchedKeywords: string[];
  read: boolean;
  syncedAt: string;
}

const EMPTY_COUNTS: IncomingEmailCounts = {
  total: 0,
  unread: 0,
  critical: 0,
  urgent: 0,
  high: 0,
  normal: 0,
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in required.');
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

export async function getImapStatus(): Promise<IncomingEmailStatus> {
  try {
    const headers = await authHeaders();
    const res = await fetch('/api/email/imap/status', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        configured: false,
        missing: ['IMAP_HOST', 'IMAP_USERNAME', 'IMAP_PASSWORD'],
        host: 'mail.spacemail.com',
        port: 993,
        secure: true,
        mailbox: '',
        lastSyncAt: null,
        lastSyncError: 'Incoming IMAP server endpoint is not active on this static host.',
        counts: EMPTY_COUNTS,
        unavailable: true,
      };
    }
    const body = (await res.json()) as IncomingEmailStatus & { error?: string };
    if (!res.ok) {
      throw new Error(body.error || 'Could not check incoming mailbox status.');
    }
    return body;
  } catch {
    return {
      ok: false,
      configured: false,
      missing: ['IMAP_HOST', 'IMAP_USERNAME', 'IMAP_PASSWORD'],
      host: 'mail.spacemail.com',
      port: 993,
      secure: true,
      mailbox: '',
      lastSyncAt: null,
      lastSyncError: null,
      counts: EMPTY_COUNTS,
      unavailable: true,
    };
  }
}

export async function listIncomingEmails(filters?: {
  priority?: 'all' | IncomingEmailPriority;
  unread?: boolean;
  alias?: string;
  q?: string;
}): Promise<{
  messages: IncomingEmailItem[];
  counts: IncomingEmailCounts;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}> {
  const headers = await authHeaders();
  const params = new URLSearchParams();
  if (filters?.priority && filters.priority !== 'all') params.set('priority', filters.priority);
  if (filters?.unread) params.set('unread', 'true');
  if (filters?.alias && filters.alias !== 'all') params.set('alias', filters.alias);
  if (filters?.q?.trim()) params.set('q', filters.q.trim());

  const res = await fetch(`/api/email/imap/messages?${params.toString()}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return { messages: [], counts: EMPTY_COUNTS, lastSyncAt: null, lastSyncError: null };
  }
  const body = (await res.json()) as {
    messages?: IncomingEmailItem[];
    counts?: IncomingEmailCounts;
    lastSyncAt?: string | null;
    lastSyncError?: string | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Could not load incoming emails.');
  }
  return {
    messages: Array.isArray(body.messages) ? body.messages : [],
    counts: body.counts ?? EMPTY_COUNTS,
    lastSyncAt: body.lastSyncAt ?? null,
    lastSyncError: body.lastSyncError ?? null,
  };
}

export async function syncIncomingEmails(): Promise<{
  ok: boolean;
  added: number;
  total: number;
  lastSyncAt: string | null;
  counts: IncomingEmailCounts;
}> {
  const headers = await authHeaders();
  const res = await fetch('/api/email/imap/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    throw new Error('Incoming IMAP sync requires the live Express backend server.');
  }
  const body = (await res.json()) as {
    ok?: boolean;
    added?: number;
    total?: number;
    lastSyncAt?: string | null;
    counts?: IncomingEmailCounts;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Could not sync incoming emails.');
  }
  return {
    ok: true,
    added: body.added ?? 0,
    total: body.total ?? 0,
    lastSyncAt: body.lastSyncAt ?? null,
    counts: body.counts ?? EMPTY_COUNTS,
  };
}

export async function updateIncomingEmail(
  id: string,
  patch: { read?: boolean; manualPriority?: IncomingEmailPriority | null }
): Promise<{
  message: IncomingEmailItem;
  counts: IncomingEmailCounts;
}> {
  const headers = await authHeaders();
  const res = await fetch(`/api/email/imap/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(patch),
  });
  const body = (await res.json()) as {
    message?: IncomingEmailItem;
    counts?: IncomingEmailCounts;
    error?: string;
  };
  if (!res.ok || !body.message) {
    throw new Error(body.error || 'Could not update message.');
  }
  return {
    message: body.message,
    counts: body.counts ?? EMPTY_COUNTS,
  };
}
