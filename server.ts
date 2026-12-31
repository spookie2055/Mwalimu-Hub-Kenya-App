import 'dotenv/config';
import {
  DEFAULT_GEMINI_MODEL,
  diagnoseGeminiError,
  extractInteractionText,
  getSharedGeminiClient,
  resolveGeminiKey,
} from './server/geminiClient.ts';
import { registerEmailImapRoutes } from './server/emailImap.ts';
import { registerReferralRoutes } from './server/referralsRoutes.ts';
import { processQualifyingPurchaseEvent } from './server/referrals.ts';
import { registerWafulaAssistantRoutes } from './server/wafulaAssistant.ts';
import { registerWafulaPlatformRoutes } from './server/wafulaApi.ts';
import { describeOpenAiEndpointHosts, getConfiguredProviderSummary } from './server/wafulaProviders.ts';
import compression from 'compression';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import nodemailer from 'nodemailer';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  formatDarajaTimestamp,
  getDarajaConfig,
  parseDarajaJson,
} from './server/daraja.ts';
import {
  approveSmsProviderForProduction,
  buildFinancialControlCentreSummary,
  buildSmsBillingReports,
  checkIdempotencyReservation,
  checkSystemSmsRateLimit,
  createSmsReservation,
  getActiveSmsProvider,
  getPricingCatalogue,
  getServicePricing,
  getSmsProviderByKey,
  listSmsExemptCategories,
  listSmsProvidersSanitized,
  loadMonetisationStore,
  recordBillableSmsEvent,
  recordCallbackIfNew,
  recordCompletedServiceCharge,
  recordExemptSystemSmsEvent,
  recordFailedSmsEvent,
  recordOperatingExpense,
  recordSmsProviderTransaction,
  recordWalletDepositLiability,
  resolveTrustedSmsCategory,
  updateSmsExemptCategory,
  updateSmsProviderHealth,
  updateSmsRecordDeliveryStatus,
  updateSmsReservationStatus,
  upsertPricingConfig,
  upsertSmsProviderConfig,
  withWalletLock,
} from './server/monetisation.ts';
import {
  beepGetBalance,
  beepTestConnection,
  detectKenyanNetwork,
  dispatchSmsViaProvider,
  estimateSmsSegmentsDetail,
  generateSmsIdempotencyKey,
  getBeepAfricaEnvConfig,
  getTexinConfig,
  normalizePhoneE164,
  selectCheapestEligibleProvider,
  texinCheckStatus,
  texinCheckTopupStatus,
  texinGetBalance,
  texinGetSenderIds,
  texinInitiateTopup,
  texinTestConnection,
  toTexinRecipient,
} from './server/smsProviders.ts';
import {
  SYSTEM_EXEMPT_CATEGORY_KEYS,
  calculateServiceChargeBreakdown,
  resolveProviderTariffKes,
  roundMoney,
  type SmsSystemExemptCategoryKey,
  type TexinConnectionTestStep,
} from './src/lib/monetisation.ts';
import {
  PUBLIC_SEO_PAGES,
  buildAiCatalogManifest,
  buildArdManifest,
  buildBreadcrumbJsonLd,
  buildCanonicalUrl,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  isPrivateNoindexPath,
  resolveEffectiveMeta,
  type ExtraSitemapUrl,
  type SeoOverrides,
} from './src/lib/seoConfig.ts';
import {
  buildCategoryFaqJsonLd,
  buildMarketplaceAudienceBreadcrumbJsonLd,
  buildMarketplaceAudienceStatus,
  buildMarketplaceBreadcrumbJsonLd,
  buildMarketplaceCategoryStatus,
  buildProductCanonicalUrl,
  buildProductJsonLd,
  buildProductPath,
  buildProductSeoDescription,
  buildProductSeoTitle,
  getCategoriesForAudience,
  getMarketplaceAudienceBySlug,
  getMarketplaceCategoryById,
  getMarketplaceCategoryBySlug,
  isMarketplaceCourse,
} from './src/lib/marketplaceSeo.ts';
import {
  getMarketplaceEventSummary,
  getPublishedMarketplaceCatalogForSeo,
  resolvePublishedResourceBySlugOrRedirect,
} from './server/publicLibrary.ts';
import {
  findPublishedGuideBySlug,
  getPublishedGuidesForSeo,
  registerGuidesRoutes,
} from './server/guides.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_PUBLIC_SUPABASE_ANON_KEY =
  'sb_publishable_wPNzyPsy41gHX7gWYylYjQ_KmPXef2I';
const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://ljibrxmcxmnlpxvcwoxv.supabase.co'
).replace(/\/+$/, '');
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  DEFAULT_PUBLIC_SUPABASE_ANON_KEY;

function resolveAnonKey(req: Request): string {
  const envKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (envKey) return envKey;
  const headerVal = req.headers['x-supabase-apikey'];
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().slice(0, 512);
  return SUPABASE_ANON_KEY;
}

interface GenerateNotesBody {
  mode?: unknown;
  grade?: unknown;
  subj?: unknown;
  subjName?: unknown;
  book?: unknown;
  strand?: unknown;
  details?: unknown;
}

function cleanInput(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

interface VerifiedStaffSession {
  userId: string;
  role: 'teacher' | 'admin';
  schoolId: string;
  isPlatformAdmin: boolean;
  name: string;
  username: string;
  email?: string;
  token: string;
  anonKey: string;
}

function extractPreferredSchoolId(req: Request): string {
  const headerRaw = req.headers['x-school-id'];
  const headerVal = Array.isArray(headerRaw) ? headerRaw[0] : headerRaw;
  const queryVal = typeof req.query.schoolId === 'string' ? req.query.schoolId : '';
  const bodyObj =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  const bodyVal = typeof bodyObj?.schoolId === 'string' ? bodyObj.schoolId : '';
  const candidate = (typeof headerVal === 'string' ? headerVal : '') || queryVal || bodyVal;
  const trimmed = candidate.trim().slice(0, 80);
  return /^[A-Za-z0-9_-]{3,80}$/.test(trimmed) ? trimmed : '';
}

async function verifyTeacherToken(
  token: string,
  anonKey = SUPABASE_ANON_KEY,
  preferredSchoolId?: string
): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  session?: VerifiedStaffSession;
}> {
  if (!token || token.split('.').length !== 3) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }

  const effectiveAnonKey = anonKey || SUPABASE_ANON_KEY;
  if (!effectiveAnonKey) {
    return { ok: false, status: 503, message: 'Supabase authentication key is missing on the server.' };
  }

  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: effectiveAnonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) {
      return { ok: false, status: 401, message: 'Session expired. Please sign in again.' };
    }
    const userJson = (await userRes.json()) as { id?: string; email?: string };
    if (!userJson?.id) {
      return { ok: false, status: 401, message: 'Invalid user session.' };
    }

    const profileRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userJson.id)}&select=id,role,school_id,name,username`,
      {
        headers: {
          apikey: effectiveAnonKey,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!profileRes.ok) {
      return { ok: false, status: 403, message: 'Could not verify your staff profile.' };
    }

    const profiles = (await profileRes.json()) as Array<{
      id?: string;
      role?: string;
      school_id?: string | null;
      name?: string | null;
      username?: string | null;
    }>;
    const prof = profiles?.[0];
    if (!prof || (prof.role !== 'teacher' && prof.role !== 'admin')) {
      return {
        ok: false,
        status: 403,
        message: 'Only teachers and administrators can perform this action.',
      };
    }

    const isPlatformAdmin = prof.role === 'admin' && !prof.school_id;
    const resolvedSchoolId = prof.school_id
      ? String(prof.school_id)
      : isPlatformAdmin && preferredSchoolId
        ? preferredSchoolId.trim()
        : '';

    if (!resolvedSchoolId) {
      return {
        ok: false,
        status: 400,
        message: 'Select an active school before using school tools.',
      };
    }

    return {
      ok: true,
      status: 200,
      session: {
        userId: userJson.id,
        role: prof.role,
        schoolId: resolvedSchoolId,
        isPlatformAdmin,
        name: prof.name || prof.username || 'Staff',
        username: prof.username || '',
        email: typeof userJson.email === 'string' ? userJson.email : undefined,
        token,
        anonKey: effectiveAnonKey,
      },
    };
  } catch {
    return { ok: false, status: 503, message: 'Could not verify session with authentication service.' };
  }
}

function getBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

interface VerifiedAnyUser {
  userId: string;
  role: 'student' | 'teacher' | 'admin';
  schoolId: string | null;
  isPlatformAdmin: boolean;
  name: string;
  username: string;
  trole: string;
  email?: string;
}

async function verifyAnyUserToken(
  token: string,
  anonKey = SUPABASE_ANON_KEY
): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  user?: VerifiedAnyUser;
}> {
  if (!token || token.split('.').length !== 3) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }
  const effectiveAnonKey = anonKey || SUPABASE_ANON_KEY;
  if (!effectiveAnonKey) {
    return { ok: false, status: 503, message: 'Supabase authentication key is missing on the server.' };
  }
  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: effectiveAnonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) {
      return { ok: false, status: 401, message: 'Session expired. Please sign in again.' };
    }
    const userJson = (await userRes.json()) as { id?: string; email?: string };
    if (!userJson?.id) {
      return { ok: false, status: 401, message: 'Invalid user session.' };
    }

    const profileRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userJson.id)}&select=id,role,school_id,name,username,trole`,
      {
        headers: {
          apikey: effectiveAnonKey,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!profileRes.ok) {
      return { ok: false, status: 403, message: 'Could not verify your profile.' };
    }
    const rows = (await profileRes.json()) as Array<{
      id?: string;
      role?: string;
      school_id?: string | null;
      name?: string | null;
      username?: string | null;
      trole?: string | null;
    }>;
    const prof = rows?.[0];
    if (!prof || (prof.role !== 'student' && prof.role !== 'teacher' && prof.role !== 'admin')) {
      return { ok: false, status: 403, message: 'Account profile not found.' };
    }
    const schoolId = prof.school_id ? String(prof.school_id) : null;
    return {
      ok: true,
      status: 200,
      user: {
        userId: userJson.id,
        role: prof.role,
        schoolId,
        isPlatformAdmin: prof.role === 'admin' && !schoolId,
        name: prof.name || prof.username || 'User',
        username: prof.username || '',
        trole: String(prof.trole ?? ''),
        email: typeof userJson.email === 'string' ? userJson.email : undefined,
      },
    };
  } catch {
    return { ok: false, status: 503, message: 'Could not verify session.' };
  }
}

const DATA_DIR = path.resolve(__dirname, '.data');

function readJsonStore<T>(filename: string, fallback: T): T {
  try {
    const file = path.join(DATA_DIR, filename);
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStore<T>(filename: string, data: T): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, filename);
  const tmp = `${file}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

interface PlatformReleaseApprovalState {
  githubRepo: string;
  customApkUrl: string;
  approvedVersion: string;
  approvedTag: string;
  approvedApkUrl: string;
  approvedNotes: string;
  approvedBy: string;
  approvedById: string;
  approvedAt: number | null;
  requireAdminApproval: boolean;
}

interface SupportReply {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  isPlatformAdmin: boolean;
  message: string;
  ts: number;
}

interface SupportTicketRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderRole: string;
  senderEmail?: string;
  category: string;
  priority: 'normal' | 'high' | 'urgent';
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: number;
  updatedAt: number;
  replies: SupportReply[];
}

interface PortalLearnerScoreCell {
  code: string;
  mark: number | null;
  absent: boolean;
  level: string | null;
  points: number | null;
  category: 'EE' | 'ME' | 'AE' | 'BE' | null;
}

interface PortalLearnerEntry {
  name: string;
  adm: string;
  assessmentNo: string;
  upi?: string;
  photoUrl?: string | null;
  grade: string;
  position: number | null;
  cohortSize: number;
  totalPoints: number;
  maxPoints: number;
  meanMark: number | null;
  meanLevel: string | null;
  scores: PortalLearnerScoreCell[];
}

interface PortalSyncedExamRecord {
  key: string;
  schoolId: string;
  schoolName: string;
  schoolMotto: string;
  schoolContacts: string;
  schoolBadge: string | null;
  examId: string;
  slug?: string;
  examTitle: string;
  term: string;
  dateLabel: string;
  levelsOnly: boolean;
  showPosition: boolean;
  showRemarks: boolean;
  publishedBy: string;
  publishedDateLabel: string;
  syncedAt: number;
  learners: PortalLearnerEntry[];
}

function getSmsUnitCostKes(): number {
  const raw = Number(process.env.SMS_UNIT_COST_KES);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 1;
}

function getAfricasTalkingConfig(): { username: string; apiKey: string; senderId: string } {
  const username = (process.env.AT_USERNAME || process.env.AFRICASTALKING_USERNAME || '').trim();
  const apiKey = (process.env.AT_API_KEY || process.env.AFRICASTALKING_API_KEY || '').trim();
  const senderId = (process.env.AT_SENDER_ID || process.env.AFRICASTALKING_SENDER_ID || '').trim();
  return { username, apiKey, senderId };
}

function normalizeServerPhone(raw: unknown): string | null {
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

function toMpesa254Phone(raw: unknown): string | null {
  const e164 = normalizeServerPhone(raw);
  if (!e164) return null;
  const digits = e164.replace(/^\+/, '');
  return /^254[17]\d{8}$/.test(digits) ? digits : null;
}

function estimateSmsSegmentsServer(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const hasUnicode = /[^\u0020-\u007E\n\r]/.test(trimmed);
  if (hasUnicode) {
    return trimmed.length <= 70 ? 1 : Math.ceil(trimmed.length / 67);
  }
  return trimmed.length <= 160 ? 1 : Math.ceil(trimmed.length / 153);
}

function resolveAppOrigin(req: Request): string {
  for (const explicitEnv of [process.env.APP_CANONICAL_URL, process.env.PUBLIC_APP_URL]) {
    const explicit = explicitEnv?.trim().replace(/\/+$/, '');
    if (explicit && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(explicit)) {
      return explicit;
    }
  }

  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const host = String(hostHeader).split(',')[0]?.trim().replace(/[^a-zA-Z0-9.:-]/g, '') || '';
  const hostnameOnly = host.split(':')[0]?.toLowerCase() || '';
  if (host && hostnameOnly && !isPrivateOrLoopbackHostServer(hostnameOnly)) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const protoRaw =
      typeof protoHeader === 'string' ? protoHeader.split(',')[0]?.trim().toLowerCase() : '';
    const proto = protoRaw === 'http' || protoRaw === 'https' ? protoRaw : 'https';
    return `${proto}://${host}`;
  }

  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(configured)) {
    return configured;
  }

  const fallbackHost = host || `localhost:${PORT}`;
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.split(',')[0]?.trim() === 'https'
      ? 'https'
      : req.protocol === 'https'
      ? 'https'
      : 'http';
  return `${proto}://${fallbackHost}`;
}

function supabaseHeaders(
  tokenOrServiceKey: string,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Record<string, string> {
  const apiKey = isService ? tokenOrServiceKey : anonKey || SUPABASE_ANON_KEY;
  return {
    apikey: apiKey,
    Authorization: `Bearer ${tokenOrServiceKey}`,
    'Content-Type': 'application/json',
  };
}

async function readSchoolDoc(
  schoolId: string,
  docPath: string,
  tokenOrServiceKey: string,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Promise<Record<string, unknown> | null> {
  const url = `${SUPABASE_URL}/rest/v1/docs?school=eq.${encodeURIComponent(schoolId)}&path=eq.${encodeURIComponent(docPath)}&select=body&limit=1`;
  const res = await fetch(url, {
    headers: supabaseHeaders(tokenOrServiceKey, anonKey, isService),
  });
  if (!res.ok) {
    throw new Error(`Could not read document ${docPath} (${res.status}).`);
  }
  const rows = (await res.json()) as Array<{ body?: Record<string, unknown> }>;
  return rows[0]?.body ?? null;
}

async function upsertSchoolDoc(
  schoolId: string,
  docPath: string,
  coll: string,
  body: Record<string, unknown>,
  tokenOrServiceKey: string,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Promise<Record<string, unknown>> {
  const existing = await readSchoolDoc(schoolId, docPath, tokenOrServiceKey, anonKey, isService);
  const merged = { ...(existing ?? {}), ...body };
  const url = `${SUPABASE_URL}/rest/v1/docs?on_conflict=school,path`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...supabaseHeaders(tokenOrServiceKey, anonKey, isService),
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({
      school: schoolId,
      path: docPath,
      coll,
      body: merged,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `Could not save document ${docPath} (${res.status}).`);
  }
  const rows = (await res.json()) as Array<{ body?: Record<string, unknown> }>;
  return rows[0]?.body ?? merged;
}

async function listSchoolCollDocs(
  schoolId: string,
  coll: string,
  tokenOrServiceKey: string,
  limit = 60,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Promise<Array<{ path: string; body: Record<string, unknown> }>> {
  const url = `${SUPABASE_URL}/rest/v1/docs?school=eq.${encodeURIComponent(schoolId)}&coll=eq.${encodeURIComponent(coll)}&select=path,body&limit=${limit}`;
  const res = await fetch(url, {
    headers: supabaseHeaders(tokenOrServiceKey, anonKey, isService),
  });
  if (!res.ok) {
    throw new Error(`Could not list collection ${coll} (${res.status}).`);
  }
  return (await res.json()) as Array<{ path: string; body: Record<string, unknown> }>;
}

async function getWalletBalanceKes(
  schoolId: string,
  tokenOrServiceKey: string,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Promise<number> {
  const doc = await readSchoolDoc(schoolId, 'sms_wallet/main', tokenOrServiceKey, anonKey, isService);
  const raw = Number(doc?.balanceKes ?? 0);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
}

async function adjustWalletBalanceKes(
  schoolId: string,
  deltaKes: number,
  tokenOrServiceKey: string,
  anonKey = SUPABASE_ANON_KEY,
  isService = false
): Promise<number> {
  const current = await getWalletBalanceKes(schoolId, tokenOrServiceKey, anonKey, isService);
  const next = Math.max(0, Math.round((current + deltaKes) * 100) / 100);
  await upsertSchoolDoc(
    schoolId,
    'sms_wallet/main',
    'sms_wallet',
    {
      balanceKes: next,
      currency: 'KES',
      updatedAt: Date.now(),
    },
    tokenOrServiceKey,
    anonKey,
    isService
  );
  return next;
}

async function fetchDarajaAccessToken(): Promise<string> {
  const cfg = getDarajaConfig();
  if (!cfg.consumerKey || !cfg.consumerSecret) {
    throw new Error('M-Pesa Daraja consumer key/secret are not configured.');
  }
  const auth = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
  const res = await fetch(cfg.endpoints.oauthTokenUrl, {
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: 'application/json',
      'User-Agent': 'MwalimuHub-Mpesa/1.0',
    },
  });
  const { data, errorText } = await parseDarajaJson(res);
  const accessToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
  if (!res.ok || !accessToken) {
    const errCode = typeof data.errorCode === 'string' ? data.errorCode.trim() : '';
    const detail = errorText || 'Could not authenticate with Safaricom M-Pesa.';
    throw new Error(
      `Safaricom Daraja OAuth failed (${cfg.environment}, HTTP ${res.status}${errCode ? ` · ${errCode}` : ''}): ${detail}`
    );
  }
  return accessToken;
}

function resolveDarajaCallbackUrl(req: Request, configuredCallbackUrl: string): string {
  if (configuredCallbackUrl) return configuredCallbackUrl;
  let origin = resolveAppOrigin(req);
  if (!origin.startsWith('https://')) {
    const fallbackHttps = [
      process.env.APP_CANONICAL_URL,
      process.env.PUBLIC_APP_URL,
      process.env.APP_URL,
    ].find((u) => typeof u === 'string' && u.trim().startsWith('https://'));
    if (fallbackHttps) {
      origin = fallbackHttps.trim().replace(/\/+$/, '');
    }
  }
  return `${origin}/api/wallet/mpesa/callback`;
}

async function persistWalletTxDocResilient(
  schoolId: string,
  txPath: string,
  body: Record<string, unknown>,
  token: string,
  anonKey: string
): Promise<void> {
  try {
    await upsertSchoolDoc(schoolId, txPath, 'sms_tx', body, token, anonKey);
  } catch (err) {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!serviceKey) throw err;
    await upsertSchoolDoc(schoolId, txPath, 'sms_tx', body, serviceKey, anonKey, true);
  }
}

function newTxId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getServerPackageVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

const CURRENT_APP_VERSION = getServerPackageVersion();
const SERVER_BUILD_ID = (() => {
  try {
    const pkgStat = fs.statSync(path.resolve(__dirname, 'package.json'));
    const srvStat = fs.statSync(path.resolve(__dirname, 'server.ts'));
    const stamp = Math.max(pkgStat.mtimeMs, srvStat.mtimeMs);
    return `${CURRENT_APP_VERSION}-${Math.floor(stamp).toString(36)}`;
  } catch {
    return `${CURRENT_APP_VERSION}-${Date.now().toString(36)}`;
  }
})();

function normalizeGithubRepoSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      if (parsed.hostname.toLowerCase().includes('github.com')) {
        cleaned = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
      }
    } catch {
      return null;
    }
  }
  const parts = cleaned.split('/').filter(Boolean);
  const candidate = parts.length >= 2 ? `${parts[0]}/${parts[1].replace(/\.git$/i, '')}` : cleaned;
  return /^[A-Za-z0-9_.-]{1,80}\/[A-Za-z0-9_.-]{1,80}$/.test(candidate) ? candidate : null;
}

function normalizeSemverServer(raw: unknown): string {
  if (typeof raw !== 'string') return '0.0.0';
  return raw.trim().replace(/^v/i, '') || '0.0.0';
}

function parseSemverPartsServer(v: string): [number, number, number] {
  const cleaned = normalizeSemverServer(v).split('-')[0] ?? '';
  const segs = cleaned.split('.');
  const maj = Number.parseInt(segs[0] ?? '0', 10);
  const min = Number.parseInt(segs[1] ?? '0', 10);
  const pat = Number.parseInt(segs[2] ?? '0', 10);
  return [
    Number.isFinite(maj) && maj >= 0 ? maj : 0,
    Number.isFinite(min) && min >= 0 ? min : 0,
    Number.isFinite(pat) && pat >= 0 ? pat : 0,
  ];
}

function compareSemverServer(a: string, b: string): number {
  const [ma, mia, pa] = parseSemverPartsServer(a);
  const [mb, mib, pb] = parseSemverPartsServer(b);
  if (ma !== mb) return ma > mb ? 1 : -1;
  if (mia !== mib) return mia > mib ? 1 : -1;
  if (pa !== pb) return pa > pb ? 1 : -1;
  return 0;
}

function isPrivateOrLoopbackHostServer(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === 'localhost' ||
    h === '::1' ||
    h === '[::1]' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('fe80') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function getConfiguredAppHostnameServer(): string | null {
  for (const raw of [process.env.APP_CANONICAL_URL, process.env.PUBLIC_APP_URL, process.env.APP_URL]) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'https:' && !isPrivateOrLoopbackHostServer(parsed.hostname)) {
        return parsed.hostname.toLowerCase();
      }
    } catch {
      // Ignore malformed env URL
    }
  }
  return null;
}

function isFreePlatformHostServer(host: string): boolean {
  return (
    host.endsWith('.run.app') ||
    host.endsWith('.onrender.com') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.fly.dev') ||
    host.endsWith('.koyeb.app') ||
    host.endsWith('.railway.app')
  );
}

