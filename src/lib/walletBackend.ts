import { supabase } from './supabase';

export const WALLET_POLL_INTERVAL_MS = 3_000;
export const WALLET_POLL_TIMEOUT_MS = 120_000;
export const WALLET_POLL_MAX_ATTEMPTS = 40;
export const WALLET_MIN_AMOUNT_KES = 1;
export const WALLET_MAX_AMOUNT_KES = 250_000;
export const COUPON_MIN_DAYS = 1;
export const COUPON_MAX_DAYS = 90;
export const COUPON_DEFAULT_DAYS = 30;
export const COUPON_MAX_NOTE_LENGTH = 120;

export const WAITING_FOR_PIN_MESSAGE = 'Check your phone and enter your M-Pesa PIN';
export const POLL_TIMEOUT_PENDING_MESSAGE =
  'We have not received confirmation yet. If money left your account it will appear here automatically.';
export const MISMATCH_SUPPORT_MESSAGE =
  'We detected a payment mismatch on this transaction. Please contact support and keep your M-Pesa receipt.';
export const NOT_CONFIGURED_MESSAGE = 'Payments are not set up yet. Contact support';

export type WalletTxnKind =
  | 'topup'
  | 'coupon_issue'
  | 'coupon_redeem'
  | 'coupon_refund'
  | (string & {});

export type WalletTxnStatus =
  | 'pending'
  | 'success'
  | 'cancelled'
  | 'timed_out'
  | 'failed'
  | 'mismatch';

export interface WalletCallResult<T = Record<string, unknown>> {
  ok: boolean;
  data: T | null;
  status: number;
  code: string;
  message: string;
  isNetworkError?: boolean;
}

export interface FormattedWalletError {
  message: string;
  supportCodeLine?: string;
  requiresSignIn: boolean;
  requiresSchoolPicker: boolean;
  isNetworkError: boolean;
  status: number;
  code: string;
}

export class WalletApiError extends Error {
  readonly formatted: FormattedWalletError;

  constructor(formatted: FormattedWalletError) {
    super(formatted.message);
    this.name = 'WalletApiError';
    this.formatted = formatted;
  }
}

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
  kind: WalletTxnKind;
  amountKes: number;
  phoneRaw: string;
  phoneMasked: string;
  status: WalletTxnStatus;
  rawStatus: string;
  receipt: string | null;
  mpesaReceipt: string | null;
  checkoutRequestId: string | null;
  ref: string | null;
  failureReason: string | null;
  resultDesc: string | null;
  createdAt: string | null;
  createdAtMs: number;
  updatedAt: string | null;
  completedAt: string | null;
}

export interface WalletCouponRecord {
  id: string;
  codeHint: string;
  amountKes: number;
  status: string;
  assignedTo: string | null;
  note: string | null;
  expiresAt: string | null;
  redeemedBy: string | null;
  redeemedAt: string | null;
  createdAt: string | null;
  createdAtMs: number;
}

export interface WalletStatusResponse {
  ok: boolean;
  role: 'head' | 'teacher';
  account: 'school' | 'personal';
  currency: string;
  balance: number;
  transactions: WalletTxnRecord[];
  recentTopups: WalletTxnRecord[];
  coupons: WalletCouponRecord[];
  checked?: 'success' | 'failed' | 'pending';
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
      transactionId: string;
      checkoutRequestId: string;
      amount: number;
      currency: string;
      message: string;
    }
  | {
      ok: false;
      error: string;
      status: number;
      message: string;
      formatted: FormattedWalletError;
    };

export type WalletCouponIssueResponse =
  | {
      ok: true;
      code: string;
      couponId: string;
      amount: number;
      expiresAt: string | null;
    }
  | {
      ok: false;
      error: string;
      message: string;
      formatted: FormattedWalletError;
    };

export type WalletCouponRedeemResponse =
  | {
      ok: true;
      amount: number;
    }
  | {
      ok: false;
      error: string;
      message: string;
      formatted: FormattedWalletError;
    };

export type WalletCouponRevokeResponse =
  | {
      ok: true;
      amount: number;
    }
  | {
      ok: false;
      error: string;
      message: string;
      formatted: FormattedWalletError;
    };

