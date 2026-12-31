import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_REFERRAL_CONFIG,
  buildReferralUrl,
  calculateEligibleNetRevenue,
  calculateMpesaWithdrawalQuote,
  computeReferralTier,
  isValidReferralCodeFormat,
  maskPersonName,
  maskPhoneNumber,
  maskSchoolLabel,
  normalizeKenyanMpesaPhone,
  normalizeReferralCode,
  roundKes,
  type EligibleRevenueInput,
  type ReferralEventType,
  type ReferralProgrammeConfig,
} from '../src/lib/referrals.ts';
import { getDarajaB2cConfig } from './daraja.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(__dirname, '..', '.data');
const DEFAULT_STORE_FILE = path.join(DEFAULT_DATA_DIR, 'referrals_store.json');

function resolveStoreFile(): string {
  const override = process.env.REFERRALS_STORE_PATH?.trim();
  return override ? path.resolve(override) : DEFAULT_STORE_FILE;
}

export interface ReferralProfileRecord {
  userId: string;
  referralCode: string;
  role: string;
  schoolId: string | null;
  displayNameMasked: string;
  phoneHash: string | null;
  emailHash: string | null;
  rewardCreditsTotalKes: number;
  rewardCreditsAvailableKes: number;
  rewardCreditsSpentKes: number;
  cashPendingKes: number;
  cashAvailableKes: number;
  cashReservedKes: number;
  cashWithdrawnKes: number;
  cashTotalEarnedKes: number;
  linkVisitsCount: number;
  registeredCount: number;
  verifiedCount: number;
  activeCount: number;
  firstPurchasesCount: number;
  schoolActivationsCount: number;
  leaderboardOptIn: boolean;
  isFrozen: boolean;
  freezeReason: string | null;
  frozenAt: string | null;
  frozenBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralAttributionRecord {
  id: string;
  referredUserId: string;
  referrerUserId: string;
  referralCode: string;
  source: 'link' | 'manual_code' | 'admin_verified';
  schoolId: string | null;
  schoolNameMasked: string | null;
  referredRole: string;
  referredNameMasked: string;
  referredPhoneHash: string | null;
  deviceFingerprintHash: string | null;
  attributionExpiresAt: string;
  status: 'registered' | 'verified' | 'active' | 'converted' | 'flagged' | 'blocked';
  isSuspicious: boolean;
  suspiciousReason: string | null;
  verifiedAt: string | null;
  firstActivityAt: string | null;
  firstActivityType: string | null;
  firstPurchaseAt: string | null;
  firstPurchaseTxId: string | null;
  schoolVerifiedAt: string | null;
  schoolActivatedAt: string | null;
  lockedAt: string;
  createdAt: string;
}

export interface ReferralEventRecord {
  id: string;
  idempotencyKey: string;
  eventType: ReferralEventType;
  referrerUserId: string | null;
  referredUserId: string | null;
  schoolId: string | null;
  referenceId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ReferralRewardRecord {
  id: string;
  idempotencyKey: string;
  referrerUserId: string;
  referredUserId: string | null;
  rewardType:
    | 'teacher_registration'
    | 'teacher_first_activity'
    | 'teacher_first_purchase'
    | 'campaign_bonus'
    | 'reversal'
    | 'credit_spend';
  direction: 'credit' | 'debit';
  amountKes: number;
  description: string;
  sourceEventId: string | null;
  reversalOfRewardId: string | null;
  status: 'issued' | 'reversed' | 'spent';
  createdAt: string;
}

export interface ReferralCommissionRecord {
  id: string;
  idempotencyKey: string;
  referrerUserId: string;
  referredUserId: string | null;
  schoolId: string | null;
  commissionType:
    | 'teacher_first_purchase_pct'
    | 'school_activation_bonus'
    | 'school_first_purchase_pct'
    | 'reversal';
  purchaseTxId: string | null;
  grossPurchaseKes: number;
  excludedProviderCostKes: number;
  excludedTaxKes: number;
  excludedPassThroughKes: number;
  eligibleNetRevenueKes: number;
  commissionPct: number;
  amountKes: number;
  direction: 'credit' | 'debit';
  status: 'pending' | 'available' | 'reversed' | 'flagged_reconciliation';
  maturesAt: string;
  reversalOfCommissionId: string | null;
  narrative: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralWithdrawalRecord {
  id: string;
  idempotencyKey: string;
  userId: string;
  channel: 'mpesa';
  mpesaPhoneMasked: string;
  mpesaPhoneHash: string;
  grossAmountKes: number;
  feeKes: number;
  netPayoutKes: number;
  status:
    | 'requested'
    | 'approved'
    | 'processing_b2c'
    | 'pending_manual_payout'
    | 'completed'
    | 'failed'
    | 'rejected'
    | 'cancelled';
  payoutMode: 'daraja_b2c' | 'manual_awaiting_b2c_config';
  darajaConversationId: string | null;
  darajaOriginatorId: string | null;
  mpesaReceipt: string | null;
  resultCode: string | null;
  resultDesc: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralCampaignRecord {
  id: string;
  name: string;
  description: string;
  bonusCreditKes: number;
  commissionPctOverride: number | null;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
}

export interface ReferralDisputeRecord {
  id: string;
  referrerUserId: string | null;
  referredUserId: string | null;
  subject: string;
  details: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface ReferralAuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorLabel: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ReferralVisitRecord {
  id: string;
  referralCode: string;
  referrerUserId: string | null;
  ipHash: string | null;
  userAgentGroup: string;
  visitedAt: string;
}

export interface ReferralNotificationRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: 'referral';
  isRead: boolean;
  createdAt: string;
}

export interface ReferralStore {
  config: ReferralProgrammeConfig;
  profiles: Record<string, ReferralProfileRecord>;
  codeToUserId: Record<string, string>;
  attributionsByReferredId: Record<string, ReferralAttributionRecord>;
  schoolActivatedIds: Record<string, string>; // schoolId -> attributionId
  schoolFirstPurchaseIds: Record<string, string>; // schoolId -> commissionId
  events: ReferralEventRecord[];
  eventKeys: Record<string, string>;
  rewards: ReferralRewardRecord[];
  rewardKeys: Record<string, string>;
  commissions: ReferralCommissionRecord[];
  commissionKeys: Record<string, string>;
  withdrawals: ReferralWithdrawalRecord[];
  withdrawalKeys: Record<string, string>;
  campaigns: ReferralCampaignRecord[];
  disputes: ReferralDisputeRecord[];
  auditLogs: ReferralAuditLogRecord[];
  visits: ReferralVisitRecord[];
  notifications: ReferralNotificationRecord[];
}

function createEmptyStore(): ReferralStore {
  return {
    config: { ...DEFAULT_REFERRAL_CONFIG, updatedAt: new Date().toISOString() },
    profiles: {},
    codeToUserId: {},
    attributionsByReferredId: {},
    schoolActivatedIds: {},
    schoolFirstPurchaseIds: {},
    events: [],
    eventKeys: {},
    rewards: [],
    rewardKeys: {},
    commissions: [],
    commissionKeys: {},
    withdrawals: [],
    withdrawalKeys: {},
    campaigns: [],
    disputes: [],
    auditLogs: [],
    visits: [],
    notifications: [],
  };
}

// Per-process promise mutex to keep concurrent financial updates strictly atomic
const lockQueues = new Map<string, Promise<unknown>>();

export async function withReferralLock<T>(
  key: string,
  fn: () => Promise<T> | T
): Promise<T> {
  const prev = lockQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate, () => gate);
  lockQueues.set(key, chained);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (lockQueues.get(key) === chained) {
      lockQueues.delete(key);
    }
  }
}

export function loadReferralStore(): ReferralStore {
  const file = resolveStoreFile();
  try {
    if (!fs.existsSync(file)) return createEmptyStore();
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return createEmptyStore();
    const parsed = JSON.parse(raw) as Partial<ReferralStore>;
    const base = createEmptyStore();
    return {
      ...base,
      ...parsed,
      config: { ...base.config, ...(parsed.config ?? {}) },
      profiles: parsed.profiles ?? {},
      codeToUserId: parsed.codeToUserId ?? {},
      attributionsByReferredId: parsed.attributionsByReferredId ?? {},
      schoolActivatedIds: parsed.schoolActivatedIds ?? {},
      schoolFirstPurchaseIds: parsed.schoolFirstPurchaseIds ?? {},
      events: Array.isArray(parsed.events) ? parsed.events : [],
      eventKeys: parsed.eventKeys ?? {},
      rewards: Array.isArray(parsed.rewards) ? parsed.rewards : [],
      rewardKeys: parsed.rewardKeys ?? {},
      commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
      commissionKeys: parsed.commissionKeys ?? {},
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
      withdrawalKeys: parsed.withdrawalKeys ?? {},
      campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : [],
      disputes: Array.isArray(parsed.disputes) ? parsed.disputes : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      visits: Array.isArray(parsed.visits) ? parsed.visits : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch {
    return createEmptyStore();
  }
}

function saveReferralStore(store: ReferralStore): void {
  const file = resolveStoreFile();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function hashValue(raw: string | null | undefined): string | null {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return null;
  return crypto.createHash('sha256').update(`mh-ref-v1:${clean}`).digest('hex').slice(0, 32);
}

function generateUniqueCode(store: ReferralStore, hint?: string): string {
  const prefix = normalizeReferralCode(hint || 'MH').slice(0, 4).padEnd(2, 'M');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 40; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    const candidate = `${prefix.slice(0, 2)}${suffix}`.slice(0, 8);
    if (isValidReferralCodeFormat(candidate) && !store.codeToUserId[candidate]) {
      return candidate;
    }
  }
  return `MH${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8)}`;
}

function appendAudit(
  store: ReferralStore,
  input: {
    actorUserId?: string | null;
    actorLabel: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
  }
): void {
  store.auditLogs.unshift({
    id: crypto.randomUUID(),
    actorUserId: input.actorUserId ?? null,
    actorLabel: input.actorLabel,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    details: input.details ?? {},
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 2000) {
    store.auditLogs.length = 2000;
  }
}

function appendNotification(
  store: ReferralStore,
  userId: string,
  title: string,
  body: string
): void {
  store.notifications.unshift({
    id: crypto.randomUUID(),
    userId,
    title,
    body,
    category: 'referral',
    isRead: false,
    createdAt: new Date().toISOString(),
  });
  if (store.notifications.length > 2000) {
    store.notifications.length = 2000;
  }
}

function appendEvent(
  store: ReferralStore,
  input: {
    idempotencyKey: string;
    eventType: ReferralEventType;
    referrerUserId?: string | null;
    referredUserId?: string | null;
    schoolId?: string | null;
    referenceId?: string | null;
    metadata?: Record<string, unknown>;
  }
): { duplicate: boolean; event: ReferralEventRecord } {
  const existingId = store.eventKeys[input.idempotencyKey];
  if (existingId) {
    const existing = store.events.find((e) => e.id === existingId);
    if (existing) return { duplicate: true, event: existing };
  }
  const event: ReferralEventRecord = {
    id: crypto.randomUUID(),
    idempotencyKey: input.idempotencyKey,
    eventType: input.eventType,
    referrerUserId: input.referrerUserId ?? null,
    referredUserId: input.referredUserId ?? null,
    schoolId: input.schoolId ?? null,
    referenceId: input.referenceId ?? null,
    metadata: input.metadata ?? {},
    createdAt: new Date().toISOString(),
  };
  store.events.unshift(event);
  store.eventKeys[input.idempotencyKey] = event.id;
  return { duplicate: false, event };
}

function getActiveCampaign(store: ReferralStore, now = Date.now()): ReferralCampaignRecord | null {
  return (
    store.campaigns.find((c) => {
      if (!c.isActive) return false;
      const start = Date.parse(c.startsAt);
      const end = Date.parse(c.endsAt);
      return Number.isFinite(start) && Number.isFinite(end) && now >= start && now <= end;
    }) ?? null
  );
}

function ensureProfileInStore(
  store: ReferralStore,
  input: {
    userId: string;
    role?: string;
    schoolId?: string | null;
    name?: string;
    phone?: string | null;
    email?: string | null;
  }
): ReferralProfileRecord {
  const existing = store.profiles[input.userId];
  if (existing) {
    if (input.name && existing.displayNameMasked === 'Mwalimu User') {
      existing.displayNameMasked = maskPersonName(input.name);
    }
    if (input.phone && !existing.phoneHash) {
      existing.phoneHash = hashValue(normalizeKenyanMpesaPhone(input.phone) || input.phone);
    }
    if (input.email && !existing.emailHash) {
      existing.emailHash = hashValue(input.email);
    }
    if (input.schoolId && !existing.schoolId) {
      existing.schoolId = input.schoolId;
    }
    existing.updatedAt = new Date().toISOString();
    return existing;
  }

  const now = new Date().toISOString();
  const code = generateUniqueCode(store, input.name);
  const profile: ReferralProfileRecord = {
    userId: input.userId,
    referralCode: code,
    role: input.role || 'teacher',
    schoolId: input.schoolId ?? null,
    displayNameMasked: maskPersonName(input.name || 'Educator'),
    phoneHash: input.phone ? hashValue(normalizeKenyanMpesaPhone(input.phone) || input.phone) : null,
    emailHash: input.email ? hashValue(input.email) : null,
    rewardCreditsTotalKes: 0,
    rewardCreditsAvailableKes: 0,
    rewardCreditsSpentKes: 0,
    cashPendingKes: 0,
    cashAvailableKes: 0,
    cashReservedKes: 0,
    cashWithdrawnKes: 0,
    cashTotalEarnedKes: 0,
    linkVisitsCount: 0,
    registeredCount: 0,
    verifiedCount: 0,
    activeCount: 0,
    firstPurchasesCount: 0,
    schoolActivationsCount: 0,
    leaderboardOptIn: true,
    isFrozen: false,
    freezeReason: null,
    frozenAt: null,
    frozenBy: null,
    createdAt: now,
    updatedAt: now,
  };
  store.profiles[input.userId] = profile;
  store.codeToUserId[code] = input.userId;
  return profile;
}

/**
 * Mature any pending cash commissions whose settlement hold period has elapsed.
 */
function maturePendingCommissionsInStore(store: ReferralStore, nowMs = Date.now()): number {
  let maturedCount = 0;
  for (const comm of store.commissions) {
    if (comm.direction !== 'credit' || comm.status !== 'pending') continue;
    const maturesMs = Date.parse(comm.maturesAt);
    if (!Number.isFinite(maturesMs) || nowMs < maturesMs) continue;
    const profile = store.profiles[comm.referrerUserId];
    if (!profile || profile.isFrozen) continue;

    comm.status = 'available';
    comm.updatedAt = new Date(nowMs).toISOString();
    profile.cashPendingKes = Math.max(0, roundKes(profile.cashPendingKes - comm.amountKes));
    profile.cashAvailableKes = roundKes(profile.cashAvailableKes + comm.amountKes);
    profile.updatedAt = new Date(nowMs).toISOString();

    appendEvent(store, {
      idempotencyKey: `comm_approved:${comm.id}`,
      eventType: 'REFERRAL_COMMISSION_APPROVED',
      referrerUserId: comm.referrerUserId,
      referredUserId: comm.referredUserId,
      schoolId: comm.schoolId,
      referenceId: comm.id,
      metadata: { amountKes: comm.amountKes },
    });
    appendNotification(
      store,
      comm.referrerUserId,
      'Cash commission now available',
      `KSh ${comm.amountKes.toFixed(0)} has cleared the settlement hold and is ready to withdraw via M-Pesa once you reach the minimum threshold.`
    );
    maturedCount++;
  }
  return maturedCount;
}

function issueCreditInStore(
  store: ReferralStore,
  input: {
    idempotencyKey: string;
    referrerUserId: string;
    referredUserId: string | null;
    rewardType: ReferralRewardRecord['rewardType'];
    amountKes: number;
    description: string;
    sourceEventId: string | null;
  }
): { duplicate: boolean; reward: ReferralRewardRecord | null } {
  const amt = roundKes(input.amountKes);
  if (amt <= 0) return { duplicate: false, reward: null };

  const existingId = store.rewardKeys[input.idempotencyKey];
  if (existingId) {
    return {
      duplicate: true,
      reward: store.rewards.find((r) => r.id === existingId) ?? null,
    };
  }

  const profile = store.profiles[input.referrerUserId];
  if (!profile || profile.isFrozen) return { duplicate: false, reward: null };

  const reward: ReferralRewardRecord = {
    id: crypto.randomUUID(),
    idempotencyKey: input.idempotencyKey,
    referrerUserId: input.referrerUserId,
    referredUserId: input.referredUserId,
    rewardType: input.rewardType,
    direction: 'credit',
    amountKes: amt,
    description: input.description,
    sourceEventId: input.sourceEventId,
    reversalOfRewardId: null,
    status: 'issued',
    createdAt: new Date().toISOString(),
  };
  store.rewards.unshift(reward);
  store.rewardKeys[input.idempotencyKey] = reward.id;
  profile.rewardCreditsTotalKes = roundKes(profile.rewardCreditsTotalKes + amt);
  profile.rewardCreditsAvailableKes = roundKes(profile.rewardCreditsAvailableKes + amt);
  profile.updatedAt = new Date().toISOString();

  appendEvent(store, {
    idempotencyKey: `evt_reward:${reward.idempotencyKey}`,
    eventType: 'REFERRAL_REWARD_ISSUED',
    referrerUserId: input.referrerUserId,
    referredUserId: input.referredUserId,
    referenceId: reward.id,
    metadata: { rewardType: input.rewardType, amountKes: amt },
  });
  appendNotification(
    store,
    input.referrerUserId,
    `Earned KSh ${amt.toFixed(0)} wallet credit`,
    input.description
  );
  return { duplicate: false, reward };
}

function issueCommissionInStore(
  store: ReferralStore,
  input: {
    idempotencyKey: string;
    referrerUserId: string;
    referredUserId: string | null;
    schoolId: string | null;
    commissionType: ReferralCommissionRecord['commissionType'];
    purchaseTxId: string | null;
    grossPurchaseKes: number;
    excludedProviderCostKes: number;
    excludedTaxKes: number;
    excludedPassThroughKes: number;
    eligibleNetRevenueKes: number;
    commissionPct: number;
    amountKes: number;
    holdDays: number;
    narrative: string;
  }
): { duplicate: boolean; commission: ReferralCommissionRecord | null } {
  const amt = roundKes(input.amountKes);
  if (amt <= 0) return { duplicate: false, commission: null };

  const existingId = store.commissionKeys[input.idempotencyKey];
  if (existingId) {
    return {
      duplicate: true,
      commission: store.commissions.find((c) => c.id === existingId) ?? null,
    };
  }

  const profile = store.profiles[input.referrerUserId];
  if (!profile || profile.isFrozen) return { duplicate: false, commission: null };

  const now = new Date();
  const holdDays = Math.max(0, Math.round(input.holdDays));
  const maturesAt = new Date(now.getTime() + holdDays * 86_400_000).toISOString();
  const status: ReferralCommissionRecord['status'] = holdDays === 0 ? 'available' : 'pending';

  const commission: ReferralCommissionRecord = {
    id: crypto.randomUUID(),
    idempotencyKey: input.idempotencyKey,
    referrerUserId: input.referrerUserId,
    referredUserId: input.referredUserId,
    schoolId: input.schoolId,
    commissionType: input.commissionType,
    purchaseTxId: input.purchaseTxId,
    grossPurchaseKes: roundKes(input.grossPurchaseKes),
    excludedProviderCostKes: roundKes(input.excludedProviderCostKes),
    excludedTaxKes: roundKes(input.excludedTaxKes),
    excludedPassThroughKes: roundKes(input.excludedPassThroughKes),
    eligibleNetRevenueKes: roundKes(input.eligibleNetRevenueKes),
    commissionPct: roundKes(input.commissionPct),
    amountKes: amt,
    direction: 'credit',
    status,
    maturesAt,
    reversalOfCommissionId: null,
    narrative: input.narrative,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  store.commissions.unshift(commission);
  store.commissionKeys[input.idempotencyKey] = commission.id;
  if (status === 'pending') {
    profile.cashPendingKes = roundKes(profile.cashPendingKes + amt);
  } else {
    profile.cashAvailableKes = roundKes(profile.cashAvailableKes + amt);
  }
  profile.cashTotalEarnedKes = roundKes(profile.cashTotalEarnedKes + amt);
  profile.updatedAt = now.toISOString();

  appendNotification(
    store,
    input.referrerUserId,
    status === 'pending'
      ? `Pending commission: KSh ${amt.toFixed(0)}`
      : `Earned KSh ${amt.toFixed(0)} cash commission`,
    `${input.narrative}${status === 'pending' ? ` Clears in ${holdDays} days.` : ''}`
  );
  return { duplicate: false, commission };
}

// =============================================================================
// Public API Operations
// =============================================================================

export async function validateReferralCodePublic(rawCode: string): Promise<{
  valid: boolean;
  code: string;
  referrerLabel?: string;
  programmeEnabled: boolean;
  attributionWindowDays: number;
}> {
  const code = normalizeReferralCode(rawCode);
  const store = loadReferralStore();
  if (!isValidReferralCodeFormat(code) || !store.config.programmeEnabled) {
    return {
      valid: false,
      code,
      programmeEnabled: store.config.programmeEnabled,
      attributionWindowDays: store.config.attributionWindowDays,
    };
  }
  const userId = store.codeToUserId[code];
  const profile = userId ? store.profiles[userId] : undefined;
  if (!profile || profile.isFrozen) {
    return {
      valid: false,
      code,
      programmeEnabled: store.config.programmeEnabled,
      attributionWindowDays: store.config.attributionWindowDays,
    };
  }
  return {
    valid: true,
    code,
    referrerLabel: profile.displayNameMasked,
    programmeEnabled: true,
    attributionWindowDays: store.config.attributionWindowDays,
  };
}

export async function recordReferralLinkVisit(input: {
  rawCode: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ ok: boolean; rateLimited?: boolean; validCode: boolean; attributionWindowDays: number }> {
  const code = normalizeReferralCode(input.rawCode);
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    if (!isValidReferralCodeFormat(code)) {
      return {
        ok: false,
        validCode: false,
        attributionWindowDays: store.config.attributionWindowDays,
      };
    }

    const ipHash = hashValue(input.ip || 'unknown');
    const cutoff = Date.now() - 86_400_000;
    const recentFromIp = store.visits.filter(
      (v) => v.ipHash === ipHash && Date.parse(v.visitedAt) >= cutoff
    ).length;

    if (recentFromIp >= store.config.maxDailyVisitsPerIp) {
      return {
        ok: false,
        rateLimited: true,
        validCode: true,
        attributionWindowDays: store.config.attributionWindowDays,
      };
    }

    const referrerUserId = store.codeToUserId[code] ?? null;
    const ua = (input.userAgent || '').toLowerCase();
    const userAgentGroup = ua.includes('mobile')
      ? 'mobile'
      : ua.includes('bot') || ua.includes('crawl')
        ? 'bot'
        : 'desktop';

    store.visits.unshift({
      id: crypto.randomUUID(),
      referralCode: code,
      referrerUserId,
      ipHash,
      userAgentGroup,
      visitedAt: new Date().toISOString(),
    });
    if (store.visits.length > 5000) store.visits.length = 5000;

    // Exclude obvious bots from visit counts
    if (referrerUserId && userAgentGroup !== 'bot' && store.profiles[referrerUserId]) {
      store.profiles[referrerUserId].linkVisitsCount += 1;
      store.profiles[referrerUserId].updatedAt = new Date().toISOString();
    }
    saveReferralStore(store);

    return {
      ok: true,
      validCode: Boolean(referrerUserId),
      attributionWindowDays: store.config.attributionWindowDays,
    };
  });
}

export async function ensureUserReferralProfile(input: {
  userId: string;
  role?: string;
  schoolId?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
}): Promise<ReferralProfileRecord> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    maturePendingCommissionsInStore(store);
    const profile = ensureProfileInStore(store, input);
    saveReferralStore(store);
    return profile;
  });
}

export async function claimReferralAttribution(input: {
  referredUserId: string;
  referredRole?: string;
  referredSchoolId?: string | null;
  referredName?: string;
  referredPhone?: string | null;
  referredEmail?: string | null;
  referralCode: string;
  source: 'link' | 'manual_code' | 'admin_verified';
  capturedAtMs?: number;
  deviceFingerprint?: string | null;
  isNewAccount?: boolean;
}): Promise<{
  ok: boolean;
  reason?: string;
  attribution?: ReferralAttributionRecord;
}> {
  const code = normalizeReferralCode(input.referralCode);
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    if (!store.config.programmeEnabled) {
      return { ok: false, reason: 'The referral programme is currently paused.' };
    }
    if (!isValidReferralCodeFormat(code)) {
      return { ok: false, reason: 'Enter a valid referral code.' };
    }

    // Ensure referred user has their own profile too
    const referredProfile = ensureProfileInStore(store, {
      userId: input.referredUserId,
      role: input.referredRole,
      schoolId: input.referredSchoolId,
      name: input.referredName,
      phone: input.referredPhone,
      email: input.referredEmail,
    });

    // Existing account claim guard: if attribution already exists, locked permanently
    const existingAttr = store.attributionsByReferredId[input.referredUserId];
    if (existingAttr) {
      return {
        ok: false,
        reason: 'This account is already locked to a referral attribution.',
      };
    }

    // Reject if user is trying to retroactively claim on an already-established account
    if (input.isNewAccount === false) {
      return {
        ok: false,
        reason: 'Referral codes can only be applied when registering a new account.',
      };
    }

    // Validate 30-day attribution window when captured via link
    const nowMs = Date.now();
    const windowMs = store.config.attributionWindowDays * 86_400_000;
    if (input.capturedAtMs && nowMs - input.capturedAtMs > windowMs) {
      return {
        ok: false,
        reason: `This referral link expired after the ${store.config.attributionWindowDays}-day attribution window.`,
      };
    }

    const referrerUserId = store.codeToUserId[code];
    const referrerProfile = referrerUserId ? store.profiles[referrerUserId] : undefined;
    if (!referrerUserId || !referrerProfile) {
      return { ok: false, reason: 'Referral code not found.' };
    }
    if (referrerProfile.isFrozen) {
      return { ok: false, reason: 'This referral code is temporarily unavailable.' };
    }

    // Block self-referral
    if (referrerUserId === input.referredUserId) {
      appendAudit(store, {
        actorUserId: input.referredUserId,
        actorLabel: referredProfile.displayNameMasked,
        action: 'SELF_REFERRAL_BLOCKED',
        targetType: 'referral_attribution',
        targetId: input.referredUserId,
        details: { code },
      });
      saveReferralStore(store);
      return { ok: false, reason: 'You cannot refer your own account.' };
    }

    // Check daily referral rate limit per referrer
    const dayAgo = nowMs - 86_400_000;
    const refsLast24h = Object.values(store.attributionsByReferredId).filter(
      (a) => a.referrerUserId === referrerUserId && Date.parse(a.createdAt) >= dayAgo
    ).length;

    const phoneHash = input.referredPhone
      ? hashValue(normalizeKenyanMpesaPhone(input.referredPhone) || input.referredPhone)
      : null;
    const emailHash = input.referredEmail ? hashValue(input.referredEmail) : null;
    const deviceHash = hashValue(input.deviceFingerprint || null);

    // Anti-fraud checks: duplicate phone/email/self-device matching referrer
    let isSuspicious = false;
    let suspiciousReason: string | null = null;

    if (phoneHash && referrerProfile.phoneHash && phoneHash === referrerProfile.phoneHash) {
      return { ok: false, reason: 'This referral could not be applied (matching contact detected).' };
    }
    if (emailHash && referrerProfile.emailHash && emailHash === referrerProfile.emailHash) {
      return { ok: false, reason: 'This referral could not be applied (matching contact detected).' };
    }
    if (phoneHash) {
      const dupPhone = Object.values(store.attributionsByReferredId).some(
        (a) => a.referredPhoneHash === phoneHash && a.referredUserId !== input.referredUserId
      );
      if (dupPhone) {
        isSuspicious = true;
        suspiciousReason = 'Duplicate phone hash matched another referred account.';
      }
    }
    if (refsLast24h >= store.config.maxReferralsPerDay) {
      isSuspicious = true;
      suspiciousReason = suspiciousReason || 'Unusual daily referral velocity exceeded limit.';
    }
    if (deviceHash) {
      const sameDeviceCount = Object.values(store.attributionsByReferredId).filter(
        (a) => a.referrerUserId === referrerUserId && a.deviceFingerprintHash === deviceHash
      ).length;
      if (sameDeviceCount >= 2) {
        isSuspicious = true;
        suspiciousReason = suspiciousReason || 'Multiple referred accounts share the same device fingerprint.';
      }
    }

    const nowIso = new Date(nowMs).toISOString();
    const attr: ReferralAttributionRecord = {
      id: crypto.randomUUID(),
      referredUserId: input.referredUserId,
      referrerUserId,
      referralCode: code,
      source: input.source,
      schoolId: input.referredSchoolId ?? null,
      schoolNameMasked: null,
      referredRole: input.referredRole || 'teacher',
      referredNameMasked: maskPersonName(input.referredName || 'Educator'),
      referredPhoneHash: phoneHash,
      deviceFingerprintHash: deviceHash,
      attributionExpiresAt: new Date((input.capturedAtMs ?? nowMs) + windowMs).toISOString(),
      status: isSuspicious ? 'flagged' : 'registered',
      isSuspicious,
      suspiciousReason,
      verifiedAt: null,
      firstActivityAt: null,
      firstActivityType: null,
      firstPurchaseAt: null,
      firstPurchaseTxId: null,
      schoolVerifiedAt: null,
      schoolActivatedAt: null,
      lockedAt: nowIso,
      createdAt: nowIso,
    };

    store.attributionsByReferredId[input.referredUserId] = attr;
    referrerProfile.registeredCount += 1;
    referrerProfile.updatedAt = nowIso;

    appendEvent(store, {
      idempotencyKey: `user_registered:${input.referredUserId}`,
      eventType: 'USER_REGISTERED',
      referrerUserId,
      referredUserId: input.referredUserId,
      schoolId: input.referredSchoolId ?? null,
      referenceId: attr.id,
      metadata: { source: input.source, isSuspicious },
    });

    if (isSuspicious) {
      appendAudit(store, {
        actorLabel: 'Anti-Fraud Engine',
        action: 'REFERRAL_FLAGGED_SUSPICIOUS',
        targetType: 'referral_attribution',
        targetId: attr.id,
        details: { referrerUserId, reason: suspiciousReason },
      });
    } else {
      appendNotification(
        store,
        referrerUserId,
        'New referral registered',
        `${attr.referredNameMasked} joined Mwalimu Hub using your referral link.`
      );
    }

    saveReferralStore(store);
    return { ok: true, attribution: attr };
  });
}