function isAllowedApkUrlServer(raw: unknown, requestHost?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrLoopbackHostServer(host)) return null;
    const configuredHost = getConfiguredAppHostnameServer();
    const cleanReqHost = (requestHost || '').split(':')[0]?.toLowerCase() || '';
    if (
      host === 'mwalimuhubtool.online' ||
      host.endsWith('.mwalimuhubtool.online') ||
      host === 'mwalimuhubkenya.co.ke' ||
      host.endsWith('.mwalimuhubkenya.co.ke') ||
      host === 'github.com' ||
      host.endsWith('.githubusercontent.com') ||
      isFreePlatformHostServer(host) ||
      (configuredHost && host === configuredHost) ||
      (cleanReqHost && host === cleanReqHost)
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getLocalPublicApkPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '.data', 'mwalimu-hub.apk'),
    path.resolve(__dirname, 'public', 'mwalimu-hub.apk'),
    path.resolve(__dirname, 'dist', 'mwalimu-hub.apk'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  for (const dir of [
    path.resolve(__dirname, '.data'),
    path.resolve(__dirname, 'public'),
    path.resolve(__dirname, 'dist'),
  ]) {
    try {
      if (!fs.existsSync(dir)) continue;
      const entries = fs.readdirSync(dir);
      const apkFile = entries.find((f) => f.toLowerCase().endsWith('.apk'));
      if (apkFile) return path.join(dir, apkFile);
    } catch {
      // Ignore directory read errors
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  // [3] Gzip/deflate compression for API JSON payloads and static assets
  app.use(compression());

  // Enforce X-Robots-Tag: noindex, nofollow on private authenticated workspaces, login & APIs
  app.use((req: Request, res: Response, next) => {
    const reqPath = (req.path || req.url || '/').split('?')[0];
    if (isPrivateNoindexPath(reqPath)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Same-origin fallback proxy for Supabase requests when direct browser access is blocked or unstable
  app.use(
    '/api/sb',
    express.raw({ type: '*/*', limit: '10mb' }),
    async (req: Request, res: Response) => {
      try {
        const base = SUPABASE_URL.replace(/\/+$/, '');
        const targetPath = req.url.startsWith('/') ? req.url : `/${req.url}`;
        const targetUrl = `${base}${targetPath}`;

        const headers = new Headers();
        const forwardHeaderNames = [
          'accept',
          'accept-profile',
          'apikey',
          'authorization',
          'content-profile',
          'content-type',
          'prefer',
          'range',
          'x-client-info',
          'x-supabase-api-version',
        ];
        for (const name of forwardHeaderNames) {
          const val = req.headers[name];
          if (typeof val === 'string' && val) {
            headers.set(name, val);
          } else if (Array.isArray(val) && val.length > 0) {
            headers.set(name, val.join(', '));
          }
        }
        if (!headers.has('apikey') && SUPABASE_ANON_KEY) {
          headers.set('apikey', SUPABASE_ANON_KEY);
        }

        const method = req.method.toUpperCase();
        const hasBody = method !== 'GET' && method !== 'HEAD';
        const rawBody =
          hasBody && Buffer.isBuffer(req.body) && req.body.length > 0
            ? new Uint8Array(req.body)
            : undefined;

        let upstream: globalThis.Response | null = null;
        let lastProxyErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 220));
          }
          try {
            const candidate = await fetch(targetUrl, {
              method,
              headers,
              body: rawBody,
              signal: AbortSignal.timeout(12000),
            });
            upstream = candidate;
            if (candidate.status < 500) break;
          } catch (err) {
            lastProxyErr = err;
          }
        }

        if (!upstream) {
          const msg = lastProxyErr instanceof Error ? lastProxyErr.message : 'Could not reach Supabase.';
          res.status(502).json({ error: msg, message: msg });
          return;
        }

        res.status(upstream.status);
        upstream.headers.forEach((value, key) => {
          const lower = key.toLowerCase();
          if (
            lower === 'content-encoding' ||
            lower === 'content-length' ||
            lower === 'transfer-encoding' ||
            lower === 'connection' ||
            lower === 'set-cookie'
          ) {
            return;
          }
          res.setHeader(key, value);
        });

        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not reach Supabase.';
        res.status(502).json({ error: msg, message: msg });
      }
    }
  );

  app.use('/api/portal/sync-exam', express.json({ limit: '6mb' }));
  app.use(express.json({ limit: '512kb' }));

  function serverUsernameSlugToEmail(username: string): string {
    return (
      username
        .trim()
        .replace(/^@+/, '')
        .trim()
        .toLowerCase()
        .replace(/@/g, '_at_')
        .replace(/\+/g, '_plus_') + '@mwalimuhub.app'
    );
  }

  function serverBuildEmailCandidates(rawIdentifier: string): string[] {
    const cleaned = rawIdentifier.trim().replace(/^@+/, '').trim();
    if (!cleaned) return [];
    const lower = cleaned.toLowerCase();
    const list: string[] = [];
    const push = (val: string) => {
      const v = val.trim().toLowerCase();
      if (v && !list.includes(v)) list.push(v);
    };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lower)) {
      push(lower);
      if (!lower.endsWith('@mwalimuhub.app')) {
        push(serverUsernameSlugToEmail(cleaned));
      }
      return list;
    }
    push(serverUsernameSlugToEmail(cleaned));
    if (/\s+/.test(cleaned)) {
      push(serverUsernameSlugToEmail(cleaned.replace(/\s+/g, '.')));
      push(serverUsernameSlugToEmail(cleaned.replace(/\s+/g, '_')));
      push(serverUsernameSlugToEmail(cleaned.replace(/\s+/g, '')));
    }
    return list;
  }

  async function fetchServerProfileForUser(params: {
    userId: string;
    accessToken?: string;
    anonKey: string;
    userMeta?: Record<string, unknown>;
    userEmail?: string;
  }): Promise<Record<string, unknown> | null> {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const attempts: Array<{ key: string; auth: string }> = [];
    if (params.accessToken && params.anonKey) {
      attempts.push({ key: params.anonKey, auth: params.accessToken });
    }
    if (serviceKey) {
      attempts.push({ key: serviceKey, auth: serviceKey });
    }

    for (const cred of attempts) {
      for (let retry = 0; retry < 2; retry += 1) {
        if (retry > 0) await new Promise((r) => setTimeout(r, 200));
        try {
          const profRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(params.userId)}&select=*&limit=1`,
            {
              headers: {
                apikey: cred.key,
                Authorization: `Bearer ${cred.auth}`,
              },
              signal: AbortSignal.timeout(8000),
            }
          );
          if (profRes.ok) {
            const rows = (await profRes.json()) as Array<Record<string, unknown>>;
            if (Array.isArray(rows) && rows[0]) {
              return rows[0];
            }
          } else if (profRes.status < 500) {
            break;
          }
        } catch {
          // Retry next
        }
      }
    }

    const meta = params.userMeta ?? {};
    const rawRole = typeof meta.role === 'string' ? meta.role.toLowerCase() : '';
    if (rawRole === 'student' || rawRole === 'teacher' || rawRole === 'admin') {
      const uname =
        (typeof meta.username === 'string' && meta.username.trim()) ||
        (typeof params.userEmail === 'string' ? params.userEmail.split('@')[0] : 'user');
      return {
        id: params.userId,
        username: uname,
        name: (typeof meta.name === 'string' && meta.name.trim()) || uname,
        role: rawRole,
        assign: typeof meta.assign === 'string' ? meta.assign : null,
        must_change: Boolean(meta.must_change),
        school_id:
          typeof meta.school_id === 'string' && meta.school_id.trim() ? meta.school_id.trim() : null,
        photo: typeof meta.photo === 'string' ? meta.photo : null,
        trole: typeof meta.trole === 'string' ? meta.trole : null,
        cgrade: typeof meta.cgrade === 'string' ? meta.cgrade : null,
        learner_id: typeof meta.learner_id === 'string' ? meta.learner_id : null,
        tsc: typeof meta.tsc === 'string' ? meta.tsc : null,
      };
    }

    return null;
  }

  app.post('/api/auth/sign-in', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { identifier?: unknown; password?: unknown };
    const identifier = cleanInput(body.identifier, 160);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Enter both your username and password.' });
      return;
    }

    const effectiveAnonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const authApiKey = effectiveAnonKey || serviceKey;

    if (!authApiKey) {
      res.status(503).json({
        error: 'The sign-in service is missing its Supabase key configuration.',
        code: 'auth_not_configured',
      });
      return;
    }

    const candidates = serverBuildEmailCandidates(identifier);

    // Optional service-role lookup so teachers signing in by recovery email, TSC, or exact username case resolve reliably
    if (serviceKey) {
      const cleaned = identifier.replace(/^@+/, '').trim();
      const queries = [
        `username=ilike.${encodeURIComponent(cleaned)}`,
        `recovery_email=ilike.${encodeURIComponent(cleaned)}`,
        `tsc=eq.${encodeURIComponent(cleaned)}`,
      ];
      for (const filter of queries) {
        try {
          const lookupRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?${filter}&select=id,username&limit=1`,
            {
              headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
              },
              signal: AbortSignal.timeout(5000),
            }
          );
          if (!lookupRes.ok) continue;
          const rows = (await lookupRes.json()) as Array<{ id?: string; username?: string }>;
          const matched = rows?.[0];
          if (matched?.username) {
            const slugEmail = serverUsernameSlugToEmail(matched.username);
            if (!candidates.includes(slugEmail)) candidates.unshift(slugEmail);
          }
          if (matched?.id) {
            const adminUserRes = await fetch(
              `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(matched.id)}`,
              {
                headers: {
                  apikey: serviceKey,
                  Authorization: `Bearer ${serviceKey}`,
                },
                signal: AbortSignal.timeout(5000),
              }
            );
            if (adminUserRes.ok) {
              const adminUser = (await adminUserRes.json()) as { email?: string };
              if (adminUser.email) {
                const exact = adminUser.email.trim().toLowerCase();
                if (!candidates.includes(exact)) candidates.unshift(exact);
              }
            }
          }
        } catch {
          // Non-fatal lookup failure; proceed with normalized candidates
        }
      }
    }

    let invalidCreds = false;
    let lastStatus = 502;
    let lastMessage = 'The sign-in service is momentarily busy. Please wait a second and try again.';

    for (const email of candidates) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 220 * attempt));
        try {
          const tokenRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
              apikey: authApiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email, password }),
            signal: AbortSignal.timeout(10000),
          });

          const rawText = await tokenRes.text();
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(rawText) as Record<string, unknown>;
          } catch {
            // Non-JSON upstream error
          }

          if (tokenRes.ok && typeof payload.access_token === 'string' && payload.user) {
            const userObj = payload.user as {
              id?: string;
              email?: string;
              user_metadata?: Record<string, unknown>;
            };
            const profile = userObj.id
              ? await fetchServerProfileForUser({
                  userId: userObj.id,
                  accessToken: payload.access_token,
                  anonKey: authApiKey,
                  userMeta: userObj.user_metadata,
                  userEmail: userObj.email,
                })
              : null;

            res.json({
              session: {
                access_token: payload.access_token,
                refresh_token: payload.refresh_token,
                expires_in: payload.expires_in,
                expires_at: payload.expires_at,
                token_type: payload.token_type || 'bearer',
                user: payload.user,
              },
              user: payload.user,
              profile,
            });
            return;
          }

          const errMsg = String(
            payload.error_description || payload.msg || payload.error || rawText || ''
          ).trim();
          const lower = errMsg.toLowerCase();

          if (
            tokenRes.status === 400 ||
            tokenRes.status === 401 ||
            lower.includes('invalid login credentials') ||
            lower.includes('invalid_grant')
          ) {
            invalidCreds = true;
            lastStatus = 401;
            lastMessage = 'Incorrect username or password.';
            break;
          }

          if (tokenRes.status >= 500 || lower.includes('server error')) {
            lastStatus = 503;
            lastMessage =
              'The sign-in service is momentarily busy. Please wait a second and try again.';
            continue;
          }

          lastStatus = tokenRes.status || 502;
          lastMessage = errMsg || lastMessage;
          break;
        } catch {
          lastStatus = 503;
          lastMessage =
            'The sign-in service is momentarily busy. Please wait a second and try again.';
        }
      }
    }

    res.status(invalidCreds ? 401 : lastStatus).json({
      error: invalidCreds ? 'Incorrect username or password.' : lastMessage,
      code: invalidCreds ? 'invalid_credentials' : 'auth_temporarily_unavailable',
    });
  });

  app.get('/api/auth/profile', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    const anonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const effectiveKey = anonKey || serviceKey;

    if (!token || token.split('.').length !== 3) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    if (!effectiveKey) {
      res.status(503).json({ error: 'Supabase authentication key is missing on the server.' });
      return;
    }

    try {
      const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: effectiveKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!userRes.ok) {
        res.status(401).json({ error: 'Session expired. Please sign in again.' });
        return;
      }
      const userObj = (await userRes.json()) as {
        id?: string;
        email?: string;
        user_metadata?: Record<string, unknown>;
      };
      if (!userObj.id) {
        res.status(401).json({ error: 'Invalid user session.' });
        return;
      }

      const profile = await fetchServerProfileForUser({
        userId: userObj.id,
        accessToken: token,
        anonKey: effectiveKey,
        userMeta: userObj.user_metadata,
        userEmail: userObj.email,
      });

      if (!profile) {
        res.status(404).json({ error: 'Your account profile could not be loaded.' });
        return;
      }
      res.json({ profile });
    } catch {
      res.status(503).json({
        error: 'The profile service is momentarily busy. Please wait a second and try again.',
      });
    }
  });

  app.get('/api/wallet/status', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    try {
      const s = auth.session;
      const [balanceKes, txDocs] = await Promise.all([
        getWalletBalanceKes(s.schoolId, s.token, s.anonKey),
        listSchoolCollDocs(s.schoolId, 'sms_tx', s.token, 80, s.anonKey),
      ]);

      const transactions = txDocs
        .map((d) => ({
          id: String(d.body?.id ?? d.path.replace(/^sms_tx\/tx_/, '')),
          type: (d.body?.type === 'sms' ? 'sms' : 'topup') as 'topup' | 'sms',
          channel: typeof d.body?.channel === 'string' ? d.body.channel : undefined,
          status: String(d.body?.status ?? 'pending'),
          amountKes: Number(d.body?.amountKes ?? 0),
          description: String(d.body?.description ?? ''),
          recipientCount:
            typeof d.body?.recipientCount === 'number' ? d.body.recipientCount : undefined,
          segments: typeof d.body?.segments === 'number' ? d.body.segments : undefined,
          audience:
            d.body?.audience === 'parents' ||
            d.body?.audience === 'teachers' ||
            d.body?.audience === 'all'
              ? d.body.audience
              : undefined,
          reference: typeof d.body?.reference === 'string' ? d.body.reference : undefined,
          mpesaReceipt:
            typeof d.body?.mpesaReceipt === 'string' ? d.body.mpesaReceipt : undefined,
          resultDesc:
            typeof d.body?.resultDesc === 'string' ? d.body.resultDesc : undefined,
          checkoutRequestId:
            typeof d.body?.checkoutRequestId === 'string' ? d.body.checkoutRequestId : undefined,
          paystackReference:
            typeof d.body?.paystackReference === 'string' ? d.body.paystackReference : undefined,
          byName: typeof d.body?.byName === 'string' ? d.body.byName : undefined,
          ts: Number(d.body?.ts ?? 0),
        }))
        .sort((a, b) => b.ts - a.ts);

      const smsPricing = getServicePricing('sms_segment');
      const allProviders = listSmsProvidersSanitized();
      const { selected: routedSmsProvider } = selectCheapestEligibleProvider({
        providers: allProviders,
        estimatedSegments: 1,
        networks: ['safaricom'],
      });
      const activeSmsProvider = routedSmsProvider ?? getActiveSmsProvider();
      const effectiveSmsUnitCost = smsPricing
        ? calculateServiceChargeBreakdown(smsPricing, 1, activeSmsProvider.defaultTariffKes).unitPriceKes
        : getSmsUnitCostKes();

      res.json({
        schoolId: s.schoolId,
        isPlatformAdmin: s.isPlatformAdmin,
        balanceKes,
        unitCostKes: effectiveSmsUnitCost,
        smsBreakdown: smsPricing
          ? calculateServiceChargeBreakdown(smsPricing, 1, activeSmsProvider.defaultTariffKes)
          : null,
        currency: 'KES',
        activeProviderKey: activeSmsProvider.providerKey,
        activeProviderName: activeSmsProvider.displayName,
        providerName: `${activeSmsProvider.displayName} (Prepaid)`,
        smsRoutingStrategy: 'cheapest_eligible',
        texinConfigured: getTexinConfig().configured,
        africasTalkingConfigured: Boolean(
          getAfricasTalkingConfig().username && getAfricasTalkingConfig().apiKey
        ),
        mpesaConfigured: getDarajaConfig().isConfigured,
        paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
        userEmail: s.email,
        transactions,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load wallet status.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/sms/send', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    const s = auth.session;
    const raw = (req.body ?? {}) as {
      audience?: unknown;
      gradeLabel?: unknown;
      recipients?: unknown;
      message?: unknown;
    };

    const audience =
      raw.audience === 'single' ||
      raw.audience === 'parents' ||
      raw.audience === 'teachers' ||
      raw.audience === 'all'
        ? raw.audience
        : null;
    const gradeLabel = cleanInput(raw.gradeLabel, 40);
    const message = cleanInput(raw.message, 640);

    if (!audience) {
      res.status(400).json({ error: 'Choose One contact, Parents, Teachers, or All together.' });
      return;
    }
    if (!message) {
      res.status(400).json({ error: 'Enter an SMS message to send.' });
      return;
    }
    if (!Array.isArray(raw.recipients) || raw.recipients.length === 0) {
      res.status(400).json({ error: 'No recipients with valid phone numbers were selected.' });
      return;
    }
    if (raw.recipients.length > 1000) {
      res.status(400).json({ error: 'Maximum 1,000 recipients per batch.' });
      return;
    }

    const phoneSet = new Set<string>();
    for (const item of raw.recipients) {
      const phone = normalizePhoneE164((item as { phone?: unknown })?.phone) ??
        normalizeServerPhone((item as { phone?: unknown })?.phone);
      if (phone) phoneSet.add(phone);
    }
    const phones = Array.from(phoneSet);
    if (phones.length === 0) {
      res.status(400).json({ error: 'None of the selected recipients have a valid phone number.' });
      return;
    }

    const segmentDetail = estimateSmsSegmentsDetail(message);
    const segments = segmentDetail.segments;
    const targetNetworks = Array.from(new Set(phones.map((p) => detectKenyanNetwork(p))));
    // Security: NEVER accept client-submitted exemption flags (isExempt, exempt, billingCategory, skipBilling).
    // All user-initiated /api/sms/send calls are strictly classified as billable by the server.
    const trustedCategory = resolveTrustedSmsCategory({ origin: 'user_request' });
    const idempotencyKey =
      cleanInput((req.body as { idempotencyKey?: unknown })?.idempotencyKey, 120) ||
      generateSmsIdempotencyKey({
        schoolId: s.schoolId,
        userId: s.userId,
        recipients: phones,
        message,
      });

    const existingReservation = checkIdempotencyReservation(idempotencyKey);
    if (existingReservation && existingReservation.status === 'settled' && existingReservation.txId) {
      const latestBalance = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
      res.status(409).json({
        error: 'This exact SMS batch was already submitted and settled. Duplicate charging prevented.',
        txId: existingReservation.txId,
        balanceKes: latestBalance,
      });
      return;
    }
    if (existingReservation && existingReservation.status === 'pending_reconciliation') {
      res.status(409).json({
        error: 'A previous attempt for this exact SMS batch is pending reconciliation. Please do not retry automatically to avoid duplicate messages.',
        txId: existingReservation.txId,
        acceptanceUncertain: true,
      });
      return;
    }

    const smsConfig = getServicePricing('sms_segment');
    if (smsConfig && !smsConfig.isActive) {
      res.status(503).json({ error: 'SMS messaging is currently paused by the Platform Admin.' });
      return;
    }

    const allProviders = listSmsProvidersSanitized();
    const estimatedTotalSegments = phones.length * segments;
    const initialSelection = selectCheapestEligibleProvider({
      providers: allProviders,
      estimatedSegments: estimatedTotalSegments,
      networks: targetNetworks,
    });
    const primaryProvider = initialSelection.selected ?? getActiveSmsProvider();
    const providerUnitTariff = resolveProviderTariffKes(primaryProvider, estimatedTotalSegments);
    const reservedBreakdown = smsConfig
      ? calculateServiceChargeBreakdown(smsConfig, estimatedTotalSegments, providerUnitTariff)
      : null;
    const unitCost = reservedBreakdown ? reservedBreakdown.unitPriceKes : getSmsUnitCostKes();
    const estimatedMaxCost = reservedBreakdown
      ? reservedBreakdown.totalDeductedKes
      : roundMoney(estimatedTotalSegments * unitCost);

    let lastAttemptedProvider = primaryProvider;

    try {
      const responsePayload = await withWalletLock(`school:${s.schoolId}`, async () => {
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        const minRequired = Math.max(estimatedMaxCost, smsConfig?.minWalletBalanceKes ?? 0);
        if (balanceKes < minRequired) {
          throw Object.assign(
            new Error(
              `Insufficient SMS wallet balance (KSh ${balanceKes} available, KSh ${estimatedMaxCost} needed for ${phones.length} recipient(s) × ${segments} SMS segment(s)). Top up via M-Pesa or Paystack first.`
            ),
            { httpStatus: 402 }
          );
        }

        if (!initialSelection.selected) {
          const reasons = initialSelection.evaluations
            .filter((e) => e.provider.isActive || e.provider.providerKey === 'texin')
            .map((e) => `${e.provider.displayName}: ${e.reason}`)
            .join(' • ');
          throw Object.assign(
            new Error(
              reasons
                ? `No eligible SMS provider is currently ready (${reasons}).`
                : 'No SMS provider is currently configured and approved on the server.'
            ),
            { httpStatus: 503 }
          );
        }

        createSmsReservation({
          idempotencyKey,
          schoolId: s.schoolId,
          userId: s.userId,
          reservedKes: estimatedMaxCost,
          providerKey: initialSelection.selected.providerKey,
        });

        const attemptedKeys: string[] = [];
        let activeProvider = initialSelection.selected;
        let dispatchResult = null as Awaited<ReturnType<typeof dispatchSmsViaProvider>> | null;

        // Safe failover: ONLY retry another eligible provider if the current provider
        // definitively rejected BEFORE acceptance (never on timeout_uncertain!).
        const maxAttempts = Math.min(3, allProviders.length);
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          lastAttemptedProvider = activeProvider;
          attemptedKeys.push(activeProvider.providerKey);
          const result = await dispatchSmsViaProvider({
            provider: activeProvider,
            recipients: phones,
            message,
            senderId: activeProvider.senderId || undefined,
          });
          dispatchResult = result;

          recordSmsProviderTransaction({
            providerKey: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            operation: phones.length > 1 ? 'send_bulk_sms' : 'send_sms',
            ok: result.ok && !result.simulationMode,
            providerMessageId: result.messageId,
            unitsUsed: result.unitsUsed,
            costKes: result.costKes,
            balanceAfterKes: result.newBalanceKes,
            simulationMode: result.simulationMode,
            acceptanceUncertain: result.acceptanceUncertain,
            errorClass: result.errorClass ?? undefined,
            summary: result.message,
          });

          if (result.newBalanceKes !== null) {
            updateSmsProviderHealth({
              providerKey: activeProvider.providerKey,
              lastBalanceKes: result.newBalanceKes,
              apiHealth: 'healthy',
              connectionStatus: 'connected',
            });
          }

          if (result.ok || result.simulationMode || result.acceptanceUncertain) {
            break;
          }

          const canFailover =
            result.errorClass === 'rejected_before_accept' ||
            result.errorClass === 'auth_error' ||
            result.errorClass === 'insufficient_credit' ||
            result.errorClass === 'not_configured';
          if (!canFailover) break;

          const nextSelection = selectCheapestEligibleProvider({
            providers: allProviders,
            estimatedSegments: estimatedTotalSegments,
            networks: targetNetworks,
            excludeProviderKeys: attemptedKeys,
            forFailover: true,
          });
          if (!nextSelection.selected) break;
          activeProvider = nextSelection.selected;
        }

        if (!dispatchResult) {
          updateSmsReservationStatus({
            idempotencyKey,
            status: 'refunded',
            note: 'No dispatch attempt completed',
          });
          throw Object.assign(new Error('Could not dispatch SMS batch.'), { httpStatus: 502 });
        }

        const txId = newTxId();
        const audienceDesc =
          audience === 'parents'
            ? gradeLabel
              ? `Parents (${gradeLabel})`
              : 'All Parents'
            : audience === 'teachers'
            ? 'Teachers'
            : 'All (Parents & Teachers)';
        const desc = `Bulk SMS to ${audienceDesc}: "${message.slice(0, 80)}${message.length > 80 ? '…' : ''}"`;

        // CRITICAL: Uncertain acceptance -> do NOT charge wallet again, do NOT auto-retry, mark pending_reconciliation.
        if (dispatchResult.acceptanceUncertain) {
          updateSmsReservationStatus({
            idempotencyKey,
            status: 'pending_reconciliation',
            txId,
            providerMessageId: dispatchResult.messageId,
            note: dispatchResult.message,
          });
          recordFailedSmsEvent({
            txId,
            reference: txId,
            origin: 'user_request',
            schoolId: s.schoolId,
            userId: s.userId,
            recipientSummary: `${phones.length} ${audienceDesc}`,
            recipientCount: phones.length,
            providerKey: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            segments: estimatedTotalSegments,
            providerMessageId: dispatchResult.messageId,
            acceptanceUncertain: true,
            failureReason: dispatchResult.message,
          });
          return {
            ok: false,
            pendingReconciliation: true,
            acceptanceUncertain: true,
            sentCount: 0,
            failedCount: 0,
            pendingCount: phones.length,
            segments,
            totalSegments: estimatedTotalSegments,
            encoding: segmentDetail.encoding,
            billingCategory: trustedCategory.category,
            isExempt: false,
            chargedKes: 0,
            refundedReservedKes: 0,
            balanceKes,
            providerKey: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            messageId: dispatchResult.messageId,
            deliveryStatus: 'pending_reconciliation',
            message: dispatchResult.message,
            txId,
            httpStatusOverride: 504,
          };
        }

        // CRITICAL: Never interpret simulation_mode as a real delivery or charge customers!
        if (dispatchResult.simulationMode) {
          updateSmsProviderHealth({
            providerKey: activeProvider.providerKey,
            simulationModeDetected: true,
          });
          updateSmsReservationStatus({
            idempotencyKey,
            status: 'refunded',
            txId,
            providerMessageId: dispatchResult.messageId,
            note: 'Simulation mode response — customer wallet not charged',
          });
          recordBillableSmsEvent({
            txId,
            reference: `SIM-${txId}`,
            schoolId: s.schoolId,
            userId: s.userId,
            recipientSummary: `${phones.length} ${audienceDesc} (SIMULATION)`,
            recipientCount: dispatchResult.acceptedCount || phones.length,
            failedCount: dispatchResult.failedCount,
            providerKey: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            segments: estimatedTotalSegments,
            customerUnitRateKes: 0,
            providerUnitTariffKes: 0,
            providerMessageId: dispatchResult.messageId,
            unitsReportedByProvider: dispatchResult.unitsUsed,
            actualProviderCostKes: 0,
            deliveryStatus: 'simulation',
            simulationMode: true,
            failureReason: 'Provider returned simulation_mode: true; not billed or counted as real delivery.',
          });
          return {
            ok: false,
            simulationMode: true,
            sentCount: 0,
            failedCount: 0,
            segments,
            totalSegments: estimatedTotalSegments,
            encoding: segmentDetail.encoding,
            billingCategory: trustedCategory.category,
            isExempt: false,
            chargedKes: 0,
            refundedReservedKes: estimatedMaxCost,
            balanceKes,
            providerKey: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            messageId: dispatchResult.messageId,
            deliveryStatus: 'simulation',
            message: `${activeProvider.displayName} responded in simulation mode. No real SMS was sent and your wallet was not charged.`,
            txId,
            httpStatusOverride: 409,
          };
        }

        const effectiveSent = dispatchResult.acceptedCount;
        const failedCount = Math.max(0, phones.length - effectiveSent);
        if (effectiveSent === 0) {
          updateSmsReservationStatus({
            idempotencyKey,
            status: 'refunded',
            txId,
            note: dispatchResult.message,
          });
          throw Object.assign(
            new Error(
              dispatchResult.message ||
                'SMS gateway could not accept any recipient. Your wallet was not charged.'
            ),
            { httpStatus: 502 }
          );
        }

        const acceptedSegments = effectiveSent * segments;
        const actualUnits =
          dispatchResult.unitsUsed !== null && dispatchResult.unitsUsed > 0
            ? dispatchResult.unitsUsed
            : acceptedSegments;
        const finalProviderTariff = resolveProviderTariffKes(activeProvider, actualUnits);
        const actualProviderCostKes =
          dispatchResult.costKes !== null && dispatchResult.costKes >= 0
            ? roundMoney(dispatchResult.costKes)
            : roundMoney(actualUnits * finalProviderTariff);
        const effectiveTariffForBreakdown =
          actualUnits > 0 ? roundMoney(actualProviderCostKes / actualUnits) : finalProviderTariff;

        const finalBreakdown = smsConfig
          ? calculateServiceChargeBreakdown(smsConfig, actualUnits, effectiveTariffForBreakdown)
          : {
              totalDeductedKes: roundMoney(actualUnits * unitCost),
              externalProviderCostKes: actualProviderCostKes,
              platformFeesKes: roundMoney(Math.max(0, actualUnits * unitCost - actualProviderCostKes)),
              taxKes: 0,
            };

        const chargedKes = Math.min(balanceKes, finalBreakdown.totalDeductedKes);
        const refundedReservedKes = roundMoney(Math.max(0, estimatedMaxCost - chargedKes));
        const newBalance = await adjustWalletBalanceKes(s.schoolId, -chargedKes, s.token, s.anonKey);

        let invoice = null;
        if (smsConfig) {
          const recorded = recordCompletedServiceCharge({
            idempotencyKey,
            txId,
            accountType: 'school',
            schoolId: s.schoolId,
            schoolName: s.schoolId,
            userId: s.userId,
            customerName: s.name,
            serviceKey: 'sms_segment',
            quantity: actualUnits,
            description: desc,
            paymentMethod: 'School Wallet',
            providerKey: activeProvider.providerKey,
            providerTariffOverrideKes: effectiveTariffForBreakdown,
            refundedKes: refundedReservedKes,
          });
          invoice = recorded.invoice;
        } else {
          updateSmsReservationStatus({
            idempotencyKey,
            status: 'settled',
            txId,
            providerMessageId: dispatchResult.messageId,
          });
        }

        const billingRecord = recordBillableSmsEvent({
          txId,
          reference: invoice?.invoiceNumber || txId,
          schoolId: s.schoolId,
          userId: s.userId,
          recipientSummary: `${effectiveSent} ${audienceDesc}`,
          recipientCount: effectiveSent,
          failedCount,
          providerKey: activeProvider.providerKey,
          providerName: activeProvider.displayName,
          segments: actualUnits,
          customerUnitRateKes: unitCost,
          providerUnitTariffKes: effectiveTariffForBreakdown,
          refundedKes: refundedReservedKes,
          providerMessageId: dispatchResult.messageId,
          unitsReportedByProvider: dispatchResult.unitsUsed,
          actualProviderCostKes,
          deliveryStatus: dispatchResult.deliveryStatus,
          simulationMode: false,
          ...(failedCount > 0
            ? { failureReason: `${failedCount} recipient(s) not accepted by ${activeProvider.displayName}` }
            : {}),
        });

        await upsertSchoolDoc(
          s.schoolId,
          `sms_tx/tx_${txId}`,
          'sms_tx',
          {
            id: txId,
            schoolId: s.schoolId,
            type: 'sms',
            channel: activeProvider.providerKey,
            providerName: activeProvider.displayName,
            providerMessageId: dispatchResult.messageId,
            deliveryStatus: dispatchResult.deliveryStatus,
            unitsReportedByProvider: dispatchResult.unitsUsed,
            billingCategory: trustedCategory.category,
            isExempt: false,
            status: 'completed',
            amountKes: chargedKes,
            externalProviderCostKes: actualProviderCostKes,
            platformFeesKes: billingRecord.grossPlatformRevenueKes,
            refundedReservedKes,
            invoiceNumber: invoice?.invoiceNumber,
            recipientCount: effectiveSent,
            failedCount,
            segments,
            totalSegments: actualUnits,
            audience,
            description: desc,
            byId: s.userId,
            byName: s.name,
            ts: Date.now(),
          },
          s.token,
          s.anonKey
        );

        return {
          ok: true,
          sentCount: effectiveSent,
          failedCount,
          segments,
          totalSegments: actualUnits,
          encoding: segmentDetail.encoding,
          billingCategory: trustedCategory.category,
          isExempt: false,
          chargedKes,
          externalProviderCostKes: actualProviderCostKes,
          platformFeesKes: billingRecord.grossPlatformRevenueKes,
          grossPlatformRevenueKes: billingRecord.grossPlatformRevenueKes,
          refundedReservedKes,
          balanceKes: newBalance,
          providerKey: activeProvider.providerKey,
          providerName: activeProvider.displayName,
          messageId: dispatchResult.messageId,
          deliveryStatus: dispatchResult.deliveryStatus,
          simulationMode: false,
          acceptanceUncertain: false,
          txId,
          invoice,
        };
      });

      const statusOverride = (responsePayload as { httpStatusOverride?: number }).httpStatusOverride;
      if (statusOverride) {
        const cleanBody = { ...responsePayload } as Record<string, unknown>;
        delete cleanBody.httpStatusOverride;
        res.status(statusOverride).json(cleanBody);
        return;
      }
      res.json(responsePayload);
    } catch (err) {
      const httpStatus = (err as { httpStatus?: number })?.httpStatus ?? 502;
      const msg = err instanceof Error ? err.message : 'Could not dispatch bulk SMS.';
      if (httpStatus === 502 || httpStatus === 503) {
        const failTxId = newTxId();
        recordFailedSmsEvent({
          txId: failTxId,
          reference: failTxId,
          origin: 'user_request',
          schoolId: s.schoolId,
          userId: s.userId,
          recipientSummary: `${phones.length} recipient(s)`,
          recipientCount: phones.length,
          providerKey: lastAttemptedProvider.providerKey,
          providerName: lastAttemptedProvider.displayName,
          segments: estimatedTotalSegments,
          failureReason: msg,
        });
      }
      res.status(httpStatus).json({ error: msg });
    }
  });

  // Trusted Platform Admin endpoint for platform-funded exempt system SMS categories.
  // Never trusts client `isExempt` flags; category exemption is strictly determined server-side.
  app.post('/api/sms/system/send', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only authorised Platform Administrators can dispatch system SMS.' });
      return;
    }

    const raw = (req.body ?? {}) as {
      categoryKey?: unknown;
      recipient?: unknown;
      message?: unknown;
      reference?: unknown;
    };
    const categoryKey = cleanInput(raw.categoryKey, 64).toLowerCase();
    const recipient = normalizePhoneE164(raw.recipient) ?? normalizeServerPhone(raw.recipient);
    const message = cleanInput(raw.message, 480);

    if (!SYSTEM_EXEMPT_CATEGORY_KEYS.has(categoryKey)) {
      res.status(400).json({ error: 'Select a valid system SMS category.' });
      return;
    }
    if (!recipient) {
      res.status(400).json({ error: 'Enter a valid recipient phone number.' });
      return;
    }
    if (!message) {
      res.status(400).json({ error: 'Enter a message to send.' });
      return;
    }

    const trusted = resolveTrustedSmsCategory({
      origin: 'admin_internal',
      requestedCategory: categoryKey,
    });
    if (!trusted.isExempt) {
      res.status(403).json({
        error: `Category "${trusted.categoryLabel}" is not currently marked exempt. Re-enable exemption in SMS Billing settings or send as billable SMS.`,
      });
      return;
    }

    const sysKey = trusted.category as SmsSystemExemptCategoryKey;
    const rateCheck = checkSystemSmsRateLimit({ categoryKey: sysKey, recipient });
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: rateCheck.reason || 'Rate limit exceeded for system SMS.',
        retryAfterSeconds: rateCheck.retryAfterSeconds,
      });
      return;
    }

    const segments = estimateSmsSegmentsDetail(message).segments;
    const selection = selectCheapestEligibleProvider({
      providers: listSmsProvidersSanitized(),
      estimatedSegments: segments,
      networks: [detectKenyanNetwork(recipient)],
    });
    const activeProvider = selection.selected;
    if (!activeProvider) {
      res.status(503).json({
        error: 'No approved SMS provider with valid server credentials is currently available.',
      });
      return;
    }

    const providerTariff = resolveProviderTariffKes(activeProvider, segments);
    const txId = newTxId();
    const reference = cleanInput(raw.reference, 80) || `SYS-${txId}`;

    try {
      const dispatch = await dispatchSmsViaProvider({
        provider: activeProvider,
        recipients: [recipient],
        message,
        senderId: activeProvider.senderId || undefined,
      });

      recordSmsProviderTransaction({
        providerKey: activeProvider.providerKey,
        providerName: activeProvider.displayName,
        operation: 'send_sms',
        txId,
        ok: dispatch.ok && !dispatch.simulationMode,
        providerMessageId: dispatch.messageId,
        unitsUsed: dispatch.unitsUsed,
        costKes: dispatch.costKes,
        balanceAfterKes: dispatch.newBalanceKes,
        simulationMode: dispatch.simulationMode,
        acceptanceUncertain: dispatch.acceptanceUncertain,
        errorClass: dispatch.errorClass ?? undefined,
        summary: `System ${sysKey}: ${dispatch.message}`,
      });

      const actualUnits = dispatch.unitsUsed && dispatch.unitsUsed > 0 ? dispatch.unitsUsed : segments;
      const actualCost = dispatch.costKes !== null ? dispatch.costKes : roundMoney(actualUnits * providerTariff);
      const status: 'sent' | 'failed' | 'pending_reconciliation' | 'simulation' = dispatch.simulationMode
        ? 'simulation'
        : dispatch.acceptanceUncertain
        ? 'pending_reconciliation'
        : dispatch.ok
        ? 'sent'
        : 'failed';

      const recorded = recordExemptSystemSmsEvent({
        txId,
        reference,
        category: sysKey,
        recipient,
        providerKey: activeProvider.providerKey,
        providerName: activeProvider.displayName,
        segments: actualUnits,
        providerUnitTariffKes: actualUnits > 0 ? roundMoney(actualCost / actualUnits) : providerTariff,
        actualProviderCostKes: dispatch.simulationMode ? 0 : actualCost,
        providerMessageId: dispatch.messageId,
        deliveryStatus: dispatch.deliveryStatus,
        simulationMode: dispatch.simulationMode,
        status,
        ...(!dispatch.ok ? { failureReason: dispatch.message } : {}),
      });

      if (dispatch.acceptanceUncertain) {
        res.status(504).json({
          ok: false,
          acceptanceUncertain: true,
          txId,
          reference,
          error: dispatch.message,
          ledgerRecord: recorded.ledgerRecord,
        });
        return;
      }

      if (!dispatch.ok && !dispatch.simulationMode) {
        res.status(502).json({
          ok: false,
          error: dispatch.message || 'SMS gateway rejected the system message.',
          ledgerRecord: recorded.ledgerRecord,
        });
        return;
      }

      res.json({
        ok: dispatch.ok && !dispatch.simulationMode,
        txId,
        reference,
        category: trusted.category,
        isExempt: true,
        simulationMode: dispatch.simulationMode,
        providerKey: activeProvider.providerKey,
        providerName: activeProvider.displayName,
        messageId: dispatch.messageId,
        deliveryStatus: dispatch.deliveryStatus,
        customerChargedKes: 0,
        platformFeeKes: 0,
        providerCostKes: recorded.ledgerRecord.providerCostKes,
        ledgerRecord: recorded.ledgerRecord,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to dispatch system SMS.';
      recordExemptSystemSmsEvent({
        txId,
        reference,
        category: sysKey,
        recipient,
        providerKey: activeProvider.providerKey,
        providerName: activeProvider.displayName,
        segments,
        providerUnitTariffKes: providerTariff,
        status: 'failed',
        failureReason: msg,
      });
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/wallet/topup/mpesa', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    const s = auth.session;
    const raw = (req.body ?? {}) as { phone?: unknown; amountKes?: unknown; amount?: unknown };
    const mpesaPhone = toMpesa254Phone(raw.phone);
    const amountKes = Math.round(Number(raw.amountKes ?? raw.amount));

    if (!mpesaPhone) {
      res.status(400).json({ error: 'Enter a valid Safaricom/Kenyan mobile number (e.g. 0712345678).' });
      return;
    }
    if (!Number.isFinite(amountKes) || amountKes < 1 || amountKes > 250000) {
      res.status(400).json({ error: 'Top-up amount must be a whole number from KSh 1 to KSh 250,000.' });
      return;
    }

    const daraja = getDarajaConfig();
    if (!daraja.isConfigured) {
      res.status(503).json({
        error: 'not_configured',
        missing: daraja.missing,
        message: `Safaricom M-Pesa Daraja credentials (${daraja.missing.join(', ')}) are not configured on the server yet. Add them in Settings > Secrets, or use Paystack.`,
      });
      return;
    }

    try {
      let accessToken = '';
      try {
        accessToken = await fetchDarajaAccessToken();
      } catch (authErr) {
        const msg = authErr instanceof Error ? authErr.message : 'Daraja auth failed.';
        res.status(502).json({ error: 'daraja_auth', message: msg });
        return;
      }

      const timestamp = formatDarajaTimestamp();
      const password = Buffer.from(
        `${daraja.shortcode}${daraja.passkey}${timestamp}`
      ).toString('base64');
      const callbackUrl = resolveDarajaCallbackUrl(req, daraja.callbackUrl);
      const txId = newTxId();

      const safeAccRef =
        `MH${s.schoolId}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'MwalimuHub';

      const stkRes = await fetch(daraja.endpoints.stkPushUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'MwalimuHub-Mpesa/1.0',
        },
        body: JSON.stringify({
          BusinessShortCode: daraja.shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: daraja.transactionType,
          Amount: amountKes,
          PartyA: mpesaPhone,
          PartyB: daraja.partyB,
          PhoneNumber: mpesaPhone,
          CallBackURL: callbackUrl,
          AccountReference: safeAccRef,
          TransactionDesc: 'Mwalimu Hub Top-Up',
        }),
      });

      const { data: stkData, errorText: stkErrText } = await parseDarajaJson(stkRes);
      const responseCode =
        typeof stkData.ResponseCode === 'string' || typeof stkData.ResponseCode === 'number'
          ? String(stkData.ResponseCode)
          : '';
      const checkoutRequestId =
        typeof stkData.CheckoutRequestID === 'string' ? stkData.CheckoutRequestID.trim() : '';
      const merchantRequestId =
        typeof stkData.MerchantRequestID === 'string' ? stkData.MerchantRequestID.trim() : null;
      const customerMessage =
        typeof stkData.CustomerMessage === 'string' ? stkData.CustomerMessage.trim() : '';

      if (!stkRes.ok || responseCode !== '0' || !checkoutRequestId) {
        res.status(502).json({
          error: 'daraja_rejected',
          message: stkErrText || 'M-Pesa rejected the STK Push request.',
        });
        return;
      }

      const txPath = `sms_tx/tx_${txId}`;
      const createdAtIso = new Date().toISOString();
      try {
        await persistWalletTxDocResilient(
          s.schoolId,
          txPath,
          {
            id: txId,
            schoolId: s.schoolId,
            type: 'topup',
            channel: 'mpesa',
            status: 'pending',
            amountKes,
            checkoutRequestId,
            merchantRequestId,
            reference: `+${mpesaPhone}`,
            description: `M-Pesa STK Push (+${mpesaPhone})`,
            byId: s.userId,
            byName: s.name,
            ts: Date.now(),
          },
          s.token,
          s.anonKey
        );
      } catch (persistErr) {
        console.error('Could not persist pending M-Pesa doc after STK push:', persistErr);
      }

      const localDigits = `0${mpesaPhone.slice(3)}`;
      const maskedPhone = `${localDigits.slice(0, 4)} XXX ${localDigits.slice(7)}`;
      res.json({
        txId,
        checkoutRequestId,
        customerMessage:
          customerMessage || 'Check your phone and enter your M-Pesa PIN to pay.',
        txn: {
          id: txId,
          school_id: s.schoolId,
          amount_kes: amountKes,
          phone_masked: maskedPhone,
          status: 'pending',
          checkout_request_id: checkoutRequestId,
          merchant_request_id: merchantRequestId,
          account_ref: safeAccRef,
          created_at: createdAtIso,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'M-Pesa STK Push failed.';
      res.status(502).json({ error: 'daraja_rejected', message: msg });
    }
  });

  // Platform Admin superpower M-Pesa STK initiation across any active school
  app.post('/api/wallet/admin-topup', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({
        error: auth.status === 401 ? 'not_signed_in' : 'bad_request',
        message: auth.message || 'Sign in required.',
      });
      return;
    }
    if (auth.session.role !== 'admin') {
      res.status(403).json({
        error: 'admin_only',
        message: 'Only Platform Admin can use cross-school admin wallet top-up.',
      });
      return;
    }

    const s = auth.session;
    const raw = (req.body ?? {}) as { amount?: unknown; amountKes?: unknown; phone?: unknown; ref?: unknown };
    const amountNum = Number(raw.amount ?? raw.amountKes);
    const amount = Math.round(amountNum);
    const mpesaPhone = toMpesa254Phone(raw.phone);
    const refText = cleanInput(raw.ref, 40) || `MH-${s.schoolId.slice(0, 8)}`;

    if (!Number.isFinite(amountNum) || amountNum !== amount || amount < 1 || amount > 250000) {
      res.status(400).json({
        error: 'bad_amount',
        message: 'Enter a whole amount between KSh 1 and KSh 250,000.',
      });
      return;
    }
    if (!mpesaPhone) {
      res.status(400).json({
        error: 'bad_phone',
        message: 'Enter a valid Kenyan mobile number (07..., 01..., or +254...).',
      });
      return;
    }

    const daraja = getDarajaConfig();
    if (!daraja.isConfigured) {
      res.status(503).json({
        error: 'not_configured',
        missing: daraja.missing,
        message: `Safaricom M-Pesa Daraja credentials (${daraja.missing.join(', ')}) are not set on the server yet. Add them in Settings > Secrets.`,
      });
      return;
    }

    try {
      let accessToken = '';
      try {
        accessToken = await fetchDarajaAccessToken();
      } catch (authErr) {
        const msg = authErr instanceof Error ? authErr.message : 'Daraja auth failed.';
        res.status(502).json({ error: 'daraja_auth', message: msg });
        return;
      }

      const timestamp = formatDarajaTimestamp();
      const password = Buffer.from(
        `${daraja.shortcode}${daraja.passkey}${timestamp}`
      ).toString('base64');
      const callbackUrl = resolveDarajaCallbackUrl(req, daraja.callbackUrl);
      const txId = newTxId();

      const safeAccRef =
        refText.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'MwalimuHub';

      const stkRes = await fetch(daraja.endpoints.stkPushUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'MwalimuHub-Mpesa/1.0',
        },
        body: JSON.stringify({
          BusinessShortCode: daraja.shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: daraja.transactionType,
          Amount: amount,
          PartyA: mpesaPhone,
          PartyB: daraja.partyB,
          PhoneNumber: mpesaPhone,
          CallBackURL: callbackUrl,
          AccountReference: safeAccRef,
          TransactionDesc: 'Mwalimu Hub Top-Up',
        }),
      });

      const { data: stkData, errorText: stkErrText } = await parseDarajaJson(stkRes);
      const responseCode =
        typeof stkData.ResponseCode === 'string' || typeof stkData.ResponseCode === 'number'
          ? String(stkData.ResponseCode)
          : '';
      const checkoutRequestId =
        typeof stkData.CheckoutRequestID === 'string' ? stkData.CheckoutRequestID.trim() : '';
      const merchantRequestId =
        typeof stkData.MerchantRequestID === 'string' ? stkData.MerchantRequestID.trim() : null;
      const customerMessage =
        typeof stkData.CustomerMessage === 'string' ? stkData.CustomerMessage.trim() : '';

      if (!stkRes.ok || responseCode !== '0' || !checkoutRequestId) {
        res.status(502).json({
          error: 'daraja_rejected',
          message: stkErrText || 'M-Pesa rejected the STK Push request.',
        });
        return;
      }

      const txPath = `sms_tx/tx_${txId}`;
      const createdAtIso = new Date().toISOString();
      try {
        await persistWalletTxDocResilient(
          s.schoolId,
          txPath,
          {
            id: txId,
            schoolId: s.schoolId,
            type: 'topup',
            channel: 'mpesa',
            status: 'pending',
            amountKes: amount,
            checkoutRequestId,
            merchantRequestId,
            reference: `+${mpesaPhone}`,
            description: `Admin M-Pesa STK Push (+${mpesaPhone})`,
            byId: s.userId,
            byName: s.name,
            ts: Date.now(),
          },
          s.token,
          s.anonKey
        );
      } catch (persistErr) {
        console.error('Could not persist admin M-Pesa doc after STK push:', persistErr);
      }

      const localDigits = `0${mpesaPhone.slice(3)}`;
      const maskedPhone = `${localDigits.slice(0, 4)} XXX ${localDigits.slice(7)}`;
      res.json({
        ok: true,
        message: customerMessage || 'Check your phone and enter your M-Pesa PIN.',
        txn: {
          id: txId,
          school_id: s.schoolId,
          amount_kes: amount,
          phone_masked: maskedPhone,
          status: 'pending',
          checkout_request_id: checkoutRequestId,
          merchant_request_id: merchantRequestId,
          account_ref: refText,
          created_at: createdAtIso,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'M-Pesa STK Push failed.';
      res.status(502).json({ error: 'daraja_rejected', message: msg });
    }
  });

  app.post('/api/wallet/topup/mpesa/verify', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    const s = auth.session;
    const checkoutRequestId = cleanInput((req.body as { checkoutRequestId?: unknown })?.checkoutRequestId, 120);
    if (!/^[A-Za-z0-9_-]{6,120}$/.test(checkoutRequestId)) {
      res.status(400).json({ error: 'Invalid M-Pesa CheckoutRequestID.' });
      return;
    }

    try {
      const txDocs = await listSchoolCollDocs(s.schoolId, 'sms_tx', s.token, 100, s.anonKey);
      const match = txDocs.find((d) => d.body?.checkoutRequestId === checkoutRequestId);
      if (!match) {
        res.status(404).json({ error: 'Matching M-Pesa transaction not found for this school.' });
        return;
      }

      if (match.body?.status === 'completed') {
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        res.json({
          status: 'completed',
          balanceKes,
          message: 'M-Pesa payment already credited to wallet.',
        });
        return;
      }

      const daraja = getDarajaConfig();
      if (!daraja.isConfigured) {
        res.status(503).json({
          error: 'not_configured',
          missing: daraja.missing,
          message: 'M-Pesa credentials are not configured on the server.',
        });
        return;
      }

      const accessToken = await fetchDarajaAccessToken();
      const timestamp = formatDarajaTimestamp();
      const password = Buffer.from(
        `${daraja.shortcode}${daraja.passkey}${timestamp}`
      ).toString('base64');

      const queryRes = await fetch(daraja.endpoints.stkPushQueryUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'MwalimuHub-Mpesa/1.0',
        },
        body: JSON.stringify({
          BusinessShortCode: daraja.shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        }),
      });

      const { data: qData, errorText: qErrText } = await parseDarajaJson(queryRes);

      const resultCode = qData.ResultCode !== undefined ? String(qData.ResultCode) : '';
      const resultDesc = typeof qData.ResultDesc === 'string' ? qData.ResultDesc : '';
      if (resultCode === '0') {
        const amountKes = Number(match.body?.amountKes ?? 0);
        const isFirst = recordCallbackIfNew({
          gateway: 'mpesa_daraja',
          externalReference: checkoutRequestId,
          eventType: 'stk_success',
          amountKes: Number.isFinite(amountKes) ? amountKes : 0,
          gatewayFeeKes: 0,
        });
        if (!isFirst) {
          if (String(match.body?.status ?? '').toLowerCase() !== 'completed') {
            await upsertSchoolDoc(
              s.schoolId,
              match.path,
              'sms_tx',
              {
                status: 'completed',
                completedAt: Date.now(),
                resultDesc: resultDesc || 'Confirmed',
              },
              s.token,
              s.anonKey
            );
          }
          const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
          res.json({
            status: 'completed',
            balanceKes,
            message: 'M-Pesa payment already credited to wallet.',
          });
          return;
        }

        await upsertSchoolDoc(
          s.schoolId,
          match.path,
          'sms_tx',
          {
            status: 'completed',
            completedAt: Date.now(),
            resultDesc: resultDesc || 'Confirmed',
          },
          s.token,
          s.anonKey
        );
        const balanceKes =
          Number.isFinite(amountKes) && amountKes > 0
            ? await adjustWalletBalanceKes(s.schoolId, amountKes, s.token, s.anonKey)
            : await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        if (Number.isFinite(amountKes) && amountKes > 0) {
          recordWalletDepositLiability({
            txId: String(match.body?.id ?? checkoutRequestId),
            accountType: match.body?.walletType === 'teacher' ? 'teacher' : 'school',
            schoolId: s.schoolId,
            userId: typeof match.body?.byId === 'string' ? match.body.byId : null,
            amountKes,
            channel: 'M-Pesa Daraja',
          });
        }
        res.json({
          status: 'completed',
          balanceKes,
          message: `Credited ${amountKes} KES to SMS wallet.`,
        });
        return;
      }

      if (resultCode && resultCode !== '0') {
        await upsertSchoolDoc(
          s.schoolId,
          match.path,
          'sms_tx',
          {
            status: 'failed',
            resultDesc: resultDesc || 'Cancelled or failed',
          },
          s.token,
          s.anonKey
        );
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        res.json({
          status: 'failed',
          balanceKes,
          message: resultDesc || 'M-Pesa payment was cancelled or failed.',
        });
        return;
      }

      const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
      res.json({
        status: 'pending',
        balanceKes,
        message: qErrText || 'Still waiting for M-Pesa confirmation. Try again in a moment.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify M-Pesa payment.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/wallet/mpesa/callback', async (req: Request, res: Response) => {
    const stkCallback = (req.body as {
      Body?: {
        stkCallback?: {
          CheckoutRequestID?: unknown;
          ResultCode?: unknown;
          ResultDesc?: unknown;
          CallbackMetadata?: { Item?: Array<{ Name?: unknown; Value?: unknown }> };
        };
      };
    })?.Body?.stkCallback;

    const checkoutRequestId =
      typeof stkCallback?.CheckoutRequestID === 'string'
        ? stkCallback.CheckoutRequestID.trim()
        : '';
    const resultCodeRaw = stkCallback?.ResultCode;
    const resultCode =
      resultCodeRaw !== undefined && resultCodeRaw !== null ? String(resultCodeRaw).trim() : '';
    const resultDesc =
      typeof stkCallback?.ResultDesc === 'string' ? stkCallback.ResultDesc.trim().slice(0, 240) : '';

    // Acknowledge Safaricom immediately so callbacks never time out, then settle idempotently if service key exists.
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!checkoutRequestId || !serviceKey) {
      return;
    }

    try {
      const items = Array.isArray(stkCallback?.CallbackMetadata?.Item)
        ? stkCallback.CallbackMetadata.Item
        : [];
      const metaReceiptItem = items.find((item) => item?.Name === 'MpesaReceiptNumber');
      const mpesaReceipt =
        typeof metaReceiptItem?.Value === 'string' ? metaReceiptItem.Value.trim().slice(0, 40) : '';

      const lookupUrl =
        `${SUPABASE_URL}/rest/v1/docs?coll=eq.sms_tx&body->>checkoutRequestId=eq.${encodeURIComponent(checkoutRequestId)}&select=school,path,body&limit=1`;
      const lookupRes = await fetch(lookupUrl, {
        headers: supabaseHeaders(serviceKey, SUPABASE_ANON_KEY, true),
      });
      if (!lookupRes.ok) return;

      const rows = (await lookupRes.json()) as Array<{
        school?: string;
        path?: string;
        body?: Record<string, unknown>;
      }>;
      const match = rows[0];
      if (!match?.school || !match?.path) return;

      const currentStatus = String(match.body?.status ?? '').toLowerCase();
      if (currentStatus === 'completed') return;

      if (resultCode === '0') {
        const amountKes = Number(match.body?.amountKes ?? 0);
        const isFirst = recordCallbackIfNew({
          gateway: 'mpesa_daraja',
          externalReference: checkoutRequestId,
          eventType: 'stk_success',
          amountKes: Number.isFinite(amountKes) ? amountKes : 0,
          gatewayFeeKes: 0,
        });
        if (!isFirst) {
          if (currentStatus !== 'completed') {
            await upsertSchoolDoc(
              match.school,
              match.path,
              'sms_tx',
              {
                status: 'completed',
                completedAt: Date.now(),
                resultDesc: resultDesc || 'Confirmed',
                ...(mpesaReceipt ? { mpesaReceipt } : {}),
              },
              serviceKey,
              SUPABASE_ANON_KEY,
              true
            );
          }
          return;
        }

        await upsertSchoolDoc(
          match.school,
          match.path,
          'sms_tx',
          {
            status: 'completed',
            completedAt: Date.now(),
            resultDesc: resultDesc || 'Confirmed',
            ...(mpesaReceipt ? { mpesaReceipt } : {}),
          },
          serviceKey,
          SUPABASE_ANON_KEY,
          true
        );
        if (Number.isFinite(amountKes) && amountKes > 0) {
          await adjustWalletBalanceKes(
            match.school,
            amountKes,
            serviceKey,
            SUPABASE_ANON_KEY,
            true
          );
          recordWalletDepositLiability({
            txId: String(match.body?.id ?? checkoutRequestId),
            accountType: match.body?.walletType === 'teacher' ? 'teacher' : 'school',
            schoolId: match.school,
            userId: typeof match.body?.byId === 'string' ? match.body.byId : null,
            amountKes,
            channel: 'M-Pesa Daraja',
          });
        }
      } else if (resultCode) {
        await upsertSchoolDoc(
          match.school,
          match.path,
          'sms_tx',
          {
            status: resultCode === '1032' ? 'cancelled' : 'failed',
            resultDesc: resultDesc || 'Cancelled or failed',
          },
          serviceKey,
          SUPABASE_ANON_KEY,
          true
        );
      }
    } catch {
      // Callback already acked cleanly; UI verification polling handles recovery
    }
  });

  app.post('/api/wallet/topup/paystack', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    const s = auth.session;
    const raw = (req.body ?? {}) as { amountKes?: unknown; email?: unknown };
    const amountKes = Math.round(Number(raw.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 50 || amountKes > 500000) {
      res.status(400).json({ error: 'Paystack top-up amount must be between 50 and 500,000 KES.' });
      return;
    }

    const suppliedEmail = cleanInput(raw.email, 160);
    const receiptEmail = suppliedEmail || s.email || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(receiptEmail)) {
      res.status(400).json({ error: 'Enter a valid email address for your Paystack receipt.' });
      return;
    }

    const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!paystackKey) {
      res.status(503).json({
        error:
          'Paystack secret key (PAYSTACK_SECRET_KEY) is not configured on the server yet. Add it in Settings > Secrets, or use M-Pesa.',
      });
      return;
    }

    try {
      const origin = resolveAppOrigin(req);
      const txId = newTxId();
      const reference = `mh_ps_${txId}`;
      const callbackUrl = `${origin}/teach/communications?tab=sms&paystack_ref=${encodeURIComponent(reference)}`;

      const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paystackKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: receiptEmail,
          amount: amountKes * 100,
          currency: 'KES',
          reference,
          callback_url: callbackUrl,
          channels: ['card', 'mobile_money', 'bank', 'bank_transfer'],
          metadata: {
            schoolId: s.schoolId,
            txId,
            userId: s.userId,
          },
        }),
      });

      const psJson = (await psRes.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url?: string;
          reference?: string;
        };
      };

      const authUrl = psJson.data?.authorization_url || '';
      if (!psRes.ok || !psJson.status || !authUrl.startsWith('https://')) {
        res.status(502).json({
          error: psJson.message || 'Could not initialize Paystack checkout.',
        });
        return;
      }

      const finalRef = psJson.data?.reference || reference;
      await upsertSchoolDoc(
        s.schoolId,
        `sms_tx/tx_${txId}`,
        'sms_tx',
        {
          id: txId,
          schoolId: s.schoolId,
          type: 'topup',
          channel: 'paystack',
          status: 'pending',
          amountKes,
          paystackReference: finalRef,
          reference: finalRef,
          description: `Paystack Top-Up (${receiptEmail})`,
          byId: s.userId,
          byName: s.name,
          ts: Date.now(),
        },
        s.token,
        s.anonKey
      );

      res.json({
        txId,
        reference: finalRef,
        authorizationUrl: authUrl,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Paystack checkout initialization failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/wallet/topup/paystack/verify', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }

    const s = auth.session;
    const reference = cleanInput((req.body as { reference?: unknown })?.reference, 120);
    if (!/^[A-Za-z0-9_-]{6,120}$/.test(reference)) {
      res.status(400).json({ error: 'Invalid Paystack transaction reference.' });
      return;
    }

    const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!paystackKey) {
      res.status(503).json({ error: 'Paystack is not configured on the server.' });
      return;
    }

    try {
      const txDocs = await listSchoolCollDocs(s.schoolId, 'sms_tx', s.token, 100, s.anonKey);
      const match = txDocs.find(
        (d) => d.body?.paystackReference === reference || d.body?.reference === reference
      );
      if (!match) {
        res.status(404).json({ error: 'Matching Paystack top-up record not found for this school.' });
        return;
      }

      const expectedKes = Number(match.body?.amountKes ?? 0);
      if (match.body?.status === 'completed') {
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        res.json({
          status: 'completed',
          balanceKes,
          amountKes: expectedKes,
          message: 'Paystack payment already credited to wallet.',
        });
        return;
      }

      const psRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${paystackKey}` },
        }
      );
      const psData = (await psRes.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status?: string;
          amount?: number;
          currency?: string;
          gateway_response?: string;
          metadata?: { schoolId?: string };
        };
      };

      if (!psRes.ok || !psData.status || !psData.data) {
        res.status(502).json({
          error: psData.message || 'Could not verify Paystack payment status.',
        });
        return;
      }

      if (psData.data.metadata?.schoolId && psData.data.metadata.schoolId !== s.schoolId) {
        res.status(403).json({ error: 'Paystack payment does not belong to this school.' });
        return;
      }

      const txStatus = String(psData.data.status || '').toLowerCase();
      if (txStatus === 'success') {
        const paidKes = Math.floor(Number(psData.data.amount ?? 0) / 100);
        if (psData.data.currency && psData.data.currency !== 'KES') {
          res.status(400).json({ error: 'Unexpected payment currency returned from Paystack.' });
          return;
        }
        const creditKes = Math.min(expectedKes, paidKes);
        if (!Number.isFinite(creditKes) || creditKes <= 0) {
          res.status(400).json({ error: 'Verified Paystack payment amount is invalid.' });
          return;
        }

        const isFirst = recordCallbackIfNew({
          gateway: 'paystack',
          externalReference: reference,
          eventType: 'charge_verify_success',
          amountKes: creditKes,
          gatewayFeeKes: roundMoney(creditKes * 0.029),
        });
        if (!isFirst) {
          const latestBal = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
          res.json({
            status: 'completed',
            balanceKes: latestBal,
            amountKes: creditKes,
            message: 'Paystack payment already processed and credited.',
          });
          return;
        }

        await upsertSchoolDoc(
          s.schoolId,
          match.path,
          'sms_tx',
          {
            status: 'completed',
            completedAt: Date.now(),
            resultDesc: psData.data.gateway_response || 'Approved',
          },
          s.token,
          s.anonKey
        );
        const balanceKes = await adjustWalletBalanceKes(s.schoolId, creditKes, s.token, s.anonKey);
        recordWalletDepositLiability({
          txId: String(match.body?.id ?? reference),
          accountType: match.body?.walletType === 'teacher' ? 'teacher' : 'school',
          schoolId: s.schoolId,
          userId: s.userId,
          amountKes: creditKes,
          gatewayFeeKes: roundMoney(creditKes * 0.029),
          channel: 'Paystack',
        });
        res.json({
          status: 'completed',
          balanceKes,
          amountKes: creditKes,
          message: `Credited KES ${creditKes} via Paystack.`,
        });
        return;
      }

      if (txStatus === 'failed' || txStatus === 'abandoned' || txStatus === 'reversed') {
        await upsertSchoolDoc(
          s.schoolId,
          match.path,
          'sms_tx',
          {
            status: 'failed',
            resultDesc: psData.data.gateway_response || txStatus,
          },
          s.token,
          s.anonKey
        );
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        res.json({
          status: 'failed',
          balanceKes,
          amountKes: expectedKes,
          message: psData.data.gateway_response || `Paystack payment ${txStatus}.`,
        });
        return;
      }

      const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
      res.json({
        status: 'pending',
        balanceKes,
        amountKes: expectedKes,
        message: 'Paystack payment is still pending.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify Paystack payment.';
      res.status(502).json({ error: msg });
    }
  });

  // [3b] Central Monetisation Engine & Super Admin Financial Control Centre routes
  app.get('/api/monetisation/pricing', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    res.json({
      pricing: getPricingCatalogue(),
      activeSmsProvider: getActiveSmsProvider(),
    });
  });

  app.get('/api/monetisation/pricing/history', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can view pricing change history.' });
      return;
    }
    const store = loadMonetisationStore();
    res.json({ history: store.pricingHistory.slice(0, 200) });
  });

  app.post('/api/monetisation/pricing', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can create paid services.' });
      return;
    }
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const serviceKey = cleanInput(body.serviceKey, 64);
      if (!serviceKey) {
        res.status(400).json({ error: 'Enter a valid service key.' });
        return;
      }
      const saved = upsertPricingConfig({
        serviceKey,
        patch: body,
        actorId: auth.user.userId,
        actorName: auth.user.name || 'Platform Admin',
        reason: cleanInput(body.reason, 160) || 'Service created',
      });
      res.status(201).json({ service: saved, pricing: getPricingCatalogue() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not save service pricing.' });
    }
  });

  app.put('/api/monetisation/pricing/:serviceKey', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can modify platform pricing.' });
      return;
    }
    try {
      const serviceKey = cleanInput(req.params.serviceKey, 64);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const saved = upsertPricingConfig({
        serviceKey,
        patch: body,
        actorId: auth.user.userId,
        actorName: auth.user.name || 'Platform Admin',
        reason: cleanInput(body.reason, 160) || 'Pricing updated by Platform Admin',
      });
      res.json({ service: saved, pricing: getPricingCatalogue() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update pricing.' });
    }
  });

  app.get('/api/monetisation/providers', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can view SMS provider configuration.' });
      return;
    }
    const atCfg = getAfricasTalkingConfig();
    res.json({
      routingStrategy: 'cheapest_eligible',
      providers: listSmsProvidersSanitized(),
      secretStatus: {
        texinConfigured: getTexinConfig().configured,
        africasTalkingConfigured: Boolean(atCfg.username && atCfg.apiKey),
        beepConfigured: getBeepAfricaEnvConfig().configured,
      },
    });
  });

  app.put('/api/monetisation/providers/:providerKey', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can update SMS provider settings.' });
      return;
    }
    try {
      const providerKey = cleanInput(req.params.providerKey, 48);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const saved = upsertSmsProviderConfig({
        providerKey,
        patch: body,
        actorName: auth.user.name || 'Platform Admin',
      });
      res.json({ provider: saved, providers: listSmsProvidersSanitized() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update provider.' });
    }
  });

  // Texin BulkSMS admin testing sequence: check secret -> test_connection -> get_balance -> get_sender_ids
  app.post('/api/monetisation/providers/texin/test-connection', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can run SMS provider diagnostics.' });
      return;
    }

    const steps: TexinConnectionTestStep[] = [];
    const checkedAt = new Date().toISOString();
    const cfg = getTexinConfig();

    steps.push({
      step: 'secret_check',
      label: 'Server Secret Check',
      ok: cfg.configured,
      message: cfg.configured
        ? 'TEXIN_API_KEY is configured in server environment.'
        : 'TEXIN_API_KEY is missing. Add your rotated key in AI Studio → Settings → Secrets.',
    });

    if (!cfg.configured) {
      updateSmsProviderHealth({
        providerKey: 'texin',
        apiHealth: 'unknown',
        connectionStatus: 'missing_secret',
        lastTestOk: false,
        lastError: 'TEXIN_API_KEY is not configured in server secrets.',
      });
      recordSmsProviderTransaction({
        providerKey: 'texin',
        providerName: 'Texin',
        operation: 'test_connection',
        ok: false,
        simulationMode: false,
        acceptanceUncertain: false,
        errorClass: 'not_configured',
        summary: 'Connection sequence skipped: TEXIN_API_KEY is not configured.',
        actorName: auth.user.name || 'Platform Admin',
      });
      res.json({
        ok: false,
        configured: false,
        balanceKes: null,
        currency: 'KES',
        senderIds: [],
        defaultSenderId: null,
        simulationModeDetected: false,
        steps,
        testedAt: checkedAt,
        provider: getSmsProviderByKey('texin'),
      });
      return;
    }

    const conn = await texinTestConnection();
    steps.push({
      step: 'test_connection',
      label: 'API Connectivity (GET /api/test_connection)',
      ok: conn.ok,
      httpStatus: conn.httpStatus,
      message: conn.message,
    });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'test_connection',
      ok: conn.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      errorClass: conn.errorClass ?? undefined,
      summary: conn.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const bal = await texinGetBalance();
    steps.push({
      step: 'get_balance',
      label: 'Account Balance (POST /api/get_balance)',
      ok: bal.ok,
      httpStatus: bal.httpStatus,
      message: bal.ok && bal.balanceKes !== null
        ? `Available Texin balance: ${bal.currency} ${bal.balanceKes.toFixed(2)}`
        : bal.message,
    });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'get_balance',
      ok: bal.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      balanceAfterKes: bal.balanceKes,
      errorClass: bal.errorClass ?? undefined,
      summary: bal.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const senders = await texinGetSenderIds();
    steps.push({
      step: 'get_sender_ids',
      label: 'Sender IDs (POST /api/get_sender_ids)',
      ok: senders.ok,
      httpStatus: senders.httpStatus,
      message: senders.ok
        ? senders.senderIds.length > 0
          ? `Approved sender ID(s): ${senders.senderIds.join(', ')}`
          : senders.message
        : senders.message,
    });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'get_sender_ids',
      ok: senders.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      errorClass: senders.errorClass ?? undefined,
      summary: senders.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const allOk = conn.ok && bal.ok && senders.ok;
    const isAuthError = bal.errorClass === 'auth_error' || senders.errorClass === 'auth_error' || conn.errorClass === 'auth_error';
    const firstFailure = steps.find((s) => !s.ok)?.message ?? null;

    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'texin',
      apiHealth: allOk ? 'healthy' : isAuthError ? 'auth_error' : conn.ok ? 'degraded' : 'down',
      connectionStatus: allOk ? 'connected' : 'error',
      ...(bal.balanceKes !== null ? { lastBalanceKes: bal.balanceKes } : {}),
      lastTestOk: allOk,
      lastError: allOk ? null : firstFailure,
      ...(senders.senderIds.length > 0 ? { availableSenderIds: senders.senderIds } : {}),
      ...(senders.defaultSenderId ? { senderId: senders.defaultSenderId } : {}),
    });

    res.json({
      ok: allOk,
      configured: true,
      balanceKes: bal.balanceKes,
      currency: bal.currency || 'KES',
      senderIds: senders.senderIds,
      defaultSenderId: senders.defaultSenderId ?? null,
      simulationModeDetected: Boolean(updatedProvider?.simulationModeDetected),
      steps,
      testedAt: checkedAt,
      provider: updatedProvider,
    });
  });

  app.post('/api/monetisation/providers/texin/balance', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can refresh provider balance.' });
      return;
    }

    const bal = await texinGetBalance();
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'get_balance',
      ok: bal.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      balanceAfterKes: bal.balanceKes,
      errorClass: bal.errorClass ?? undefined,
      summary: bal.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'texin',
      ...(bal.balanceKes !== null ? { lastBalanceKes: bal.balanceKes } : {}),
      apiHealth: bal.ok ? 'healthy' : bal.errorClass === 'auth_error' ? 'auth_error' : 'degraded',
      connectionStatus:
        bal.errorClass === 'not_configured'
          ? 'missing_secret'
          : bal.ok
          ? 'connected'
          : 'error',
      lastError: bal.ok ? null : bal.message,
    });

    res.status(bal.ok ? 200 : bal.errorClass === 'not_configured' ? 503 : 502).json({
      ...bal,
      provider: updatedProvider,
    });
  });

  // Controlled single live SMS test — requires explicit admin confirmation.
  // Recorded under exempt `system_verification` in platform-funded systemSmsLedger (KSh 0 customer deduction).
  app.post('/api/monetisation/providers/texin/live-test', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can run a live SMS test.' });
      return;
    }

    const raw = (req.body ?? {}) as {
      confirmed?: unknown;
      recipient?: unknown;
      message?: unknown;
      senderId?: unknown;
    };
    if (raw.confirmed !== true) {
      res.status(400).json({
        error: 'Explicit administrator confirmation is required before sending a live test SMS.',
      });
      return;
    }
    const recipient = toTexinRecipient(raw.recipient);
    if (!recipient) {
      res.status(400).json({
        error: 'Enter a valid Kenyan test phone number (e.g. 0712345678 or 254712345678).',
      });
      return;
    }
    const cfg = getTexinConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'TEXIN_API_KEY is not configured in server secrets. Add it in AI Studio → Settings → Secrets first.',
      });
      return;
    }

    const message =
      cleanInput(raw.message, 160) ||
      `Mwalimu Hub Texin verification test (${new Date().toISOString().slice(11, 16)} UTC).`;
    const texinProvider = getSmsProviderByKey('texin');
    const senderId = cleanInput(raw.senderId, 20) || texinProvider?.senderId || cfg.senderId || 'Texin';

    const rateCheck = checkSystemSmsRateLimit({ categoryKey: 'system_verification', recipient });
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: rateCheck.reason || 'Test SMS rate limit exceeded. Wait before retrying.',
      });
      return;
    }

    const dispatch = await dispatchSmsViaProvider({
      provider: texinProvider ?? {
        providerKey: 'texin',
        displayName: 'Texin',
        isActive: false,
        defaultTariffKes: 0.29,
        networkRates: { safaricom: 0.29, airtel: 0.29, telkom: 0.29, other: 0.29 },
        supportsBalanceApi: true,
        senderId,
        secretEnvPrefix: 'TEXIN_',
        volumeTiers: [],
        updatedAt: new Date().toISOString(),
        updatedByName: 'System',
      },
      recipients: [recipient],
      message,
      senderId,
    });

    const txId = newTxId();
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'live_test',
      txId,
      ok: dispatch.ok && !dispatch.simulationMode,
      providerMessageId: dispatch.messageId,
      unitsUsed: dispatch.unitsUsed,
      costKes: dispatch.costKes,
      balanceAfterKes: dispatch.newBalanceKes,
      simulationMode: dispatch.simulationMode,
      acceptanceUncertain: dispatch.acceptanceUncertain,
      errorClass: dispatch.errorClass ?? undefined,
      summary: `Controlled live test: ${dispatch.message}`,
      actorName: auth.user.name || 'Platform Admin',
    });

    const estSegments = estimateSmsSegmentsDetail(message).segments;
    const actualUnits = dispatch.unitsUsed && dispatch.unitsUsed > 0 ? dispatch.unitsUsed : estSegments;
    const actualCost = dispatch.costKes !== null ? dispatch.costKes : roundMoney(actualUnits * (texinProvider?.defaultTariffKes ?? 0.29));

    recordExemptSystemSmsEvent({
      txId,
      reference: `TEXIN-TEST-${txId}`,
      category: 'system_verification',
      recipient,
      providerKey: 'texin',
      providerName: 'Texin',
      segments: actualUnits,
      providerUnitTariffKes: actualUnits > 0 ? roundMoney(actualCost / actualUnits) : 0.29,
      actualProviderCostKes: dispatch.simulationMode ? 0 : actualCost,
      providerMessageId: dispatch.messageId,
      deliveryStatus: dispatch.deliveryStatus,
      simulationMode: dispatch.simulationMode,
      status: dispatch.simulationMode
        ? 'simulation'
        : dispatch.acceptanceUncertain
        ? 'pending_reconciliation'
        : dispatch.ok
        ? 'sent'
        : 'failed',
      ...(!dispatch.ok ? { failureReason: dispatch.message } : {}),
    });

    // CRITICAL: NEVER mark liveTestPassed when simulation_mode is true or acceptance is uncertain!
    const realLivePass = dispatch.ok && !dispatch.simulationMode && !dispatch.acceptanceUncertain;
    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'texin',
      ...(dispatch.newBalanceKes !== null ? { lastBalanceKes: dispatch.newBalanceKes } : {}),
      ...(realLivePass ? { liveTestPassed: true, liveTestMessageId: dispatch.messageId } : {}),
      simulationModeDetected: dispatch.simulationMode,
      apiHealth: realLivePass ? 'healthy' : 'degraded',
      connectionStatus: 'connected',
      lastError: realLivePass ? null : dispatch.message,
    });

    let deliveryCheck = null;
    if (dispatch.messageId && realLivePass) {
      deliveryCheck = await texinCheckStatus({ messageId: dispatch.messageId });
      recordSmsProviderTransaction({
        providerKey: 'texin',
        providerName: 'Texin',
        operation: 'check_status',
        txId,
        ok: deliveryCheck.ok,
        providerMessageId: dispatch.messageId,
        unitsUsed: deliveryCheck.unitsUsed,
        costKes: deliveryCheck.costKes,
        simulationMode: deliveryCheck.simulationMode,
        acceptanceUncertain: false,
        errorClass: deliveryCheck.errorClass ?? undefined,
        summary: `Post-test check: ${deliveryCheck.providerStatusText}`,
        actorName: auth.user.name || 'Platform Admin',
      });
      if (deliveryCheck.ok) {
        updateSmsRecordDeliveryStatus({
          providerKey: 'texin',
          providerMessageId: dispatch.messageId,
          deliveryStatus: deliveryCheck.status === 'unknown' ? 'submitted' : deliveryCheck.status,
          unitsUsed: deliveryCheck.unitsUsed,
          costKes: deliveryCheck.costKes,
          simulationMode: deliveryCheck.simulationMode,
        });
      }
    }

    const recipientMasked = `${recipient.slice(0, 6)}****${recipient.slice(-2)}`;

    res.status(realLivePass ? 200 : dispatch.simulationMode ? 200 : dispatch.acceptanceUncertain ? 504 : 502).json({
      ok: realLivePass,
      simulationMode: dispatch.simulationMode,
      liveTestPassed: realLivePass,
      recipientMasked,
      messageId: dispatch.messageId,
      unitsUsed: dispatch.unitsUsed,
      providerCostKes: dispatch.costKes,
      newBalanceKes: dispatch.newBalanceKes,
      deliveryStatus: deliveryCheck?.status && deliveryCheck.status !== 'unknown'
        ? deliveryCheck.status
        : dispatch.deliveryStatus,
      billingTreatment: 'Exempt system verification (platform-funded ledger; KSh 0.00 customer deduction)',
      customerChargedKes: 0,
      message: dispatch.simulationMode
        ? 'Texin responded in SIMULATION MODE. This does NOT count as a real SMS delivery or live test pass.'
        : dispatch.message,
      provider: updatedProvider,
      providerKey: 'texin',
      acceptanceUncertain: dispatch.acceptanceUncertain,
      txId,
    });
  });

  app.post('/api/monetisation/providers/:providerKey/check-status', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can check provider delivery status.' });
      return;
    }

    const providerKey = cleanInput(req.params.providerKey, 48).toLowerCase();
    const messageId = cleanInput((req.body as { messageId?: unknown })?.messageId, 120);
    if (!messageId) {
      res.status(400).json({ error: 'Provide a valid provider message ID.' });
      return;
    }

    if (providerKey !== 'texin') {
      res.status(400).json({ error: `Delivery status lookup is not yet supported for "${providerKey}".` });
      return;
    }

    const result = await texinCheckStatus({ messageId });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'check_status',
      ok: result.ok,
      providerMessageId: messageId,
      unitsUsed: result.unitsUsed,
      costKes: result.costKes,
      simulationMode: result.simulationMode,
      acceptanceUncertain: false,
      errorClass: result.errorClass ?? undefined,
      summary: result.providerStatusText,
      actorName: auth.user.name || 'Platform Admin',
    });

    if (result.ok && result.status !== 'unknown') {
      updateSmsRecordDeliveryStatus({
        providerKey: 'texin',
        providerMessageId: messageId,
        deliveryStatus: result.status,
        unitsUsed: result.unitsUsed,
        costKes: result.costKes,
        simulationMode: result.simulationMode,
      });
    }

    res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/monetisation/providers/:providerKey/approve-production', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can approve providers for production.' });
      return;
    }

    try {
      const providerKey = cleanInput(req.params.providerKey, 48);
      const enableImmediately = (req.body as { enableImmediately?: unknown })?.enableImmediately !== false;
      const approved = approveSmsProviderForProduction({
        providerKey,
        actorName: auth.user.name || 'Platform Admin',
        enableImmediately,
      });
      res.json({ provider: approved, providers: listSmsProvidersSanitized() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not approve provider.' });
    }
  });

  app.post('/api/monetisation/providers/texin/topup', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can top up the Texin provider account.' });
      return;
    }

    const raw = (req.body ?? {}) as { phone?: unknown; amountKes?: unknown; confirmed?: unknown };
    if (raw.confirmed !== true) {
      res.status(400).json({ error: 'Confirm the Texin account top-up amount and phone number first.' });
      return;
    }
    const result = await texinInitiateTopup({
      phone: String(raw.phone ?? ''),
      amountKes: Number(raw.amountKes),
    });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'topup',
      ok: result.ok,
      costKes: result.amountKes,
      simulationMode: false,
      acceptanceUncertain: false,
      errorClass: result.errorClass ?? undefined,
      summary: result.message,
      actorName: auth.user.name || 'Platform Admin',
    });
    res.status(result.ok ? 200 : result.httpStatus || 502).json(result);
  });

  app.post('/api/monetisation/providers/texin/topup-status', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can check Texin top-up status.' });
      return;
    }

    const reference = cleanInput((req.body as { reference?: unknown })?.reference, 120);
    if (!reference) {
      res.status(400).json({ error: 'Provide a valid Texin top-up reference.' });
      return;
    }
    const result = await texinCheckTopupStatus({ reference });
    recordSmsProviderTransaction({
      providerKey: 'texin',
      providerName: 'Texin',
      operation: 'check_topup_status',
      ok: result.ok,
      costKes: result.amountKes,
      simulationMode: false,
      acceptanceUncertain: false,
      errorClass: result.errorClass ?? undefined,
      summary: result.message,
      actorName: auth.user.name || 'Platform Admin',
    });
    res.status(result.ok ? 200 : result.httpStatus || 502).json(result);
  });

  // Beep Africa SMS API v1 diagnostics, balance refresh, and controlled single live SMS test
  app.post('/api/monetisation/providers/beep_africa/test-connection', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can run SMS provider diagnostics.' });
      return;
    }

    const steps: TexinConnectionTestStep[] = [];
    const checkedAt = new Date().toISOString();
    const cfg = getBeepAfricaEnvConfig();

    steps.push({
      step: 'secret_check',
      label: 'Server Secret Check',
      ok: cfg.configured,
      message: cfg.configured
        ? 'BEEP_API_KEY is configured in server environment.'
        : 'BEEP_API_KEY is missing. Add your Beep Africa API key in AI Studio → Settings → Secrets.',
    });

    if (!cfg.configured) {
      updateSmsProviderHealth({
        providerKey: 'beep_africa',
        apiHealth: 'unknown',
        connectionStatus: 'missing_secret',
        lastTestOk: false,
        lastError: 'BEEP_API_KEY is not configured in server secrets.',
      });
      recordSmsProviderTransaction({
        providerKey: 'beep_africa',
        providerName: 'Beep Africa',
        operation: 'test_connection',
        ok: false,
        simulationMode: false,
        acceptanceUncertain: false,
        errorClass: 'not_configured',
        summary: 'Beep Africa connection check skipped: BEEP_API_KEY is not configured.',
        actorName: auth.user.name || 'Platform Admin',
      });
      res.json({
        ok: false,
        configured: false,
        balanceKes: null,
        currency: 'KES',
        senderIds: cfg.senderId ? [cfg.senderId] : [],
        defaultSenderId: cfg.senderId || null,
        simulationModeDetected: false,
        steps,
        testedAt: checkedAt,
        provider: getSmsProviderByKey('beep_africa'),
      });
      return;
    }

    const conn = await beepTestConnection();
    steps.push({
      step: 'account_readstatus',
      label: 'Account Status & Balance (POST /SMSApi/account/readstatus)',
      ok: conn.ok,
      httpStatus: conn.httpStatus,
      message: conn.message,
    });
    recordSmsProviderTransaction({
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      operation: 'test_connection',
      ok: conn.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      balanceAfterKes: conn.balanceKes,
      errorClass: conn.errorClass ?? undefined,
      summary: conn.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const isAuthError = conn.errorClass === 'auth_error';
    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'beep_africa',
      apiHealth: conn.ok ? 'healthy' : isAuthError ? 'auth_error' : 'degraded',
      connectionStatus: conn.ok ? 'connected' : 'error',
      ...(conn.balanceKes !== null ? { lastBalanceKes: conn.balanceKes } : {}),
      lastTestOk: conn.ok,
      lastError: conn.ok ? null : conn.message,
      ...(cfg.senderId ? { senderId: cfg.senderId, availableSenderIds: [cfg.senderId] } : {}),
    });

    res.json({
      ok: conn.ok,
      configured: true,
      balanceKes: conn.balanceKes,
      currency: conn.currency || 'KES',
      senderIds: cfg.senderId ? [cfg.senderId] : [],
      defaultSenderId: cfg.senderId || null,
      simulationModeDetected: false,
      steps,
      testedAt: checkedAt,
      provider: updatedProvider,
    });
  });

  app.post('/api/monetisation/providers/beep_africa/balance', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can refresh provider balance.' });
      return;
    }

    const bal = await beepGetBalance();
    recordSmsProviderTransaction({
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      operation: 'get_balance',
      ok: bal.ok,
      simulationMode: false,
      acceptanceUncertain: false,
      balanceAfterKes: bal.balanceKes,
      errorClass: bal.errorClass ?? undefined,
      summary: bal.message,
      actorName: auth.user.name || 'Platform Admin',
    });

    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'beep_africa',
      ...(bal.balanceKes !== null ? { lastBalanceKes: bal.balanceKes } : {}),
      apiHealth: bal.ok ? 'healthy' : bal.errorClass === 'auth_error' ? 'auth_error' : 'degraded',
      connectionStatus:
        bal.errorClass === 'not_configured'
          ? 'missing_secret'
          : bal.ok
          ? 'connected'
          : 'error',
      lastError: bal.ok ? null : bal.message,
    });

    res.status(bal.ok ? 200 : bal.errorClass === 'not_configured' ? 503 : 502).json({
      ...bal,
      provider: updatedProvider,
    });
  });

  app.post('/api/monetisation/providers/beep_africa/live-test', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can run a live SMS test.' });
      return;
    }

    const raw = (req.body ?? {}) as {
      confirmed?: unknown;
      recipient?: unknown;
      message?: unknown;
      senderId?: unknown;
    };
    if (raw.confirmed !== true) {
      res.status(400).json({
        error: 'Explicit administrator confirmation is required before sending a live test SMS.',
      });
      return;
    }
    const recipient = toTexinRecipient(raw.recipient);
    if (!recipient) {
      res.status(400).json({
        error: 'Enter a valid Kenyan test phone number (e.g. 0712345678 or 254712345678).',
      });
      return;
    }
    const cfg = getBeepAfricaEnvConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'BEEP_API_KEY is not configured in server secrets. Add it in AI Studio → Settings → Secrets first.',
      });
      return;
    }

    const message =
      cleanInput(raw.message, 160) ||
      `Mwalimu Hub Beep Africa verification test (${new Date().toISOString().slice(11, 16)} UTC).`;
    const beepProvider = getSmsProviderByKey('beep_africa');
    const senderId = cleanInput(raw.senderId, 20) || beepProvider?.senderId || cfg.senderId || '';

    const rateCheck = checkSystemSmsRateLimit({ categoryKey: 'system_verification', recipient });
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: rateCheck.reason || 'Test SMS rate limit exceeded. Wait before retrying.',
      });
      return;
    }

    const dispatch = await dispatchSmsViaProvider({
      provider: beepProvider ?? {
        providerKey: 'beep_africa',
        displayName: 'Beep Africa',
        isActive: false,
        defaultTariffKes: 0.35,
        networkRates: { safaricom: 0.35, airtel: 0.35, telkom: 0.35, other: 0.35 },
        supportsBalanceApi: true,
        senderId,
        secretEnvPrefix: 'BEEP_',
        volumeTiers: [],
        updatedAt: new Date().toISOString(),
        updatedByName: 'System',
      },
      recipients: [recipient],
      message,
      senderId: senderId || undefined,
    });

    const txId = newTxId();
    recordSmsProviderTransaction({
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      operation: 'live_test',
      txId,
      ok: dispatch.ok && !dispatch.simulationMode,
      providerMessageId: dispatch.messageId,
      unitsUsed: dispatch.unitsUsed,
      costKes: dispatch.costKes,
      balanceAfterKes: dispatch.newBalanceKes,
      simulationMode: dispatch.simulationMode,
      acceptanceUncertain: dispatch.acceptanceUncertain,
      errorClass: dispatch.errorClass ?? undefined,
      summary: `Controlled live test: ${dispatch.message}`,
      actorName: auth.user.name || 'Platform Admin',
    });

    const estSegments = estimateSmsSegmentsDetail(message).segments;
    const actualUnits = dispatch.unitsUsed && dispatch.unitsUsed > 0 ? dispatch.unitsUsed : estSegments;
    const actualCost =
      dispatch.costKes !== null
        ? dispatch.costKes
        : roundMoney(actualUnits * (beepProvider?.defaultTariffKes ?? 0.35));

    recordExemptSystemSmsEvent({
      txId,
      reference: `BEEP-TEST-${txId}`,
      category: 'system_verification',
      recipient,
      providerKey: 'beep_africa',
      providerName: 'Beep Africa',
      segments: actualUnits,
      providerUnitTariffKes: actualUnits > 0 ? roundMoney(actualCost / actualUnits) : 0.35,
      actualProviderCostKes: dispatch.simulationMode ? 0 : actualCost,
      providerMessageId: dispatch.messageId,
      deliveryStatus: dispatch.deliveryStatus,
      simulationMode: dispatch.simulationMode,
      status: dispatch.simulationMode
        ? 'simulation'
        : dispatch.acceptanceUncertain
        ? 'pending_reconciliation'
        : dispatch.ok
        ? 'sent'
        : 'failed',
      ...(!dispatch.ok ? { failureReason: dispatch.message } : {}),
    });

    const realLivePass = dispatch.ok && !dispatch.simulationMode && !dispatch.acceptanceUncertain;
    const updatedProvider = updateSmsProviderHealth({
      providerKey: 'beep_africa',
      ...(dispatch.newBalanceKes !== null ? { lastBalanceKes: dispatch.newBalanceKes } : {}),
      ...(realLivePass ? { liveTestPassed: true, liveTestMessageId: dispatch.messageId } : {}),
      apiHealth: realLivePass ? 'healthy' : dispatch.errorClass === 'auth_error' ? 'auth_error' : 'degraded',
      connectionStatus: realLivePass ? 'connected' : dispatch.ok ? 'connected' : 'error',
      lastError: realLivePass ? null : dispatch.message,
    });

    const recipientMasked = `${recipient.slice(0, 6)}****${recipient.slice(-2)}`;
    res.status(realLivePass ? 200 : dispatch.acceptanceUncertain ? 504 : 502).json({
      ok: realLivePass,
      simulationMode: dispatch.simulationMode,
      liveTestPassed: realLivePass,
      recipientMasked,
      messageId: dispatch.messageId,
      unitsUsed: dispatch.unitsUsed,
      providerCostKes: dispatch.costKes,
      newBalanceKes: dispatch.newBalanceKes,
      deliveryStatus: dispatch.deliveryStatus,
      billingTreatment: 'Exempt system verification (platform-funded ledger; KSh 0.00 customer deduction)',
      customerChargedKes: 0,
      message: dispatch.message,
      provider: updatedProvider,
      providerKey: 'beep_africa',
      acceptanceUncertain: dispatch.acceptanceUncertain,
      txId,
    });
  });

  app.post('/api/monetisation/charge', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }
    const s = auth.session;
    const raw = (req.body ?? {}) as {
      serviceKey?: unknown;
      quantity?: unknown;
      description?: unknown;
      accountType?: unknown;
      idempotencyKey?: unknown;
      schoolName?: unknown;
    };

    const serviceKey = cleanInput(raw.serviceKey, 64);
    const quantity = Number(raw.quantity ?? 1);
    if (!serviceKey || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
      res.status(400).json({ error: 'Provide a valid serviceKey and positive quantity.' });
      return;
    }

    const config = getServicePricing(serviceKey);
    if (!config) {
      res.status(404).json({ error: `Service "${serviceKey}" is not configured in the pricing catalogue.` });
      return;
    }
    if (!config.isActive) {
      res.status(503).json({ error: `${config.label} is currently unavailable.` });
      return;
    }

    const accountType: 'school' | 'teacher' =
      raw.accountType === 'teacher'
        ? 'teacher'
        : raw.accountType === 'school'
        ? 'school'
        : config.walletType === 'teacher'
        ? 'teacher'
        : 'school';

    const idempotencyKey =
      cleanInput(raw.idempotencyKey, 120) ||
      `chg_${s.schoolId}_${s.userId}_${serviceKey}_${Date.now()}`;

    const existingRes = checkIdempotencyReservation(idempotencyKey);
    if (existingRes && existingRes.status === 'settled' && existingRes.txId) {
      const store = loadMonetisationStore();
      const prevInvoice = store.invoices.find((inv) => inv.transactionId === existingRes.txId) ?? null;
      const latestBal = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
      res.json({
        duplicatePrevented: true,
        txId: existingRes.txId,
        balanceKes: latestBal,
        invoice: prevInvoice,
      });
      return;
    }

    const breakdown = calculateServiceChargeBreakdown(config, quantity);
    try {
      const result = await withWalletLock(`school:${s.schoolId}`, async () => {
        const balanceKes = await getWalletBalanceKes(s.schoolId, s.token, s.anonKey);
        const minNeeded = Math.max(breakdown.totalDeductedKes, config.minWalletBalanceKes || 0);
        if (breakdown.totalDeductedKes > 0 && balanceKes < minNeeded) {
          throw Object.assign(
            new Error(
              `Insufficient wallet balance (KSh ${balanceKes} available, KSh ${breakdown.totalDeductedKes} required for ${config.label}).`
            ),
            { httpStatus: 402 }
          );
        }

        const newBalance =
          breakdown.totalDeductedKes > 0
            ? await adjustWalletBalanceKes(s.schoolId, -breakdown.totalDeductedKes, s.token, s.anonKey)
            : balanceKes;

        const txId = newTxId();
        const description = cleanInput(raw.description, 200) || `${config.label} (${quantity} ${config.chargingUnit})`;
        const recorded = recordCompletedServiceCharge({
          idempotencyKey,
          txId,
          accountType,
          schoolId: s.schoolId,
          schoolName: cleanInput(raw.schoolName, 100) || s.schoolId,
          userId: s.userId,
          customerName: s.name,
          serviceKey,
          quantity,
          description,
          paymentMethod: accountType === 'school' ? 'School Wallet' : 'Teacher Wallet',
        });

        await upsertSchoolDoc(
          s.schoolId,
          `sms_tx/tx_${txId}`,
          'sms_tx',
          {
            id: txId,
            schoolId: s.schoolId,
            type: 'sms',
            channel: serviceKey,
            walletType: accountType,
            status: 'completed',
            amountKes: recorded.breakdown.totalDeductedKes,
            externalProviderCostKes: recorded.breakdown.externalProviderCostKes,
            platformFeesKes: recorded.breakdown.platformFeesKes,
            invoiceNumber: recorded.invoice.invoiceNumber,
            description,
            byId: s.userId,
            byName: s.name,
            ts: Date.now(),
          },
          s.token,
          s.anonKey
        );

        return {
          txId,
          balanceKes: newBalance,
          breakdown: recorded.breakdown,
          invoice: recorded.invoice,
        };
      });

      // Trigger Refer & Earn first-purchase reward/commission evaluation asynchronously
      // strictly on eligible net platform revenue (excluding provider costs & taxes).
      void processQualifyingPurchaseEvent({
        txId: result.txId,
        buyerUserId: s.userId,
        schoolId: s.schoolId,
        schoolName: cleanInput(raw.schoolName, 100) || undefined,
        isSchoolPurchase: accountType === 'school',
        schoolVerified: accountType === 'school',
        grossPurchaseKes: result.breakdown.totalDeductedKes,
        smsProviderCostKes: result.breakdown.externalProviderCostKes,
        taxCollectedKes: result.breakdown.taxKes,
        description: config.label,
      }).catch(() => {});

      res.json(result);
    } catch (err) {
      const status = (err as { httpStatus?: number })?.httpStatus ?? 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Service charge failed.' });
    }
  });

  app.get('/api/monetisation/invoices', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }
    const s = auth.session;
    const store = loadMonetisationStore();
    const scoped =
      s.isPlatformAdmin && req.query.scope === 'all'
        ? store.invoices
        : store.invoices.filter((inv) => inv.schoolId === s.schoolId || inv.userId === s.userId);
    res.json({ invoices: scoped.slice(0, 200) });
  });

  app.get('/api/monetisation/ledger', async (req: Request, res: Response) => {
    const auth = await verifyTeacherToken(
      getBearerToken(req),
      resolveAnonKey(req),
      extractPreferredSchoolId(req)
    );
    if (!auth.ok || !auth.session) {
      res.status(auth.status).json({ error: auth.message || 'Unauthorized.' });
      return;
    }
    const s = auth.session;
    const store = loadMonetisationStore();
    const scoped =
      s.isPlatformAdmin && req.query.scope === 'all'
        ? store.ledger
        : store.ledger.filter((entry) => entry.schoolId === s.schoolId || entry.userId === s.userId);
    res.json({ ledger: scoped.slice(0, 300) });
  });

  app.get('/api/monetisation/control-centre', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can access the Financial Control Centre.' });
      return;
    }
    res.json(buildFinancialControlCentreSummary());
  });

  app.post('/api/monetisation/expenses', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can record operating expenses.' });
      return;
    }
    const raw = (req.body ?? {}) as { label?: unknown; category?: unknown; amountKes?: unknown };
    const label = cleanInput(raw.label, 120);
    const category = cleanInput(raw.category, 60) || 'Operations';
    const amountKes = Number(raw.amountKes);
    if (!label || !Number.isFinite(amountKes) || amountKes <= 0) {
      res.status(400).json({ error: 'Enter a valid expense description and positive KES amount.' });
      return;
    }
    const expense = recordOperatingExpense({
      label,
      category,
      amountKes,
      recordedBy: auth.user.name || 'Platform Admin',
    });
    res.status(201).json({ expense, summary: buildFinancialControlCentreSummary() });
  });

  // SMS Billing Exemptions & 5 Separate Reports (Platform Admin only)
  app.get('/api/monetisation/sms-reports', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can view SMS billing reports.' });
      return;
    }
    const filters = {
      from: typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined,
      to: typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined,
      schoolId:
        typeof req.query.schoolId === 'string' && req.query.schoolId.trim()
          ? req.query.schoolId.trim()
          : undefined,
      providerKey:
        typeof req.query.providerKey === 'string' && req.query.providerKey.trim()
          ? req.query.providerKey.trim()
          : undefined,
    };
    res.json(buildSmsBillingReports(undefined, filters));
  });

  app.get('/api/monetisation/sms-exemptions', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can view SMS exemption rules.' });
      return;
    }
    const store = loadMonetisationStore();
    res.json({
      categories: listSmsExemptCategories(),
      audit: store.smsExemptionAudit.slice(0, 100),
    });
  });

  app.put('/api/monetisation/sms-exemptions/:categoryKey', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only the Platform Admin can update SMS exemption rules.' });
      return;
    }
    try {
      const categoryKey = cleanInput(req.params.categoryKey, 64);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const reason = cleanInput(body.reason, 200);
      const updated = updateSmsExemptCategory({
        categoryKey,
        patch: {
          isExempt: body.isExempt !== undefined ? Boolean(body.isExempt) : undefined,
          maxPerRecipientPer15Min:
            body.maxPerRecipientPer15Min !== undefined
              ? Number(body.maxPerRecipientPer15Min)
              : undefined,
          maxPerRecipientPerHour:
            body.maxPerRecipientPerHour !== undefined
              ? Number(body.maxPerRecipientPerHour)
              : undefined,
          maxGlobalPerHour:
            body.maxGlobalPerHour !== undefined ? Number(body.maxGlobalPerHour) : undefined,
          description:
            typeof body.description === 'string' ? body.description : undefined,
        },
        actorId: auth.user.userId,
        actorName: auth.user.name || 'Platform Admin',
        reason,
      });
      res.json({
        category: updated.category,
        audit: updated.audit,
        smsBilling: buildSmsBillingReports(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update SMS exemption.' });
    }
  });

  const githubSyncCache = new Map<
    string,
    {
      ts: number;
      latestRelease: {
        tag: string;
        version: string;
        name: string;
        notes: string;
        publishedAt: string;
        htmlUrl: string;
        prerelease: boolean;
        apk: { name: string; sizeBytes: number; downloadUrl: string } | null;
      } | null;
      latestCommit: {
        sha: string;
        shortSha: string;
        message: string;
        date: string;
        htmlUrl: string;
      } | null;
      githubError?: string;
    }
  >();

  function resolveIntegratedGithubRepo(
    explicitRepo?: unknown,
    savedRepoRaw?: unknown
  ): { repo: string | null; source: string | null } {
    const q = normalizeGithubRepoSlug(explicitRepo);
    if (q) return { repo: q, source: 'query' };

    const saved = normalizeGithubRepoSlug(savedRepoRaw);
    if (saved) return { repo: saved, source: 'saved' };

    const envRepo = normalizeGithubRepoSlug(
      process.env.GITHUB_REPO || process.env.VITE_GITHUB_REPO
    );
    if (envRepo) return { repo: envRepo, source: 'env' };

    try {
      const pkgRaw = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')
      ) as { repository?: string | { url?: string } };
      const repoVal =
        typeof pkgRaw.repository === 'string'
          ? pkgRaw.repository
          : pkgRaw.repository?.url;
      const pkgSlug = normalizeGithubRepoSlug(repoVal);
      if (pkgSlug) return { repo: pkgSlug, source: 'package.json' };
    } catch {
      // Ignore missing package repository field
    }

    try {
      const gitCfgPath = path.resolve(__dirname, '.git', 'config');
      if (fs.existsSync(gitCfgPath)) {
        const cfgText = fs.readFileSync(gitCfgPath, 'utf8');
        const match = cfgText.match(/url\s*=\s*(.+)/);
        const gitSlug = normalizeGithubRepoSlug(match?.[1]?.trim());
        if (gitSlug) return { repo: gitSlug, source: 'git-origin' };
      }
    } catch {
      // Ignore git config read error
    }

    return { repo: null, source: null };
  }

  async function fetchGithubLatestRelease(repo: string): Promise<{
    latestRelease: {
      tag: string;
      version: string;
      name: string;
      notes: string;
      publishedAt: string;
      htmlUrl: string;
      prerelease: boolean;
      apk: { name: string; sizeBytes: number; downloadUrl: string } | null;
    } | null;
    latestCommit: {
      sha: string;
      shortSha: string;
      message: string;
      date: string;
      htmlUrl: string;
    } | null;
    githubError?: string;
  }> {
    const cached = githubSyncCache.get(repo);
    if (cached && Date.now() - cached.ts < 60_000) {
      return {
        latestRelease: cached.latestRelease,
        latestCommit: cached.latestCommit,
        githubError: cached.githubError,
      };
    }

    try {
      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'MwalimuHub-App-Updater',
      };
      const ghToken = process.env.GITHUB_TOKEN?.trim();
      if (ghToken) {
        ghHeaders.Authorization = `Bearer ${ghToken}`;
      }

      const [ghRes, commitRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${repo}/releases?per_page=8`, {
          headers: ghHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
        fetch(`https://api.github.com/repos/${repo}/commits?per_page=1`, {
          headers: ghHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
      ]);

      let latestCommit: {
        sha: string;
        shortSha: string;
        message: string;
        date: string;
        htmlUrl: string;
      } | null = null;

      if (commitRes && commitRes.ok) {
        const commits = (await commitRes.json().catch(() => [])) as Array<{
          sha?: string;
          html_url?: string;
          commit?: { message?: string; author?: { date?: string } };
        }>;
        const head = Array.isArray(commits) ? commits[0] : null;
        if (head?.sha) {
          const firstLine = String(head.commit?.message || '')
            .split('\n')[0]
            .trim()
            .slice(0, 140);
          latestCommit = {
            sha: head.sha,
            shortSha: head.sha.slice(0, 7),
            message: firstLine || 'Latest repository update',
            date: String(head.commit?.author?.date || ''),
            htmlUrl: String(head.html_url || `https://github.com/${repo}`),
          };
        }
      }

      let latestRelease: {
        tag: string;
        version: string;
        name: string;
        notes: string;
        publishedAt: string;
        htmlUrl: string;
        prerelease: boolean;
        apk: { name: string; sizeBytes: number; downloadUrl: string } | null;
      } | null = null;

      if (ghRes && ghRes.ok) {
        const releases = (await ghRes.json().catch(() => [])) as Array<{
          draft?: boolean;
          prerelease?: boolean;
          tag_name?: string;
          name?: string;
          body?: string;
          published_at?: string;
          html_url?: string;
          assets?: Array<{
            name?: string;
            size?: number;
            browser_download_url?: string;
          }>;
        }>;

        const published = (Array.isArray(releases) ? releases : []).filter((r) => !r.draft);
        const chosen = published.find((r) => !r.prerelease) ?? published[0] ?? null;

        if (chosen && chosen.tag_name) {
          const apkAsset = (chosen.assets ?? []).find((a) =>
            String(a.name ?? '').toLowerCase().endsWith('.apk')
          );
          const safeApkHref = apkAsset?.browser_download_url
            ? isAllowedApkUrlServer(apkAsset.browser_download_url)
            : null;
          const version = normalizeSemverServer(chosen.tag_name);

          latestRelease = {
            tag: String(chosen.tag_name),
            version,
            name: String(chosen.name || chosen.tag_name),
            notes: String(chosen.body || '').slice(0, 4000),
            publishedAt: String(chosen.published_at || ''),
            htmlUrl: String(chosen.html_url || `https://github.com/${repo}/releases`),
            prerelease: Boolean(chosen.prerelease),
            apk:
              apkAsset && safeApkHref
                ? {
                    name: String(apkAsset.name || `Mwalimu-Hub-${version}.apk`),
                    sizeBytes: Number(apkAsset.size ?? 0),
                    downloadUrl: safeApkHref,
                  }
                : null,
          };
        }
      }

      const result = { latestRelease, latestCommit };
      githubSyncCache.set(repo, { ts: Date.now(), ...result });
      return result;
    } catch {
      return { latestRelease: null, latestCommit: null };
    }
  }

  function readLocalVersionManifestApk(): { apkUrl: string | null; version: string } {
    try {
      const p = path.resolve(__dirname, 'public', 'version.json');
      if (!fs.existsSync(p)) return { apkUrl: null, version: CURRENT_APP_VERSION };
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as {
        apkUrl?: unknown;
        version?: unknown;
      };
      const ver = normalizeSemverServer(parsed.version || CURRENT_APP_VERSION);
      const apkUrl = isAllowedApkUrlServer(parsed.apkUrl);
      if (apkUrl === '/mwalimu-hub.apk' && !getLocalPublicApkPath()) {
        return { apkUrl: null, version: ver };
      }
      return { apkUrl, version: ver };
    } catch {
      return { apkUrl: null, version: CURRENT_APP_VERSION };
    }
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const activeSms = getActiveSmsProvider();
    const smsPricing = getServicePricing('sms_segment');
    const breakdown = smsPricing
      ? calculateServiceChargeBreakdown(smsPricing, 1, activeSms.defaultTariffKes)
      : null;
    res.json({
      ok: true,
      status: 'healthy',
      service: 'mwalimu-hub',
      version: CURRENT_APP_VERSION,
      uptime: Math.round(process.uptime()),
      sms: {
        activeProviderKey: activeSms.providerKey,
        activeProviderName: activeSms.displayName,
        activeProviderEnabled: activeSms.isActive,
        texinConfigured: getTexinConfig().configured,
        customerRateKes: breakdown?.unitPriceKes ?? 0.8,
        providerCostKes: breakdown?.externalProviderCostKes ?? activeSms.defaultTariffKes,
        platformFeeKes: breakdown?.platformFeesKes ?? roundMoney(Math.max(0, 0.8 - activeSms.defaultTariffKes)),
      },
    });
  });

  // Public no-login concurrent Wafula AI Research Assistant (free-tier life energy)
  registerWafulaAssistantRoutes(app);
  // Authenticated role-aware Wafula AI platform endpoints & Admin Control Centre
  registerWafulaPlatformRoutes(app);
  // Platform Admin incoming email IMAP inbox & priority filtering
  registerEmailImapRoutes(app, (req) => verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req)));

  registerReferralRoutes(app, {
    verifyUser: (req) => verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req)),
    fetchDarajaAccessToken,
  });

  // Safe Gemini & AI provider configuration status (never exposes key values)
  app.get('/api/gemini/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const keyInfo = resolveGeminiKey();
    const providers = getConfiguredProviderSummary();
    res.json({
      ok: true,
      configured: keyInfo.configured,
      anyProviderConfigured: providers.anyConfigured,
      source: keyInfo.source,
      defaultModel: DEFAULT_GEMINI_MODEL,
      providers,
      endpointHosts: describeOpenAiEndpointHosts(),
    });
  });

  app.get('/version.json', (req: Request, res: Response) => {
    const savedApproval = readJsonStore<Partial<PlatformReleaseApprovalState>>(
      'platform-release.json',
      {}
    );
    const localApkAvailable = Boolean(getLocalPublicApkPath());
    const manifestApk = readLocalVersionManifestApk();
    const version = normalizeSemverServer(
      savedApproval.approvedVersion || manifestApk.version || CURRENT_APP_VERSION
    );
    const apkUrl =
      isAllowedApkUrlServer(savedApproval.customApkUrl) ||
      isAllowedApkUrlServer(savedApproval.approvedApkUrl) ||
      isAllowedApkUrlServer(process.env.APK_DOWNLOAD_URL) ||
      (localApkAvailable ? '/mwalimu-hub.apk' : manifestApk.apkUrl);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      version,
      buildId: SERVER_BUILD_ID,
      apkUrl: apkUrl || undefined,
      notes: savedApproval.approvedNotes || 'Latest live Mwalimu Hub improvements and fixes.',
      releasedAt: new Date(savedApproval.approvedAt || Date.now()).toISOString(),
    });
  });

  app.get('/api/app/release-info', async (req: Request, res: Response) => {
    const savedApproval = readJsonStore<Partial<PlatformReleaseApprovalState>>(
      'platform-release.json',
      {}
    );
    const { repo, source: repoSource } = resolveIntegratedGithubRepo(
      req.query.repo,
      savedApproval.githubRepo
    );
    const localApkAvailable = Boolean(getLocalPublicApkPath());
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const fallbackApkUrl = isAllowedApkUrlServer(process.env.APK_DOWNLOAD_URL, requestHost);
    const manifestApk = readLocalVersionManifestApk();
    const canonicalAppUrl = resolveAppOrigin(req);

    const customApkUrl = isAllowedApkUrlServer(savedApproval.customApkUrl, requestHost);
    const approvedApkUrl = isAllowedApkUrlServer(savedApproval.approvedApkUrl, requestHost);

    if (!repo) {
      const latestApkUrl =
        customApkUrl ||
        approvedApkUrl ||
        fallbackApkUrl ||
        (localApkAvailable ? '/mwalimu-hub.apk' : manifestApk.apkUrl);
      const latestApkVersion =
        normalizeSemverServer(savedApproval.approvedVersion || manifestApk.version || CURRENT_APP_VERSION);

      res.json({
        currentVersion: CURRENT_APP_VERSION,
        buildId: SERVER_BUILD_ID,
        appUrl: canonicalAppUrl,
        repoConfigured: false,
        repo: null,
        repoSource: null,
        latestRelease: null,
        latestCommit: null,
        fallbackApkUrl,
        localApkAvailable,
        latestApkUrl,
        latestApkVersion,
        isNewerAvailable: compareSemverServer(latestApkVersion, CURRENT_APP_VERSION) > 0,
      });
      return;
    }

    const { latestRelease, latestCommit } = await fetchGithubLatestRelease(repo);
    const isNewerAvailable = Boolean(
      latestRelease && compareSemverServer(latestRelease.version, CURRENT_APP_VERSION) > 0
    );
    const latestApkUrl =
      customApkUrl ||
      latestRelease?.apk?.downloadUrl ||
      approvedApkUrl ||
      fallbackApkUrl ||
      (localApkAvailable ? '/mwalimu-hub.apk' : manifestApk.apkUrl);
    const latestApkVersion = normalizeSemverServer(
      latestRelease?.version || savedApproval.approvedVersion || manifestApk.version || CURRENT_APP_VERSION
    );

    res.json({
      currentVersion: CURRENT_APP_VERSION,
      buildId: SERVER_BUILD_ID,
      appUrl: canonicalAppUrl,
      repoConfigured: true,
      repo,
      repoSource,
      latestRelease,
      latestCommit,
      fallbackApkUrl,
      localApkAvailable,
      latestApkUrl,
      latestApkVersion,
      isNewerAvailable,
    });
  });

  app.get('/api/app/apk/download', async (req: Request, res: Response) => {
    const savedApproval = readJsonStore<Partial<PlatformReleaseApprovalState>>(
      'platform-release.json',
      {}
    );
    let requestedVersion =
      normalizeSemverServer(
        typeof req.query.version === 'string' ? req.query.version : CURRENT_APP_VERSION
      ).replace(/[^0-9A-Za-z._-]/g, '') || CURRENT_APP_VERSION;

    const rawRequestedUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let normalizedRequestedUrl = rawRequestedUrl;
    if (rawRequestedUrl && !rawRequestedUrl.startsWith('/')) {
      try {
        const parsedReq = new URL(rawRequestedUrl);
        const currentOrigin = resolveAppOrigin(req);
        if (currentOrigin && parsedReq.origin === currentOrigin) {
          normalizedRequestedUrl = parsedReq.pathname;
        }
      } catch {
        // Leave as-is for allowlist check below
      }
    }
    if (normalizedRequestedUrl && !isAllowedApkUrlServer(normalizedRequestedUrl)) {
      normalizedRequestedUrl = '';
    }

    let candidateUrl: string | null = normalizedRequestedUrl
      ? isAllowedApkUrlServer(normalizedRequestedUrl)
      : isAllowedApkUrlServer(savedApproval.customApkUrl) ||
        isAllowedApkUrlServer(savedApproval.approvedApkUrl) ||
        isAllowedApkUrlServer(process.env.APK_DOWNLOAD_URL);

    // If no explicit URL was passed, resolve latest GitHub release .apk asset automatically
    if (!candidateUrl) {
      const { repo } = resolveIntegratedGithubRepo(undefined, savedApproval.githubRepo);
      if (repo) {
        const { latestRelease } = await fetchGithubLatestRelease(repo);
        if (latestRelease?.apk?.downloadUrl) {
          candidateUrl = latestRelease.apk.downloadUrl;
          requestedVersion =
            normalizeSemverServer(latestRelease.version).replace(/[^0-9A-Za-z._-]/g, '') ||
            requestedVersion;
        }
      }
    }

    if (!candidateUrl) {
      const manifestApk = readLocalVersionManifestApk();
      if (manifestApk.apkUrl) {
        candidateUrl = manifestApk.apkUrl;
        requestedVersion =
          normalizeSemverServer(manifestApk.version).replace(/[^0-9A-Za-z._-]/g, '') ||
          requestedVersion;
      }
    }

    const filename = `Mwalimu-Hub-v${requestedVersion}.apk`;

    const localApk = getLocalPublicApkPath();
    if (!candidateUrl || candidateUrl === '/mwalimu-hub.apk') {
      if (!localApk) {
        res.status(404).json({
          error:
            'No Android APK release is attached yet. Add a GitHub release .apk asset or configure APK_DOWNLOAD_URL.',
        });
        return;
      }
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(localApk);
      return;
    }

    if (candidateUrl.startsWith('/')) {
      const safeRel = path.normalize(candidateUrl).replace(/^(\.\.[/\\])+/, '');
      const absPath = path.resolve(__dirname, 'public', safeRel.replace(/^[/\\]+/, ''));
      if (!absPath.startsWith(path.resolve(__dirname, 'public')) || !fs.existsSync(absPath)) {
        res.status(404).json({ error: 'Local APK file not found.' });
        return;
      }
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(absPath);
      return;
    }

    try {
      const parsed = new URL(candidateUrl);
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'MwalimuHub-APK-Downloader',
      };
      const ghToken = process.env.GITHUB_TOKEN?.trim();
      if (ghToken && parsed.hostname.toLowerCase() === 'github.com') {
        upstreamHeaders.Authorization = `Bearer ${ghToken}`;
      }

      const isHead = req.method.toUpperCase() === 'HEAD';
      const upstream = await fetch(candidateUrl, {
        method: isHead ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });

      if (!upstream.ok || (!isHead && !upstream.body)) {
        res.status(502).json({
          error: `Could not fetch APK from release server (${upstream.status}).`,
        });
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) {
        res.setHeader('Content-Length', contentLen);
      }

      if (isHead || !upstream.body) {
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          res.write(Buffer.from(value));
        }
      }
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'APK download failed.';
      if (!res.headersSent) {
        res.status(502).json({ error: msg });
      } else {
        res.end();
      }
    }
  });


  app.post('/api/teachers-lab/generate-notes', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    const authCheck = await verifyTeacherToken(token, resolveAnonKey(req));
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.message || 'Unauthorized.' });
      return;
    }

    const rawBody = (req.body ?? {}) as GenerateNotesBody;
    const mode = rawBody.mode === 'learner' ? 'learner' : rawBody.mode === 'teaching' ? 'teaching' : null;
    const grade = cleanInput(rawBody.grade, 80);
    const subj = cleanInput(rawBody.subj, 80);
    const subjName = cleanInput(rawBody.subjName, 120) || subj;
    const book = cleanInput(rawBody.book, 240);
    const strand = cleanInput(rawBody.strand, 240);
    const details = cleanInput(rawBody.details, 3000);

    if (!mode) {
      res.status(400).json({ error: 'Choose either Learner notes or Teaching notes.' });
      return;
    }
    if (!grade || !subj || !strand) {
      res.status(400).json({ error: 'Grade, subject, and strand are required.' });
      return;
    }

    const { ai } = getSharedGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
        code: 'ai_not_configured',
      });
      return;
    }

    const systemInstruction =
      mode === 'learner'
        ? [
            'You are a Kenyan Competency-Based Curriculum (CBC) curriculum writer creating learner-friendly study notes.',
            'Write clear, accurate, age-appropriate notes for the requested grade, subject, and strand.',
            'Use plain text with clear section headings (no Markdown bold asterisks like ** unless needed, prefer clean plain headings and bullet lines).',
            'Required sections in the "notes" field, in this exact order:',
            '1. Simple explanation',
            '2. Key idea',
            '3. Example',
            '4. Two tasks to try',
            '5. Homework',
            '6. KJSEA revision points',
            '7. References',
            'STRICT ANTI-HALLUCINATION RULE: Never invent or guess chapter numbers, page numbers, poem lines, stanzas, character names, quotes, or story details that were not provided by the teacher. If specific chapter or poem details are not given in the prompt, cite only the exact book title (if provided) and strand without inventing chapter/page numbers or quotes.',
          ].join('\n')
        : [
            'You are a Kenyan Competency-Based Curriculum (CBC) curriculum specialist writing concise teaching notes for a teacher.',
            'Keep teaching notes noticeably shorter and more direct than learner notes — written teacher-to-teacher for quick classroom preparation.',
            'Use clean plain headings and bullet points (avoid heavy markdown clutter).',
            'Suggested concise sections in the "notes" field:',
            '1. Lesson focus',
            '2. Key points & common misconceptions',
            '3. Board example & delivery tip',
            '4. Quick check questions',
            '5. References',
            'STRICT ANTI-HALLUCINATION RULE: Never invent or guess chapter numbers, page numbers, poem lines, stanzas, character names, quotes, or story details that were not provided by the teacher. If specific chapter or poem details are not given in the prompt, cite only the exact book title (if provided) and strand without inventing chapter/page numbers or quotes.',
          ].join('\n');

    const promptText = [
      `Note type: ${mode === 'learner' ? 'Learner notes' : 'Teaching notes (concise teacher brief)'}`,
      `Grade: ${grade}`,
      `Subject: ${subjName} (${subj})`,
      `Strand / Topic: ${strand}`,
      `Reference book: ${book || 'None specified (do not invent a book or chapter number)'}`,
      details
        ? `Teacher-provided chapter/poem/lesson details:\n${details}`
        : 'Teacher-provided chapter/poem details: None provided. Do NOT invent chapter numbers, page numbers, poem stanzas, quotes, or unprovided text details.',
    ].join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: promptText,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: {
                type: 'string',
                description: 'A clear, concise resource title matching the grade, subject, and strand.',
              },
              desc: {
                type: 'string',
                description: 'A 1 to 2 sentence summary for the Teachers Lab resource card.',
              },
              notes: {
                type: 'string',
                description: 'The complete structured notes body following the requested template.',
              },
            },
            required: ['title', 'desc', 'notes'],
          },
        },
        store: false,
      });

      const rawText = extractInteractionText(interaction);
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const cleanedJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsed = JSON.parse(cleanedJson) as {
        title?: unknown;
        desc?: unknown;
        notes?: unknown;
      };

      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : `${grade} ${subjName} — ${strand}`;
      const desc =
        typeof parsed.desc === 'string' ? parsed.desc.trim() : '';
      const notes =
        typeof parsed.notes === 'string' ? parsed.notes.trim() : '';

      if (!notes) {
        res.status(502).json({ error: 'Generated notes were empty. Please try again.' });
        return;
      }

      res.json({
        title,
        desc,
        notes,
        kind: mode === 'learner' ? 'Learner notes' : 'Teaching notes',
      });
    } catch (err) {
      const diagnosed = diagnoseGeminiError(err);
      res.status(diagnosed.httpStatus).json({
        error: diagnosed.message,
        code: diagnosed.code,
      });
    }
  });

  // [4] Platform release & GitHub auto-sync governance endpoints
  app.get('/api/app/release-approval', (_req: Request, res: Response) => {
    const resolved = resolveIntegratedGithubRepo();
    const state = readJsonStore<PlatformReleaseApprovalState>('platform-release.json', {
      githubRepo: resolved.repo ?? '',
      customApkUrl: '',
      approvedVersion: '',
      approvedTag: '',
      approvedApkUrl: '',
      approvedNotes: '',
      approvedBy: '',
      approvedById: '',
      approvedAt: null,
      requireAdminApproval: false,
    });
    if (!state.githubRepo && resolved.repo) {
      state.githubRepo = resolved.repo;
    }
    res.json(state);
  });

  app.post('/api/app/release-approval', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({
        error: 'Only the Platform Admin can approve app updates or change release governance.',
      });
      return;
    }

    const resolved = resolveIntegratedGithubRepo();
    const current = readJsonStore<PlatformReleaseApprovalState>('platform-release.json', {
      githubRepo: resolved.repo ?? '',
      customApkUrl: '',
      approvedVersion: '',
      approvedTag: '',
      approvedApkUrl: '',
      approvedNotes: '',
      approvedBy: '',
      approvedById: '',
      approvedAt: null,
      requireAdminApproval: false,
    });

    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = cleanInput(body.action, 40);

    let next: PlatformReleaseApprovalState = { ...current };
    if (action === 'revoke') {
      next = {
        ...next,
        approvedVersion: '',
        approvedTag: '',
        approvedApkUrl: '',
        approvedNotes: '',
        approvedBy: '',
        approvedById: '',
        approvedAt: null,
      };
    } else if (action === 'settings') {
      const repoInput = normalizeGithubRepoSlug(body.githubRepo);
      const customApk =
        typeof body.customApkUrl === 'string' ? body.customApkUrl.trim().slice(0, 500) : '';
      if (customApk && !isAllowedApkUrlServer(customApk)) {
        res.status(400).json({ error: 'APK URL must use HTTPS on github.com or your configured app domain.' });
        return;
      }
      next = {
        ...next,
        githubRepo: repoInput ?? '',
        customApkUrl: customApk,
        requireAdminApproval: false,
      };
    } else {
      const targetApk =
        typeof body.approvedApkUrl === 'string' ? body.approvedApkUrl.trim().slice(0, 500) : '';
      if (targetApk && !isAllowedApkUrlServer(targetApk)) {
        res.status(400).json({ error: 'APK URL is not on the approved allowlist.' });
        return;
      }
      next = {
        ...next,
        githubRepo: normalizeGithubRepoSlug(body.githubRepo) || current.githubRepo || resolved.repo || '',
        approvedVersion: normalizeSemverServer(body.approvedVersion),
        approvedTag: cleanInput(body.approvedTag, 40),
        approvedApkUrl: targetApk,
        approvedNotes: cleanInput(body.approvedNotes, 1500),
        approvedBy: auth.user.name || auth.user.username || 'Platform Admin',
        approvedById: auth.user.userId,
        approvedAt: Date.now(),
        requireAdminApproval: false,
      };
    }

    writeJsonStore('platform-release.json', next);
    res.json(next);
  });

  // Customer Support Centre endpoints (messages sent to Platform Admin across schools)
  app.get('/api/support/tickets', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }

    const tickets = readJsonStore<SupportTicketRecord[]>('support-tickets.json', []);
    const visible = auth.user.isPlatformAdmin
      ? tickets
      : tickets.filter(
          (t) =>
            t.senderId === auth.user!.userId ||
            (auth.user!.schoolId &&
              t.schoolId === auth.user!.schoolId &&
              auth.user!.role === 'admin')
        );

    res.json({
      isPlatformAdmin: auth.user.isPlatformAdmin,
      tickets: [...visible].sort((a, b) => b.updatedAt - a.updatedAt),
    });
  });

  app.post('/api/support/tickets', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const subject = cleanInput(body.subject, 140);
    const message = cleanInput(body.message, 2000);
    const category = cleanInput(body.category, 60) || 'General help';
    const priority =
      body.priority === 'urgent' || body.priority === 'high' ? body.priority : 'normal';
    const schoolId = cleanInput(body.schoolId, 80) || auth.user.schoolId || 'platform';
    const schoolName = cleanInput(body.schoolName, 140) || 'Mwalimu Hub School';

    if (!subject || !message) {
      res.status(400).json({ error: 'Enter both a subject and message for Platform Admin.' });
      return;
    }

    const now = Date.now();
    const ticket: SupportTicketRecord = {
      id: `sup_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      schoolId,
      schoolName,
      senderId: auth.user.userId,
      senderName: auth.user.name,
      senderUsername: auth.user.username,
      senderRole: auth.user.isPlatformAdmin
        ? 'Platform Admin'
        : auth.user.role === 'admin'
          ? 'Head Teacher'
          : auth.user.role === 'teacher'
            ? 'Teacher'
            : 'Learner / Parent',
      senderEmail: auth.user.email,
      category,
      priority,
      subject,
      message,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      replies: [],
    };

    const tickets = readJsonStore<SupportTicketRecord[]>('support-tickets.json', []);
    tickets.unshift(ticket);
    writeJsonStore('support-tickets.json', tickets.slice(0, 500));

    res.status(201).json({ ticket });
  });

  app.post('/api/support/tickets/:id/reply', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }

    const id = cleanInput(req.params.id, 80);
    const message = cleanInput((req.body as { message?: unknown })?.message, 2000);
    if (!message) {
      res.status(400).json({ error: 'Enter a reply message.' });
      return;
    }

    const tickets = readJsonStore<SupportTicketRecord[]>('support-tickets.json', []);
    const idx = tickets.findIndex((t) => t.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const ticket = tickets[idx];
    const allowed =
      auth.user.isPlatformAdmin ||
      ticket.senderId === auth.user.userId ||
      (auth.user.role === 'admin' && auth.user.schoolId === ticket.schoolId);
    if (!allowed) {
      res.status(403).json({ error: 'You cannot reply to this ticket.' });
      return;
    }

    const now = Date.now();
    ticket.replies.push({
      id: `rep_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: auth.user.userId,
      senderName: auth.user.isPlatformAdmin ? 'Platform Admin' : auth.user.name,
      senderRole: auth.user.isPlatformAdmin ? 'Platform Admin' : auth.user.role,
      isPlatformAdmin: auth.user.isPlatformAdmin,
      message,
      ts: now,
    });
    ticket.updatedAt = now;
    if (auth.user.isPlatformAdmin && ticket.status === 'open') {
      ticket.status = 'in_progress';
    }
    writeJsonStore('support-tickets.json', tickets);

    res.json({ ticket });
  });

  app.patch('/api/support/tickets/:id', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({ error: 'Only Platform Admin can change ticket status.' });
      return;
    }

    const id = cleanInput(req.params.id, 80);
    const nextStatus = (req.body as { status?: unknown })?.status;
    if (nextStatus !== 'open' && nextStatus !== 'in_progress' && nextStatus !== 'resolved') {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const tickets = readJsonStore<SupportTicketRecord[]>('support-tickets.json', []);
    const idx = tickets.findIndex((t) => t.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    tickets[idx].status = nextStatus;
    tickets[idx].updatedAt = Date.now();
    writeJsonStore('support-tickets.json', tickets);

    res.json({ ticket: tickets[idx] });
  });

  // KNEC-style Parent Assessment Results Portal endpoints
  app.post('/api/portal/sync-exam', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (auth.user.role !== 'teacher' && auth.user.role !== 'admin') {
      res.status(403).json({ error: 'Only teachers or administrators can publish parent portal links.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<PortalSyncedExamRecord>;
    const schoolId = cleanInput(body.schoolId, 80) || auth.user.schoolId || '';
    const examId = cleanInput(body.examId, 80);
    if (!schoolId || !examId) {
      res.status(400).json({ error: 'Missing schoolId or examId.' });
      return;
    }
    if (!auth.user.isPlatformAdmin && auth.user.schoolId && auth.user.schoolId !== schoolId) {
      res.status(403).json({ error: 'Cannot sync results for another school.' });
      return;
    }

    const key = `${schoolId}::${examId}`;
    const rawLearners = Array.isArray(body.learners) ? body.learners.slice(0, 2500) : [];
    const learners: PortalLearnerEntry[] = rawLearners.map((l) => {
      const rawPhoto = typeof l?.photoUrl === 'string' ? l.photoUrl.trim() : '';
      const safePhoto =
        rawPhoto &&
        rawPhoto.length <= 120_000 &&
        (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawPhoto) ||
          /^https?:\/\//i.test(rawPhoto) ||
          rawPhoto.startsWith('/'))
          ? rawPhoto
          : null;
      return {
        name: cleanInput(l?.name, 120),
        adm: cleanInput(l?.adm, 60),
        assessmentNo: cleanInput(l?.assessmentNo, 60),
        upi: cleanInput(l?.upi, 60),
        photoUrl: safePhoto,
        grade: cleanInput(l?.grade, 40),
        position: typeof l?.position === 'number' ? l.position : null,
        cohortSize: typeof l?.cohortSize === 'number' ? l.cohortSize : 0,
        totalPoints: Number(l?.totalPoints ?? 0),
        maxPoints: Number(l?.maxPoints ?? 0),
        meanMark: typeof l?.meanMark === 'number' ? l.meanMark : null,
        meanLevel: typeof l?.meanLevel === 'string' ? cleanInput(l.meanLevel, 20) : null,
        scores: Array.isArray(l?.scores)
          ? l.scores.slice(0, 30).map((s) => ({
              code: cleanInput(s?.code, 30),
              mark: typeof s?.mark === 'number' ? s.mark : null,
              absent: Boolean(s?.absent),
              level: typeof s?.level === 'string' ? cleanInput(s.level, 16) : null,
              points: typeof s?.points === 'number' ? s.points : null,
              category:
                s?.category === 'EE' ||
                s?.category === 'ME' ||
                s?.category === 'AE' ||
                s?.category === 'BE'
                  ? s.category
                  : null,
            }))
          : [],
      };
    });

    function toPortalSlugServer(rawSlug: unknown, examTitleVal: string, fallbackId: string): string {
      const candidate =
        typeof rawSlug === 'string' && rawSlug.trim()
          ? rawSlug.trim()
          : examTitleVal || fallbackId || 'results';
      const cleaned = candidate
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 90);
      return cleaned || 'results';
    }

    const examTitle = cleanInput(body.examTitle, 140) || examId;
    const baseSlug = toPortalSlugServer(body.slug, examTitle, examId);
    const store = readJsonStore<Record<string, PortalSyncedExamRecord>>('portal-exams.json', {});

    const existingRecord = store[key];
    let resolvedSlug =
      existingRecord?.slug && toPortalSlugServer(existingRecord.slug, examTitle, examId) === baseSlug
        ? existingRecord.slug
        : baseSlug;

    const usedSlugs = new Set(
      Object.values(store)
        .filter((r) => r.key !== key && r.slug)
        .map((r) => String(r.slug).toLowerCase())
    );
    if (usedSlugs.has(resolvedSlug.toLowerCase())) {
      let suffix = 2;
      while (usedSlugs.has(`${baseSlug}-${suffix}`.toLowerCase())) {
        suffix += 1;
      }
      resolvedSlug = `${baseSlug}-${suffix}`;
    }

    store[key] = {
      key,
      schoolId,
      schoolName: cleanInput(body.schoolName, 140) || 'Mwalimu Hub School',
      schoolMotto: cleanInput(body.schoolMotto, 160),
      schoolContacts: cleanInput(body.schoolContacts, 200),
      schoolBadge:
        typeof body.schoolBadge === 'string' && body.schoolBadge.length <= 200_000
          ? body.schoolBadge
          : null,
      examId,
      slug: resolvedSlug,
      examTitle,
      term: cleanInput(body.term, 60),
      dateLabel: cleanInput(body.dateLabel, 60),
      levelsOnly: Boolean(body.levelsOnly),
      showPosition: body.showPosition !== false,
      showRemarks: body.showRemarks !== false,
      publishedBy: cleanInput(body.publishedBy, 100),
      publishedDateLabel: cleanInput(body.publishedDateLabel, 60),
      syncedAt: Date.now(),
      learners,
    };
    writeJsonStore('portal-exams.json', store);

    res.json({ ok: true, count: learners.length, slug: resolvedSlug });
  });

  app.get('/api/portal/school-meta', (req: Request, res: Response) => {
    const schoolFilter = cleanInput(req.query.school, 80);
    const slugFilter = cleanInput(req.query.slug, 100).toLowerCase();
    const store = readJsonStore<Record<string, PortalSyncedExamRecord>>('portal-exams.json', {});
    const all = Object.values(store);

    let matchedExams = all;
    if (slugFilter) {
      const slugHits = all.filter((e) => (e.slug || '').toLowerCase() === slugFilter);
      if (slugHits.length > 0) {
        matchedExams = slugHits;
      }
    }
    if (schoolFilter) {
      matchedExams = matchedExams.filter((e) => e.schoolId === schoolFilter);
    }

    const schoolMap = new Map<
      string,
      { schoolId: string; schoolName: string; schoolMotto: string; schoolBadge: string | null }
    >();
    const schoolPool = slugFilter && matchedExams.length > 0 ? matchedExams : all;
    for (const item of schoolPool) {
      if (!schoolMap.has(item.schoolId)) {
        schoolMap.set(item.schoolId, {
          schoolId: item.schoolId,
          schoolName: item.schoolName,
          schoolMotto: item.schoolMotto,
          schoolBadge: item.schoolBadge,
        });
      }
    }

    const filteredExams = matchedExams
      .sort((a, b) => b.syncedAt - a.syncedAt)
      .map((e) => {
        const grades = Array.from(
          new Set(
            (e.learners ?? [])
              .map((l) => String(l.grade ?? '').trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        return {
          schoolId: e.schoolId,
          schoolName: e.schoolName,
          examId: e.examId,
          slug: e.slug || undefined,
          examTitle: e.examTitle,
          term: e.term,
          dateLabel: e.dateLabel,
          publishedDateLabel: e.publishedDateLabel || e.dateLabel || '',
          grades,
        };
      });

    res.json({
      schools: Array.from(schoolMap.values()),
      exams: filteredExams,
    });
  });

  app.post('/api/portal/lookup', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slug = cleanInput(body.slug, 100).toLowerCase();
    const schoolId = cleanInput(body.schoolId, 80);
    const examId = cleanInput(body.examId, 80);
    const admNorm = cleanInput(body.adm, 60).toLowerCase().replace(/\s+/g, '');
    const firstNameNorm = cleanInput(body.firstName, 80).toLowerCase().replace(/\s+/g, ' ');
    const assessNorm = cleanInput(body.assessmentNo, 60).toLowerCase().replace(/\s+/g, '');

    if (!admNorm) {
      res.status(400).json({
        error: 'Enter your child’s Admission Number.',
      });
      return;
    }
    if (!firstNameNorm || firstNameNorm.length < 2) {
      res.status(400).json({
        error: 'Enter your child’s First Name along with their Admission Number.',
      });
      return;
    }

    const store = readJsonStore<Record<string, PortalSyncedExamRecord>>('portal-exams.json', {});
    const candidates = Object.values(store)
      .filter((e) => {
        if (slug && (e.slug || '').toLowerCase() !== slug) return false;
        if (schoolId && e.schoolId !== schoolId) return false;
        if (examId && e.examId !== examId) return false;
        return true;
      })
      .sort((a, b) => b.syncedAt - a.syncedAt);

    if (candidates.length === 0) {
      res.status(404).json({
        error: 'No released assessment portal results found yet. Ask the school to release or share the exam link.',
      });
      return;
    }

    for (const exam of candidates) {
      const match = exam.learners.find((l) => {
        const lAdm = l.adm.toLowerCase().replace(/\s+/g, '');
        if (!lAdm || lAdm !== admNorm) return false;
        const lFull = String(l.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const lFirst = lFull.split(' ')[0] || '';
        const firstMatches =
          firstNameNorm === lFirst ||
          (firstNameNorm.includes(' ') &&
            (lFull === firstNameNorm || lFull.startsWith(`${firstNameNorm} `)));
        if (!firstMatches) return false;
        if (assessNorm) {
          const lAssess = l.assessmentNo.toLowerCase().replace(/\s+/g, '');
          return Boolean(lAssess && lAssess === assessNorm);
        }
        return true;
      });
      if (match) {
        res.json({
          ok: true,
          school: {
            schoolId: exam.schoolId,
            schoolName: exam.schoolName,
            schoolMotto: exam.schoolMotto,
            schoolContacts: exam.schoolContacts,
            schoolBadge: exam.schoolBadge,
          },
          exam: {
            examId: exam.examId,
            examTitle: exam.examTitle,
            term: exam.term,
            dateLabel: exam.dateLabel,
            levelsOnly: exam.levelsOnly,
            showPosition: exam.showPosition,
            showRemarks: exam.showRemarks,
            publishedBy: exam.publishedBy,
            publishedDateLabel: exam.publishedDateLabel,
          },
          learner: match,
        });
        return;
      }
    }

    res.status(404).json({
      error: assessNorm
        ? 'No matching learner found for that Admission Number and Assessment Number. Please check carefully.'
        : 'No matching learner found for that Admission Number. Please check the number carefully.',
    });
  });

  // Email OTP Password Reset for Platform Admin & Head Teacher
  interface PasswordOtpChallenge {
    challengeId: string;
    scope: 'self_forgot' | 'self_authenticated' | 'staff_reset';
    actorUserId: string;
    targetUserId: string;
    targetUsername: string;
    targetName: string;
    maskedEmail: string;
    salt: string;
    otpHash: string;
    attempts: number;
    sentAt: number;
    expiresAt: number;
    used: boolean;
  }

  const OTP_TTL_MS = 10 * 60 * 1000;
  const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
  const OTP_MAX_ATTEMPTS = 5;

  function isRealEmail(val: unknown): val is string {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim().toLowerCase();
    return (
      /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) &&
      !trimmed.endsWith('@mwalimuhub.app')
    );
  }

  function maskEmailAddress(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return '***';
    const prefix = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}${'*'.repeat(Math.min(4, local.length - 2))}`;
    return `${prefix}@${domain}`;
  }

  function hashOtpCode(otp: string, salt: string): string {
    return crypto.createHmac('sha256', salt).update(otp).digest('hex');
  }

  function timingSafeHexEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
    } catch {
      return false;
    }
  }

  function readOtpChallenges(): PasswordOtpChallenge[] {
    const now = Date.now();
    const list = readJsonStore<PasswordOtpChallenge[]>('password-otp.json', []);
    return list.filter((c) => !c.used && c.expiresAt > now);
  }

  function writeOtpChallenges(list: PasswordOtpChallenge[]): void {
    const now = Date.now();
    const cleaned = list.filter((c) => !c.used && c.expiresAt > now).slice(-200);
    writeJsonStore('password-otp.json', cleaned);
  }

  async function resolveUserEmailServer(params: {
    userId: string;
    schoolId?: string | null;
    tokenOrServiceKey: string;
    anonKey: string;
    isService: boolean;
    authEmail?: string;
    profileRecoveryEmail?: unknown;
  }): Promise<string | null> {
    if (isRealEmail(params.profileRecoveryEmail)) {
      return params.profileRecoveryEmail.trim().toLowerCase();
    }
    if (isRealEmail(params.authEmail)) {
      return params.authEmail.trim().toLowerCase();
    }
    if (params.schoolId) {
      try {
        const compDoc = await readSchoolDoc(
          params.schoolId,
          `profile_completion/user_${params.userId}`,
          params.tokenOrServiceKey,
          params.anonKey,
          params.isService
        );
        if (isRealEmail(compDoc?.email)) {
          return compDoc.email.trim().toLowerCase();
        }
      } catch {
        // Ignore missing profile_completion doc
      }
    }
    if (params.isService) {
      try {
        const authUserRes = await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(params.userId)}`,
          {
            headers: supabaseHeaders(params.tokenOrServiceKey, params.anonKey, true),
          }
        );
        if (authUserRes.ok) {
          const authUser = (await authUserRes.json()) as { email?: string; user_metadata?: Record<string, unknown> };
          if (isRealEmail(authUser.email)) {
            return authUser.email.trim().toLowerCase();
          }
          if (isRealEmail(authUser.user_metadata?.recovery_email)) {
            return String(authUser.user_metadata?.recovery_email).trim().toLowerCase();
          }
        }
      } catch {
        // Ignore auth admin lookup error
      }
    }
    return null;
  }

  function escapeHtmlServer(raw: string): string {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function sendOtpEmail(params: {
    to: string;
    otp: string;
    recipientName: string;
    username: string;
    actionLabel: string;
  }): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const subject = `Mwalimu Hub password reset code: ${params.otp}`;
    const textBody = [
      `Hello ${params.recipientName || params.username},`,
      '',
      `Your 6-digit Mwalimu Hub password reset verification code is: ${params.otp}`,
      '',
      `Action: ${params.actionLabel} (@${params.username})`,
      'This code expires in 10 minutes.',
      '',
      'Do not share this code with anyone. If you did not request a password reset, you can safely ignore this email.',
    ].join('\n');

    const safeRecipient = escapeHtmlServer(params.recipientName || params.username);
    const safeUsername = escapeHtmlServer(params.username);
    const safeAction = escapeHtmlServer(params.actionLabel.toLowerCase());
    const safeOtp = escapeHtmlServer(params.otp);

    const htmlBody = `
      <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;color:#0d1b5e;">
        <h2 style="margin:0 0 8px;font-size:18px;font-weight:800;">Mwalimu Hub Password Reset</h2>
        <p style="margin:0 0 16px;font-size:14px;color:#475569;">Hello ${safeRecipient}, use this one-time code to verify your ${safeAction} for <strong>@${safeUsername}</strong>:</p>
        <div style="margin:16px 0;padding:16px;border-radius:12px;background:#f2f5ff;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#0029b7;">${safeOtp}</div>
        <p style="margin:0 0 8px;font-size:12px;color:#64748b;">This code expires in <strong>10 minutes</strong> and works once.</p>
        <p style="margin:0;font-size:12px;color:#64748b;">Never share this OTP with anyone. If you did not request this reset, ignore this email.</p>
      </div>
    `;

    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail =
      process.env.EMAIL_FROM?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      process.env.SMTP_USER?.trim() ||
      'Mwalimu Hub <onboarding@resend.dev>';

    if (resendKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [params.to],
            subject,
            text: textBody,
            html: htmlBody,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { message?: string };
          return {
            ok: false,
            status: 502,
            error: errJson.message || `Email service returned ${res.status}.`,
          };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'Could not send OTP email via Resend.',
        };
      }
    }

    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    if (smtpHost && smtpUser && smtpPass) {
      const smtpPort = Number(process.env.SMTP_PORT) || 587;
      const smtpSecure =
        process.env.SMTP_SECURE?.trim().toLowerCase() === 'true' || smtpPort === 465;
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpSecure,
          auth: { user: smtpUser, pass: smtpPass },
        });
        await transporter.sendMail({
          from: fromEmail,
          to: params.to,
          subject,
          text: textBody,
          html: htmlBody,
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'SMTP failed to send OTP email.',
        };
      }
    }

    return {
      ok: false,
      status: 503,
      error:
        'Email OTP delivery is not configured yet. Add RESEND_API_KEY (or SMTP_HOST, SMTP_USER, SMTP_PASS) in Settings > Secrets.',
    };
  }

  const OTP_PRIVILEGED_ROLES = new Set([
    'admin',
    'super_admin',
    'school_admin',
    'platform_admin',
    'head',
    'headteacher',
    'head_teacher',
    'principal',
    'deputy',
    'deputy_head',
    'deputy_principal',
    'dos',
    'director',
    'director_of_studies',
    'manager',
    'school_manager',
    'administrator',
    'proprietor',
    'chairperson',
  ]);

  const OTP_PRIVILEGED_LABEL_RE =
    /\b(head\s*teacher|headteacher|head\s*of\s*school|principal|deputy(?:\s+head|\s+principal)?|dos|director(?:\s+of\s+studies)?|manager|school\s+admin|platform\s+admin|super\s+admin|administrator|proprietor|chairperson)\b/i;

  async function resolveOtpEligibilityServer(params: {
    profile: Record<string, unknown>;
    tokenOrServiceKey: string;
    anonKey: string;
    isService: boolean;
  }): Promise<string | null> {
    const { profile, tokenOrServiceKey, anonKey, isService } = params;
    const role = String(profile.role ?? '').trim().toLowerCase();
    // Learners and parents can never self-reset via Email OTP.
    if (role === 'student' || role === 'learner' || role === 'parent') {
      return null;
    }

    const schoolId = profile.school_id ? String(profile.school_id).trim() : '';
    if (role === 'admin' || role === 'super_admin' || role === 'platform_admin') {
      return schoolId ? 'Head Teacher' : 'Platform Admin';
    }
    if (role === 'school_admin' || role === 'head' || role === 'headteacher' || role === 'head_teacher') {
      return 'Head Teacher';
    }
    if (OTP_PRIVILEGED_ROLES.has(role)) {
      return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }

    const trole = String(profile.trole ?? '').trim().toLowerCase();
    if (trole === 'head' || trole === 'headteacher' || trole === 'head_teacher') {
      return 'Head Teacher';
    }
    if (trole === 'dos' || profile.dos === true || profile.is_dos === true) {
      return 'DOS';
    }
    if (OTP_PRIVILEGED_ROLES.has(trole)) {
      return trole.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }

    for (const field of [profile.position, profile.title, profile.staff_role]) {
      const val = String(field ?? '').trim();
      if (val && OTP_PRIVILEGED_LABEL_RE.test(val)) {
        return val;
      }
    }

    if (schoolId && tokenOrServiceKey) {
      const ids = [profile.id, profile.username]
        .filter(Boolean)
        .map((v) => String(v).trim().toLowerCase());
      try {
        const settingsDoc = await readSchoolDoc(
          schoolId,
          'school/settings',
          tokenOrServiceKey,
          anonKey,
          isService
        );
        if (settingsDoc && typeof settingsDoc === 'object') {
          const dosSingle =
            typeof settingsDoc.dos === 'string' ? settingsDoc.dos.trim().toLowerCase() : '';
          const dosIds = Array.isArray(settingsDoc.dosIds)
            ? settingsDoc.dosIds.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
            : [];
          if ((dosSingle && ids.includes(dosSingle)) || ids.some((id) => dosIds.includes(id))) {
            return 'DOS';
          }
        }
      } catch {
        // Ignore non-fatal school/settings read error
      }

      try {
        const staffContacts = await readSchoolDoc(
          schoolId,
          'staff_contacts/main',
          tokenOrServiceKey,
          anonKey,
          isService
        );
        const rawRoles =
          staffContacts && typeof staffContacts.roles === 'object' && !Array.isArray(staffContacts.roles)
            ? (staffContacts.roles as Record<string, { category?: unknown; label?: unknown }>)
            : null;
        if (rawRoles) {
          for (const key of [profile.id, profile.username].filter(Boolean).map(String)) {
            const entry = rawRoles[key];
            if (!entry || typeof entry !== 'object') continue;
            const category = String(entry.category ?? '').trim().toLowerCase();
            const label = String(entry.label ?? '').trim();
            if (category === 'manager') return label || 'Manager';
            if (category === 'director') return label || 'Director';
            if (OTP_PRIVILEGED_ROLES.has(category)) {
              return label || category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
            }
            if (label && OTP_PRIVILEGED_LABEL_RE.test(label)) {
              return label;
            }
          }
        }
      } catch {
        // Ignore non-fatal staff_contacts read error
      }
    }

    return null;
  }

  app.post('/api/auth/otp/send', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      scope?: unknown;
      identifier?: unknown;
      targetUserId?: unknown;
      deliveryTarget?: unknown;
    };
    const scope =
      body.scope === 'self_forgot' ||
      body.scope === 'self_authenticated' ||
      body.scope === 'staff_reset'
        ? body.scope
        : null;

    if (!scope) {
      res.status(400).json({ error: 'Invalid OTP reset scope.' });
      return;
    }

    const anonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

    let actorUserId = '';
    let targetUserId = '';
    let targetUsername = '';
    let targetName = '';
    let destinationEmail: string | null = null;
    let actionLabel = 'Password reset';

    try {
      if (scope === 'self_forgot') {
        const identifier = cleanInput(body.identifier, 120).toLowerCase();
        if (!identifier || /[(),;]/.test(identifier)) {
          res.status(400).json({ error: 'Enter your Admin or Head Teacher username or recovery email.' });
          return;
        }
        if (!serviceKey) {
          res.status(503).json({
            error:
              'Unauthenticated Admin/Head Teacher Email OTP lookup requires SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.',
          });
          return;
        }

        const headers = supabaseHeaders(serviceKey, anonKey, true);
        let foundProfile: Record<string, unknown> | null = null;

        const byUserRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?username=eq.${encodeURIComponent(identifier)}&select=*&limit=1`,
          { headers }
        );
        if (byUserRes.ok) {
          const rows = (await byUserRes.json()) as Array<Record<string, unknown>>;
          foundProfile = rows[0] ?? null;
        }

        if (!foundProfile && isRealEmail(identifier)) {
          const byEmailRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?recovery_email=eq.${encodeURIComponent(identifier)}&select=*&limit=1`,
            { headers }
          );
          if (byEmailRes.ok) {
            const rows = (await byEmailRes.json()) as Array<Record<string, unknown>>;
            foundProfile = rows[0] ?? null;
          }
        }

        if (!foundProfile || !foundProfile.id) {
          res.status(404).json({ error: 'No matching account found.' });
          return;
        }

        const eligibleRoleLabel = await resolveOtpEligibilityServer({
          profile: foundProfile,
          tokenOrServiceKey: serviceKey,
          anonKey,
          isService: true,
        });

        if (!eligibleRoleLabel) {
          res.status(403).json({
            error:
              'Email OTP password reset is available for Head Teachers, DOS, Platform Admins, and leadership roles (Manager, Director, Principal, Deputy Head). Learners, teachers, and regular staff must request a reset through their Head Teacher account.',
          });
          return;
        }

        targetUserId = String(foundProfile.id);
        actorUserId = targetUserId;
        targetUsername = String(foundProfile.username ?? identifier);
        targetName = String(foundProfile.name ?? targetUsername);
        actionLabel = `${eligibleRoleLabel} password reset`;

        destinationEmail = await resolveUserEmailServer({
          userId: targetUserId,
          schoolId: foundProfile.school_id ? String(foundProfile.school_id) : null,
          tokenOrServiceKey: serviceKey,
          anonKey,
          isService: true,
          profileRecoveryEmail: foundProfile.recovery_email ?? foundProfile.email,
        });
      } else {
        const token = getBearerToken(req);
        const auth = await verifyAnyUserToken(token, anonKey);
        if (!auth.ok || !auth.user) {
          res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
          return;
        }

        actorUserId = auth.user.userId;
        const profRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(auth.user.userId)}&select=*&limit=1`,
          { headers: supabaseHeaders(token, anonKey, false) }
        );
        const callerRows = profRes.ok
          ? ((await profRes.json()) as Array<Record<string, unknown>>)
          : [];
        const callerProf = callerRows[0] ?? {
          id: auth.user.userId,
          username: auth.user.username,
          role: auth.user.role,
          school_id: auth.user.schoolId,
        };

        const callerRoleLabel = await resolveOtpEligibilityServer({
          profile: callerProf,
          tokenOrServiceKey: serviceKey || token,
          anonKey,
          isService: Boolean(serviceKey),
        });

        if (!callerRoleLabel) {
          res.status(403).json({
            error:
              'Email OTP password reset is only available for Head Teachers, DOS, Platform Admins, and leadership roles (Manager, Director, Principal, Deputy Head). Please ask your Head Teacher for a password reset.',
          });
          return;
        }

        if (scope === 'self_authenticated') {
          targetUserId = auth.user.userId;
          targetUsername = auth.user.username;
          targetName = auth.user.name;
          actionLabel = `${callerRoleLabel} password reset`;
          destinationEmail = await resolveUserEmailServer({
            userId: auth.user.userId,
            schoolId: auth.user.schoolId,
            tokenOrServiceKey: token,
            anonKey,
            isService: false,
            authEmail: auth.user.email,
            profileRecoveryEmail: callerProf.recovery_email ?? callerProf.email,
          });
        } else {
          const requestedTargetId = cleanInput(body.targetUserId, 80);
          if (!requestedTargetId) {
            res.status(400).json({ error: 'Select a staff member to reset.' });
            return;
          }
          const tRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(requestedTargetId)}&select=*&limit=1`,
            { headers: supabaseHeaders(serviceKey || token, anonKey, Boolean(serviceKey)) }
          );
          const tRows = tRes.ok ? ((await tRes.json()) as Array<Record<string, unknown>>) : [];
          const tProf = tRows[0];
          if (!tProf || !tProf.id) {
            res.status(404).json({ error: 'Target account not found.' });
            return;
          }
          if (
            !auth.user.isPlatformAdmin &&
            String(tProf.school_id ?? '') !== String(auth.user.schoolId ?? '')
          ) {
            res.status(403).json({ error: 'You can only reset passwords for your own school.' });
            return;
          }

          targetUserId = String(tProf.id);
          targetUsername = String(tProf.username ?? '');
          targetName = String(tProf.name ?? targetUsername);
          actionLabel = `Staff password reset for ${targetName}`;

          const deliveryTarget = body.deliveryTarget === 'staff' ? 'staff' : 'admin';
          if (deliveryTarget === 'staff') {
            destinationEmail = await resolveUserEmailServer({
              userId: targetUserId,
              schoolId: tProf.school_id ? String(tProf.school_id) : null,
              tokenOrServiceKey: serviceKey || token,
              anonKey,
              isService: Boolean(serviceKey),
              profileRecoveryEmail: tProf.recovery_email ?? tProf.email,
            });
            if (!destinationEmail) {
              res.status(400).json({
                error: `${targetName} does not have a recovery email saved yet. Switch to "Send OTP to my email" instead.`,
              });
              return;
            }
          } else {
            destinationEmail = await resolveUserEmailServer({
              userId: auth.user.userId,
              schoolId: auth.user.schoolId,
              tokenOrServiceKey: token,
              anonKey,
              isService: false,
              authEmail: auth.user.email,
              profileRecoveryEmail: callerProf.recovery_email ?? callerProf.email,
            });
          }
        }
      }

      if (!destinationEmail) {
        res.status(400).json({
          error:
            'No recovery email is saved on this Admin/Head Teacher account yet. Add one under My Account > Account recovery first.',
        });
        return;
      }

      const existing = readOtpChallenges();
      const recent = existing.find(
        (c) =>
          c.targetUserId === targetUserId &&
          c.scope === scope &&
          Date.now() - c.sentAt < OTP_RESEND_COOLDOWN_MS
      );
      if (recent) {
        const waitSec = Math.max(
          1,
          Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - recent.sentAt)) / 1000)
        );
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another OTP code.`,
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const otpHash = hashOtpCode(otpCode, salt);
      const challengeId = crypto.randomUUID();
      const maskedEmail = maskEmailAddress(destinationEmail);

      const sendResult = await sendOtpEmail({
        to: destinationEmail,
        otp: otpCode,
        recipientName: targetName,
        username: targetUsername,
        actionLabel,
      });

      if (!sendResult.ok) {
        res.status(sendResult.status).json({ error: sendResult.error });
        return;
      }

      const filtered = existing.filter(
        (c) => !(c.targetUserId === targetUserId && c.scope === scope)
      );
      filtered.push({
        challengeId,
        scope,
        actorUserId,
        targetUserId,
        targetUsername,
        targetName,
        maskedEmail,
        salt,
        otpHash,
        attempts: 0,
        sentAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        used: false,
      });
      writeOtpChallenges(filtered);

      res.json({
        ok: true,
        challengeId,
        maskedEmail,
        username: targetUsername,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send OTP code.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/auth/otp/verify-reset', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      challengeId?: unknown;
      otp?: unknown;
      newPassword?: unknown;
    };
    const challengeId = cleanInput(body.challengeId, 64);
    const otp = cleanInput(body.otp, 12).replace(/\s+/g, '');
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!/^[0-9a-f-]{20,64}$/i.test(challengeId)) {
      res.status(400).json({ error: 'Invalid or missing OTP verification session. Request a new code.' });
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: 'Enter the 6-digit OTP code from your email.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      return;
    }

    const challenges = readOtpChallenges();
    const idx = challenges.findIndex((c) => c.challengeId === challengeId);
    if (idx < 0) {
      res.status(400).json({ error: 'OTP expired or invalid. Please request a new code.' });
      return;
    }

    const challenge = challenges[idx];
    const anonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const bearerToken = getBearerToken(req);

    if (challenge.scope === 'self_authenticated' || challenge.scope === 'staff_reset') {
      const auth = await verifyAnyUserToken(bearerToken, anonKey);
      if (!auth.ok || !auth.user || auth.user.userId !== challenge.actorUserId) {
        res.status(403).json({ error: 'Your signed-in session does not match this OTP request.' });
        return;
      }
    }

    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      challenges[idx].used = true;
      writeOtpChallenges(challenges);
      res.status(429).json({ error: 'Too many incorrect OTP attempts. Request a new code.' });
      return;
    }

    const expectedHash = hashOtpCode(otp, challenge.salt);
    if (!timingSafeHexEqual(expectedHash, challenge.otpHash)) {
      challenges[idx].attempts += 1;
      if (challenges[idx].attempts >= OTP_MAX_ATTEMPTS) {
        challenges[idx].used = true;
      }
      writeOtpChallenges(challenges);
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - challenges[idx].attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Incorrect OTP code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`
            : 'Too many incorrect OTP attempts. Please request a new code.',
      });
      return;
    }

    try {
      if (challenge.scope === 'self_authenticated') {
        const updateRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
          method: 'PUT',
          headers: supabaseHeaders(bearerToken, anonKey, false),
          body: JSON.stringify({ password: newPassword }),
        });
        if (!updateRes.ok) {
          const errJson = (await updateRes.json().catch(() => ({}))) as { msg?: string; error?: string };
          res.status(502).json({ error: errJson.msg || errJson.error || 'Could not update password.' });
          return;
        }
      } else if (challenge.scope === 'staff_reset') {
        let resetDone = false;
        const edgeRes = await fetch(`${SUPABASE_URL}/functions/v1/api`, {
          method: 'POST',
          headers: supabaseHeaders(bearerToken, anonKey, false),
          body: JSON.stringify({
            action: 'reset_password',
            id: challenge.targetUserId,
            password: newPassword,
          }),
        });
        if (edgeRes.ok) {
          resetDone = true;
        } else if (serviceKey) {
          const adminRes = await fetch(
            `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(challenge.targetUserId)}`,
            {
              method: 'PUT',
              headers: supabaseHeaders(serviceKey, anonKey, true),
              body: JSON.stringify({ password: newPassword }),
            }
          );
          if (adminRes.ok) {
            resetDone = true;
          }
        }
        if (!resetDone) {
          res.status(502).json({ error: 'Could not apply password reset on authentication server.' });
          return;
        }
      } else {
        if (!serviceKey) {
          res.status(503).json({
            error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to complete forgotten password resets.',
          });
          return;
        }
        const adminRes = await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(challenge.targetUserId)}`,
          {
            method: 'PUT',
            headers: supabaseHeaders(serviceKey, anonKey, true),
            body: JSON.stringify({ password: newPassword }),
          }
        );
        if (!adminRes.ok) {
          const errJson = (await adminRes.json().catch(() => ({}))) as { msg?: string; error?: string };
          res.status(502).json({ error: errJson.msg || errJson.error || 'Could not update password.' });
          return;
        }
        await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(challenge.targetUserId)}`,
          {
            method: 'PATCH',
            headers: supabaseHeaders(serviceKey, anonKey, true),
            body: JSON.stringify({ must_change: false }),
          }
        ).catch(() => {});
      }

      challenges[idx].used = true;
      writeOtpChallenges(challenges);

      res.json({
        ok: true,
        username: challenge.targetUsername,
        message: 'Password updated successfully.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Password reset failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Unified forgot-password detection: detects account role from username & dispatches OTP only for Platform Admin / Head Teacher
  app.post('/api/auth/otp/forgot-detect', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { identifier?: unknown };
    const identifier = cleanInput(body.identifier, 120).toLowerCase();
    if (!identifier || /[(),;]/.test(identifier)) {
      res.status(400).json({ error: 'Enter your username to continue.' });
      return;
    }

    const anonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    if (!serviceKey) {
      res.status(503).json({
        error:
          'Password reset lookup requires SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const headers = supabaseHeaders(serviceKey, anonKey, true);
      let foundProfile: Record<string, unknown> | null = null;

      const byUserRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?username=eq.${encodeURIComponent(identifier)}&select=*&limit=1`,
        { headers }
      );
      if (byUserRes.ok) {
        const rows = (await byUserRes.json()) as Array<Record<string, unknown>>;
        foundProfile = rows[0] ?? null;
      }

      if (!foundProfile) {
        const ilikeRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?username=ilike.${encodeURIComponent(identifier)}&select=*&limit=1`,
          { headers }
        );
        if (ilikeRes.ok) {
          const rows = (await ilikeRes.json()) as Array<Record<string, unknown>>;
          foundProfile = rows[0] ?? null;
        }
      }

      if (!foundProfile && isRealEmail(identifier)) {
        const byEmailRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?recovery_email=eq.${encodeURIComponent(identifier)}&select=*&limit=1`,
          { headers }
        );
        if (byEmailRes.ok) {
          const rows = (await byEmailRes.json()) as Array<Record<string, unknown>>;
          foundProfile = rows[0] ?? null;
        }
      }

      if (!foundProfile || !foundProfile.id) {
        res.status(404).json({ error: `No account found matching "${identifier}". Check the spelling and try again.` });
        return;
      }

      const profRole = String(foundProfile.role ?? '').toLowerCase();
      const targetUserId = String(foundProfile.id);
      const targetUsername = String(foundProfile.username ?? identifier);
      const targetName = String(foundProfile.name ?? targetUsername);
      const eligibleRoleLabel = await resolveOtpEligibilityServer({
        profile: foundProfile,
        tokenOrServiceKey: serviceKey,
        anonKey,
        isService: true,
      });

      if (!eligibleRoleLabel) {
        const roleLabel =
          profRole === 'teacher' ? 'Staff / Teacher' : 'Learner';
        res.json({
          ok: true,
          flow: 'contact_head',
          username: targetUsername,
          name: targetName,
          roleLabel,
          message:
            'Email OTP reset is reserved for Head Teachers, DOS, Platform Admins, and leadership roles (Manager, Director). Please request a password reset through your Head Teacher account.',
        });
        return;
      }

      const actionLabel = `${eligibleRoleLabel} password reset`;

      const destinationEmail = await resolveUserEmailServer({
        userId: targetUserId,
        schoolId: foundProfile.school_id ? String(foundProfile.school_id) : null,
        tokenOrServiceKey: serviceKey,
        anonKey,
        isService: true,
        profileRecoveryEmail: foundProfile.recovery_email ?? foundProfile.email,
      });

      if (!destinationEmail) {
        res.status(400).json({
          error:
            'No recovery email is saved on this Admin/Head Teacher account yet. Contact Platform Admin to set an email first.',
        });
        return;
      }

      const existing = readOtpChallenges();
      const recent = existing.find(
        (c) =>
          c.targetUserId === targetUserId &&
          c.scope === 'self_forgot' &&
          Date.now() - c.sentAt < OTP_RESEND_COOLDOWN_MS
      );
      if (recent) {
        const waitSec = Math.max(
          1,
          Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - recent.sentAt)) / 1000)
        );
        res.status(429).json({
          error: `An OTP was just sent. Please wait ${waitSec}s before requesting another code.`,
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const otpHash = hashOtpCode(otpCode, salt);
      const challengeId = crypto.randomUUID();
      const maskedEmail = maskEmailAddress(destinationEmail);

      const sendResult = await sendOtpEmail({
        to: destinationEmail,
        otp: otpCode,
        recipientName: targetName,
        username: targetUsername,
        actionLabel,
      });

      if (!sendResult.ok) {
        res.status(sendResult.status).json({ error: sendResult.error });
        return;
      }

      const filtered = existing.filter(
        (c) => !(c.targetUserId === targetUserId && c.scope === 'self_forgot')
      );
      filtered.push({
        challengeId,
        scope: 'self_forgot',
        actorUserId: targetUserId,
        targetUserId,
        targetUsername,
        targetName,
        maskedEmail,
        salt,
        otpHash,
        attempts: 0,
        sentAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        used: false,
      });
      writeOtpChallenges(filtered);

      res.json({
        ok: true,
        flow: 'otp',
        challengeId,
        maskedEmail,
        username: targetUsername,
        name: targetName,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not check username.';
      res.status(502).json({ error: msg });
    }
  });

  // Save completed / partial profile details directly to profiles + staff_contacts + address_book + learner record
  app.post('/api/profile/complete', async (req: Request, res: Response) => {
    const anonKey = resolveAnonKey(req);
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const token = getBearerToken(req);
    const auth = await verifyAnyUserToken(token, anonKey);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const userId = auth.user.userId;
    const isStudent = auth.user.role === 'student';

    const cleanName = cleanInput(body.fullName ?? body.name, 140);
    const cleanPhone = cleanInput(body.phone, 40);
    const rawEmail = cleanInput(body.email, 160).toLowerCase();
    const cleanCounty = cleanInput(body.county, 100);
    const cleanRoleDetail = cleanInput(body.roleDetail, 120);
    const cleanGuardianName = cleanInput(body.guardianName, 140);
    const cleanGuardianPhone = cleanInput(body.guardianPhone, 40);
    const cleanTsc = cleanInput(body.tsc, 60);
    const cleanBio = cleanInput(body.bio, 500);
    const cleanKemisCode = isStudent ? cleanInput(body.kemisCode, 60) : '';
    const cleanUpiOrTsc = isStudent ? cleanInput(body.upiOrTsc, 60) : '';
    const completed = body.completed === true;
    const deferred = body.deferred === true;
    const pct = Math.max(0, Math.min(100, Math.round(Number(body.pct) || 0)));

    if (rawEmail && !isRealEmail(rawEmail)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    // Safe photo validation: allow empty string, https:// URL, or raster base64 data URI <= 400 KB
    let safePhoto: string | null = null;
    if (typeof body.photo === 'string') {
      const trimmedPhoto = body.photo.trim();
      if (trimmedPhoto === '') {
        safePhoto = '';
      } else if (/^https:\/\/[^\s]+$/i.test(trimmedPhoto) && trimmedPhoto.length <= 1024) {
        safePhoto = trimmedPhoto;
      } else if (
        /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmedPhoto) &&
        trimmedPhoto.length <= 420_000
      ) {
        safePhoto = trimmedPhoto;
      } else {
        res.status(400).json({
          error: 'Unsupported or oversized profile photo. Choose a JPG, PNG, or WebP image.',
        });
        return;
      }
    }

    const requestedSchoolId = cleanInput(body.schoolId, 80);
    const schoolId = auth.user.isPlatformAdmin
      ? requestedSchoolId || auth.user.schoolId || ''
      : auth.user.schoolId || '';

    const dbKey = serviceKey || token;
    const isService = Boolean(serviceKey);
    const headers = supabaseHeaders(dbKey, anonKey, isService);

    const warnings: string[] = [];
    const updated = {
      profile: false,
      completion: false,
      staffContacts: false,
      addressBook: false,
      learner: false,
    };

    // 1. Fetch existing profile row to preserve fields and resolve learner_id
    let currentProfile: Record<string, unknown> = {};
    try {
      const pRes = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=*&limit=1`,
        { headers }
      );
      if (pRes.ok) {
        const rows = (await pRes.json()) as Array<Record<string, unknown>>;
        currentProfile = rows[0] ?? {};
      }
    } catch {
      // Non-fatal
    }

    // 2. Patch profiles row directly (name, photo, tsc, recovery_email)
    const profilePatch: Record<string, unknown> = {};
    if (cleanName) profilePatch.name = cleanName;
    if (safePhoto !== null) profilePatch.photo = safePhoto || null;
    if (!isStudent && body.tsc !== undefined) profilePatch.tsc = cleanTsc || null;
    if (rawEmail) profilePatch.recovery_email = rawEmail;

    if (Object.keys(profilePatch).length > 0) {
      try {
        const patchRes = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`,
          {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=minimal' },
            body: JSON.stringify(profilePatch),
          }
        );
        if (patchRes.ok) {
          updated.profile = true;
        } else {
          // Fallback: retry field-by-field if an optional column (e.g. recovery_email or tsc) is missing
          let anyOk = false;
          for (const [k, v] of Object.entries(profilePatch)) {
            const singleRes = await fetch(
              `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`,
              {
                method: 'PATCH',
                headers: { ...headers, Prefer: 'return=minimal' },
                body: JSON.stringify({ [k]: v }),
              }
            );
            if (singleRes.ok) anyOk = true;
          }
          updated.profile = anyOk;
          if (!anyOk) warnings.push('Could not update main profile record.');
        }
      } catch {
        warnings.push('Could not reach profile database.');
      }
    }

    // 3. Also sync auth user_metadata (recovery_email, name, tsc) when service key is available
    if (isService && (rawEmail || cleanName || cleanTsc)) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
          method: 'PUT',
          headers: supabaseHeaders(serviceKey, anonKey, true),
          body: JSON.stringify({
            user_metadata: {
              ...(cleanName ? { name: cleanName } : {}),
              ...(rawEmail ? { recovery_email: rawEmail } : {}),
              ...(!isStudent && cleanTsc ? { tsc: cleanTsc } : {}),
              ...(cleanPhone ? { phone: cleanPhone } : {}),
            },
          }),
        });
      } catch {
        // Non-fatal metadata sync
      }
    }

    const effectiveName = cleanName || String(currentProfile.name ?? auth.user.name ?? auth.user.username);
    const effectiveUsername = String(currentProfile.username ?? auth.user.username ?? '');
    const effectivePhoto =
      safePhoto !== null
        ? safePhoto
        : typeof currentProfile.photo === 'string'
        ? currentProfile.photo
        : '';

    const addressEntry: Record<string, unknown> = {
      id: userId,
      username: effectiveUsername,
      name: effectiveName,
      kind: isStudent ? 'learner' : 'staff',
      role: auth.user.role,
      updatedAt: Date.now(),
    };
    if (cleanPhone) addressEntry.phone = cleanPhone;
    if (rawEmail) addressEntry.email = rawEmail;
    if (!isStudent && cleanTsc) addressEntry.tsc = cleanTsc;
    if (cleanCounty) addressEntry.county = cleanCounty;
    if (cleanRoleDetail) addressEntry.roleDetail = cleanRoleDetail;
    if (!isStudent && cleanGuardianName) addressEntry.emergencyContact = cleanGuardianName;
    if (isStudent && cleanGuardianName) addressEntry.guardianName = cleanGuardianName;
    if (isStudent && cleanGuardianPhone) addressEntry.guardianPhone = cleanGuardianPhone;
    if (isStudent && cleanUpiOrTsc) addressEntry.upi = cleanUpiOrTsc;
    if (effectivePhoto) addressEntry.photo = effectivePhoto;

    // 4. School-scoped docs: profile_completion, staff_contacts/main, address_book/main, learners/<id>
    if (schoolId) {
      const now = Date.now();
      try {
        await upsertSchoolDoc(
          schoolId,
          `profile_completion/user_${userId}`,
          'profile_completion',
          {
            fullName: effectiveName,
            phone: cleanPhone,
            email: rawEmail,
            county: cleanCounty,
            roleDetail: cleanRoleDetail,
            guardianName: cleanGuardianName,
            guardianPhone: cleanGuardianPhone,
            tsc: cleanTsc,
            photo: effectivePhoto,
            bio: cleanBio,
            kemisCode: cleanKemisCode,
            upiOrTsc: cleanUpiOrTsc,
            completed,
            deferred,
            pct,
            completedAt: completed ? now : null,
            updatedAt: now,
          },
          dbKey,
          anonKey,
          isService
        );
        updated.completion = true;
      } catch {
        warnings.push('Could not save profile completion record.');
      }

      if (!isStudent) {
        try {
          const existingStaff =
            (await readSchoolDoc(schoolId, 'staff_contacts/main', dbKey, anonKey, isService).catch(
              () => null
            )) ?? {};
          const mergeMap = (mapKey: string, val: unknown) => {
            const existingMap =
              existingStaff[mapKey] &&
              typeof existingStaff[mapKey] === 'object' &&
              !Array.isArray(existingStaff[mapKey])
                ? (existingStaff[mapKey] as Record<string, unknown>)
                : {};
            return { ...existingMap, [userId]: val };
          };

          const staffPatch: Record<string, unknown> = {
            addressBook: mergeMap('addressBook', addressEntry),
            updatedAt: now,
          };
          if (cleanPhone) staffPatch.phones = mergeMap('phones', cleanPhone);
          if (rawEmail) staffPatch.emails = mergeMap('emails', rawEmail);
          if (cleanTsc) staffPatch.tscs = mergeMap('tscs', cleanTsc);
          if (cleanCounty) staffPatch.counties = mergeMap('counties', cleanCounty);

          await upsertSchoolDoc(
            schoolId,
            'staff_contacts/main',
            'staff_contacts',
            staffPatch,
            dbKey,
            anonKey,
            isService
          );
          updated.staffContacts = true;
        } catch {
          warnings.push('Could not update staff contacts.');
        }
      }

      // Always add/update every contact (staff & learners) in school address_book/main
      try {
        const existingBook =
          (await readSchoolDoc(schoolId, 'address_book/main', dbKey, anonKey, isService).catch(
            () => null
          )) ?? {};
        const existingEntries =
          existingBook.entries &&
          typeof existingBook.entries === 'object' &&
          !Array.isArray(existingBook.entries)
            ? (existingBook.entries as Record<string, unknown>)
            : {};

        await upsertSchoolDoc(
          schoolId,
          'address_book/main',
          'address_book',
          {
            entries: {
              ...existingEntries,
              [userId]: addressEntry,
            },
            updatedAt: now,
          },
          dbKey,
          anonKey,
          isService
        );
        updated.addressBook = true;
      } catch {
        warnings.push('Could not update school address book.');
      }

      // Sync learner document when a learner updates their contact details
      const learnerId = cleanInput(currentProfile.learner_id, 80);
      if (isStudent && learnerId) {
        try {
          const learnerPatch: Record<string, unknown> = { updatedAt: now };
          if (cleanPhone || cleanGuardianPhone) {
            learnerPatch.phone = cleanGuardianPhone || cleanPhone;
          }
          if (cleanGuardianName) learnerPatch.guardian = cleanGuardianName;
          if (rawEmail) learnerPatch.email = rawEmail;
          if (cleanCounty) learnerPatch.county = cleanCounty;
          if (cleanUpiOrTsc) learnerPatch.upi = cleanUpiOrTsc;
          if (effectivePhoto) learnerPatch.photo = effectivePhoto;

          await upsertSchoolDoc(
            schoolId,
            `learners/${learnerId}`,
            'learners',
            learnerPatch,
            dbKey,
            anonKey,
            isService
          );
          updated.learner = true;
        } catch {
          warnings.push('Learner record sync requires teacher approval.');
        }
      }
    }

    res.json({
      ok: true,
      updated,
      warnings,
      addressEntry,
    });
  });

  // User Behavior Analytics & Session Surveillance (Platform Admin exclusive view, authenticated event ingest)
  type SurveillanceEventType =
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

  const ALLOWED_ANALYTICS_TYPES = new Set<SurveillanceEventType>([
    'app_open',
    'login',
    'logout',
    'session_timeout',
    'heartbeat',
    'network_frozen',
    'network_resumed',
    'page_visit',
    'feature_action',
    'assessment_start',
    'assessment_save',
    'assessment_submit',
    'assessment_timeout',
  ]);

  interface UsageEventRecord {
    id: string;
    sessionId?: string;
    userId: string;
    username: string;
    name: string;
    role: string;
    trole: string;
    schoolId: string;
    type: SurveillanceEventType;
    path: string;
    feature: string;
    label: string;
    ts: number;
  }

  interface UserUsageAggregate {
    userId: string;
    username: string;
    name: string;
    role: string;
    trole: string;
    schoolId: string;
    loginCount: number;
    lastLoginAt: number;
    lastSeenAt: number;
    totalEvents: number;
    dailyVisits: Record<string, number>;
    screenCounts: Record<string, number>;
    featureCounts: Record<string, number>;
  }

  interface UsageAnalyticsStore {
    events: UsageEventRecord[];
    users: Record<string, UserUsageAggregate>;
  }

  interface FrozenWindowSummary {
    frozenAt: number;
    resumedAt: number | null;
    durationMs: number;
    duringAssessment: boolean;
    label: string;
  }

  interface SurveillanceSessionSummary {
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
    frozenWindows: FrozenWindowSummary[];
    totalFrozenMs: number;
    frozenDuringAssessment: boolean;
    assessmentCount: number;
    timeline: Array<{
      id: string;
      type: SurveillanceEventType;
      path: string;
      feature: string;
      label: string;
      ts: number;
    }>;
  }

  function toKenyanDateKey(ts: number): string {
    const d = new Date(ts + 3 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  function reconstructSurveillanceSessions(
    events: UsageEventRecord[],
    schoolFilter: string,
    days: number
  ): SurveillanceSessionSummary[] {
    const cutoffTs = Date.now() - days * 86400_000;
    const filtered = events
      .filter((ev) => ev.ts >= cutoffTs && (!schoolFilter || ev.schoolId === schoolFilter))
      .sort((a, b) => a.ts - b.ts);

    const groups = new Map<string, UsageEventRecord[]>();
    for (const ev of filtered) {
      const sid = ev.sessionId && ev.sessionId.trim()
        ? ev.sessionId.trim()
        : `legacy_${ev.userId}_${toKenyanDateKey(ev.ts)}`;
      const bucket = groups.get(sid);
      if (bucket) {
        bucket.push(ev);
      } else {
        groups.set(sid, [ev]);
      }
    }

    const sessions: SurveillanceSessionSummary[] = [];
    const now = Date.now();

    for (const [sessionId, list] of groups.entries()) {
      const sorted = [...list].sort((a, b) => a.ts - b.ts);
      const first = sorted[0];
      const latestMeta = sorted[sorted.length - 1];
      if (!first || !latestMeta) continue;

      const loginEv = sorted.find((e) => e.type === 'login') ?? sorted.find((e) => e.type === 'app_open') ?? first;
      const terminalEv = [...sorted]
        .reverse()
        .find((e) => e.type === 'logout' || e.type === 'session_timeout');

      const frozenWindows: FrozenWindowSummary[] = [];
      let activeFrozen: { frozenAt: number; duringAssessment: boolean; label: string } | null = null;
      let activeAssessment = false;
      let assessmentCount = 0;
      const seenAssessments = new Set<string>();
      let hadAssessmentTimeout = false;

      for (const ev of sorted) {
        if (
          ev.type === 'assessment_start' ||
          ev.type === 'assessment_save' ||
          ev.type === 'assessment_submit' ||
          ev.type === 'assessment_timeout'
        ) {
          seenAssessments.add(ev.label || ev.feature || ev.path || ev.id);
        }
        if (ev.type === 'assessment_start' || ev.type === 'assessment_save') {
          activeAssessment = true;
        } else if (ev.type === 'assessment_submit') {
          activeAssessment = false;
        } else if (ev.type === 'assessment_timeout') {
          hadAssessmentTimeout = true;
          activeAssessment = false;
        }

        if (ev.type === 'network_frozen') {
          if (!activeFrozen) {
            activeFrozen = {
              frozenAt: ev.ts,
              duringAssessment: activeAssessment,
              label: ev.label || 'Internet connection lost',
            };
          }
        } else if (
          activeFrozen &&
          (ev.type === 'network_resumed' ||
            ev.type === 'logout' ||
            ev.type === 'session_timeout' ||
            ev.type === 'assessment_timeout')
        ) {
          const endTs = Math.max(ev.ts, activeFrozen.frozenAt);
          frozenWindows.push({
            frozenAt: activeFrozen.frozenAt,
            resumedAt: ev.ts,
            durationMs: endTs - activeFrozen.frozenAt,
            duringAssessment: activeFrozen.duringAssessment || ev.type === 'assessment_timeout',
            label: activeFrozen.label,
          });
          activeFrozen = null;
        }
      }

      if (activeFrozen) {
        const refEnd = terminalEv ? terminalEv.ts : Math.max(latestMeta.ts, Math.min(now, activeFrozen.frozenAt + 1800_000));
        frozenWindows.push({
          frozenAt: activeFrozen.frozenAt,
          resumedAt: null,
          durationMs: Math.max(0, refEnd - activeFrozen.frozenAt),
          duringAssessment: activeFrozen.duringAssessment || hadAssessmentTimeout,
          label: activeFrozen.label,
        });
      }

      assessmentCount = seenAssessments.size;
      const totalFrozenMs = frozenWindows.reduce((sum, fw) => sum + fw.durationMs, 0);
      const frozenDuringAssessment =
        frozenWindows.some((fw) => fw.duringAssessment) || (hadAssessmentTimeout && frozenWindows.length > 0);

      let endStatus: SurveillanceSessionSummary['endStatus'] = 'active';
      if (terminalEv?.type === 'session_timeout' || hadAssessmentTimeout) {
        endStatus = 'timed_out';
      } else if (terminalEv?.type === 'logout') {
        endStatus = 'logged_out';
      } else if (activeFrozen) {
        endStatus = 'frozen';
      }

      sessions.push({
        sessionId,
        userId: latestMeta.userId,
        username: latestMeta.username,
        name: latestMeta.name,
        role: latestMeta.role,
        trole: latestMeta.trole,
        schoolId: latestMeta.schoolId,
        loginAt: loginEv.ts,
        lastActivityAt: latestMeta.ts,
        logoutAt: terminalEv ? terminalEv.ts : null,
        endStatus,
        frozenWindows,
        totalFrozenMs,
        frozenDuringAssessment,
        assessmentCount,
        timeline: sorted
          .filter((e) => e.type !== 'heartbeat')
          .slice(-80)
          .map((e) => ({
            id: e.id,
            type: e.type,
            path: e.path,
            feature: e.feature,
            label: e.label,
            ts: e.ts,
          })),
      });
    }

    return sessions.sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 250);
  }

  app.post('/api/analytics/event', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }

    const u = auth.user;
    const rawBody = (req.body ?? {}) as {
      events?: unknown;
      sessionId?: unknown;
      type?: unknown;
      path?: unknown;
      feature?: unknown;
      label?: unknown;
      ts?: unknown;
    };
    const rawList = Array.isArray(rawBody.events)
      ? rawBody.events.slice(0, 40)
      : [rawBody];

    const store = readJsonStore<UsageAnalyticsStore>('usage-analytics.json', {
      events: [],
      users: {},
    });

    const userKey = u.userId;
    const existingAgg: UserUsageAggregate = store.users[userKey] ?? {
      userId: u.userId,
      username: u.username,
      name: u.name,
      role: u.isPlatformAdmin ? 'platform_admin' : u.role,
      trole: u.trole,
      schoolId: u.schoolId || 'platform',
      loginCount: 0,
      lastLoginAt: 0,
      lastSeenAt: 0,
      totalEvents: 0,
      dailyVisits: {},
      screenCounts: {},
      featureCounts: {},
    };

    existingAgg.username = u.username || existingAgg.username;
    existingAgg.name = u.name || existingAgg.name;
    existingAgg.role = u.isPlatformAdmin ? 'platform_admin' : u.role;
    existingAgg.trole = u.trole || existingAgg.trole;
    existingAgg.schoolId = u.schoolId || existingAgg.schoolId || 'platform';

    let accepted = 0;
    const now = Date.now();
    const defaultSessionId = cleanInput(rawBody.sessionId, 80);

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawType = typeof obj.type === 'string' ? (obj.type as SurveillanceEventType) : 'feature_action';
      const evType: SurveillanceEventType = ALLOWED_ANALYTICS_TYPES.has(rawType)
        ? rawType
        : 'feature_action';
      const evSessionId = cleanInput(obj.sessionId, 80) || defaultSessionId || undefined;
      const evPath = cleanInput(obj.path, 120) || '/';
      const evFeature = cleanInput(obj.feature, 80);
      const evLabel = cleanInput(obj.label, 140);
      const rawTs = Number(obj.ts);
      const ts =
        Number.isFinite(rawTs) && rawTs > now - 14 * 86400_000 && rawTs <= now + 300_000
          ? Math.round(rawTs)
          : now;
      const dayKey = toKenyanDateKey(ts);

      const record: UsageEventRecord = {
        id: `ua_${ts.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        ...(evSessionId ? { sessionId: evSessionId } : {}),
        userId: u.userId,
        username: u.username,
        name: u.name,
        role: existingAgg.role,
        trole: u.trole,
        schoolId: existingAgg.schoolId,
        type: evType,
        path: evPath,
        feature: evFeature,
        label: evLabel,
        ts,
      };

      store.events.push(record);
      existingAgg.totalEvents += 1;
      existingAgg.lastSeenAt = Math.max(existingAgg.lastSeenAt, ts);
      existingAgg.dailyVisits[dayKey] = (existingAgg.dailyVisits[dayKey] ?? 0) + 1;

      if (evType === 'login') {
        existingAgg.loginCount += 1;
        existingAgg.lastLoginAt = Math.max(existingAgg.lastLoginAt, ts);
      }
      if (evType === 'page_visit' && evPath) {
        existingAgg.screenCounts[evPath] = (existingAgg.screenCounts[evPath] ?? 0) + 1;
      }
      if (evFeature) {
        existingAgg.featureCounts[evFeature] = (existingAgg.featureCounts[evFeature] ?? 0) + 1;
      }
      accepted += 1;
    }

    // Prune older daily keys beyond 90 days per user
    const sortedDayKeys = Object.keys(existingAgg.dailyVisits).sort();
    if (sortedDayKeys.length > 90) {
      for (const oldKey of sortedDayKeys.slice(0, sortedDayKeys.length - 90)) {
        delete existingAgg.dailyVisits[oldKey];
      }
    }

    store.users[userKey] = existingAgg;
    if (store.events.length > 6000) {
      store.events = store.events.slice(-6000);
    }

    writeJsonStore('usage-analytics.json', store);
    res.json({ ok: true, accepted });
  });

  app.get('/api/analytics/summary', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message || 'Sign in required.' });
      return;
    }
    if (!auth.user.isPlatformAdmin) {
      res.status(403).json({
        error: 'User behavior analytics are restricted to the Platform Admin account.',
      });
      return;
    }

    const daysRaw = Number(req.query.days);
    const days = Number.isFinite(daysRaw) ? Math.min(60, Math.max(1, Math.round(daysRaw))) : 14;
    const schoolFilter = cleanInput(req.query.school, 80);

    const store = readJsonStore<UsageAnalyticsStore>('usage-analytics.json', {
      events: [],
      users: {},
    });

    const todayKey = toKenyanDateKey(Date.now());
    const dateKeys: string[] = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      dateKeys.push(toKenyanDateKey(Date.now() - i * 86400_000));
    }

    const userAggs = Object.values(store.users).filter(
      (u) => !schoolFilter || u.schoolId === schoolFilter
    );

    const screenTotals: Record<string, number> = {};
    const featureTotals: Record<string, number> = {};
    let totalLogins = 0;
    let totalEvents = 0;
    let activeUsersToday = 0;

    const perUserSummary = userAggs
      .map((u) => {
        totalLogins += u.loginCount;
        totalEvents += u.totalEvents;
        const todayVisits = u.dailyVisits[todayKey] ?? 0;
        if (todayVisits > 0) activeUsersToday += 1;

        for (const [scr, cnt] of Object.entries(u.screenCounts)) {
          screenTotals[scr] = (screenTotals[scr] ?? 0) + cnt;
        }
        for (const [feat, cnt] of Object.entries(u.featureCounts)) {
          featureTotals[feat] = (featureTotals[feat] ?? 0) + cnt;
        }

        const topUserFeature = Object.entries(u.featureCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const topUserScreen = Object.entries(u.screenCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const visitsWindow = dateKeys.reduce((acc, k) => acc + (u.dailyVisits[k] ?? 0), 0);

        return {
          userId: u.userId,
          username: u.username,
          name: u.name,
          role: u.role,
          trole: u.trole,
          schoolId: u.schoolId,
          loginCount: u.loginCount,
          lastLoginAt: u.lastLoginAt,
          lastSeenAt: u.lastSeenAt,
          todayVisits,
          visitsWindow,
          totalEvents: u.totalEvents,
          topFeature: topUserFeature,
          topScreen: topUserScreen,
        };
      })
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt);

    const dailySeries = dateKeys.map((day) => {
      let visits = 0;
      let activeUsers = 0;
      for (const u of userAggs) {
        const cnt = u.dailyVisits[day] ?? 0;
        if (cnt > 0) {
          visits += cnt;
          activeUsers += 1;
        }
      }
      return { date: day, visits, activeUsers };
    });

    const topScreens = Object.entries(screenTotals)
      .map(([pathName, count]) => ({ path: pathName, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const topFeatures = Object.entries(featureTotals)
      .map(([feature, count]) => ({ feature, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const recentEvents = store.events
      .filter((ev) => !schoolFilter || ev.schoolId === schoolFilter)
      .slice(-120)
      .reverse();

    const surveillanceSessions = reconstructSurveillanceSessions(
      store.events,
      schoolFilter,
      days
    );

    res.json({
      generatedAt: Date.now(),
      days,
      todayKey,
      totalLogins,
      totalEvents,
      activeUsersToday,
      uniqueUsersCount: perUserSummary.length,
      dailySeries,
      topScreens,
      topFeatures,
      perUserSummary,
      recentEvents,
      surveillanceSessions,
    });
  });

  // SEO configuration persistence & validation (.data/seo_config.json)
  const seoDataDir = path.resolve(__dirname, '.data');
  const seoConfigFile = path.join(seoDataDir, 'seo_config.json');

  const sanitizeSeoText = (raw: unknown, maxLen: number): string =>
    String(raw ?? '')
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  const loadSeoOverrides = (): SeoOverrides => {
    try {
      if (!fs.existsSync(seoConfigFile)) return {};
      const parsed = JSON.parse(fs.readFileSync(seoConfigFile, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return {};
      const pages: Record<string, { title?: string; description?: string }> = {};
      if (parsed.pages && typeof parsed.pages === 'object') {
        for (const page of PUBLIC_SEO_PAGES) {
          const entry = (parsed.pages as Record<string, unknown>)[page.path];
          if (entry && typeof entry === 'object') {
            const title = sanitizeSeoText((entry as Record<string, unknown>).title, 120);
            const description = sanitizeSeoText((entry as Record<string, unknown>).description, 260);
            if (title || description) {
              pages[page.path] = {
                ...(title ? { title } : {}),
                ...(description ? { description } : {}),
              };
            }
          }
        }
      }
      const globalTitle = sanitizeSeoText(parsed.globalTitle, 120);
      const globalDescription = sanitizeSeoText(parsed.globalDescription, 260);
      const updatedAt =
        typeof parsed.updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(parsed.updatedAt)
          ? parsed.updatedAt
          : undefined;
      return {
        ...(globalTitle ? { globalTitle } : {}),
        ...(globalDescription ? { globalDescription } : {}),
        ...(Object.keys(pages).length > 0 ? { pages } : {}),
        ...(updatedAt ? { updatedAt } : {}),
      };
    } catch {
      return {};
    }
  };

  const saveSeoOverrides = (next: SeoOverrides): SeoOverrides => {
    const clean: SeoOverrides = {
      updatedAt: new Date().toISOString(),
    };
    const globalTitle = sanitizeSeoText(next.globalTitle, 120);
    const globalDescription = sanitizeSeoText(next.globalDescription, 260);
    if (globalTitle) clean.globalTitle = globalTitle;
    if (globalDescription) clean.globalDescription = globalDescription;

    const cleanPages: Record<string, { title?: string; description?: string }> = {};
    if (next.pages && typeof next.pages === 'object') {
      for (const page of PUBLIC_SEO_PAGES) {
        const rawEntry = next.pages[page.path];
        if (!rawEntry || typeof rawEntry !== 'object') continue;
        const title = sanitizeSeoText(rawEntry.title, 120);
        const description = sanitizeSeoText(rawEntry.description, 260);
        if (title || description) {
          cleanPages[page.path] = {
            ...(title ? { title } : {}),
            ...(description ? { description } : {}),
          };
        }
      }
    }
    if (Object.keys(cleanPages).length > 0) clean.pages = cleanPages;

    fs.mkdirSync(seoDataDir, { recursive: true });
    fs.writeFileSync(seoConfigFile, JSON.stringify(clean, null, 2), 'utf8');
    return clean;
  };

  const escapeHtmlAttr = (val: string): string =>
    val
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  registerGuidesRoutes(app, async (req) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      return { ok: false, status: 401, message: 'Authentication required.' };
    }
    return {
      ok: true,
      status: 200,
      user: {
        userId: auth.user.userId,
        role: auth.user.role,
        schoolId: auth.user.schoolId,
        isPlatformAdmin: auth.user.isPlatformAdmin,
      },
    };
  });

  const buildDynamicMarketplaceSitemapUrls = (): ExtraSitemapUrl[] => {
    const extras: ExtraSitemapUrl[] = [];
    const catalog = getPublishedMarketplaceCatalogForSeo();
    const audienceStatuses = buildMarketplaceAudienceStatus(catalog);
    const catStatuses = buildMarketplaceCategoryStatus(catalog);

    // Only include Teaching / Learning audience hubs when populated (>= 1 verified/published item)
    for (const aud of audienceStatuses) {
      if (aud.isIndexable) {
        extras.push({
          loc: aud.config.path,
          lastmod: aud.lastmod || undefined,
        });
      }
    }

    // Only include categories that have real published inventory (>= 1 item)
    for (const cs of catStatuses) {
      if (cs.isIndexable) {
        extras.push({
          loc: cs.config.path,
          lastmod: cs.lastmod || undefined,
        });
      }
    }

    // Include every active, published individual product
    for (const item of catalog) {
      extras.push({
        loc: buildProductCanonicalUrl(item),
        lastmod: item.updatedAt ? String(item.updatedAt).slice(0, 10) : undefined,
      });
    }

    // Include /guides and published guide articles only when at least 1 is published
    const guides = getPublishedGuidesForSeo();
    if (guides.length > 0) {
      const latestGuide = guides
        .map((g) => String(g.updatedAt || g.publishedAt || '').slice(0, 10))
        .filter(Boolean)
        .sort()
        .pop();
      extras.push({ loc: '/guides', lastmod: latestGuide || undefined });
      for (const art of guides) {
        extras.push({
          loc: `/guides/${encodeURIComponent(art.slug)}`,
          lastmod: String(art.updatedAt || art.publishedAt || '').slice(0, 10) || undefined,
        });
      }
    }

    return extras;
  };

  const injectRouteSeoHtml = (
    html: string,
    pathname: string
  ): { html: string; status: number; redirectTo?: string } => {
    const cleanPath = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
    let status = 200;
    let title = '';
    let description = '';
    let robots = '';
    let canonicalUrl = '';
    let schemas: Array<Record<string, unknown>> = [];
    let ssrFallbackHtml = '';

    const renderResourceFallback = (
      product: ReturnType<typeof getPublishedMarketplaceCatalogForSeo>[number],
      parentCatLabel: string
    ) => {
      const priceText =
        product.priceKes > 0 ? `KES ${product.priceKes.toLocaleString('en-KE')}` : 'Free';
      const metaLine = [
        parentCatLabel,
        product.gradeLevel,
        product.learningArea,
        product.term,
        product.academicYear,
        priceText,
      ]
        .filter(Boolean)
        .join(' · ');
      return `<main style="max-width:760px;margin:2rem auto;padding:1rem;font-family:system-ui,sans-serif">
        <nav aria-label="Breadcrumb"><a href="/">Mwalimu Hub</a> / <a href="/library">Mwalimu Hub Library</a>${
          parentCatLabel ? ` / ${escapeHtmlAttr(parentCatLabel)}` : ''
        }</nav>
        <h1>${escapeHtmlAttr(product.title)}</h1>
        <p>${escapeHtmlAttr(metaLine)}</p>
        <p>${escapeHtmlAttr(product.fullDescription || product.shortDescription || '')}</p>
        ${
          product.verificationStatus === 'verified'
            ? '<p>Status: Verified Resource</p>'
            : ''
        }
        <p>Seller / Publisher: ${escapeHtmlAttr(product.sellerName || product.authorOrPublisher || 'Mwalimu Hub')}</p>
      </main>`;
    };

    if (cleanPath.startsWith('/library/resource/') || cleanPath.startsWith('/library/course/')) {
      const isCourseRoute = cleanPath.startsWith('/library/course/');
      const prefix = isCourseRoute ? '/library/course/' : '/library/resource/';
      const slug = decodeURIComponent(cleanPath.slice(prefix.length));
      const resolved = resolvePublishedResourceBySlugOrRedirect(slug);
      if (resolved.item) {
        const canonicalPath = buildProductPath(resolved.item);
        if (
          resolved.status === 'redirect' ||
          isMarketplaceCourse(resolved.item) !== isCourseRoute ||
          cleanPath !== canonicalPath
        ) {
          return { html: '', status: 301, redirectTo: canonicalPath };
        }
        const product = resolved.item;
        const parentCat = getMarketplaceCategoryById(product.category);
        title = buildProductSeoTitle(product);
        description = buildProductSeoDescription(product);
        canonicalUrl = buildProductCanonicalUrl(product);
        robots = 'index, follow, max-image-preview:large, max-snippet:-1';
        schemas = [
          buildProductJsonLd(product),
          buildMarketplaceBreadcrumbJsonLd(parentCat, product),
        ];
        ssrFallbackHtml = renderResourceFallback(product, parentCat?.label || product.category);
      } else {
        status = 404;
        title = 'Resource Not Found | Mwalimu Hub Library';
        description = 'This educational resource is unavailable or has been removed.';
        canonicalUrl = buildCanonicalUrl('/library');
        robots = 'noindex, nofollow';
      }
    } else if (cleanPath.startsWith('/library/')) {
      const slug = decodeURIComponent(cleanPath.slice('/library/'.length));
      const audienceConfig = getMarketplaceAudienceBySlug(slug);
      const catConfig = getMarketplaceCategoryBySlug(slug);
      if (audienceConfig) {
        const catalog = getPublishedMarketplaceCatalogForSeo();
        const catIds = new Set<string>(getCategoriesForAudience(audienceConfig.id).map((c) => c.id));
        const matching = catalog.filter(
          (r) =>
            r.audience === audienceConfig.id ||
            r.audience === 'both' ||
            catIds.has(r.category)
        );
        title = audienceConfig.seoTitle;
        description = audienceConfig.seoDescription;
        canonicalUrl = buildCanonicalUrl(audienceConfig.path);
        robots =
          matching.length > 0
            ? 'index, follow, max-image-preview:large, max-snippet:-1'
            : 'noindex, follow';
        schemas =
          matching.length > 0
            ? [
                buildMarketplaceAudienceBreadcrumbJsonLd(audienceConfig),
                buildCategoryFaqJsonLd(audienceConfig),
              ]
            : [buildMarketplaceAudienceBreadcrumbJsonLd(audienceConfig)];
        if (matching.length > 0) {
          const listHtml = matching
            .slice(0, 30)
            .map(
              (m) =>
                `<li><a href="${escapeHtmlAttr(buildProductPath(m))}">${escapeHtmlAttr(m.title)}</a></li>`
            )
            .join('');
          ssrFallbackHtml = `<main style="max-width:760px;margin:2rem auto;padding:1rem;font-family:system-ui,sans-serif"><h1>${escapeHtmlAttr(audienceConfig.h1)}</h1><p>${escapeHtmlAttr(audienceConfig.intro)}</p><ul>${listHtml}</ul></main>`;
        }
      } else if (catConfig) {
        const catalog = getPublishedMarketplaceCatalogForSeo();
        const matching = catalog.filter((r) => r.category === catConfig.id);
        title = catConfig.seoTitle;
        description = catConfig.seoDescription;
        canonicalUrl = buildCanonicalUrl(catConfig.path);
        robots =
          matching.length > 0
            ? 'index, follow, max-image-preview:large, max-snippet:-1'
            : 'noindex, follow';
        schemas =
          matching.length > 0
            ? [buildMarketplaceBreadcrumbJsonLd(catConfig), buildCategoryFaqJsonLd(catConfig)]
            : [buildMarketplaceBreadcrumbJsonLd(catConfig)];
        if (matching.length > 0) {
          const listHtml = matching
            .slice(0, 30)
            .map(
              (m) =>
                `<li><a href="${escapeHtmlAttr(buildProductPath(m))}">${escapeHtmlAttr(m.title)}</a></li>`
            )
            .join('');
          ssrFallbackHtml = `<main style="max-width:760px;margin:2rem auto;padding:1rem;font-family:system-ui,sans-serif"><h1>${escapeHtmlAttr(catConfig.h1)}</h1><p>${escapeHtmlAttr(catConfig.intro)}</p><ul>${listHtml}</ul></main>`;
        }
      } else {
        // Legacy flat /library/:slug -> 301 redirect to canonical /library/resource/:slug or /library/course/:slug
        const resolved = resolvePublishedResourceBySlugOrRedirect(slug);
        if (resolved.item) {
          return { html: '', status: 301, redirectTo: buildProductPath(resolved.item) };
        }
        status = 404;
        title = 'Resource Not Found | Mwalimu Hub Library';
        description = 'This educational resource is unavailable or has been removed.';
        canonicalUrl = buildCanonicalUrl('/library');
        robots = 'noindex, nofollow';
      }
    } else if (cleanPath === '/guides') {
      const guides = getPublishedGuidesForSeo();
      title = 'CBC Educational Guides & Teacher Articles | Mwalimu Hub Kenya';
      description =
        'Practical Kenyan CBC guides on schemes of work, lesson plans, termly examinations, digital teaching resources, and responsible AI in education.';
      canonicalUrl = buildCanonicalUrl('/guides');
      robots = guides.length > 0 ? 'index, follow, max-image-preview:large' : 'noindex, follow';
    } else if (cleanPath.startsWith('/guides/')) {
      const slug = decodeURIComponent(cleanPath.slice('/guides/'.length));
      const article = findPublishedGuideBySlug(slug);
      if (article) {
        title = article.seoTitle || `${article.title} | Mwalimu Hub Kenya`;
        description = article.seoDescription || article.excerpt;
        canonicalUrl = buildCanonicalUrl(`/guides/${encodeURIComponent(article.slug)}`);
        robots = 'index, follow, max-image-preview:large';
        schemas = [
          {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: article.title,
            description,
            datePublished: article.publishedAt || article.createdAt,
            dateModified: article.updatedAt,
            author: { '@type': 'Person', name: article.authorName },
            publisher: {
              '@type': 'Organization',
              '@id': 'https://www.mwalimuhubtool.online/#organization',
              name: 'Hart Technologies Kenya',
            },
            mainEntityOfPage: canonicalUrl,
          },
        ];
      } else {
        status = 404;
        title = 'Guide Not Found | Mwalimu Hub Kenya';
        description = 'This educational guide could not be found.';
        canonicalUrl = buildCanonicalUrl('/guides');
        robots = 'noindex, nofollow';
      }
    } else {
      const overrides = loadSeoOverrides();
      const resolved = resolveEffectiveMeta(cleanPath, overrides);
      title = resolved.title;
      description = resolved.description;
      robots = resolved.robots;
      canonicalUrl = resolved.canonicalUrl;
      const bc = buildBreadcrumbJsonLd(cleanPath);
      if (bc) schemas = [bc];
    }

    const safeTitle = escapeHtmlAttr(title);
    const safeDesc = escapeHtmlAttr(description);
    const safeRobots = escapeHtmlAttr(robots);
    const safeCanonical = escapeHtmlAttr(canonicalUrl);

    let out = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${safeDesc}" />`
      )
      .replace(
        /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="robots" content="${safeRobots}" />`
      )
      .replace(
        /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${safeCanonical}" />`
      )
      .replace(
        /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:title" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${safeDesc}" />`
      )
      .replace(
        /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:url" content="${safeCanonical}" />`
      )
      .replace(
        /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:title" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:description" content="${safeDesc}" />`
      );

    if (schemas.length > 0) {
      const payload =
        schemas.length === 1
          ? schemas[0]
          : {
              '@context': 'https://schema.org',
              '@graph': schemas.map(({ '@context': _ctx, ...rest }) => rest),
            };
      const ldTag = `    <script type="application/ld+json" id="mh-route-jsonld">${JSON.stringify(payload)}</script>\n`;
      out = out.replace('</head>', `${ldTag}  </head>`);
    }
    if (ssrFallbackHtml) {
      out = out.replace(/<div id="root"><\/div>/i, `<div id="root">${ssrFallbackHtml}</div>`);
    }
    return { html: out, status };
  };

  // Public read-only SEO overrides (non-sensitive title/description only)
  app.get('/api/seo/public', (_req: Request, res: Response) => {
    const overrides = loadSeoOverrides();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      globalTitle: overrides.globalTitle || '',
      globalDescription: overrides.globalDescription || '',
      pages: overrides.pages || {},
      updatedAt: overrides.updatedAt || null,
    });
  });

  // Platform Admin SEO Management API
  app.get('/api/seo/config', async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!auth.user.isPlatformAdmin) {
      return res.status(403).json({ error: 'Platform admin access required.' });
    }

    const overrides = loadSeoOverrides();
    const extraUrls = buildDynamicMarketplaceSitemapUrls();
    const sitemapXml = buildSitemapXml(overrides, extraUrls);
    const robotsTxt = buildRobotsTxt();
    const catalog = getPublishedMarketplaceCatalogForSeo();
    const marketplaceAudiences = buildMarketplaceAudienceStatus(catalog).map((a) => ({
      slug: a.config.slug,
      path: a.config.path,
      label: a.config.label,
      count: a.count,
      isIndexable: a.isIndexable,
      lastmod: a.lastmod,
    }));
    const marketplaceCategories = buildMarketplaceCategoryStatus(catalog).map((c) => ({
      slug: c.config.slug,
      path: c.config.path,
      label: c.config.label,
      audience: c.config.audience,
      count: c.count,
      isIndexable: c.isIndexable,
      lastmod: c.lastmod,
    }));

    const pages = PUBLIC_SEO_PAGES.map((page) => {
      const resolved = resolveEffectiveMeta(page.path, overrides);
      const override = overrides.pages?.[page.path];
      return {
        path: page.path,
        label: page.label,
        defaultTitle: page.title,
        defaultDescription: page.description,
        overrideTitle: override?.title || '',
        overrideDescription: override?.description || '',
        effectiveTitle: resolved.title,
        effectiveDescription: resolved.description,
        canonicalUrl: buildCanonicalUrl(page.path),
        includeInSitemap: page.includeInSitemap,
        isIndexable: resolved.isIndexable,
        lastmod: override && overrides.updatedAt ? overrides.updatedAt.slice(0, 10) : page.lastmod,
        hasBreadcrumbSchema: Boolean(buildBreadcrumbJsonLd(page.path)),
      };
    });

    const completedPages = pages.filter(
      (p) => p.effectiveTitle.length >= 20 && p.effectiveDescription.length >= 60 && p.isIndexable
    ).length;
    const completenessPct = Math.round((completedPages / Math.max(1, pages.length)) * 100);
    const latestLastmod = pages
      .map((p) => p.lastmod)
      .sort()
      .pop() || null;

    return res.json({
      overrides,
      pages,
      sitemapXml,
      robotsTxt,
      sitemapUrlCount: pages.filter((p) => p.includeInSitemap).length + extraUrls.length,
      marketplaceProductCount: catalog.length,
      marketplaceAudiences,
      marketplaceCategories,
      marketplaceEvents: getMarketplaceEventSummary(),
      publishedGuideCount: getPublishedGuidesForSeo().length,
      lastSitemapUpdate: overrides.updatedAt || latestLastmod,
      completenessPct,
      searchConsoleConfigured: Boolean(String(process.env.GOOGLE_SITE_VERIFICATION || '').trim()),
      structuredDataStatus: {
        organization: 'Hart Technologies Kenya',
        website: true,
        softwareApplication: true,
        productAndCourseSchemas: true,
        fabricatedPricingRemoved: true,
        breadcrumbsEnabled: true,
      },
    });
  });

  app.put('/api/seo/config', express.json({ limit: '64kb' }), async (req: Request, res: Response) => {
    const auth = await verifyAnyUserToken(getBearerToken(req), resolveAnonKey(req));
    if (!auth.ok || !auth.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!auth.user.isPlatformAdmin) {
      return res.status(403).json({ error: 'Platform admin access required.' });
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as SeoOverrides) : {};
    const saved = saveSeoOverrides(body);
    return res.json({ ok: true, overrides: saved });
  });

  // Dynamic SEO endpoints (canonical domain: https://www.mwalimuhubtool.online/)
  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const xml = buildSitemapXml(loadSeoOverrides(), buildDynamicMarketplaceSitemapUrls());
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(xml);
  });

  app.get('/robots.txt', (_req: Request, res: Response) => {
    const appEnv = String(process.env.APP_ENV || '').trim().toLowerCase();
    if (appEnv === 'staging' || appEnv === 'preview') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return res.status(200).send('User-agent: *\nDisallow: /\n');
    }
    const txt = buildRobotsTxt();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(txt);
  });

  app.get('/llms.txt', (_req: Request, res: Response) => {
    const md = buildLlmsTxt();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(md);
  });

  app.get('/.well-known/ard.json', (_req: Request, res: Response) => {
    const manifest = buildArdManifest();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(JSON.stringify(manifest, null, 2));
  });

  app.get('/.well-known/ai-catalog.json', (_req: Request, res: Response) => {
    const manifest = buildAiCatalogManifest();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(JSON.stringify(manifest, null, 2));
  });

  // Never serve the SPA HTML shell for unknown /.well-known/* probes
  app.use('/.well-known', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        const { html, status, redirectTo } = injectRouteSeoHtml(rawHtml, req.path || '/');
        if (status === 301 && redirectTo) {
          return res.redirect(301, redirectTo);
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (isPrivateNoindexPath(req.path || '/') || status === 404) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        res.status(status).send(html);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  // [12] Live Classes WebRTC & Classroom Signaling WebSocket Server (/ws/live)
  interface LivePeerClient {
    ws: WebSocket;
    peerId: string;
    roomId: string;
    name: string;
    role: 'teacher' | 'learner';
    micOn: boolean;
    camOn: boolean;
    handRaised: boolean;
  }

  interface LiveRoomState {
    peers: Map<string, LivePeerClient>;
    allowLearnerCam: boolean;
    slideIndex: number;
    slidesHi: string[];
    slidesLo: string[];
    activeQuiz: Record<string, unknown> | null;
    quizTally: Record<string, string>; // peerId -> optionIndex/answer
  }

  const liveRooms = new Map<string, LiveRoomState>();

  function getOrCreateRoom(roomId: string): LiveRoomState {
    let room = liveRooms.get(roomId);
    if (!room) {
      room = {
        peers: new Map(),
        allowLearnerCam: false,
        slideIndex: 0,
        slidesHi: [],
        slidesLo: [],
        activeQuiz: null,
        quizTally: {},
      };
      liveRooms.set(roomId, room);
    }
    return room;
  }

  function broadcastRoomParticipants(roomId: string) {
    const room = liveRooms.get(roomId);
    if (!room) return;
    const list = Array.from(room.peers.values()).map((p) => ({
      peerId: p.peerId,
      name: p.name,
      role: p.role,
      micOn: p.micOn,
      camOn: p.camOn,
      handRaised: p.handRaised,
    }));
    const payload = JSON.stringify({
      type: 'participants',
      participants: list,
      allowLearnerCam: room.allowLearnerCam,
      slideIndex: room.slideIndex,
      slidesHi: room.slidesHi,
      slidesLo: room.slidesLo,
      activeQuiz: room.activeQuiz,
      quizTally: room.quizTally,
    });
    for (const client of room.peers.values()) {
      if (client.ws.readyState === 1) {
        client.ws.send(payload);
      }
    }
  }

  function broadcastToRoom(roomId: string, msg: Record<string, unknown>, excludePeerId?: string) {
    const room = liveRooms.get(roomId);
    if (!room) return;
    const raw = JSON.stringify(msg);
    for (const client of room.peers.values()) {
      if (excludePeerId && client.peerId === excludePeerId) continue;
      if (client.ws.readyState === 1) {
        client.ws.send(raw);
      }
    }
  }

  const wss = new WebSocketServer({ server: httpServer, path: '/ws/live' });

  wss.on('connection', (ws) => {
    let currentPeer: LivePeerClient | null = null;

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as Record<string, unknown>;
        const type = String(msg.type ?? '');

        if (type === 'join') {
          const roomId = String(msg.roomId ?? '').slice(0, 80);
          const peerId = String(msg.peerId ?? '').slice(0, 80);
          if (!roomId || !peerId) return;

          const room = getOrCreateRoom(roomId);
          currentPeer = {
            ws,
            peerId,
            roomId,
            name: String(msg.name ?? 'Participant').slice(0, 80),
            role: msg.role === 'teacher' ? 'teacher' : 'learner',
            micOn: msg.micOn !== false,
            camOn: msg.camOn === true,
            handRaised: false,
          };
          room.peers.set(peerId, currentPeer);
          broadcastRoomParticipants(roomId);
          return;
        }

        if (!currentPeer) return;
        const room = liveRooms.get(currentPeer.roomId);
        if (!room) return;

        if (type === 'offer' || type === 'answer' || type === 'ice') {
          const toPeerId = String(msg.toPeerId ?? '');
          const target = room.peers.get(toPeerId);
          if (target && target.ws.readyState === 1) {
            target.ws.send(
              JSON.stringify({
                type,
                fromPeerId: currentPeer.peerId,
                fromName: currentPeer.name,
                sdp: msg.sdp,
                candidate: msg.candidate,
              })
            );
          }
          return;
        }

        if (type === 'mic_state') {
          currentPeer.micOn = Boolean(msg.micOn);
          broadcastRoomParticipants(currentPeer.roomId);
          return;
        }

        if (type === 'cam_state') {
          currentPeer.camOn = Boolean(msg.camOn);
          broadcastRoomParticipants(currentPeer.roomId);
          return;
        }

        if (type === 'hand_raise') {
          currentPeer.handRaised = Boolean(msg.handRaised);
          broadcastRoomParticipants(currentPeer.roomId);
          return;
        }

        if (type === 'host_allow_cam' && currentPeer.role === 'teacher') {
          room.allowLearnerCam = Boolean(msg.allowLearnerCam);
          broadcastRoomParticipants(currentPeer.roomId);
          return;
        }

        if (type === 'slide_sync' && currentPeer.role === 'teacher') {
          if (Array.isArray(msg.slidesHi)) {
            room.slidesHi = (msg.slidesHi as unknown[]).map(String);
          }
          if (Array.isArray(msg.slidesLo)) {
            room.slidesLo = (msg.slidesLo as unknown[]).map(String);
          }
          if (typeof msg.slideIndex === 'number') {
            room.slideIndex = Math.max(0, msg.slideIndex);
          }
          broadcastToRoom(currentPeer.roomId, {
            type: 'slide_sync',
            slideIndex: room.slideIndex,
            slidesHi: room.slidesHi,
            slidesLo: room.slidesLo,
          });
          return;
        }

        if (type === 'chat_msg') {
          const text = String(msg.text ?? '').trim().slice(0, 500);
          if (!text) return;
          broadcastToRoom(currentPeer.roomId, {
            type: 'chat_msg',
            id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            peerId: currentPeer.peerId,
            name: currentPeer.name,
            role: currentPeer.role,
            text,
            ts: Date.now(),
          });
          return;
        }

        if (type === 'quiz_launch' && currentPeer.role === 'teacher') {
          room.activeQuiz = (msg.quiz as Record<string, unknown>) ?? null;
          room.quizTally = {};
          broadcastToRoom(currentPeer.roomId, {
            type: 'quiz_launch',
            quiz: room.activeQuiz,
            quizTally: room.quizTally,
          });
          return;
        }

        if (type === 'quiz_answer') {
          const option = String(msg.option ?? '').slice(0, 200);
          if (!option) return;
          room.quizTally[currentPeer.peerId] = option;
          broadcastToRoom(currentPeer.roomId, {
            type: 'quiz_tally',
            quizTally: room.quizTally,
          });
          return;
        }

        if (type === 'quiz_stop' && currentPeer.role === 'teacher') {
          room.activeQuiz = null;
          broadcastToRoom(currentPeer.roomId, { type: 'quiz_stop' });
          return;
        }

        if (type === 'end_for_all' && currentPeer.role === 'teacher') {
          broadcastToRoom(currentPeer.roomId, { type: 'end_for_all' });
          liveRooms.delete(currentPeer.roomId);
          return;
        }
      } catch {
        // Ignore malformed signaling payloads
      }
    });

    ws.on('close', () => {
      if (!currentPeer) return;
      const room = liveRooms.get(currentPeer.roomId);
      if (!room) return;
      room.peers.delete(currentPeer.peerId);
      if (room.peers.size === 0) {
        liveRooms.delete(currentPeer.roomId);
      } else {
        broadcastRoomParticipants(currentPeer.roomId);
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Mwalimu Hub server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
