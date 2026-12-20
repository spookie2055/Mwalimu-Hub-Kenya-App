import crypto from 'crypto';
import type { SmsProviderConfig } from '../src/lib/monetisation.ts';
import { roundMoney } from '../src/lib/monetisation.ts';

export const TEXIN_BASE_URL = 'https://sms.texin.co.ke/api/';
export const DEFAULT_SMS_REQUEST_TIMEOUT_MS = 15_000;

export type SmsErrorClass =
  | 'not_configured'
  | 'auth_error'
  | 'rate_limited'
  | 'insufficient_credit'
  | 'rejected_before_accept'
  | 'timeout_uncertain'
  | 'network_error'
  | 'simulation_mode'
  | 'invalid_input'
  | 'unknown';

export type KenyanMobileNetwork = 'safaricom' | 'airtel' | 'telkom' | 'other';

export interface SmsSegmentEstimate {
  encoding: 'GSM-7' | 'Unicode';
  characterCount: number;
  segments: number;
  charsPerSegment: number;
  charsRemainingInCurrentSegment: number;
  containsEmojiOrSpecial: boolean;
}

export interface TexinConnectionResult {
  ok: boolean;
  configured: boolean;
  httpStatus: number;
  message: string;
  errorClass?: SmsErrorClass;
  rawSummary?: Record<string, unknown>;
}

export interface TexinBalanceResult {
  ok: boolean;
  balanceKes: number | null;
  currency: string;
  httpStatus: number;
  message: string;
  errorClass?: SmsErrorClass;
}

export interface TexinSenderIdsResult {
  ok: boolean;
  senderIds: string[];
  defaultSenderId: string | null;
  httpStatus: number;
  message: string;
  errorClass?: SmsErrorClass;
}

export interface ProviderRecipientOutcome {
  recipient: string;
  status: 'accepted' | 'delivered' | 'failed' | 'pending_reconciliation' | 'simulation';
  messageId?: string;
  unitsUsed?: number;
  costKes?: number;
  reason?: string;
}

export interface ProviderSendResult {
  ok: boolean;
  providerKey: string;
  providerName: string;
  messageId: string | null;
  acceptedCount: number;
  failedCount: number;
  unitsUsed: number | null;
  costKes: number | null;
  newBalanceKes: number | null;
  simulationMode: boolean;
  acceptanceUncertain: boolean;
  failedRecipients: Array<{ recipient: string; reason: string }>;
  recipientOutcomes: ProviderRecipientOutcome[];
  deliveryStatus: 'submitted' | 'delivered' | 'failed' | 'pending_reconciliation' | 'simulation';
  message: string;
  errorClass?: SmsErrorClass;
  httpStatus: number;
}

export interface ProviderDeliveryStatusResult {
  ok: boolean;
  providerKey: string;
  messageId: string;
  status: 'submitted' | 'delivered' | 'failed' | 'pending_reconciliation' | 'simulation' | 'unknown';
  providerStatusText: string;
  unitsUsed: number | null;
  costKes: number | null;
  simulationMode: boolean;
  message: string;
  errorClass?: SmsErrorClass;
}

export interface TexinTopupResult {
  ok: boolean;
  reference: string | null;
  status: string;
  amountKes: number | null;
  message: string;
  errorClass?: SmsErrorClass;
  httpStatus: number;
}

/**
 * Redacts any credential-like strings or the actual API key from logs and error messages.
 */
