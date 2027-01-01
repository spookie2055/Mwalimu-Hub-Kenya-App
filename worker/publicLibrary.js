// =============================================================================
// Mwalimu Hub — Wafula Public Library & Seller Wallet API (Cloudflare Workers)
//
// Runs directly inside Cloudflare Workers (no BACKEND_ORIGIN / Node server needed)
// using Supabase PostgreSQL (PostgREST) + Private Supabase Storage + Web Crypto
// + Safaricom Daraja STK Push REST API.
//
// Security guarantees:
//   * Uses SUPABASE_SERVICE_ROLE_KEY strictly server-side from Worker env.
//   * Public Library files live in private bucket `public-library-files` and are
//     streamed inline only after free/token/email-purchase verification.
//   * Downloads (/download) permanently return 403.
//   * Reader passwords use PBKDF2-SHA256 (100,000 iterations) + random salt.
//   * Reader session tokens are stored strictly as SHA-256 hashes.
//   * School bearer JWTs are verified against Supabase Auth + profiles table.
//   * Never fabricates success responses or fakes payments when secrets are missing.
// =============================================================================

const STORAGE_BUCKET = 'public-library-files';
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_JSON_BYTES = 18 * 1024 * 1024; // Accommodates base64-encoded 12 MB uploads
const PBKDF2_ITERS = 100_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SUPABASE_TIMEOUT_MS = 12_000;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const VALID_CATEGORIES = new Set([
  'schemes_of_work',
  'lesson_plans',
  'teaching_notes',
  'records_of_work',
  'teaching_aids',
  'cbc_curriculum',
  'teacher_development',
  'teacher_courses',
  'online_courses',
  'teacher_resources',
  'digital_textbooks',
  'set_books',
  'past_papers',
  'examinations',
  'learner_revision',
  'marking_schemes',
  'study_notes',
  'ebooks',
  'learner_courses',
  'interactive_learning',
  'general_education',
]);

const TEACHING_CATEGORIES = new Set([
  'schemes_of_work',
  'lesson_plans',
  'teaching_notes',
  'records_of_work',
  'teaching_aids',
  'cbc_curriculum',
  'teacher_development',
  'teacher_courses',
  'online_courses',
  'teacher_resources',
]);

const LEARNING_CATEGORIES = new Set([
  'digital_textbooks',
  'set_books',
  'past_papers',
  'examinations',
  'learner_revision',
  'marking_schemes',
  'study_notes',
  'ebooks',
  'learner_courses',
  'interactive_learning',
  'general_education',
]);

const VALID_AUDIENCES = new Set(['teaching', 'learning', 'both']);
const VALID_VERIFICATION_STATUSES = new Set(['verified', 'pending', 'unverified', 'rejected']);
const VALID_AD_TYPES = new Set(['none', 'sponsored', 'advertisement']);
const VALID_PRODUCT_TYPES = new Set(['online_course', 'digital_read']);
const VALID_ACCESS_MODELS = new Set([
  'free',
  'free_preview_paid',
  'paid_download',
  'paid_read',
  'open_external',
]);
const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_RESOURCE_EVENTS = new Set([
  'view',
  'preview',
  'free_access',
  'checkout_initiated',
  'enrol_initiated',
  'purchase_completed',
  'sponsored_impression',
  'sponsored_click',
  'ad_impression',
  'ad_click',
]);
const RESERVED_SLUGS = new Set([
  'resource',
  'course',
  'resources',
  'courses',
  'teaching-resources',
  'learning-resources',
  'categories',
  'category',
  'admin',
  'api',
]);

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

// Lightweight per-isolate rate limiter (bounded map size)
const rateBuckets = new Map();
function checkRateLimit(request, bucketName, maxHits, windowMs) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now - entry.start > windowMs) {
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets) {
        if (now - v.start > windowMs) rateBuckets.delete(k);
      }
      if (rateBuckets.size > 500) rateBuckets.clear();
    }
    rateBuckets.set(key, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= maxHits;
}

function jsonResp(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function stripQuotes(raw) {
  const v = String(raw || '').trim();
  if (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    return v.slice(1, -1).trim();
  }
  return v;
}

function cleanStr(v, maxLen) {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function roundMoney(v) {
  const n = Number(v);
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function sanitizeSecretText(text, secret) {
  let out = String(text || '');
  if (secret && secret.length >= 8) {
    out = out.split(secret).join('[redacted]');
  }
  return out.replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted]').slice(0, 240);
}

function isPlaceholder(v) {
  return /^(your[_-]|replace[_-]|placeholder|changeme|example|optional[_-]|<.*>)/i.test(v);
}

export function resolveSupabaseServerConfig(env) {
  const rawUrl = stripQuotes(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '');
  const serviceRoleKey = stripQuotes(env?.SUPABASE_SERVICE_ROLE_KEY || '');
  const anonKey = stripQuotes(env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || '');

  let url = '';
  if (rawUrl && /^https:\/\//i.test(rawUrl) && !isPlaceholder(rawUrl)) {
    url = rawUrl.replace(/\/+$/, '');
  }
  const isPublishableKeyAsService = /^sb_publishable_/i.test(serviceRoleKey);
  const validServiceKey =
    serviceRoleKey &&
    serviceRoleKey.length >= 20 &&
    !isPlaceholder(serviceRoleKey) &&
    !isPublishableKeyAsService
      ? serviceRoleKey
      : '';
  const validAnonKey =
    anonKey && anonKey.length >= 20 && !isPlaceholder(anonKey) ? anonKey : '';

  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!validServiceKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  return {
    url,
    serviceRoleKey: validServiceKey,
    anonKey: validAnonKey || validServiceKey,
    missing,
    isPublishableKeyAsService,
    isConfigured: missing.length === 0,
  };
}

function getDarajaConfig(env) {
  const pick = (keys) => {
    for (const k of keys) {
      const v = stripQuotes(env?.[k] || '');
      if (v && !isPlaceholder(v)) return v;
    }
    return '';
  };

  const consumerKey = pick(['MPESA_CONSUMER_KEY', 'DARAJA_CONSUMER_KEY', 'MPESA_KEY']);
  const consumerSecret = pick(['MPESA_CONSUMER_SECRET', 'DARAJA_CONSUMER_SECRET', 'MPESA_SECRET']);
  const shortcode = pick(['MPESA_SHORTCODE', 'DARAJA_SHORTCODE', 'MPESA_PAYBILL', 'MPESA_TILL']);
  const passkey = pick(['MPESA_PASSKEY', 'DARAJA_PASSKEY', 'MPESA_LIPA_NA_MPESA_PASSKEY']);
  const partyB = pick(['MPESA_PARTY_B', 'DARAJA_PARTY_B', 'MPESA_TILL_NUMBER']) || shortcode;
  const rawTxn = pick(['MPESA_TRANSACTION_TYPE', 'DARAJA_TRANSACTION_TYPE']);
  const transactionType =
    rawTxn === 'CustomerBuyGoodsOnline' || rawTxn.toLowerCase() === 'buygoods'
      ? 'CustomerBuyGoodsOnline'
      : 'CustomerPayBillOnline';
  const rawEnv = pick(['MPESA_ENV', 'DARAJA_ENV']).toLowerCase();
  const environment =
    rawEnv === 'sandbox' || rawEnv === 'test' || shortcode === '174379' ? 'sandbox' : 'production';
  const baseUrl =
    environment === 'sandbox' ? 'https://sandbox.safaricom.co.ke' : 'https://api.safaricom.co.ke';
  const callbackUrl = pick(['MPESA_CALLBACK_URL', 'DARAJA_CALLBACK_URL']);
  const callbackSecret = pick(['MPESA_CALLBACK_SECRET', 'DARAJA_CALLBACK_SECRET']);

  const missing = [];
  if (!consumerKey) missing.push('MPESA_CONSUMER_KEY');
  if (!consumerSecret) missing.push('MPESA_CONSUMER_SECRET');
  if (!shortcode) missing.push('MPESA_SHORTCODE');
  if (!passkey) missing.push('MPESA_PASSKEY');

  return {
    environment,
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    partyB,
    transactionType,
    callbackUrl: /^https:\/\//i.test(callbackUrl) ? callbackUrl : '',
    callbackSecret,
    missing,
    isConfigured: missing.length === 0,
    endpoints: {
      oauthTokenUrl:
        stripQuotes(env?.MPESA_OAUTH_URL || '') ||
        `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
      stkPushUrl:
        stripQuotes(env?.MPESA_STKPUSH_URL || '') || `${baseUrl}/mpesa/stkpush/v1/processrequest`,
      stkPushQueryUrl:
        stripQuotes(env?.MPESA_STKQUERY_URL || '') || `${baseUrl}/mpesa/stkpushquery/v1/query`,
    },
  };
}

function buildDarajaCallbackUrl(baseUrl, secret) {
  if (!secret) return baseUrl;
  try {
    const u = new URL(baseUrl);
    if (!u.searchParams.has('token')) {
      u.searchParams.set('token', secret);
    }
    return u.toString();
  } catch {
    return baseUrl;
  }
}

function verifyDarajaCallbackToken(request, url, expectedSecret) {
  if (!expectedSecret) return { ok: true, enforced: false };
  const provided =
    cleanStr(url.searchParams.get('token') || '', 256) ||
    cleanStr(request.headers.get('x-mpesa-callback-token') || '', 256);
  if (!provided) return { ok: false, enforced: true };
  const a = textEncoder.encode(provided);
  const b = textEncoder.encode(expectedSecret);
  return { ok: a.length === b.length && timingSafeEqualBytes(a, b), enforced: true };
}

function isMissingColumnError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('could not find the') || msg.includes('does not exist');
}

function sanitizeIdempotencyKey(raw) {
  const cleaned = cleanStr(raw, 128).replace(/[^A-Za-z0-9._:-]/g, '');
  return cleaned.length >= 8 ? cleaned : '';
}

function parseDarajaCallbackMetadata(stkCallback) {
  const items = Array.isArray(stkCallback?.CallbackMetadata?.Item)
    ? stkCallback.CallbackMetadata.Item
    : [];
  const getVal = (name) => items.find((i) => i?.Name === name)?.Value;
  const mpesaReceipt = cleanStr(String(getVal('MpesaReceiptNumber') ?? ''), 40).toUpperCase();
  const rawAmount = getVal('Amount');
  const paidAmount = rawAmount !== undefined && rawAmount !== null && rawAmount !== '' ? Number(rawAmount) : null;
  const rawPhone = getVal('PhoneNumber');
  const phone = rawPhone !== undefined && rawPhone !== null ? normalizeKenyaPhone(String(rawPhone)) : null;
  const transactionDate = cleanStr(String(getVal('TransactionDate') ?? ''), 32);
  return {
    mpesaReceipt,
    paidAmount: paidAmount !== null && Number.isFinite(paidAmount) ? paidAmount : null,
    phone,
    transactionDate,
  };
}

function mapDarajaFailureMessage(resultCode, resultDesc) {
  const code = String(resultCode || '').trim();
  if (code === '1032') return 'Payment was cancelled on your phone. You can try again whenever ready.';
  if (code === '1037') return 'The M-Pesa prompt timed out before you entered your PIN. Please try again.';
  if (code === '1') return 'Insufficient M-Pesa balance to complete this payment.';
  if (code === '2001') return 'Wrong M-Pesa PIN entered. Please try again carefully.';
  if (code === '1025') return 'M-Pesa could not process the request right now. Please retry shortly.';
  return cleanStr(String(resultDesc || ''), 240) || 'M-Pesa payment was not completed.';
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isPurchaseOwnedByReader(purchase, activeReader) {
  if (!purchase || !activeReader?.account) return false;
  if (purchase.reader_account_id && String(purchase.reader_account_id) === String(activeReader.account.id)) {
    return true;
  }
  if (
    purchase.buyer_email &&
    String(purchase.buyer_email).toLowerCase() === String(activeReader.account.email).toLowerCase()
  ) {
    return true;
  }
  return false;
}

async function listPurchasesForReader(sb, account) {
  const email = String(account.email || '').toLowerCase();
  const accountId = String(account.id || '');
  try {
    const rows = await sbRestJson(
      sb,
      `public_library_purchases?or=(reader_account_id.eq.${encodeURIComponent(accountId)},buyer_email.ilike.${encodeURIComponent(email)})&order=created_at.desc&limit=100`
    );
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    const rows = await sbRestJson(
      sb,
      `public_library_purchases?buyer_email=ilike.${encodeURIComponent(email)}&order=created_at.desc&limit=100`
    );
    return Array.isArray(rows) ? rows : [];
  }
}

async function insertPurchaseSafe(sb, payload, extraColumns) {
  try {
    await sbRestJson(sb, 'public_library_purchases', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ...payload, ...extraColumns }),
    });
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    await sbRestJson(sb, 'public_library_purchases', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(payload),
    });
  }
}

async function patchPurchaseConditional(sb, query, payload, extraColumns = {}) {
  const run = (body) =>
    sbRestJson(sb, `public_library_purchases?${query}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
  try {
    return await run({ ...payload, ...extraColumns });
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    return await run(payload);
  }
}

const DEFAULT_PUBLIC_LIBRARY_TILL = '4374216';

function buildPaymentInstructions(env) {
  const daraja = getDarajaConfig(env);
  const rawType = stripQuotes(env?.PUBLIC_LIBRARY_MPESA_TYPE || '').toLowerCase();
  const paybillEnv = stripQuotes(env?.PUBLIC_LIBRARY_PAYBILL || '');
  const tillEnv = stripQuotes(env?.PUBLIC_LIBRARY_TILL || '');
  const accountName = stripQuotes(env?.PUBLIC_LIBRARY_ACCOUNT_NAME || '') || 'MWALIMU LIBRARY';
  const supportPhone = stripQuotes(env?.PUBLIC_LIBRARY_SUPPORT_PHONE || '');

  const effectiveType =
    rawType === 'paybill' || (paybillEnv && !tillEnv)
      ? 'paybill'
      : 'till';

  const paybillNumber = paybillEnv || (effectiveType === 'paybill' ? daraja.shortcode : '');
  const tillNumber =
    tillEnv ||
    (effectiveType === 'till'
      ? (daraja.transactionType === 'CustomerBuyGoodsOnline' ? daraja.partyB || daraja.shortcode : '') ||
        DEFAULT_PUBLIC_LIBRARY_TILL
      : '');
  const manualNumber = effectiveType === 'till' ? tillNumber : paybillNumber;

  return {
    darajaConfigured: daraja.isConfigured,
    manualConfigured: Boolean(manualNumber),
    type: effectiveType,
    paybillNumber,
    tillNumber,
    accountName,
    supportPhone,
    environment: daraja.environment,
    notice: manualNumber
      ? ''
      : 'Manual Paybill/Till details have not been configured on the Worker yet. Set PUBLIC_LIBRARY_PAYBILL (or PUBLIC_LIBRARY_TILL) in Cloudflare Workers secrets/vars.',
  };
}

// -----------------------------------------------------------------------------
// Web Crypto helpers (Workers-native — zero Node built-ins)
// -----------------------------------------------------------------------------
const textEncoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(value) {
  const buf = await crypto.subtle.digest('SHA-256', textEncoder.encode(String(value)));
  return bytesToHex(new Uint8Array(buf));
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hashReaderPassword(password, saltHex, iters = PBKDF2_ITERS) {
  const salt = saltHex || randomHex(16);
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(salt), iterations: iters },
    key,
    256
  );
  return { salt, hash: bytesToHex(new Uint8Array(derived)), iters };
}

async function verifyReaderPassword(password, saltHex, storedHex, iters = PBKDF2_ITERS) {
  try {
    if (!saltHex || !storedHex) return false;
    const derived = await hashReaderPassword(password, saltHex, Math.max(10_000, Number(iters) || PBKDF2_ITERS));
    return timingSafeEqualBytes(hexToBytes(derived.hash), hexToBytes(storedHex));
  } catch {
    return false;
  }
}

function decodeBase64ToBytes(rawB64) {
  const clean = rawB64.includes(',') ? rawB64.split(',')[1] : rawB64;
  const bin = atob(clean.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function toBase64Ascii(str) {
  return btoa(str);
}

// -----------------------------------------------------------------------------
// Validation & transformation helpers
// -----------------------------------------------------------------------------
function normalizeKenyaPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)} *** ${digits.slice(-3)}`;
}

function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return null;
  return trimmed;
}

function extractMpesaCode(raw) {
  const upper = String(raw || '').toUpperCase();
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z0-9]{10}$/.test(compact) && /[A-Z]/.test(compact) && /\d/.test(compact)) {
    return compact;
  }
  const matches = upper.match(/\b[A-Z0-9]{10}\b/g) || [];
  for (const token of matches) {
    if (/[A-Z]/.test(token) && /\d/.test(token)) return token;
  }
  return null;
}

function isSafeExternalUrl(raw) {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractYouTubeEmbedUrl(raw) {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    let vid = '';
    if (host.includes('youtu.be')) {
      vid = u.pathname.replace(/^\/+/, '').split('/')[0];
    } else if (host.includes('youtube.com')) {
      vid = u.searchParams.get('v') || (u.pathname.match(/\/embed\/([^/?#]+)/)?.[1] ?? '');
    }
    if (!vid || !/^[A-Za-z0-9_-]{6,20}$/.test(vid)) return '';
    return `https://www.youtube-nocookie.com/embed/${vid}?rel=0&modestbranding=1`;
  } catch {
    return '';
  }
}

function getExtLower(name) {
  const idx = String(name || '').lastIndexOf('.');
  return idx >= 0 ? String(name).slice(idx).toLowerCase() : '';
}

function guessMimeType(name) {
  return MIME_BY_EXT[getExtLower(name)] || 'application/octet-stream';
}

function sanitizeStorageName(name) {
  const base = String(name || '').replace(/^.*[\\/]/, '');
  if (!base || base.includes('..') || !/^[A-Za-z0-9_.-]+$/.test(base)) return '';
  const ext = getExtLower(base);
  return ALLOWED_UPLOAD_EXTS.has(ext) ? base : '';
}

function slugifyTitle(raw) {
  const base = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);
  if (!base || RESERVED_SLUGS.has(base)) return `resource-${randomHex(3)}`;
  return base;
}

