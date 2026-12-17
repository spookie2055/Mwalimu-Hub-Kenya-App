import { getActiveSchoolId } from './docs';
import { SUPABASE_ANON_KEY, SUPABASE_URL, resilientSupabaseFetch, supabase } from './supabase';

export const WALLET_POLL_INTERVAL_MS = 3_000;
export const WALLET_POLL_TIMEOUT_MS = 120_000;
export const WALLET_POLL_MAX_ATTEMPTS = 40;
export const WALLET_MIN_AMOUNT_KES = 1;
export const WALLET_MAX_AMOUNT_KES = 250_000;

export const WAITING_FOR_PIN_MESSAGE = 'Check your phone and enter your M-Pesa PIN';
export const POLL_TIMEOUT_PENDING_MESSAGE =
  'We have not received confirmation yet. If money left your account it will appear here automatically.';
export const MISMATCH_SUPPORT_MESSAGE =
  'We detected a payment mismatch on this transaction. Please contact support and keep your M-Pesa receipt.';

export type WalletTxnStatus =
  | 'pending'
  | 'success'
  | 'cancelled'
  | 'timed_out'
  | 'failed'
  | 'mismatch';

export type WalletTopupErrorCode =
  | 'not_signed_in'
  | 'head_only'
  | 'not_configured'
  | 'bad_amount'
  | 'bad_phone'
  | 'pending'
  | 'daraja_auth'
  | 'daraja_rejected'
  | 'network_error'
  | 'unknown_error';

export interface WalletBalanceSummary {
  schoolId: string | null;
  balanceKes: number;
  currency: string;
  updatedAt: string | null;
  hasRow: boolean;
}

export interface WalletTxnRecord {
  id: string;
  schoolId: string | null;
  amountKes: number;
  phoneRaw: string;
  phoneMasked: string;
  status: WalletTxnStatus;
  rawStatus: string;
  receipt: string | null;
  checkoutRequestId: string | null;
  ref: string | null;
  failureReason: string | null;
  createdAt: string | null;
  createdAtMs: number;
  updatedAt: string | null;
}

export interface WalletLedgerRecord {
  id: string;
  schoolId: string | null;
  direction: 'credit' | 'debit';
  amountKes: number;
  signedAmountKes: number;
  kind: string;
  description: string;
  category: string;
  ref: string | null;
  receipt: string | null;
  channel: string;
  createdAt: string | null;
  createdAtMs: number;
}

export type WalletTopupResponse =
  | {
      ok: true;
      txn: WalletTxnRecord;
      message: string;
    }
  | {
      ok: false;
      error: WalletTopupErrorCode;
      message: string;
      txn?: WalletTxnRecord | null;
    };

/**
 * Validates and normalizes Kenyan mobile numbers accepted by `wallet-topup`:
 * 07..., 01..., +254..., or 254... (spaces/dashes stripped).
 */
export function normalizeWalletPhone(
  raw: unknown
): { ok: true; phone: string; local10: string } | { ok: false; message: string } {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return {
      ok: false,
      message: 'Enter a valid Kenyan phone number (07..., 01..., or +254...).',
    };
  }
  const cleaned = String(raw).replace(/[\s()-]/g, '').trim();
  if (!cleaned) {
    return {
      ok: false,
      message: 'Enter your M-Pesa phone number (07..., 01..., or +254...).',
    };
  }

  let local10 = '';
  if (/^0[17]\d{8}$/.test(cleaned)) {
    local10 = cleaned;
  } else if (/^\+254[17]\d{8}$/.test(cleaned)) {
    local10 = `0${cleaned.slice(4)}`;
  } else if (/^254[17]\d{8}$/.test(cleaned)) {
    local10 = `0${cleaned.slice(3)}`;
  } else {
    return {
      ok: false,
      message:
        'Enter a valid Kenyan mobile number starting with 07, 01, or +254 (e.g. 0712345678).',
    };
  }

  return {
    ok: true,
    phone: `+254${local10.slice(1)}`,
    local10,
  };
}

/**
 * Masks Kenyan phone numbers into "07XX XXX 123" / "01XX XXX 123" form so full digits
 * are never exposed unnecessarily in transaction history lists.
 */