export function redactSmsSecrets(input: string, extraSecret?: string): string {
  let out = String(input || '');
  if (extraSecret && extraSecret.length >= 4) {
    out = out.split(extraSecret).join('[REDACTED]');
  }
  const envKeys = [
    process.env.TEXIN_API_KEY,
    process.env.AT_API_KEY,
    process.env.AFRICASTALKING_API_KEY,
    process.env.BEEP_API_KEY,
  ];
  for (const key of envKeys) {
    if (key && key.trim().length >= 4) {
      out = out.split(key.trim()).join('[REDACTED]');
    }
  }
  out = out.replace(/("api_key"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
  out = out.replace(/(api[_-]?key[=:\s]+)[A-Za-z0-9._-]{8,}/gi, '$1[REDACTED]');
  out = out.replace(/(apikey[=:\s]+)[^&\s"']{6,}/gi, '$1[REDACTED]');
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED]');
  return out.slice(0, 320);
}

/**
 * Normalizes a Kenyan or international phone number to E.164 (`+2547XXXXXXXX`).
 */
export function normalizePhoneE164(raw: unknown): string | null {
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

/**
 * Formats a phone number strictly as Texin expects: `2547XXXXXXXX` / `2541XXXXXXXX` (no leading `+`).
 */
export function toTexinRecipient(raw: unknown): string | null {
  const e164 = normalizePhoneE164(raw);
  if (!e164) return null;
  const digits = e164.replace(/^\+/, '');
  return /^254[17]\d{8}$/.test(digits) ? digits : null;
}

/**
 * Detects approximate Kenyan mobile operator prefix for cost comparison.
 */
export function detectKenyanNetwork(raw: unknown): KenyanMobileNetwork {
  const digits = toTexinRecipient(raw);
  if (!digits) return 'other';
  const local = `0${digits.slice(3)}`;
  const p3 = local.slice(0, 3);
  const p4 = local.slice(0, 4);
  if (
    p3 === '070' ||
    p3 === '071' ||
    p3 === '072' ||
    p3 === '074' ||
    p3 === '079' ||
    p3 === '011' ||
    p4 === '0757' ||
    p4 === '0758' ||
    p4 === '0759' ||
    p4 === '0768' ||
    p4 === '0769'
  ) {
    return 'safaricom';
  }
  if (p3 === '073' || p3 === '078' || p3 === '010' || p4 === '0750' || p4 === '0751' || p4 === '0752' || p4 === '0753' || p4 === '0754' || p4 === '0755' || p4 === '0756' || p4 === '0762') {
    return 'airtel';
  }
  if (p3 === '077') {
    return 'telkom';
  }
  return 'other';
}

/**
 * Accurate GSM-7 vs Unicode SMS segment calculator.
 * Up to 160 GSM chars = 1 segment, concatenated GSM = 153 chars/segment.
 * Up to 70 Unicode chars = 1 segment, concatenated Unicode = 67 chars/segment.
 */
export function estimateSmsSegmentsDetail(text: string): SmsSegmentEstimate {
  const trimmed = String(text ?? '').trim();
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
  const hasNonAscii = /[^\u0020-\u007E\n\r]/.test(trimmed);
  const encoding: 'GSM-7' | 'Unicode' = hasNonAscii ? 'Unicode' : 'GSM-7';
  const len = trimmed.length;
  if (hasNonAscii) {
    const segments = len <= 70 ? 1 : Math.ceil(len / 67);
    const charsPerSegment = segments === 1 ? 70 : 67;
    const capacity = segments === 1 ? 70 : segments * 67;
    return {
      encoding,
      characterCount: len,
      segments,
      charsPerSegment,
      charsRemainingInCurrentSegment: Math.max(0, capacity - len),
      containsEmojiOrSpecial: true,
    };
  }
  const segments = len <= 160 ? 1 : Math.ceil(len / 153);
  const charsPerSegment = segments === 1 ? 160 : 153;
  const capacity = segments === 1 ? 160 : segments * 153;
  return {
    encoding,
    characterCount: len,
    segments,
    charsPerSegment,
    charsRemainingInCurrentSegment: Math.max(0, capacity - len),
    containsEmojiOrSpecial: false,
  };
}

/**
 * Reads Texin secret configuration strictly from server environment variables.
 * Never returns the raw key in any API response.
 */
export function getTexinConfig(): {
  apiKey: string;
  senderId: string;
  baseUrl: string;
  configured: boolean;
} {
  const apiKey = (process.env.TEXIN_API_KEY || '').trim();
  const isPlaceholder =
    !apiKey ||
    /^your[_-]/i.test(apiKey) ||
    /^placeholder/i.test(apiKey) ||
    apiKey.length < 8;
  const senderId = (process.env.TEXIN_SENDER_ID || 'Texin').trim() || 'Texin';
  return {
    apiKey: isPlaceholder ? '' : apiKey,
    senderId,
    baseUrl: TEXIN_BASE_URL,
    configured: !isPlaceholder,
  };
}

export function getAfricasTalkingEnvConfig(): {
  username: string;
  apiKey: string;
  senderId: string;
  configured: boolean;
} {
  const username = (process.env.AT_USERNAME || process.env.AFRICASTALKING_USERNAME || '').trim();
  const apiKey = (process.env.AT_API_KEY || process.env.AFRICASTALKING_API_KEY || '').trim();
  const senderId = (process.env.AT_SENDER_ID || process.env.AFRICASTALKING_SENDER_ID || '').trim();
  return {
    username,
    apiKey,
    senderId,
    configured: Boolean(username && apiKey),
  };
}

export const BEEP_DEFAULT_BASE_URL = 'https://sms.beepafrica.com/SMSApi/';

export function getBeepAfricaEnvConfig(): {
  apiKey: string;
  userId: string;
  senderId: string;
  baseUrl: string;
  configured: boolean;
} {
  const apiKey = (process.env.BEEP_API_KEY || '').trim();
  const userId = (process.env.BEEP_USER_ID || '').trim();
  const senderId = (process.env.BEEP_SENDER_ID || '').trim();
  const rawBase = (process.env.BEEP_BASE_URL || BEEP_DEFAULT_BASE_URL).trim();
  const baseUrl = (rawBase || BEEP_DEFAULT_BASE_URL).replace(/\/+$/, '') + '/';
  const isPlaceholder =
    !apiKey ||
    /^your[_-]/i.test(apiKey) ||
    /^placeholder/i.test(apiKey) ||
    apiKey.length < 8;
  return {
    apiKey: isPlaceholder ? '' : apiKey,
    userId,
    senderId,
    baseUrl,
    configured: !isPlaceholder,
  };
}

function beepUrl(endpointPath: string, baseUrl: string): string {
  const clean = endpointPath.replace(/^\/+/, '');
  return `${baseUrl.replace(/\/+$/, '')}/${clean}`;
}

async function fetchBeepFormWithTimeout(params: {
  url: string;
  form: Record<string, string>;
  apiKey: string;
  timeoutMs: number;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  json: Record<string, unknown> | null;
  rawText: string;
  timedOut: boolean;
  networkError: string | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const body = new URLSearchParams(params.form).toString();
    const res = await fetch(params.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json, text/plain;q=0.8',
        apikey: params.apiKey,
      },
      body,
      signal: controller.signal,
    });
    const rawText = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        json = parsed as Record<string, unknown>;
      }
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      httpStatus: res.status,
      json,
      rawText: redactSmsSecrets(rawText, params.apiKey),
      timedOut: false,
      networkError: null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      httpStatus: 0,
      json: null,
      rawText: '',
      timedOut: isAbort,
      networkError: isAbort ? null : redactSmsSecrets(msg, params.apiKey),
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractBeepPayload(json: Record<string, unknown> | null): Record<string, unknown> {
  if (!json) return {};
  if (json.response && typeof json.response === 'object' && !Array.isArray(json.response)) {
    return { ...json, ...(json.response as Record<string, unknown>) };
  }
  if (json.data && typeof json.data === 'object' && !Array.isArray(json.data)) {
    return { ...json, ...(json.data as Record<string, unknown>) };
  }
  return json;
}

export async function beepTestConnection(timeoutMs = 12_000): Promise<{
  ok: boolean;
  httpStatus: number;
  balanceKes: number | null;
  currency: string;
  accountStatus: string | null;
  message: string;
  errorClass?: SmsErrorClass;
}> {
  const cfg = getBeepAfricaEnvConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      httpStatus: 503,
      balanceKes: null,
      currency: 'KES',
      accountStatus: null,
      message: 'BEEP_API_KEY is not configured in server secrets. Add it in AI Studio → Settings → Secrets.',
      errorClass: 'not_configured',
    };
  }

  const form: Record<string, string> = { output: 'json' };
  if (cfg.userId) form.userid = cfg.userId;

  const res = await fetchBeepFormWithTimeout({
    url: beepUrl('account/readstatus', cfg.baseUrl),
    form,
    apiKey: cfg.apiKey,
    timeoutMs,
  });

  if (res.timedOut) {
    return {
      ok: false,
      httpStatus: 504,
      balanceKes: null,
      currency: 'KES',
      accountStatus: null,
      message: 'Beep Africa account status request timed out.',
      errorClass: 'network_error',
    };
  }
  if (res.networkError) {
    return {
      ok: false,
      httpStatus: 502,
      balanceKes: null,
      currency: 'KES',
      accountStatus: null,
      message: `Could not reach Beep Africa API: ${res.networkError}`,
      errorClass: 'network_error',
    };
  }

  const payload = extractBeepPayload(res.json);
  const statusStr = String(payload.status ?? '').trim().toLowerCase();
  const statusCode = String(payload.statusCode ?? '').trim();
  const reason = redactSmsSecrets(
    String(payload.reason ?? payload.message ?? payload.error ?? res.rawText ?? ''),
    cfg.apiKey
  );
  const balance = parseFiniteNumber(
    payload.smsBalance ?? payload.balance ?? payload.credits ?? payload.walletBalance ?? payload.credit
  );
  const ok =
    res.ok &&
    (statusStr === 'success' ||
      statusStr === 'ok' ||
      statusStr === 'active' ||
      statusCode === '200' ||
      statusCode === '300' ||
      balance !== null);

  if (!ok) {
    const errClass = classifyHttpError(res.httpStatus, reason);
    logSmsEvent('beep_test_connection_failed', { status: res.httpStatus, errorClass: errClass });
    return {
      ok: false,
      httpStatus: res.httpStatus || 502,
      balanceKes: balance !== null ? roundMoney(balance) : null,
      currency: 'KES',
      accountStatus: statusStr || null,
      message: reason || `Beep Africa rejected connection check (HTTP ${res.httpStatus}).`,
      errorClass: errClass,
    };
  }

  logSmsEvent('beep_test_connection_ok', { hasBalance: balance !== null });
  return {
    ok: true,
    httpStatus: res.httpStatus,
    balanceKes: balance !== null ? roundMoney(balance) : null,
    currency: String(payload.currency || 'KES').toUpperCase(),
    accountStatus: statusStr || 'active',
    message:
      balance !== null
        ? `Connected to Beep Africa. Available balance: ${roundMoney(balance).toFixed(2)}`
        : 'Connected to Beep Africa account API successfully.',
  };
}

export async function beepGetBalance(timeoutMs = 12_000): Promise<{
  ok: boolean;
  balanceKes: number | null;
  currency: string;
  httpStatus: number;
  message: string;
  errorClass?: SmsErrorClass;
}> {
  const res = await beepTestConnection(timeoutMs);
  return {
    ok: res.ok,
    balanceKes: res.balanceKes,
    currency: res.currency,
    httpStatus: res.httpStatus,
    message: res.message,
    ...(res.errorClass ? { errorClass: res.errorClass } : {}),
  };
}

export async function beepSendSms(params: {
  recipients: string[];
  message: string;
  senderId?: string;
  timeoutMs?: number;
}): Promise<ProviderSendResult> {
  const cfg = getBeepAfricaEnvConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      messageId: null,
      acceptedCount: 0,
      failedCount: params.recipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: params.recipients.map((recipient) => ({ recipient, reason: 'BEEP_API_KEY missing' })),
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'BEEP_API_KEY is not configured in server secrets. Add it in AI Studio → Settings → Secrets.',
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }

  const validRecipients: string[] = [];
  const invalidRecipients: Array<{ recipient: string; reason: string }> = [];
  for (const rawPhone of params.recipients) {
    const normalized = toTexinRecipient(rawPhone); // 2547XXXXXXXX / 2541XXXXXXXX (no '+')
    if (normalized) validRecipients.push(normalized);
    else invalidRecipients.push({ recipient: rawPhone, reason: 'Invalid Kenyan mobile number' });
  }

  if (validRecipients.length === 0) {
    return {
      ok: false,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      messageId: null,
      acceptedCount: 0,
      failedCount: invalidRecipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: invalidRecipients,
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'No valid Kenyan recipient phone numbers (2547XXXXXXXX).',
      errorClass: 'invalid_input',
      httpStatus: 400,
    };
  }

  const segInfo = estimateSmsSegmentsDetail(params.message);
  const senderId = (params.senderId || cfg.senderId || '').trim().slice(0, 20);
  const form: Record<string, string> = {
    mobile: validRecipients.join(','),
    msg: params.message,
    sendMethod: 'quick',
    msgType: segInfo.encoding === 'Unicode' ? 'unicode' : 'text',
    output: 'json',
  };
  if (senderId) form.senderid = senderId;
  if (cfg.userId) form.userid = cfg.userId;

  const res = await fetchBeepFormWithTimeout({
    url: beepUrl('send', cfg.baseUrl),
    form,
    apiKey: cfg.apiKey,
    timeoutMs: params.timeoutMs ?? DEFAULT_SMS_REQUEST_TIMEOUT_MS,
  });

  // CRITICAL: Never auto-retry or fail over on POST timeout (prevents duplicate sends).
  if (res.timedOut) {
    logSmsEvent('beep_send_sms_timeout_uncertain', { recipientCount: validRecipients.length });
    return {
      ok: false,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      messageId: null,
      acceptedCount: 0,
      failedCount: invalidRecipients.length,
      unitsUsed: null,
      costKes: null,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: true,
      failedRecipients: invalidRecipients,
      recipientOutcomes: validRecipients.map((recipient) => ({
        recipient,
        status: 'pending_reconciliation' as const,
        reason: 'Request timed out; provider acceptance uncertain.',
      })),
      deliveryStatus: 'pending_reconciliation',
      message: 'Beep Africa request timed out. Marked pending reconciliation to prevent duplicate SMS sends.',
      errorClass: 'timeout_uncertain',
      httpStatus: 504,
    };
  }

  if (res.networkError) {
    const likelyUncertain =
      !res.networkError.toLowerCase().includes('enotfound') &&
      !res.networkError.toLowerCase().includes('econnrefused');
    logSmsEvent('beep_send_sms_network_error', { error: res.networkError, uncertain: likelyUncertain });
    return {
      ok: false,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      messageId: null,
      acceptedCount: 0,
      failedCount: likelyUncertain ? invalidRecipients.length : params.recipients.length,
      unitsUsed: likelyUncertain ? null : 0,
      costKes: likelyUncertain ? null : 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: likelyUncertain,
      failedRecipients: likelyUncertain
        ? invalidRecipients
        : [
            ...invalidRecipients,
            ...validRecipients.map((recipient) => ({ recipient, reason: res.networkError || 'Network error' })),
          ],
      recipientOutcomes: [],
      deliveryStatus: likelyUncertain ? 'pending_reconciliation' : 'failed',
      message: likelyUncertain
        ? 'Network dropped before confirmation from Beep Africa. Marked pending reconciliation.'
        : `Could not connect to Beep Africa API: ${res.networkError}`,
      errorClass: likelyUncertain ? 'timeout_uncertain' : 'network_error',
      httpStatus: 502,
    };
  }

  const payload = extractBeepPayload(res.json);
  const statusStr = String(payload.status ?? '').trim().toLowerCase();
  const statusCode = String(payload.statusCode ?? '').trim();
  const messageIdRaw = payload.transactionId ?? payload.messageId ?? payload.message_id ?? payload.id;
  const messageId =
    typeof messageIdRaw === 'string' && messageIdRaw.trim()
      ? messageIdRaw.trim()
      : typeof messageIdRaw === 'number'
      ? String(messageIdRaw)
      : null;
  const unitsUsed = parseFiniteNumber(payload.units_used ?? payload.units ?? payload.smsCount);
  const costKes = parseFiniteNumber(payload.cost ?? payload.total_cost);
  const newBalanceKes = parseFiniteNumber(payload.new_balance ?? payload.balance ?? payload.smsBalance);
  const message = redactSmsSecrets(
    String(
      payload.reason ??
        payload.message ??
        payload.error ??
        (res.rawText || `Beep Africa HTTP ${res.httpStatus}`)
    ),
    cfg.apiKey
  );

  const accepted =
    res.ok &&
    (statusStr === 'success' ||
      statusStr === 'ok' ||
      statusStr === 'queued' ||
      statusStr === 'submitted' ||
      statusCode === '300' ||
      statusCode === '200');

  if (!accepted) {
    const errClass = classifyHttpError(res.httpStatus, message);
    logSmsEvent('beep_send_sms_rejected', { status: res.httpStatus, statusCode, errorClass: errClass });
    return {
      ok: false,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      messageId,
      acceptedCount: 0,
      failedCount: params.recipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: [
        ...invalidRecipients,
        ...validRecipients.map((recipient) => ({ recipient, reason: message })),
      ],
      recipientOutcomes: validRecipients.map((recipient) => ({ recipient, status: 'failed' as const, reason: message })),
      deliveryStatus: 'failed',
      message,
      errorClass: errClass,
      httpStatus: res.httpStatus || 502,
    };
  }

  logSmsEvent('beep_send_sms_accepted', {
    messageId,
    recipientCount: validRecipients.length,
    hasCost: costKes !== null,
  });

  return {
    ok: true,
    providerKey: 'beep_africa',
    providerName: 'Beep Africa',
    messageId,
    acceptedCount: validRecipients.length,
    failedCount: invalidRecipients.length,
    unitsUsed: unitsUsed !== null ? Math.max(1, Math.round(unitsUsed)) : validRecipients.length * Math.max(1, segInfo.segments),
    costKes: costKes !== null ? roundMoney(Math.max(0, costKes)) : null,
    newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
    simulationMode: false,
    acceptanceUncertain: false,
    failedRecipients: invalidRecipients,
    recipientOutcomes: validRecipients.map((recipient) => ({
      recipient,
      status: 'accepted' as const,
      ...(messageId ? { messageId } : {}),
    })),
    deliveryStatus: 'submitted',
    message: message || 'Message accepted by Beep Africa.',
    httpStatus: res.httpStatus,
  };
}

