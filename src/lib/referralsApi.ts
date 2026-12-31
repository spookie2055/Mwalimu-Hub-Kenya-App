import { supabase } from './supabase';
import type { ReferralProgrammeConfig, WithdrawalQuote } from './referrals';

const PENDING_REF_STORAGE_KEY = 'mh_pending_referral_v1';

export interface PendingReferralCapture {
  code: string;
  capturedAtMs: number;
  source: 'link' | 'manual_code';
}

export function savePendingReferralCode(code: string, source: 'link' | 'manual_code' = 'link'): void {
  try {
    const payload: PendingReferralCapture = {
      code: code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14),
      capturedAtMs: Date.now(),
      source,
    };
    if (!payload.code) return;
    localStorage.setItem(PENDING_REF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function readPendingReferralCode(maxDays = 30): PendingReferralCapture | null {
  try {
    const raw = localStorage.getItem(PENDING_REF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingReferralCapture>;
    if (!parsed.code || !parsed.capturedAtMs) return null;
    if (Date.now() - parsed.capturedAtMs > maxDays * 86_400_000) {
      localStorage.removeItem(PENDING_REF_STORAGE_KEY);
      return null;
    }
    return {
      code: parsed.code,
      capturedAtMs: parsed.capturedAtMs,
      source: parsed.source === 'manual_code' ? 'manual_code' : 'link',
    };
  } catch {
    return null;
  }
}

export function clearPendingReferralCode(): void {
  try {
    localStorage.removeItem(PENDING_REF_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sign in required.');
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (anonKey) headers['x-supabase-apikey'] = anonKey;
  return headers;
}

async function apiJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = options.auth === false
    ? { 'Content-Type': 'application/json' }
    : await getAuthHeaders();

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error('Unexpected server response.');
  }
  if (!res.ok) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status}).`);
  }
  return parsed as unknown as T;
}

export interface UserReferralDashboardData {
  profile: {
    referralCode: string;
    referralUrl: string;
    leaderboardOptIn: boolean;
    isFrozen: boolean;
    freezeReason: string | null;
  };
  stats: {
    linkVisits: number;
    registered: number;
    verified: number;
    active: number;
    firstPurchases: number;
    schoolActivations: number;
    conversionRatePct: number;
  };
  finances: {
    rewardCreditsTotalKes: number;
    rewardCreditsAvailableKes: number;
    rewardCreditsSpentKes: number;
    cashPendingKes: number;
    cashAvailableKes: number;
    cashReservedKes: number;
    cashWithdrawnKes: number;
    cashTotalEarnedKes: number;
    combinedTotalRewardsKes: number;
  };
  tier: {
    current: { id: string; label: string; minQualifiedReferrals: number; badgeColor: string; description: string } | null;
    next: { id: string; label: string; minQualifiedReferrals: number; badgeColor: string; description: string } | null;
    progressPct: number;
  };
  config: Omit<ReferralProgrammeConfig, 'maxDailyVisitsPerIp' | 'maxReferralsPerDay' | 'autoApproveWithdrawals' | 'updatedAt' | 'updatedBy'>;
  activeCampaign: {
    id: string;
    name: string;
    description: string;
    bonusCreditKes: number;
    commissionPctOverride: number | null;
    endsAt: string;
  } | null;
  b2cStatus: {
    configured: boolean;
    environment: string;
    missingEnvCount: number;
  };
  referrals: Array<{
    id: string;
    referredNameMasked: string;
    referredRole: string;
    schoolNameMasked: string | null;
    status: string;
    source: string;
    isSuspicious: boolean;
    createdAt: string;
    verifiedAt: string | null;
    firstActivityAt: string | null;
    firstPurchaseAt: string | null;
    schoolActivatedAt: string | null;
  }>;
  rewards: Array<{
    id: string;
    rewardType: string;
    direction: 'credit' | 'debit';
    amountKes: number;
    description: string;
    status: string;
    createdAt: string;
  }>;
  commissions: Array<{
    id: string;
    commissionType: string;
    direction: 'credit' | 'debit';
    grossPurchaseKes: number;
    eligibleNetRevenueKes: number;
    commissionPct: number;
    amountKes: number;
    status: string;
    maturesAt: string;
    narrative: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    channel: 'mpesa';
    mpesaPhoneMasked: string;
    grossAmountKes: number;
    feeKes: number;
    netPayoutKes: number;
    status: string;
    payoutMode: string;
    mpesaReceipt: string | null;
    resultDesc: string | null;
    createdAt: string;
    completedAt: string | null;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
  }>;
  attributionApplied: boolean;
}

export interface LeaderboardResponse {
  period: 'weekly' | 'monthly';
  entries: Array<{
    rank: number;
    displayName: string;
    referralCount: number;
    schoolActivations: number;
    conversions: number;
    badge: string;
  }>;
}

export interface ReferralAdminOverviewData {
  config: ReferralProgrammeConfig;
  b2cStatus: {
    configured: boolean;
    environment: string;
    missing: string[];
  };
  finances: {
    totalCreditsIssuedKes: number;
    totalCreditsAvailableKes: number;
    totalCommissionsKes: number;
    totalCashPendingKes: number;
    totalCashAvailableKes: number;
    totalCashReservedKes: number;
    totalCashWithdrawnKes: number;
    outstandingLiabilityKes: number;
    failedPayoutsCount: number;
    monthlyReferralRevenueKes: number;
    monthlyAcquisitionCostKes: number;
    monthlyNetContributionKes: number;
  };
  counts: {
    participants: number;
    totalVisits: number;
    totalAttributions: number;
    suspiciousCount: number;
    flaggedReconciliationCount: number;
    pendingWithdrawalsCount: number;
    openDisputesCount: number;
  };
  topReferrers: Array<{
    userId: string;
    displayNameMasked: string;
    referralCode: string;
    role: string;
    registeredCount: number;
    verifiedCount: number;
    firstPurchasesCount: number;
    schoolActivationsCount: number;
    rewardCreditsAvailableKes: number;
    cashPendingKes: number;
    cashAvailableKes: number;
    cashWithdrawnKes: number;
    isFrozen: boolean;
    freezeReason: string | null;
  }>;
  suspiciousAttributions: Array<{
    id: string;
    referrerUserId: string;
    referredNameMasked: string;
    referralCode: string;
    suspiciousReason: string | null;
    createdAt: string;
  }>;
  commissions: Array<{
    id: string;
    commissionType: string;
    direction: 'credit' | 'debit';
    referrerUserId: string;
    schoolId: string | null;
    eligibleNetRevenueKes: number;
    amountKes: number;
    status: string;
    narrative: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    userId: string;
    mpesaPhoneMasked: string;
    grossAmountKes: number;
    feeKes: number;
    netPayoutKes: number;
    status: string;
    payoutMode: string;
    mpesaReceipt: string | null;
    resultDesc: string | null;
    createdAt: string;
  }>;
  campaigns: Array<{
    id: string;
    name: string;
    description: string;
    bonusCreditKes: number;
    commissionPctOverride: number | null;
    startsAt: string;
    endsAt: string;
    isActive: boolean;
  }>;
  disputes: Array<{
    id: string;
    subject: string;
    details: string;
    status: string;
    resolutionNote: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    actorLabel: string;
    action: string;
    targetType: string;
    targetId: string | null;
    createdAt: string;
  }>;
}

export const validateReferralCode = (code: string) =>
  apiJson<{
    valid: boolean;
    code: string;
    referrerLabel?: string;
    programmeEnabled: boolean;
    attributionWindowDays: number;
  }>(`/api/referrals/validate/${encodeURIComponent(code)}`, { auth: false });

export const trackReferralVisit = (code: string) =>
  apiJson<{ ok: boolean; validCode: boolean; attributionWindowDays: number }>(
    '/api/referrals/visit',
    { method: 'POST', body: { code }, auth: false }
  );

export const fetchMyReferrals = () =>
  apiJson<UserReferralDashboardData>('/api/referrals/me');

export const claimReferralCode = (input: {
  code: string;
  source?: 'link' | 'manual_code';
  capturedAtMs?: number;
  phone?: string;
}) =>
  apiJson<{ ok: boolean; locked: boolean; referralCode: string }>('/api/referrals/claim', {
    method: 'POST',
    body: input,
  });

export const fetchReferralLeaderboard = (period: 'weekly' | 'monthly' = 'monthly') =>
  apiJson<LeaderboardResponse>(`/api/referrals/leaderboard?period=${period}`);

export const updateReferralPreferences = (leaderboardOptIn: boolean) =>
  apiJson<{ leaderboardOptIn: boolean }>('/api/referrals/preferences', {
    method: 'PATCH',
    body: { leaderboardOptIn },
  });

export const fetchWithdrawalQuote = (amountKes: number) =>
  apiJson<WithdrawalQuote & { minWithdrawalKes: number; meetsMinimum: boolean; b2cConfigured: boolean }>(
    '/api/referrals/withdrawals/quote',
    { method: 'POST', body: { amountKes } }
  );

export const submitReferralWithdrawal = (input: {
  mpesaPhone: string;
  amountKes: number;
  idempotencyKey?: string;
}) =>
  apiJson<{ ok: boolean; duplicate: boolean; withdrawal: UserReferralDashboardData['withdrawals'][number]; b2cConfigured: boolean }>(
    '/api/referrals/withdrawals',
    { method: 'POST', body: input }
  );

export const fetchReferralAdminOverview = () =>
  apiJson<ReferralAdminOverviewData>('/api/admin/referrals/overview');

export const updateReferralConfig = (patch: Partial<ReferralProgrammeConfig>) =>
  apiJson<{ config: ReferralProgrammeConfig }>('/api/admin/referrals/config', {
    method: 'PATCH',
    body: patch,
  });

export const createReferralCampaign = (input: {
  name: string;
  description: string;
  bonusCreditKes: number;
  commissionPctOverride: number | null;
  startsAt: string;
  endsAt: string;
}) =>
  apiJson<{ campaign: ReferralAdminOverviewData['campaigns'][number] }>(
    '/api/admin/referrals/campaigns',
    { method: 'POST', body: input }
  );

export const performWithdrawalAdminAction = (
  id: string,
  payload: { action: 'approve_b2c' | 'mark_paid' | 'reject'; mpesaReceipt?: string; note?: string; mpesaPhone?: string }
) =>
  apiJson<{ ok: boolean; withdrawal: ReferralAdminOverviewData['withdrawals'][number] }>(
    `/api/admin/referrals/withdrawals/${encodeURIComponent(id)}/action`,
    { method: 'POST', body: payload }
  );

export const toggleReferralAccountFreeze = (userId: string, freeze: boolean, reason: string) =>
  apiJson<{ ok: boolean }>(`/api/admin/referrals/accounts/${encodeURIComponent(userId)}/freeze`, {
    method: 'POST',
    body: { freeze, reason },
  });

export const reverseCommissionAdmin = (commissionId: string, reason: string) =>
  apiJson<{ ok: boolean; status: string }>(
    `/api/admin/referrals/commissions/${encodeURIComponent(commissionId)}/reverse`,
    { method: 'POST', body: { reason } }
  );

export const resolveDisputeAdmin = (
  disputeId: string,
  status: 'resolved' | 'dismissed' | 'investigating',
  note: string
) =>
  apiJson<{ ok: boolean }>(`/api/admin/referrals/disputes/${encodeURIComponent(disputeId)}/resolve`, {
    method: 'POST',
    body: { status, note },
  });

export async function downloadReferralsCsv(kind: 'commissions' | 'withdrawals' | 'referrers'): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/referrals/export?kind=${kind}`, { headers });
  if (!res.ok) throw new Error('Could not export CSV report.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mwalimu-hub-referrals-${kind}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