export function maskKenyanPhone(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '—';
  const text = String(raw).trim();
  if (!text) return '—';

  // Already masked (contains X or *) — normalize spacing if needed, otherwise return as-is
  if (/[xX*]/.test(text)) {
    return text;
  }

  const normalized = normalizeWalletPhone(text);
  if (normalized.ok) {
    const prefix = normalized.local10.slice(0, 2);
    const tail = normalized.local10.slice(-3);
    return `${prefix}XX XXX ${tail}`;
  }

  const digits = text.replace(/\D/g, '');
  if (digits.length >= 6) {
    return `${digits.slice(0, 2)}XX XXX ${digits.slice(-3)}`;
  }
  return '—';
}

/**
 * Whole shilling amount validation between KSh 1 and KSh 250,000 inclusive.
 */
export function validateTopUpAmount(
  raw: unknown
): { ok: true; amount: number } | { ok: false; message: string } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return {
      ok: false,
      message: 'Enter a whole amount between KSh 1 and KSh 250,000.',
    };
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return {
      ok: false,
      message: 'Amount must be a whole Kenyan Shilling number (no decimals).',
    };
  }
  if (num < WALLET_MIN_AMOUNT_KES || num > WALLET_MAX_AMOUNT_KES) {
    return {
      ok: false,
      message: 'Enter an amount between KSh 1 and KSh 250,000.',
    };
  }
  return { ok: true, amount: num };
}

export function normalizeWalletTxnStatus(rawStatus: unknown): WalletTxnStatus {
  const s = String(rawStatus ?? '')
    .trim()
    .toLowerCase();
  if (s === 'success' || s === 'completed' || s === 'paid' || s === 'confirmed') {
    return 'success';
  }
  if (s === 'cancelled' || s === 'canceled' || s === 'user_cancelled') {
    return 'cancelled';
  }
  if (s === 'timed_out' || s === 'timeout' || s === 'expired') {
    return 'timed_out';
  }
  if (s === 'mismatch' || s === 'amount_mismatch' || s === 'review') {
    return 'mismatch';
  }
  if (s === 'failed' || s === 'error' || s === 'rejected') {
    return 'failed';
  }
  return 'pending';
}

/**
 * Maps Edge Function error codes to plain, helpful copy.
 * Explicitly omits `missing` secret names so configuration details are never leaked.
 */
export function mapWalletTopupError(
  errorCode: unknown,
  serverMessage?: unknown,
  options?: { isAdmin?: boolean; hasSchoolId?: boolean; missing?: unknown }
): { code: WalletTopupErrorCode; message: string } {
  const codeRaw = String(errorCode ?? '')
    .trim()
    .toLowerCase();
  const safeServerMsg = typeof serverMessage === 'string' ? serverMessage.trim() : '';
  const missingList = Array.isArray(options?.missing)
    ? options.missing.map((item) => String(item ?? '').trim()).filter(Boolean)
    : [];

  switch (codeRaw) {
    case 'not_signed_in':
      return {
        code: 'not_signed_in',
        message: 'Your session is not signed in or has expired. Please sign in again.',
      };
    case 'head_only':
      if (options?.isAdmin) {
        return {
          code: 'head_only',
          message:
            safeServerMsg ||
            'The Supabase wallet-topup function rejected this admin account (head_only).',
        };
      }
      return {
        code: 'head_only',
        message: 'Only the Head Teacher of this school can top up the school wallet.',
      };
    case 'not_configured':
      if (options?.isAdmin) {
        if (missingList.length > 0) {
          return {
            code: 'not_configured',
            message: `M-Pesa payment configuration is incomplete (${missingList.join(', ')} missing on the backend).`,
          };
        }
        if (safeServerMsg) {
          return {
            code: 'not_configured',
            message: safeServerMsg,
          };
        }
      }
      return {
        code: 'not_configured',
        message:
          'M-Pesa wallet payments are currently being set up. Please try again later or message support.',
      };
    case 'bad_amount':
      return {
        code: 'bad_amount',
        message: 'Enter a whole amount between KSh 1 and KSh 250,000.',
      };
    case 'bad_phone':
      return {
        code: 'bad_phone',
        message:
          'Enter a valid Kenyan mobile number starting with 07, 01, or +254.',
      };
    case 'pending':
      return {
        code: 'pending',
        message:
          'An M-Pesa prompt is already waiting on your phone. Complete it or wait briefly before trying again.',
      };
    case 'daraja_auth':
      if (options?.isAdmin) {
        const cleanDetail =
          safeServerMsg && safeServerMsg.toLowerCase() !== 'daraja_auth' ? safeServerMsg : '';
        return {
          code: 'daraja_auth',
          message: cleanDetail
            ? `${cleanDetail} Confirm MPESA_ENV=production (not sandbox) and verify your live Consumer Key & Consumer Secret match your Safaricom Daraja app.`
            : 'Safaricom Daraja OAuth rejected the credentials (daraja_auth). Confirm DARAJA_ENV / MPESA_ENV is set to "production" (not sandbox) and re-copy your live Consumer Key & Consumer Secret without extra spaces.',
        };
      }
      return {
        code: 'daraja_auth',
        message:
          'M-Pesa payment gateway could not connect right now. Please try again shortly.',
      };
    case 'daraja_rejected':
      return {
        code: 'daraja_rejected',
        message: safeServerMsg
          ? formatWalletFailureReason(safeServerMsg)
          : 'M-Pesa could not send the PIN prompt to this phone number. Check the number and try again.',
      };
    case 'school_required':
    case 'no_school':
    case 'bad_school':
    case 'school_not_found':
    case 'invalid_school':
      return {
        code: 'unknown_error',
        message:
          options?.hasSchoolId && safeServerMsg
            ? safeServerMsg
            : options?.hasSchoolId
              ? 'The payment server could not verify the active school for this top-up. Refresh and try again.'
              : 'Select a school first before topping up its wallet.',
      };
    default:
      return {
        code: 'unknown_error',
        message:
          safeServerMsg ||
          'Could not start the M-Pesa payment right now. Please try again.',
      };
  }
}