function texinUrl(endpointPath: string): string {
  const clean = endpointPath.replace(/^\/+/, '').replace(/^api\/+/, '');
  return `${TEXIN_BASE_URL}${clean}`;
}

function classifyHttpError(status: number, message: string): SmsErrorClass {
  const lower = message.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid api') || lower.includes('unauthoriz') || lower.includes('forbidden')) {
    return 'auth_error';
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'rate_limited';
  }
  if (lower.includes('insufficient') || lower.includes('low balance') || lower.includes('not enough credit') || lower.includes('no credit')) {
    return 'insufficient_credit';
  }
  if (status >= 400 && status < 500) {
    return 'rejected_before_accept';
  }
  if (status >= 500) {
    return 'network_error';
  }
  return 'unknown';
}

function parseFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.-]/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseBooleanFlag(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }
  return false;
}

function extractTexinPayload(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
    return { ...(raw.data as Record<string, unknown>), ...raw };
  }
  return raw;
}

async function fetchJsonWithTimeout(params: {
  url: string;
  method: 'GET' | 'POST';
  body?: Record<string, unknown>;
  timeoutMs?: number;
  secretToRedact?: string;
}): Promise<{
  ok: boolean;
  status: number;
  json: Record<string, unknown> | null;
  rawText: string;
  timedOut: boolean;
  networkError: string | null;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    params.timeoutMs ?? DEFAULT_SMS_REQUEST_TIMEOUT_MS
  );

  try {
    const res = await fetch(params.url, {
      method: params.method,
      headers: {
        Accept: 'application/json',
        ...(params.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(params.body ? { body: JSON.stringify(params.body) } : {}),
      signal: controller.signal,
    });
    const rawText = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      const parsed = rawText ? JSON.parse(rawText) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        json = parsed as Record<string, unknown>;
      }
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      json,
      rawText: redactSmsSecrets(rawText, params.secretToRedact),
      timedOut: false,
      networkError: null,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
    const msg = redactSmsSecrets(
      err instanceof Error ? err.message : 'Network request failed.',
      params.secretToRedact
    );
    return {
      ok: false,
      status: 0,
      json: null,
      rawText: '',
      timedOut: isAbort,
      networkError: msg,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function logSmsEvent(event: string, meta: Record<string, unknown>): void {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/key|secret|token|password/i.test(k)) {
      sanitized[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      sanitized[k] = redactSmsSecrets(v);
    } else {
      sanitized[k] = v;
    }
  }
  console.log(JSON.stringify({ scope: 'sms_provider', event, ts: new Date().toISOString(), ...sanitized }));
}

// -----------------------------------------------------------------------------
// Texin BulkSMS Adapter (`https://sms.texin.co.ke/api/`)
// All authenticated endpoints send `{ api_key: SERVER_SIDE_SECRET }` in JSON body.
// -----------------------------------------------------------------------------

export async function texinTestConnection(options?: {
  timeoutMs?: number;
}): Promise<TexinConnectionResult> {
  const cfg = getTexinConfig();
  const res = await fetchJsonWithTimeout({
    url: texinUrl('test_connection'),
    method: 'GET',
    timeoutMs: options?.timeoutMs ?? 10_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut) {
    logSmsEvent('texin_test_connection_timeout', { configured: cfg.configured });
    return {
      ok: false,
      configured: cfg.configured,
      httpStatus: 0,
      message: 'Texin connection test timed out. Please try again.',
      errorClass: 'timeout_uncertain',
    };
  }

  if (res.networkError) {
    logSmsEvent('texin_test_connection_error', { configured: cfg.configured, error: res.networkError });
    return {
      ok: false,
      configured: cfg.configured,
      httpStatus: 0,
      message: `Could not reach Texin API: ${res.networkError}`,
      errorClass: 'network_error',
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const explicitSuccess =
    payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const msg = redactSmsSecrets(
    String(payload.message ?? payload.status ?? (explicitSuccess ? 'Texin API reachable.' : `HTTP ${res.status}`)),
    cfg.apiKey
  );

  logSmsEvent('texin_test_connection', { ok: res.ok && explicitSuccess, status: res.status });
  return {
    ok: res.ok && explicitSuccess,
    configured: cfg.configured,
    httpStatus: res.status,
    message: msg,
    ...(!(res.ok && explicitSuccess) ? { errorClass: classifyHttpError(res.status, msg) } : {}),
    rawSummary: {
      status: payload.status ?? (res.ok ? 'ok' : 'error'),
      ...(payload.version !== undefined ? { version: payload.version } : {}),
      ...(payload.simulation_mode !== undefined ? { simulation_mode: parseBooleanFlag(payload.simulation_mode) } : {}),
    },
  };
}

export async function texinGetBalance(options?: {
  timeoutMs?: number;
}): Promise<TexinBalanceResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      balanceKes: null,
      currency: 'KES',
      httpStatus: 503,
      message: 'TEXIN_API_KEY is not configured on the server. Add it in Settings > Secrets.',
      errorClass: 'not_configured',
    };
  }

  const res = await fetchJsonWithTimeout({
    url: texinUrl('get_balance'),
    method: 'POST',
    body: { api_key: cfg.apiKey },
    timeoutMs: options?.timeoutMs ?? 10_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut || res.networkError) {
    const message = res.timedOut
      ? 'Texin balance request timed out.'
      : `Could not reach Texin balance API: ${res.networkError}`;
    logSmsEvent('texin_get_balance_error', { error: message });
    return {
      ok: false,
      balanceKes: null,
      currency: 'KES',
      httpStatus: 0,
      message,
      errorClass: res.timedOut ? 'timeout_uncertain' : 'network_error',
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const rawBalance =
    payload.balance ??
    payload.new_balance ??
    payload.credit_balance ??
    payload.credits ??
    payload.amount;
  const balanceKes = parseFiniteNumber(rawBalance);
  const currency = String(payload.currency || 'KES').toUpperCase();
  const message = redactSmsSecrets(
    String(
      payload.message ??
        payload.error ??
        (success && balanceKes !== null
          ? `Balance retrieved: ${currency} ${roundMoney(balanceKes)}`
          : `Texin rejected balance lookup (HTTP ${res.status}).`)
    ),
    cfg.apiKey
  );

  logSmsEvent('texin_get_balance', { ok: res.ok && success, status: res.status, hasBalance: balanceKes !== null });
  return {
    ok: res.ok && success && balanceKes !== null,
    balanceKes: balanceKes !== null ? roundMoney(balanceKes) : null,
    currency,
    httpStatus: res.status,
    message,
    ...(!(res.ok && success && balanceKes !== null)
      ? { errorClass: classifyHttpError(res.status, message) }
      : {}),
  };
}

export async function texinGetSenderIds(options?: {
  timeoutMs?: number;
}): Promise<TexinSenderIdsResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      senderIds: [],
      defaultSenderId: null,
      httpStatus: 503,
      message: 'TEXIN_API_KEY is not configured on the server. Add it in Settings > Secrets.',
      errorClass: 'not_configured',
    };
  }

  const res = await fetchJsonWithTimeout({
    url: texinUrl('get_sender_ids'),
    method: 'POST',
    body: { api_key: cfg.apiKey },
    timeoutMs: options?.timeoutMs ?? 10_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut || res.networkError) {
    const message = res.timedOut
      ? 'Texin sender ID lookup timed out.'
      : `Could not reach Texin sender ID API: ${res.networkError}`;
    logSmsEvent('texin_get_sender_ids_error', { error: message });
    return {
      ok: false,
      senderIds: [],
      defaultSenderId: null,
      httpStatus: 0,
      message,
      errorClass: res.timedOut ? 'timeout_uncertain' : 'network_error',
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const rawList =
    payload.sender_ids ?? payload.senderIds ?? payload.senders ?? payload.data ?? [];
  const senderIds: string[] = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (typeof item === 'string' && item.trim()) {
        senderIds.push(item.trim().slice(0, 20));
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const name = String(rec.sender_id ?? rec.senderId ?? rec.name ?? rec.id ?? '').trim();
        if (name) senderIds.push(name.slice(0, 20));
      }
    }
  }
  const uniqueIds = Array.from(new Set(senderIds));
  const defaultSenderId =
    (typeof payload.default_sender_id === 'string' && payload.default_sender_id.trim()) ||
    uniqueIds[0] ||
    null;
  const message = redactSmsSecrets(
    String(
      payload.message ??
        payload.error ??
        (success
          ? uniqueIds.length > 0
            ? `Found ${uniqueIds.length} approved sender ID(s).`
            : 'No sender IDs returned by Texin.'
          : `Texin rejected sender ID lookup (HTTP ${res.status}).`)
    ),
    cfg.apiKey
  );

  logSmsEvent('texin_get_sender_ids', { ok: res.ok && success, count: uniqueIds.length });
  return {
    ok: res.ok && success,
    senderIds: uniqueIds,
    defaultSenderId,
    httpStatus: res.status,
    message,
    ...(!(res.ok && success) ? { errorClass: classifyHttpError(res.status, message) } : {}),
  };
}

function normalizeTexinFailedRecipients(raw: unknown): Array<{ recipient: string; reason: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ recipient: string; reason: string }> = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ recipient: item.trim(), reason: 'Rejected by Texin' });
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const phone = String(rec.recipient ?? rec.phone ?? rec.number ?? rec.to ?? '').trim();
      const reason = String(rec.reason ?? rec.error ?? rec.message ?? 'Rejected by Texin').trim();
      if (phone) out.push({ recipient: phone, reason: redactSmsSecrets(reason) });
    }
  }
  return out;
}