export async function processUserVerifiedEvent(input: {
  referredUserId: string;
}): Promise<{ rewarded: boolean; duplicate?: boolean; amountKes?: number }> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    if (!store.config.programmeEnabled) return { rewarded: false };
    const attr = store.attributionsByReferredId[input.referredUserId];
    if (!attr || attr.isSuspicious || attr.status === 'blocked') return { rewarded: false };

    const evt = appendEvent(store, {
      idempotencyKey: `user_verified:${input.referredUserId}`,
      eventType: 'USER_VERIFIED',
      referrerUserId: attr.referrerUserId,
      referredUserId: input.referredUserId,
      schoolId: attr.schoolId,
      referenceId: attr.id,
    });
    if (evt.duplicate) return { rewarded: false, duplicate: true };

    if (!attr.verifiedAt) {
      attr.verifiedAt = new Date().toISOString();
      if (attr.status === 'registered') attr.status = 'verified';
      const rp = store.profiles[attr.referrerUserId];
      if (rp) {
        rp.verifiedCount += 1;
        rp.updatedAt = new Date().toISOString();
      }
    }

    const activeCampaign = getActiveCampaign(store);
    const amount = roundKes(
      store.config.teacherRegistrationCreditKes + (activeCampaign?.bonusCreditKes ?? 0)
    );
    const res = issueCreditInStore(store, {
      idempotencyKey: `reward_reg:${input.referredUserId}`,
      referrerUserId: attr.referrerUserId,
      referredUserId: input.referredUserId,
      rewardType: 'teacher_registration',
      amountKes: amount,
      description: `${attr.referredNameMasked} registered and verified their account.`,
      sourceEventId: evt.event.id,
    });
    saveReferralStore(store);
    return { rewarded: Boolean(res.reward), duplicate: res.duplicate, amountKes: res.reward?.amountKes ?? 0 };
  });
}

