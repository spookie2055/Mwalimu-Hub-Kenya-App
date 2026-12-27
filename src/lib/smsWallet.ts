import { SUPABASE_ANON_KEY, supabase } from './supabase';

export type SmsAudienceGroup = 'single' | 'parents' | 'teachers' | 'all';

export interface ClientSmsSegmentDetail {
  encoding: 'GSM-7' | 'Unicode';
  characterCount: number;
  segments: number;
  charsPerSegment: number;
  charsRemainingInCurrentSegment: number;
  containsEmojiOrSpecial: boolean;
}

const GSM7_BASIC_SET = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM7_EXTENDED_SET = new Set('^{}\\[~]|€\f');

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

export function estimateSmsSegmentsDetail(text: string): ClientSmsSegmentDetail {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      encoding: 'GSM-7',
      characterCount: 0,
      segments: 0,
      charsPerSegment: 160,
      charsRemainingInCurrentSegment: 160,
      containsEmojiOrSpecial: false,
    };
  }

  let isUnicode = false;
  let gsmUnits = 0;
  for (const ch of trimmed) {
    if (GSM7_BASIC_SET.has(ch)) {
      gsmUnits += 1;
    } else if (GSM7_EXTENDED_SET.has(ch)) {
      gsmUnits += 2;
    } else {
      isUnicode = true;
      break;
    }
  }

  if (isUnicode) {
    const charCount = Array.from(trimmed).length;
    const segments = charCount <= 70 ? 1 : Math.ceil(charCount / 67);
    const perSeg = segments === 1 ? 70 : 67;
    const remaining = segments === 1 ? Math.max(0, 70 - charCount) : Math.max(0, segments * 67 - charCount);
    return {
      encoding: 'Unicode',
      characterCount: charCount,
      segments,
      charsPerSegment: perSeg,
      charsRemainingInCurrentSegment: remaining,
      containsEmojiOrSpecial: true,
    };
  }

  const segments = gsmUnits <= 160 ? 1 : Math.ceil(gsmUnits / 153);
  const perSeg = segments === 1 ? 160 : 153;
  const remaining = segments === 1 ? Math.max(0, 160 - gsmUnits) : Math.max(0, segments * 153 - gsmUnits);
  return {
    encoding: 'GSM-7',
    characterCount: gsmUnits,
    segments,
    charsPerSegment: perSeg,
    charsRemainingInCurrentSegment: remaining,
    containsEmojiOrSpecial: false,
  };
}

export function estimateSmsSegments(text: string): number {
  return estimateSmsSegmentsDetail(text).segments;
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
    if (data.acceptanceUncertain || data.pendingReconciliation) {
      return data as T;
    }
    if (data.simulationMode) {
      return data as T;
    }
    const msg =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return data as T;
}

export interface BulkSmsResult {
  ok?: boolean;
  sentCount: number;
  failedCount: number;
  pendingCount?: number;
  segments: number;
  totalSegments?: number;
  encoding?: 'GSM-7' | 'Unicode';
  chargedKes: number;
  refundedReservedKes?: number;
  balanceKes: number;
  providerKey?: string;
  providerName?: string;
  messageId?: string | null;
  deliveryStatus?: string;
  simulationMode?: boolean;
  acceptanceUncertain?: boolean;
  pendingReconciliation?: boolean;
  message?: string;
  txId: string;
}

export async function fetchEffectiveSmsRate(schoolId?: string | null): Promise<{
  unitCostKes: number;
  activeProviderName: string;
  activeProviderKey: string;
}> {
  const data = await apiJson<{
    pricing?: Array<{ serviceKey?: string; customerPriceKes?: number; promoPriceKes?: number | null; promoActive?: boolean }>;
    activeSmsProvider?: { displayName?: string; providerKey?: string };
  }>('/api/monetisation/pricing', {
    method: 'GET',
    schoolId,
  });
  const smsCfg = data.pricing?.find((p) => p.serviceKey === 'sms_segment');
  const effective =
    smsCfg && smsCfg.promoActive && typeof smsCfg.promoPriceKes === 'number'
      ? smsCfg.promoPriceKes
      : typeof smsCfg?.customerPriceKes === 'number' && smsCfg.customerPriceKes > 0
      ? smsCfg.customerPriceKes
      : 0.8;
  return {
    unitCostKes: effective,
    activeProviderName: data.activeSmsProvider?.displayName || "Africa's Talking",
    activeProviderKey: data.activeSmsProvider?.providerKey || 'africas_talking',
  };
}

export async function sendBulkSms(payload: {
  audience: SmsAudienceGroup;
  gradeLabel?: string;
  recipients: Array<{ phone: string; name?: string; group: 'parent' | 'teacher' }>;
  message: string;
  schoolId?: string | null;
  idempotencyKey?: string;
}): Promise<BulkSmsResult> {
  return apiJson<BulkSmsResult>('/api/sms/send', {
    method: 'POST',
    schoolId: payload.schoolId,
    body: JSON.stringify(payload),
  });
}