export function formatWalletFailureReason(rawReason?: string | null): string {
  const clean = (rawReason ?? '').trim();
  const lower = clean.toLowerCase();
  if (!clean) {
    return 'Safaricom could not complete this transaction. Confirm your M-Pesa line and balance, then try again.';
  }
  if (lower.includes('unresolved reason')) {
    return 'No M-Pesa PIN prompt could be delivered to this phone (Safaricom reported an unresolved reason). Make sure the number is a Safaricom M-Pesa line with network signal, and confirm your Safaricom Daraja Paybill/Till settings are live.';
  }
  if (lower.includes('timeout') || lower.includes('cannot be reached') || lower.includes('1037')) {
    return 'Safaricom could not reach M-Pesa on your phone (prompt timed out). Unlock your phone screen, ensure strong Safaricom network signal, and try again.';
  }
  if (lower.includes('insufficient')) {
    return 'Insufficient M-Pesa or Fuliza balance to complete this payment.';
  }
  if (lower.includes('wrong pin') || lower.includes('invalid pin')) {
    return 'An incorrect M-Pesa PIN was entered. Please try again carefully.';
  }
  if (lower.includes('lock') || lower.includes('subscriber')) {
    return 'Another M-Pesa prompt is still active on this line. Wait a few seconds and try again.';
  }
  return clean;
}

function parseTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function pickFirstString(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return null;
}

