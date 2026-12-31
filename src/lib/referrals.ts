export const REFERRAL_CANONICAL_ORIGIN = 'https://mwalimuhubtool.online';

export type ReferralEventType =
  | 'USER_REGISTERED'
  | 'USER_VERIFIED'
  | 'FIRST_MEANINGFUL_ACTIVITY'
  | 'FIRST_QUALIFYING_PURCHASE'
  | 'SCHOOL_VERIFIED'
  | 'SCHOOL_ACTIVATED'
  | 'REFERRAL_REWARD_ISSUED'
  | 'REFERRAL_COMMISSION_APPROVED'
  | 'REFERRAL_COMMISSION_REVERSED'
  | 'WITHDRAWAL_REQUESTED'
  | 'WITHDRAWAL_APPROVED'
  | 'WITHDRAWAL_COMPLETED'
  | 'WITHDRAWAL_FAILED';

export type ReferralTierId = 'starter' | 'contributor' | 'champion' | 'elite';

export interface ReferralTierInfo {
  id: ReferralTierId;
  label: string;
  minQualifiedReferrals: number;
  badgeColor: string;
  description: string;
}

export const REFERRAL_TIERS: readonly ReferralTierInfo[] = [
  {
    id: 'starter',
    label: 'Starter',
    minQualifiedReferrals: 1,
    badgeColor: '#0038c7',
    description: 'First verified referral on Mwalimu Hub',
  },
  {
    id: 'contributor',
    label: 'Contributor',
    minQualifiedReferrals: 10,
    badgeColor: '#0b6e47',
    description: '10+ educators or schools brought on board',
  },
  {
    id: 'champion',
    label: 'Champion',
    minQualifiedReferrals: 30,
    badgeColor: '#b77900',
    description: '30+ verified referrals across Kenya',
  },
  {
    id: 'elite',
    label: 'Elite Ambassador',
    minQualifiedReferrals: 100,
    badgeColor: '#0d1b5e',
    description: '100+ verified Mwalimu Hub referrals',
  },
] as const;