export async function processFirstMeaningfulActivityEvent(input: {
  referredUserId: string;
  activityType: string;
}): Promise<{ rewarded: boolean; duplicate?: boolean; amountKes?: number }> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    if (!store.config.programmeEnabled) return { rewarded: false };
    const attr = store.attributionsByReferredId[input.referredUserId];
    if (!attr || attr.isSuspicious || attr.status === 'blocked') return { rewarded: false };

    const evt = appendEvent(store, {
      idempotencyKey: `first_activity:${input.referredUserId}`,
      eventType: 'FIRST_MEANINGFUL_ACTIVITY',
      referrerUserId: attr.referrerUserId,
      referredUserId: input.referredUserId,
      schoolId: attr.schoolId,
      referenceId: attr.id,
      metadata: { activityType: input.activityType.slice(0, 80) },
    });
    if (evt.duplicate) return { rewarded: false, duplicate: true };

    if (!attr.firstActivityAt) {
      attr.firstActivityAt = new Date().toISOString();
      attr.firstActivityType = input.activityType.slice(0, 80);
      if (attr.status === 'registered' || attr.status === 'verified') attr.status = 'active';
      const rp = store.profiles[attr.referrerUserId];
      if (rp) {
        rp.activeCount += 1;
        rp.updatedAt = new Date().toISOString();
      }
    }

    const res = issueCreditInStore(store, {
      idempotencyKey: `reward_activity:${input.referredUserId}`,
      referrerUserId: attr.referrerUserId,
      referredUserId: input.referredUserId,
      rewardType: 'teacher_first_activity',
      amountKes: store.config.teacherFirstActivityCreditKes,
      description: `${attr.referredNameMasked} completed their first platform activity (${input.activityType.slice(0, 60)}).`,
      sourceEventId: evt.event.id,
    });
    saveReferralStore(store);
    return { rewarded: Boolean(res.reward), duplicate: res.duplicate, amountKes: res.reward?.amountKes ?? 0 };
  });
}