/**
 * Single helper for ALL Wallet Edge Function calls (`wallet-status`, `wallet-topup`, `wallet-coupon`).
 * Checks current Supabase session, invokes via `supabase.functions.invoke`, never overrides Authorization
 * with anon/publishable keys, and parses real JSON `{ error, message }` + HTTP status on failure.
 */
export async function callWallet<T = Record<string, unknown>>(
  name: string,
  body: Record<string, unknown> = {}
): Promise<WalletCallResult<T>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return {
      ok: false,
      data: null,
      status: 401,
      code: 'not_signed_in',
      message: 'Please sign in again',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke(name, { body });

    if (error) {
      const errObj = error as {
        name?: string;
        message?: string;
        context?: { json?: () => Promise<unknown>; status?: number };
      };
      const ctx = errObj.context;
      const j = (await ctx?.json?.().catch(() => null)) as Record<string, unknown> | null;
      const ctxStatus = typeof ctx?.status === 'number' ? ctx.status : 0;

      const isNetwork = errObj.name === 'FunctionsFetchError' || (ctxStatus === 0 && !j);
      if (isNetwork) {
        return {
          ok: false,
          data: null,
          status: 0,
          code: 'network_error',
          message: '',
          isNetworkError: true,
        };
      }

      const code = typeof j?.error === 'string' ? j.error.trim() : '';
      const message = typeof j?.message === 'string' ? j.message.trim() : '';
      return {
        ok: false,
        data: null,
        status: ctxStatus || 500,
        code,
        message,
      };
    }

    if (data && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      if (record.ok === false || typeof record.error === 'string') {
        return {
          ok: false,
          data: null,
          status: typeof record.status === 'number' ? record.status : 400,
          code: typeof record.error === 'string' ? record.error.trim() : '',
          message: typeof record.message === 'string' ? record.message.trim() : '',
        };
      }
    }

    return {
      ok: true,
      data: (data ?? {}) as T,
      status: 200,
      code: '',
      message: '',
    };
  } catch {
    return {
      ok: false,
      data: null,
      status: 0,
      code: 'network_error',
      message: '',
      isNetworkError: true,
    };
  }
}

/**
 * Maps `callWallet` error replies into clear UI copy, preferring server `message`
 * while handling session expiry, role blocks, setup issues, school picker, and support codes.
 */
export function formatWalletCallError(
  res: Pick<WalletCallResult, 'status' | 'code' | 'message' | 'isNetworkError'>,
  options?: { isPlatformAdmin?: boolean }
): FormattedWalletError {
  const status = res.status ?? 0;
  const rawCode = (res.code ?? '').trim();
  const code = rawCode.toLowerCase();
  const serverMsg = (res.message ?? '').trim();

  if (res.isNetworkError || status === 0 || code === 'network_error') {
    return {
      message: 'No connection. Check your internet and tap Retry',
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: true,
      status: 0,
      code: rawCode || 'network_error',
    };
  }

  if (status === 401 || code === 'not_signed_in') {
    return {
      message: 'Your session expired. Sign in again',
      requiresSignIn: true,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 401,
      code: rawCode || 'not_signed_in',
    };
  }

  if (
    (status === 403 && (code === 'not_allowed' || code === 'head_only')) ||
    code === 'not_allowed' ||
    code === 'head_only'
  ) {
    return {
      message: 'Only the head teacher or a teacher can use the wallet',
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 403,
      code: rawCode || 'not_allowed',
    };
  }

  if (
    status === 404 ||
    serverMsg.toLowerCase().includes('school wallet is not configured')
  ) {
    return {
      message: "This school's wallet is not set up yet",
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 404,
      code: rawCode || 'not_found',
    };
  }

  if (code === 'school_required') {
    if (options?.isPlatformAdmin) {
      return {
        message: serverMsg || 'Select a school first to view its wallet.',
        requiresSignIn: false,
        requiresSchoolPicker: true,
        isNetworkError: false,
        status: status || 400,
        code: rawCode || 'school_required',
      };
    }
    return {
      message: serverMsg || 'Select a school first.',
      supportCodeLine: `Code: ${status || 400} ${rawCode || 'school_required'}`.trim(),
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 400,
      code: rawCode || 'school_required',
    };
  }

  if (status === 503 || code === 'not_configured') {
    return {
      message: NOT_CONFIGURED_MESSAGE,
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 503,
      code: rawCode || 'not_configured',
    };
  }

  if (status === 502 || code === 'daraja_auth' || code === 'daraja_rejected') {
    return {
      message:
        serverMsg ||
        'Payment gateway could not complete the request. Please try again shortly.',
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 502,
      code: rawCode || 'gateway_error',
    };
  }

  if (status === 429 || code === 'pending' || code === 'too_many_attempts') {
    return {
      message:
        serverMsg ||
        (code === 'too_many_attempts'
          ? 'Too many attempts. Please wait a few minutes and try again.'
          : 'An M-Pesa prompt is already waiting on your phone. Complete it or wait briefly before trying again.'),
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: status || 429,
      code: rawCode || 'rate_limited',
    };
  }

  const codeParts = [status ? String(status) : '', rawCode].filter(Boolean).join(' ');
  return {
    message: serverMsg || 'Something went wrong while contacting the wallet service.',
    supportCodeLine: codeParts ? `Code: ${codeParts}` : undefined,
    requiresSignIn: false,
    requiresSchoolPicker: false,
    isNetworkError: false,
    status,
    code: rawCode,
  };
}