function mapTexinDeliveryStatus(rawStatus: unknown, simulationMode: boolean): ProviderDeliveryStatusResult['status'] {
  if (simulationMode) return 'simulation';
  const s = String(rawStatus ?? '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (s.includes('deliver') || s === 'success' || s === 'completed') return 'delivered';
  if (s.includes('fail') || s.includes('reject') || s.includes('error') || s.includes('expired') || s.includes('undeliver')) {
    return 'failed';
  }
  if (s.includes('pend') || s.includes('queue') || s.includes('sent') || s.includes('submit') || s.includes('process')) {
    return 'submitted';
  }
  return 'unknown';
}

export async function texinSendSms(params: {
  recipient: string;
  message: string;
  senderId?: string;
  timeoutMs?: number;
}): Promise<ProviderSendResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: 1,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: [{ recipient: params.recipient, reason: 'TEXIN_API_KEY missing' }],
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'TEXIN_API_KEY is not configured on the server. Add it in Settings > Secrets.',
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }

  const recipient = toTexinRecipient(params.recipient);
  if (!recipient) {
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: 1,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: [{ recipient: params.recipient, reason: 'Invalid Kenyan mobile number' }],
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'Recipient phone number must be a valid Kenyan mobile number (2547XXXXXXXX).',
      errorClass: 'invalid_input',
      httpStatus: 400,
    };
  }

  const senderId = (params.senderId || cfg.senderId || 'Texin').trim().slice(0, 20);
  const res = await fetchJsonWithTimeout({
    url: texinUrl('send_sms'),
    method: 'POST',
    body: {
      api_key: cfg.apiKey,
      recipient,
      message: params.message,
      sender_id: senderId,
    },
    timeoutMs: params.timeoutMs ?? DEFAULT_SMS_REQUEST_TIMEOUT_MS,
    secretToRedact: cfg.apiKey,
  });

  // CRITICAL: On timeout/abort after sending POST, acceptance is UNCERTAIN.
  // Never auto-retry or fail over to another provider!
  if (res.timedOut) {
    logSmsEvent('texin_send_sms_timeout_uncertain', { recipientSuffix: recipient.slice(-3) });
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: 0,
      unitsUsed: null,
      costKes: null,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: true,
      failedRecipients: [],
      recipientOutcomes: [
        {
          recipient,
          status: 'pending_reconciliation',
          reason: 'Request timed out; provider acceptance uncertain.',
        },
      ],
      deliveryStatus: 'pending_reconciliation',
      message: 'Texin request timed out. Message status is pending reconciliation — do not retry automatically to avoid duplicate sends.',
      errorClass: 'timeout_uncertain',
      httpStatus: 504,
    };
  }

  if (res.networkError) {
    // Connection-level failure before HTTP response
    const likelyUncertain = !res.networkError.toLowerCase().includes('enotfound') &&
      !res.networkError.toLowerCase().includes('econnrefused');
    logSmsEvent('texin_send_sms_network_error', { error: res.networkError, uncertain: likelyUncertain });
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: likelyUncertain ? 0 : 1,
      unitsUsed: likelyUncertain ? null : 0,
      costKes: likelyUncertain ? null : 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: likelyUncertain,
      failedRecipients: likelyUncertain ? [] : [{ recipient, reason: res.networkError }],
      recipientOutcomes: [],
      deliveryStatus: likelyUncertain ? 'pending_reconciliation' : 'failed',
      message: likelyUncertain
        ? 'Network dropped before confirmation from Texin. Marked pending reconciliation to prevent duplicate sends.'
        : `Could not connect to Texin API: ${res.networkError}`,
      errorClass: likelyUncertain ? 'timeout_uncertain' : 'network_error',
      httpStatus: 502,
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const simulationMode = parseBooleanFlag(payload.simulation_mode);
  const messageId =
    typeof payload.message_id === 'string' && payload.message_id.trim()
      ? payload.message_id.trim()
      : typeof payload.message_id === 'number'
      ? String(payload.message_id)
      : null;
  const unitsUsed = parseFiniteNumber(payload.units_used ?? payload.units ?? payload.segments);
  const costKes = parseFiniteNumber(payload.cost ?? payload.total_cost);
  const newBalanceKes = parseFiniteNumber(payload.new_balance ?? payload.balance);
  const failedRecipients = normalizeTexinFailedRecipients(payload.failed_recipients);
  const message = redactSmsSecrets(
    String(
      payload.message ??
        payload.error ??
        (success
          ? simulationMode
            ? 'Texin returned simulation_mode=true. No real SMS was delivered.'
            : 'Message accepted by Texin.'
          : `Texin rejected SMS request (HTTP ${res.status}).`)
    ),
    cfg.apiKey
  );

  if (!res.ok || !success) {
    const errClass = classifyHttpError(res.status, message);
    logSmsEvent('texin_send_sms_rejected', { status: res.status, errorClass: errClass });
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId,
      acceptedCount: 0,
      failedCount: 1,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
      simulationMode,
      acceptanceUncertain: false,
      failedRecipients: failedRecipients.length > 0 ? failedRecipients : [{ recipient, reason: message }],
      recipientOutcomes: [{ recipient, status: 'failed', reason: message }],
      deliveryStatus: 'failed',
      message,
      errorClass: errClass,
      httpStatus: res.status || 502,
    };
  }

  logSmsEvent('texin_send_sms_accepted', {
    messageId,
    unitsUsed,
    simulationMode,
    hasCost: costKes !== null,
  });

  const deliveryStatus = simulationMode ? 'simulation' : 'submitted';
  return {
    ok: !simulationMode,
    providerKey: 'texin',
    providerName: 'Texin',
    messageId,
    acceptedCount: simulationMode ? 0 : Math.max(0, 1 - failedRecipients.length),
    failedCount: failedRecipients.length,
    unitsUsed: unitsUsed !== null ? Math.max(0, Math.round(unitsUsed)) : null,
    costKes: costKes !== null ? roundMoney(Math.max(0, costKes)) : null,
    newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
    simulationMode,
    acceptanceUncertain: false,
    failedRecipients,
    recipientOutcomes: [
      {
        recipient,
        status: simulationMode ? 'simulation' : failedRecipients.length > 0 ? 'failed' : 'accepted',
        ...(messageId ? { messageId } : {}),
        ...(unitsUsed !== null ? { unitsUsed: Math.max(0, Math.round(unitsUsed)) } : {}),
        ...(costKes !== null ? { costKes: roundMoney(Math.max(0, costKes)) } : {}),
        ...(simulationMode ? { reason: 'Simulation mode enabled on Texin account' } : {}),
      },
    ],
    deliveryStatus,
    message,
    ...(simulationMode ? { errorClass: 'simulation_mode' as const } : {}),
    httpStatus: res.status,
  };
}

