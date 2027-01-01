import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import { getDarajaConfig, formatDarajaTimestamp, parseDarajaJson, type DarajaConfig } from './daraja.ts';

function normalizeKenyaPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

function buildStkPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

async function getDarajaAccessToken(cfg: DarajaConfig): Promise<string> {
  const basic = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
  const res = await fetch(cfg.endpoints.oauthTokenUrl, {
    method: 'GET',
    headers: { Authorization: `Basic ${basic}` },
    signal: AbortSignal.timeout(12_000),
  });
  const { data, errorText } = await parseDarajaJson(res);
  const token = typeof data.access_token === 'string' ? data.access_token : '';
  if (!res.ok || !token) {
    throw new Error(errorText || `Daraja OAuth failed (${res.status}).`);
  }
  return token;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_FILE = path.join(DATA_DIR, 'public_library_store.json');
// STRICTLY SEPARATE storage directory — NEVER shared with private school uploads
const FILES_DIR = path.join(DATA_DIR, 'public_library_files');

export type PublicLibraryCategory =
  | 'schemes_of_work'
  | 'lesson_plans'
  | 'teaching_notes'
  | 'records_of_work'
  | 'teaching_aids'
  | 'cbc_curriculum'
  | 'teacher_development'
  | 'teacher_courses'
  | 'online_courses'
  | 'teacher_resources'
  | 'digital_textbooks'
  | 'set_books'
  | 'past_papers'
  | 'examinations'
  | 'learner_revision'
  | 'marking_schemes'
  | 'study_notes'
  | 'ebooks'
  | 'learner_courses'
  | 'interactive_learning'
  | 'general_education';

export type PublicLibraryAudience = 'teaching' | 'learning' | 'both';

export type PublicLibraryVerificationStatus =
  | 'verified'
  | 'pending'
  | 'unverified'
  | 'rejected';

export type PublicLibraryAdType = 'none' | 'sponsored' | 'advertisement';

export type PublicLibraryProductType =
  | 'digital_download'
  | 'online_course'
  | 'digital_read';

export type PublicLibraryAccessModel =
  | 'free'
  | 'free_preview_paid'
  | 'paid_download'
  | 'paid_read'
  | 'open_external';

export type SellerWalletStatus = 'pending' | 'approved' | 'rejected';

export interface PublicLibraryResource {
  id: string;
  slug: string;
  previousSlugs?: string[];
  sourceSchoolDocPath?: string;
  sellerUserId: string | null;
  sellerName: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  category: PublicLibraryCategory;
  audience?: PublicLibraryAudience;
  gradeLevel: string;
  learningArea: string;
  term?: string;
  academicYear?: string;
  contentsSummary?: string;
  learningOutcomes?: string;
  productType?: PublicLibraryProductType;
  format: string;
  authorOrPublisher: string;
  copyrightHolder: string;
  licenseType: string;
  licenseNotes: string;
  accessModel: PublicLibraryAccessModel;
  priceKes: number;
  isDownloadable: boolean; // Always false for Public Library (view-only in-app)
  previewText: string;
  fullContentText: string; // Optional notes/text displayed inside the protected viewer
  fileStorageName: string; // Relative basename confined strictly to FILES_DIR
  fileName: string;
  fileMimeType: string;
  externalUrl: string; // Never exposed as a download link; only safe video embed (e.g. YouTube)
  thumbnailUrl: string;
  isPublished: boolean;
  isFeatured: boolean;
  verificationStatus?: PublicLibraryVerificationStatus;
  verifiedAt?: string | null;
  kicdApproved?: boolean;
  kicdApprovalRef?: string;
  isSponsored?: boolean;
  adType?: PublicLibraryAdType;
  sponsorLabel?: string;
  moderationNotes?: string; // Admin-only internal note — NEVER exposed publicly
  viewCount: number;
  downloadCount: number; // Retained for historical compatibility; new reads increment viewCount
  previewCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicLibraryPurchase {
  id: string;
  resourceId: string;
  resourceTitle: string;
  sellerUserId: string | null;
  userId: string | null;
  buyerEmail?: string;
  buyerPhoneMasked: string;
  amountKes: number;
  taxPercent: number;
  taxAmountKes: number;
  netSellerAmountKes: number;
  currency: 'KES';
  paymentMethod?: 'stk_push' | 'sms_code';
  mpesaReceipt: string;
  smsExcerpt?: string;
  checkoutRequestId: string;
  accessTokenHash: string;
  readerAccountId?: string;
  idempotencyKey?: string;
  merchantRequestId?: string;
  expectedAmountKes?: number;
  paidAmountKes?: number;
  darajaResultCode?: number;
  darajaResultDesc?: string;
  status: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
  reviewNote?: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface PublicReaderAccount {
  id: string;
  email: string;
  name: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface PublicReaderSession {
  tokenHash: string;
  accountId: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}

export interface PublicReaderOtpChallenge {
  id: string;
  accountId: string;
  email: string;
  salt: string;
  otpHash: string;
  sentAt: string;
  expiresAt: string;
  attempts: number;
}

export interface SellerWalletRecord {
  userId: string;
  displayName: string;
  schoolId: string | null;
  phoneMasked: string;
  bio: string;
  status: SellerWalletStatus;
  balanceKes: number;
  grossEarningsKes: number;
  taxWithheldKes: number;
  netEarningsKes: number;
  totalSalesCount: number;
  appliedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
}

export interface SellerSalesLedgerEntry {
  id: string;
  purchaseId: string;
  resourceId: string;
  resourceTitle: string;
  sellerUserId: string | null;
  sellerName: string;
  buyerPhoneMasked: string;
  grossAmountKes: number;
  taxPercent: number;
  taxAmountKes: number;
  netSellerAmountKes: number;
  createdAt: string;
}

export interface SellerPayoutRequest {
  id: string;
  sellerUserId: string;
  sellerName: string;
  amountKes: number;
  phoneMasked: string;
  status: 'pending' | 'paid' | 'rejected';
  requestedAt: string;
  processedAt: string | null;
  processedBy: string | null;
}

export interface PublicLibraryTaxConfig {
  taxPercent: number;
  updatedAt: string;
  updatedBy: string;
}

export interface PlatformProfitPayout {
  id: string;
  adminUserId: string;
  adminName: string;
  amountKes: number;
  phoneMasked: string;
  status: 'pending' | 'paid' | 'rejected';
  mpesaReceipt: string;
  note: string;
  requestedAt: string;
  processedAt: string | null;
  processedBy: string | null;
}

interface PublicLibraryStore {
  resources: PublicLibraryResource[];
  purchases: PublicLibraryPurchase[];
  publicAccounts: PublicReaderAccount[];
  publicSessions: PublicReaderSession[];
  publicOtpChallenges: PublicReaderOtpChallenge[];
  sellerWallets: SellerWalletRecord[];
  salesLedger: SellerSalesLedgerEntry[];
  payoutRequests: SellerPayoutRequest[];
  platformPayouts: PlatformProfitPayout[];
  taxConfig: PublicLibraryTaxConfig;
}

const VALID_CATEGORIES = new Set<PublicLibraryCategory>([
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

const TEACHING_CATEGORIES = new Set<PublicLibraryCategory>([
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

const LEARNING_CATEGORIES = new Set<PublicLibraryCategory>([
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

const VALID_AUDIENCES = new Set<PublicLibraryAudience>(['teaching', 'learning', 'both']);
const VALID_VERIFICATION_STATUSES = new Set<PublicLibraryVerificationStatus>([
  'verified',
  'pending',
  'unverified',
  'rejected',
]);
const VALID_AD_TYPES = new Set<PublicLibraryAdType>(['none', 'sponsored', 'advertisement']);

function resolveResourceAudience(r: Pick<PublicLibraryResource, 'audience' | 'category'>): PublicLibraryAudience {
  if (r.audience && VALID_AUDIENCES.has(r.audience)) return r.audience;
  if (TEACHING_CATEGORIES.has(r.category)) return 'teaching';
  if (LEARNING_CATEGORIES.has(r.category)) return 'learning';
  return 'both';
}

function matchesAudienceFilter(
  r: Pick<PublicLibraryResource, 'audience' | 'category'>,
  filter: string
): boolean {
  if (!filter || filter === 'all') return true;
  const audience = resolveResourceAudience(r);
  if (filter === 'teaching') return audience === 'teaching' || audience === 'both' || TEACHING_CATEGORIES.has(r.category);
  if (filter === 'learning') return audience === 'learning' || audience === 'both' || LEARNING_CATEGORIES.has(r.category);
  return true;
}

function isPubliclyVisibleResource(r: PublicLibraryResource): boolean {
  return Boolean(r.isPublished) && r.verificationStatus !== 'pending' && r.verificationStatus !== 'rejected';
}

const VALID_PRODUCT_TYPES = new Set<PublicLibraryProductType>([
  'digital_download',
  'online_course',
  'digital_read',
]);

type MarketplaceEventType =
  | 'view'
  | 'preview'
  | 'free_access'
  | 'category_view'
  | 'search'
  | 'checkout_initiated'
  | 'enrol_initiated'
  | 'purchase_completed'
  | 'sponsored_impression'
  | 'sponsored_click'
  | 'ad_impression'
  | 'ad_click';

interface MarketplaceEventLog {
  events: Array<{
    type: MarketplaceEventType;
    category?: string;
    resourceId?: string;
    queryLen?: number;
    ts: string;
  }>;
}
const MARKETPLACE_EVENTS_FILE = path.join(DATA_DIR, 'marketplace_events.json');

function recordMarketplaceEvent(entry: {
  type: MarketplaceEventType;
  category?: string;
  resourceId?: string;
  queryLen?: number;
}): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let list: MarketplaceEventLog['events'] = [];
    if (fs.existsSync(MARKETPLACE_EVENTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MARKETPLACE_EVENTS_FILE, 'utf8')) as Partial<MarketplaceEventLog>;
      if (Array.isArray(parsed.events)) list = parsed.events;
    }
    list.unshift({ ...entry, ts: new Date().toISOString() });
    if (list.length > 2000) list = list.slice(0, 2000);
    fs.writeFileSync(MARKETPLACE_EVENTS_FILE, JSON.stringify({ events: list }), 'utf8');
  } catch {
    /* non-blocking analytics */
  }
}

export function getPublishedMarketplaceCatalogForSeo() {
  const store = loadStore();
  return store.resources.filter(isPubliclyVisibleResource).map(toPublicCatalogItem);
}

export function resolvePublishedResourceBySlugOrRedirect(slugOrId: string): {
  status: 'found' | 'redirect' | 'not_found';
  item: ReturnType<typeof toPublicCatalogItem> | null;
  isCourse: boolean;
} {
  const key = cleanStr(slugOrId, 140);
  if (!key) return { status: 'not_found', item: null, isCourse: false };
  const store = loadStore();

  const exact = store.resources.find(
    (r) => isPubliclyVisibleResource(r) && (r.id === key || r.slug === key)
  );
  if (exact) {
    const mapped = toPublicCatalogItem(exact);
    return {
      status: 'found',
      item: mapped,
      isCourse: mapped.productType === 'online_course' ||
        mapped.category === 'online_courses' ||
        mapped.category === 'teacher_courses' ||
        mapped.category === 'learner_courses',
    };
  }

  const lowerKey = key.toLowerCase();
  const prevMatch = store.resources.find(
    (r) =>
      isPubliclyVisibleResource(r) &&
      Array.isArray(r.previousSlugs) &&
      r.previousSlugs.some((ps) => ps.toLowerCase() === lowerKey)
  );
  if (prevMatch) {
    const mapped = toPublicCatalogItem(prevMatch);
    return {
      status: 'redirect',
      item: mapped,
      isCourse: mapped.productType === 'online_course' ||
        mapped.category === 'online_courses' ||
        mapped.category === 'teacher_courses' ||
        mapped.category === 'learner_courses',
    };
  }

  return { status: 'not_found', item: null, isCourse: false };
}

export function findPublishedPublicResourceBySlug(slugOrId: string) {
  const res = resolvePublishedResourceBySlugOrRedirect(slugOrId);
  return res.status === 'found' ? res.item : null;
}

export function getMarketplaceEventSummary() {
  try {
    if (!fs.existsSync(MARKETPLACE_EVENTS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(MARKETPLACE_EVENTS_FILE, 'utf8')) as Partial<MarketplaceEventLog>;
    const counts: Record<string, number> = {};
    for (const ev of parsed.events ?? []) {
      counts[ev.type] = (counts[ev.type] ?? 0) + 1;
    }
    return counts;
  } catch {
    return {};
  }
}

const VALID_ACCESS_MODELS = new Set<PublicLibraryAccessModel>([
  'free',
  'free_preview_paid',
  'paid_download',
  'paid_read',
  'open_external',
]);

const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp']);
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

function defaultTaxPercent(): number {
  const raw = Number(process.env.PUBLIC_LIBRARY_TAX_PERCENT);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 50) return Math.round(raw * 100) / 100;
  return 15;
}

function roundMoney(v: number): number {
  return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

function loadStore(): PublicLibraryStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<PublicLibraryStore>;
      return {
        resources: Array.isArray(parsed.resources)
          ? parsed.resources.map((r) => ({
              ...r,
              sellerUserId: r.sellerUserId ?? null,
              sellerName: r.sellerName ?? r.authorOrPublisher ?? 'Mwalimu Hub Educator',
              isDownloadable: false,
              fullContentText: r.fullContentText ?? '',
              fileMimeType: r.fileMimeType ?? guessMimeType(r.fileName || r.fileStorageName || ''),
            }))
          : [],
        purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
        publicAccounts: Array.isArray(parsed.publicAccounts) ? parsed.publicAccounts : [],
        publicSessions: Array.isArray(parsed.publicSessions) ? parsed.publicSessions : [],
        publicOtpChallenges: Array.isArray(parsed.publicOtpChallenges)
          ? parsed.publicOtpChallenges
          : [],
        sellerWallets: Array.isArray(parsed.sellerWallets) ? parsed.sellerWallets : [],
        salesLedger: Array.isArray(parsed.salesLedger) ? parsed.salesLedger : [],
        payoutRequests: Array.isArray(parsed.payoutRequests) ? parsed.payoutRequests : [],
        platformPayouts: Array.isArray(parsed.platformPayouts) ? parsed.platformPayouts : [],
        taxConfig:
          parsed.taxConfig && Number.isFinite(Number(parsed.taxConfig.taxPercent))
            ? {
                taxPercent: Math.max(0, Math.min(50, roundMoney(Number(parsed.taxConfig.taxPercent)))),
                updatedAt: parsed.taxConfig.updatedAt || new Date().toISOString(),
                updatedBy: parsed.taxConfig.updatedBy || 'system',
              }
            : {
                taxPercent: defaultTaxPercent(),
                updatedAt: new Date().toISOString(),
                updatedBy: 'system',
              },
      };
    }
  } catch {
    // Fall back safely to empty real store (never seed fake records)
  }
  return {
    resources: [],
    purchases: [],
    publicAccounts: [],
    publicSessions: [],
    publicOtpChallenges: [],
    sellerWallets: [],
    salesLedger: [],
    payoutRequests: [],
    platformPayouts: [],
    taxConfig: {
      taxPercent: defaultTaxPercent(),
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
    },
  };
}

function saveStore(store: PublicLibraryStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_FILE);
}

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

const RESERVED_PUBLIC_SLUGS = new Set<string>([
  'resource',
  'course',
  'resources',
  'courses',
  'teaching-resources',
  'learning-resources',
  'schemes-of-work',
  'lesson-plans',
  'teaching-notes',
  'records-of-work',
  'teaching-aids',
  'cbc-curriculum',
  'teacher-development',
  'teacher-courses',
  'online-courses',
  'other-instructional',
  'textbooks',
  'set-books',
  'past-papers',
  'examinations',
  'revision-resources',
  'marking-schemes',
  'study-notes',
  'ebooks',
  'learner-courses',
  'other-learning',
]);

function slugifyTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function ensureUniqueSlug(
  store: PublicLibraryStore,
  requested: string,
  excludeId?: string
): string {
  let base = slugifyTitle(requested) || 'resource';
  if (RESERVED_PUBLIC_SLUGS.has(base)) base = `${base}-item`;
  const taken = new Set<string>();
  for (const r of store.resources) {
    if (excludeId && r.id === excludeId) continue;
    if (r.slug) taken.add(r.slug.toLowerCase());
    if (Array.isArray(r.previousSlugs)) {
      for (const ps of r.previousSlugs) taken.add(ps.toLowerCase());
    }
  }
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function isSafeExternalUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractYouTubeEmbedUrl(raw: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    let vid = '';
    if (host === 'youtu.be') {
      vid = u.pathname.replace(/^\//, '').split('/')[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname.startsWith('/embed/')) vid = u.pathname.split('/')[2] || '';
      else if (u.pathname.startsWith('/shorts/')) vid = u.pathname.split('/')[2] || '';
      else vid = u.searchParams.get('v') || '';
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(vid)) {
      return `https://www.youtube-nocookie.com/embed/${vid}?rel=0&modestbranding=1`;
    }
  } catch {
    return '';
  }
  return '';
}

function guessMimeType(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.txt' || ext === '.md') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)} *** ${digits.slice(-3)}`;
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function resolveConfinedPublicFile(fileStorageName: string): string | null {
  if (!fileStorageName || /[/\\]/.test(fileStorageName) || fileStorageName.includes('..')) {
    return null;
  }
  fs.mkdirSync(FILES_DIR, { recursive: true });
  const resolved = path.resolve(FILES_DIR, fileStorageName);
  if (!resolved.startsWith(FILES_DIR + path.sep)) return null;
  return resolved;
}

function isFreeAccess(model: PublicLibraryAccessModel, priceKes: number): boolean {
  return model === 'free' || priceKes <= 0;
}

function hasValidAccessToken(store: PublicLibraryStore, resourceId: string, rawToken: string): boolean {
  if (!rawToken) return false;
  const tokenHash = sha256(rawToken);
  return store.purchases.some(
    (p) => p.resourceId === resourceId && p.status === 'verified' && p.accessTokenHash === tokenHash
  );
}

export function normalizePublicReaderEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return null;
  return trimmed;
}

export function extractMpesaCodeFromText(raw: string): string | null {
  const upper = raw.toUpperCase();
  // First check exact single-token code
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z0-9]{10}$/.test(compact) && /[A-Z]/.test(compact) && /\d/.test(compact)) {
    return compact;
  }
  // Extract 10-character alphanumeric M-Pesa confirmation code from full pasted SMS text
  const matches = upper.match(/\b[A-Z0-9]{10}\b/g) || [];
  for (const token of matches) {
    if (/[A-Z]/.test(token) && /\d/.test(token)) {
      return token;
    }
  }
  return null;
}

function hashReaderPassword(password: string, salt?: string): { salt: string; hash: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(password, s, 64).toString('hex');
  return { salt: s, hash: h };
}

function verifyReaderPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function getPublicSessionFromReq(
  store: PublicLibraryStore,
  req: Request
): { account: PublicReaderAccount; session: PublicReaderSession } | null {
  const headerToken = cleanStr(req.headers['x-public-lib-token'], 160);
  const queryToken = cleanStr(req.query.pubSession, 160);
  const rawToken = headerToken || queryToken;
  if (!rawToken) return null;
  const tokenHash = sha256(rawToken);
  const nowMs = Date.now();
  const session = store.publicSessions.find(
    (s) => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > nowMs
  );
  if (!session) return null;
  const account = store.publicAccounts.find((a) => a.id === session.accountId);
  if (!account) return null;
  return { account, session };
}

function hasPublicReaderVerifiedPurchase(
  store: PublicLibraryStore,
  resourceId: string,
  req: Request
): boolean {
  const active = getPublicSessionFromReq(store, req);
  if (!active) return false;
  const email = active.account.email.toLowerCase();
  return store.purchases.some(
    (p) =>
      p.resourceId === resourceId &&
      p.status === 'verified' &&
      (p.buyerEmail || '').toLowerCase() === email
  );
}

const DEFAULT_PUBLIC_LIBRARY_TILL = '4374216';

export function buildPublicPaymentInstructions() {
  const daraja = getDarajaConfig();
  const rawType = (process.env.PUBLIC_LIBRARY_MPESA_TYPE || '').trim().toLowerCase();
  const paybillEnv = (process.env.PUBLIC_LIBRARY_PAYBILL || '').trim();
  const tillEnv = (process.env.PUBLIC_LIBRARY_TILL || '').trim();
  const accountName = (process.env.PUBLIC_LIBRARY_ACCOUNT_NAME || 'MWALIMU LIBRARY').trim();
  const supportPhone = (process.env.PUBLIC_LIBRARY_SUPPORT_PHONE || '').trim();

  const effectiveType: 'paybill' | 'till' =
    rawType === 'paybill' || (paybillEnv && !tillEnv) ? 'paybill' : 'till';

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
      : 'Manual Paybill/Till details have not been configured on the server yet. Set PUBLIC_LIBRARY_PAYBILL (or PUBLIC_LIBRARY_TILL) in server environment settings.',
  };
}

function computeTaxSplit(grossAmountKes: number, taxPercent: number) {
  const gross = Math.max(0, roundMoney(grossAmountKes));
  const pct = Math.max(0, Math.min(50, roundMoney(taxPercent)));
  const taxAmountKes = roundMoney(gross * (pct / 100));
  const netSellerAmountKes = roundMoney(Math.max(0, gross - taxAmountKes));
  return { grossAmountKes: gross, taxPercent: pct, taxAmountKes, netSellerAmountKes };
}

function creditSellerEarningsForVerifiedPurchase(
  store: PublicLibraryStore,
  purchase: PublicLibraryPurchase
): void {
  // Prevent double-crediting the same purchase
  if (store.salesLedger.some((entry) => entry.purchaseId === purchase.id)) return;

  const resource = store.resources.find((r) => r.id === purchase.resourceId);
  const sellerUserId = purchase.sellerUserId ?? resource?.sellerUserId ?? null;
  const sellerName = resource?.sellerName || resource?.authorOrPublisher || 'Mwalimu Hub Educator';
  const split = computeTaxSplit(purchase.amountKes, purchase.taxPercent || store.taxConfig.taxPercent);

  purchase.taxPercent = split.taxPercent;
  purchase.taxAmountKes = split.taxAmountKes;
  purchase.netSellerAmountKes = split.netSellerAmountKes;

  if (sellerUserId) {
    const wallet = store.sellerWallets.find((w) => w.userId === sellerUserId);
    if (wallet) {
      wallet.balanceKes = roundMoney(wallet.balanceKes + split.netSellerAmountKes);
      wallet.grossEarningsKes = roundMoney(wallet.grossEarningsKes + split.grossAmountKes);
      wallet.taxWithheldKes = roundMoney(wallet.taxWithheldKes + split.taxAmountKes);
      wallet.netEarningsKes = roundMoney(wallet.netEarningsKes + split.netSellerAmountKes);
      wallet.totalSalesCount += 1;
    }
  }

  store.salesLedger.unshift({
    id: `sale_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    purchaseId: purchase.id,
    resourceId: purchase.resourceId,
    resourceTitle: purchase.resourceTitle,
    sellerUserId,
    sellerName,
    buyerPhoneMasked: purchase.buyerPhoneMasked,
    grossAmountKes: split.grossAmountKes,
    taxPercent: split.taxPercent,
    taxAmountKes: split.taxAmountKes,
    netSellerAmountKes: split.netSellerAmountKes,
    createdAt: new Date().toISOString(),
  });

  recordMarketplaceEvent({
    type: 'purchase_completed',
    category: resource?.category,
    resourceId: purchase.resourceId,
  });
}

function toPublicCatalogItem(r: PublicLibraryResource) {
  const free = isFreeAccess(r.accessModel, r.priceKes);
  const kicdRef = (r.kicdApprovalRef || '').trim();
  const kicdApproved = Boolean(r.kicdApproved && kicdRef);
  const adType: PublicLibraryAdType =
    r.adType && VALID_AD_TYPES.has(r.adType)
      ? r.adType
      : r.isSponsored
        ? 'sponsored'
        : 'none';
  const verificationStatus: PublicLibraryVerificationStatus =
    r.verificationStatus && VALID_VERIFICATION_STATUSES.has(r.verificationStatus)
      ? r.verificationStatus
      : 'unverified';
  const isCourse =
    r.category === 'online_courses' ||
    r.category === 'teacher_courses' ||
    r.category === 'learner_courses';

  return {
    id: r.id,
    slug: r.slug,
    sellerUserId: r.sellerUserId,
    sellerName: r.sellerName || r.authorOrPublisher,
    title: r.title,
    shortDescription: r.shortDescription,
    fullDescription: r.fullDescription,
    category: r.category,
    audience: resolveResourceAudience(r),
    gradeLevel: r.gradeLevel,
    learningArea: r.learningArea,
    term: r.term || '',
    academicYear: r.academicYear || '',
    contentsSummary: r.contentsSummary || '',
    learningOutcomes: r.learningOutcomes || '',
    productType: r.productType || (isCourse ? 'online_course' : 'digital_read'),
    format: r.format,
    authorOrPublisher: r.authorOrPublisher,
    copyrightHolder: r.copyrightHolder,
    licenseType: r.licenseType,
    licenseNotes: r.licenseNotes,
    accessModel: free ? 'free' : 'paid_read',
    priceKes: free ? 0 : r.priceKes,
    isDownloadable: false,
    previewText: r.previewText,
    hasFile: Boolean(r.fileStorageName),
    hasTextContent: Boolean(r.fullContentText),
    hasVideoEmbed: Boolean(extractYouTubeEmbedUrl(r.externalUrl)),
    fileName: r.fileName,
    fileMimeType: r.fileMimeType || guessMimeType(r.fileName || r.fileStorageName || ''),
    // Never expose downloadable raw external URLs on the catalog card
    externalUrl: '',
    thumbnailUrl: r.thumbnailUrl,
    isFeatured: r.isFeatured,
    verificationStatus,
    verifiedAt: verificationStatus === 'verified' ? r.verifiedAt || r.publishedAt || null : null,
    kicdApproved,
    kicdApprovalRef: kicdApproved ? kicdRef : '',
    isSponsored: adType !== 'none',
    adType,
    sponsorLabel: adType !== 'none' ? cleanStr(r.sponsorLabel, 60) : '',
    viewCount: r.viewCount,
    downloadCount: 0,
    previewCount: r.previewCount,
    publishedAt: r.publishedAt,
    updatedAt: r.updatedAt,
  };
}

function writeUploadedBase64File(fileBase64: string, requestedName: string): {
  storageName: string;
  fileName: string;
  mimeType: string;
} | { error: string } {
  const ext = path.extname(requestedName || '.pdf').toLowerCase() || '.pdf';
  if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
    return { error: 'Unsupported file format. Use PDF, TXT, MD, PNG, JPG, or WEBP.' };
  }
  const rawB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
  const buf = Buffer.from(rawB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    return { error: 'Uploaded file must be between 1 byte and 12 MB.' };
  }
  fs.mkdirSync(FILES_DIR, { recursive: true });
  const storageName = `pub_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const targetPath = resolveConfinedPublicFile(storageName);
  if (!targetPath) return { error: 'Invalid upload file path.' };
  fs.writeFileSync(targetPath, buf);
  return {
    storageName,
    fileName: requestedName || `resource${ext}`,
    mimeType: guessMimeType(requestedName || storageName),
  };
}

export interface PublicLibAuthVerifier {
  (req: Request): Promise<{
    ok: boolean;
    status: number;
    message?: string;
    user?: {
      userId: string;
      role: 'student' | 'teacher' | 'admin';
      schoolId: string | null;
      isPlatformAdmin: boolean;
    };
  }>;
}

export function registerPublicLibraryRoutes(
  app: Express,
  verifySession: PublicLibAuthVerifier
): void {
  // ---------------------------------------------------------------------------
  // ANONYMOUS PUBLIC CATALOGUE (NO LOGIN REQUIRED — strictly published & view-only)
  // ---------------------------------------------------------------------------
  app.get('/api/public-library/resources', (req: Request, res: Response) => {
    const q = cleanStr(req.query.q, 120).toLowerCase();
    const category = cleanStr(req.query.category, 40);
    const audience = cleanStr(req.query.audience, 20).toLowerCase();
    const grade = cleanStr(req.query.grade, 40).toLowerCase();
    const learningArea = cleanStr(req.query.learningArea, 60).toLowerCase();
    const term = cleanStr(req.query.term, 30).toLowerCase();
    const academicYear = cleanStr(req.query.academicYear, 12).toLowerCase();
    const pricing = cleanStr(req.query.pricing, 20).toLowerCase();
    const verifiedOnly = cleanStr(req.query.verified, 10).toLowerCase() === 'true';
    const sort = cleanStr(req.query.sort, 20).toLowerCase() || 'recent';

    const store = loadStore();
    const allPublished = store.resources.filter(isPubliclyVisibleResource);
    let list = [...allPublished];

    if (audience && audience !== 'all') list = list.filter((r) => matchesAudienceFilter(r, audience));
    if (category && category !== 'all') list = list.filter((r) => r.category === category);
    if (grade && grade !== 'all') list = list.filter((r) => r.gradeLevel.toLowerCase().includes(grade));
    if (learningArea && learningArea !== 'all') {
      list = list.filter((r) => r.learningArea.toLowerCase().includes(learningArea));
    }
    if (term && term !== 'all') {
      list = list.filter((r) => (r.term || '').toLowerCase() === term);
    }
    if (academicYear && academicYear !== 'all') {
      list = list.filter((r) => (r.academicYear || '').toLowerCase() === academicYear);
    }
    if (pricing === 'free') list = list.filter((r) => isFreeAccess(r.accessModel, r.priceKes));
    if (pricing === 'paid') list = list.filter((r) => !isFreeAccess(r.accessModel, r.priceKes));
    if (verifiedOnly) list = list.filter((r) => r.verificationStatus === 'verified');
    if (q) {
      list = list.filter((r) =>
        `${r.title} ${r.shortDescription} ${r.learningArea} ${r.gradeLevel} ${r.term || ''} ${r.academicYear || ''} ${r.authorOrPublisher} ${r.sellerName}`
          .toLowerCase()
          .includes(q)
      );
    }

    if (sort === 'popular') {
      list.sort((a, b) => b.viewCount - a.viewCount);
    } else if (sort === 'price_asc') {
      list.sort((a, b) => a.priceKes - b.priceKes);
    } else if (sort === 'price_desc') {
      list.sort((a, b) => b.priceKes - a.priceKes);
    } else if (sort === 'featured') {
      list.sort(
        (a, b) =>
          Number(b.isFeatured) - Number(a.isFeatured) ||
          Date.parse(b.publishedAt || b.createdAt) - Date.parse(a.publishedAt || a.createdAt)
      );
    } else {
      list.sort((a, b) => Date.parse(b.publishedAt || b.createdAt) - Date.parse(a.publishedAt || a.createdAt));
    }

    const sponsoredItems = list
      .filter((r) => r.isSponsored || (r.adType && r.adType !== 'none'))
      .map(toPublicCatalogItem);
    const organicItems = list
      .filter((r) => !r.isSponsored && (!r.adType || r.adType === 'none'))
      .map(toPublicCatalogItem);

    const grades = Array.from(new Set(allPublished.map((r) => r.gradeLevel).filter(Boolean))).sort();
    const learningAreas = Array.from(new Set(allPublished.map((r) => r.learningArea).filter(Boolean))).sort();
    const terms = Array.from(new Set(allPublished.map((r) => r.term || '').filter(Boolean))).sort();
    const academicYears = Array.from(new Set(allPublished.map((r) => r.academicYear || '').filter(Boolean))).sort();
    const categoryCounts: Record<string, number> = {};
    const audienceCounts = { teaching: 0, learning: 0 };
    for (const r of allPublished) {
      categoryCounts[r.category] = (categoryCounts[r.category] ?? 0) + 1;
      if (matchesAudienceFilter(r, 'teaching')) audienceCounts.teaching += 1;
      if (matchesAudienceFilter(r, 'learning')) audienceCounts.learning += 1;
    }

    res.json({
      ok: true,
      brand: 'Mwalimu Hub Library',
      tagline: "Kenya's Verified Marketplace for Teaching and Learning Resources.",
      attribution: 'Powered by Hart Technologies',
      viewOnly: true,
      taxPercent: store.taxConfig.taxPercent,
      resources: list.map(toPublicCatalogItem),
      sponsored: sponsoredItems,
      organic: organicItems,
      facets: { grades, learningAreas, terms, academicYears, categoryCounts, audienceCounts },
    });
  });

  app.get('/api/public-library/resources/:idOrSlug', (req: Request, res: Response) => {
    const key = cleanStr(req.params.idOrSlug, 140);
    const store = loadStore();
    let redirectedFromSlug = '';
    let item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === key || r.slug === key)
    );
    if (!item) {
      const lowerKey = key.toLowerCase();
      item = store.resources.find(
        (r) =>
          isPubliclyVisibleResource(r) &&
          Array.isArray(r.previousSlugs) &&
          r.previousSlugs.some((ps) => ps.toLowerCase() === lowerKey)
      );
      if (item) redirectedFromSlug = key;
    }
    if (!item) {
      return void res.status(404).json({ error: 'Public resource not found.' });
    }
    const related = store.resources
      .filter(
        (r) =>
          isPubliclyVisibleResource(r) &&
          r.id !== item.id &&
          (r.category === item.category ||
            (r.gradeLevel && r.gradeLevel === item.gradeLevel) ||
            (r.learningArea && r.learningArea === item.learningArea))
      )
      .sort(
        (a, b) =>
          Number(b.category === item.category) - Number(a.category === item.category) ||
          Number(b.gradeLevel === item.gradeLevel) - Number(a.gradeLevel === item.gradeLevel) ||
          b.viewCount - a.viewCount
      )
      .slice(0, 4)
      .map(toPublicCatalogItem);

    const mapped = toPublicCatalogItem(item);
    const isCourse =
      mapped.productType === 'online_course' ||
      mapped.category === 'online_courses' ||
      mapped.category === 'teacher_courses' ||
      mapped.category === 'learner_courses';
    const canonicalPath = isCourse
      ? `/library/course/${encodeURIComponent(mapped.slug || mapped.id)}`
      : `/library/resource/${encodeURIComponent(mapped.slug || mapped.id)}`;

    res.json({
      ok: true,
      viewOnly: true,
      canonicalPath,
      ...(redirectedFromSlug ? { redirectedFromSlug } : {}),
      resource: mapped,
      related,
    });
  });

  // Privacy-safe marketplace discovery events (no PII / no payment details)
  app.post('/api/public-library/events', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = cleanStr(body.eventType, 30);
    if (!['category_view', 'search'].includes(eventType)) {
      return void res.status(400).json({ error: 'Invalid eventType.' });
    }
    recordMarketplaceEvent({
      type: eventType as 'category_view' | 'search',
      category: cleanStr(body.category, 40) || undefined,
      queryLen: typeof body.query === 'string' ? Math.min(200, body.query.trim().length) : undefined,
    });
    res.json({ ok: true });
  });

  // Real usage & monetization event tracking (zero PII / zero payment secrets)
  app.post('/api/public-library/resources/:id/event', (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const eventType = cleanStr((req.body as Record<string, unknown>)?.eventType, 30) as MarketplaceEventType;
    const allowed: MarketplaceEventType[] = [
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
    ];
    if (!allowed.includes(eventType)) {
      return void res.status(400).json({ error: 'Invalid eventType.' });
    }
    const store = loadStore();
    const item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === id || r.slug === id)
    );
    if (!item) return void res.status(404).json({ error: 'Resource not found.' });

    if (eventType === 'view') item.viewCount += 1;
    if (eventType === 'preview') item.previewCount += 1;
    saveStore(store);
    recordMarketplaceEvent({
      type: eventType,
      category: item.category,
      resourceId: item.id,
    });
    res.json({ ok: true, viewCount: item.viewCount, previewCount: item.previewCount });
  });

  // ---------------------------------------------------------------------------
  // PUBLIC LIBRARY EMAIL AUTH (strictly separate from school username login)
  // ---------------------------------------------------------------------------
  app.post('/api/public-library/auth/register', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = normalizePublicReaderEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const name = cleanStr(body.name, 80) || (email ? email.split('@')[0] : '');

    if (!email) {
      return void res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return void res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const store = loadStore();
    if (store.publicAccounts.some((a) => a.email.toLowerCase() === email)) {
      return void res.status(409).json({
        error: 'An account with this email already exists in the Public Library. Please sign in instead.',
      });
    }

    const now = new Date().toISOString();
    const { salt, hash } = hashReaderPassword(password);
    const account: PublicReaderAccount = {
      id: `pubacc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      email,
      name,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      lastLoginAt: now,
    };

    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    store.publicAccounts.push(account);
    store.publicSessions = store.publicSessions.filter((s) => Date.parse(s.expiresAt) > Date.now());
    store.publicSessions.push({
      tokenHash: sha256(rawToken),
      accountId: account.id,
      email: account.email,
      createdAt: now,
      expiresAt,
    });
    saveStore(store);

    const purchases = store.purchases
      .filter((p) => (p.buyerEmail || '').toLowerCase() === email)
      .slice(0, 100)
      .map((p) => ({
        id: p.id,
        resourceId: p.resourceId,
        resourceTitle: p.resourceTitle,
        amountKes: p.amountKes,
        status: p.status,
        paymentMethod: p.paymentMethod || 'stk_push',
        mpesaReceipt: p.mpesaReceipt,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      }));

    res.status(201).json({
      ok: true,
      sessionToken: rawToken,
      account: { id: account.id, email: account.email, name: account.name },
      purchases,
    });
  });

  app.post('/api/public-library/auth/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = normalizePublicReaderEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      return void res.status(400).json({ error: 'Enter your email and password.' });
    }

    const store = loadStore();
    const account = store.publicAccounts.find((a) => a.email.toLowerCase() === email);
    if (!account || !verifyReaderPassword(password, account.passwordSalt, account.passwordHash)) {
      return void res.status(401).json({ error: 'Invalid email or password for Public Library.' });
    }

    const now = new Date().toISOString();
    account.lastLoginAt = now;
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    store.publicSessions = store.publicSessions.filter((s) => Date.parse(s.expiresAt) > Date.now());
    store.publicSessions.push({
      tokenHash: sha256(rawToken),
      accountId: account.id,
      email: account.email,
      createdAt: now,
      expiresAt,
    });
    saveStore(store);

    const purchases = store.purchases
      .filter((p) => (p.buyerEmail || '').toLowerCase() === email)
      .slice(0, 100)
      .map((p) => ({
        id: p.id,
        resourceId: p.resourceId,
        resourceTitle: p.resourceTitle,
        amountKes: p.amountKes,
        status: p.status,
        paymentMethod: p.paymentMethod || 'stk_push',
        mpesaReceipt: p.mpesaReceipt,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      }));

    res.json({
      ok: true,
      sessionToken: rawToken,
      account: { id: account.id, email: account.email, name: account.name },
      purchases,
    });
  });

  app.get('/api/public-library/auth/me', (req: Request, res: Response) => {
    const store = loadStore();
    const active = getPublicSessionFromReq(store, req);
    if (!active) {
      return void res.status(401).json({ error: 'Not signed in to Public Library.' });
    }
    const email = active.account.email.toLowerCase();
    const purchases = store.purchases
      .filter((p) => (p.buyerEmail || '').toLowerCase() === email)
      .slice(0, 100)
      .map((p) => ({
        id: p.id,
        resourceId: p.resourceId,
        resourceTitle: p.resourceTitle,
        amountKes: p.amountKes,
        status: p.status,
        paymentMethod: p.paymentMethod || 'stk_push',
        mpesaReceipt: p.mpesaReceipt,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      }));

    res.json({
      ok: true,
      account: { id: active.account.id, email: active.account.email, name: active.account.name },
      purchases,
    });
  });

  app.post('/api/public-library/auth/logout', (req: Request, res: Response) => {
    const rawToken = cleanStr(req.headers['x-public-lib-token'], 160);
    if (rawToken) {
      const store = loadStore();
      const tokenHash = sha256(rawToken);
      store.publicSessions = store.publicSessions.filter((s) => s.tokenHash !== tokenHash);
      saveStore(store);
    }
    res.json({ ok: true });
  });

  app.post('/api/public-library/auth/forgot-otp', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = normalizePublicReaderEmail(body.email);
    if (!email) {
      return void res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const store = loadStore();
    const nowMs = Date.now();
    store.publicOtpChallenges = store.publicOtpChallenges.filter(
      (c) => Date.parse(c.expiresAt) > nowMs
    );

    const account = store.publicAccounts.find((a) => a.email.toLowerCase() === email);
    if (!account) {
      return void res.status(404).json({
        error: 'No Public Library account was found for that email address.',
      });
    }

    const recent = store.publicOtpChallenges.find(
      (c) => c.email.toLowerCase() === email && nowMs - Date.parse(c.sentAt) < 45_000
    );
    if (recent) {
      const waitSec = Math.max(1, Math.ceil((45_000 - (nowMs - Date.parse(recent.sentAt))) / 1000));
      return void res.status(429).json({
        error: `Please wait ${waitSec}s before requesting another OTP code.`,
      });
    }

    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail =
      process.env.EMAIL_FROM?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      'Mwalimu Hub <onboarding@resend.dev>';
    if (!resendKey) {
      return void res.status(503).json({
        error:
          'Email OTP delivery is not configured yet on this server. Contact supportdesk@mwalimuhubkenya.co.ke for assistance.',
      });
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = crypto.createHmac('sha256', salt).update(otpCode).digest('hex');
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
      return void res.status(502).json({
        error: 'Could not send the reset OTP email right now. Please try again shortly.',
      });
    }

    const challenge: PublicReaderOtpChallenge = {
      id: `pl_otp_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
      accountId: account.id,
      email,
      salt,
      otpHash,
      sentAt,
      expiresAt,
      attempts: 0,
    };
    store.publicOtpChallenges = [
      ...store.publicOtpChallenges.filter((c) => c.email.toLowerCase() !== email),
      challenge,
    ];
    saveStore(store);

    const [localPart, domainPart] = email.split('@');
    const maskedEmail =
      localPart.length <= 2
        ? `${localPart[0] || '*'}*@${domainPart}`
        : `${localPart.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, localPart.length - 2)))}@${domainPart}`;

    res.json({
      ok: true,
      email,
      maskedEmail,
      expiresInSeconds,
    });
  });

  app.post('/api/public-library/auth/reset-otp', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = normalizePublicReaderEmail(body.email);
    const otp = cleanStr(body.otp, 12).replace(/\s+/g, '');
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!email) {
      return void res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!/^\d{6}$/.test(otp)) {
      return void res.status(400).json({ error: 'Enter the 6-digit OTP code sent to your email.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return void res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    const store = loadStore();
    const nowMs = Date.now();
    const idx = store.publicOtpChallenges.findIndex((c) => c.email.toLowerCase() === email);
    const challenge = idx >= 0 ? store.publicOtpChallenges[idx] : null;
    if (!challenge || Date.parse(challenge.expiresAt) <= nowMs) {
      if (idx >= 0) {
        store.publicOtpChallenges.splice(idx, 1);
        saveStore(store);
      }
      return void res.status(400).json({
        error: 'This OTP code has expired. Request a new 6-digit code.',
      });
    }

    if (challenge.attempts >= 5) {
      store.publicOtpChallenges.splice(idx, 1);
      saveStore(store);
      return void res.status(429).json({
        error: 'Too many invalid attempts. Request a new OTP code.',
      });
    }

    const expectedHex = crypto.createHmac('sha256', challenge.salt).update(otp).digest('hex');
    const match =
      expectedHex.length === challenge.otpHash.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(challenge.otpHash, 'hex'));

    if (!match) {
      challenge.attempts += 1;
      saveStore(store);
      return void res.status(400).json({
        error: 'Invalid 6-digit OTP code. Please check your email and try again.',
      });
    }

    const account = store.publicAccounts.find((a) => a.id === challenge.accountId);
    if (!account) {
      store.publicOtpChallenges.splice(idx, 1);
      saveStore(store);
      return void res.status(404).json({ error: 'Account not found.' });
    }

    const { salt, hash } = hashReaderPassword(newPassword);
    account.passwordSalt = salt;
    account.passwordHash = hash;
    account.lastLoginAt = new Date(nowMs).toISOString();

    // Remove used OTP and invalidate existing sessions, then sign the user in cleanly
    store.publicOtpChallenges.splice(idx, 1);
    store.publicSessions = store.publicSessions.filter(
      (s) => s.accountId !== account.id && Date.parse(s.expiresAt) > nowMs
    );
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    store.publicSessions.push({
      tokenHash: sha256(rawToken),
      accountId: account.id,
      email: account.email,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt,
    });
    saveStore(store);

    const purchases = store.purchases
      .filter((p) => (p.buyerEmail || '').toLowerCase() === email)
      .slice(0, 100)
      .map((p) => ({
        id: p.id,
        resourceId: p.resourceId,
        resourceTitle: p.resourceTitle,
        amountKes: p.amountKes,
        status: p.status,
        paymentMethod: p.paymentMethod || 'stk_push',
        mpesaReceipt: p.mpesaReceipt,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      }));

    res.json({
      ok: true,
      sessionToken: rawToken,
      account: { id: account.id, email: account.email, name: account.name },
      purchases,
      message: 'Password reset complete. You are now signed in.',
    });
  });

  // Real Lipa na M-Pesa payment instructions (Paybill/Till + Daraja availability)
  app.get('/api/public-library/payment-instructions', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      ...buildPublicPaymentInstructions(),
    });
  });

  // Protected in-app viewer metadata (text notes + YouTube embed + file streaming URL) — NO download!
  app.get('/api/public-library/resources/:id/viewer', (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const accessToken = cleanStr(req.query.token, 128);
    const pubSession = cleanStr(req.query.pubSession, 160) || cleanStr(req.headers['x-public-lib-token'], 160);
    const store = loadStore();
    const item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === id || r.slug === id)
    );
    if (!item) return void res.status(404).json({ error: 'Public resource not found.' });

    const free = isFreeAccess(item.accessModel, item.priceKes);
    const hasEmailUnlock = hasPublicReaderVerifiedPurchase(store, item.id, req);
    if (!free && !hasValidAccessToken(store, item.id, accessToken) && !hasEmailUnlock) {
      return void res.status(402).json({
        error: 'Pay inside the library (or sign in with the email you used to purchase) to unlock full view-only access.',
      });
    }

    const embedUrl = extractYouTubeEmbedUrl(item.externalUrl);
    const qs = new URLSearchParams();
    if (accessToken) qs.set('token', accessToken);
    else if (hasEmailUnlock && pubSession) qs.set('pubSession', pubSession);
    const fileUrl = item.fileStorageName
      ? `/api/public-library/resources/${encodeURIComponent(item.id)}/stream${qs.toString() ? `?${qs.toString()}` : ''}`
      : '';

    res.json({
      ok: true,
      viewOnly: true,
      title: item.title,
      authorOrPublisher: item.authorOrPublisher,
      copyrightHolder: item.copyrightHolder,
      fileName: item.fileName,
      fileMimeType: item.fileMimeType || guessMimeType(item.fileName || item.fileStorageName || ''),
      fileUrl,
      videoEmbedUrl: embedUrl,
      contentText: item.fullContentText || item.previewText || item.fullDescription || '',
    });
  });

  // Inline non-downloadable streaming endpoint (strictly Content-Disposition: inline)
  app.get('/api/public-library/resources/:id/stream', (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const accessToken = cleanStr(req.query.token, 128);
    const store = loadStore();
    const item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === id || r.slug === id)
    );
    if (!item) return void res.status(404).json({ error: 'Public resource not found.' });

    if (!isFreeAccess(item.accessModel, item.priceKes)) {
      if (
        !hasValidAccessToken(store, item.id, accessToken) &&
        !hasPublicReaderVerifiedPurchase(store, item.id, req)
      ) {
        return void res.status(402).json({ error: 'Verified in-app payment is required to view this resource.' });
      }
    }

    const filePath = resolveConfinedPublicFile(item.fileStorageName);
    if (!filePath || !fs.existsSync(filePath)) {
      return void res.status(404).json({ error: 'File is not available for inline viewing.' });
    }

    const mime = item.fileMimeType || guessMimeType(item.fileName || item.fileStorageName);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.sendFile(filePath);
  });

  // Downloads are permanently disabled for Public Library resources
  app.get('/api/public-library/resources/:id/download', (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'Public library resources are strictly view-only inside Mwalimu Hub and cannot be downloaded.',
    });
  });

  // Real Daraja M-Pesa STK Push checkout for paid public resources (money stays in-app in Seller Wallet!)
  app.post('/api/public-library/resources/:id/checkout', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawPhone = cleanStr(body.phone, 24);
    const store = loadStore();
    const rawReaderHeader = cleanStr(req.header('x-public-lib-token') || '', 160);
    const activeReader = rawReaderHeader ? getPublicSessionFromReq(store, req) : null;
    if (rawReaderHeader && !activeReader) {
      return void res.status(401).json({
        ok: false,
        code: 'reader_session_expired',
        error: 'Your Library session has expired. Please sign in again to keep this purchase on your account.',
      });
    }
    const buyerEmail = activeReader?.account.email || normalizePublicReaderEmail(body.buyerEmail) || '';
    const item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === id || r.slug === id)
    );
    if (!item) return void res.status(404).json({ error: 'Public resource not found.' });
    if (isFreeAccess(item.accessModel, item.priceKes)) {
      return void res.status(400).json({ error: 'This resource is free and does not require payment.' });
    }

    const phone = normalizeKenyaPhone(rawPhone);
    if (!phone) {
      return void res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' });
    }
    const phoneMasked = maskPhone(phone);
    const idempotencyKey = cleanStr(req.header('Idempotency-Key') || body.idempotencyKey || '', 128).replace(/[^A-Za-z0-9._:-]/g, '');

    if (activeReader) {
      const owned = store.purchases.some(
        (p) =>
          p.resourceId === item.id &&
          p.status === 'verified' &&
          (p.readerAccountId === activeReader.account.id ||
            (p.buyerEmail && p.buyerEmail.toLowerCase() === activeReader.account.email.toLowerCase()))
      );
      if (owned) {
        return void res.json({
          ok: true,
          alreadyOwned: true,
          status: 'verified',
          message: 'You already own this resource.',
        });
      }
    }

    const daraja = getDarajaConfig();
    if (!daraja.isConfigured) {
      return void res.status(503).json({
        ok: false,
        code: 'daraja_not_configured',
        retryable: true,
        error: 'M-Pesa STK Push is temporarily unavailable because payment credentials are not configured on the server. No money was charged. Please try again later or use Paybill/Till SMS code verification.',
        missing: daraja.missing,
      });
    }

    if (idempotencyKey.length >= 8) {
      const existing = store.purchases.find((p) => p.idempotencyKey === idempotencyKey);
      if (existing) {
        if (existing.resourceId !== item.id) {
          return void res.status(409).json({ error: 'Idempotency key was already used for a different resource.' });
        }
        return void res.json({
          ok: true,
          reused: true,
          purchaseId: existing.id,
          checkoutRequestId: existing.checkoutRequestId,
          status: existing.status,
          amountKes: existing.amountKes,
          message: existing.status === 'verified'
            ? 'This payment is already confirmed.'
            : 'An M-Pesa prompt for this order is already in progress. Check your phone.',
        });
      }
    }

    try {
      const token = await getDarajaAccessToken(daraja);
      const timestamp = formatDarajaTimestamp();
      const password = buildStkPassword(daraja.shortcode, daraja.passkey, timestamp);
      const amount = Math.max(1, Math.ceil(item.priceKes));
      const baseCallback =
        daraja.callbackUrl ||
        `${(process.env.APP_URL || '').replace(/\/+$/, '')}/api/public-library/mpesa/callback`;
      const cbSecret = String(process.env.MPESA_CALLBACK_SECRET || process.env.DARAJA_CALLBACK_SECRET || '').trim();
      const callbackUrl = cbSecret
        ? (() => {
            try {
              const u = new URL(baseCallback);
              if (!u.searchParams.has('token')) u.searchParams.set('token', cbSecret);
              return u.toString();
            } catch {
              return baseCallback;
            }
          })()
        : baseCallback;

      const stkRes = await fetch(daraja.endpoints.stkPushUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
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
          AccountReference: `LIB-${item.id.slice(-8)}`.slice(0, 12),
          TransactionDesc: 'Public Library View Access',
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const stkJson = (await stkRes.json().catch(() => ({}))) as {
        ResponseCode?: string;
        CheckoutRequestID?: string;
        MerchantRequestID?: string;
        CustomerMessage?: string;
        errorMessage?: string;
      };
      if (!stkRes.ok || String(stkJson.ResponseCode) !== '0' || !stkJson.CheckoutRequestID) {
        return void res.status(502).json({
          ok: false,
          retryable: true,
          error: stkJson.errorMessage || stkJson.CustomerMessage || 'M-Pesa STK Push could not be initiated.',
        });
      }

      const split = computeTaxSplit(amount, store.taxConfig.taxPercent);
      const rawAccessToken = crypto.randomBytes(24).toString('hex');
      const purchase: PublicLibraryPurchase = {
        id: `pubp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        resourceId: item.id,
        resourceTitle: item.title,
        sellerUserId: item.sellerUserId,
        userId: null,
        readerAccountId: activeReader?.account.id,
        idempotencyKey: idempotencyKey.length >= 8 ? idempotencyKey : undefined,
        merchantRequestId: cleanStr(stkJson.MerchantRequestID || '', 120) || undefined,
        expectedAmountKes: split.grossAmountKes,
        buyerEmail: buyerEmail || undefined,
        buyerPhoneMasked: phoneMasked,
        amountKes: split.grossAmountKes,
        taxPercent: split.taxPercent,
        taxAmountKes: split.taxAmountKes,
        netSellerAmountKes: split.netSellerAmountKes,
        currency: 'KES',
        paymentMethod: 'stk_push',
        mpesaReceipt: '',
        checkoutRequestId: stkJson.CheckoutRequestID,
        accessTokenHash: sha256(rawAccessToken),
        status: 'pending',
        createdAt: new Date().toISOString(),
        verifiedAt: null,
      };
      store.purchases.unshift(purchase);
      saveStore(store);

      res.json({
        ok: true,
        purchaseId: purchase.id,
        checkoutRequestId: purchase.checkoutRequestId,
        merchantRequestId: purchase.merchantRequestId || '',
        accessToken: rawAccessToken,
        status: 'pending',
        amountKes: split.grossAmountKes,
        taxPercent: split.taxPercent,
        message: stkJson.CustomerMessage || 'Check your phone to enter your M-Pesa PIN.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message.slice(0, 180) : 'Payment gateway could not be reached.',
      });
    }
  });

  // Manual M-Pesa SMS confirmation code submission & verification
  app.post('/api/public-library/resources/:id/verify-sms-code', (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawCodeInput = cleanStr(body.mpesaCode, 400) || cleanStr(body.smsText, 600);
    const rawPhone = cleanStr(body.phone, 24);
    const store = loadStore();
    const activeReader = getPublicSessionFromReq(store, req);
    const buyerEmail = activeReader?.account.email || normalizePublicReaderEmail(body.buyerEmail) || '';

    const item = store.resources.find(
      (r) => isPubliclyVisibleResource(r) && (r.id === id || r.slug === id)
    );
    if (!item) return void res.status(404).json({ error: 'Public resource not found.' });
    if (isFreeAccess(item.accessModel, item.priceKes)) {
      return void res.status(400).json({ error: 'This resource is free and does not require payment.' });
    }

    const code = extractMpesaCodeFromText(rawCodeInput);
    if (!code) {
      return void res.status(400).json({
        error: 'Enter a valid 10-character M-Pesa confirmation code (e.g. TJG8X2K9LM) or paste your full M-Pesa SMS message.',
      });
    }

    const phone = normalizeKenyaPhone(rawPhone);
    if (!phone) {
      return void res.status(400).json({
        error: 'Enter the Kenyan M-Pesa phone number used for payment (e.g. 0712345678).',
      });
    }

    const existingWithCode = store.purchases.find(
      (p) => (p.mpesaReceipt || '').toUpperCase() === code
    );

    // If a verified Daraja transaction already matches this receipt code for this resource, unlock right away
    if (existingWithCode && existingWithCode.status === 'verified') {
      if (existingWithCode.resourceId !== item.id) {
        return void res.status(409).json({
          error: 'This M-Pesa confirmation code has already been used for another resource.',
        });
      }
      const rawAccessToken = crypto.randomBytes(24).toString('hex');
      existingWithCode.accessTokenHash = sha256(rawAccessToken);
      if (buyerEmail && !existingWithCode.buyerEmail) {
        existingWithCode.buyerEmail = buyerEmail;
      }
      saveStore(store);
      return void res.json({
        ok: true,
        status: 'verified',
        mpesaReceipt: code,
        purchaseId: existingWithCode.id,
        accessToken: rawAccessToken,
        message: 'M-Pesa payment confirmed! Full view-only access is now unlocked.',
      });
    }

    if (
      existingWithCode &&
      existingWithCode.status === 'pending_verification' &&
      existingWithCode.resourceId === item.id
    ) {
      return void res.json({
        ok: true,
        status: 'pending_verification',
        mpesaReceipt: code,
        purchaseId: existingWithCode.id,
        message:
          'This confirmation code is already submitted and awaiting quick admin verification. Once approved, access will unlock automatically.',
      });
    }

    if (existingWithCode && existingWithCode.resourceId !== item.id) {
      return void res.status(409).json({
        error: 'This M-Pesa confirmation code was already submitted for a different resource.',
      });
    }

    const amount = Math.max(1, Math.ceil(item.priceKes));
    const split = computeTaxSplit(amount, store.taxConfig.taxPercent);
    const rawAccessToken = crypto.randomBytes(24).toString('hex');
    const purchase: PublicLibraryPurchase = {
      id: `pubsms_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      resourceId: item.id,
      resourceTitle: item.title,
      sellerUserId: item.sellerUserId,
      userId: null,
      buyerEmail: buyerEmail || undefined,
      buyerPhoneMasked: maskPhone(phone),
      amountKes: split.grossAmountKes,
      taxPercent: split.taxPercent,
      taxAmountKes: split.taxAmountKes,
      netSellerAmountKes: split.netSellerAmountKes,
      currency: 'KES',
      paymentMethod: 'sms_code',
      mpesaReceipt: code,
      smsExcerpt: cleanStr(rawCodeInput, 260),
      checkoutRequestId: `SMS-${code}`,
      accessTokenHash: sha256(rawAccessToken),
      status: 'pending_verification',
      createdAt: new Date().toISOString(),
      verifiedAt: null,
    };
    store.purchases.unshift(purchase);
    saveStore(store);

    res.status(202).json({
      ok: true,
      status: 'pending_verification',
      purchaseId: purchase.id,
      checkoutRequestId: purchase.checkoutRequestId,
      mpesaReceipt: code,
      accessToken: rawAccessToken,
      message: `Code ${code} submitted for quick verification.${
        buyerEmail ? ` We linked it to ${buyerEmail} so it unlocks in your Public Library account once verified.` : ' Keep this tab open and tap Check Status, or sign in with email to save your purchase.'
      }`,
    });
  });

  // Delayed payment search by M-Pesa transaction code number (masks PII)
  app.get('/api/public-library/purchases/lookup', (req: Request, res: Response) => {
    const rawCode = cleanStr(req.query.code, 400);
    const resourceId = cleanStr(req.query.resourceId, 120);
    const rawPhone = cleanStr(req.query.phone, 24);
    const code = extractMpesaCodeFromText(rawCode);
    if (!code) {
      return void res
        .status(400)
        .json({ error: 'Enter a valid 10-character M-Pesa transaction code (e.g. TJG8X2K9LM).' });
    }
    const store = loadStore();
    const purchase = store.purchases.find(
      (p) => (p.mpesaReceipt || '').toUpperCase() === code
    );
    if (!purchase) {
      return void res.json({
        ok: true,
        found: false,
        unlocked: false,
        code,
        message: `No payment found yet for code ${code}. If you already paid to Till ${buildPublicPaymentInstructions().tillNumber || DEFAULT_PUBLIC_LIBRARY_TILL}, submit it for verification below.`,
      });
    }
    const sameResource = !resourceId || purchase.resourceId === resourceId;
    if (!sameResource) {
      return void res.json({
        ok: true,
        found: true,
        unlocked: false,
        sameResource: false,
        status: purchase.status,
        mpesaReceipt: purchase.mpesaReceipt || code,
        message: `Transaction code ${code} is linked to a different library resource.`,
      });
    }
    if (purchase.status === 'verified') {
      const activeReader = getPublicSessionFromReq(store, req);
      const normalizedPhone = rawPhone ? normalizeKenyaPhone(rawPhone) : null;
      const emailMatches = Boolean(
        activeReader &&
          purchase.buyerEmail &&
          activeReader.account.email.toLowerCase() === purchase.buyerEmail.toLowerCase()
      );
      const phoneMatches = Boolean(
        normalizedPhone &&
          purchase.buyerPhoneMasked &&
          maskPhone(normalizedPhone) === purchase.buyerPhoneMasked
      );
      const noPhoneStored = !purchase.buyerPhoneMasked;
      if (emailMatches || phoneMatches || (noPhoneStored && !purchase.buyerEmail)) {
        const rawAccessToken = crypto.randomBytes(24).toString('hex');
        purchase.accessTokenHash = sha256(rawAccessToken);
        saveStore(store);
        return void res.json({
          ok: true,
          found: true,
          unlocked: true,
          sameResource: true,
          status: 'verified',
          resourceId: purchase.resourceId,
          resourceTitle: purchase.resourceTitle,
          mpesaReceipt: purchase.mpesaReceipt || code,
          checkoutRequestId: purchase.checkoutRequestId || '',
          accessToken: rawAccessToken,
          message: `Payment ${code} is confirmed! Full view-only access is now unlocked.`,
        });
      }
      return void res.json({
        ok: true,
        found: true,
        unlocked: false,
        sameResource: true,
        needsPhoneConfirm: true,
        status: 'verified',
        resourceId: purchase.resourceId,
        resourceTitle: purchase.resourceTitle,
        mpesaReceipt: purchase.mpesaReceipt || code,
        message: `Payment ${code} is confirmed! Enter the M-Pesa phone number you paid from (or sign in with the email used) to unlock.`,
      });
    }
    const statusMessage =
      purchase.status === 'pending_verification'
        ? `Code ${code} was found and is awaiting quick admin verification. Once approved, access will unlock immediately.`
        : purchase.status === 'rejected'
          ? purchase.reviewNote || `Code ${code} could not be verified. Please contact support with your M-Pesa SMS.`
          : purchase.status === 'failed'
            ? `Payment for code ${code} did not complete.`
            : `Payment for code ${code} is still pending confirmation.`;
    return void res.json({
      ok: true,
      found: true,
      unlocked: false,
      sameResource: true,
      status: purchase.status,
      resourceId: purchase.resourceId,
      resourceTitle: purchase.resourceTitle,
      mpesaReceipt: purchase.mpesaReceipt || code,
      checkoutRequestId: purchase.checkoutRequestId || '',
      resultDesc: statusMessage,
      message: statusMessage,
    });
  });

  // Poll verified M-Pesa STK status & credit Seller Wallet minus tax percentage
  app.get('/api/public-library/purchases/:checkoutRequestId/status', async (req: Request, res: Response) => {
    const checkoutRequestId = cleanStr(req.params.checkoutRequestId, 120);
    const store = loadStore();
    const purchase = store.purchases.find((p) => p.checkoutRequestId === checkoutRequestId);
    if (!purchase) return void res.status(404).json({ error: 'Purchase record not found.' });

    if (
      purchase.status === 'verified' ||
      purchase.status === 'failed' ||
      purchase.status === 'rejected'
    ) {
      return void res.json({
        ok: true,
        status: purchase.status,
        mpesaReceipt: purchase.mpesaReceipt,
        resultDesc: purchase.reviewNote || '',
      });
    }

    if (purchase.status === 'pending_verification' || purchase.paymentMethod === 'sms_code') {
      return void res.json({
        ok: true,
        status: purchase.status,
        mpesaReceipt: purchase.mpesaReceipt,
        resultDesc: 'Awaiting quick verification of your M-Pesa SMS confirmation code.',
      });
    }

    const daraja = getDarajaConfig();
    if (!daraja.isConfigured) {
      return void res.json({ ok: true, status: 'pending' });
    }

    try {
      const token = await getDarajaAccessToken(daraja);
      const timestamp = formatDarajaTimestamp();
      const password = buildStkPassword(daraja.shortcode, daraja.passkey, timestamp);
      const qRes = await fetch(daraja.endpoints.stkPushQueryUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: daraja.shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const qJson = (await qRes.json().catch(() => ({}))) as { ResultCode?: string | number; ResultDesc?: string };
      if (String(qJson.ResultCode) === '0') {
        purchase.status = 'verified';
        purchase.verifiedAt = new Date().toISOString();
        creditSellerEarningsForVerifiedPurchase(store, purchase);
        saveStore(store);
      } else if (qJson.ResultCode !== undefined && String(qJson.ResultCode) !== '') {
        purchase.status = 'failed';
        saveStore(store);
      }
      res.json({ ok: true, status: purchase.status, resultDesc: qJson.ResultDesc || '' });
    } catch {
      res.json({ ok: true, status: purchase.status });
    }
  });

  // Safaricom Daraja STK Push callback for paid Public Library unlocks
  app.post('/api/public-library/mpesa/callback', (req: Request, res: Response) => {
    const expectedSecret = String(
      process.env.MPESA_CALLBACK_SECRET || process.env.DARAJA_CALLBACK_SECRET || ''
    ).trim();
    if (expectedSecret) {
      const provided = cleanStr(
        req.query.token || req.header('x-mpesa-callback-token') || '',
        256
      );
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return void res.status(403).json({ ResultCode: 1, ResultDesc: 'Rejected' });
      }
    }

    const stkCallback = (req.body as {
      Body?: {
        stkCallback?: {
          CheckoutRequestID?: unknown;
          MerchantRequestID?: unknown;
          ResultCode?: unknown;
          ResultDesc?: unknown;
          CallbackMetadata?: { Item?: Array<{ Name?: unknown; Value?: unknown }> };
        };
      };
    })?.Body?.stkCallback;

    const checkoutRequestId = cleanStr(stkCallback?.CheckoutRequestID, 120);
    const merchantRequestId = cleanStr(stkCallback?.MerchantRequestID, 120);
    if (!checkoutRequestId) {
      return void res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    const resultCode =
      stkCallback?.ResultCode !== undefined && stkCallback?.ResultCode !== null
        ? String(stkCallback.ResultCode).trim()
        : '';

    const store = loadStore();
    const purchase = store.purchases.find((p) => p.checkoutRequestId === checkoutRequestId);
    if (!purchase || purchase.status === 'verified') {
      return void res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
    if (purchase.merchantRequestId && merchantRequestId && purchase.merchantRequestId !== merchantRequestId) {
      return void res.status(403).json({ ResultCode: 1, ResultDesc: 'Merchant mismatch' });
    }

    if (resultCode === '0') {
      const items = Array.isArray(stkCallback?.CallbackMetadata?.Item)
        ? stkCallback!.CallbackMetadata!.Item!
        : [];
      const receiptItem = items.find((item) => item?.Name === 'MpesaReceiptNumber');
      const amountItem = items.find((item) => item?.Name === 'Amount');
      const mpesaReceipt = cleanStr(receiptItem?.Value, 40).toUpperCase();
      const paidAmount = amountItem?.Value !== undefined ? Number(amountItem.Value) : NaN;
      const expectedAmount = roundMoney(purchase.expectedAmountKes ?? purchase.amountKes);

      if (!Number.isFinite(paidAmount) || Math.abs(roundMoney(paidAmount) - expectedAmount) > 0.01) {
        purchase.status = 'pending_verification';
        purchase.reviewNote = `Amount mismatch or missing amount (expected KES ${expectedAmount}). Held for review.`;
        if (Number.isFinite(paidAmount)) purchase.paidAmountKes = roundMoney(paidAmount);
        saveStore(store);
        return void res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }

      purchase.status = 'verified';
      purchase.verifiedAt = new Date().toISOString();
      purchase.paidAmountKes = roundMoney(paidAmount);
      purchase.darajaResultCode = 0;
      purchase.darajaResultDesc = cleanStr(stkCallback?.ResultDesc, 240);
      if (mpesaReceipt) purchase.mpesaReceipt = mpesaReceipt;
      creditSellerEarningsForVerifiedPurchase(store, purchase);
      saveStore(store);
    } else if (resultCode && resultCode !== '0') {
      purchase.status = 'failed';
      purchase.darajaResultCode = /^-?\d+$/.test(resultCode) ? Number(resultCode) : undefined;
      purchase.darajaResultDesc = cleanStr(stkCallback?.ResultDesc, 240) || 'M-Pesa payment was not completed.';
      purchase.reviewNote = purchase.darajaResultDesc;
      saveStore(store);
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  // ---------------------------------------------------------------------------
  // SELLER WALLET & TAX SYSTEM (Strictly authenticated Mwalimu Hub teachers/admins)
  // ---------------------------------------------------------------------------
  app.get('/api/seller-wallet/me', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Seller Wallets are only available to teachers and school administrators.' });
    }
    const store = loadStore();
    const wallet = store.sellerWallets.find((w) => w.userId === auth.user!.userId) ?? null;
    const myResources = store.resources
      .filter((r) => r.sellerUserId === auth.user!.userId)
      .map(toPublicCatalogItem);
    const mySales = store.salesLedger
      .filter((s) => s.sellerUserId === auth.user!.userId)
      .slice(0, 100);
    const myPayouts = store.payoutRequests
      .filter((p) => p.sellerUserId === auth.user!.userId)
      .slice(0, 50);

    res.json({
      ok: true,
      wallet,
      taxPercent: store.taxConfig.taxPercent,
      resources: myResources,
      sales: mySales,
      payouts: myPayouts,
    });
  });

  app.post('/api/seller-wallet/apply', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Only teachers and administrators inside Mwalimu Hub can apply for a Seller Wallet.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const displayName = cleanStr(body.displayName, 120);
    const rawPhone = cleanStr(body.phone, 24);
    const bio = cleanStr(body.bio, 400);
    if (!displayName) {
      return void res.status(400).json({ error: 'Enter your educator / publisher display name.' });
    }
    const phone = normalizeKenyaPhone(rawPhone);
    if (!phone) {
      return void res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' });
    }

    const store = loadStore();
    const existing = store.sellerWallets.find((w) => w.userId === auth.user!.userId);
    const now = new Date().toISOString();
    if (existing) {
      existing.displayName = displayName;
      existing.phoneMasked = maskPhone(phone);
      existing.bio = bio;
      if (existing.status === 'rejected') {
        existing.status = auth.user.isPlatformAdmin ? 'approved' : 'pending';
        existing.appliedAt = now;
        existing.reviewNote = '';
      }
      saveStore(store);
      return void res.json({ ok: true, wallet: existing });
    }

    const record: SellerWalletRecord = {
      userId: auth.user.userId,
      displayName,
      schoolId: auth.user.schoolId,
      phoneMasked: maskPhone(phone),
      bio,
      status: auth.user.isPlatformAdmin ? 'approved' : 'pending',
      balanceKes: 0,
      grossEarningsKes: 0,
      taxWithheldKes: 0,
      netEarningsKes: 0,
      totalSalesCount: 0,
      appliedAt: now,
      reviewedAt: auth.user.isPlatformAdmin ? now : null,
      reviewedBy: auth.user.isPlatformAdmin ? auth.user.userId : null,
      reviewNote: auth.user.isPlatformAdmin ? 'Auto-approved platform administrator.' : '',
    };
    store.sellerWallets.unshift(record);
    saveStore(store);
    res.status(201).json({ ok: true, wallet: record });
  });

  app.post('/api/seller-wallet/withdraw', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const amountKes = roundMoney(Number(body.amountKes));
    const phone = normalizeKenyaPhone(cleanStr(body.phone, 24));
    if (!phone) return void res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa number for payout.' });
    if (!Number.isFinite(amountKes) || amountKes < 50) {
      return void res.status(400).json({ error: 'Minimum payout request is KSh 50.' });
    }

    const store = loadStore();
    const wallet = store.sellerWallets.find((w) => w.userId === auth.user!.userId);
    if (!wallet || wallet.status !== 'approved') {
      return void res.status(403).json({ error: 'An approved Seller Wallet is required to request a payout.' });
    }
    if (amountKes > wallet.balanceKes) {
      return void res.status(400).json({ error: `Requested amount exceeds your available balance (KSh ${wallet.balanceKes}).` });
    }

    wallet.balanceKes = roundMoney(wallet.balanceKes - amountKes);
    const payout: SellerPayoutRequest = {
      id: `pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      sellerUserId: wallet.userId,
      sellerName: wallet.displayName,
      amountKes,
      phoneMasked: maskPhone(phone),
      status: 'pending',
      requestedAt: new Date().toISOString(),
      processedAt: null,
      processedBy: null,
    };
    store.payoutRequests.unshift(payout);
    saveStore(store);
    res.status(201).json({ ok: true, payout, wallet });
  });

  // Admin overview across ALL seller wallets, tax withholding, sales ledger & payouts
  app.get('/api/seller-wallet/admin/overview', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }

    const store = loadStore();
    const visibleWallets = auth.user.isPlatformAdmin
      ? store.sellerWallets
      : store.sellerWallets.filter((w) => w.schoolId === auth.user!.schoolId);
    const allowedUserIds = new Set(visibleWallets.map((w) => w.userId));
    const visibleSales = auth.user.isPlatformAdmin
      ? store.salesLedger
      : store.salesLedger.filter((s) => !s.sellerUserId || allowedUserIds.has(s.sellerUserId));
    const visiblePayouts = auth.user.isPlatformAdmin
      ? store.payoutRequests
      : store.payoutRequests.filter((p) => allowedUserIds.has(p.sellerUserId));

    const platformPayouts = auth.user.isPlatformAdmin ? store.platformPayouts || [] : [];
    const platformEarnedKes = roundMoney(store.salesLedger.reduce((s, x) => s + x.taxAmountKes, 0));
    const platformWithdrawnKes = roundMoney(
      platformPayouts
        .filter((p) => p.status === 'pending' || p.status === 'paid')
        .reduce((s, p) => s + p.amountKes, 0)
    );
    const platformAvailableProfitKes = auth.user.isPlatformAdmin
      ? roundMoney(Math.max(0, platformEarnedKes - platformWithdrawnKes))
      : 0;

    res.json({
      ok: true,
      isPlatformAdmin: auth.user.isPlatformAdmin,
      platformPayoutsMigrationRequired: false,
      taxConfig: store.taxConfig,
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
      salesLedger: visibleSales.slice(0, 200),
      payoutRequests: visiblePayouts.slice(0, 100),
      platformPayouts: platformPayouts.slice(0, 50),
    });
  });

  app.post('/api/seller-wallet/admin/platform-withdraw', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res
        .status(403)
        .json({ error: 'Only the platform administrator can withdraw platform profit earnings.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const amountKes = roundMoney(Number(body.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 50) {
      return void res.status(400).json({ error: 'Minimum platform profit withdrawal is KSh 50.' });
    }
    const phone = normalizeKenyaPhone(cleanStr(body.phone, 24));
    if (!phone) {
      return void res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa number (e.g. 0712345678).' });
    }
    const note = cleanStr(body.note, 200) || 'Platform profit withdrawal to M-Pesa';
    const store = loadStore();
    if (!Array.isArray(store.platformPayouts)) store.platformPayouts = [];
    const earnedKes = roundMoney(store.salesLedger.reduce((s, x) => s + x.taxAmountKes, 0));
    const withdrawnKes = roundMoney(
      store.platformPayouts
        .filter((p) => p.status === 'pending' || p.status === 'paid')
        .reduce((s, p) => s + p.amountKes, 0)
    );
    const availableKes = roundMoney(Math.max(0, earnedKes - withdrawnKes));
    if (amountKes > availableKes) {
      return void res.status(400).json({
        error: `Requested amount exceeds available platform profit (KSh ${availableKes.toLocaleString('en-KE')}).`,
      });
    }
    const payout: PlatformProfitPayout = {
      id: `platpay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      adminUserId: auth.user.userId,
      adminName: 'Platform Administrator',
      amountKes,
      phoneMasked: maskPhone(phone),
      status: 'pending',
      mpesaReceipt: '',
      note,
      requestedAt: new Date().toISOString(),
      processedAt: null,
      processedBy: null,
    };
    store.platformPayouts.unshift(payout);
    saveStore(store);
    const nextWithdrawn = roundMoney(withdrawnKes + amountKes);
    const nextAvailable = roundMoney(Math.max(0, earnedKes - nextWithdrawn));
    res.status(201).json({
      ok: true,
      payout,
      b2cDispatched: false,
      totals: {
        earnedKes,
        withdrawnKes: nextWithdrawn,
        availableProfitKes: nextAvailable,
      },
      message: `Withdrawal request of KSh ${amountKes.toLocaleString('en-KE')} to ${maskPhone(phone)} recorded (pending manual M-Pesa B2C disbursement).`,
    });
  });

  app.post('/api/seller-wallet/admin/applications/:userId/review', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const targetUserId = cleanStr(req.params.userId, 120);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = cleanStr(body.status, 20) as SellerWalletStatus;
    if (decision !== 'approved' && decision !== 'rejected') {
      return void res.status(400).json({ error: 'Status must be approved or rejected.' });
    }
    const store = loadStore();
    const wallet = store.sellerWallets.find((w) => w.userId === targetUserId);
    if (!wallet) return void res.status(404).json({ error: 'Seller wallet application not found.' });
    if (!auth.user.isPlatformAdmin && wallet.schoolId !== auth.user.schoolId) {
      return void res.status(403).json({ error: 'Cannot review seller applications from another school.' });
    }

    wallet.status = decision;
    wallet.reviewedAt = new Date().toISOString();
    wallet.reviewedBy = auth.user.userId;
    wallet.reviewNote = cleanStr(body.note, 280);
    saveStore(store);
    res.json({ ok: true, wallet });
  });

  app.put('/api/seller-wallet/admin/tax-config', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const pct = roundMoney(Number((req.body as Record<string, unknown>)?.taxPercent));
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
      return void res.status(400).json({ error: 'Tax percentage must be between 0% and 50%.' });
    }
    const store = loadStore();
    store.taxConfig = {
      taxPercent: pct,
      updatedAt: new Date().toISOString(),
      updatedBy: auth.user.userId,
    };
    saveStore(store);
    res.json({ ok: true, taxConfig: store.taxConfig });
  });

  // ---------------------------------------------------------------------------
  // TEACHER PUBLISHING TO PUBLIC LIBRARY (Strictly in-system teachers/admins only!)
  // ---------------------------------------------------------------------------
  app.post('/api/public-library/teacher/publish', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role === 'student') {
      return void res.status(403).json({ error: 'Only teachers and administrators can publish to the Public Library.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 180);
    if (!title) return void res.status(400).json({ error: 'Resource title is required.' });

    const pricingMode = cleanStr(body.pricingMode, 20).toLowerCase() === 'paid' ? 'paid' : 'free';
    const rawPrice = roundMoney(Number(body.priceKes));
    const priceKes = pricingMode === 'paid' ? rawPrice : 0;

    if (pricingMode === 'paid' && (!Number.isFinite(priceKes) || priceKes < 10)) {
      return void res.status(400).json({ error: 'Set a valid premium price (at least KSh 10) for paid resources.' });
    }

    const store = loadStore();
    const wallet = store.sellerWallets.find((w) => w.userId === auth.user!.userId);
    if (priceKes > 0 && (!wallet || wallet.status !== 'approved')) {
      return void res.status(403).json({
        error: 'An approved Seller Wallet is required to publish a paid resource. Apply in My Wallet → Seller Wallet first, or publish it as Free.',
        code: 'seller_wallet_required',
      });
    }

    const categoryRaw = cleanStr(body.category, 40) as PublicLibraryCategory;
    const category: PublicLibraryCategory = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'teacher_resources';
    const externalUrl = cleanStr(body.externalUrl, 500);
    if (externalUrl && !isSafeExternalUrl(externalUrl)) {
      return void res.status(400).json({ error: 'Only valid http:// or https:// links are allowed.' });
    }

    const sourceSchoolDocPath = cleanStr(body.sourceSchoolDocPath, 160);
    const sellerDisplayName = cleanStr(body.sellerName, 120) || wallet?.displayName || 'Mwalimu Hub Educator';
    const fullContentText = cleanStr(body.fullContentText, 40000);
    const previewText = cleanStr(body.previewText, 4000) || fullContentText.slice(0, 600);

    let uploadedFile: { storageName: string; fileName: string; mimeType: string } | null = null;
    if (typeof body.fileBase64 === 'string' && body.fileBase64.trim()) {
      const result = writeUploadedBase64File(body.fileBase64, cleanStr(body.fileName, 140) || 'resource.pdf');
      if ('error' in result) return void res.status(400).json({ error: result.error });
      uploadedFile = result;
    }

    const now = new Date().toISOString();
    const existing = sourceSchoolDocPath
      ? store.resources.find(
          (r) => r.sourceSchoolDocPath === sourceSchoolDocPath && r.sellerUserId === auth.user!.userId
        )
      : undefined;

    if (existing) {
      existing.title = title;
      existing.shortDescription = cleanStr(body.shortDescription, 320);
      existing.fullDescription = cleanStr(body.fullDescription, 4000) || existing.shortDescription;
      existing.category = category;
      existing.gradeLevel = cleanStr(body.gradeLevel, 60) || 'All Grades';
      existing.learningArea = cleanStr(body.learningArea, 80) || 'General';
      existing.format = cleanStr(body.format, 40) || 'PDF';
      existing.authorOrPublisher = sellerDisplayName;
      existing.sellerName = sellerDisplayName;
      existing.accessModel = priceKes > 0 ? 'paid_read' : 'free';
      existing.priceKes = priceKes;
      existing.isDownloadable = false;
      existing.previewText = previewText;
      if (fullContentText) existing.fullContentText = fullContentText;
      if (externalUrl) existing.externalUrl = externalUrl;
      if (uploadedFile) {
        existing.fileStorageName = uploadedFile.storageName;
        existing.fileName = uploadedFile.fileName;
        existing.fileMimeType = uploadedFile.mimeType;
      }
      existing.isPublished = true;
      existing.updatedAt = now;
      saveStore(store);
      return void res.json({
        ok: true,
        resource: toPublicCatalogItem(existing),
        taxPercent: store.taxConfig.taxPercent,
      });
    }

    const resource: PublicLibraryResource = {
      id: `pl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      slug: ensureUniqueSlug(store, cleanStr(body.slug, 100) || title),
      previousSlugs: [],
      sourceSchoolDocPath: sourceSchoolDocPath || undefined,
      sellerUserId: auth.user.userId,
      sellerName: sellerDisplayName,
      title,
      shortDescription: cleanStr(body.shortDescription, 320),
      fullDescription: cleanStr(body.fullDescription, 4000) || cleanStr(body.shortDescription, 320),
      category,
      gradeLevel: cleanStr(body.gradeLevel, 60) || 'All Grades',
      learningArea: cleanStr(body.learningArea, 80) || 'General',
      format: cleanStr(body.format, 40) || 'PDF',
      authorOrPublisher: sellerDisplayName,
      copyrightHolder: sellerDisplayName,
      licenseType: priceKes > 0 ? 'View-Only License (Paid)' : 'View-Only Open Access',
      licenseNotes: 'Protected view-only access inside Mwalimu Hub Public Library. Downloading and redistribution are disabled.',
      accessModel: priceKes > 0 ? 'paid_read' : 'free',
      priceKes,
      isDownloadable: false,
      previewText,
      fullContentText,
      fileStorageName: uploadedFile?.storageName ?? '',
      fileName: uploadedFile?.fileName ?? '',
      fileMimeType: uploadedFile?.mimeType ?? '',
      externalUrl,
      thumbnailUrl: '',
      isPublished: true,
      isFeatured: false,
      viewCount: 0,
      downloadCount: 0,
      previewCount: 0,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    store.resources.unshift(resource);
    saveStore(store);
    res.status(201).json({
      ok: true,
      resource: toPublicCatalogItem(resource),
      taxPercent: store.taxConfig.taxPercent,
    });
  });

  // ---------------------------------------------------------------------------
  // ADMINISTRATOR MANAGEMENT (strictly authorised platform/school admins)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/public-library/resources', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin' && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const store = loadStore();
    res.json({
      ok: true,
      taxPercent: store.taxConfig.taxPercent,
      resources: store.resources.map(toPublicCatalogItem),
      purchases: store.purchases.slice(0, 100),
      stats: {
        totalResources: store.resources.length,
        publishedResources: store.resources.filter(isPubliclyVisibleResource).length,
        verifiedResources: store.resources.filter((r) => r.verificationStatus === 'verified').length,
        pendingVerification: store.resources.filter((r) => r.verificationStatus === 'pending').length,
        sponsoredResources: store.resources.filter(
          (r) => r.isSponsored || (r.adType && r.adType !== 'none')
        ).length,
        featuredResources: store.resources.filter((r) => r.isFeatured).length,
        totalViews: store.resources.reduce((s, r) => s + r.viewCount, 0),
        totalDownloads: 0,
        verifiedSalesKes: roundMoney(
          store.purchases.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amountKes, 0)
        ),
        totalTaxWithheldKes: roundMoney(
          store.salesLedger.reduce((s, x) => s + x.taxAmountKes, 0)
        ),
        verifiedSalesCount: store.purchases.filter((p) => p.status === 'verified').length,
      },
    });
  });

  app.post('/api/admin/public-library/resources', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 180);
    if (!title) return void res.status(400).json({ error: 'Resource title is required.' });

    const categoryRaw = cleanStr(body.category, 40) as PublicLibraryCategory;
    const category: PublicLibraryCategory = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'learner_revision';
    const audienceRaw = cleanStr(body.audience, 20) as PublicLibraryAudience;
    const audience: PublicLibraryAudience = VALID_AUDIENCES.has(audienceRaw)
      ? audienceRaw
      : resolveResourceAudience({ category });
    const verificationRaw = cleanStr(body.verificationStatus, 20) as PublicLibraryVerificationStatus;
    const verificationStatus: PublicLibraryVerificationStatus = VALID_VERIFICATION_STATUSES.has(verificationRaw)
      ? verificationRaw
      : 'unverified';
    const adTypeRaw = cleanStr(body.adType, 20) as PublicLibraryAdType;
    const adType: PublicLibraryAdType = VALID_AD_TYPES.has(adTypeRaw)
      ? adTypeRaw
      : body.isSponsored
        ? 'sponsored'
        : 'none';
    const kicdApprovalRef = cleanStr(body.kicdApprovalRef, 120);
    const kicdApproved = Boolean(body.kicdApproved && kicdApprovalRef);

    const accessRaw = cleanStr(body.accessModel, 30) as PublicLibraryAccessModel;
    const accessModel: PublicLibraryAccessModel = VALID_ACCESS_MODELS.has(accessRaw) ? accessRaw : 'free';
    const priceKes = accessModel === 'free' || accessModel === 'open_external'
      ? 0
      : Math.max(0, roundMoney(Number(body.priceKes) || 0));
    const externalUrl = cleanStr(body.externalUrl, 500);
    const thumbnailUrl = cleanStr(body.thumbnailUrl, 500);
    if (!isSafeExternalUrl(externalUrl) || !isSafeExternalUrl(thumbnailUrl)) {
      return void res.status(400).json({ error: 'Only http:// and https:// URLs are allowed.' });
    }

    let fileStorageName = '';
    let fileName = cleanStr(body.fileName, 140);
    let fileMimeType = '';
    if (typeof body.fileBase64 === 'string' && body.fileBase64.trim()) {
      const result = writeUploadedBase64File(body.fileBase64, fileName || 'resource.pdf');
      if ('error' in result) return void res.status(400).json({ error: result.error });
      fileStorageName = result.storageName;
      fileName = result.fileName;
      fileMimeType = result.mimeType;
    }

    const now = new Date().toISOString();
    const isPublished = Boolean(body.isPublished);
    const isCourse =
      category === 'online_courses' || category === 'teacher_courses' || category === 'learner_courses';
    const store = loadStore();
    const resource: PublicLibraryResource = {
      id: `pl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      slug: ensureUniqueSlug(store, cleanStr(body.slug, 100) || title),
      previousSlugs: [],
      sellerUserId: auth.user.userId,
      sellerName: cleanStr(body.authorOrPublisher, 120) || 'Hart Technologies',
      title,
      shortDescription: cleanStr(body.shortDescription, 320),
      fullDescription: cleanStr(body.fullDescription, 4000),
      category,
      audience,
      gradeLevel: cleanStr(body.gradeLevel, 60) || 'All Grades',
      learningArea: cleanStr(body.learningArea, 80) || 'General',
      term: cleanStr(body.term, 30),
      academicYear: cleanStr(body.academicYear, 12),
      contentsSummary: cleanStr(body.contentsSummary, 2000),
      learningOutcomes: cleanStr(body.learningOutcomes, 2000),
      productType: VALID_PRODUCT_TYPES.has(body.productType as PublicLibraryProductType)
        ? (body.productType as PublicLibraryProductType)
        : isCourse
          ? 'online_course'
          : 'digital_read',
      format: cleanStr(body.format, 40) || 'PDF',
      authorOrPublisher: cleanStr(body.authorOrPublisher, 120) || 'Hart Technologies',
      copyrightHolder: cleanStr(body.copyrightHolder, 120) || 'Hart Technologies',
      licenseType: cleanStr(body.licenseType, 80) || 'View-Only License',
      licenseNotes: cleanStr(body.licenseNotes, 400),
      accessModel: priceKes > 0 ? 'paid_read' : 'free',
      priceKes,
      isDownloadable: false,
      previewText: cleanStr(body.previewText, 4000),
      fullContentText: cleanStr(body.fullContentText, 40000),
      fileStorageName,
      fileName,
      fileMimeType,
      externalUrl,
      thumbnailUrl,
      isPublished,
      isFeatured: Boolean(body.isFeatured),
      verificationStatus,
      verifiedAt: verificationStatus === 'verified' ? now : null,
      kicdApproved,
      kicdApprovalRef,
      isSponsored: adType !== 'none',
      adType,
      sponsorLabel: adType !== 'none' ? cleanStr(body.sponsorLabel, 60) : '',
      viewCount: 0,
      downloadCount: 0,
      previewCount: 0,
      publishedAt: isPublished ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    store.resources.unshift(resource);
    saveStore(store);
    res.status(201).json({ ok: true, resource: toPublicCatalogItem(resource) });
  });

  app.put('/api/admin/public-library/resources/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const store = loadStore();
    const item = store.resources.find((r) => r.id === id);
    if (!item) return void res.status(404).json({ error: 'Resource not found.' });

    if (typeof body.title === 'string' && body.title.trim()) item.title = cleanStr(body.title, 180);
    if (typeof body.slug === 'string' && body.slug.trim()) {
      const nextSlug = ensureUniqueSlug(store, cleanStr(body.slug, 100), item.id);
      if (nextSlug !== item.slug) {
        const prev = Array.isArray(item.previousSlugs) ? [...item.previousSlugs] : [];
        if (item.slug && !prev.includes(item.slug)) prev.unshift(item.slug);
        item.previousSlugs = prev.slice(0, 20);
        item.slug = nextSlug;
      }
    }
    if (typeof body.shortDescription === 'string') item.shortDescription = cleanStr(body.shortDescription, 320);
    if (typeof body.fullDescription === 'string') item.fullDescription = cleanStr(body.fullDescription, 4000);
    if (typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as PublicLibraryCategory)) {
      item.category = body.category as PublicLibraryCategory;
    }
    if (typeof body.audience === 'string' && VALID_AUDIENCES.has(body.audience as PublicLibraryAudience)) {
      item.audience = body.audience as PublicLibraryAudience;
    }
    if (
      typeof body.verificationStatus === 'string' &&
      VALID_VERIFICATION_STATUSES.has(body.verificationStatus as PublicLibraryVerificationStatus)
    ) {
      item.verificationStatus = body.verificationStatus as PublicLibraryVerificationStatus;
      item.verifiedAt = item.verificationStatus === 'verified' ? item.verifiedAt || new Date().toISOString() : null;
    }
    if (typeof body.kicdApprovalRef === 'string') {
      item.kicdApprovalRef = cleanStr(body.kicdApprovalRef, 120);
    }
    if (typeof body.kicdApproved === 'boolean') {
      item.kicdApproved = Boolean(body.kicdApproved && (item.kicdApprovalRef || '').trim());
    }
    if (typeof body.adType === 'string' && VALID_AD_TYPES.has(body.adType as PublicLibraryAdType)) {
      item.adType = body.adType as PublicLibraryAdType;
      item.isSponsored = item.adType !== 'none';
    } else if (typeof body.isSponsored === 'boolean') {
      item.isSponsored = body.isSponsored;
      item.adType = body.isSponsored ? (item.adType && item.adType !== 'none' ? item.adType : 'sponsored') : 'none';
    }
    if (typeof body.sponsorLabel === 'string') {
      item.sponsorLabel = cleanStr(body.sponsorLabel, 60);
    }
    if (typeof body.gradeLevel === 'string') item.gradeLevel = cleanStr(body.gradeLevel, 60) || 'All Grades';
    if (typeof body.learningArea === 'string') item.learningArea = cleanStr(body.learningArea, 80) || 'General';
    if (typeof body.term === 'string') item.term = cleanStr(body.term, 30);
    if (typeof body.academicYear === 'string') item.academicYear = cleanStr(body.academicYear, 12);
    if (typeof body.contentsSummary === 'string') item.contentsSummary = cleanStr(body.contentsSummary, 2000);
    if (typeof body.learningOutcomes === 'string') item.learningOutcomes = cleanStr(body.learningOutcomes, 2000);
    if (
      typeof body.productType === 'string' &&
      VALID_PRODUCT_TYPES.has(body.productType as PublicLibraryProductType)
    ) {
      item.productType = body.productType as PublicLibraryProductType;
    }
    if (typeof body.format === 'string') item.format = cleanStr(body.format, 40) || 'PDF';
    if (typeof body.authorOrPublisher === 'string') item.authorOrPublisher = cleanStr(body.authorOrPublisher, 120);
    if (typeof body.copyrightHolder === 'string') item.copyrightHolder = cleanStr(body.copyrightHolder, 120);
    if (typeof body.licenseType === 'string') item.licenseType = cleanStr(body.licenseType, 80);
    if (typeof body.licenseNotes === 'string') item.licenseNotes = cleanStr(body.licenseNotes, 400);
    if (typeof body.priceKes === 'number' || typeof body.priceKes === 'string') {
      const nextPrice = Math.max(0, roundMoney(Number(body.priceKes) || 0));
      item.priceKes = nextPrice;
      item.accessModel = nextPrice > 0 ? 'paid_read' : 'free';
    }
    item.isDownloadable = false;
    if (typeof body.previewText === 'string') item.previewText = cleanStr(body.previewText, 4000);
    if (typeof body.fullContentText === 'string') item.fullContentText = cleanStr(body.fullContentText, 40000);
    if (typeof body.externalUrl === 'string' && isSafeExternalUrl(body.externalUrl)) {
      item.externalUrl = cleanStr(body.externalUrl, 500);
    }
    if (typeof body.thumbnailUrl === 'string' && isSafeExternalUrl(body.thumbnailUrl)) {
      item.thumbnailUrl = cleanStr(body.thumbnailUrl, 500);
    }
    if (typeof body.isFeatured === 'boolean') item.isFeatured = body.isFeatured;
    if (typeof body.isPublished === 'boolean') {
      item.isPublished = body.isPublished;
      if (body.isPublished && !item.publishedAt) item.publishedAt = new Date().toISOString();
    }
    item.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true, resource: toPublicCatalogItem(item) });
  });

  app.delete('/api/admin/public-library/resources/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const store = loadStore();
    const target = store.resources.find((r) => r.id === id);
    if (!target) return void res.status(404).json({ error: 'Resource not found.' });
    if (target.fileStorageName) {
      const fp = resolveConfinedPublicFile(target.fileStorageName);
      if (fp && fs.existsSync(fp)) {
        try {
          fs.unlinkSync(fp);
        } catch {
          /* ignore cleanup error */
        }
      }
    }
    store.resources = store.resources.filter((r) => r.id !== id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Admin search across all purchases / delayed payments by M-Pesa code, ref, phone or email
  app.get('/api/admin/public-library/purchases/search', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }
    const q = cleanStr(req.query.q, 80).toLowerCase();
    const extracted = (extractMpesaCodeFromText(q) || '').toLowerCase();
    const store = loadStore();
    const matches = q
      ? store.purchases.filter((p) =>
          [
            p.mpesaReceipt,
            p.checkoutRequestId,
            p.id,
            p.buyerPhoneMasked,
            p.buyerEmail || '',
            p.resourceTitle,
          ]
            .map((v) => String(v || '').toLowerCase())
            .some((v) => v.includes(q) || (extracted && v.includes(extracted)))
        )
      : store.purchases;
    res.json({ ok: true, purchases: matches.slice(0, 50) });
  });

  // Admin review queue for manual M-Pesa SMS confirmation code payments
  app.get('/api/admin/public-library/sms-verifications', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }
    const store = loadStore();
    const list = store.purchases
      .filter((p) => p.paymentMethod === 'sms_code' || p.status === 'pending_verification')
      .slice(0, 150);
    res.json({ ok: true, verifications: list });
  });

  app.post('/api/admin/public-library/sms-verifications/:purchaseId/review', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Authorised administrator access required.' });
    }
    const purchaseId = cleanStr(req.params.purchaseId, 120);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = cleanStr(body.decision, 20).toLowerCase();
    const note = cleanStr(body.note, 240);
    if (decision !== 'approve' && decision !== 'reject') {
      return void res.status(400).json({ error: 'Decision must be approve or reject.' });
    }

    const store = loadStore();
    const purchase = store.purchases.find((p) => p.id === purchaseId);
    if (!purchase) return void res.status(404).json({ error: 'Verification record not found.' });

    if (decision === 'approve') {
      purchase.status = 'verified';
      purchase.verifiedAt = new Date().toISOString();
      purchase.reviewNote = note || 'Verified by administrator.';
      creditSellerEarningsForVerifiedPurchase(store, purchase);
    } else {
      purchase.status = 'rejected';
      purchase.reviewNote = note || 'Confirmation code could not be matched to a received payment.';
    }
    saveStore(store);
    res.json({ ok: true, purchase });
  });
}