function resolveAudience(r) {
  if (r.audience && VALID_AUDIENCES.has(r.audience)) return r.audience;
  if (TEACHING_CATEGORIES.has(r.category)) return 'teaching';
  if (LEARNING_CATEGORIES.has(r.category)) return 'learning';
  return 'both';
}

function matchesAudience(r, filter) {
  if (!filter || filter === 'all') return true;
  const aud = resolveAudience(r);
  if (filter === 'teaching') return aud === 'teaching' || aud === 'both' || TEACHING_CATEGORIES.has(r.category);
  if (filter === 'learning') return aud === 'learning' || aud === 'both' || LEARNING_CATEGORIES.has(r.category);
  return true;
}

function isFreeAccess(accessModel, priceKes) {
  return accessModel === 'free' || Number(priceKes) <= 0;
}

function isVisibleRow(row) {
  return Boolean(row?.is_published) && row.verification_status !== 'pending' && row.verification_status !== 'rejected';
}

function computeTaxSplit(grossAmountKes, taxPercent) {
  const gross = Math.max(0, roundMoney(grossAmountKes));
  const pct = Math.max(0, Math.min(50, roundMoney(taxPercent)));
  const taxAmountKes = roundMoney(gross * (pct / 100));
  const netSellerAmountKes = roundMoney(Math.max(0, gross - taxAmountKes));
  return { grossAmountKes: gross, taxPercent: pct, taxAmountKes, netSellerAmountKes };
}

function formatDarajaTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

// -----------------------------------------------------------------------------
// DB Row <-> API DTO mappers (matches server/publicLibrary.ts contract 1:1)
// -----------------------------------------------------------------------------
function mapResourceToCatalogItem(r) {
  const priceKes = Number(r.price_kes) || 0;
  const free = isFreeAccess(r.access_model, priceKes);
  const kicdRef = cleanStr(r.kicd_approval_ref, 120);
  const kicdApproved = Boolean(r.kicd_approved && kicdRef);
  const adType = VALID_AD_TYPES.has(r.ad_type) ? r.ad_type : r.is_sponsored ? 'sponsored' : 'none';
  const verificationStatus = VALID_VERIFICATION_STATUSES.has(r.verification_status)
    ? r.verification_status
    : 'unverified';
  const isCourse =
    r.category === 'online_courses' ||
    r.category === 'teacher_courses' ||
    r.category === 'learner_courses';

  return {
    id: r.id,
    slug: r.slug,
    sellerUserId: r.seller_user_id ?? null,
    sellerName: r.seller_name || r.author_or_publisher || 'Mwalimu Hub Educator',
    title: r.title,
    shortDescription: r.short_description || '',
    fullDescription: r.full_description || '',
    category: r.category,
    audience: resolveAudience(r),
    gradeLevel: r.grade_level || 'All Grades',
    learningArea: r.learning_area || 'General',
    term: r.term || '',
    academicYear: r.academic_year || '',
    contentsSummary: r.contents_summary || '',
    learningOutcomes: r.learning_outcomes || '',
    productType: r.product_type || (isCourse ? 'online_course' : 'digital_read'),
    format: r.format || 'PDF',
    authorOrPublisher: r.author_or_publisher || 'Hart Technologies',
    copyrightHolder: r.copyright_holder || 'Hart Technologies',
    licenseType: r.license_type || 'View-Only License',
    licenseNotes: r.license_notes || '',
    accessModel: free ? 'free' : 'paid_read',
    priceKes: free ? 0 : priceKes,
    isDownloadable: false,
    previewText: r.preview_text || '',
    hasFile: Boolean(r.file_storage_name),
    hasTextContent: Boolean(r.full_content_text),
    hasVideoEmbed: Boolean(extractYouTubeEmbedUrl(r.external_url || '')),
    fileName: r.file_name || '',
    fileMimeType: r.file_mime_type || guessMimeType(r.file_name || r.file_storage_name || ''),
    externalUrl: '',
    thumbnailUrl: r.thumbnail_url || '',
    isFeatured: Boolean(r.is_featured),
    verificationStatus,
    verifiedAt: verificationStatus === 'verified' ? r.verified_at || r.published_at || null : null,
    kicdApproved,
    kicdApprovalRef: kicdApproved ? kicdRef : '',
    isSponsored: adType !== 'none',
    adType,
    sponsorLabel: adType !== 'none' ? cleanStr(r.sponsor_label, 60) : '',
    viewCount: Number(r.view_count) || 0,
    downloadCount: 0,
    previewCount: Number(r.preview_count) || 0,
    publishedAt: r.published_at || null,
    updatedAt: r.updated_at || r.created_at || null,
  };
}

function mapPurchase(p) {
  return {
    id: p.id,
    resourceId: p.resource_id,
    resourceTitle: p.resource_title,
    sellerUserId: p.seller_user_id ?? null,
    userId: p.user_id ?? null,
    buyerEmail: p.buyer_email || undefined,
    buyerPhoneMasked: p.buyer_phone_masked || '',
    amountKes: Number(p.amount_kes) || 0,
    taxPercent: Number(p.tax_percent) || 0,
    taxAmountKes: Number(p.tax_amount_kes) || 0,
    netSellerAmountKes: Number(p.net_seller_amount_kes) || 0,
    currency: 'KES',
    paymentMethod: p.payment_method || 'stk_push',
    mpesaReceipt: p.mpesa_receipt || '',
    smsExcerpt: p.sms_excerpt || undefined,
    checkoutRequestId: p.checkout_request_id || '',
    status: p.status,
    reviewNote: p.review_note || undefined,
    createdAt: p.created_at,
    verifiedAt: p.verified_at || null,
  };
}

function mapPurchaseSummary(p) {
  return {
    id: p.id,
    resourceId: p.resource_id,
    resourceTitle: p.resource_title,
    amountKes: Number(p.amount_kes) || 0,
    status: p.status,
    paymentMethod: p.payment_method || 'stk_push',
    mpesaReceipt: p.mpesa_receipt || '',
    createdAt: p.created_at,
    verifiedAt: p.verified_at || null,
  };
}

function mapPlatformPayout(p) {
  return {
    id: p.id,
    adminUserId: p.admin_user_id,
    adminName: p.admin_name || 'Platform Administrator',
    amountKes: Number(p.amount_kes) || 0,
    phoneMasked: p.phone_masked || '',
    status: p.status,
    mpesaReceipt: p.mpesa_receipt || '',
    note: p.note || '',
    requestedAt: p.requested_at,
    processedAt: p.processed_at || null,
    processedBy: p.processed_by || null,
  };
}

function mapWallet(w) {
  if (!w) return null;
  return {
    userId: w.user_id,
    displayName: w.display_name,
    schoolId: w.school_id ?? null,
    phoneMasked: w.phone_masked || '',
    bio: w.bio || '',
    status: w.status,
    balanceKes: Number(w.balance_kes) || 0,
    grossEarningsKes: Number(w.gross_earnings_kes) || 0,
    taxWithheldKes: Number(w.tax_withheld_kes) || 0,
    netEarningsKes: Number(w.net_earnings_kes) || 0,
    totalSalesCount: Number(w.total_sales_count) || 0,
    appliedAt: w.applied_at,
    reviewedAt: w.reviewed_at || null,
    reviewedBy: w.reviewed_by || null,
    reviewNote: w.review_note || '',
  };
}

function mapSale(s) {
  return {
    id: s.id,
    purchaseId: s.purchase_id,
    resourceId: s.resource_id,
    resourceTitle: s.resource_title,
    sellerUserId: s.seller_user_id ?? null,
    sellerName: s.seller_name || 'Mwalimu Hub Educator',
    buyerPhoneMasked: s.buyer_phone_masked || '',
    grossAmountKes: Number(s.gross_amount_kes) || 0,
    taxPercent: Number(s.tax_percent) || 0,
    taxAmountKes: Number(s.tax_amount_kes) || 0,
    netSellerAmountKes: Number(s.net_seller_amount_kes) || 0,
    createdAt: s.created_at,
  };
}

function mapPayout(p) {
  return {
    id: p.id,
    sellerUserId: p.seller_user_id,
    sellerName: p.seller_name,
    amountKes: Number(p.amount_kes) || 0,
    phoneMasked: p.phone_masked || '',
    status: p.status,
    requestedAt: p.requested_at,
    processedAt: p.processed_at || null,
    processedBy: p.processed_by || null,
  };
}

// -----------------------------------------------------------------------------
// Supabase REST / Storage / Auth helpers
// -----------------------------------------------------------------------------
async function sbFetch(sb, path, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_TIMEOUT_MS);
  try {
    const headers = {
      apikey: sb.serviceRoleKey,
      Authorization: `Bearer ${sb.serviceRoleKey}`,
      ...(init.headers || {}),
    };
    return await fetch(`${sb.url}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function sbRestJson(sb, path, init = {}) {
  const res = await sbFetch(sb, `/rest/v1/${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text().catch(() => '');
  let data = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const msg =
      (data && (data.message || data.error_description || data.hint || data.error)) ||
      text ||
      `Supabase query failed (${res.status}).`;
    const err = new Error(sanitizeSecretText(msg, sb.serviceRoleKey));
    err.status = res.status;
    err.code = data?.code || '';
    throw err;
  }
  return data;
}

async function uploadToStorage(sb, base64, requestedName) {
  const ext = getExtLower(requestedName || '.pdf') || '.pdf';
  if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
    return { error: 'Unsupported file format. Use PDF, TXT, MD, PNG, JPG, or WEBP.' };
  }
  let bytes;
  try {
    bytes = decodeBase64ToBytes(base64);
  } catch {
    return { error: 'Invalid base64 file encoding.' };
  }
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
    return { error: 'Uploaded file must be between 1 byte and 12 MB.' };
  }
  const storageName = `pub_${Date.now()}_${randomHex(4)}${ext}`;
  const mimeType = guessMimeType(requestedName || storageName);
  const contentTypeForBucket = mimeType.split(';')[0].trim();

  const res = await sbFetch(sb, `/storage/v1/object/${STORAGE_BUCKET}/${encodeURIComponent(storageName)}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentTypeForBucket,
      'x-upsert': 'false',
    },
    body: bytes,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Storage upload failed: ${sanitizeSecretText(txt || res.statusText, sb.serviceRoleKey)}`);
  }
  return {
    storageName,
    fileName: cleanStr(requestedName, 140) || `resource${ext}`,
    mimeType,
  };
}

async function deleteFromStorage(sb, storageName) {
  const safe = sanitizeStorageName(storageName);
  if (!safe) return;
  try {
    await sbFetch(sb, `/storage/v1/object/${STORAGE_BUCKET}/${encodeURIComponent(safe)}`, {
      method: 'DELETE',
    });
  } catch {
    /* non-fatal cleanup */
  }
}

async function fetchTaxConfig(sb, env) {
  const fallbackPct = (() => {
    const n = Number(env?.PUBLIC_LIBRARY_TAX_PERCENT);
    return Number.isFinite(n) && n >= 0 && n <= 50 ? roundMoney(n) : 15;
  })();
  try {
    const rows = await sbRestJson(
      sb,
      `public_library_config?key=eq.tax_config&select=value,updated_at,updated_by&limit=1`
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    const pct = Number(row?.value?.taxPercent);
    if (row && Number.isFinite(pct)) {
      return {
        taxPercent: Math.max(0, Math.min(50, roundMoney(pct))),
        updatedAt: row.updated_at || new Date().toISOString(),
        updatedBy: row.updated_by || 'system',
      };
    }
  } catch {
    /* default safely if config row not seeded yet */
  }
  return { taxPercent: fallbackPct, updatedAt: new Date().toISOString(), updatedBy: 'system' };
}

async function ensureUniqueSlug(sb, desiredTitleOrSlug, excludeId = '') {
  const base = slugifyTitle(desiredTitleOrSlug);
  const existing = await sbRestJson(
    sb,
    `public_library_resources?slug=like.${encodeURIComponent(`${base}*`)}&select=id,slug`
  );
  const taken = new Set(
    (Array.isArray(existing) ? existing : [])
      .filter((r) => !excludeId || r.id !== excludeId)
      .map((r) => String(r.slug || '').toLowerCase())
  );
  if (!taken.has(base)) return base;
  for (let i = 2; i < 200; i += 1) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${randomHex(2)}`;
}

async function recordEvent(sb, eventType, extra = {}) {
  try {
    await sbRestJson(sb, 'public_library_events', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        event_type: eventType,
        category: extra.category || null,
        resource_id: extra.resourceId && isUuid(extra.resourceId) ? extra.resourceId : null,
        query_len: typeof extra.queryLen === 'number' ? Math.min(200, Math.max(0, extra.queryLen)) : null,
      }),
    });
  } catch {
    /* non-blocking analytics */
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{3,120}$/;

function isUuid(value) {
  return UUID_RE.test(String(value || '').trim());
}

function isSafeRecordId(value) {
  return SAFE_ID_RE.test(String(value || '').trim());
}

async function findVisibleResourceByIdOrSlug(sb, key) {
  const safeKey = cleanStr(key, 140);
  if (!safeKey) return { row: null, redirectedFromSlug: '' };
  const filter = isUuid(safeKey)
    ? `or=(id.eq.${encodeURIComponent(safeKey)},slug.eq.${encodeURIComponent(safeKey)})`
    : `slug=eq.${encodeURIComponent(safeKey)}`;
  const rows = await sbRestJson(
    sb,
    `public_library_resources?${filter}&limit=1`
  );
  let hit = Array.isArray(rows) ? rows[0] : null;
  if (hit && isVisibleRow(hit)) return { row: hit, redirectedFromSlug: '' };

  // Support legacy text primary keys (e.g. pub_...) without failing UUID-typed clones
  if (!hit && !isUuid(safeKey) && isSafeRecordId(safeKey)) {
    const idRows = await sbRestJson(
      sb,
      `public_library_resources?id=eq.${encodeURIComponent(safeKey)}&limit=1`
    ).catch(() => []);
    hit = Array.isArray(idRows) ? idRows[0] : null;
    if (hit && isVisibleRow(hit)) return { row: hit, redirectedFromSlug: '' };
  }

  // Fallback check previous_slugs (case-insensitive via array contains for lowercase slugs)
  const lower = safeKey.toLowerCase();
  const prevRows = await sbRestJson(
    sb,
    `public_library_resources?previous_slugs=cs.{${encodeURIComponent(lower)}}&limit=1`
  ).catch(() => []);
  const prevHit = Array.isArray(prevRows) ? prevRows[0] : null;
  if (prevHit && isVisibleRow(prevHit)) {
    return { row: prevHit, redirectedFromSlug: safeKey };
  }
  return { row: null, redirectedFromSlug: '' };
}

async function getPublicReaderSession(sb, request, url) {
  const rawToken =
    cleanStr(request.headers.get('x-public-lib-token') || '', 160) ||
    cleanStr(url.searchParams.get('pubSession') || '', 160);
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const rows = await sbRestJson(
    sb,
    `public_library_reader_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&select=token_hash,account_id,email,expires_at&limit=1`
  );
  const session = Array.isArray(rows) ? rows[0] : null;
  if (!session || Date.parse(session.expires_at) <= Date.now()) return null;
  const accRows = await sbRestJson(
    sb,
    `public_library_reader_accounts?id=eq.${encodeURIComponent(session.account_id)}&select=id,email,name&limit=1`
  );
  const account = Array.isArray(accRows) ? accRows[0] : null;
  if (!account) return null;
  return { account, session, rawToken };
}

async function hasVerifiedPurchaseAccess(sb, resourceId, accessToken, request, url) {
  if (accessToken) {
    const tokenHash = await sha256Hex(accessToken);
    const rows = await sbRestJson(
      sb,
      `public_library_purchases?resource_id=eq.${encodeURIComponent(resourceId)}&status=eq.verified&access_token_hash=eq.${encodeURIComponent(tokenHash)}&select=id&limit=1`
    );
    if (Array.isArray(rows) && rows.length > 0) return { allowed: true, pubSession: '' };
  }
  const active = await getPublicReaderSession(sb, request, url);
  if (active) {
    const email = active.account.email.toLowerCase();
    const accountId = String(active.account.id || '');
    let rows = [];
    try {
      rows = await sbRestJson(
        sb,
        `public_library_purchases?resource_id=eq.${encodeURIComponent(resourceId)}&status=eq.verified&or=(reader_account_id.eq.${encodeURIComponent(accountId)},buyer_email.ilike.${encodeURIComponent(email)})&select=id&limit=1`
      );
    } catch (err) {
      if (!isMissingColumnError(err)) throw err;
      rows = await sbRestJson(
        sb,
        `public_library_purchases?resource_id=eq.${encodeURIComponent(resourceId)}&status=eq.verified&buyer_email=ilike.${encodeURIComponent(email)}&select=id&limit=1`
      );
    }
    if (Array.isArray(rows) && rows.length > 0) {
      return { allowed: true, pubSession: active.rawToken };
    }
  }
  return { allowed: false, pubSession: '' };
}

async function verifySchoolUserSession(sb, request) {
  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = match ? match[1].trim() : '';
  if (!bearer) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let userJson = null;
  try {
    const authRes = await fetch(`${sb.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: sb.anonKey,
        Authorization: `Bearer ${bearer}`,
      },
      signal: controller.signal,
    });
    if (!authRes.ok) {
      return { ok: false, status: 401, message: 'Your session expired. Please sign in again.' };
    }
    userJson = await authRes.json().catch(() => null);
  } catch {
    return { ok: false, status: 502, message: 'Could not verify session with Supabase Auth.' };
  } finally {
    clearTimeout(timer);
  }

  const uid = userJson?.id;
  if (!uid) {
    return { ok: false, status: 401, message: 'Invalid session token.' };
  }

  const profRows = await sbRestJson(
    sb,
    `profiles?id=eq.${encodeURIComponent(uid)}&select=id,role,school_id,name&limit=1`
  );
  const prof = Array.isArray(profRows) ? profRows[0] : null;
  if (!prof) {
    return { ok: false, status: 403, message: 'Account profile not found.' };
  }

  const roleRaw = String(prof.role || '').trim().toLowerCase();
  const isAdminRole =
    roleRaw === 'admin' ||
    roleRaw === 'head' ||
    roleRaw === 'headteacher' ||
    roleRaw === 'head_teacher' ||
    roleRaw === 'school_admin' ||
    roleRaw === 'super_admin';
  const role = roleRaw === 'student' ? 'student' : isAdminRole ? 'admin' : 'teacher';
  const schoolId = prof.school_id ? String(prof.school_id) : null;
  const isPlatformAdmin = role === 'admin' && !schoolId;

  return {
    ok: true,
    status: 200,
    user: {
      userId: String(prof.id),
      role,
      schoolId,
      isPlatformAdmin,
      name: cleanStr(prof.name || '', 120),
    },
  };
}