export async function texinSendBulkSms(params: {
  recipients: string[];
  message: string;
  senderId?: string;
  timeoutMs?: number;
}): Promise<ProviderSendResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: params.recipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: params.recipients.map((r) => ({ recipient: r, reason: 'TEXIN_API_KEY missing' })),
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'TEXIN_API_KEY is not configured on the server. Add it in Settings > Secrets.',
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }

  const validRecipients: string[] = [];
  const invalidRecipients: Array<{ recipient: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const raw of params.recipients) {
    const formatted = toTexinRecipient(raw);
    if (!formatted) {
      invalidRecipients.push({ recipient: raw, reason: 'Invalid Kenyan mobile number' });
      continue;
    }
    if (!seen.has(formatted)) {
      seen.add(formatted);
      validRecipients.push(formatted);
    }
  }

  if (validRecipients.length === 0) {
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: invalidRecipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: invalidRecipients,
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'None of the selected recipients have a valid Kenyan phone number (2547XXXXXXXX).',
      errorClass: 'invalid_input',
      httpStatus: 400,
    };
  }

  const senderId = (params.senderId || cfg.senderId || 'Texin').trim().slice(0, 20);
  const res = await fetchJsonWithTimeout({
    url: texinUrl('send_bulk_sms'),
    method: 'POST',
    body: {
      api_key: cfg.apiKey,
      recipients: validRecipients,
      message: params.message,
      sender_id: senderId,
    },
    timeoutMs: params.timeoutMs ?? 25_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut) {
    logSmsEvent('texin_send_bulk_timeout_uncertain', { count: validRecipients.length });
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: invalidRecipients.length,
      unitsUsed: null,
      costKes: null,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: true,
      failedRecipients: invalidRecipients,
      recipientOutcomes: validRecipients.map((recipient) => ({
        recipient,
        status: 'pending_reconciliation',
        reason: 'Timeout awaiting Texin confirmation.',
      })),
      deliveryStatus: 'pending_reconciliation',
      message: 'Texin bulk SMS request timed out. Marked pending reconciliation — do not auto-retry.',
      errorClass: 'timeout_uncertain',
      httpStatus: 504,
    };
  }

  if (res.networkError) {
    const likelyUncertain =
      !res.networkError.toLowerCase().includes('enotfound') &&
      !res.networkError.toLowerCase().includes('econnrefused');
    logSmsEvent('texin_send_bulk_network_error', { error: res.networkError, uncertain: likelyUncertain });
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId: null,
      acceptedCount: 0,
      failedCount: likelyUncertain ? invalidRecipients.length : validRecipients.length + invalidRecipients.length,
      unitsUsed: likelyUncertain ? null : 0,
      costKes: likelyUncertain ? null : 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: likelyUncertain,
      failedRecipients: likelyUncertain
        ? invalidRecipients
        : [
            ...invalidRecipients,
            ...validRecipients.map((r) => ({ recipient: r, reason: res.networkError || 'Network error' })),
          ],
      recipientOutcomes: [],
      deliveryStatus: likelyUncertain ? 'pending_reconciliation' : 'failed',
      message: likelyUncertain
        ? 'Network dropped awaiting Texin bulk SMS response. Marked pending reconciliation to avoid double charges.'
        : `Could not reach Texin API: ${res.networkError}`,
      errorClass: likelyUncertain ? 'timeout_uncertain' : 'network_error',
      httpStatus: 502,
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const simulationMode = parseBooleanFlag(payload.simulation_mode);
  const messageId =
    typeof payload.message_id === 'string' && payload.message_id.trim()
      ? payload.message_id.trim()
      : typeof payload.batch_id === 'string' && payload.batch_id.trim()
      ? payload.batch_id.trim()
      : null;
  const unitsUsed = parseFiniteNumber(payload.units_used ?? payload.total_units ?? payload.units);
  const costKes = parseFiniteNumber(payload.cost ?? payload.total_cost);
  const newBalanceKes = parseFiniteNumber(payload.new_balance ?? payload.balance);
  const apiFailed = normalizeTexinFailedRecipients(payload.failed_recipients);
  const allFailed = [...invalidRecipients, ...apiFailed];
  const failedSet = new Set(apiFailed.map((f) => toTexinRecipient(f.recipient) || f.recipient));

  const message = redactSmsSecrets(
    String(
      payload.message ??
        payload.error ??
        (success
          ? simulationMode
            ? 'Texin returned simulation_mode=true. No real messages were delivered.'
            : 'Bulk SMS accepted by Texin.'
          : `Texin rejected bulk SMS (HTTP ${res.status}).`)
    ),
    cfg.apiKey
  );

  if (!res.ok || !success) {
    const errClass = classifyHttpError(res.status, message);
    return {
      ok: false,
      providerKey: 'texin',
      providerName: 'Texin',
      messageId,
      acceptedCount: 0,
      failedCount: validRecipients.length + invalidRecipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
      simulationMode,
      acceptanceUncertain: false,
      failedRecipients:
        allFailed.length > 0
          ? allFailed
          : validRecipients.map((r) => ({ recipient: r, reason: message })),
      recipientOutcomes: validRecipients.map((r) => ({ recipient: r, status: 'failed', reason: message })),
      deliveryStatus: 'failed',
      message,
      errorClass: errClass,
      httpStatus: res.status || 502,
    };
  }

  const acceptedCount = simulationMode
    ? 0
    : Math.max(0, validRecipients.length - failedSet.size);
  const recipientOutcomes: ProviderRecipientOutcome[] = validRecipients.map((recipient) => {
    if (simulationMode) {
      return {
        recipient,
        status: 'simulation',
        ...(messageId ? { messageId } : {}),
        reason: 'Simulation mode enabled on Texin account',
      };
    }
    const failMatch = apiFailed.find((f) => (toTexinRecipient(f.recipient) || f.recipient) === recipient);
    if (failMatch) {
      return { recipient, status: 'failed', reason: failMatch.reason };
    }
    return { recipient, status: 'accepted', ...(messageId ? { messageId } : {}) };
  });

  logSmsEvent('texin_send_bulk_accepted', {
    messageId,
    requested: validRecipients.length,
    acceptedCount,
    failedCount: allFailed.length,
    unitsUsed,
    simulationMode,
  });

  return {
    ok: !simulationMode,
    providerKey: 'texin',
    providerName: 'Texin',
    messageId,
    acceptedCount,
    failedCount: allFailed.length,
    unitsUsed: unitsUsed !== null ? Math.max(0, Math.round(unitsUsed)) : null,
    costKes: costKes !== null ? roundMoney(Math.max(0, costKes)) : null,
    newBalanceKes: newBalanceKes !== null ? roundMoney(newBalanceKes) : null,
    simulationMode,
    acceptanceUncertain: false,
    failedRecipients: allFailed,
    recipientOutcomes,
    deliveryStatus: simulationMode ? 'simulation' : acceptedCount > 0 ? 'submitted' : 'failed',
    message,
    ...(simulationMode ? { errorClass: 'simulation_mode' as const } : {}),
    httpStatus: res.status,
  };
}

