export type WafulaMode = 'research' | 'explain' | 'quiz' | 'career';

export interface WafulaQuota {
  usedToday: number;
  limitPerDay: number;
  libraryLimitPerDay: number;
  remaining: number;
  resetsAt: string;
  activeRequests: number;
  maxConcurrent: number;
}

export interface WafulaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: WafulaMode;
  ts: number;
}

export interface WafulaStatusResponse {
  ok: boolean;
  assistant: string;
  model: string;
  configured: boolean;
  requiresLogin: boolean;
  quota: WafulaQuota;
}

const TICKET_STORAGE_KEY = 'mh_wafula_ticket_id';
const HISTORY_STORAGE_KEY = 'mh_wafula_chat_history_v1';

export function getOrCreateWafulaTicketId(): string {
  if (typeof window === 'undefined') return 'server_preview';
  try {
    const existing = window.localStorage.getItem(TICKET_STORAGE_KEY)?.trim();
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    const next = `wf_${rand}`;
    window.localStorage.setItem(TICKET_STORAGE_KEY, next);
    return next;
  } catch {
    return `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function loadWafulaHistory(): WafulaChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is WafulaChatMessage =>
          m &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      )
      .slice(-30);
  } catch {
    return [];
  }
}

export function saveWafulaHistory(messages: WafulaChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-30)));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearWafulaHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function fetchWafulaStatus(): Promise<WafulaStatusResponse> {
  const res = await fetch('/api/wafula/status', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-wafula-ticket': getOrCreateWafulaTicketId(),
    },
    cache: 'no-store',
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    throw new Error('Wafula AI live server is not connected on this static address.');
  }
  const json = (await res.json()) as WafulaStatusResponse & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Could not reach Wafula right now.');
  }
  return json;
}

export async function askWafulaAssistant(params: {
  question: string;
  mode: WafulaMode;
  grade?: string;
  subject?: string;
  history: WafulaChatMessage[];
}): Promise<{ reply: string; quota: WafulaQuota; model: string }> {
  const res = await fetch('/api/wafula/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-wafula-ticket': getOrCreateWafulaTicketId(),
    },
    body: JSON.stringify({
      question: params.question,
      mode: params.mode,
      grade: params.grade || '',
      subject: params.subject || '',
      history: params.history.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    }),
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    throw new Error('Wafula AI requires the live server backend to answer questions.');
  }
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reply?: string;
    quota?: WafulaQuota;
    model?: string;
    error?: string;
  };
  if (!res.ok || !json.reply) {
    const err = new Error(json.error || 'Wafula could not answer right now. Please try again.');
    (err as Error & { quota?: WafulaQuota }).quota = json.quota;
    throw err;
  }
  return {
    reply: json.reply,
    quota: json.quota!,
    model: json.model || 'gemini-helium',
  };
}