function pickNumber(row: Record<string, unknown>, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

export function normalizeWalletTxnRow(row: Record<string, unknown>): WalletTxnRecord {
  const id = pickFirstString(row, ['id', 'txn_id', 'checkout_request_id']) ?? '';
  const schoolId = pickFirstString(row, ['school_id', 'school']);
  const amountKes = Math.abs(
    pickNumber(row, ['amount', 'amount_kes', 'kes_amount', 'value'], 0)
  );
  const phoneRaw =
    pickFirstString(row, ['phone', 'phone_number', 'msisdn', 'phone_masked']) ?? '';
  const phoneMasked =
    pickFirstString(row, ['phone_masked']) ?? maskKenyanPhone(phoneRaw);
  const rawStatus = String(row.status ?? 'pending');
  const status = normalizeWalletTxnStatus(rawStatus);
  const receipt = pickFirstString(row, [
    'mpesa_receipt',
    'mpesa_receipt_number',
    'receipt',
    'receipt_no',
    'receipt_number',
    'trans_id',
  ]);
  const checkoutRequestId = pickFirstString(row, ['checkout_request_id', 'checkout_id']);
  const ref = pickFirstString(row, ['ref', 'reference', 'account_reference']);
  const failureReason = pickFirstString(row, [
    'failure_reason',
    'result_desc',
    'error_message',
    'reason',
    'message',
  ]);
  const createdAt = pickFirstString(row, ['created_at', 'inserted_at', 'requested_at']);
  const updatedAt = pickFirstString(row, ['updated_at', 'completed_at']);

  return {
    id,
    schoolId,
    amountKes,
    phoneRaw,
    phoneMasked,
    status,
    rawStatus,
    receipt,
    checkoutRequestId,
    ref,
    failureReason,
    createdAt,
    createdAtMs: parseTimestampMs(createdAt),
    updatedAt,
  };
}

export function normalizeWalletLedgerRow(row: Record<string, unknown>): WalletLedgerRecord {
  const id = pickFirstString(row, ['id', 'entry_id']) ?? '';
  const schoolId = pickFirstString(row, ['school_id', 'school']);
  const rawAmount = pickNumber(
    row,
    ['amount', 'amount_kes', 'delta', 'delta_kes', 'signed_amount'],
    0
  );
  const kindRaw = (
    pickFirstString(row, ['entry_type', 'type', 'kind', 'direction']) ?? ''
  ).toLowerCase();

  let direction: 'credit' | 'debit' = 'credit';
  if (
    kindRaw.includes('debit') ||
    kindRaw.includes('spend') ||
    kindRaw.includes('charge') ||
    kindRaw.includes('sms') ||
    kindRaw.includes('withdraw') ||
    rawAmount < 0
  ) {
    direction = 'debit';
  } else if (
    kindRaw.includes('credit') ||
    kindRaw.includes('topup') ||
    kindRaw.includes('top_up') ||
    kindRaw.includes('deposit') ||
    rawAmount > 0
  ) {
    direction = 'credit';
  }

  const amountKes = Math.abs(rawAmount);
  const signedAmountKes = direction === 'credit' ? amountKes : -amountKes;
  const ref = pickFirstString(row, ['ref', 'reference', 'txn_id']);
  const receipt = pickFirstString(row, [
    'mpesa_receipt',
    'mpesa_receipt_number',
    'receipt',
    'receipt_no',
  ]);
  const description =
    pickFirstString(row, ['description', 'note', 'memo', 'narrative', 'summary']) ??
    (direction === 'credit' ? 'M-Pesa wallet top-up' : 'Wallet charge');
  const category =
    pickFirstString(row, ['category', 'entry_type', 'kind']) ??
    (direction === 'credit' ? 'Wallet Top-Up' : 'Bulk SMS & Comms');
  const channel =
    pickFirstString(row, ['channel', 'provider', 'source']) ??
    (receipt || direction === 'credit' ? 'M-Pesa' : 'Wallet');
  const createdAt = pickFirstString(row, ['created_at', 'inserted_at']);

  return {
    id,
    schoolId,
    direction,
    amountKes,
    signedAmountKes,
    kind: kindRaw || direction,
    description,
    category,
    ref,
    receipt,
    channel,
    createdAt,
    createdAtMs: parseTimestampMs(createdAt),
  };
}

export function formatKes(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `KSh ${Math.round(num).toLocaleString('en-KE')}`;
}

export async function fetchWalletBalance(
  schoolId?: string | null
): Promise<WalletBalanceSummary> {
  let query = supabase.from('wallet_balances').select('*');
  if (schoolId) {
    query = query.eq('school_id', schoolId);
  }
  const { data, error } = await query;

  // Retry unfiltered if `school_id` column name differs on the view; RLS still scopes to school.
  let rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  if (error) {
    const code = String((error as { code?: string }).code ?? '');
    if (code === '42703' || String(error.message ?? '').toLowerCase().includes('school_id')) {
      const retry = await supabase.from('wallet_balances').select('*');
      if (retry.error) throw retry.error;
      rows = Array.isArray(retry.data) ? (retry.data as Record<string, unknown>[]) : [];
      if (schoolId) {
        rows = rows.filter(
          (r) => String(r.school_id ?? r.school ?? schoolId) === String(schoolId)
        );
      }
    } else {
      throw error;
    }
  }

  if (rows.length === 0) {
    return {
      schoolId: schoolId ?? null,
      balanceKes: 0,
      currency: 'KES',
      updatedAt: null,
      hasRow: false,
    };
  }

  const balanceKes = rows.reduce((sum, row) => {
    return sum + pickNumber(row, ['balance', 'balance_kes', 'current_balance', 'amount'], 0);
  }, 0);
  const first = rows[0];
  return {
    schoolId: pickFirstString(first, ['school_id', 'school']) ?? schoolId ?? null,
    balanceKes,
    currency: pickFirstString(first, ['currency']) ?? 'KES',
    updatedAt: pickFirstString(first, ['updated_at', 'last_updated_at', 'created_at']),
    hasRow: true,
  };
}

export async function fetchWalletTransactions(
  schoolId?: string | null,
  limit = 50
): Promise<WalletTxnRecord[]> {
  let query = supabase
    .from('wallet_txns')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (schoolId) {
    query = query.eq('school_id', schoolId);
  }

  const { data, error } = await query;
  let rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];

  if (error) {
    const code = String((error as { code?: string }).code ?? '');
    if (code === '42703') {
      const retry = await supabase.from('wallet_txns').select('*').limit(limit);
      if (retry.error) throw retry.error;
      rows = Array.isArray(retry.data) ? (retry.data as Record<string, unknown>[]) : [];
    } else {
      throw error;
    }
  }

  return rows
    .map(normalizeWalletTxnRow)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchWalletTxnById(
  txnId: string,
  checkoutRequestId?: string | null
): Promise<WalletTxnRecord | null> {
  const cleanId = txnId.trim();
  const cleanCheckout = (checkoutRequestId ?? '').trim();
  if (!cleanId && !cleanCheckout) return null;

  const isUuidOrInt =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId) ||
    /^\d+$/.test(cleanId);

  if (cleanId && isUuidOrInt) {
    const { data, error } = await supabase
      .from('wallet_txns')
      .select('*')
      .eq('id', cleanId)
      .maybeSingle();

    if (!error && data && typeof data === 'object') {
      return normalizeWalletTxnRow(data as Record<string, unknown>);
    }
    if (error && !cleanCheckout) {
      throw error;
    }
  }

  const checkoutLookup = cleanCheckout || (!isUuidOrInt ? cleanId : '');
  if (checkoutLookup) {
    const { data, error } = await supabase
      .from('wallet_txns')
      .select('*')
      .eq('checkout_request_id', checkoutLookup)
      .maybeSingle();

    if (error) throw error;
    if (data && typeof data === 'object') {
      return normalizeWalletTxnRow(data as Record<string, unknown>);
    }
  }

  return null;
}