export async function texinCheckStatus(params: {
  messageId: string;
  timeoutMs?: number;
}): Promise<ProviderDeliveryStatusResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      providerKey: 'texin',
      messageId: params.messageId,
      status: 'unknown',
      providerStatusText: 'TEXIN_API_KEY not configured',
      unitsUsed: null,
      costKes: null,
      simulationMode: false,
      message: 'TEXIN_API_KEY is not configured on the server.',
      errorClass: 'not_configured',
    };
  }

  const res = await fetchJsonWithTimeout({
    url: texinUrl('check_status'),
    method: 'POST',
    body: {
      api_key: cfg.apiKey,
      message_id: params.messageId,
    },
    timeoutMs: params.timeoutMs ?? 10_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut || res.networkError) {
    return {
      ok: false,
      providerKey: 'texin',
      messageId: params.messageId,
      status: 'pending_reconciliation',
      providerStatusText: res.timedOut ? 'Timeout' : res.networkError || 'Network error',
      unitsUsed: null,
      costKes: null,
      simulationMode: false,
      message: res.timedOut ? 'Status check timed out.' : `Status check failed: ${res.networkError}`,
      errorClass: res.timedOut ? 'timeout_uncertain' : 'network_error',
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const simulationMode = parseBooleanFlag(payload.simulation_mode);
  const rawStatus = String(payload.delivery_status ?? payload.status ?? '').trim();
  const unitsUsed = parseFiniteNumber(payload.units_used ?? payload.units);
  const costKes = parseFiniteNumber(payload.cost);
  const message = redactSmsSecrets(
    String((payload.message ?? payload.error ?? rawStatus) || `HTTP ${res.status}`),
    cfg.apiKey
  );

  return {
    ok: res.ok && success,
    providerKey: 'texin',
    messageId: params.messageId,
    status: mapTexinDeliveryStatus(rawStatus, simulationMode),
    providerStatusText: rawStatus || message,
    unitsUsed: unitsUsed !== null ? Math.max(0, Math.round(unitsUsed)) : null,
    costKes: costKes !== null ? roundMoney(Math.max(0, costKes)) : null,
    simulationMode,
    message,
    ...(!(res.ok && success) ? { errorClass: classifyHttpError(res.status, message) } : {}),
  };
}

export async function texinInitiateTopup(params: {
  phone: string;
  amountKes: number;
  timeoutMs?: number;
}): Promise<TexinTopupResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      reference: null,
      status: 'not_configured',
      amountKes: null,
      message: 'TEXIN_API_KEY is not configured on the server.',
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }
  const phone = toTexinRecipient(params.phone);
  if (!phone || !Number.isFinite(params.amountKes) || params.amountKes < 1) {
    return {
      ok: false,
      reference: null,
      status: 'invalid_input',
      amountKes: null,
      message: 'Provide a valid Kenyan phone number (2547XXXXXXXX) and positive KES amount.',
      errorClass: 'invalid_input',
      httpStatus: 400,
    };
  }

  const res = await fetchJsonWithTimeout({
    url: texinUrl('topup'),
    method: 'POST',
    body: {
      api_key: cfg.apiKey,
      phone,
      amount: roundMoney(params.amountKes),
    },
    timeoutMs: params.timeoutMs ?? DEFAULT_SMS_REQUEST_TIMEOUT_MS,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut || res.networkError) {
    return {
      ok: false,
      reference: null,
      status: 'pending_reconciliation',
      amountKes: roundMoney(params.amountKes),
      message: res.timedOut ? 'Texin top-up request timed out.' : `Network error: ${res.networkError}`,
      errorClass: res.timedOut ? 'timeout_uncertain' : 'network_error',
      httpStatus: 502,
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const reference = String(payload.reference ?? payload.checkout_request_id ?? payload.topup_id ?? '').trim() || null;
  const message = redactSmsSecrets(String(payload.message ?? payload.error ?? (success ? 'Top-up initiated.' : 'Top-up rejected.')), cfg.apiKey);

  return {
    ok: res.ok && success,
    reference,
    status: String(payload.status || (success ? 'pending' : 'failed')),
    amountKes: parseFiniteNumber(payload.amount) ?? roundMoney(params.amountKes),
    message,
    ...(!(res.ok && success) ? { errorClass: classifyHttpError(res.status, message) } : {}),
    httpStatus: res.status || 502,
  };
}

export async function texinCheckTopupStatus(params: {
  reference: string;
  timeoutMs?: number;
}): Promise<TexinTopupResult> {
  const cfg = getTexinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      reference: params.reference,
      status: 'not_configured',
      amountKes: null,
      message: 'TEXIN_API_KEY is not configured on the server.',
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }
  const res = await fetchJsonWithTimeout({
    url: texinUrl('check_topup_status'),
    method: 'POST',
    body: {
      api_key: cfg.apiKey,
      reference: params.reference,
    },
    timeoutMs: params.timeoutMs ?? 10_000,
    secretToRedact: cfg.apiKey,
  });

  if (res.timedOut || res.networkError) {
    return {
      ok: false,
      reference: params.reference,
      status: 'pending_reconciliation',
      amountKes: null,
      message: res.timedOut ? 'Top-up status check timed out.' : `Network error: ${res.networkError}`,
      errorClass: res.timedOut ? 'timeout_uncertain' : 'network_error',
      httpStatus: 502,
    };
  }

  const payload = res.json ? extractTexinPayload(res.json) : {};
  const success = payload.success !== undefined ? parseBooleanFlag(payload.success) : res.ok;
  const message = redactSmsSecrets(String(payload.message ?? payload.error ?? payload.status ?? 'Status retrieved.'), cfg.apiKey);

  return {
    ok: res.ok && success,
    reference: params.reference,
    status: String(payload.status || (success ? 'completed' : 'unknown')),
    amountKes: parseFiniteNumber(payload.amount),
    message,
    ...(!(res.ok && success) ? { errorClass: classifyHttpError(res.status, message) } : {}),
    httpStatus: res.status || 502,
  };
}

// -----------------------------------------------------------------------------
// Africa's Talking Adapter (Preserved intact until admin approves migration)
// -----------------------------------------------------------------------------

export async function africasTalkingSendSms(params: {
  recipients: string[];
  message: string;
  senderId?: string;
  timeoutMs?: number;
}): Promise<ProviderSendResult> {
  const env = getAfricasTalkingEnvConfig();
  if (!env.configured) {
    return {
      ok: false,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      messageId: null,
      acceptedCount: 0,
      failedCount: params.recipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: params.recipients.map((r) => ({ recipient: r, reason: 'AT credentials missing' })),
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: "Africa's Talking prepaid SMS credentials (AT_API_KEY and AT_USERNAME) are not configured on the server yet. Add them in Settings > Secrets.",
      errorClass: 'not_configured',
      httpStatus: 503,
    };
  }

  const phones = Array.from(
    new Set(params.recipients.map((r) => normalizePhoneE164(r)).filter((p): p is string => Boolean(p)))
  );
  if (phones.length === 0) {
    return {
      ok: false,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      messageId: null,
      acceptedCount: 0,
      failedCount: params.recipients.length,
      unitsUsed: 0,
      costKes: 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: false,
      failedRecipients: [],
      recipientOutcomes: [],
      deliveryStatus: 'failed',
      message: 'None of the selected recipients have a valid phone number.',
      errorClass: 'invalid_input',
      httpStatus: 400,
    };
  }

  const effectiveSenderId = (params.senderId || env.senderId || '').trim();
  const endpoint =
    env.username === 'sandbox'
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging';
  const form = new URLSearchParams();
  form.set('username', env.username);
  form.set('to', phones.join(','));
  form.set('message', params.message);
  if (effectiveSenderId) form.set('from', effectiveSenderId);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? DEFAULT_SMS_REQUEST_TIMEOUT_MS);

  try {
    const atRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        apiKey: env.apiKey,
      },
      body: form.toString(),
      signal: controller.signal,
    });

    const atText = await atRes.text();
    let atJson: {
      SMSMessageData?: {
        Message?: string;
        Recipients?: Array<{
          statusCode?: number;
          status?: string;
          number?: string;
          messageId?: string;
          cost?: string;
        }>;
      };
    } = {};
    try {
      atJson = JSON.parse(atText);
    } catch {
      atJson = {};
    }

    if (!atRes.ok || !atJson.SMSMessageData) {
      const msg = redactSmsSecrets(
        atJson.SMSMessageData?.Message || atText || `Africa's Talking rejected the request (${atRes.status}).`,
        env.apiKey
      );
      return {
        ok: false,
        providerKey: 'africas_talking',
        providerName: "Africa's Talking",
        messageId: null,
        acceptedCount: 0,
        failedCount: phones.length,
        unitsUsed: 0,
        costKes: 0,
        newBalanceKes: null,
        simulationMode: env.username === 'sandbox',
        acceptanceUncertain: false,
        failedRecipients: phones.map((r) => ({ recipient: r, reason: msg })),
        recipientOutcomes: phones.map((r) => ({ recipient: r, status: 'failed', reason: msg })),
        deliveryStatus: 'failed',
        message: msg,
        errorClass: classifyHttpError(atRes.status, msg),
        httpStatus: atRes.status || 502,
      };
    }

    const segsPerMsg = estimateSmsSegmentsDetail(params.message).segments;
    const results = atJson.SMSMessageData.Recipients ?? [];
    const recipientOutcomes: ProviderRecipientOutcome[] = [];
    const failedRecipients: Array<{ recipient: string; reason: string }> = [];
    let acceptedCount = 0;
    let totalCostKes = 0;
    let sawCost = false;
    let firstMessageId: string | null = null;

    for (const r of results) {
      const code = Number(r.statusCode);
      const st = String(r.status || '').toLowerCase();
      const accepted =
        code === 100 ||
        code === 101 ||
        code === 102 ||
        st.includes('success') ||
        st.includes('sent') ||
        st.includes('queued');
      const num = String(r.number || '').trim();
      const msgId = typeof r.messageId === 'string' && r.messageId.trim() ? r.messageId.trim() : undefined;
      if (msgId && !firstMessageId) firstMessageId = msgId;
      const parsedCost = parseFiniteNumber(r.cost);
      if (accepted) {
        acceptedCount += 1;
        if (parsedCost !== null && parsedCost >= 0) {
          totalCostKes += parsedCost;
          sawCost = true;
        }
        recipientOutcomes.push({
          recipient: num,
          status: 'accepted',
          ...(msgId ? { messageId: msgId } : {}),
          unitsUsed: segsPerMsg,
          ...(parsedCost !== null ? { costKes: roundMoney(parsedCost) } : {}),
        });
      } else {
        const reason = String(r.status || 'Rejected by Africa\'s Talking');
        failedRecipients.push({ recipient: num, reason });
        recipientOutcomes.push({ recipient: num, status: 'failed', reason });
      }
    }

    const failedCount = Math.max(0, phones.length - acceptedCount);
    const isSandbox = env.username === 'sandbox';
    const message = redactSmsSecrets(
      atJson.SMSMessageData.Message || (acceptedCount > 0 ? 'Accepted by Africa\'s Talking.' : 'No recipients accepted.'),
      env.apiKey
    );

    return {
      ok: acceptedCount > 0,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      messageId: firstMessageId,
      acceptedCount,
      failedCount,
      unitsUsed: acceptedCount > 0 ? acceptedCount * segsPerMsg : 0,
      costKes: sawCost ? roundMoney(totalCostKes) : null,
      newBalanceKes: null,
      simulationMode: isSandbox,
      acceptanceUncertain: false,
      failedRecipients,
      recipientOutcomes,
      deliveryStatus: isSandbox && acceptedCount > 0 ? 'simulation' : acceptedCount > 0 ? 'submitted' : 'failed',
      message,
      ...(acceptedCount === 0 ? { errorClass: 'rejected_before_accept' as const } : {}),
      httpStatus: acceptedCount > 0 ? 200 : 502,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = redactSmsSecrets(err instanceof Error ? err.message : 'Network error.', env.apiKey);
    return {
      ok: false,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      messageId: null,
      acceptedCount: 0,
      failedCount: isAbort ? 0 : phones.length,
      unitsUsed: isAbort ? null : 0,
      costKes: isAbort ? null : 0,
      newBalanceKes: null,
      simulationMode: false,
      acceptanceUncertain: isAbort,
      failedRecipients: [],
      recipientOutcomes: [],
      deliveryStatus: isAbort ? 'pending_reconciliation' : 'failed',
      message: isAbort
        ? "Africa's Talking request timed out. Marked pending reconciliation — do not auto-retry."
        : msg,
      errorClass: isAbort ? 'timeout_uncertain' : 'network_error',
      httpStatus: isAbort ? 504 : 502,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// -----------------------------------------------------------------------------
// Cheapest Eligible Provider Router & Safe Failover
// -----------------------------------------------------------------------------

export interface ProviderEligibilityResult {
  provider: SmsProviderConfig;
  eligible: boolean;
  estimatedUnitCostKes: number;
  reason?: string;
}

export function isProviderCredentialsConfigured(provider: SmsProviderConfig): boolean {
  if (provider.providerKey === 'texin') return getTexinConfig().configured;
  if (provider.providerKey === 'africas_talking') return getAfricasTalkingEnvConfig().configured;
  if (provider.providerKey === 'beep_africa') return getBeepAfricaEnvConfig().configured;
  const prefix = provider.secretEnvPrefix || `${provider.providerKey.toUpperCase()}_`;
  return Boolean(process.env[`${prefix}API_KEY`]?.trim());
}

export function getProviderMissingSecretNames(provider: SmsProviderConfig): string[] {
  if (provider.providerKey === 'texin') {
    return getTexinConfig().configured ? [] : ['TEXIN_API_KEY'];
  }
  if (provider.providerKey === 'africas_talking') {
    const missing: string[] = [];
    if (!(process.env.AT_USERNAME || process.env.AFRICASTALKING_USERNAME || '').trim()) missing.push('AT_USERNAME');
    if (!(process.env.AT_API_KEY || process.env.AFRICASTALKING_API_KEY || '').trim()) missing.push('AT_API_KEY');
    return missing;
  }
  if (provider.providerKey === 'beep_africa') {
    return getBeepAfricaEnvConfig().configured ? [] : ['BEEP_API_KEY'];
  }
  const prefix = provider.secretEnvPrefix || `${provider.providerKey.toUpperCase()}_`;
  return process.env[`${prefix}API_KEY`]?.trim() ? [] : [`${prefix}API_KEY`];
}

export function resolveNetworkUnitCostKes(
  provider: SmsProviderConfig,
  network: KenyanMobileNetwork
): number {
  const rate =
    network === 'safaricom'
      ? provider.networkRates?.safaricom
      : network === 'airtel'
      ? provider.networkRates?.airtel
      : network === 'telkom'
      ? provider.networkRates?.telkom
      : provider.networkRates?.other;
  const val = typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 ? rate : provider.defaultTariffKes;
  return roundMoney(Math.max(0, val || 0));
}

/**
 * Evaluates all providers under the CHEAPEST ELIGIBLE PROVIDER strategy.
 * Rules:
 * - Provider must be enabled (`isActive`) OR allowed via failover when primary fails before acceptance.
 * - Must have valid server-side credentials.
 * - Non-legacy providers (e.g., Texin, Beep Africa) MUST have `productionApproved === true` for production traffic.
 * - Must support target networks.
 * - Must not be known to have insufficient credit for the estimated batch cost.
 * - Beep Africa stays disabled until separately configured and verified.
 */
export function evaluateSmsProviderEligibility(params: {
  providers: SmsProviderConfig[];
  estimatedSegments: number;
  networks?: KenyanMobileNetwork[];
  excludeProviderKeys?: string[];
  forFailover?: boolean;
}): ProviderEligibilityResult[] {
  const excluded = new Set(params.excludeProviderKeys ?? []);
  const targetNetworks: KenyanMobileNetwork[] =
    params.networks && params.networks.length > 0 ? params.networks : ['safaricom'];

  return params.providers.map((provider) => {
    const worstUnitRate = Math.max(
      ...targetNetworks.map((net) => resolveNetworkUnitCostKes(provider, net))
    );
    const estTotalCost = roundMoney(worstUnitRate * Math.max(1, params.estimatedSegments));

    if (excluded.has(provider.providerKey)) {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: 'Already attempted in this request' };
    }
    if (provider.providerKey === 'beep_africa' && !provider.productionApproved) {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: 'Disabled until separately configured and verified' };
    }
    if (!provider.isActive && !(params.forFailover && provider.failoverEnabled)) {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: 'Provider disabled' };
    }
    if (provider.providerKey === 'texin' && !provider.productionApproved) {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: 'Awaiting live SMS test and admin production approval' };
    }
    if (provider.apiHealth === 'down' || provider.apiHealth === 'auth_error') {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: `Provider unhealthy (${provider.apiHealth})` };
    }
    if (!isProviderCredentialsConfigured(provider)) {
      const missing = getProviderMissingSecretNames(provider).join(', ');
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: `Missing server secret(s): ${missing}` };
    }
    const supported = provider.supportedNetworks ?? ['safaricom', 'airtel', 'telkom'];
    const unsupported = targetNetworks.find(
      (net): net is 'safaricom' | 'airtel' | 'telkom' => net !== 'other' && !supported.includes(net)
    );
    if (unsupported) {
      return { provider, eligible: false, estimatedUnitCostKes: worstUnitRate, reason: `Does not support ${unsupported}` };
    }
    if (
      typeof provider.lastBalanceKes === 'number' &&
      Number.isFinite(provider.lastBalanceKes) &&
      provider.lastBalanceKes < estTotalCost
    ) {
      return {
        provider,
        eligible: false,
        estimatedUnitCostKes: worstUnitRate,
        reason: `Insufficient provider credit (KSh ${provider.lastBalanceKes} < KSh ${estTotalCost})`,
      };
    }

    return { provider, eligible: true, estimatedUnitCostKes: worstUnitRate };
  });
}