/**
 * Validates and normalizes Kenyan mobile numbers accepted by `wallet-topup`:
 * Accepts 07..., 01..., +254..., or 254... (spaces/dashes stripped) and emits `2547XXXXXXXX` / `2541XXXXXXXX`.
 */
export function normalizeWalletPhone(
  raw: unknown
): { ok: true; phone: string; local10: string } | { ok: false; message: string } {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return {
      ok: false,
      message: 'Enter a valid Kenyan phone number (07XXXXXXXX or 2547XXXXXXXX).',
    };
  }
  const cleaned = String(raw).replace(/[\s()-]/g, '').trim();
  if (!cleaned) {
    return {
      ok: false,
      message: 'Enter your M-Pesa phone number (07XXXXXXXX or 2547XXXXXXXX).',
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
        'Enter a valid Kenyan mobile number starting with 07, 01, or 254 (e.g. 0712345678).',
    };
  }

  return {
    ok: true,
    phone: `254${local10.slice(1)}`,
    local10,
  };
}

/**
 * Masks Kenyan phone numbers cleanly as `0712 *** 678` / `0112 *** 678`.
 */
export function maskKenyanPhone(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '—';
  const text = String(raw).trim();
  if (!text) return '—';

  if (/[xX*]/.test(text)) {
    return text;
  }

  const normalized = normalizeWalletPhone(text);
  if (normalized.ok) {
    return `${normalized.local10.slice(0, 4)} *** ${normalized.local10.slice(-3)}`;
  }

  const digits = text.replace(/\D/g, '');
  if (digits.length >= 7) {
    return `${digits.slice(0, 4)} *** ${digits.slice(-3)}`;
  }
  return '—';
}

/**
 * Whole shilling amount validation between KES 1 and KES 250,000 inclusive.
 */
export function validateTopUpAmount(
  raw: unknown
): { ok: true; amount: number } | { ok: false; message: string } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return {
      ok: false,
      message: 'Enter a whole amount between KES 1 and KES 250,000.',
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
      message: 'Enter an amount between KES 1 and KES 250,000.',
    };
  }
  return { ok: true, amount: num };
}

export function normalizeCouponCodeInput(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .trim();
}