export async function fetchWalletLedger(
  schoolId?: string | null,
  limit = 100
): Promise<WalletLedgerRecord[]> {
  let query = supabase
    .from('wallet_ledger')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (schoolId) {
    query = query.eq('school_id', schoolId);
  }

  const { data, error } = await query;
  let rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];

  if (error) {
    const code = String((error as { code?: string }).code ?? '');
    if (code === '42703') {
      const retry = await supabase.from('wallet_ledger').select('*').limit(limit);
      if (retry.error) throw retry.error;
      rows = Array.isArray(retry.data) ? (retry.data as Record<string, unknown>[]) : [];
    } else {
      throw error;
    }
  }

  return rows
    .map(normalizeWalletLedgerRow)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchServerWalletFallback(schoolId?: string | null): Promise<{
  balance: WalletBalanceSummary;
  txns: WalletTxnRecord[];
  ledger: WalletLedgerRecord[];
} | null> {
  if (
    !schoolId ||
    (typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub')
  ) {
    return null;
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) return null;

  const res = await fetch(`/api/wallet/status?schoolId=${encodeURIComponent(schoolId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(SUPABASE_ANON_KEY ? { 'x-supabase-apikey': SUPABASE_ANON_KEY } : {}),
      'x-school-id': schoolId,
    },
  });
  if (!res.ok) return null;

  const data = (await res.json().catch(() => null)) as {
    offline?: boolean;
    schoolId?: string;
    balanceKes?: number;
    currency?: string;
    transactions?: Array<Record<string, unknown>>;
  } | null;
  if (!data || data.offline === true) return null;

  const rawTxs = Array.isArray(data.transactions) ? data.transactions : [];
  const txns: WalletTxnRecord[] = [];
  const ledger: WalletLedgerRecord[] = [];

  for (const row of rawTxs) {
    const id = String(row.id ?? '');
    const type = row.type === 'sms' ? 'sms' : 'topup';
    const amountKes = Math.abs(Number(row.amountKes ?? 0));
    const ts = Number(row.ts ?? Date.now());
    const createdAt = new Date(ts).toISOString();
    const rawStatus = String(row.status ?? 'pending');
    const normStatus = normalizeWalletTxnStatus(rawStatus);
    const ref = typeof row.reference === 'string' ? row.reference : null;
    const receipt = typeof row.mpesaReceipt === 'string' ? row.mpesaReceipt : null;
    const failureReason =
      normStatus === 'failed' || normStatus === 'cancelled'
        ? typeof row.resultDesc === 'string'
          ? row.resultDesc
          : null
        : null;
    const checkoutRequestId =
      typeof row.checkoutRequestId === 'string' ? row.checkoutRequestId : null;
    const desc =
      typeof row.description === 'string' && row.description
        ? row.description
        : type === 'topup'
          ? 'M-Pesa wallet top-up'
          : 'Bulk SMS dispatch';

    if (type === 'topup') {
      txns.push({
        id,
        schoolId: data.schoolId || schoolId,
        amountKes,
        phoneRaw: ref || '',
        phoneMasked: maskKenyanPhone(ref || ''),
        status: normStatus,
        rawStatus,
        receipt,
        checkoutRequestId,
        ref,
        failureReason,
        createdAt,
        createdAtMs: ts,
        updatedAt: createdAt,
      });
    }

    if (normStatus === 'success' || type === 'sms') {
      const direction: 'credit' | 'debit' = type === 'topup' ? 'credit' : 'debit';
      ledger.push({
        id: `srv_${id}`,
        schoolId: data.schoolId || schoolId,
        direction,
        amountKes,
        signedAmountKes: direction === 'credit' ? amountKes : -amountKes,
        kind: type,
        description: desc,
        category: type === 'topup' ? 'Wallet Top-Up' : 'Bulk SMS & Comms',
        ref,
        receipt: null,
        channel: typeof row.channel === 'string' ? row.channel : 'M-Pesa',
        createdAt,
        createdAtMs: ts,
      });
    }
  }

  return {
    balance: {
      schoolId: data.schoolId || schoolId,
      balanceKes: Number(data.balanceKes ?? 0),
      currency: data.currency || 'KES',
      updatedAt: new Date().toISOString(),
      hasRow: true,
    },
    txns: txns.sort((a, b) => b.createdAtMs - a.createdAtMs),
    ledger: ledger.sort((a, b) => b.createdAtMs - a.createdAtMs),
  };
}

export async function invokeWalletTopup(payload: {
  amount: number;
  phone: string;
  ref?: string;
  schoolId?: string | null;
  isAdmin?: boolean;
}): Promise<WalletTopupResponse> {
  const amountCheck = validateTopUpAmount(payload.amount);
  if (!amountCheck.ok) {
    return { ok: false, error: 'bad_amount', message: amountCheck.message };
  }

  const phoneCheck = normalizeWalletPhone(payload.phone);
  if (!phoneCheck.ok) {
    return { ok: false, error: 'bad_phone', message: phoneCheck.message };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    return {
      ok: false,
      error: 'not_signed_in',
      message: mapWalletTopupError('not_signed_in').message,
    };
  }

  const cleanRef = payload.ref ? payload.ref.trim().slice(0, 32) : '';
  const resolvedSchoolId = (payload.schoolId ?? getActiveSchoolId())?.trim() || null;
  const endpoint = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/wallet-topup`;

  const tryServerMpesaFallback = async (
    supabaseErrCode: string,
    supabaseErrMsg?: string
  ): Promise<WalletTopupResponse> => {
    if (payload.isAdmin && !resolvedSchoolId) {
      return {
        ok: false,
        error: 'unknown_error',
        message: 'Select a school before topping up its wallet.',
      };
    }
    if (typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub') {
      const mapped = mapWalletTopupError(supabaseErrCode || 'not_configured', supabaseErrMsg, {
        isAdmin: Boolean(payload.isAdmin),
        hasSchoolId: Boolean(resolvedSchoolId),
      });
      return {
        ok: false,
        error: mapped.code,
        message: mapped.message,
      };
    }

    const serverEndpoint = payload.isAdmin ? '/api/wallet/admin-topup' : '/api/wallet/topup/mpesa';
    const srvRes = await fetch(serverEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(SUPABASE_ANON_KEY ? { 'x-supabase-apikey': SUPABASE_ANON_KEY } : {}),
        ...(resolvedSchoolId ? { 'x-school-id': resolvedSchoolId } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(resolvedSchoolId ? { schoolId: resolvedSchoolId, school_id: resolvedSchoolId } : {}),
        amount: amountCheck.amount,
        amountKes: amountCheck.amount,
        phone: phoneCheck.phone,
        ...(cleanRef ? { ref: cleanRef } : {}),
      }),
    });

    const srvBody = (await srvRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (srvBody.offline === true) {
      return {
        ok: false,
        error: 'network_error',
        message: 'M-Pesa payment could not be initiated from offline mode. Connect to the internet and try again.',
      };
    }
    if (!srvRes.ok || srvBody.error || srvBody.ok === false) {
      const srvErrCode = String(srvBody.error ?? '').trim().toLowerCase();
      if (srvErrCode === 'not_configured' || srvRes.status === 503) {
        if (supabaseErrCode === 'daraja_auth') {
          if (!payload.isAdmin) {
            return {
              ok: false,
              error: 'daraja_auth',
              message: mapWalletTopupError('daraja_auth', undefined, { isAdmin: false }).message,
            };
          }
          const detail = supabaseErrMsg?.trim();
          return {
            ok: false,
            error: 'daraja_auth',
            message: detail
              ? `Safaricom OAuth failed on the payment gateway (${detail}). Make sure DARAJA_ENV=production and live Consumer Key & Secret are saved in Supabase Secrets — or if you saved them in App Settings > Secrets, click Publish so the live server loads them.`
              : 'Safaricom OAuth failed (daraja_auth). Check that DARAJA_ENV=production and your live Consumer Key & Secret match in Supabase Secrets — or if you uploaded secrets in App Settings > Secrets, click Publish so the live server loads them.',
          };
        }
        if (!payload.isAdmin) {
          const safeMapped = mapWalletTopupError('not_configured', undefined, {
            isAdmin: false,
            hasSchoolId: Boolean(resolvedSchoolId),
          });
          return {
            ok: false,
            error: safeMapped.code,
            message: safeMapped.message,
          };
        }
        const missingFields = Array.isArray(srvBody.missing)
          ? srvBody.missing.map((m) => String(m ?? '').trim()).filter(Boolean)
          : [];
        const prefix =
          supabaseErrCode === 'head_only'
            ? 'Supabase wallet-topup blocked this admin request (head_only) and app server Daraja secrets'
            : 'M-Pesa live Daraja secrets';
        return {
          ok: false,
          error: 'not_configured',
          message:
            missingFields.length > 0
              ? `${prefix} (${missingFields.join(', ')}) are not set on the running server yet. Add them in App Settings > Secrets and click Publish, or set them in Supabase Edge Function Secrets.`
              : typeof srvBody.message === 'string' && srvBody.message.trim()
                ? srvBody.message.trim()
                : 'M-Pesa Daraja secrets are not set on the running server yet. Add them in App Settings > Secrets and click Publish.',
        };
      }
      const mapped = mapWalletTopupError(srvBody.error, srvBody.message, {
        isAdmin: Boolean(payload.isAdmin),
        hasSchoolId: Boolean(resolvedSchoolId),
        missing: srvBody.missing,
      });
      return {
        ok: false,
        error: mapped.code,
        message: mapped.message,
      };
    }

    const txnRaw =
      srvBody.txn && typeof srvBody.txn === 'object'
        ? normalizeWalletTxnRow(srvBody.txn as Record<string, unknown>)
        : normalizeWalletTxnRow({
            id: pickFirstString(srvBody, ['txId', 'txn_id', 'id', 'checkoutRequestId', 'checkout_request_id']) ?? '',
            checkout_request_id: pickFirstString(srvBody, [
              'checkout_request_id',
              'checkoutRequestId',
            ]),
            amount: amountCheck.amount,
            phone: phoneCheck.phone,
            status: 'pending',
            ref: cleanRef || undefined,
          });

    return {
      ok: true,
      txn: txnRaw,
      message:
        typeof srvBody.message === 'string' && srvBody.message.trim()
          ? srvBody.message.trim()
          : typeof srvBody.customerMessage === 'string' && srvBody.customerMessage.trim()
            ? srvBody.customerMessage.trim()
            : WAITING_FOR_PIN_MESSAGE,
    };
  };

  try {
    const requestPayload: Record<string, unknown> = {
      amount: amountCheck.amount,
      phone: phoneCheck.phone,
      ...(cleanRef ? { ref: cleanRef } : {}),
      ...(payload.isAdmin && resolvedSchoolId
        ? {
            school_id: resolvedSchoolId,
            schoolId: resolvedSchoolId,
            active_school_id: resolvedSchoolId,
            activeSchoolId: resolvedSchoolId,
            school: resolvedSchoolId,
          }
        : {}),
    };

    const res = await resilientSupabaseFetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const rawErrCode = String(body.error ?? '').trim().toLowerCase();
    const rawBodyMsg = typeof body.message === 'string' ? body.message.trim() : '';
    const rawMsg = rawBodyMsg.toLowerCase();
    if (
      rawErrCode === 'not_configured' ||
      rawErrCode === 'daraja_auth' ||
      res.status === 503 ||
      (res.status >= 500 && !rawErrCode) ||
      (payload.isAdmin &&
        (rawErrCode === 'head_only' ||
          ((res.status === 401 || res.status === 403) && rawMsg.includes('head'))))
    ) {
      try {
        return await tryServerMpesaFallback(
          rawErrCode || (res.status === 503 ? 'not_configured' : 'daraja_auth'),
          rawBodyMsg || undefined
        );
      } catch {
        // Fall through to structured error mapping below
      }
    }

    if (!res.ok || body.error || body.ok === false) {
      const mapped = mapWalletTopupError(body.error, body.message, {
        isAdmin: Boolean(payload.isAdmin),
        hasSchoolId: Boolean(resolvedSchoolId),
        missing: body.missing,
      });
      const txnRaw =
        body.txn && typeof body.txn === 'object'
          ? normalizeWalletTxnRow(body.txn as Record<string, unknown>)
          : null;
      return {
        ok: false,
        error: mapped.code,
        message: mapped.message,
        txn: txnRaw,
      };
    }

    const txnRaw =
      body.txn && typeof body.txn === 'object'
        ? normalizeWalletTxnRow(body.txn as Record<string, unknown>)
        : normalizeWalletTxnRow({
            id: pickFirstString(body, ['txn_id', 'id', 'checkout_request_id']) ?? '',
            checkout_request_id: pickFirstString(body, [
              'checkout_request_id',
              'checkoutRequestId',
            ]),
            amount: amountCheck.amount,
            phone: phoneCheck.phone,
            status: 'pending',
            ref: cleanRef || undefined,
          });

    return {
      ok: true,
      txn: txnRaw,
      message:
        typeof body.message === 'string' && body.message.trim()
          ? body.message.trim()
          : WAITING_FOR_PIN_MESSAGE,
    };
  } catch {
    if (resolvedSchoolId) {
      try {
        return await tryServerMpesaFallback('network_error');
      } catch {
        // Fall through to standard network_error message
      }
    }
    return {
      ok: false,
      error: 'network_error',
      message: 'Network error while connecting to M-Pesa. Check your connection and try again.',
    };
  }
}

export interface PollWalletTxnOptions {
  txnId: string;
  intervalMs?: number;
  maxDurationMs?: number;
  signal?: AbortSignal;
  fetchTxn?: (id: string) => Promise<WalletTxnRecord | null>;
  onTick?: (txn: WalletTxnRecord | null, elapsedMs: number) => void;
}

export type PollWalletTxnOutcome =
  | { outcome: 'terminal'; txn: WalletTxnRecord }
  | { outcome: 'timed_out_pending'; txn: WalletTxnRecord | null }
  | { outcome: 'aborted' };

/**
 * Polls a single transaction in `wallet_txns` every 3 seconds for up to 2 minutes.
 * Returns only when status reaches a terminal state ('success' | 'cancelled' | 'timed_out' | 'failed' | 'mismatch')
 * or after 2 minutes still pending. Never fabricates success.
 */
export async function pollWalletTxnUntilSettled({
  txnId,
  intervalMs = WALLET_POLL_INTERVAL_MS,
  maxDurationMs = WALLET_POLL_TIMEOUT_MS,
  signal,
  fetchTxn = fetchWalletTxnById,
  onTick,
}: PollWalletTxnOptions): Promise<PollWalletTxnOutcome> {
  const startedAt = Date.now();
  let lastTxn: WalletTxnRecord | null = null;

  const waitDelay = (ms: number) =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });

  while (!signal?.aborted) {
    await waitDelay(intervalMs);
    if (signal?.aborted) {
      return { outcome: 'aborted' };
    }

    try {
      const txn = await fetchTxn(txnId);
      if (txn) {
        lastTxn = txn;
      }
      onTick?.(lastTxn, Date.now() - startedAt);
      if (lastTxn && lastTxn.status !== 'pending') {
        return { outcome: 'terminal', txn: lastTxn };
      }
    } catch {
      onTick?.(lastTxn, Date.now() - startedAt);
    }

    if (Date.now() - startedAt >= maxDurationMs) {
      return { outcome: 'timed_out_pending', txn: lastTxn };
    }
  }

  return { outcome: 'aborted' };
}