export async function processQualifyingPurchaseEvent(
  input: EligibleRevenueInput & {
    txId: string;
    buyerUserId: string;
    schoolId?: string | null;
    schoolName?: string | null;
    isSchoolPurchase?: boolean;
    schoolVerified?: boolean;
    description?: string;
  }
): Promise<{
  processed: boolean;
  duplicate?: boolean;
  creditIssuedKes: number;
  commissionIssuedKes: number;
  schoolBonusIssuedKes: number;
  eligibleNetRevenueKes: number;
}> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    if (!store.config.programmeEnabled) {
      return {
        processed: false,
        creditIssuedKes: 0,
        commissionIssuedKes: 0,
        schoolBonusIssuedKes: 0,
        eligibleNetRevenueKes: 0,
      };
    }

    // Deduplicate strictly by purchase transaction ID
    const txEventKey = `purchase_tx:${input.txId}`;
    if (store.eventKeys[txEventKey]) {
      return {
        processed: false,
        duplicate: true,
        creditIssuedKes: 0,
        commissionIssuedKes: 0,
        schoolBonusIssuedKes: 0,
        eligibleNetRevenueKes: 0,
      };
    }

    const attr =
      store.attributionsByReferredId[input.buyerUserId] ||
      (input.schoolId
        ? Object.values(store.attributionsByReferredId).find((a) => a.schoolId === input.schoolId)
        : undefined);

    if (!attr || attr.isSuspicious || attr.status === 'blocked') {
      return {
        processed: false,
        creditIssuedKes: 0,
        commissionIssuedKes: 0,
        schoolBonusIssuedKes: 0,
        eligibleNetRevenueKes: 0,
      };
    }

    const breakdown = calculateEligibleNetRevenue(input);
    const activeCampaign = getActiveCampaign(store);

    appendEvent(store, {
      idempotencyKey: txEventKey,
      eventType: 'FIRST_QUALIFYING_PURCHASE',
      referrerUserId: attr.referrerUserId,
      referredUserId: attr.referredUserId,
      schoolId: input.schoolId ?? attr.schoolId,
      referenceId: input.txId,
      metadata: {
        eligibleNetRevenueKes: breakdown.eligibleNetRevenueKes,
        grossPurchaseKes: breakdown.grossPurchaseKes,
        isSchoolPurchase: Boolean(input.isSchoolPurchase),
      },
    });

    let creditIssuedKes = 0;
    let commissionIssuedKes = 0;
    let schoolBonusIssuedKes = 0;

    if (input.isSchoolPurchase && input.schoolId) {
      const schoolKey = input.schoolId.trim();
      attr.schoolId = schoolKey;
      if (input.schoolName && !attr.schoolNameMasked) {
        attr.schoolNameMasked = maskSchoolLabel(input.schoolName);
      }

      // School activation bonus (KSh 300) — strictly ONCE per school
      if (!store.schoolActivatedIds[schoolKey] && input.schoolVerified !== false) {
        store.schoolActivatedIds[schoolKey] = attr.id;
        attr.schoolVerifiedAt = attr.schoolVerifiedAt ?? new Date().toISOString();
        attr.schoolActivatedAt = new Date().toISOString();
        attr.status = 'converted';

        appendEvent(store, {
          idempotencyKey: `school_activated:${schoolKey}`,
          eventType: 'SCHOOL_ACTIVATED',
          referrerUserId: attr.referrerUserId,
          referredUserId: attr.referredUserId,
          schoolId: schoolKey,
          referenceId: input.txId,
        });

        const bonusRes = issueCommissionInStore(store, {
          idempotencyKey: `school_bonus:${schoolKey}`,
          referrerUserId: attr.referrerUserId,
          referredUserId: attr.referredUserId,
          schoolId: schoolKey,
          commissionType: 'school_activation_bonus',
          purchaseTxId: input.txId,
          grossPurchaseKes: breakdown.grossPurchaseKes,
          excludedProviderCostKes: breakdown.excludedProviderCostKes,
          excludedTaxKes: breakdown.excludedTaxKes,
          excludedPassThroughKes: breakdown.excludedPassThroughKes,
          eligibleNetRevenueKes: breakdown.eligibleNetRevenueKes,
          commissionPct: 0,
          amountKes: store.config.schoolActivationBonusKes,
          holdDays: store.config.settlementHoldDays,
          narrative: `School activation bonus for ${attr.schoolNameMasked || 'verified school'}.`,
        });
        schoolBonusIssuedKes = bonusRes.commission?.amountKes ?? 0;
        if (bonusRes.commission) {
          const rp = store.profiles[attr.referrerUserId];
          if (rp) {
            rp.schoolActivationsCount += 1;
            rp.updatedAt = new Date().toISOString();
          }
        }
      }

      // School first-purchase commission (10% of eligible net platform revenue) — ONCE per school
      if (!store.schoolFirstPurchaseIds[schoolKey] && breakdown.eligibleNetRevenueKes > 0) {
        const pct = activeCampaign?.commissionPctOverride ?? store.config.schoolFirstPurchaseCommissionPct;
        const commAmt = roundKes((breakdown.eligibleNetRevenueKes * pct) / 100);
        if (commAmt > 0) {
          const commRes = issueCommissionInStore(store, {
            idempotencyKey: `school_first_comm:${schoolKey}`,
            referrerUserId: attr.referrerUserId,
            referredUserId: attr.referredUserId,
            schoolId: schoolKey,
            commissionType: 'school_first_purchase_pct',
            purchaseTxId: input.txId,
            grossPurchaseKes: breakdown.grossPurchaseKes,
            excludedProviderCostKes: breakdown.excludedProviderCostKes,
            excludedTaxKes: breakdown.excludedTaxKes,
            excludedPassThroughKes: breakdown.excludedPassThroughKes,
            eligibleNetRevenueKes: breakdown.eligibleNetRevenueKes,
            commissionPct: pct,
            amountKes: commAmt,
            holdDays: store.config.settlementHoldDays,
            narrative: `${pct}% first-purchase commission for ${attr.schoolNameMasked || 'partner school'} (net eligible revenue KSh ${breakdown.eligibleNetRevenueKes}).`,
          });
          if (commRes.commission) {
            store.schoolFirstPurchaseIds[schoolKey] = commRes.commission.id;
            commissionIssuedKes = commRes.commission.amountKes;
          }
        }
      }
    } else {
      // Teacher first qualifying purchase ONLY — no recurring commissions!
      if (!attr.firstPurchaseAt) {
        attr.firstPurchaseAt = new Date().toISOString();
        attr.firstPurchaseTxId = input.txId;
        attr.status = 'converted';

        const rp = store.profiles[attr.referrerUserId];
        if (rp) {
          rp.firstPurchasesCount += 1;
          rp.updatedAt = new Date().toISOString();
        }

        // KSh 30 wallet credit
        const creditRes = issueCreditInStore(store, {
          idempotencyKey: `reward_first_purchase:${attr.referredUserId}`,
          referrerUserId: attr.referrerUserId,
          referredUserId: attr.referredUserId,
          rewardType: 'teacher_first_purchase',
          amountKes: store.config.teacherFirstPurchaseCreditKes,
          description: `${attr.referredNameMasked} completed their first qualifying purchase.`,
          sourceEventId: store.eventKeys[txEventKey] ?? null,
        });
        creditIssuedKes = creditRes.reward?.amountKes ?? 0;

        // 10% cash commission on eligible net platform revenue
        if (breakdown.eligibleNetRevenueKes > 0) {
          const pct = activeCampaign?.commissionPctOverride ?? store.config.teacherFirstPurchaseCommissionPct;
          const commAmt = roundKes((breakdown.eligibleNetRevenueKes * pct) / 100);
          if (commAmt > 0) {
            const commRes = issueCommissionInStore(store, {
              idempotencyKey: `teacher_first_comm:${attr.referredUserId}`,
              referrerUserId: attr.referrerUserId,
              referredUserId: attr.referredUserId,
              schoolId: attr.schoolId,
              commissionType: 'teacher_first_purchase_pct',
              purchaseTxId: input.txId,
              grossPurchaseKes: breakdown.grossPurchaseKes,
              excludedProviderCostKes: breakdown.excludedProviderCostKes,
              excludedTaxKes: breakdown.excludedTaxKes,
              excludedPassThroughKes: breakdown.excludedPassThroughKes,
              eligibleNetRevenueKes: breakdown.eligibleNetRevenueKes,
              commissionPct: pct,
              amountKes: commAmt,
              holdDays: store.config.settlementHoldDays,
              narrative: `${pct}% first-purchase commission from ${attr.referredNameMasked} (net eligible revenue KSh ${breakdown.eligibleNetRevenueKes}).`,
            });
            commissionIssuedKes = commRes.commission?.amountKes ?? 0;
          }
        }
      }
    }

    saveReferralStore(store);
    return {
      processed: true,
      creditIssuedKes,
      commissionIssuedKes,
      schoolBonusIssuedKes,
      eligibleNetRevenueKes: breakdown.eligibleNetRevenueKes,
    };
  });
}

