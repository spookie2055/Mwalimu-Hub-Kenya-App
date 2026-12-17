import { SUPABASE_ANON_KEY, supabase } from './supabase';

export type SmsAudienceGroup = 'parents' | 'teachers' | 'all';
export type TopUpChannel = 'mpesa' | 'paystack';

export interface SmsWalletStatus {
  balanceKes: number;
  unitCostKes: number;
  currency: 'KES';
  providerName: string;
  africasTalkingConfigured: boolean;
  mpesaConfigured: boolean;
  paystackConfigured: boolean;
  userEmail?: string;
  transactions: Array<{
    id: string;
    type: 'topup' | 'sms';
    channel?: string;
    status: string;
    amountKes: number;
    description: string;
    recipientCount?: number;
    segments?: number;
    audience?: SmsAudienceGroup;
    reference?: string;
    checkoutRequestId?: string;
    paystackReference?: string;
    byName?: string;
    ts: number;
  }>;
}

export function normalizeKenyanPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const cleaned = String(raw).replace(/[\s()-]/g, '').trim();
  if (!cleaned) return null;

  if (/^\+254[17]\d{8}$/.test(cleaned)) return cleaned;
  if (/^254[17]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^0[17]\d{8}$/.test(cleaned)) return `+254${cleaned.slice(1)}`;
  if (/^[17]\d{8}$/.test(cleaned)) return `+254${cleaned}`;
  if (/^\+[1-9]\d{8,14}$/.test(cleaned)) return cleaned;
  return null;
}

export function estimateSmsSegments(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // Detect non-GSM Unicode characters (emojis / curly quotes / etc.)
  const hasUnicode = /[^\u0020-\u007E\n\r]/.test(trimmed);
  if (hasUnicode) {
    return trimmed.length <= 70 ? 1 : Math.ceil(trimmed.length / 67);
  }
  return trimmed.length <= 160 ? 1 : Math.ceil(trimmed.length / 153);
}

async function getBearerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return token;
}

async function apiJson<T>(
  url: string,
  init?: RequestInit & { schoolId?: string | null }
): Promise<T> {
  const token = await getBearerToken();
  const { schoolId, ...rest } = init ?? {};
  const headers = new Headers(rest?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (SUPABASE_ANON_KEY) {
    headers.set('x-supabase-apikey', SUPABASE_ANON_KEY);
  }
  if (schoolId && schoolId.trim()) {
    headers.set('x-school-id', schoolId.trim());
  }
  if (rest?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...rest, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const msg =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return data as T;
}

export async function fetchSmsWalletStatus(
  schoolId?: string | null
): Promise<SmsWalletStatus> {
  const qs = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  return apiJson<SmsWalletStatus>(`/api/wallet/status${qs}`, { schoolId });
}

export async function sendBulkSms(payload: {
  audience: SmsAudienceGroup;
  gradeLabel?: string;
  recipients: Array<{ phone: string; name?: string; group: 'parent' | 'teacher' }>;
  message: string;
  schoolId?: string | null;
}): Promise<{
  sentCount: number;
  failedCount: number;
  segments: number;
  chargedKes: number;
  balanceKes: number;
  txId: string;
}> {
  return apiJson('/api/sms/send', {
    method: 'POST',
    schoolId: payload.schoolId,
    body: JSON.stringify(payload),
  });
}

export async function initiateMpesaTopUp(payload: {
  phone: string;
  amountKes: number;
  schoolId?: string | null;
}): Promise<{
  txId: string;
  checkoutRequestId: string;
  customerMessage: string;
}> {
  return apiJson('/api/wallet/topup/mpesa', {
    method: 'POST',
    schoolId: payload.schoolId,
    body: JSON.stringify(payload),
  });
}

export async function verifyMpesaTopUp(
  checkoutRequestId: string,
  schoolId?: string | null
): Promise<{
  status: 'completed' | 'pending' | 'failed';
  balanceKes: number;
  message: string;
}> {
  return apiJson('/api/wallet/topup/mpesa/verify', {
    method: 'POST',
    schoolId,
    body: JSON.stringify({ checkoutRequestId, schoolId }),
  });
}

export async function createPaystackTopUp(payload: {
  amountKes: number;
  email?: string;
  schoolId?: string | null;
}): Promise<{
  txId: string;
  reference: string;
  authorizationUrl: string;
}> {
  return apiJson('/api/wallet/topup/paystack', {
    method: 'POST',
    schoolId: payload.schoolId,
    body: JSON.stringify(payload),
  });
}

export async function verifyPaystackTopUp(
  reference: string,
  schoolId?: string | null
): Promise<{
  status: 'completed' | 'pending' | 'failed';
  balanceKes: number;
  amountKes: number;
  message?: string;
}> {
  return apiJson('/api/wallet/topup/paystack/verify', {
    method: 'POST',
    schoolId,
    body: JSON.stringify({ reference, schoolId }),
  });
}