export interface ReferralProgrammeConfig {
  programmeEnabled: boolean;
  teacherRegistrationCreditKes: number;
  teacherFirstActivityCreditKes: number;
  teacherFirstPurchaseCreditKes: number;
  teacherFirstPurchaseCommissionPct: number;
  schoolActivationBonusKes: number;
  schoolFirstPurchaseCommissionPct: number;
  attributionWindowDays: number;
  settlementHoldDays: number;
  minWithdrawalKes: number;
  maxDailyVisitsPerIp: number;
  maxReferralsPerDay: number;
  autoApproveWithdrawals: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export const DEFAULT_REFERRAL_CONFIG: ReferralProgrammeConfig = {
  programmeEnabled: true,
  teacherRegistrationCreditKes: 10,
  teacherFirstActivityCreditKes: 10,
  teacher_first_purchase_credit_unused: undefined as never,
  teacherFirstPurchaseCreditKes: 30,
  teacherFirstPurchaseCommissionPct: 10,
  schoolActivationBonusKes: 300,
  schoolFirstPurchaseCommissionPct: 10,
  attributionWindowDays: 30,
  settlementHoldDays: 7,
  minWithdrawalKes: 500,
  maxDailyVisitsPerIp: 60,
  maxReferralsPerDay: 25,
  autoApproveWithdrawals: false,
  updatedAt: new Date(0).toISOString(),
  updatedBy: null,
} as ReferralProgrammeConfig;

// Clean out unused property immediately in exported factory
delete (DEFAULT_REFERRAL_CONFIG as unknown as Record<string, unknown>)
  .teacher_first_purchase_credit_unused;

export interface EligibleRevenueInput {
  grossPurchaseKes: number;
  smsProviderCostKes?: number;
  thirdPartyCostKes?: number;
  taxCollectedKes?: number;
  passThroughAmountKes?: number;
  refundedAmountKes?: number;
}

export interface EligibleRevenueBreakdown {
  grossPurchaseKes: number;
  excludedProviderCostKes: number;
  excludedThirdPartyCostKes: number;
  excludedTaxKes: number;
  excludedPassThroughKes: number;
  excludedRefundsKes: number;
  eligibleNetRevenueKes: number;
}

export interface WithdrawalQuote {
  grossAmountKes: number;
  mpesaFeeKes: number;
  netPayoutKes: number;
  channel: 'mpesa';
}

export function roundKes(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatKesReferral(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `KSh ${safe.toLocaleString('en-KE', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Calculates strictly the eligible net platform revenue on which
 * referral commissions may be paid (excludes SMS/provider charges,
 * third-party costs, taxes collected for authorities, pass-through
 * amounts, and refunded portions).
 */
export function calculateEligibleNetRevenue(
  input: EligibleRevenueInput
): EligibleRevenueBreakdown {
  const gross = Math.max(0, roundKes(Number(input.grossPurchaseKes || 0)));
  const smsProvider = Math.max(0, roundKes(Number(input.smsProviderCostKes || 0)));
  const thirdParty = Math.max(0, roundKes(Number(input.thirdPartyCostKes || 0)));
  const tax = Math.max(0, roundKes(Number(input.taxCollectedKes || 0)));
  const passThrough = Math.max(0, roundKes(Number(input.passThroughAmountKes || 0)));
  const refunds = Math.max(0, roundKes(Number(input.refundedAmountKes || 0)));

  const totalExcluded = smsProvider + thirdParty + tax + passThrough + refunds;
  const eligible = Math.max(0, roundKes(gross - totalExcluded));

  return {
    grossPurchaseKes: gross,
    excludedProviderCostKes: smsProvider,
    excludedThirdPartyCostKes: thirdParty,
    excludedTaxKes: tax,
    excludedPassThroughKes: passThrough,
    excludedRefundsKes: refunds,
    eligibleNetRevenueKes: eligible,
  };
}

/**
 * Safaricom M-Pesa B2C indicative payout fee bands (KES).
 * Always shown clearly to the user before confirming withdrawal.
 */
export function calculateMpesaWithdrawalQuote(grossAmountKes: number): WithdrawalQuote {
  const gross = Math.max(0, roundKes(Number(grossAmountKes || 0)));
  let fee = 0;
  if (gross <= 0) fee = 0;
  else if (gross <= 100) fee = 0;
  else if (gross <= 500) fee = 7;
  else if (gross <= 1000) fee = 13;
  else if (gross <= 1500) fee = 23;
  else if (gross <= 2500) fee = 33;
  else if (gross <= 3500) fee = 53;
  else if (gross <= 5000) fee = 57;
  else if (gross <= 7500) fee = 78;
  else if (gross <= 10000) fee = 90;
  else if (gross <= 15000) fee = 100;
  else if (gross <= 20000) fee = 105;
  else fee = 108;

  const net = Math.max(0, roundKes(gross - fee));
  return {
    grossAmountKes: gross,
    mpesaFeeKes: fee,
    netPayoutKes: net,
    channel: 'mpesa',
  };
}

export function normalizeReferralCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 14);
}

export function isValidReferralCodeFormat(code: string): boolean {
  return /^[A-Z0-9]{6,14}$/.test(code);
}

export function buildReferralUrl(code: string, origin = REFERRAL_CANONICAL_ORIGIN): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/ref/${encodeURIComponent(normalizeReferralCode(code))}`;
}

export function buildShareMessage(code: string, origin = REFERRAL_CANONICAL_ORIGIN): string {
  const url = buildReferralUrl(code, origin);
  return `Join me on Mwalimu Hub — a practical Kenyan workspace for teachers and schools covering CBC lesson plans, schemes of work, exams, reports, and class management. Sign up with my referral link: ${url}`;
}

export function buildWhatsAppShareUrl(code: string, origin = REFERRAL_CANONICAL_ORIGIN): string {
  return `https://wa.me/?text=${encodeURIComponent(buildShareMessage(code, origin))}`;
}

export function buildSmsShareUrl(code: string, origin = REFERRAL_CANONICAL_ORIGIN): string {
  return `sms:?&body=${encodeURIComponent(buildShareMessage(code, origin))}`;
}

export function maskPersonName(fullName: string): string {
  const clean = (fullName || '').trim();
  if (!clean) return 'Educator';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    const p = parts[0];
    return p.length <= 2 ? `${p[0]}*` : `${p[0]}${'*'.repeat(Math.min(4, p.length - 1))}`;
  }
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? '';
  return `${first} ${lastInitial}.`;
}

export function maskSchoolLabel(schoolName: string): string {
  const clean = (schoolName || '').trim();
  if (!clean) return 'Partner School';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return `${words[0].slice(0, 3)}*** School`;
  }
  return `${words[0]} ${words[1][0]?.toUpperCase() ?? ''}***`;
}

export function maskPhoneNumber(phone: string): string {
  const digits = (phone || '').replace(/\D+/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
}

export function normalizeKenyanMpesaPhone(raw: string): string {
  const digits = (raw || '').replace(/\D+/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return `254${digits}`;
  }
  return '';
}

export function computeReferralTier(qualifiedCount: number): {
  current: ReferralTierInfo | null;
  next: ReferralTierInfo | null;
  progressPct: number;
} {
  let current: ReferralTierInfo | null = null;
  for (const tier of REFERRAL_TIERS) {
    if (qualifiedCount >= tier.minQualifiedReferrals) current = tier;
  }
  const next = REFERRAL_TIERS.find((t) => t.minQualifiedReferrals > qualifiedCount) ?? null;
  if (!next) {
    return { current, next: null, progressPct: 100 };
  }
  const floor = current?.minQualifiedReferrals ?? 0;
  const span = Math.max(1, next.minQualifiedReferrals - floor);
  const pct = Math.min(100, Math.max(0, Math.round(((qualifiedCount - floor) / span) * 100)));
  return { current, next, progressPct: pct };
}