export async function reverseReferralCommission(input: {
  commissionId?: string;
  purchaseTxId?: string;
  reason: string;
  actorUserId?: string | null;
  actorLabel: string;
}): Promise<{
  ok: boolean;
  status?: 'reversed' | 'flagged_reconciliation';
  reversalRecord?: ReferralCommissionRecord;
  error?: string;
}> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const target = store.commissions.find(
      (c) =>
        c.direction === 'credit' &&
        (input.commissionId ? c.id === input.commissionId : c.purchaseTxId === input.purchaseTxId)
    );
    if (!target) {
      return { ok: false, error: 'Commission record not found.' };
    }
    if (target.status === 'reversed') {
      return { ok: false, error: 'Commission has already been reversed.' };
    }

    const profile = store.profiles[target.referrerUserId];
    if (!profile) return { ok: false, error: 'Referrer profile missing.' };

    const reversalKey = `rev_comm:${target.id}`;
    if (store.commissionKeys[reversalKey]) {
      return { ok: false, error: 'Reversal already recorded.' };
    }

    let nextStatus: 'reversed' | 'flagged_reconciliation' = 'reversed';
    if (target.status === 'pending' && profile.cashPendingKes >= target.amountKes) {
      profile.cashPendingKes = roundKes(profile.cashPendingKes - target.amountKes);
    } else if (target.status === 'available' && profile.cashAvailableKes >= target.amountKes) {
      profile.cashAvailableKes = roundKes(profile.cashAvailableKes - target.amountKes);
    } else {
      // Funds already withdrawn or reserved: NEVER silently go negative — flag for reconciliation!
      nextStatus = 'flagged_reconciliation';
    }

    target.status = nextStatus;
    target.updatedAt = new Date().toISOString();
    profile.updatedAt = new Date().toISOString();

    const reversalRecord: ReferralCommissionRecord = {
      id: crypto.randomUUID(),
      idempotencyKey: reversalKey,
      referrerUserId: target.referrerUserId,
      referredUserId: target.referredUserId,
      schoolId: target.schoolId,
      commissionType: 'reversal',
      purchaseTxId: target.purchaseTxId,
      grossPurchaseKes: target.grossPurchaseKes,
      excludedProviderCostKes: 0,
      excludedTaxKes: 0,
      excludedPassThroughKes: 0,
      eligibleNetRevenueKes: target.eligibleNetRevenueKes,
      commissionPct: target.commissionPct,
      amountKes: target.amountKes,
      direction: 'debit',
      status: nextStatus,
      maturesAt: new Date().toISOString(),
      reversalOfCommissionId: target.id,
      narrative: `Reversal: ${input.reason.slice(0, 160)}${nextStatus === 'flagged_reconciliation' ? ' (flagged — funds already withdrawn/reserved)' : ''}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.commissions.unshift(reversalRecord);
    store.commissionKeys[reversalKey] = reversalRecord.id;

    appendEvent(store, {
      idempotencyKey: `evt_rev:${target.id}`,
      eventType: 'REFERRAL_COMMISSION_REVERSED',
      referrerUserId: target.referrerUserId,
      referredUserId: target.referredUserId,
      schoolId: target.schoolId,
      referenceId: target.id,
      metadata: { reason: input.reason, status: nextStatus, amountKes: target.amountKes },
    });

    appendAudit(store, {
      actorUserId: input.actorUserId,
      actorLabel: input.actorLabel,
      action:
        nextStatus === 'flagged_reconciliation'
          ? 'COMMISSION_FLAGGED_RECONCILIATION'
          : 'COMMISSION_REVERSED',
      targetType: 'referral_commission',
      targetId: target.id,
      details: { amountKes: target.amountKes, reason: input.reason },
    });

    saveReferralStore(store);
    return { ok: true, status: nextStatus, reversalRecord };
  });
}

export async function requestReferralWithdrawal(input: {
  userId: string;
  mpesaPhone: string;
  amountKes: number;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  httpStatus?: number;
  duplicate?: boolean;
  withdrawal?: ReferralWithdrawalRecord;
  b2cConfigured: boolean;
  b2cMissingEnv: string[];
}> {
  const b2cCfg = getDarajaB2cConfig();
  const normalizedPhone = normalizeKenyanMpesaPhone(input.mpesaPhone);
  if (!normalizedPhone) {
    return {
      ok: false,
      httpStatus: 400,
      error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712 345 678).',
      b2cConfigured: b2cCfg.isConfigured,
      b2cMissingEnv: b2cCfg.missing,
    };
  }

  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    maturePendingCommissionsInStore(store);

    if (!store.config.programmeEnabled) {
      return {
        ok: false,
        httpStatus: 503,
        error: 'Referral withdrawals are temporarily paused.',
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    const gross = roundKes(Number(input.amountKes));
    if (!Number.isFinite(gross) || gross < store.config.minWithdrawalKes) {
      return {
        ok: false,
        httpStatus: 400,
        error: `Minimum cash withdrawal is KSh ${store.config.minWithdrawalKes}.`,
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    const key = (input.idempotencyKey || `wd_${input.userId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`).slice(0, 120);
    const existingId = store.withdrawalKeys[key];
    if (existingId) {
      const existing = store.withdrawals.find((w) => w.id === existingId);
      return {
        ok: true,
        duplicate: true,
        withdrawal: existing,
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    const profile = store.profiles[input.userId];
    if (!profile) {
      return {
        ok: false,
        httpStatus: 404,
        error: 'Referral profile not found.',
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }
    if (profile.isFrozen) {
      return {
        ok: false,
        httpStatus: 403,
        error: 'Your referral account is frozen pending administrative review.',
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    // Only AVAILABLE cash commissions can be withdrawn — never pending commissions or wallet credits
    if (profile.cashAvailableKes < gross) {
      return {
        ok: false,
        httpStatus: 400,
        error: `Insufficient available cash commission balance (KSh ${profile.cashAvailableKes.toFixed(0)} available). Pending commissions and wallet credits cannot be withdrawn.`,
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    const quote = calculateMpesaWithdrawalQuote(gross);
    if (quote.netPayoutKes <= 0) {
      return {
        ok: false,
        httpStatus: 400,
        error: 'Net payout after M-Pesa charges must be greater than KSh 0.',
        b2cConfigured: b2cCfg.isConfigured,
        b2cMissingEnv: b2cCfg.missing,
      };
    }

    // Atomically reserve funds to prevent double spending
    profile.cashAvailableKes = roundKes(profile.cashAvailableKes - gross);
    profile.cashReservedKes = roundKes(profile.cashReservedKes + gross);
    profile.updatedAt = new Date().toISOString();

    const nowIso = new Date().toISOString();
    const withdrawal: ReferralWithdrawalRecord = {
      id: crypto.randomUUID(),
      idempotencyKey: key,
      userId: input.userId,
      channel: 'mpesa',
      mpesaPhoneMasked: maskPhoneNumber(normalizedPhone),
      mpesaPhoneHash: hashValue(normalizedPhone) || 'hash',
      grossAmountKes: quote.grossAmountKes,
      feeKes: quote.mpesaFeeKes,
      netPayoutKes: quote.netPayoutKes,
      status: b2cCfg.isConfigured ? 'requested' : 'pending_manual_payout',
      payoutMode: b2cCfg.isConfigured ? 'daraja_b2c' : 'manual_awaiting_b2c_config',
      darajaConversationId: null,
      darajaOriginatorId: null,
      mpesaReceipt: null,
      resultCode: null,
      resultDesc: b2cCfg.isConfigured
        ? 'Reserved and queued for admin approval / M-Pesa B2C payout.'
        : 'Funds reserved. Live M-Pesa B2C credentials are not yet configured — awaiting finance processing.',
      reviewedBy: null,
      reviewedAt: null,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.withdrawals.unshift(withdrawal);
    store.withdrawalKeys[key] = withdrawal.id;

    appendEvent(store, {
      idempotencyKey: `evt_wd_req:${withdrawal.id}`,
      eventType: 'WITHDRAWAL_REQUESTED',
      referrerUserId: input.userId,
      referenceId: withdrawal.id,
      metadata: {
        grossAmountKes: quote.grossAmountKes,
        feeKes: quote.mpesaFeeKes,
        netPayoutKes: quote.netPayoutKes,
        payoutMode: withdrawal.payoutMode,
      },
    });
    appendNotification(
      store,
      input.userId,
      'M-Pesa withdrawal requested',
      `KSh ${quote.grossAmountKes.toFixed(0)} reserved (est. fee KSh ${quote.mpesaFeeKes}, net payout KSh ${quote.netPayoutKes.toFixed(0)}) to ${withdrawal.mpesaPhoneMasked}.`
    );

    saveReferralStore(store);
    return {
      ok: true,
      withdrawal,
      b2cConfigured: b2cCfg.isConfigured,
      b2cMissingEnv: b2cCfg.missing,
    };
  });
}

export async function settleWithdrawalOutcome(input: {
  withdrawalId?: string;
  darajaConversationId?: string;
  darajaOriginatorId?: string;
  outcome: 'completed' | 'failed' | 'rejected' | 'processing_b2c';
  mpesaReceipt?: string | null;
  resultCode?: string | null;
  resultDesc?: string | null;
  actorUserId?: string | null;
  actorLabel: string;
}): Promise<{ ok: boolean; duplicate?: boolean; withdrawal?: ReferralWithdrawalRecord; error?: string }> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const w = store.withdrawals.find((item) => {
      if (input.withdrawalId && item.id === input.withdrawalId) return true;
      if (input.darajaConversationId && item.darajaConversationId === input.darajaConversationId) return true;
      if (input.darajaOriginatorId && item.darajaOriginatorId === input.darajaOriginatorId) return true;
      return false;
    });
    if (!w) return { ok: false, error: 'Withdrawal record not found.' };

    // Prevent double settlement on duplicate callbacks
    if (w.status === 'completed' || w.status === 'failed' || w.status === 'rejected') {
      return { ok: true, duplicate: true, withdrawal: w };
    }

    const profile = store.profiles[w.userId];
    if (!profile) return { ok: false, error: 'User referral profile missing.' };

    const nowIso = new Date().toISOString();
    w.updatedAt = nowIso;
    if (input.mpesaReceipt) w.mpesaReceipt = input.mpesaReceipt.slice(0, 40);
    if (input.resultCode !== undefined) w.resultCode = input.resultCode ? String(input.resultCode).slice(0, 20) : null;
    if (input.resultDesc) w.resultDesc = input.resultDesc.slice(0, 240);
    if (input.actorUserId) {
      w.reviewedBy = input.actorUserId;
      w.reviewedAt = nowIso;
    }

    if (input.outcome === 'processing_b2c') {
      w.status = 'processing_b2c';
      if (input.darajaConversationId) w.darajaConversationId = input.darajaConversationId;
      if (input.darajaOriginatorId) w.darajaOriginatorId = input.darajaOriginatorId;
      appendEvent(store, {
        idempotencyKey: `evt_wd_proc:${w.id}`,
        eventType: 'WITHDRAWAL_APPROVED',
        referrerUserId: w.userId,
        referenceId: w.id,
      });
    } else if (input.outcome === 'completed') {
      w.status = 'completed';
      w.completedAt = nowIso;
      profile.cashReservedKes = Math.max(0, roundKes(profile.cashReservedKes - w.grossAmountKes));
      profile.cashWithdrawnKes = roundKes(profile.cashWithdrawnKes + w.grossAmountKes);
      profile.updatedAt = nowIso;

      appendEvent(store, {
        idempotencyKey: `evt_wd_done:${w.id}`,
        eventType: 'WITHDRAWAL_COMPLETED',
        referrerUserId: w.userId,
        referenceId: w.id,
        metadata: { mpesaReceipt: w.mpesaReceipt, netPayoutKes: w.netPayoutKes },
      });
      appendNotification(
        store,
        w.userId,
        'M-Pesa payout completed',
        `KSh ${w.netPayoutKes.toFixed(0)} sent to ${w.mpesaPhoneMasked}${w.mpesaReceipt ? ` (Ref: ${w.mpesaReceipt})` : ''}.`
      );
    } else {
      // failed or rejected -> release reserved funds back to available balance!
      w.status = input.outcome;
      profile.cashReservedKes = Math.max(0, roundKes(profile.cashReservedKes - w.grossAmountKes));
      profile.cashAvailableKes = roundKes(profile.cashAvailableKes + w.grossAmountKes);
      profile.updatedAt = nowIso;

      appendEvent(store, {
        idempotencyKey: `evt_wd_fail:${w.id}`,
        eventType: 'WITHDRAWAL_FAILED',
        referrerUserId: w.userId,
        referenceId: w.id,
        metadata: { outcome: input.outcome, resultDesc: w.resultDesc },
      });
      appendNotification(
        store,
        w.userId,
        'M-Pesa withdrawal returned to balance',
        `KSh ${w.grossAmountKes.toFixed(0)} could not be paid out and has been restored to your available cash balance.`
      );
    }

    appendAudit(store, {
      actorUserId: input.actorUserId,
      actorLabel: input.actorLabel,
      action: `WITHDRAWAL_${input.outcome.toUpperCase()}`,
      targetType: 'referral_withdrawal',
      targetId: w.id,
      details: { amountKes: w.grossAmountKes, mpesaReceipt: w.mpesaReceipt, resultDesc: w.resultDesc },
    });

    saveReferralStore(store);
    return { ok: true, withdrawal: w };
  });
}

export function getUserReferralDashboard(input: {
  userId: string;
  role?: string;
  schoolId?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
}) {
  const store = loadReferralStore();
  const matured = maturePendingCommissionsInStore(store);
  const profile = ensureProfileInStore(store, input);
  if (matured > 0 || !store.profiles[input.userId]) {
    saveReferralStore(store);
  }
  const b2cCfg = getDarajaB2cConfig();
  const activeCampaign = getActiveCampaign(store);

  const referrals = Object.values(store.attributionsByReferredId)
    .filter((a) => a.referrerUserId === input.userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((a) => ({
      id: a.id,
      referredNameMasked: a.referredNameMasked,
      referredRole: a.referredRole,
      schoolNameMasked: a.schoolNameMasked,
      status: a.status,
      source: a.source,
      isSuspicious: a.isSuspicious,
      createdAt: a.createdAt,
      verifiedAt: a.verifiedAt,
      firstActivityAt: a.firstActivityAt,
      firstPurchaseAt: a.firstPurchaseAt,
      schoolActivatedAt: a.schoolActivatedAt,
    }));

  const rewards = store.rewards
    .filter((r) => r.referrerUserId === input.userId)
    .slice(0, 100);
  const commissions = store.commissions
    .filter((c) => c.referrerUserId === input.userId)
    .slice(0, 100);
  const withdrawals = store.withdrawals
    .filter((w) => w.userId === input.userId)
    .slice(0, 50)
    .map((w) => ({
      id: w.id,
      channel: w.channel,
      mpesaPhoneMasked: w.mpesaPhoneMasked,
      grossAmountKes: w.grossAmountKes,
      feeKes: w.feeKes,
      netPayoutKes: w.netPayoutKes,
      status: w.status,
      payoutMode: w.payoutMode,
      mpesaReceipt: w.mpesaReceipt,
      resultDesc: w.resultDesc,
      createdAt: w.createdAt,
      completedAt: w.completedAt,
    }));
  const notifications = store.notifications
    .filter((n) => n.userId === input.userId)
    .slice(0, 20);

  const conversionRate =
    profile.registeredCount > 0
      ? Math.round(
          ((profile.firstPurchasesCount + profile.schoolActivationsCount) /
            profile.registeredCount) *
            100
        )
      : 0;

  const qualifiedForTier = profile.verifiedCount + profile.schoolActivationsCount;
  const tier = computeReferralTier(qualifiedForTier);

  return {
    profile: {
      referralCode: profile.referralCode,
      referralUrl: buildReferralUrl(profile.referralCode),
      leaderboardOptIn: profile.leaderboardOptIn,
      isFrozen: profile.isFrozen,
      freezeReason: profile.freezeReason,
    },
    stats: {
      linkVisits: profile.linkVisitsCount,
      registered: profile.registeredCount,
      verified: profile.verifiedCount,
      active: profile.activeCount,
      firstPurchases: profile.firstPurchasesCount,
      schoolActivations: profile.schoolActivationsCount,
      conversionRatePct: conversionRate,
    },
    finances: {
      rewardCreditsTotalKes: profile.rewardCreditsTotalKes,
      rewardCreditsAvailableKes: profile.rewardCreditsAvailableKes,
      rewardCreditsSpentKes: profile.rewardCreditsSpentKes,
      cashPendingKes: profile.cashPendingKes,
      cashAvailableKes: profile.cashAvailableKes,
      cashReservedKes: profile.cashReservedKes,
      cashWithdrawnKes: profile.cashWithdrawnKes,
      cashTotalEarnedKes: profile.cashTotalEarnedKes,
      combinedTotalRewardsKes: roundKes(
        profile.rewardCreditsTotalKes + profile.cashTotalEarnedKes
      ),
    },
    tier,
    config: {
      programmeEnabled: store.config.programmeEnabled,
      teacherRegistrationCreditKes: store.config.teacherRegistrationCreditKes,
      teacherFirstActivityCreditKes: store.config.teacherFirstActivityCreditKes,
      teacherFirstPurchaseCreditKes: store.config.teacherFirstPurchaseCreditKes,
      teacherFirstPurchaseCommissionPct: store.config.teacherFirstPurchaseCommissionPct,
      schoolActivationBonusKes: store.config.schoolActivationBonusKes,
      schoolFirstPurchaseCommissionPct: store.config.schoolFirstPurchaseCommissionPct,
      attributionWindowDays: store.config.attributionWindowDays,
      settlementHoldDays: store.config.settlementHoldDays,
      minWithdrawalKes: store.config.minWithdrawalKes,
    },
    activeCampaign,
    b2cStatus: {
      configured: b2cCfg.isConfigured,
      environment: b2cCfg.environment,
      missingEnvCount: b2cCfg.missing.length,
    },
    referrals,
    rewards,
    commissions,
    withdrawals,
    notifications,
    attributionApplied: Boolean(store.attributionsByReferredId[input.userId]),
  };
}

export function getReferralLeaderboard(period: 'weekly' | 'monthly' = 'monthly') {
  const store = loadReferralStore();
  const days = period === 'weekly' ? 7 : 30;
  const cutoff = Date.now() - days * 86_400_000;

  const counts = new Map<string, { verified: number; schools: number; conversions: number }>();
  for (const attr of Object.values(store.attributionsByReferredId)) {
    if (attr.isSuspicious || attr.status === 'blocked') continue;
    const ts = Date.parse(attr.createdAt);
    if (!Number.isFinite(ts) || ts < cutoff) continue;
    const entry = counts.get(attr.referrerUserId) ?? { verified: 0, schools: 0, conversions: 0 };
    if (attr.verifiedAt) entry.verified += 1;
    if (attr.schoolActivatedAt) entry.schools += 1;
    if (attr.firstPurchaseAt || attr.schoolActivatedAt) entry.conversions += 1;
    counts.set(attr.referrerUserId, entry);
  }

  const rows = Array.from(counts.entries())
    .map(([userId, stat]) => {
      const profile = store.profiles[userId];
      if (!profile || !profile.leaderboardOptIn || profile.isFrozen) return null;
      const tier = computeReferralTier(profile.verifiedCount + profile.schoolActivationsCount);
      return {
        rank: 0,
        displayName: profile.displayNameMasked,
        referralCount: stat.verified,
        schoolActivations: stat.schools,
        conversions: stat.conversions,
        badge: tier.current?.label ?? 'Participant',
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.conversions - a.conversions || b.referralCount - a.referralCount)
    .slice(0, 20)
    .map((row, idx) => ({ ...row, rank: idx + 1 }));

  return { period, entries: rows };
}

export async function updateUserReferralPreferences(
  userId: string,
  prefs: { leaderboardOptIn: boolean }
) {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const profile = ensureProfileInStore(store, { userId });
    profile.leaderboardOptIn = Boolean(prefs.leaderboardOptIn);
    profile.updatedAt = new Date().toISOString();
    saveReferralStore(store);
    return { leaderboardOptIn: profile.leaderboardOptIn };
  });
}

// =============================================================================
// Platform Admin Functions
// =============================================================================

export function getReferralAdminOverview() {
  const store = loadReferralStore();
  maturePendingCommissionsInStore(store);
  const b2cCfg = getDarajaB2cConfig();

  const profiles = Object.values(store.profiles);
  const totalCreditsIssuedKes = roundKes(
    profiles.reduce((sum, p) => sum + p.rewardCreditsTotalKes, 0)
  );
  const totalCreditsAvailableKes = roundKes(
    profiles.reduce((sum, p) => sum + p.rewardCreditsAvailableKes, 0)
  );
  const totalCashPendingKes = roundKes(
    profiles.reduce((sum, p) => sum + p.cashPendingKes, 0)
  );
  const totalCashAvailableKes = roundKes(
    profiles.reduce((sum, p) => sum + p.cashAvailableKes, 0)
  );
  const totalCashReservedKes = roundKes(
    profiles.reduce((sum, p) => sum + p.cashReservedKes, 0)
  );
  const totalCashWithdrawnKes = roundKes(
    profiles.reduce((sum, p) => sum + p.cashWithdrawnKes, 0)
  );
  const totalCommissionsKes = roundKes(
    store.commissions
      .filter((c) => c.direction === 'credit' && c.status !== 'reversed')
      .reduce((sum, c) => sum + c.amountKes, 0)
  );
  const totalFailedPayouts = store.withdrawals.filter(
    (w) => w.status === 'failed' || w.status === 'rejected'
  ).length;

  const monthCutoff = Date.now() - 30 * 86_400_000;
  const monthlyReferralRevenueKes = roundKes(
    store.commissions
      .filter(
        (c) =>
          c.direction === 'credit' &&
          c.status !== 'reversed' &&
          Date.parse(c.createdAt) >= monthCutoff
      )
      .reduce((sum, c) => sum + c.eligibleNetRevenueKes, 0)
  );
  const monthlyAcquisitionCostKes = roundKes(
    store.commissions
      .filter(
        (c) =>
          c.direction === 'credit' &&
          c.status !== 'reversed' &&
          Date.parse(c.createdAt) >= monthCutoff
      )
      .reduce((sum, c) => sum + c.amountKes, 0) +
      store.rewards
        .filter((r) => r.direction === 'credit' && Date.parse(r.createdAt) >= monthCutoff)
        .reduce((sum, r) => sum + r.amountKes, 0)
  );

  const attributions = Object.values(store.attributionsByReferredId).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  return {
    config: store.config,
    b2cStatus: {
      configured: b2cCfg.isConfigured,
      environment: b2cCfg.environment,
      missing: b2cCfg.missing,
    },
    finances: {
      totalCreditsIssuedKes,
      totalCreditsAvailableKes,
      totalCommissionsKes,
      totalCashPendingKes,
      totalCashAvailableKes,
      totalCashReservedKes,
      totalCashWithdrawnKes,
      outstandingLiabilityKes: roundKes(
        totalCreditsAvailableKes + totalCashPendingKes + totalCashAvailableKes + totalCashReservedKes
      ),
      failedPayoutsCount: totalFailedPayouts,
      monthlyReferralRevenueKes,
      monthlyAcquisitionCostKes,
      monthlyNetContributionKes: roundKes(monthlyReferralRevenueKes - monthlyAcquisitionCostKes),
    },
    counts: {
      participants: profiles.length,
      totalVisits: store.visits.length,
      totalAttributions: attributions.length,
      suspiciousCount: attributions.filter((a) => a.isSuspicious).length,
      flaggedReconciliationCount: store.commissions.filter(
        (c) => c.status === 'flagged_reconciliation'
      ).length,
      pendingWithdrawalsCount: store.withdrawals.filter(
        (w) =>
          w.status === 'requested' ||
          w.status === 'approved' ||
          w.status === 'pending_manual_payout' ||
          w.status === 'processing_b2c'
      ).length,
      openDisputesCount: store.disputes.filter((d) => d.status === 'open').length,
    },
    topReferrers: profiles
      .slice()
      .sort((a, b) => b.cashTotalEarnedKes + b.rewardCreditsTotalKes - (a.cashTotalEarnedKes + a.rewardCreditsTotalKes))
      .slice(0, 50)
      .map((p) => ({
        userId: p.userId,
        displayNameMasked: p.displayNameMasked,
        referralCode: p.referralCode,
        role: p.role,
        registeredCount: p.registeredCount,
        verifiedCount: p.verifiedCount,
        firstPurchasesCount: p.firstPurchasesCount,
        schoolActivationsCount: p.schoolActivationsCount,
        rewardCreditsAvailableKes: p.rewardCreditsAvailableKes,
        cashPendingKes: p.cashPendingKes,
        cashAvailableKes: p.cashAvailableKes,
        cashWithdrawnKes: p.cashWithdrawnKes,
        isFrozen: p.isFrozen,
        freezeReason: p.freezeReason,
      })),
    suspiciousAttributions: attributions.filter((a) => a.isSuspicious).slice(0, 50),
    commissions: store.commissions.slice(0, 100),
    withdrawals: store.withdrawals.slice(0, 100),
    campaigns: store.campaigns,
    disputes: store.disputes.slice(0, 100),
    auditLogs: store.auditLogs.slice(0, 100),
  };
}

export async function updateReferralConfigAdmin(
  patch: Partial<ReferralProgrammeConfig>,
  actor: { userId: string; label: string }
): Promise<ReferralProgrammeConfig> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const prev = { ...store.config };
    const clamp = (n: unknown, min: number, max: number, fallback: number) => {
      const v = Number(n);
      if (!Number.isFinite(v)) return fallback;
      return Math.min(max, Math.max(min, roundKes(v)));
    };

    if (typeof patch.programmeEnabled === 'boolean') {
      store.config.programmeEnabled = patch.programmeEnabled;
    }
    if (patch.teacherRegistrationCreditKes !== undefined) {
      store.config.teacherRegistrationCreditKes = clamp(
        patch.teacherRegistrationCreditKes,
        0,
        5000,
        store.config.teacherRegistrationCreditKes
      );
    }
    if (patch.teacherFirstActivityCreditKes !== undefined) {
      store.config.teacherFirstActivityCreditKes = clamp(
        patch.teacherFirstActivityCreditKes,
        0,
        5000,
        store.config.teacherFirstActivityCreditKes
      );
    }
    if (patch.teacherFirstPurchaseCreditKes !== undefined) {
      store.config.teacherFirstPurchaseCreditKes = clamp(
        patch.teacherFirstPurchaseCreditKes,
        0,
        10000,
        store.config.teacherFirstPurchaseCreditKes
      );
    }
    if (patch.teacherFirstPurchaseCommissionPct !== undefined) {
      store.config.teacherFirstPurchaseCommissionPct = clamp(
        patch.teacherFirstPurchaseCommissionPct,
        0,
        50,
        store.config.teacherFirstPurchaseCommissionPct
      );
    }
    if (patch.schoolActivationBonusKes !== undefined) {
      store.config.schoolActivationBonusKes = clamp(
        patch.schoolActivationBonusKes,
        0,
        50000,
        store.config.schoolActivationBonusKes
      );
    }
    if (patch.schoolFirstPurchaseCommissionPct !== undefined) {
      store.config.schoolFirstPurchaseCommissionPct = clamp(
        patch.schoolFirstPurchaseCommissionPct,
        0,
        50,
        store.config.schoolFirstPurchaseCommissionPct
      );
    }
    if (patch.attributionWindowDays !== undefined) {
      store.config.attributionWindowDays = Math.round(
        clamp(patch.attributionWindowDays, 1, 365, store.config.attributionWindowDays)
      );
    }
    if (patch.settlementHoldDays !== undefined) {
      store.config.settlementHoldDays = Math.round(
        clamp(patch.settlementHoldDays, 0, 90, store.config.settlementHoldDays)
      );
    }
    if (patch.minWithdrawalKes !== undefined) {
      store.config.minWithdrawalKes = clamp(
        patch.minWithdrawalKes,
        50,
        50000,
        store.config.minWithdrawalKes
      );
    }
    store.config.updatedAt = new Date().toISOString();
    store.config.updatedBy = actor.userId;

    appendAudit(store, {
      actorUserId: actor.userId,
      actorLabel: actor.label,
      action: 'CONFIG_UPDATED',
      targetType: 'referral_config',
      targetId: '1',
      details: { previous: prev, next: store.config },
    });
    saveReferralStore(store);
    return store.config;
  });
}

export async function createReferralCampaignAdmin(
  input: {
    name: string;
    description: string;
    bonusCreditKes: number;
    commissionPctOverride: number | null;
    startsAt: string;
    endsAt: string;
  },
  actor: { userId: string; label: string }
): Promise<ReferralCampaignRecord> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const campaign: ReferralCampaignRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim().slice(0, 100),
      description: input.description.trim().slice(0, 280),
      bonusCreditKes: Math.max(0, Math.min(5000, roundKes(input.bonusCreditKes))),
      commissionPctOverride:
        input.commissionPctOverride === null
          ? null
          : Math.max(0, Math.min(50, roundKes(input.commissionPctOverride))),
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      isActive: true,
      createdBy: actor.userId,
      createdAt: new Date().toISOString(),
    };
    store.campaigns.unshift(campaign);
    appendAudit(store, {
      actorUserId: actor.userId,
      actorLabel: actor.label,
      action: 'CAMPAIGN_CREATED',
      targetType: 'referral_campaign',
      targetId: campaign.id,
      details: { name: campaign.name, bonusCreditKes: campaign.bonusCreditKes },
    });
    saveReferralStore(store);
    return campaign;
  });
}

export async function setReferralAccountFreezeAdmin(
  targetUserId: string,
  freeze: boolean,
  reason: string,
  actor: { userId: string; label: string }
): Promise<{ ok: boolean; profile?: ReferralProfileRecord; error?: string }> {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const profile = store.profiles[targetUserId];
    if (!profile) return { ok: false, error: 'Referral account not found.' };
    profile.isFrozen = freeze;
    profile.freezeReason = freeze ? reason.trim().slice(0, 240) || 'Administrative review' : null;
    profile.frozenAt = freeze ? new Date().toISOString() : null;
    profile.frozenBy = freeze ? actor.userId : null;
    profile.updatedAt = new Date().toISOString();

    appendAudit(store, {
      actorUserId: actor.userId,
      actorLabel: actor.label,
      action: freeze ? 'ACCOUNT_FROZEN' : 'ACCOUNT_UNFROZEN',
      targetType: 'referral_profile',
      targetId: targetUserId,
      details: { reason: profile.freezeReason },
    });
    saveReferralStore(store);
    return { ok: true, profile };
  });
}

export async function resolveReferralDisputeAdmin(
  disputeId: string,
  status: 'resolved' | 'dismissed' | 'investigating',
  resolutionNote: string,
  actor: { userId: string; label: string }
) {
  return withReferralLock('referral:global', () => {
    const store = loadReferralStore();
    const dispute = store.disputes.find((d) => d.id === disputeId);
    if (!dispute) return { ok: false, error: 'Dispute not found.' };
    dispute.status = status;
    dispute.resolutionNote = resolutionNote.trim().slice(0, 400);
    if (status === 'resolved' || status === 'dismissed') {
      dispute.resolvedBy = actor.userId;
      dispute.resolvedAt = new Date().toISOString();
    }
    appendAudit(store, {
      actorUserId: actor.userId,
      actorLabel: actor.label,
      action: `DISPUTE_${status.toUpperCase()}`,
      targetType: 'referral_dispute',
      targetId: dispute.id,
      details: { resolutionNote: dispute.resolutionNote },
    });
    saveReferralStore(store);
    return { ok: true, dispute };
  });
}

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportReferralsCsv(kind: 'commissions' | 'withdrawals' | 'referrers' = 'commissions'): string {
  const store = loadReferralStore();
  if (kind === 'withdrawals') {
    const header = ['ID', 'User ID', 'Phone Masked', 'Gross KES', 'Fee KES', 'Net Payout KES', 'Status', 'Mode', 'Receipt', 'Created At'];
    const rows = store.withdrawals.map((w) => [
      w.id, w.userId, w.mpesaPhoneMasked, w.grossAmountKes, w.feeKes, w.netPayoutKes, w.status, w.payoutMode, w.mpesaReceipt || '', w.createdAt,
    ]);
    return [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
  }
  if (kind === 'referrers') {
    const header = ['User ID', 'Code', 'Masked Name', 'Registered', 'Verified', 'First Purchases', 'School Activations', 'Credits Available KES', 'Cash Pending KES', 'Cash Available KES', 'Cash Withdrawn KES', 'Frozen'];
    const rows = Object.values(store.profiles).map((p) => [
      p.userId, p.referralCode, p.displayNameMasked, p.registeredCount, p.verifiedCount, p.firstPurchasesCount, p.schoolActivationsCount, p.rewardCreditsAvailableKes, p.cashPendingKes, p.cashAvailableKes, p.cashWithdrawnKes, p.isFrozen,
    ]);
    return [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
  }
  const header = ['ID', 'Type', 'Direction', 'Referrer ID', 'School ID', 'Gross Purchase KES', 'Eligible Net Revenue KES', 'Pct', 'Amount KES', 'Status', 'Matures At', 'Created At'];
  const rows = store.commissions.map((c) => [
    c.id, c.commissionType, c.direction, c.referrerUserId, c.schoolId || '', c.grossPurchaseKes, c.eligibleNetRevenueKes, c.commissionPct, c.amountKes, c.status, c.maturesAt, c.createdAt,
  ]);
  return [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
}
