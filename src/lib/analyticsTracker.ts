import { SUPABASE_ANON_KEY, supabase } from './supabase';

export type AnalyticsEventType =
  | 'app_open'
  | 'login'
  | 'logout'
  | 'session_timeout'
  | 'heartbeat'
  | 'network_frozen'
  | 'network_resumed'
  | 'page_visit'
  | 'feature_action'
  | 'assessment_start'
  | 'assessment_save'
  | 'assessment_submit'
  | 'assessment_timeout';

interface QueuedAnalyticsEvent {
  sessionId: string;
  type: AnalyticsEventType;
  path: string;
  feature: string;
  label: string;
  ts: number;
}

export interface AnalyticsUserRow {
  userId: string;
  username: string;
  name: string;
  role: string;
  trole: string;
  schoolId: string;
  loginCount: number;
  lastLoginAt: number;
  lastSeenAt: number;
  todayVisits: number;
  visitsWindow: number;
  totalEvents: number;
  topFeature: string;
  topScreen: string;
}

export interface AnalyticsRecentEvent {
  id: string;
  sessionId?: string;
  userId: string;
  username: string;
  name: string;
  role: string;
  trole: string;
  schoolId: string;
  type: AnalyticsEventType;
  path: string;
  feature: string;
  label: string;
  ts: number;
}

export interface SurveillanceFrozenWindow {
  frozenAt: number;
  resumedAt: number | null;
  durationMs: number;
  duringAssessment: boolean;
  label: string;
}

export interface SurveillanceSession {
  sessionId: string;
  userId: string;
  username: string;
  name: string;
  role: string;
  trole: string;
  schoolId: string;
  loginAt: number;
  lastActivityAt: number;
  logoutAt: number | null;
  endStatus: 'active' | 'logged_out' | 'timed_out' | 'frozen';
  frozenWindows: SurveillanceFrozenWindow[];
  totalFrozenMs: number;
  frozenDuringAssessment: boolean;
  assessmentCount: number;
  timeline: Array<{
    id: string;
    type: AnalyticsEventType;
    path: string;
    feature: string;
    label: string;
    ts: number;
  }>;
}

export interface AnalyticsSummaryResponse {
  generatedAt: number;
  days: number;
  todayKey: string;
  totalLogins: number;
  totalEvents: number;
  activeUsersToday: number;
  uniqueUsersCount: number;
  dailySeries: Array<{ date: string; visits: number; activeUsers: number }>;
  topScreens: Array<{ path: string; count: number }>;
  topFeatures: Array<{ feature: string; count: number }>;
  perUserSummary: AnalyticsUserRow[];
  recentEvents: AnalyticsRecentEvent[];
  surveillanceSessions?: SurveillanceSession[];
}

const PENDING_STORAGE_KEY = 'mh_analytics_pending_v1';
const SESSION_STORAGE_KEY = 'mh_analytics_session_id_v1';
const MAX_STORED_EVENTS = 150;

let queue: QueuedAnalyticsEvent[] = loadPendingFromStorage();
let flushTimer: number | null = null;
let lastVisitedPath = '';
let lastVisitedAt = 0;

function makeSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `ses_${Date.now().toString(36)}_${rand}`;
}

export function getAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return 'ses_ssr';
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && existing.trim()) return existing;
    const fresh = makeSessionId();
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return makeSessionId();
  }
}

export function rotateAnalyticsSession(): string {
  const fresh = makeSessionId();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, fresh);
    } catch {
      // Ignore storage access errors
    }
  }
  lastVisitedPath = '';
  lastVisitedAt = 0;
  return fresh;
}

function loadPendingFromStorage(): QueuedAnalyticsEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x === 'object' && typeof x.type === 'string')
      .slice(-MAX_STORED_EVENTS);
  } catch {
    return [];
  }
}

function persistPendingToStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    if (queue.length === 0) {
      window.localStorage.removeItem(PENDING_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        PENDING_STORAGE_KEY,
        JSON.stringify(queue.slice(-MAX_STORED_EVENTS))
      );
    }
  } catch {
    // Ignore storage quota issues
  }
}

async function buildHeaders(): Promise<Record<string, string> | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    if (SUPABASE_ANON_KEY) {
      headers['x-supabase-apikey'] = SUPABASE_ANON_KEY;
    }
    return headers;
  } catch {
    return null;
  }
}

export async function flushAnalyticsQueue(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const headers = await buildHeaders();
  if (!headers) return;

  const batch = queue.splice(0, 30);
  persistPendingToStorage();

  try {
    const res = await fetch('/api/analytics/event', {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: batch }),
      keepalive: true,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (queue.length > 0) {
      void flushAnalyticsQueue();
    }
  } catch {
    // Re-queue events locally so offline frozen intervals are never lost
    if (queue.length < MAX_STORED_EVENTS) {
      queue.unshift(...batch.slice(0, MAX_STORED_EVENTS - queue.length));
      persistPendingToStorage();
    }
  }
}

export function trackAnalyticsEvent(params: {
  type: AnalyticsEventType;
  path?: string;
  feature?: string;
  label?: string;
  flushImmediately?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const path = (params.path ?? window.location.pathname ?? '/').slice(0, 120);
  const now = Date.now();

  if (params.type === 'page_visit') {
    if (path === lastVisitedPath && now - lastVisitedAt < 4000) {
      return;
    }
    lastVisitedPath = path;
    lastVisitedAt = now;
  }

  queue.push({
    sessionId: getAnalyticsSessionId(),
    type: params.type,
    path,
    feature: (params.feature ?? '').slice(0, 80),
    label: (params.label ?? '').slice(0, 140),
    ts: now,
  });
  if (queue.length > MAX_STORED_EVENTS) {
    queue = queue.slice(-MAX_STORED_EVENTS);
  }
  persistPendingToStorage();

  const urgent =
    params.flushImmediately ||
    params.type === 'login' ||
    params.type === 'logout' ||
    params.type === 'session_timeout' ||
    params.type === 'network_resumed' ||
    params.type === 'assessment_start' ||
    params.type === 'assessment_submit' ||
    params.type === 'assessment_timeout';

  if (urgent || queue.length >= 6) {
    void flushAnalyticsQueue();
    return;
  }

  if (flushTimer === null) {
    flushTimer = window.setTimeout(() => {
      void flushAnalyticsQueue();
    }, 3500);
  }
}

export async function fetchAnalyticsSummary(params?: {
  days?: number;
  schoolId?: string;
}): Promise<AnalyticsSummaryResponse> {
  const headers = await buildHeaders();
  if (!headers) {
    throw new Error('Sign in required to load Platform Admin analytics.');
  }
  const qs = new URLSearchParams();
  if (params?.days) qs.set('days', String(params.days));
  if (params?.schoolId) qs.set('school', params.schoolId);
  const res = await fetch(`/api/analytics/summary${qs.toString() ? `?${qs.toString()}` : ''}`, {
    headers,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AnalyticsSummaryResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load user analytics (${res.status}).`);
  }
  return data as AnalyticsSummaryResponse;
}