export function selectCheapestEligibleProvider(params: {
  providers: SmsProviderConfig[];
  estimatedSegments: number;
  networks?: KenyanMobileNetwork[];
  excludeProviderKeys?: string[];
  forFailover?: boolean;
}): {
  selected: SmsProviderConfig | null;
  evaluations: ProviderEligibilityResult[];
} {
  const evaluations = evaluateSmsProviderEligibility(params);
  const eligible = evaluations
    .filter((e) => e.eligible)
    .sort((a, b) => {
      if (a.estimatedUnitCostKes !== b.estimatedUnitCostKes) {
        return a.estimatedUnitCostKes - b.estimatedUnitCostKes;
      }
      return (a.provider.priority ?? 99) - (b.provider.priority ?? 99);
    });
  return {
    selected: eligible[0]?.provider ?? null,
    evaluations,
  };
}

/**
 * Dispatches SMS via the selected provider adapter.
 * Safe failover NEVER happens automatically on `timeout_uncertain`!
 */
export async function dispatchSmsViaProvider(params: {
  provider: SmsProviderConfig;
  recipients: string[];
  message: string;
  senderId?: string;
}): Promise<ProviderSendResult> {
  const effectiveSenderId = params.senderId || params.provider.senderId || undefined;
  if (params.provider.providerKey === 'texin') {
    if (params.recipients.length === 1) {
      return texinSendSms({
        recipient: params.recipients[0],
        message: params.message,
        senderId: effectiveSenderId,
      });
    }
    return texinSendBulkSms({
      recipients: params.recipients,
      message: params.message,
      senderId: effectiveSenderId,
    });
  }

  if (params.provider.providerKey === 'africas_talking') {
    return africasTalkingSendSms({
      recipients: params.recipients,
      message: params.message,
      senderId: effectiveSenderId,
    });
  }

  if (params.provider.providerKey === 'beep_africa') {
    return beepSendSms({
      recipients: params.recipients,
      message: params.message,
      senderId: effectiveSenderId,
    });
  }

  return {
    ok: false,
    providerKey: params.provider.providerKey,
    providerName: params.provider.displayName,
    messageId: null,
    acceptedCount: 0,
    failedCount: params.recipients.length,
    unitsUsed: 0,
    costKes: 0,
    newBalanceKes: null,
    simulationMode: false,
    acceptanceUncertain: false,
    failedRecipients: [],
    recipientOutcomes: [],
    deliveryStatus: 'failed',
    message: `${params.provider.displayName} is disabled until separately configured and verified.`,
    errorClass: 'not_configured',
    httpStatus: 503,
  };
}

export function generateSmsIdempotencyKey(params: {
  schoolId: string;
  userId: string;
  recipients: string[];
  message: string;
}): string {
  const sorted = [...params.recipients].sort().join(',');
  const digest = crypto.createHash('sha256').update(`${sorted}|${params.message}`).digest('hex').slice(0, 16);
  return `sms_${params.schoolId}_${params.userId}_${digest}`;
}