async function getDarajaAccessToken(daraja) {
  const basic = toBase64Ascii(`${daraja.consumerKey}:${daraja.consumerSecret}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(daraja.endpoints.oauthTokenUrl, {
      method: 'GET',
      headers: { Authorization: `Basic ${basic}` },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data.access_token !== 'string' || !data.access_token) {
      throw new Error(data.errorMessage || `Daraja OAuth failed (${res.status}).`);
    }
    return data.access_token;
  } finally {
    clearTimeout(timer);
  }
}

async function creditSaleAtomically(sb, purchase, resourceRow) {
  const computed = computeTaxSplit(purchase.amount_kes, purchase.tax_percent);
  const storedTax = Number(purchase.tax_amount_kes) || 0;
  const storedNet = Number(purchase.net_seller_amount_kes) || 0;
  const useStored = computed.grossAmountKes > 0 && (storedTax > 0 || storedNet > 0);
  const grossKes = computed.grossAmountKes;
  const taxPct = computed.taxPercent;
  const taxKes = useStored ? roundMoney(storedTax) : computed.taxAmountKes;
  const netKes = useStored ? roundMoney(storedNet) : computed.netSellerAmountKes;

  const sellerUserId = purchase.seller_user_id ?? resourceRow?.seller_user_id ?? null;
  const sellerName =
    resourceRow?.seller_name || resourceRow?.author_or_publisher || 'Mwalimu Hub Educator';

  await sbRestJson(sb, 'rpc/credit_public_library_sale_atomic', {
    method: 'POST',
    body: JSON.stringify({
      p_ledger_id: `sale_${Date.now()}_${randomHex(3)}`,
      p_purchase_id: purchase.id,
      p_resource_id: purchase.resource_id,
      p_resource_title: purchase.resource_title,
      p_seller_user_id: sellerUserId,
      p_seller_name: sellerName,
      p_buyer_phone_masked: purchase.buyer_phone_masked || '',
      p_gross_kes: grossKes,
      p_tax_pct: taxPct,
      p_tax_kes: taxKes,
      p_net_kes: netKes,
    }),
  });
  await recordEvent(sb, 'purchase_completed', {
    category: resourceRow?.category,
    resourceId: purchase.resource_id,
  });
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (!raw.trim()) return { ok: true, data: {} };
  if (raw.length > MAX_JSON_BYTES) {
    return { ok: false, status: 413, error: 'Request body is too large.' };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Expected a JSON object body.' };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }
}

export function isPublicLibraryPath(pathname) {
  return (
    pathname.startsWith('/api/public-library/') ||
    pathname.startsWith('/api/seller-wallet/') ||
    pathname.startsWith('/api/admin/public-library/')
  );
}

// -----------------------------------------------------------------------------
// Main Cloudflare Worker Router for Public Library & Seller Wallet
// -----------------------------------------------------------------------------
export async function handlePublicLibraryRequest(request, env, url, corsHeaders = {}) {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // Permanently disabled download endpoint (independent of DB configuration)
  if (/^\/api\/public-library\/resources\/[^/]+\/download$/.test(pathname) && method === 'GET') {
    return jsonResp(
      {
        error:
          'Public library resources are strictly view-only inside Mwalimu Hub and cannot be downloaded.',
      },
      403,
      corsHeaders
    );
  }

  // Payment instructions endpoint can honestly report config even before Supabase is bound
  if (pathname === '/api/public-library/payment-instructions' && method === 'GET') {
    return jsonResp({ ok: true, ...buildPaymentInstructions(env) }, 200, corsHeaders);
  }

  // Verify server-side Supabase credentials
  const sb = resolveSupabaseServerConfig(env);
  if (!sb.isConfigured) {
    if (sb.isPublishableKeyAsService) {
      return jsonResp(
        {
          ok: false,
          code: 'supabase_invalid_service_key',
          error:
            'SUPABASE_SERVICE_ROLE_KEY is currently set to a publishable (sb_publishable_...) key. Replace it with your Supabase Secret / service_role key (sb_secret_... or legacy service_role JWT) as an encrypted Cloudflare Worker Secret.',
          missing: sb.missing,
        },
        503,
        corsHeaders
      );
    }
    return jsonResp(
      {
        ok: false,
        code: 'supabase_not_configured',
        error:
          'The Wafula Public Library backend requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY configured as Cloudflare Worker secrets/vars.',
        missing: sb.missing,
      },
      503,
      corsHeaders
    );
  }

  try {
    // 1. GET /api/public-library/resources (anonymous catalogue + filters + facets)
    if (pathname === '/api/public-library/resources' && method === 'GET') {
      const q = cleanStr(url.searchParams.get('q') || '', 120).toLowerCase();
      const category = cleanStr(url.searchParams.get('category') || '', 40);
      const audience = cleanStr(url.searchParams.get('audience') || '', 20).toLowerCase();
      const grade = cleanStr(url.searchParams.get('grade') || '', 40).toLowerCase();
      const learningArea = cleanStr(url.searchParams.get('learningArea') || '', 60).toLowerCase();
      const term = cleanStr(url.searchParams.get('term') || '', 30).toLowerCase();
      const academicYear = cleanStr(url.searchParams.get('academicYear') || '', 12).toLowerCase();
      const pricing = cleanStr(url.searchParams.get('pricing') || '', 20).toLowerCase();
      const verifiedOnly = cleanStr(url.searchParams.get('verified') || '', 10).toLowerCase() === 'true';
      const sort = cleanStr(url.searchParams.get('sort') || '', 20).toLowerCase() || 'recent';

      const [rows, taxConfig] = await Promise.all([
        sbRestJson(
          sb,
          'public_library_resources?is_published=eq.true&order=published_at.desc.nullslast,created_at.desc&limit=500'
        ),
        fetchTaxConfig(sb, env),
      ]);

      const allPublished = (Array.isArray(rows) ? rows : []).filter(isVisibleRow);
      let list = [...allPublished];

      if (audience && audience !== 'all') list = list.filter((r) => matchesAudience(r, audience));
      if (category && category !== 'all') list = list.filter((r) => r.category === category);
      if (grade && grade !== 'all') list = list.filter((r) => String(r.grade_level || '').toLowerCase().includes(grade));
      if (learningArea && learningArea !== 'all') {
        list = list.filter((r) => String(r.learning_area || '').toLowerCase().includes(learningArea));
      }
      if (term && term !== 'all') list = list.filter((r) => String(r.term || '').toLowerCase() === term);
      if (academicYear && academicYear !== 'all') {
        list = list.filter((r) => String(r.academic_year || '').toLowerCase() === academicYear);
      }
      if (pricing === 'free') list = list.filter((r) => isFreeAccess(r.access_model, r.price_kes));
      if (pricing === 'paid') list = list.filter((r) => !isFreeAccess(r.access_model, r.price_kes));
      if (verifiedOnly) list = list.filter((r) => r.verification_status === 'verified');
      if (q) {
        list = list.filter((r) =>
          `${r.title} ${r.short_description} ${r.learning_area} ${r.grade_level} ${r.term || ''} ${r.academic_year || ''} ${r.author_or_publisher} ${r.seller_name}`
            .toLowerCase()
            .includes(q)
        );
      }

      if (sort === 'popular') list.sort((a, b) => (Number(b.view_count) || 0) - (Number(a.view_count) || 0));
      else if (sort === 'price_asc') list.sort((a, b) => (Number(a.price_kes) || 0) - (Number(b.price_kes) || 0));
      else if (sort === 'price_desc') list.sort((a, b) => (Number(b.price_kes) || 0) - (Number(a.price_kes) || 0));
      else if (sort === 'featured') {
        list.sort(
          (a, b) =>
            Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)) ||
            Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at)
        );
      } else {
        list.sort((a, b) => Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at));
      }

      const sponsored = list
        .filter((r) => r.is_sponsored || (r.ad_type && r.ad_type !== 'none'))
        .map(mapResourceToCatalogItem);
      const organic = list
        .filter((r) => !r.is_sponsored && (!r.ad_type || r.ad_type === 'none'))
        .map(mapResourceToCatalogItem);

      const grades = Array.from(new Set(allPublished.map((r) => r.grade_level).filter(Boolean))).sort();
      const learningAreas = Array.from(new Set(allPublished.map((r) => r.learning_area).filter(Boolean))).sort();
      const terms = Array.from(new Set(allPublished.map((r) => r.term || '').filter(Boolean))).sort();
      const academicYears = Array.from(new Set(allPublished.map((r) => r.academic_year || '').filter(Boolean))).sort();
      const categoryCounts = {};
      const audienceCounts = { teaching: 0, learning: 0 };
      for (const r of allPublished) {
        categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1;
        if (matchesAudience(r, 'teaching')) audienceCounts.teaching += 1;
        if (matchesAudience(r, 'learning')) audienceCounts.learning += 1;
      }

      return jsonResp(
        {
          ok: true,
          brand: 'Mwalimu Hub Library',
          tagline: "Kenya's Verified Marketplace for Teaching and Learning Resources.",
          attribution: 'Powered by Hart Technologies',
          viewOnly: true,
          taxPercent: taxConfig.taxPercent,
          resources: list.map(mapResourceToCatalogItem),
          sponsored,
          organic,
          facets: { grades, learningAreas, terms, academicYears, categoryCounts, audienceCounts },
        },
        200,
        corsHeaders
      );
    }

    // 2. POST /api/public-library/events
    if (pathname === '/api/public-library/events' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_events', 60, 60_000)) {
        return jsonResp({ error: 'Too many requests.' }, 429, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const eventType = cleanStr(parsed.data.eventType, 30);
      if (eventType !== 'category_view' && eventType !== 'search') {
        return jsonResp({ error: 'Invalid eventType.' }, 400, corsHeaders);
      }
      await recordEvent(sb, eventType, {
        category: cleanStr(parsed.data.category, 40) || undefined,
        queryLen: typeof parsed.data.query === 'string' ? parsed.data.query.trim().length : undefined,
      });
      return jsonResp({ ok: true }, 200, corsHeaders);
    }

    // 3. Public Reader Auth (strictly separate from school auth)
    if (pathname === '/api/public-library/auth/register' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_auth', 20, 60_000)) {
        return jsonResp({ error: 'Too many attempts. Please wait a moment.' }, 429, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const email = normalizeEmail(parsed.data.email);
      const password = typeof parsed.data.password === 'string' ? parsed.data.password : '';
      const name = cleanStr(parsed.data.name, 80) || (email ? email.split('@')[0] : '');
      if (!email) return jsonResp({ error: 'Enter a valid email address.' }, 400, corsHeaders);
      if (password.length < 6 || password.length > 128) {
        return jsonResp({ error: 'Password must be at least 6 characters.' }, 400, corsHeaders);
      }

      const existing = await sbRestJson(
        sb,
        `public_library_reader_accounts?email=eq.${encodeURIComponent(email)}&select=id&limit=1`
      );
      if (Array.isArray(existing) && existing.length > 0) {
        return jsonResp(
          { error: 'An account with this email already exists in the Public Library. Please sign in instead.' },
          409,
          corsHeaders
        );
      }

      const now = new Date().toISOString();
      const { salt, hash, iters } = await hashReaderPassword(password);
      const accountId = `pubacc_${Date.now()}_${randomHex(3)}`;
      await sbRestJson(sb, 'public_library_reader_accounts', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: accountId,
          email,
          name,
          password_salt: salt,
          password_hash: hash,
          password_algo: 'pbkdf2-sha256',
          password_iters: iters,
          created_at: now,
          last_login_at: now,
        }),
      });

      const rawToken = randomHex(32);
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await sbRestJson(sb, 'public_library_reader_sessions', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          token_hash: tokenHash,
          account_id: accountId,
          email,
          created_at: now,
          expires_at: expiresAt,
        }),
      });

      const purchases = await listPurchasesForReader(sb, { id: accountId, email });
      return jsonResp(
        {
          ok: true,
          sessionToken: rawToken,
          account: { id: accountId, email, name },
          purchases: (Array.isArray(purchases) ? purchases : []).map(mapPurchaseSummary),
        },
        201,
        corsHeaders
      );
    }

    if (pathname === '/api/public-library/auth/login' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_auth', 25, 60_000)) {
        return jsonResp({ error: 'Too many attempts. Please wait a moment.' }, 429, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const email = normalizeEmail(parsed.data.email);
      const password = typeof parsed.data.password === 'string' ? parsed.data.password : '';
      if (!email || !password) {
        return jsonResp({ error: 'Enter your email and password.' }, 400, corsHeaders);
      }
      const rows = await sbRestJson(
        sb,
        `public_library_reader_accounts?email=eq.${encodeURIComponent(email)}&limit=1`
      );
      const account = Array.isArray(rows) ? rows[0] : null;
      const valid = account
        ? await verifyReaderPassword(password, account.password_salt, account.password_hash, account.password_iters)
        : false;
      if (!account || !valid) {
        return jsonResp({ error: 'Invalid email or password for Public Library.' }, 401, corsHeaders);
      }

      const now = new Date().toISOString();
      const rawToken = randomHex(32);
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      await Promise.all([
        sbRestJson(sb, `public_library_reader_accounts?id=eq.${encodeURIComponent(account.id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ last_login_at: now }),
        }),
        sbRestJson(sb, 'public_library_reader_sessions', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            token_hash: tokenHash,
            account_id: account.id,
            email: account.email,
            created_at: now,
            expires_at: expiresAt,
          }),
        }),
      ]);

      const purchases = await listPurchasesForReader(sb, account);
      return jsonResp(
        {
          ok: true,
          sessionToken: rawToken,
          account: { id: account.id, email: account.email, name: account.name },
          purchases: (Array.isArray(purchases) ? purchases : []).map(mapPurchaseSummary),
        },
        200,
        corsHeaders
      );
    }

    if (pathname === '/api/public-library/auth/me' && method === 'GET') {
      const active = await getPublicReaderSession(sb, request, url);
      if (!active) return jsonResp({ error: 'Not signed in to Public Library.' }, 401, corsHeaders);
      const purchases = await listPurchasesForReader(sb, active.account);
      return jsonResp(
        {
          ok: true,
          account: { id: active.account.id, email: active.account.email, name: active.account.name },
          purchases: (Array.isArray(purchases) ? purchases : []).map(mapPurchaseSummary),
        },
        200,
        corsHeaders
      );
    }

    if (pathname === '/api/public-library/auth/logout' && method === 'POST') {
      const rawToken = cleanStr(request.headers.get('x-public-lib-token') || '', 160);
      if (rawToken) {
        const tokenHash = await sha256Hex(rawToken);
        await sbRestJson(sb, `public_library_reader_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        });
      }
      return jsonResp({ ok: true }, 200, corsHeaders);
    }

    if (pathname === '/api/public-library/auth/forgot-otp' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_otp', 10, 60_000)) {
        return jsonResp({ error: 'Too many OTP requests. Please wait a minute.' }, 429, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const email = normalizeEmail(parsed.data.email);
      if (!email) return jsonResp({ error: 'Enter a valid email address.' }, 400, corsHeaders);

      const rows = await sbRestJson(
        sb,
        `public_library_reader_accounts?email=eq.${encodeURIComponent(email)}&select=id,email,name&limit=1`
      );
      const account = Array.isArray(rows) ? rows[0] : null;
      if (!account) {
        return jsonResp(
          { error: 'No Public Library account was found for that email address.' },
          404,
          corsHeaders
        );
      }

      const configKey = `reader_otp:${await sha256Hex(email)}`;
      const existingRows = await sbRestJson(
        sb,
        `public_library_config?key=eq.${encodeURIComponent(configKey)}&select=key,value&limit=1`
      );
      const existing = Array.isArray(existingRows) ? existingRows[0]?.value : null;
      const nowMs = Date.now();
      if (existing?.sentAt && nowMs - Date.parse(existing.sentAt) < 45_000) {
        const waitSec = Math.max(1, Math.ceil((45_000 - (nowMs - Date.parse(existing.sentAt))) / 1000));
        return jsonResp(
          { error: `Please wait ${waitSec}s before requesting another OTP code.` },
          429,
          corsHeaders
        );
      }

      const resendKey = String(env.RESEND_API_KEY || '').trim();
      const fromEmail = String(env.EMAIL_FROM || 'Mwalimu Hub <onboarding@resend.dev>').trim();
      if (!resendKey) {
        return jsonResp(
          {
            error:
              'Email OTP delivery is not configured on this server yet. Contact supportdesk@mwalimuhubkenya.co.ke for help resetting your password.',
          },
          503,
          corsHeaders
        );
      }

      const otpArr = new Uint32Array(1);
      crypto.getRandomValues(otpArr);
      const otpCode = String(100000 + (otpArr[0] % 900000));
      const salt = randomHex(16);
      const otpHash = await sha256Hex(`${salt}:${otpCode}`);
      const expiresInSeconds = 10 * 60;
      const sentAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + expiresInSeconds * 1000).toISOString();

      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `Mwalimu Hub Library reset code: ${otpCode}`,
          text: `Your 6-digit Mwalimu Hub Public Library password reset code is: ${otpCode}\n\nThis code expires in 10 minutes. Never share it with anyone.`,
          html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;"><h2 style="margin:0 0 8px;color:#0b1e5b;">Mwalimu Hub Library</h2><p style="margin:0 0 16px;color:#334155;font-size:14px;">Use this 6-digit code to reset your Public Library password:</p><div style="font-size:28px;font-weight:800;letter-spacing:0.25em;color:#0038c7;background:#f1f5f9;padding:14px 18px;border-radius:12px;text-align:center;margin-bottom:16px;">${otpCode}</div><p style="margin:0;color:#64748b;font-size:12px;">This code expires in 10 minutes. If you did not request a password reset, you can safely ignore this email.</p></div>`,
        }),
      }).catch(() => null);

      if (!emailRes || !emailRes.ok) {
        return jsonResp(
          { error: 'Could not send the reset OTP email right now. Please try again shortly.' },
          502,
          corsHeaders
        );
      }

      await sbRestJson(sb, 'public_library_config?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          key: configKey,
          value: {
            accountId: account.id,
            email,
            salt,
            otpHash,
            sentAt,
            expiresAt,
            attempts: 0,
          },
          updated_at: sentAt,
          updated_by: 'public_library_otp',
        }),
      });

      const [localPart, domainPart] = email.split('@');
      const maskedEmail =
        localPart.length <= 2
          ? `${localPart[0] || '*'}*@${domainPart}`
          : `${localPart.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, localPart.length - 2)))}@${domainPart}`;

      return jsonResp({ ok: true, email, maskedEmail, expiresInSeconds }, 200, corsHeaders);
    }

    if (pathname === '/api/public-library/auth/reset-otp' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_otp_verify', 20, 60_000)) {
        return jsonResp({ error: 'Too many attempts. Please wait a minute.' }, 429, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const email = normalizeEmail(parsed.data.email);
      const otp = cleanStr(parsed.data.otp, 12).replace(/\s+/g, '');
      const newPassword = typeof parsed.data.newPassword === 'string' ? parsed.data.newPassword : '';

      if (!email) return jsonResp({ error: 'Enter a valid email address.' }, 400, corsHeaders);
      if (!/^\d{6}$/.test(otp)) {
        return jsonResp({ error: 'Enter the 6-digit OTP code sent to your email.' }, 400, corsHeaders);
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return jsonResp({ error: 'New password must be at least 6 characters.' }, 400, corsHeaders);
      }

      const configKey = `reader_otp:${await sha256Hex(email)}`;
      const existingRows = await sbRestJson(
        sb,
        `public_library_config?key=eq.${encodeURIComponent(configKey)}&select=key,value&limit=1`
      );
      const challenge = Array.isArray(existingRows) ? existingRows[0]?.value : null;
      const nowMs = Date.now();
      if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= nowMs) {
        await sbRestJson(sb, `public_library_config?key=eq.${encodeURIComponent(configKey)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        }).catch(() => {});
        return jsonResp(
          { error: 'This OTP code has expired. Request a new 6-digit code.' },
          400,
          corsHeaders
        );
      }

      const attempts = Number(challenge.attempts) || 0;
      if (attempts >= 5) {
        await sbRestJson(sb, `public_library_config?key=eq.${encodeURIComponent(configKey)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        }).catch(() => {});
        return jsonResp(
          { error: 'Too many invalid attempts. Request a new OTP code.' },
          429,
          corsHeaders
        );
      }

      const expectedHex = await sha256Hex(`${challenge.salt}:${otp}`);
      const match = timingSafeEqualBytes(hexToBytes(expectedHex), hexToBytes(String(challenge.otpHash || '')));
      if (!match) {
        await sbRestJson(sb, 'public_library_config?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({
            key: configKey,
            value: { ...challenge, attempts: attempts + 1 },
            updated_at: new Date(nowMs).toISOString(),
            updated_by: 'public_library_otp',
          }),
        });
        return jsonResp(
          { error: 'Invalid 6-digit OTP code. Please check your email and try again.' },
          400,
          corsHeaders
        );
      }

      const accRows = await sbRestJson(
        sb,
        `public_library_reader_accounts?id=eq.${encodeURIComponent(challenge.accountId)}&select=id,email,name&limit=1`
      );
      const account = Array.isArray(accRows) ? accRows[0] : null;
      if (!account) {
        await sbRestJson(sb, `public_library_config?key=eq.${encodeURIComponent(configKey)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        }).catch(() => {});
        return jsonResp({ error: 'Account not found.' }, 404, corsHeaders);
      }

      const now = new Date(nowMs).toISOString();
      const { salt, hash, iters } = await hashReaderPassword(newPassword);
      const rawToken = randomHex(32);
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(nowMs + SESSION_TTL_MS).toISOString();

      await Promise.all([
        sbRestJson(sb, `public_library_reader_accounts?id=eq.${encodeURIComponent(account.id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            password_salt: salt,
            password_hash: hash,
            password_algo: 'pbkdf2-sha256',
            password_iters: iters,
            last_login_at: now,
          }),
        }),
        sbRestJson(sb, `public_library_config?key=eq.${encodeURIComponent(configKey)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        }),
        sbRestJson(sb, `public_library_reader_sessions?account_id=eq.${encodeURIComponent(account.id)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        }),
      ]);

      await sbRestJson(sb, 'public_library_reader_sessions', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          token_hash: tokenHash,
          account_id: account.id,
          email: account.email,
          created_at: now,
          expires_at: expiresAt,
        }),
      });

      const purchases = await listPurchasesForReader(sb, account);
      return jsonResp(
        {
          ok: true,
          sessionToken: rawToken,
          account: { id: account.id, email: account.email, name: account.name },
          purchases: (Array.isArray(purchases) ? purchases : []).map(mapPurchaseSummary),
          message: 'Password reset complete. You are now signed in.',
        },
        200,
        corsHeaders
      );
    }

    // 4. POST /api/public-library/mpesa/callback
    if (pathname === '/api/public-library/mpesa/callback' && method === 'POST') {
      const daraja = getDarajaConfig(env);
      const authCheck = verifyDarajaCallbackToken(request, url, daraja.callbackSecret);
      if (!authCheck.ok) {
        return jsonResp({ ResultCode: 1, ResultDesc: 'Rejected' }, 403, corsHeaders);
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResp({ ResultCode: 1, ResultDesc: 'Invalid payload' }, 400, corsHeaders);
      }
      const stkCallback = parsed.data?.Body?.stkCallback;
      const checkoutRequestId = cleanStr(stkCallback?.CheckoutRequestID, 120);
      const merchantRequestId = cleanStr(stkCallback?.MerchantRequestID, 120);
      const rawResultCode = stkCallback?.ResultCode;
      const resultCode =
        rawResultCode !== undefined && rawResultCode !== null ? String(rawResultCode).trim() : '';
      const resultCodeNum = /^-?\d+$/.test(resultCode) ? Number(resultCode) : null;
      const resultDesc = cleanStr(String(stkCallback?.ResultDesc || ''), 240);
      const receivedAt = new Date().toISOString();

      if (!checkoutRequestId || !resultCode) {
        return jsonResp({ ResultCode: 0, ResultDesc: 'Accepted' }, 200, corsHeaders);
      }

      const rows = await sbRestJson(
        sb,
        `public_library_purchases?checkout_request_id=eq.${encodeURIComponent(checkoutRequestId)}&limit=1`
      );
      const purchase = Array.isArray(rows) ? rows[0] : null;
      if (!purchase) {
        return jsonResp({ ResultCode: 0, ResultDesc: 'Accepted' }, 200, corsHeaders);
      }

      // Verify MerchantRequestID matches when both sides carry it
      if (
        purchase.merchant_request_id &&
        merchantRequestId &&
        String(purchase.merchant_request_id) !== merchantRequestId
      ) {
        return jsonResp({ ResultCode: 1, ResultDesc: 'Merchant mismatch' }, 403, corsHeaders);
      }

      // Idempotent acknowledgement for already-verified transactions
      if (purchase.status === 'verified') {
        return jsonResp({ ResultCode: 0, ResultDesc: 'Already processed' }, 200, corsHeaders);
      }

      if (resultCode === '0') {
        const meta = parseDarajaCallbackMetadata(stkCallback);
        const expectedAmount = roundMoney(purchase.expected_amount_kes ?? purchase.amount_kes);

        // Require authoritative amount match when CallbackMetadata reports Amount
        if (meta.paidAmount === null) {
          await patchPurchaseConditional(
            sb,
            `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
            { review_note: 'Callback missing paid amount; held for verification.' },
            {
              daraja_result_code: resultCodeNum,
              daraja_result_desc: resultDesc || 'Missing CallbackMetadata Amount',
              callback_received_at: receivedAt,
              callback_verified: false,
            }
          ).catch(() => {});
          return jsonResp({ ResultCode: 0, ResultDesc: 'Accepted' }, 200, corsHeaders);
        }

        if (Math.abs(roundMoney(meta.paidAmount) - expectedAmount) > 0.01) {
          await patchPurchaseConditional(
            sb,
            `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
            {
              status: 'pending_verification',
              review_note: `Amount mismatch: expected KES ${expectedAmount}, received KES ${roundMoney(meta.paidAmount)}. Held for review.`,
            },
            {
              daraja_result_code: resultCodeNum,
              daraja_result_desc: `Amount mismatch (${meta.paidAmount} vs ${expectedAmount})`,
              paid_amount_kes: roundMoney(meta.paidAmount),
              callback_received_at: receivedAt,
              callback_verified: false,
            }
          ).catch(() => {});
          return jsonResp({ ResultCode: 0, ResultDesc: 'Accepted' }, 200, corsHeaders);
        }

        const verifiedAt = receivedAt;
        // Atomic conditional update ensures concurrent callbacks/polls cannot double-credit
        const updatedRows = await patchPurchaseConditional(
          sb,
          `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
          {
            status: 'verified',
            verified_at: verifiedAt,
            ...(meta.mpesaReceipt ? { mpesa_receipt: meta.mpesaReceipt } : {}),
            ...(meta.phone && !purchase.buyer_phone_masked ? { buyer_phone_masked: maskPhone(meta.phone) } : {}),
          },
          {
            daraja_result_code: 0,
            daraja_result_desc: resultDesc || 'The service request is processed successfully.',
            paid_amount_kes: roundMoney(meta.paidAmount),
            callback_received_at: receivedAt,
            callback_verified: authCheck.enforced,
          }
        );

        const wonSettlement = Array.isArray(updatedRows) ? updatedRows[0] : null;
        if (wonSettlement) {
          const resRows = await sbRestJson(
            sb,
            `public_library_resources?id=eq.${encodeURIComponent(purchase.resource_id)}&limit=1`
          ).catch(() => []);
          await creditSaleAtomically(
            sb,
            {
              ...purchase,
              ...wonSettlement,
              status: 'verified',
              verified_at: verifiedAt,
              ...(meta.mpesaReceipt ? { mpesa_receipt: meta.mpesaReceipt } : {}),
            },
            Array.isArray(resRows) ? resRows[0] : null
          );
        }
      } else {
        const failureMsg = mapDarajaFailureMessage(resultCode, resultDesc);
        await patchPurchaseConditional(
          sb,
          `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
          {
            status: 'failed',
            review_note: failureMsg,
          },
          {
            daraja_result_code: resultCodeNum,
            daraja_result_desc: failureMsg,
            callback_received_at: receivedAt,
            callback_verified: true,
          }
        ).catch(() => {});
      }

      return jsonResp({ ResultCode: 0, ResultDesc: 'Accepted' }, 200, corsHeaders);
    }

    // 4b. GET /api/public-library/purchases/lookup?code=<CODE>&resourceId=<ID>&phone=<OPTIONAL>
    // Delayed payment search by M-Pesa transaction code number (never leaks PII).
    if (pathname === '/api/public-library/purchases/lookup' && method === 'GET') {
      if (!checkRateLimit(request, 'pl_lookup', 25, 60_000)) {
        return jsonResp({ error: 'Too many lookups. Please wait a minute and try again.' }, 429, corsHeaders);
      }
      const rawCode = cleanStr(url.searchParams.get('code') || '', 400);
      const resourceId = cleanStr(url.searchParams.get('resourceId') || '', 120);
      const rawPhone = cleanStr(url.searchParams.get('phone') || '', 24);
      const code = extractMpesaCode(rawCode);
      if (!code) {
        return jsonResp(
          { error: 'Enter a valid 10-character M-Pesa transaction code (e.g. TJG8X2K9LM).' },
          400,
          corsHeaders
        );
      }

      const rows = await sbRestJson(
        sb,
        `public_library_purchases?mpesa_receipt=ilike.${encodeURIComponent(code)}&limit=1`
      );
      const purchase = Array.isArray(rows) ? rows[0] : null;
      if (!purchase) {
        return jsonResp(
          {
            ok: true,
            found: false,
            unlocked: false,
            code,
            message: `No payment found yet for code ${code}. If you already paid to Till ${buildPaymentInstructions(env).tillNumber || DEFAULT_PUBLIC_LIBRARY_TILL}, submit it for verification below.`,
          },
          200,
          corsHeaders
        );
      }

      const sameResource = !resourceId || purchase.resource_id === resourceId;
      if (!sameResource) {
        return jsonResp(
          {
            ok: true,
            found: true,
            unlocked: false,
            sameResource: false,
            status: purchase.status,
            mpesaReceipt: purchase.mpesa_receipt || code,
            message: `Transaction code ${code} is linked to a different library resource.`,
          },
          200,
          corsHeaders
        );
      }

      if (purchase.status === 'verified') {
        const activeReader = await getPublicReaderSession(sb, request, url);
        const normalizedPhone = rawPhone ? normalizeKenyaPhone(rawPhone) : null;
        const emailMatches = isPurchaseOwnedByReader(purchase, activeReader);
        const phoneMatches = Boolean(
          normalizedPhone &&
            purchase.buyer_phone_masked &&
            maskPhone(normalizedPhone) === String(purchase.buyer_phone_masked)
        );

        if (emailMatches || phoneMatches) {
          const rawAccessToken = randomHex(24);
          await sbRestJson(sb, `public_library_purchases?id=eq.${encodeURIComponent(purchase.id)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              access_token_hash: await sha256Hex(rawAccessToken),
            }),
          });
          return jsonResp(
            {
              ok: true,
              found: true,
              unlocked: true,
              sameResource: true,
              status: 'verified',
              resourceId: purchase.resource_id,
              resourceTitle: purchase.resource_title,
              mpesaReceipt: purchase.mpesa_receipt || code,
              checkoutRequestId: purchase.checkout_request_id || '',
              accessToken: rawAccessToken,
              message: `Payment ${code} is confirmed! Full view-only access is now unlocked.`,
            },
            200,
            corsHeaders
          );
        }

        return jsonResp(
          {
            ok: true,
            found: true,
            unlocked: false,
            sameResource: true,
            needsPhoneConfirm: true,
            status: 'verified',
            resourceId: purchase.resource_id,
            resourceTitle: purchase.resource_title,
            mpesaReceipt: purchase.mpesa_receipt || code,
            message: `Payment ${code} is confirmed! Enter the M-Pesa phone number you paid from (or sign in with the email used) to unlock.`,
          },
          200,
          corsHeaders
        );
      }

      const statusMessage =
        purchase.status === 'pending_verification'
          ? `Code ${code} was found and is awaiting quick admin verification. Once approved, access will unlock immediately.`
          : purchase.status === 'rejected'
            ? purchase.review_note || `Code ${code} could not be verified. Please contact support with your M-Pesa SMS.`
            : purchase.status === 'failed'
              ? `Payment for code ${code} did not complete.`
              : `Payment for code ${code} is still pending confirmation.`;

      return jsonResp(
        {
          ok: true,
          found: true,
          unlocked: false,
          sameResource: true,
          status: purchase.status,
          resourceId: purchase.resource_id,
          resourceTitle: purchase.resource_title,
          mpesaReceipt: purchase.mpesa_receipt || code,
          checkoutRequestId: purchase.checkout_request_id || '',
          resultDesc: statusMessage,
          message: statusMessage,
        },
        200,
        corsHeaders
      );
    }

    // 5. GET /api/public-library/purchases/:checkoutRequestId/status
    const statusMatch = pathname.match(/^\/api\/public-library\/purchases\/([^/]+)\/status$/);
    if (statusMatch && method === 'GET') {
      if (!checkRateLimit(request, 'pl_status', 60, 60_000)) {
        return jsonResp({ error: 'Too many status checks. Please wait a moment.' }, 429, corsHeaders);
      }
      const checkoutRequestId = cleanStr(decodeURIComponent(statusMatch[1]), 120);
      const rows = await sbRestJson(
        sb,
        `public_library_purchases?checkout_request_id=eq.${encodeURIComponent(checkoutRequestId)}&limit=1`
      );
      const purchase = Array.isArray(rows) ? rows[0] : null;
      if (!purchase) return jsonResp({ error: 'Purchase record not found.' }, 404, corsHeaders);

      const activeReader = await getPublicReaderSession(sb, request, url);
      const providedAccessToken = cleanStr(
        url.searchParams.get('token') || request.headers.get('x-purchase-token') || '',
        128
      );
      const tokenHashMatch = Boolean(
        providedAccessToken &&
          purchase.access_token_hash &&
          timingSafeEqualBytes(
            hexToBytes(await sha256Hex(providedAccessToken)),
            hexToBytes(String(purchase.access_token_hash))
          )
      );
      const ownerMatch = isPurchaseOwnedByReader(purchase, activeReader);
      const isAuthorizedViewer = ownerMatch || tokenHashMatch;

      // Require ownership or checkout capability token when the purchase belongs to an account
      if ((purchase.reader_account_id || purchase.buyer_email) && !isAuthorizedViewer) {
        return jsonResp(
          { error: 'Sign in with the Library account used for this purchase to view its status.' },
          403,
          corsHeaders
        );
      }

      const buildStatusPayload = (status, extra = {}) => ({
        ok: true,
        status,
        unlocked: status === 'verified',
        resourceId: purchase.resource_id,
        checkoutRequestId: purchase.checkout_request_id || checkoutRequestId,
        mpesaReceipt: isAuthorizedViewer ? purchase.mpesa_receipt || extra.mpesaReceipt || '' : '',
        resultDesc: extra.resultDesc ?? purchase.daraja_result_desc ?? purchase.review_note ?? '',
        retryable: status === 'failed' || status === 'rejected',
      });

      if (purchase.status === 'verified' || purchase.status === 'failed' || purchase.status === 'rejected') {
        return jsonResp(buildStatusPayload(purchase.status), 200, corsHeaders);
      }

      if (purchase.status === 'pending_verification' || purchase.payment_method === 'sms_code') {
        return jsonResp(
          buildStatusPayload(purchase.status, {
            resultDesc:
              purchase.review_note || 'Awaiting quick verification of your M-Pesa confirmation.',
          }),
          200,
          corsHeaders
        );
      }

      const daraja = getDarajaConfig(env);
      if (!daraja.isConfigured) {
        return jsonResp(buildStatusPayload('pending'), 200, corsHeaders);
      }

      try {
        const token = await getDarajaAccessToken(daraja);
        const timestamp = formatDarajaTimestamp();
        const password = toBase64Ascii(`${daraja.shortcode}${daraja.passkey}${timestamp}`);
        const qRes = await fetchWithTimeout(
          daraja.endpoints.stkPushQueryUrl,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              BusinessShortCode: daraja.shortcode,
              Password: password,
              Timestamp: timestamp,
              CheckoutRequestID: checkoutRequestId,
            }),
          },
          12_000
        );
        const qJson = await qRes.json().catch(() => ({}));
        const qCode =
          qJson.ResultCode !== undefined && qJson.ResultCode !== null
            ? String(qJson.ResultCode).trim()
            : '';

        if (qCode === '0') {
          const verifiedAt = new Date().toISOString();
          const updatedRows = await patchPurchaseConditional(
            sb,
            `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
            {
              status: 'verified',
              verified_at: verifiedAt,
            },
            {
              daraja_result_code: 0,
              daraja_result_desc: cleanStr(String(qJson.ResultDesc || 'Confirmed via status check.'), 240),
              paid_amount_kes: roundMoney(purchase.expected_amount_kes ?? purchase.amount_kes),
              callback_verified: true,
            }
          );
          const won = Array.isArray(updatedRows) ? updatedRows[0] : null;
          if (won) {
            const resRows = await sbRestJson(
              sb,
              `public_library_resources?id=eq.${encodeURIComponent(purchase.resource_id)}&limit=1`
            ).catch(() => []);
            await creditSaleAtomically(
              sb,
              { ...purchase, ...won, status: 'verified', verified_at: verifiedAt },
              Array.isArray(resRows) ? resRows[0] : null
            );
          }
          return jsonResp(
            buildStatusPayload('verified', { resultDesc: qJson.ResultDesc || 'Payment confirmed.' }),
            200,
            corsHeaders
          );
        }

        // Only treat definitive Daraja failure codes as failed; transient errorCode responses stay pending
        if (qCode && qCode !== '0' && !qJson.errorCode) {
          const failureMsg = mapDarajaFailureMessage(qCode, qJson.ResultDesc);
          await patchPurchaseConditional(
            sb,
            `id=eq.${encodeURIComponent(purchase.id)}&status=neq.verified`,
            {
              status: 'failed',
              review_note: failureMsg,
            },
            {
              daraja_result_code: /^-?\d+$/.test(qCode) ? Number(qCode) : null,
              daraja_result_desc: failureMsg,
            }
          ).catch(() => {});
          return jsonResp(buildStatusPayload('failed', { resultDesc: failureMsg }), 200, corsHeaders);
        }

        return jsonResp(
          buildStatusPayload(purchase.status, {
            resultDesc:
              qJson.ResultDesc || 'Still waiting for your M-Pesa PIN confirmation on your phone.',
          }),
          200,
          corsHeaders
        );
      } catch {
        return jsonResp(
          buildStatusPayload(purchase.status, {
            resultDesc: 'Still waiting for M-Pesa confirmation. We will keep checking safely.',
          }),
          200,
          corsHeaders
        );
      }
    }

    // 6. Resource action routes: /viewer, /stream, /event, /checkout, /verify-sms-code
    const resourceActionMatch = pathname.match(
      /^\/api\/public-library\/resources\/([^/]+)\/(viewer|stream|event|checkout|verify-sms-code)$/
    );
    if (resourceActionMatch) {
      const idOrSlug = decodeURIComponent(resourceActionMatch[1]);
      const action = resourceActionMatch[2];
      const { row: item } = await findVisibleResourceByIdOrSlug(sb, idOrSlug);
      if (!item) return jsonResp({ error: 'Public resource not found.' }, 404, corsHeaders);

      if (action === 'event' && method === 'POST') {
        if (!checkRateLimit(request, 'pl_events', 60, 60_000)) {
          return jsonResp({ error: 'Too many requests.' }, 429, corsHeaders);
        }
        const parsed = await readJsonBody(request);
        if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
        const eventType = cleanStr(parsed.data.eventType, 30);
        if (!ALLOWED_RESOURCE_EVENTS.has(eventType)) {
          return jsonResp({ error: 'Invalid eventType.' }, 400, corsHeaders);
        }
        let viewCount = Number(item.view_count) || 0;
        let previewCount = Number(item.preview_count) || 0;
        if (eventType === 'view') {
          viewCount += 1;
          await sbRestJson(sb, `public_library_resources?id=eq.${encodeURIComponent(item.id)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ view_count: viewCount }),
          });
        } else if (eventType === 'preview') {
          previewCount += 1;
          await sbRestJson(sb, `public_library_resources?id=eq.${encodeURIComponent(item.id)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ preview_count: previewCount }),
          });
        }
        await recordEvent(sb, eventType, { category: item.category, resourceId: item.id });
        return jsonResp({ ok: true, viewCount, previewCount }, 200, corsHeaders);
      }

      if (action === 'viewer' && method === 'GET') {
        const accessToken = cleanStr(url.searchParams.get('token') || '', 128);
        const free = isFreeAccess(item.access_model, item.price_kes);
        const access = free ? { allowed: true, pubSession: '' } : await hasVerifiedPurchaseAccess(sb, item.id, accessToken, request, url);
        if (!access.allowed) {
          return jsonResp(
            { error: 'Pay inside the library (or sign in with the email you used to purchase) to unlock full view-only access.' },
            402,
            corsHeaders
          );
        }
        const qs = new URLSearchParams();
        if (accessToken) qs.set('token', accessToken);
        else if (access.pubSession) qs.set('pubSession', access.pubSession);
        const fileUrl = item.file_storage_name
          ? `/api/public-library/resources/${encodeURIComponent(item.id)}/stream${qs.toString() ? `?${qs.toString()}` : ''}`
          : '';
        return jsonResp(
          {
            ok: true,
            viewOnly: true,
            title: item.title,
            authorOrPublisher: item.author_or_publisher,
            copyrightHolder: item.copyright_holder,
            fileName: item.file_name || '',
            fileMimeType: item.file_mime_type || guessMimeType(item.file_name || item.file_storage_name || ''),
            fileUrl,
            videoEmbedUrl: extractYouTubeEmbedUrl(item.external_url || ''),
            contentText: item.full_content_text || item.preview_text || item.full_description || '',
          },
          200,
          corsHeaders
        );
      }

      if (action === 'stream' && method === 'GET') {
        const accessToken = cleanStr(url.searchParams.get('token') || '', 128);
        const free = isFreeAccess(item.access_model, item.price_kes);
        if (!free) {
          const access = await hasVerifiedPurchaseAccess(sb, item.id, accessToken, request, url);
          if (!access.allowed) {
            return jsonResp({ error: 'Verified in-app payment is required to view this resource.' }, 402, corsHeaders);
          }
        }
        const safeName = sanitizeStorageName(item.file_storage_name);
        if (!safeName) {
          return jsonResp({ error: 'File is not available for inline viewing.' }, 404, corsHeaders);
        }
        const fileRes = await sbFetch(sb, `/storage/v1/object/${STORAGE_BUCKET}/${encodeURIComponent(safeName)}`, {
          method: 'GET',
        });
        if (!fileRes.ok) {
          return jsonResp({ error: 'File is not available for inline viewing.' }, 404, corsHeaders);
        }
        const mime = item.file_mime_type || guessMimeType(item.file_name || safeName);
        return new Response(fileRes.body, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Content-Disposition': 'inline',
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'same-origin',
          },
        });
      }

      if (action === 'checkout' && method === 'POST') {
        if (!checkRateLimit(request, 'pl_checkout', 15, 60_000)) {
          return jsonResp({ error: 'Too many payment attempts. Please wait a minute.', retryable: true }, 429, corsHeaders);
        }
        if (isFreeAccess(item.access_model, item.price_kes)) {
          return jsonResp({ error: 'This resource is free and does not require payment.' }, 400, corsHeaders);
        }
        const parsed = await readJsonBody(request);
        if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
        const phone = normalizeKenyaPhone(cleanStr(parsed.data.phone, 24));
        if (!phone) {
          return jsonResp({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' }, 400, corsHeaders);
        }

        // If the client sent a Public Library session token, reject expired/invalid tokens instead of creating orphaned guest orders
        const rawReaderHeader = cleanStr(request.headers.get('x-public-lib-token') || '', 160);
        const activeReader = rawReaderHeader ? await getPublicReaderSession(sb, request, url) : null;
        if (rawReaderHeader && !activeReader) {
          return jsonResp(
            {
              ok: false,
              code: 'reader_session_expired',
              error: 'Your Library session has expired. Please sign in again to keep this purchase on your account.',
            },
            401,
            corsHeaders
          );
        }

        const buyerEmail = activeReader?.account.email || normalizeEmail(parsed.data.buyerEmail) || null;
        const phoneMasked = maskPhone(phone);
        const idempotencyKey = sanitizeIdempotencyKey(
          request.headers.get('Idempotency-Key') || parsed.data.idempotencyKey || ''
        );

        // Prevent duplicate purchases for already-owned resources by signed-in readers
        if (activeReader) {
          const ownedAccess = await hasVerifiedPurchaseAccess(sb, item.id, '', request, url);
          if (ownedAccess.allowed) {
            return jsonResp(
              {
                ok: true,
                alreadyOwned: true,
                status: 'verified',
                message: 'You already own this resource. Opening your view-only copy.',
              },
              200,
              corsHeaders
            );
          }
        }

        const daraja = getDarajaConfig(env);
        if (!daraja.isConfigured) {
          return jsonResp(
            {
              ok: false,
              code: 'daraja_not_configured',
              retryable: true,
              error:
                'M-Pesa STK Push is temporarily unavailable because payment credentials are not configured on the server. No money was charged. Please try again later or use Paybill/Till SMS code verification.',
              missing: daraja.missing,
            },
            503,
            corsHeaders
          );
        }

        // Idempotency key deduplication (network retries / double-clicks)
        if (idempotencyKey) {
          try {
            const existingByKey = await sbRestJson(
              sb,
              `public_library_purchases?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&limit=1`
            );
            const hit = Array.isArray(existingByKey) ? existingByKey[0] : null;
            if (hit) {
              if (hit.resource_id !== item.id) {
                return jsonResp(
                  { error: 'Idempotency key was already used for a different resource.' },
                  409,
                  corsHeaders
                );
              }
              return jsonResp(
                {
                  ok: true,
                  reused: true,
                  purchaseId: hit.id,
                  checkoutRequestId: hit.checkout_request_id || '',
                  status: hit.status,
                  amountKes: Number(hit.amount_kes) || Math.max(1, Math.ceil(Number(item.price_kes))),
                  message:
                    hit.status === 'verified'
                      ? 'This payment is already confirmed.'
                      : 'An M-Pesa prompt for this order is already in progress. Check your phone.',
                },
                200,
                corsHeaders
              );
            }
          } catch (err) {
            if (!isMissingColumnError(err)) throw err;
          }
        }

        // Guard against duplicate STK prompts for same resource + phone within 90 seconds
        const recentRows = await sbRestJson(
          sb,
          `public_library_purchases?resource_id=eq.${encodeURIComponent(item.id)}&buyer_phone_masked=eq.${encodeURIComponent(phoneMasked)}&status=eq.pending&order=created_at.desc&limit=1`
        ).catch(() => []);
        const recentPending = Array.isArray(recentRows) ? recentRows[0] : null;
        if (
          recentPending &&
          recentPending.checkout_request_id &&
          Date.now() - Date.parse(recentPending.created_at || '') < 90_000
        ) {
          return jsonResp(
            {
              ok: true,
              reused: true,
              purchaseId: recentPending.id,
              checkoutRequestId: recentPending.checkout_request_id,
              status: 'pending',
              amountKes: Number(recentPending.amount_kes) || Math.max(1, Math.ceil(Number(item.price_kes))),
              message:
                'An M-Pesa prompt was already sent to this phone moments ago. Check your phone or wait a minute before retrying.',
            },
            200,
            corsHeaders
          );
        }

        // Authoritative backend price from database — ignore any client-supplied amount
        const taxConfig = await fetchTaxConfig(sb, env);
        const amount = Math.max(1, Math.ceil(Number(item.price_kes)));
        const split = computeTaxSplit(amount, taxConfig.taxPercent);
        const rawCallbackBase = daraja.callbackUrl || `${url.origin}/api/public-library/mpesa/callback`;
        const callbackUrl = buildDarajaCallbackUrl(rawCallbackBase, daraja.callbackSecret);

        let token;
        try {
          token = await getDarajaAccessToken(daraja);
        } catch {
          return jsonResp(
            {
              ok: false,
              code: 'daraja_auth_failed',
              retryable: true,
              error: 'Could not reach Safaricom M-Pesa right now. No money was charged. Please retry in a moment.',
            },
            502,
            corsHeaders
          );
        }

        const timestamp = formatDarajaTimestamp();
        const password = toBase64Ascii(`${daraja.shortcode}${daraja.passkey}${timestamp}`);
        const stkRes = await fetchWithTimeout(
          daraja.endpoints.stkPushUrl,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              BusinessShortCode: daraja.shortcode,
              Password: password,
              Timestamp: timestamp,
              TransactionType: daraja.transactionType,
              Amount: amount,
              PartyA: phone,
              PartyB: daraja.partyB || daraja.shortcode,
              PhoneNumber: phone,
              CallBackURL: callbackUrl,
              AccountReference: `LIB-${String(item.id).slice(-8)}`.slice(0, 12),
              TransactionDesc: 'Public Library View Access',
            }),
          },
          18_000
        ).catch(() => null);

        if (!stkRes) {
          return jsonResp(
            {
              ok: false,
              code: 'daraja_timeout',
              retryable: true,
              error: 'Safaricom M-Pesa timed out before sending the prompt. No order was marked paid. Please try again.',
            },
            504,
            corsHeaders
          );
        }

        const stkJson = await stkRes.json().catch(() => ({}));
        if (!stkRes.ok || String(stkJson.ResponseCode) !== '0' || !stkJson.CheckoutRequestID) {
          return jsonResp(
            {
              ok: false,
              code: 'daraja_rejected',
              retryable: true,
              error:
                stkJson.errorMessage ||
                stkJson.CustomerMessage ||
                'M-Pesa STK Push could not be initiated. Please verify the phone number and try again.',
            },
            502,
            corsHeaders
          );
        }

        const rawAccessToken = randomHex(24);
        const purchaseId = crypto.randomUUID();
        const basePurchase = {
          id: purchaseId,
          resource_id: item.id,
          resource_title: item.title,
          seller_user_id: item.seller_user_id,
          buyer_email: buyerEmail,
          buyer_phone_masked: phoneMasked,
          amount_kes: split.grossAmountKes,
          tax_percent: split.taxPercent,
          tax_amount_kes: split.taxAmountKes,
          net_seller_amount_kes: split.netSellerAmountKes,
          currency: 'KES',
          payment_method: 'stk_push',
          mpesa_receipt: '',
          checkout_request_id: String(stkJson.CheckoutRequestID),
          access_token_hash: await sha256Hex(rawAccessToken),
          status: 'pending',
        };
        const extraPurchase = {
          reader_account_id: activeReader?.account.id || null,
          idempotency_key: idempotencyKey || null,
          merchant_request_id: cleanStr(String(stkJson.MerchantRequestID || ''), 120),
          expected_amount_kes: split.grossAmountKes,
          daraja_result_desc: cleanStr(String(stkJson.CustomerMessage || 'STK Push initiated.'), 240),
        };
        await insertPurchaseSafe(sb, basePurchase, extraPurchase);

        return jsonResp(
          {
            ok: true,
            purchaseId,
            checkoutRequestId: String(stkJson.CheckoutRequestID),
            merchantRequestId: cleanStr(String(stkJson.MerchantRequestID || ''), 120),
            accessToken: rawAccessToken,
            status: 'pending',
            amountKes: split.grossAmountKes,
            taxPercent: split.taxPercent,
            message: stkJson.CustomerMessage || 'Check your phone to enter your M-Pesa PIN.',
          },
          200,
          corsHeaders
        );
      }

      if (action === 'verify-sms-code' && method === 'POST') {
        if (!checkRateLimit(request, 'pl_checkout', 20, 60_000)) {
          return jsonResp({ error: 'Too many submissions. Please wait a minute.' }, 429, corsHeaders);
        }
        if (isFreeAccess(item.access_model, item.price_kes)) {
          return jsonResp({ error: 'This resource is free and does not require payment.' }, 400, corsHeaders);
        }
        const parsed = await readJsonBody(request);
        if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
        const rawCodeInput = cleanStr(parsed.data.mpesaCode, 400) || cleanStr(parsed.data.smsText, 600);
        const code = extractMpesaCode(rawCodeInput);
        if (!code) {
          return jsonResp(
            { error: 'Enter a valid 10-character M-Pesa confirmation code (e.g. TJG8X2K9LM) or paste your full M-Pesa SMS message.' },
            400,
            corsHeaders
          );
        }
        const phone = normalizeKenyaPhone(cleanStr(parsed.data.phone, 24));
        if (!phone) {
          return jsonResp(
            { error: 'Enter the Kenyan M-Pesa phone number used for payment (e.g. 0712345678).' },
            400,
            corsHeaders
          );
        }
        const activeReader = await getPublicReaderSession(sb, request, url);
        const buyerEmail = activeReader?.account.email || normalizeEmail(parsed.data.buyerEmail) || null;
        const phoneMasked = maskPhone(phone);

        const existingRows = await sbRestJson(
          sb,
          `public_library_purchases?mpesa_receipt=ilike.${encodeURIComponent(code)}&limit=1`
        );
        const existingWithCode = Array.isArray(existingRows) ? existingRows[0] : null;
        if (existingWithCode && existingWithCode.status === 'verified') {
          if (existingWithCode.resource_id !== item.id) {
            return jsonResp({ error: 'This M-Pesa confirmation code has already been used for another resource.' }, 409, corsHeaders);
          }
          // Enforce ownership check so another reader cannot hijack a verified payment by guessing the receipt code
          const ownerMatch = isPurchaseOwnedByReader(existingWithCode, activeReader);
          const phoneMatch = Boolean(
            existingWithCode.buyer_phone_masked &&
              phoneMasked === String(existingWithCode.buyer_phone_masked)
          );
          if (!ownerMatch && !phoneMatch) {
            return jsonResp(
              {
                error:
                  'This M-Pesa code is already linked to another buyer. Sign in with the email used during purchase or use the phone number you paid from.',
              },
              403,
              corsHeaders
            );
          }
          const rawAccessToken = randomHex(24);
          await sbRestJson(sb, `public_library_purchases?id=eq.${encodeURIComponent(existingWithCode.id)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              access_token_hash: await sha256Hex(rawAccessToken),
              ...(buyerEmail && !existingWithCode.buyer_email ? { buyer_email: buyerEmail } : {}),
            }),
          });
          return jsonResp(
            {
              ok: true,
              status: 'verified',
              mpesaReceipt: code,
              purchaseId: existingWithCode.id,
              accessToken: rawAccessToken,
              message: 'M-Pesa payment confirmed! Full view-only access is now unlocked.',
            },
            200,
            corsHeaders
          );
        }
        if (existingWithCode && existingWithCode.status === 'pending_verification' && existingWithCode.resource_id === item.id) {
          return jsonResp(
            {
              ok: true,
              status: 'pending_verification',
              mpesaReceipt: code,
              purchaseId: existingWithCode.id,
              message: 'This confirmation code is already submitted and awaiting quick admin verification. Once approved, access will unlock automatically.',
            },
            200,
            corsHeaders
          );
        }
        if (existingWithCode && existingWithCode.resource_id !== item.id) {
          return jsonResp({ error: 'This M-Pesa confirmation code was already submitted for a different resource.' }, 409, corsHeaders);
        }

        const taxConfig = await fetchTaxConfig(sb, env);
        const amount = Math.max(1, Math.ceil(Number(item.price_kes)));
        const split = computeTaxSplit(amount, taxConfig.taxPercent);
        const rawAccessToken = randomHex(24);
        const purchaseId = crypto.randomUUID();
        await sbRestJson(sb, 'public_library_purchases', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            id: purchaseId,
            resource_id: item.id,
            resource_title: item.title,
            seller_user_id: item.seller_user_id,
            buyer_email: buyerEmail,
            buyer_phone_masked: maskPhone(phone),
            amount_kes: split.grossAmountKes,
            tax_percent: split.taxPercent,
            tax_amount_kes: split.taxAmountKes,
            net_seller_amount_kes: split.netSellerAmountKes,
            currency: 'KES',
            payment_method: 'sms_code',
            mpesa_receipt: code,
            sms_excerpt: cleanStr(rawCodeInput, 260),
            checkout_request_id: `SMS-${code}`,
            access_token_hash: await sha256Hex(rawAccessToken),
            status: 'pending_verification',
          }),
        });
        return jsonResp(
          {
            ok: true,
            status: 'pending_verification',
            purchaseId,
            checkoutRequestId: `SMS-${code}`,
            mpesaReceipt: code,
            accessToken: rawAccessToken,
            message: `Code ${code} submitted for quick verification.${
              buyerEmail
                ? ` We linked it to ${buyerEmail} so it unlocks in your Public Library account once verified.`
                : ' Keep this tab open and tap Check Status, or sign in with email to save your purchase.'
            }`,
          },
          202,
          corsHeaders
        );
      }
    }

    // 7. GET /api/public-library/resources/:idOrSlug (detail + related + slug redirect)
    const detailMatch = pathname.match(/^\/api\/public-library\/resources\/([^/]+)$/);
    if (detailMatch && method === 'GET') {
      const key = decodeURIComponent(detailMatch[1]);
      const { row: item, redirectedFromSlug } = await findVisibleResourceByIdOrSlug(sb, key);
      if (!item) return jsonResp({ error: 'Public resource not found.' }, 404, corsHeaders);

      const allPublished = await sbRestJson(
        sb,
        `public_library_resources?is_published=eq.true&id=neq.${encodeURIComponent(item.id)}&limit=100`
      );
      const related = (Array.isArray(allPublished) ? allPublished : [])
        .filter(
          (r) =>
            isVisibleRow(r) &&
            (r.category === item.category ||
              (r.grade_level && r.grade_level === item.grade_level) ||
              (r.learning_area && r.learning_area === item.learning_area))
        )
        .sort(
          (a, b) =>
            Number(b.category === item.category) - Number(a.category === item.category) ||
            Number(b.grade_level === item.grade_level) - Number(a.grade_level === item.grade_level) ||
            (Number(b.view_count) || 0) - (Number(a.view_count) || 0)
        )
        .slice(0, 4)
        .map(mapResourceToCatalogItem);

      const mapped = mapResourceToCatalogItem(item);
      const isCourse =
        mapped.productType === 'online_course' ||
        mapped.category === 'online_courses' ||
        mapped.category === 'teacher_courses' ||
        mapped.category === 'learner_courses';
      const canonicalPath = isCourse
        ? `/library/course/${encodeURIComponent(mapped.slug || mapped.id)}`
        : `/library/resource/${encodeURIComponent(mapped.slug || mapped.id)}`;

      return jsonResp(
        {
          ok: true,
          viewOnly: true,
          canonicalPath,
          ...(redirectedFromSlug ? { redirectedFromSlug } : {}),
          resource: mapped,
          related,
        },
        200,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // Authenticated Mwalimu Hub routes below (Supabase JWT verified server-side)
    // -------------------------------------------------------------------------
    if (pathname === '/api/seller-wallet/me' && method === 'GET') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role === 'student') {
        return jsonResp({ error: 'Seller Wallets are only available to teachers and school administrators.' }, 403, corsHeaders);
      }
      const uid = encodeURIComponent(auth.user.userId);
      const [walletRows, taxConfig, myRes, mySales, myPayouts] = await Promise.all([
        sbRestJson(sb, `public_library_seller_wallets?user_id=eq.${uid}&limit=1`),
        fetchTaxConfig(sb, env),
        sbRestJson(sb, `public_library_resources?seller_user_id=eq.${uid}&order=created_at.desc`),
        sbRestJson(sb, `public_library_sales_ledger?seller_user_id=eq.${uid}&order=created_at.desc&limit=100`),
        sbRestJson(sb, `public_library_payout_requests?seller_user_id=eq.${uid}&order=requested_at.desc&limit=50`),
      ]);
      return jsonResp(
        {
          ok: true,
          wallet: mapWallet(Array.isArray(walletRows) ? walletRows[0] : null),
          taxPercent: taxConfig.taxPercent,
          resources: (Array.isArray(myRes) ? myRes : []).map(mapResourceToCatalogItem),
          sales: (Array.isArray(mySales) ? mySales : []).map(mapSale),
          payouts: (Array.isArray(myPayouts) ? myPayouts : []).map(mapPayout),
        },
        200,
        corsHeaders
      );
    }

    if (pathname === '/api/seller-wallet/apply' && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role === 'student') {
        return jsonResp({ error: 'Only teachers and administrators inside Mwalimu Hub can apply for a Seller Wallet.' }, 403, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const displayName = cleanStr(parsed.data.displayName, 120);
      const phone = normalizeKenyaPhone(cleanStr(parsed.data.phone, 24));
      const bio = cleanStr(parsed.data.bio, 400);
      if (!displayName) return jsonResp({ error: 'Enter your educator / publisher display name.' }, 400, corsHeaders);
      if (!phone) return jsonResp({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' }, 400, corsHeaders);

      const uid = encodeURIComponent(auth.user.userId);
      const existingRows = await sbRestJson(sb, `public_library_seller_wallets?user_id=eq.${uid}&limit=1`);
      const existing = Array.isArray(existingRows) ? existingRows[0] : null;
      const now = new Date().toISOString();

      if (existing) {
        const patch = {
          display_name: displayName,
          phone_masked: maskPhone(phone),
          bio,
          ...(existing.status === 'rejected'
            ? {
                status: auth.user.isPlatformAdmin ? 'approved' : 'pending',
                applied_at: now,
                review_note: '',
              }
            : {}),
        };
        const updated = await sbRestJson(sb, `public_library_seller_wallets?user_id=eq.${uid}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        });
        return jsonResp({ ok: true, wallet: mapWallet(Array.isArray(updated) ? updated[0] : { ...existing, ...patch }) }, 200, corsHeaders);
      }

      const row = {
        user_id: auth.user.userId,
        display_name: displayName,
        school_id: auth.user.schoolId,
        phone_masked: maskPhone(phone),
        bio,
        status: auth.user.isPlatformAdmin ? 'approved' : 'pending',
        balance_kes: 0,
        gross_earnings_kes: 0,
        tax_withheld_kes: 0,
        net_earnings_kes: 0,
        total_sales_count: 0,
        applied_at: now,
        reviewed_at: auth.user.isPlatformAdmin ? now : null,
        reviewed_by: auth.user.isPlatformAdmin ? auth.user.userId : null,
        review_note: auth.user.isPlatformAdmin ? 'Auto-approved platform administrator.' : '',
      };
      const created = await sbRestJson(sb, 'public_library_seller_wallets', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      return jsonResp({ ok: true, wallet: mapWallet(Array.isArray(created) ? created[0] : row) }, 201, corsHeaders);
    }

    if (pathname === '/api/seller-wallet/withdraw' && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const amountKes = roundMoney(parsed.data.amountKes);
      const phone = normalizeKenyaPhone(cleanStr(parsed.data.phone, 24));
      if (!phone) return jsonResp({ error: 'Enter a valid Kenyan M-Pesa number for payout.' }, 400, corsHeaders);
      if (!Number.isFinite(amountKes) || amountKes < 50) {
        return jsonResp({ error: 'Minimum payout request is KSh 50.' }, 400, corsHeaders);
      }

      const payoutId = `pay_${Date.now()}_${randomHex(3)}`;
      const masked = maskPhone(phone);
      const rpcRows = await sbRestJson(sb, 'rpc/request_seller_payout_atomic', {
        method: 'POST',
        body: JSON.stringify({
          p_payout_id: payoutId,
          p_seller_user_id: auth.user.userId,
          p_amount_kes: amountKes,
          p_phone_masked: masked,
        }),
      });
      const result = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      if (!result || !result.ok) {
        const msg = result?.error_message || 'Could not process payout request.';
        return jsonResp({ error: msg }, msg.includes('approved') ? 403 : 400, corsHeaders);
      }
      const [walletRows, payoutRows] = await Promise.all([
        sbRestJson(sb, `public_library_seller_wallets?user_id=eq.${encodeURIComponent(auth.user.userId)}&limit=1`),
        sbRestJson(sb, `public_library_payout_requests?id=eq.${encodeURIComponent(payoutId)}&limit=1`),
      ]);
      return jsonResp(
        {
          ok: true,
          payout: mapPayout(Array.isArray(payoutRows) ? payoutRows[0] : { id: payoutId, seller_user_id: auth.user.userId, seller_name: result.seller_name, amount_kes: amountKes, phone_masked: masked, status: 'pending', requested_at: new Date().toISOString() }),
          wallet: mapWallet(Array.isArray(walletRows) ? walletRows[0] : null),
        },
        201,
        corsHeaders
      );
    }

    if (pathname === '/api/seller-wallet/admin/overview' && method === 'GET') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
        return jsonResp({ error: 'Administrator access required.' }, 403, corsHeaders);
      }
      let platformPayoutsMigrationRequired = false;
      const [taxConfig, walletsRaw, salesRaw, payoutsRaw, platformPayoutsRaw] = await Promise.all([
        fetchTaxConfig(sb, env),
        sbRestJson(sb, 'public_library_seller_wallets?order=applied_at.desc'),
        sbRestJson(sb, 'public_library_sales_ledger?order=created_at.desc&limit=200'),
        sbRestJson(sb, 'public_library_payout_requests?order=requested_at.desc&limit=100'),
        auth.user.isPlatformAdmin
          ? sbRestJson(sb, 'public_library_platform_payouts?order=requested_at.desc&limit=50').catch(() => {
              platformPayoutsMigrationRequired = true;
              return [];
            })
          : Promise.resolve([]),
      ]);
      const allWallets = (Array.isArray(walletsRaw) ? walletsRaw : []).map(mapWallet);
      const visibleWallets = auth.user.isPlatformAdmin
        ? allWallets
        : allWallets.filter((w) => w.schoolId === auth.user.schoolId);
      const allowedIds = new Set(visibleWallets.map((w) => w.userId));
      const allSales = (Array.isArray(salesRaw) ? salesRaw : []).map(mapSale);
      const visibleSales = auth.user.isPlatformAdmin
        ? allSales
        : allSales.filter((s) => !s.sellerUserId || allowedIds.has(s.sellerUserId));
      const allPayouts = (Array.isArray(payoutsRaw) ? payoutsRaw : []).map(mapPayout);
      const visiblePayouts = auth.user.isPlatformAdmin
        ? allPayouts
        : allPayouts.filter((p) => allowedIds.has(p.sellerUserId));

      const platformPayouts = (Array.isArray(platformPayoutsRaw) ? platformPayoutsRaw : []).map(mapPlatformPayout);
      const platformEarnedKes = roundMoney(allSales.reduce((s, x) => s + x.taxAmountKes, 0));
      const platformWithdrawnKes = roundMoney(
        platformPayouts
          .filter((p) => p.status === 'pending' || p.status === 'paid')
          .reduce((s, p) => s + p.amountKes, 0)
      );
      const platformAvailableProfitKes = auth.user.isPlatformAdmin
        ? roundMoney(Math.max(0, platformEarnedKes - platformWithdrawnKes))
        : 0;

      return jsonResp(
        {
          ok: true,
          isPlatformAdmin: auth.user.isPlatformAdmin,
          platformPayoutsMigrationRequired,
          taxConfig,
          totals: {
            totalSellers: visibleWallets.length,
            approvedSellers: visibleWallets.filter((w) => w.status === 'approved').length,
            pendingApplications: visibleWallets.filter((w) => w.status === 'pending').length,
            totalSellerBalanceKes: roundMoney(visibleWallets.reduce((s, w) => s + w.balanceKes, 0)),
            grossSalesKes: roundMoney(visibleSales.reduce((s, x) => s + x.grossAmountKes, 0)),
            totalTaxWithheldKes: roundMoney(visibleSales.reduce((s, x) => s + x.taxAmountKes, 0)),
            netCreditedSellersKes: roundMoney(visibleSales.reduce((s, x) => s + x.netSellerAmountKes, 0)),
            totalSalesCount: visibleSales.length,
            pendingPayoutsKes: roundMoney(
              visiblePayouts.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amountKes, 0)
            ),
            platformWithdrawnKes: auth.user.isPlatformAdmin ? platformWithdrawnKes : 0,
            platformAvailableProfitKes,
          },
          wallets: visibleWallets,
          salesLedger: visibleSales,
          payoutRequests: visiblePayouts,
          platformPayouts: auth.user.isPlatformAdmin ? platformPayouts : [],
        },
        200,
        corsHeaders
      );
    }

    if (pathname === '/api/seller-wallet/admin/platform-withdraw' && method === 'POST') {
      if (!checkRateLimit(request, 'pl_platform_withdraw', 10, 60_000)) {
        return jsonResp({ error: 'Too many withdrawal requests. Please wait a minute.' }, 429, corsHeaders);
      }
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin) {
        return jsonResp(
          { error: 'Only the platform administrator can withdraw platform profit earnings.' },
          403,
          corsHeaders
        );
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const amountKes = roundMoney(Number(parsed.data.amountKes));
      if (!Number.isFinite(amountKes) || amountKes < 50) {
        return jsonResp({ error: 'Minimum platform profit withdrawal is KSh 50.' }, 400, corsHeaders);
      }
      const phone = normalizeKenyaPhone(cleanStr(parsed.data.phone, 24));
      if (!phone) {
        return jsonResp({ error: 'Enter a valid Kenyan M-Pesa number (e.g. 0712345678).' }, 400, corsHeaders);
      }
      const note = cleanStr(parsed.data.note, 200) || 'Platform profit withdrawal to M-Pesa';
      const payoutId = `platpay_${Date.now()}_${randomHex(3)}`;

      let rpcRows = [];
      try {
        rpcRows = await sbRestJson(sb, 'rpc/request_platform_profit_payout_atomic', {
          method: 'POST',
          body: JSON.stringify({
            p_payout_id: payoutId,
            p_admin_user_id: auth.user.userId,
            p_admin_name: auth.user.name || 'Platform Administrator',
            p_amount_kes: amountKes,
            p_phone_masked: maskPhone(phone),
            p_note: note,
          }),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/request_platform_profit_payout_atomic|public_library_platform_payouts/i.test(msg)) {
          return jsonResp(
            {
              error: 'Platform profit withdrawals migration has not been applied yet. Run supabase/migrations/20261227_platform_profit_withdrawals.sql in Supabase SQL Editor.',
            },
            503,
            corsHeaders
          );
        }
        throw err;
      }

      const result = Array.isArray(rpcRows) ? rpcRows[0] : null;
      if (!result || !result.ok) {
        return jsonResp(
          { error: result?.error_message || 'Could not process platform profit withdrawal.' },
          400,
          corsHeaders
        );
      }

      const payoutRows = await sbRestJson(
        sb,
        `public_library_platform_payouts?id=eq.${encodeURIComponent(result.payout_id)}&limit=1`
      ).catch(() => []);
      const payout = mapPlatformPayout(
        Array.isArray(payoutRows) && payoutRows[0]
          ? payoutRows[0]
          : {
              id: result.payout_id,
              admin_user_id: auth.user.userId,
              admin_name: auth.user.name || 'Platform Administrator',
              amount_kes: amountKes,
              phone_masked: maskPhone(phone),
              status: 'pending',
              mpesa_receipt: '',
              note,
              requested_at: new Date().toISOString(),
            }
      );

      return jsonResp(
        {
          ok: true,
          payout,
          b2cDispatched: false,
          totals: {
            earnedKes: Number(result.earned_kes) || 0,
            withdrawnKes: Number(result.withdrawn_kes) || 0,
            availableProfitKes: Number(result.available_kes) || 0,
          },
          message: `Withdrawal request of KSh ${amountKes.toLocaleString('en-KE')} to ${maskPhone(phone)} recorded (pending manual M-Pesa B2C disbursement).`,
        },
        201,
        corsHeaders
      );
    }

    const reviewSellerMatch = pathname.match(/^\/api\/seller-wallet\/admin\/applications\/([^/]+)\/review$/);
    if (reviewSellerMatch && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
        return jsonResp({ error: 'Administrator access required.' }, 403, corsHeaders);
      }
      const targetUserId = cleanStr(decodeURIComponent(reviewSellerMatch[1]), 120);
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const decision = cleanStr(parsed.data.status, 20);
      if (decision !== 'approved' && decision !== 'rejected') {
        return jsonResp({ error: 'Status must be approved or rejected.' }, 400, corsHeaders);
      }
      const existingRows = await sbRestJson(
        sb,
        `public_library_seller_wallets?user_id=eq.${encodeURIComponent(targetUserId)}&limit=1`
      );
      const wallet = Array.isArray(existingRows) ? existingRows[0] : null;
      if (!wallet) return jsonResp({ error: 'Seller wallet application not found.' }, 404, corsHeaders);
      if (!auth.user.isPlatformAdmin && wallet.school_id !== auth.user.schoolId) {
        return jsonResp({ error: 'Cannot review seller applications from another school.' }, 403, corsHeaders);
      }
      const patch = {
        status: decision,
        reviewed_at: new Date().toISOString(),
        reviewed_by: auth.user.userId,
        review_note: cleanStr(parsed.data.note, 280),
      };
      const updated = await sbRestJson(
        sb,
        `public_library_seller_wallets?user_id=eq.${encodeURIComponent(targetUserId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        }
      );
      return jsonResp({ ok: true, wallet: mapWallet(Array.isArray(updated) ? updated[0] : { ...wallet, ...patch }) }, 200, corsHeaders);
    }

    if (pathname === '/api/seller-wallet/admin/tax-config' && method === 'PUT') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
        return jsonResp({ error: 'Administrator access required.' }, 403, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const pct = roundMoney(parsed.data.taxPercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
        return jsonResp({ error: 'Tax percentage must be between 0% and 50%.' }, 400, corsHeaders);
      }
      const now = new Date().toISOString();
      await sbRestJson(sb, 'public_library_config?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          key: 'tax_config',
          value: { taxPercent: pct },
          updated_at: now,
          updated_by: auth.user.userId,
        }),
      });
      return jsonResp({ ok: true, taxConfig: { taxPercent: pct, updatedAt: now, updatedBy: auth.user.userId } }, 200, corsHeaders);
    }

    // Teacher publish to Public Library
    if (pathname === '/api/public-library/teacher/publish' && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role === 'student') {
        return jsonResp({ error: 'Only teachers and administrators can publish to the Public Library.' }, 403, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const body = parsed.data;
      const title = cleanStr(body.title, 180);
      if (!title) return jsonResp({ error: 'Resource title is required.' }, 400, corsHeaders);

      const pricingMode = cleanStr(body.pricingMode, 20).toLowerCase() === 'paid' ? 'paid' : 'free';
      const priceKes = pricingMode === 'paid' ? roundMoney(body.priceKes) : 0;
      if (pricingMode === 'paid' && (!Number.isFinite(priceKes) || priceKes < 10)) {
        return jsonResp({ error: 'Set a valid premium price (at least KSh 10) for paid resources.' }, 400, corsHeaders);
      }

      const [walletRows, taxConfig] = await Promise.all([
        sbRestJson(sb, `public_library_seller_wallets?user_id=eq.${encodeURIComponent(auth.user.userId)}&limit=1`),
        fetchTaxConfig(sb, env),
      ]);
      const wallet = Array.isArray(walletRows) ? walletRows[0] : null;
      if (priceKes > 0 && (!wallet || wallet.status !== 'approved')) {
        return jsonResp(
          {
            error: 'An approved Seller Wallet is required to publish a paid resource. Apply in My Wallet → Seller Wallet first, or publish it as Free.',
            code: 'seller_wallet_required',
          },
          403,
          corsHeaders
        );
      }

      const categoryRaw = cleanStr(body.category, 40);
      const category = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'teacher_resources';
      const externalUrl = cleanStr(body.externalUrl, 500);
      if (externalUrl && !isSafeExternalUrl(externalUrl)) {
        return jsonResp({ error: 'Only valid http:// or https:// links are allowed.' }, 400, corsHeaders);
      }

      let uploadedFile = null;
      if (typeof body.fileBase64 === 'string' && body.fileBase64.trim()) {
        const up = await uploadToStorage(sb, body.fileBase64, cleanStr(body.fileName, 140) || 'resource.pdf');
        if ('error' in up) return jsonResp({ error: up.error }, 400, corsHeaders);
        uploadedFile = up;
      }

      const sourceSchoolDocPath = cleanStr(body.sourceSchoolDocPath, 160);
      const sellerDisplayName = cleanStr(body.sellerName, 120) || wallet?.display_name || auth.user.name || 'Mwalimu Hub Educator';
      const fullContentText = cleanStr(body.fullContentText, 40000);
      const previewText = cleanStr(body.previewText, 4000) || fullContentText.slice(0, 600);
      const now = new Date().toISOString();

      let existing = null;
      if (sourceSchoolDocPath) {
        const rows = await sbRestJson(
          sb,
          `public_library_resources?source_school_doc_path=eq.${encodeURIComponent(sourceSchoolDocPath)}&seller_user_id=eq.${encodeURIComponent(auth.user.userId)}&limit=1`
        );
        existing = Array.isArray(rows) ? rows[0] : null;
      }

      if (existing) {
        const patch = {
          title,
          short_description: cleanStr(body.shortDescription, 320),
          full_description: cleanStr(body.fullDescription, 4000) || cleanStr(body.shortDescription, 320),
          category,
          audience: resolveAudience({ category }),
          grade_level: cleanStr(body.gradeLevel, 60) || 'All Grades',
          learning_area: cleanStr(body.learningArea, 80) || 'General',
          format: cleanStr(body.format, 40) || 'PDF',
          author_or_publisher: sellerDisplayName,
          seller_name: sellerDisplayName,
          access_model: priceKes > 0 ? 'paid_read' : 'free',
          price_kes: priceKes,
          is_downloadable: false,
          preview_text: previewText,
          ...(fullContentText ? { full_content_text: fullContentText } : {}),
          ...(externalUrl ? { external_url: externalUrl } : {}),
          ...(uploadedFile
            ? {
                file_storage_name: uploadedFile.storageName,
                file_name: uploadedFile.fileName,
                file_mime_type: uploadedFile.mimeType,
              }
            : {}),
          is_published: true,
          updated_at: now,
        };
        const updated = await sbRestJson(
          sb,
          `public_library_resources?id=eq.${encodeURIComponent(existing.id)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(patch),
          }
        );
        return jsonResp(
          { ok: true, resource: mapResourceToCatalogItem(Array.isArray(updated) ? updated[0] : { ...existing, ...patch }), taxPercent: taxConfig.taxPercent },
          200,
          corsHeaders
        );
      }

      const id = crypto.randomUUID();
      const slug = await ensureUniqueSlug(sb, cleanStr(body.slug, 100) || title);
      const row = {
        id,
        slug,
        previous_slugs: [],
        source_school_doc_path: sourceSchoolDocPath || null,
        seller_user_id: auth.user.userId,
        seller_school_id: auth.user.schoolId,
        seller_name: sellerDisplayName,
        title,
        short_description: cleanStr(body.shortDescription, 320),
        full_description: cleanStr(body.fullDescription, 4000) || cleanStr(body.shortDescription, 320),
        category,
        audience: resolveAudience({ category }),
        grade_level: cleanStr(body.gradeLevel, 60) || 'All Grades',
        learning_area: cleanStr(body.learningArea, 80) || 'General',
        format: cleanStr(body.format, 40) || 'PDF',
        author_or_publisher: sellerDisplayName,
        copyright_holder: sellerDisplayName,
        license_type: priceKes > 0 ? 'View-Only License (Paid)' : 'View-Only Open Access',
        license_notes: 'Protected view-only access inside Mwalimu Hub Public Library. Downloading and redistribution are disabled.',
        access_model: priceKes > 0 ? 'paid_read' : 'free',
        price_kes: priceKes,
        is_downloadable: false,
        preview_text: previewText,
        full_content_text: fullContentText,
        file_storage_name: uploadedFile?.storageName || '',
        file_name: uploadedFile?.fileName || '',
        file_mime_type: uploadedFile?.mimeType || '',
        external_url: externalUrl,
        thumbnail_url: '',
        is_published: true,
        is_featured: false,
        verification_status: 'unverified',
        published_at: now,
        created_at: now,
        updated_at: now,
      };
      const created = await sbRestJson(sb, 'public_library_resources', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      return jsonResp(
        { ok: true, resource: mapResourceToCatalogItem(Array.isArray(created) ? created[0] : row), taxPercent: taxConfig.taxPercent },
        201,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // Admin Public Library endpoints (strictly admin / platform admin)
    // -------------------------------------------------------------------------
    if (pathname === '/api/admin/public-library/resources' && method === 'GET') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
        return jsonResp({ error: 'Administrator access required.' }, 403, corsHeaders);
      }
      const [taxConfig, resourcesRaw, purchasesRaw, salesRaw] = await Promise.all([
        fetchTaxConfig(sb, env),
        sbRestJson(sb, 'public_library_resources?order=created_at.desc&limit=500'),
        sbRestJson(sb, 'public_library_purchases?order=created_at.desc&limit=100'),
        sbRestJson(sb, 'public_library_sales_ledger?select=tax_amount_kes'),
      ]);
      const resList = Array.isArray(resourcesRaw) ? resourcesRaw : [];
      const purchList = Array.isArray(purchasesRaw) ? purchasesRaw : [];
      const salesList = Array.isArray(salesRaw) ? salesRaw : [];

      return jsonResp(
        {
          ok: true,
          taxPercent: taxConfig.taxPercent,
          resources: resList.map(mapResourceToCatalogItem),
          purchases: purchList.map(mapPurchase),
          stats: {
            totalResources: resList.length,
            publishedResources: resList.filter(isVisibleRow).length,
            verifiedResources: resList.filter((r) => r.verification_status === 'verified').length,
            pendingVerification: resList.filter((r) => r.verification_status === 'pending').length,
            sponsoredResources: resList.filter((r) => r.is_sponsored || (r.ad_type && r.ad_type !== 'none')).length,
            featuredResources: resList.filter((r) => r.is_featured).length,
            totalViews: resList.reduce((s, r) => s + (Number(r.view_count) || 0), 0),
            totalDownloads: 0,
            verifiedSalesKes: roundMoney(
              purchList.filter((p) => p.status === 'verified').reduce((s, p) => s + (Number(p.amount_kes) || 0), 0)
            ),
            totalTaxWithheldKes: roundMoney(
              salesList.reduce((s, x) => s + (Number(x.tax_amount_kes) || 0), 0)
            ),
            verifiedSalesCount: purchList.filter((p) => p.status === 'verified').length,
          },
        },
        200,
        corsHeaders
      );
    }

    if (pathname === '/api/admin/public-library/resources' && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
        return jsonResp({ error: 'Authorised administrator access required.' }, 403, corsHeaders);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const body = parsed.data;
      const title = cleanStr(body.title, 180);
      if (!title) return jsonResp({ error: 'Resource title is required.' }, 400, corsHeaders);

      const categoryRaw = cleanStr(body.category, 40);
      const category = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'learner_revision';
      const audienceRaw = cleanStr(body.audience, 20);
      const audience = VALID_AUDIENCES.has(audienceRaw) ? audienceRaw : resolveAudience({ category });
      const verRaw = cleanStr(body.verificationStatus, 20);
      const verificationStatus = VALID_VERIFICATION_STATUSES.has(verRaw) ? verRaw : 'unverified';
      const adRaw = cleanStr(body.adType, 20);
      const adType = VALID_AD_TYPES.has(adRaw) ? adRaw : body.isSponsored ? 'sponsored' : 'none';
      const kicdApprovalRef = cleanStr(body.kicdApprovalRef, 120);
      const kicdApproved = Boolean(body.kicdApproved && kicdApprovalRef);
      const accessRaw = cleanStr(body.accessModel, 30);
      const accessModel = VALID_ACCESS_MODELS.has(accessRaw) ? accessRaw : 'free';
      const priceKes =
        accessModel === 'free' || accessModel === 'open_external'
          ? 0
          : Math.max(0, roundMoney(body.priceKes));
      const externalUrl = cleanStr(body.externalUrl, 500);
      const thumbnailUrl = cleanStr(body.thumbnailUrl, 500);
      if (!isSafeExternalUrl(externalUrl) || !isSafeExternalUrl(thumbnailUrl)) {
        return jsonResp({ error: 'Only http:// and https:// URLs are allowed.' }, 400, corsHeaders);
      }

      let fileStorageName = '';
      let fileName = cleanStr(body.fileName, 140);
      let fileMimeType = '';
      if (typeof body.fileBase64 === 'string' && body.fileBase64.trim()) {
        const up = await uploadToStorage(sb, body.fileBase64, fileName || 'resource.pdf');
        if ('error' in up) return jsonResp({ error: up.error }, 400, corsHeaders);
        fileStorageName = up.storageName;
        fileName = up.fileName;
        fileMimeType = up.mimeType;
      }

      const now = new Date().toISOString();
      const isPublished = Boolean(body.isPublished);
      const isCourse =
        category === 'online_courses' || category === 'teacher_courses' || category === 'learner_courses';
      const id = crypto.randomUUID();
      const slug = await ensureUniqueSlug(sb, cleanStr(body.slug, 100) || title);
      const row = {
        id,
        slug,
        previous_slugs: [],
        seller_user_id: auth.user.userId,
        seller_school_id: auth.user.schoolId,
        seller_name: cleanStr(body.authorOrPublisher, 120) || 'Hart Technologies',
        title,
        short_description: cleanStr(body.shortDescription, 320),
        full_description: cleanStr(body.fullDescription, 4000),
        category,
        audience,
        grade_level: cleanStr(body.gradeLevel, 60) || 'All Grades',
        learning_area: cleanStr(body.learningArea, 80) || 'General',
        term: cleanStr(body.term, 30),
        academic_year: cleanStr(body.academicYear, 12),
        contents_summary: cleanStr(body.contentsSummary, 2000),
        learning_outcomes: cleanStr(body.learningOutcomes, 2000),
        product_type: VALID_PRODUCT_TYPES.has(body.productType)
          ? body.productType
          : isCourse
            ? 'online_course'
            : 'digital_read',
        format: cleanStr(body.format, 40) || 'PDF',
        author_or_publisher: cleanStr(body.authorOrPublisher, 120) || 'Hart Technologies',
        copyright_holder: cleanStr(body.copyrightHolder, 120) || 'Hart Technologies',
        license_type: cleanStr(body.licenseType, 80) || 'View-Only License',
        license_notes: cleanStr(body.licenseNotes, 400),
        access_model: priceKes > 0 ? 'paid_read' : 'free',
        price_kes: priceKes,
        is_downloadable: false,
        preview_text: cleanStr(body.previewText, 4000),
        full_content_text: cleanStr(body.fullContentText, 40000),
        file_storage_name: fileStorageName,
        file_name: fileName,
        file_mime_type: fileMimeType,
        external_url: externalUrl,
        thumbnail_url: thumbnailUrl,
        is_published: isPublished,
        is_featured: Boolean(body.isFeatured),
        verification_status: verificationStatus,
        verified_at: verificationStatus === 'verified' ? now : null,
        kicd_approved: kicdApproved,
        kicd_approval_ref: kicdApprovalRef,
        is_sponsored: adType !== 'none',
        ad_type: adType,
        sponsor_label: adType !== 'none' ? cleanStr(body.sponsorLabel, 60) : '',
        published_at: isPublished ? now : null,
        created_at: now,
        updated_at: now,
      };
      const created = await sbRestJson(sb, 'public_library_resources', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      return jsonResp({ ok: true, resource: mapResourceToCatalogItem(Array.isArray(created) ? created[0] : row) }, 201, corsHeaders);
    }

    const adminResMatch = pathname.match(/^\/api\/admin\/public-library\/resources\/([^/]+)$/);
    if (adminResMatch && (method === 'PUT' || method === 'DELETE')) {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
        return jsonResp({ error: 'Authorised administrator access required.' }, 403, corsHeaders);
      }
      const id = cleanStr(decodeURIComponent(adminResMatch[1]), 100);
      if (!isSafeRecordId(id)) return jsonResp({ error: 'Resource not found.' }, 404, corsHeaders);
      const rows = await sbRestJson(sb, `public_library_resources?id=eq.${encodeURIComponent(id)}&limit=1`).catch(() => []);
      const item = Array.isArray(rows) ? rows[0] : null;
      if (!item) return jsonResp({ error: 'Resource not found.' }, 404, corsHeaders);

      if (method === 'DELETE') {
        if (item.file_storage_name) await deleteFromStorage(sb, item.file_storage_name);
        await sbRestJson(sb, `public_library_resources?id=eq.${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        });
        return jsonResp({ ok: true }, 200, corsHeaders);
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const body = parsed.data;
      const patch = { is_downloadable: false, updated_at: new Date().toISOString() };

      if (typeof body.title === 'string' && body.title.trim()) patch.title = cleanStr(body.title, 180);
      if (typeof body.slug === 'string' && body.slug.trim()) {
        const nextSlug = await ensureUniqueSlug(sb, cleanStr(body.slug, 100), item.id);
        if (nextSlug !== item.slug) {
          const prev = Array.isArray(item.previous_slugs) ? [...item.previous_slugs] : [];
          if (item.slug && !prev.includes(item.slug.toLowerCase())) prev.unshift(item.slug.toLowerCase());
          patch.previous_slugs = prev.slice(0, 20);
          patch.slug = nextSlug;
        }
      }
      if (typeof body.shortDescription === 'string') patch.short_description = cleanStr(body.shortDescription, 320);
      if (typeof body.fullDescription === 'string') patch.full_description = cleanStr(body.fullDescription, 4000);
      if (typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)) patch.category = body.category;
      if (typeof body.audience === 'string' && VALID_AUDIENCES.has(body.audience)) patch.audience = body.audience;
      if (typeof body.verificationStatus === 'string' && VALID_VERIFICATION_STATUSES.has(body.verificationStatus)) {
        patch.verification_status = body.verificationStatus;
        patch.verified_at = body.verificationStatus === 'verified' ? item.verified_at || new Date().toISOString() : null;
      }
      if (typeof body.kicdApprovalRef === 'string') patch.kicd_approval_ref = cleanStr(body.kicdApprovalRef, 120);
      if (typeof body.kicdApproved === 'boolean') {
        const ref = patch.kicd_approval_ref ?? item.kicd_approval_ref ?? '';
        patch.kicd_approved = Boolean(body.kicdApproved && String(ref).trim());
      }
      if (typeof body.adType === 'string' && VALID_AD_TYPES.has(body.adType)) {
        patch.ad_type = body.adType;
        patch.is_sponsored = body.adType !== 'none';
      } else if (typeof body.isSponsored === 'boolean') {
        patch.is_sponsored = body.isSponsored;
        patch.ad_type = body.isSponsored ? (item.ad_type && item.ad_type !== 'none' ? item.ad_type : 'sponsored') : 'none';
      }
      if (typeof body.sponsorLabel === 'string') patch.sponsor_label = cleanStr(body.sponsorLabel, 60);
      if (typeof body.gradeLevel === 'string') patch.grade_level = cleanStr(body.gradeLevel, 60) || 'All Grades';
      if (typeof body.learningArea === 'string') patch.learning_area = cleanStr(body.learningArea, 80) || 'General';
      if (typeof body.term === 'string') patch.term = cleanStr(body.term, 30);
      if (typeof body.academicYear === 'string') patch.academic_year = cleanStr(body.academicYear, 12);
      if (typeof body.contentsSummary === 'string') patch.contents_summary = cleanStr(body.contentsSummary, 2000);
      if (typeof body.learningOutcomes === 'string') patch.learning_outcomes = cleanStr(body.learningOutcomes, 2000);
      if (typeof body.productType === 'string' && VALID_PRODUCT_TYPES.has(body.productType)) patch.product_type = body.productType;
      if (typeof body.format === 'string') patch.format = cleanStr(body.format, 40) || 'PDF';
      if (typeof body.authorOrPublisher === 'string') patch.author_or_publisher = cleanStr(body.authorOrPublisher, 120);
      if (typeof body.copyrightHolder === 'string') patch.copyright_holder = cleanStr(body.copyrightHolder, 120);
      if (typeof body.licenseType === 'string') patch.license_type = cleanStr(body.licenseType, 80);
      if (typeof body.licenseNotes === 'string') patch.license_notes = cleanStr(body.licenseNotes, 400);
      if (typeof body.priceKes === 'number' || typeof body.priceKes === 'string') {
        const nextPrice = Math.max(0, roundMoney(body.priceKes));
        patch.price_kes = nextPrice;
        patch.access_model = nextPrice > 0 ? 'paid_read' : 'free';
      }
      if (typeof body.previewText === 'string') patch.preview_text = cleanStr(body.previewText, 4000);
      if (typeof body.fullContentText === 'string') patch.full_content_text = cleanStr(body.fullContentText, 40000);
      if (typeof body.externalUrl === 'string' && isSafeExternalUrl(body.externalUrl)) patch.external_url = cleanStr(body.externalUrl, 500);
      if (typeof body.thumbnailUrl === 'string' && isSafeExternalUrl(body.thumbnailUrl)) patch.thumbnail_url = cleanStr(body.thumbnailUrl, 500);
      if (typeof body.isFeatured === 'boolean') patch.is_featured = body.isFeatured;
      if (typeof body.isPublished === 'boolean') {
        patch.is_published = body.isPublished;
        if (body.isPublished && !item.published_at) patch.published_at = new Date().toISOString();
      }
      const updated = await sbRestJson(sb, `public_library_resources?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      });
      return jsonResp({ ok: true, resource: mapResourceToCatalogItem(Array.isArray(updated) ? updated[0] : { ...item, ...patch }) }, 200, corsHeaders);
    }

    if (pathname === '/api/admin/public-library/purchases/search' && method === 'GET') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
        return jsonResp({ error: 'Authorised administrator access required.' }, 403, corsHeaders);
      }
      const rawQ = cleanStr(url.searchParams.get('q') || '', 80);
      // Strictly allow safe characters before constructing PostgREST filter
      const safeQ = rawQ.replace(/[^a-zA-Z0-9@._\-+\s]/g, '').trim();
      const extracted = extractMpesaCode(safeQ);
      let queryPath = 'public_library_purchases?order=created_at.desc&limit=40';
      if (safeQ) {
        const pattern = `*${safeQ}*`;
        const parts = [
          `mpesa_receipt.ilike.${pattern}`,
          `checkout_request_id.ilike.${pattern}`,
          `id.ilike.${pattern}`,
          `buyer_phone_masked.ilike.${pattern}`,
          `buyer_email.ilike.${pattern}`,
          `resource_title.ilike.${pattern}`,
        ];
        if (extracted && extracted !== safeQ.toUpperCase()) {
          parts.push(`mpesa_receipt.ilike.*${extracted}*`);
        }
        queryPath = `public_library_purchases?or=(${encodeURIComponent(parts.join(','))})&order=created_at.desc&limit=50`;
      }
      const rows = await sbRestJson(sb, queryPath);
      const purchases = (Array.isArray(rows) ? rows : []).map(mapPurchase);
      return jsonResp({ ok: true, purchases }, 200, corsHeaders);
    }

    if (pathname === '/api/admin/public-library/sms-verifications' && method === 'GET') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
        return jsonResp({ error: 'Authorised administrator access required.' }, 403, corsHeaders);
      }
      const rows = await sbRestJson(
        sb,
        'public_library_purchases?or=(payment_method.eq.sms_code,status.eq.pending_verification)&order=created_at.desc&limit=150'
      );
      return jsonResp({ ok: true, verifications: (Array.isArray(rows) ? rows : []).map(mapPurchase) }, 200, corsHeaders);
    }

    const smsReviewMatch = pathname.match(/^\/api\/admin\/public-library\/sms-verifications\/([^/]+)\/review$/);
    if (smsReviewMatch && method === 'POST') {
      const auth = await verifySchoolUserSession(sb, request);
      if (!auth.ok) return jsonResp({ error: auth.message }, auth.status, corsHeaders);
      if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
        return jsonResp({ error: 'Authorised administrator access required.' }, 403, corsHeaders);
      }
      const purchaseId = cleanStr(decodeURIComponent(smsReviewMatch[1]), 120);
      if (!isSafeRecordId(purchaseId)) return jsonResp({ error: 'Verification record not found.' }, 404, corsHeaders);
      const parsed = await readJsonBody(request);
      if (!parsed.ok) return jsonResp({ error: parsed.error }, parsed.status, corsHeaders);
      const decision = cleanStr(parsed.data.decision, 20).toLowerCase();
      const note = cleanStr(parsed.data.note, 240);
      if (decision !== 'approve' && decision !== 'reject') {
        return jsonResp({ error: 'Decision must be approve or reject.' }, 400, corsHeaders);
      }

      const rows = await sbRestJson(
        sb,
        `public_library_purchases?id=eq.${encodeURIComponent(purchaseId)}&limit=1`
      );
      const purchase = Array.isArray(rows) ? rows[0] : null;
      if (!purchase) return jsonResp({ error: 'Verification record not found.' }, 404, corsHeaders);

      const patch =
        decision === 'approve'
          ? { status: 'verified', verified_at: new Date().toISOString(), review_note: note || 'Verified by administrator.' }
          : { status: 'rejected', review_note: note || 'Confirmation code could not be matched to a received payment.' };

      const updated = await sbRestJson(sb, `public_library_purchases?id=eq.${encodeURIComponent(purchaseId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      });
      const updatedPurchase = Array.isArray(updated) ? updated[0] : { ...purchase, ...patch };
      if (decision === 'approve') {
        const resRows = await sbRestJson(
          sb,
          `public_library_resources?id=eq.${encodeURIComponent(purchase.resource_id)}&limit=1`
        ).catch(() => []);
        await creditSaleAtomically(sb, updatedPurchase, Array.isArray(resRows) ? resRows[0] : null);
      }
      return jsonResp({ ok: true, purchase: mapPurchase(updatedPurchase) }, 200, corsHeaders);
    }

    return jsonResp({ error: 'Public Library endpoint not found.', path: pathname }, 404, corsHeaders);
  } catch (err) {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 502;
    return jsonResp(
      {
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : 'Public Library backend error.', sb.serviceRoleKey),
      },
      status,
      corsHeaders
    );
  }
}