export function formatCouponHint(hint?: string | null): string {
  const clean = (hint ?? '').trim();
  if (!clean) return '…';
  return clean.startsWith('…') || clean.startsWith('...') ? clean : `…${clean}`;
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

export function formatWalletTxnKindLabel(kind: WalletTxnKind): string {
  const normalized = String(kind ?? '')
    .trim()
    .toLowerCase();
  switch (normalized) {
    case 'topup':
      return 'Top-up';
    case 'coupon_issue':
      return 'Coupon issued';
    case 'coupon_redeem':
      return 'Coupon redeemed';
    case 'coupon_refund':
      return 'Coupon refunded';
    default:
      return 'Wallet transaction';
  }
}

export function formatWalletFailureReason(rawReason?: string | null): string {
  const clean = (rawReason ?? '').trim();
  if (!clean) {
    return 'M-Pesa could not complete this transaction. Confirm your M-Pesa line and balance, then try again.';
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
  const id = pickFirstString(row, ['id', 'txn_id', 'transactionId', 'checkout_request_id']) ?? '';
  const schoolId = pickFirstString(row, ['school_id', 'school']);
  const kind = (pickFirstString(row, ['kind', 'type']) ?? 'topup') as WalletTxnKind;
  const amountKes = Math.abs(
    pickNumber(row, ['amount', 'amount_kes', 'kes_amount', 'value'], 0)
  );
  const phoneRaw =
    pickFirstString(row, ['phone', 'phone_number', 'msisdn', 'phone_masked']) ?? '';
  const phoneMasked = phoneRaw
    ? pickFirstString(row, ['phone_masked']) ?? maskKenyanPhone(phoneRaw)
    : '—';
  const rawStatus = String(row.status ?? 'pending');
  const status = normalizeWalletTxnStatus(rawStatus);
  const mpesaReceipt = pickFirstString(row, [
    'mpesa_receipt',
    'mpesa_receipt_number',
    'receipt',
    'receipt_no',
    'receipt_number',
    'trans_id',
  ]);
  const checkoutRequestId = pickFirstString(row, [
    'checkout_request_id',
    'checkoutRequestId',
    'checkout_id',
  ]);
  const ref = pickFirstString(row, ['ref', 'reference', 'account_reference']);
  const resultDesc = pickFirstString(row, [
    'result_desc',
    'failure_reason',
    'error_message',
    'reason',
    'message',
  ]);
  const createdAt = pickFirstString(row, ['created_at', 'inserted_at', 'requested_at']);
  const completedAt = pickFirstString(row, ['completed_at', 'updated_at']);

  return {
    id,
    schoolId,
    kind,
    amountKes,
    phoneRaw,
    phoneMasked,
    status,
    rawStatus,
    receipt: mpesaReceipt,
    mpesaReceipt,
    checkoutRequestId,
    ref,
    failureReason: resultDesc,
    resultDesc,
    createdAt,
    createdAtMs: parseTimestampMs(createdAt),
    updatedAt: completedAt,
    completedAt,
  };
}

export function normalizeWalletCouponRow(row: Record<string, unknown>): WalletCouponRecord {
  const id = pickFirstString(row, ['id', 'coupon_id']) ?? '';
  const codeHint = pickFirstString(row, ['code_hint', 'codeHint']) ?? '';
  const amountKes = Math.abs(pickNumber(row, ['amount', 'amount_kes'], 0));
  const status = (pickFirstString(row, ['status']) ?? 'active').toLowerCase();
  const assignedTo = pickFirstString(row, ['assigned_to', 'assignedTo']);
  const note = pickFirstString(row, ['note']);
  const expiresAt = pickFirstString(row, ['expires_at', 'expiresAt']);
  const redeemedBy = pickFirstString(row, ['redeemed_by', 'redeemedBy']);
  const redeemedAt = pickFirstString(row, ['redeemed_at', 'redeemedAt']);
  const createdAt = pickFirstString(row, ['created_at', 'createdAt']);

  return {
    id,
    codeHint,
    amountKes,
    status,
    assignedTo,
    note,
    expiresAt,
    redeemedBy,
    redeemedAt,
    createdAt,
    createdAtMs: parseTimestampMs(createdAt),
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
    kindRaw.includes('coupon_issue') ||
    rawAmount < 0
  ) {
    direction = 'debit';
  } else if (
    kindRaw.includes('credit') ||
    kindRaw.includes('topup') ||
    kindRaw.includes('top_up') ||
    kindRaw.includes('deposit') ||
    kindRaw.includes('coupon_refund') ||
    kindRaw.includes('coupon_redeem') ||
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
    (direction === 'credit' ? 'Wallet credit' : 'Wallet charge');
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
  return `KES ${Math.round(num).toLocaleString('en-KE')}`;
}

export function parseWalletStatusPayload(raw: Record<string, unknown>): WalletStatusResponse {
  const transactions = Array.isArray(raw.transactions)
    ? raw.transactions
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map(normalizeWalletTxnRow)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
    : [];

  const recentTopups = Array.isArray(raw.recentTopups)
    ? raw.recentTopups
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map(normalizeWalletTxnRow)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
    : transactions.filter((tx) => tx.kind === 'topup');

  const coupons = Array.isArray(raw.coupons)
    ? raw.coupons
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map(normalizeWalletCouponRow)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
    : [];

  const balanceNum = pickNumber(raw, ['balance', 'balance_kes'], 0);
  const currency = pickFirstString(raw, ['currency']) ?? 'KES';
  const role = raw.role === 'teacher' ? 'teacher' : 'head';
  const account = raw.account === 'personal' ? 'personal' : 'school';
  const checked =
    raw.checked === 'success' || raw.checked === 'failed' || raw.checked === 'pending'
      ? raw.checked
      : undefined;

  return {
    ok: true,
    role,
    account,
    currency,
    balance: balanceNum,
    transactions,
    recentTopups,
    coupons,
    checked,
  };
}

export async function fetchWalletStatusWithResult(options?: {
  txn?: string | null;
  school?: string | null;
  account?: 'school' | 'teacher';
  targetUserId?: string | null;
  isPlatformAdmin?: boolean;
}): Promise<
  | { ok: true; statusData: WalletStatusResponse }
  | { ok: false; formatted: FormattedWalletError; raw: WalletCallResult }
> {
  const body: Record<string, unknown> = {};
  if (options?.txn && options.txn.trim()) {
    body.txn = options.txn.trim();
  }
  if (options?.school && options.school.trim()) {
    body.school = options.school.trim();
  }
  if (options?.account) {
    body.account = options.account;
  }
  if (options?.targetUserId && options.targetUserId.trim()) {
    body.target_user_id = options.targetUserId.trim();
  }

  const res = await callWallet<Record<string, unknown>>('wallet-status', body);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      formatted: formatWalletCallError(res, {
        isPlatformAdmin: options?.isPlatformAdmin,
      }),
      raw: res,
    };
  }

  return {
    ok: true,
    statusData: parseWalletStatusPayload(res.data),
  };
}

export async function fetchWalletStatusEdge(options?: {
  txn?: string | null;
  school?: string | null;
  isPlatformAdmin?: boolean;
}): Promise<WalletStatusResponse> {
  const result = await fetchWalletStatusWithResult(options);
  if (!result.ok) {
    throw new WalletApiError(result.formatted);
  }
  return result.statusData;
}

export async function invokeWalletTopup(payload: {
  amount: number;
  phone: string;
  school?: string | null;
  account?: 'school' | 'teacher';
  targetUserId?: string | null;
  isPlatformAdmin?: boolean;
}): Promise<WalletTopupResponse> {
  const amountCheck = validateTopUpAmount(payload.amount);
  if (!amountCheck.ok) {
    const formatted: FormattedWalletError = {
      message: amountCheck.message,
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: 400,
      code: 'bad_amount',
    };
    return { ok: false, error: 'bad_amount', status: 400, message: formatted.message, formatted };
  }

  const phoneCheck = normalizeWalletPhone(payload.phone);
  if (!phoneCheck.ok) {
    const formatted: FormattedWalletError = {
      message: phoneCheck.message,
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: 400,
      code: 'bad_phone',
    };
    return { ok: false, error: 'bad_phone', status: 400, message: formatted.message, formatted };
  }

  const body: Record<string, unknown> = {
    amount: amountCheck.amount,
    phone: phoneCheck.phone,
  };
  if (payload.school && payload.school.trim()) {
    body.school = payload.school.trim();
  }
  if (payload.account) {
    body.account = payload.account;
  }
  if (payload.targetUserId && payload.targetUserId.trim()) {
    body.target_user_id = payload.targetUserId.trim();
  }

  const res = await callWallet<Record<string, unknown>>('wallet-topup', body);
  if (!res.ok || !res.data || res.data.ok !== true) {
    const formatted = formatWalletCallError(res, {
      isPlatformAdmin: payload.isPlatformAdmin,
    });
    return {
      ok: false,
      error: res.code || 'unknown_error',
      status: res.status,
      message: formatted.message,
      formatted,
    };
  }

  const resData = res.data;
  const transactionId =
    pickFirstString(resData, ['transactionId', 'transaction_id', 'id', 'txn_id']) ?? '';
  const checkoutRequestId =
    pickFirstString(resData, ['checkoutRequestId', 'checkout_request_id']) ?? '';
  const amount = pickNumber(resData, ['amount'], amountCheck.amount);
  const currency = pickFirstString(resData, ['currency']) ?? 'KES';
  const customerMessage =
    pickFirstString(resData, ['customerMessage', 'message']) ?? WAITING_FOR_PIN_MESSAGE;

  const txn = normalizeWalletTxnRow({
    id: transactionId || checkoutRequestId,
    kind: 'topup',
    checkout_request_id: checkoutRequestId || null,
    amount,
    phone: phoneCheck.phone,
    status: 'pending',
  });

  return {
    ok: true,
    txn,
    transactionId: txn.id,
    checkoutRequestId,
    amount,
    currency,
    message: customerMessage,
  };
}

export async function issueWalletCoupon(payload: {
  amount: number;
  assignedTo?: string | null;
  note?: string | null;
  days?: number;
  school?: string | null;
  isPlatformAdmin?: boolean;
}): Promise<WalletCouponIssueResponse> {
  const amountCheck = validateTopUpAmount(payload.amount);
  if (!amountCheck.ok) {
    const formatted: FormattedWalletError = {
      message: amountCheck.message,
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: 400,
      code: 'bad_amount',
    };
    return { ok: false, error: 'bad_amount', message: formatted.message, formatted };
  }

  const rawDays = payload.days ?? COUPON_DEFAULT_DAYS;
  const days = Math.min(
    COUPON_MAX_DAYS,
    Math.max(COUPON_MIN_DAYS, Math.round(Number.isFinite(rawDays) ? rawDays : COUPON_DEFAULT_DAYS))
  );
  const cleanNote = payload.note ? payload.note.trim().slice(0, COUPON_MAX_NOTE_LENGTH) : '';

  const body: Record<string, unknown> = {
    action: 'issue',
    amount: amountCheck.amount,
    days,
  };
  if (payload.assignedTo && payload.assignedTo.trim()) {
    body.assigned_to = payload.assignedTo.trim();
  }
  if (cleanNote) {
    body.note = cleanNote;
  }
  if (payload.school && payload.school.trim()) {
    body.school = payload.school.trim();
  }

  const res = await callWallet<Record<string, unknown>>('wallet-coupon', body);
  if (!res.ok || !res.data || res.data.ok !== true) {
    const formatted = formatWalletCallError(res, {
      isPlatformAdmin: payload.isPlatformAdmin,
    });
    return {
      ok: false,
      error: res.code || 'unknown_error',
      message: formatted.message,
      formatted,
    };
  }

  const resData = res.data;
  const code = pickFirstString(resData, ['code']) ?? '';
  const couponId = pickFirstString(resData, ['coupon_id', 'couponId', 'id']) ?? '';
  const amount = pickNumber(resData, ['amount'], amountCheck.amount);
  const expiresAt = pickFirstString(resData, ['expires_at', 'expiresAt']);

  if (!code) {
    const formatted = formatWalletCallError({
      status: 500,
      code: 'missing_code',
      message: 'Coupon was created without a code. Refresh your coupons list.',
    });
    return {
      ok: false,
      error: 'missing_code',
      message: formatted.message,
      formatted,
    };
  }

  return {
    ok: true,
    code,
    couponId,
    amount,
    expiresAt,
  };
}

export async function redeemWalletCoupon(
  rawCode: string
): Promise<WalletCouponRedeemResponse> {
  const code = normalizeCouponCodeInput(rawCode);
  if (!code) {
    const formatted: FormattedWalletError = {
      message: 'Enter a coupon code first.',
      requiresSignIn: false,
      requiresSchoolPicker: false,
      isNetworkError: false,
      status: 400,
      code: 'invalid_code',
    };
    return { ok: false, error: 'invalid_code', message: formatted.message, formatted };
  }

  const res = await callWallet<Record<string, unknown>>('wallet-coupon', {
    action: 'redeem',
    code,
  });

  if (!res.ok || !res.data || res.data.ok !== true) {
    const formatted = formatWalletCallError(res);
    return {
      ok: false,
      error: res.code || 'unknown_error',
      message: formatted.message,
      formatted,
    };
  }

  const amount = pickNumber(res.data, ['amount'], 0);
  return { ok: true, amount };
}

export async function revokeWalletCoupon(
  couponId: string,
  school?: string | null,
  isPlatformAdmin?: boolean
): Promise<WalletCouponRevokeResponse> {
  const cleanId = couponId.trim();
  if (!cleanId) {
    const formatted = formatWalletCallError({
      status: 404,
      code: 'not_found',
      message: 'Coupon not found.',
    });
    return { ok: false, error: 'not_found', message: formatted.message, formatted };
  }

  const body: Record<string, unknown> = {
    action: 'revoke',
    coupon_id: cleanId,
  };
  if (school && school.trim()) {
    body.school = school.trim();
  }

  const res = await callWallet<Record<string, unknown>>('wallet-coupon', body);
  if (!res.ok || !res.data || res.data.ok !== true) {
    const formatted = formatWalletCallError(res, { isPlatformAdmin });
    return {
      ok: false,
      error: res.code || 'unknown_error',
      message: formatted.message,
      formatted,
    };
  }

  const amount = pickNumber(res.data, ['amount'], 0);
  return { ok: true, amount };
}

export interface PollWalletTxnOptions {
  txnId: string;
  school?: string | null;
  isPlatformAdmin?: boolean;
  intervalMs?: number;
  maxDurationMs?: number;
  signal?: AbortSignal;
  fetchTxn?: (id: string) => Promise<WalletTxnRecord | null>;
  fetchStatusSnapshot?: () => Promise<WalletStatusResponse>;
  onTick?: (
    txn: WalletTxnRecord | null,
    elapsedMs: number,
    snapshot?: WalletStatusResponse | null
  ) => void;
}

export type PollWalletTxnOutcome =
  | { outcome: 'terminal'; txn: WalletTxnRecord; snapshot?: WalletStatusResponse | null }
  | { outcome: 'timed_out_pending'; txn: WalletTxnRecord | null; snapshot?: WalletStatusResponse | null }
  | { outcome: 'auth_error'; formatted: FormattedWalletError }
  | { outcome: 'aborted' };

/**
 * Polls `wallet-status` every 3 seconds for up to 2 minutes watching `transactionId`.
 * Stops immediately on 401/not_signed_in (never retries auth errors in a loop).
 * Never fabricates success.
 */
export async function pollWalletTxnUntilSettled({
  txnId,
  school,
  isPlatformAdmin,
  intervalMs = WALLET_POLL_INTERVAL_MS,
  maxDurationMs = WALLET_POLL_TIMEOUT_MS,
  signal,
  fetchTxn,
  fetchStatusSnapshot,
  onTick,
}: PollWalletTxnOptions): Promise<PollWalletTxnOutcome> {
  const startedAt = Date.now();
  let lastTxn: WalletTxnRecord | null = null;
  let lastSnapshot: WalletStatusResponse | null = null;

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

  const loadSnapshotAndFindTxn = async (): Promise<WalletTxnRecord | null> => {
    if (fetchTxn) {
      return fetchTxn(txnId);
    }
    const statusLoader =
      fetchStatusSnapshot ??
      (() =>
        fetchWalletStatusEdge({
          ...(school ? { school } : {}),
          isPlatformAdmin,
        }));
    const status = await statusLoader();
    lastSnapshot = status;
    return (
      status.transactions.find((item) => item.id === txnId) ||
      status.recentTopups.find((item) => item.id === txnId) ||
      null
    );
  };

  while (!signal?.aborted) {
    await waitDelay(intervalMs);
    if (signal?.aborted) {
      return { outcome: 'aborted' };
    }

    try {
      const txn = await loadSnapshotAndFindTxn();
      if (txn) {
        lastTxn = txn;
      }
      onTick?.(lastTxn, Date.now() - startedAt, lastSnapshot);
      if (lastTxn && lastTxn.status !== 'pending') {
        return { outcome: 'terminal', txn: lastTxn, snapshot: lastSnapshot };
      }
    } catch (err) {
      if (err instanceof WalletApiError && err.formatted.requiresSignIn) {
        return { outcome: 'auth_error', formatted: err.formatted };
      }
      onTick?.(lastTxn, Date.now() - startedAt, lastSnapshot);
    }

    if (Date.now() - startedAt >= maxDurationMs) {
      return { outcome: 'timed_out_pending', txn: lastTxn, snapshot: lastSnapshot };
    }
  }

  return { outcome: 'aborted' };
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

