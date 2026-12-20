// Shared Mwalimu Hub Central Monetisation Engine types, catalogue & pure calculators.
// Authoritative charging and ledger writes always happen on the server (`server/monetisation.ts`).

export type MonetisationCategory =
  | 'sms'
  | 'teacher_tool'
  | 'school_service'
  | 'marketplace'
  | 'tuition'
  | 'branding';

export type ChargingWalletType = 'school' | 'teacher' | 'either';

export interface ServicePricingConfig {
  serviceKey: string;
  label: string;
  category: MonetisationCategory;
  chargingUnit: string;
  customerPriceKes: number;
  providerCostKes: number;
  platformFeeKes: number;
  commissionPct: number;
  creatorSharePct: number;
  taxPct: number;
  promoPriceKes: number | null;
  promoActive: boolean;
  minWalletBalanceKes: number;
  walletType: ChargingWalletType;
  isActive: boolean;
  isFreeForever: boolean;
  isPlatformOwned: boolean;
  billingCycle: string | null;
  description: string;
  rules: Record<string, unknown>;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface PricingChangeAudit {
  id: string;
  serviceKey: string;
  previousValues: Partial<ServicePricingConfig>;
  newValues: Partial<ServicePricingConfig>;
  changedBy: string;
  changedByName: string;
  changeReason: string;
  changedAt: string;
}

export type SmsProviderHealth = 'healthy' | 'degraded' | 'down' | 'auth_error' | 'unknown';
export type SmsProviderConnectionStatus = 'connected' | 'disconnected' | 'error' | 'untested' | 'missing_secret';
export type SmsDeliveryStatus = 'submitted' | 'delivered' | 'failed' | 'pending_reconciliation' | 'simulation' | 'refunded';

export interface SmsProviderConfig {
  providerKey: string;
  displayName: string;
  isActive: boolean;
  senderId: string;
  defaultTariffKes: number;
  networkRates: {
    safaricom: number;
    airtel: number;
    telkom: number;
    other?: number;
  };
  volumeTiers: Array<{
    minSegments: number;
    tariffKes: number;
  }>;
  secretEnvPrefix: string;
  supportsBalanceApi: boolean;
  credentialsConfigured?: boolean;
  missingSecretNames?: string[];
  priority?: number;
  failoverEnabled?: boolean;
  supportedNetworks?: Array<'safaricom' | 'airtel' | 'telkom'>;
  apiHealth?: SmsProviderHealth;
  connectionStatus?: SmsProviderConnectionStatus;
  lastBalanceKes?: number | null;
  lastBalanceAt?: string | null;
  lastTestAt?: string | null;
  lastTestOk?: boolean | null;
  lastError?: string | null;
  liveTestPassed?: boolean;
  liveTestPassedAt?: string | null;
  liveTestMessageId?: string | null;
  productionApproved?: boolean;
  isTestTarget?: boolean;
  simulationModeDetected?: boolean;
  availableSenderIds?: string[];
  updatedByName?: string;
  updatedAt: string;
}

export interface SmsProviderTransactionRecord {
  id: string;
  providerKey: string;
  providerName: string;
  operation:
    | 'test_connection'
    | 'get_balance'
    | 'get_sender_ids'
    | 'send_sms'
    | 'send_bulk_sms'
    | 'check_status'
    | 'live_test'
    | 'topup'
    | 'check_topup_status';
  txId?: string;
  providerMessageId?: string | null;
  ok: boolean;
  simulationMode: boolean;
  acceptanceUncertain: boolean;
  unitsUsed?: number | null;
  costKes?: number | null;
  balanceAfterKes?: number | null;
  errorClass?: string;
  summary: string;
  actorName?: string;
  createdAt: string;
}

export interface TexinConnectionTestStep {
  step: string;
  label: string;
  ok: boolean;
  message: string;
  httpStatus?: number;
  data?: Record<string, unknown>;
}

export interface TexinTestSequenceResult {
  ok: boolean;
  configured: boolean;
  balanceKes: number | null;
  currency: string;
  senderIds: string[];
  defaultSenderId: string | null;
  simulationModeDetected: boolean;
  steps: TexinConnectionTestStep[];
  provider: SmsProviderConfig;
  testedAt: string;
}

export interface TexinLiveTestResult {
  ok: boolean;
  simulationMode: boolean;
  liveTestPassed: boolean;
  recipientMasked: string;
  messageId: string | null;
  unitsUsed: number | null;
  providerCostKes: number | null;
  newBalanceKes: number | null;
  deliveryStatus: string;
  billingTreatment: string;
  customerChargedKes: number;
  message: string;
  provider: SmsProviderConfig;
}

export interface ChargeBreakdown {
  serviceKey: string;
  label: string;
  chargingUnit: string;
  quantity: number;
  unitPriceKes: number;
  isPromoApplied: boolean;
  subtotalServiceChargeKes: number;
  externalProviderCostKes: number;
  platformFeesKes: number;
  creatorPayableKes: number;
  taxKes: number;
  totalDeductedKes: number;
}

export interface MonetisationInvoice {
  id: string;
  invoiceNumber: string;
  transactionId: string;
  schoolId: string | null;
  schoolName: string;
  userId: string | null;
  customerName: string;
  accountType: 'School Wallet' | 'Teacher Wallet';
  serviceKey: string;
  serviceDescription: string;
  quantity: number;
  unitPriceKes: number;
  totalServiceChargeKes: number;
  externalProviderCostKes: number;
  platformFeesKes: number;
  taxKes: number;
  totalDeductedKes: number;
  paymentMethod: string;
  status: 'completed' | 'refunded';
  issuedAt: string;
}

export const STANDARD_SMS_RATE_KES = 0.8;

export const INITIAL_PRICING_CATALOGUE: ServicePricingConfig[] = [
  {
    serviceKey: 'sms_segment',
    label: 'SMS Messaging',
    category: 'sms',
    chargingUnit: 'per SMS segment',
    customerPriceKes: STANDARD_SMS_RATE_KES,
    providerCostKes: 0.8,
    platformFeeKes: 0,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: STANDARD_SMS_RATE_KES,
    walletType: 'school',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description:
      'Prepaid bulk SMS billed at KSh 0.80 per billable segment with separate accounting for provider cost, gross platform revenue, and platform-funded exempt system SMS.',
    rules: {
      refundUnusedReserved: true,
      reserveBeforeSend: true,
      categoryBasedExemptions: true,
      standardCustomerRateKes: STANDARD_SMS_RATE_KES,
    },
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    serviceKey: 'scheme_of_work',
    label: 'Scheme of Work',
    category: 'teacher_tool',
    chargingUnit: 'per learning area',
    customerPriceKes: 20,
    providerCostKes: 0,
    platformFeeKes: 20,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 20,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description: 'Generate KICD-aligned scheme of work per learning area.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'timetable_generation',
    label: 'Timetable Generation',
    category: 'teacher_tool',
    chargingUnit: 'per term',
    customerPriceKes: 50,
    providerCostKes: 0,
    platformFeeKes: 50,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 50,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: 'term',
    description: 'Automated clash-free term timetable generation.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'lesson_plan',
    label: 'Lesson Plan',
    category: 'teacher_tool',
    chargingUnit: 'per lesson',
    customerPriceKes: 10,
    providerCostKes: 0,
    platformFeeKes: 10,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 10,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description: 'Generate CBC-aligned lesson plan per lesson.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'digital_record_of_work',
    label: 'Digital Record of Work',
    category: 'teacher_tool',
    chargingUnit: 'per document',
    customerPriceKes: 25,
    providerCostKes: 0,
    platformFeeKes: 25,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 25,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description: 'Structured digital record of work export.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'admission_number_change',
    label: 'Admission Number Change',
    category: 'school_service',
    chargingUnit: 'per session',
    customerPriceKes: 30,
    providerCostKes: 0,
    platformFeeKes: 30,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 30,
    walletType: 'school',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description: 'Audited admission number override session.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'app_branding_replacement',
    label: 'App Branding Replacement',
    category: 'branding',
    chargingUnit: 'per 6 months',
    customerPriceKes: 50,
    providerCostKes: 0,
    platformFeeKes: 50,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 50,
    walletType: 'school',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: '6 months',
    description: 'Replace default Mwalimu Hub icon and theme branding for 6 months.',
    rules: {},
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'marketplace_ebook_mentor_physics',
    label: 'Mentor Physics e-book',
    category: 'marketplace',
    chargingUnit: 'per purchase',
    customerPriceKes: 1500,
    providerCostKes: 0,
    platformFeeKes: 300,
    commissionPct: 20,
    creatorSharePct: 80,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 1500,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: false,
    billingCycle: null,
    description: 'Third-party marketplace resource (20% Platform Fees · 80% creator payout).',
    rules: { creatorName: 'Mentor Publishers' },
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'marketplace_ebook_scouts_handbook',
    label: 'Scouts Handbook',
    category: 'marketplace',
    chargingUnit: 'per purchase',
    customerPriceKes: 300,
    providerCostKes: 0,
    platformFeeKes: 60,
    commissionPct: 20,
    creatorSharePct: 80,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 300,
    walletType: 'teacher',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: false,
    billingCycle: null,
    description: 'Third-party marketplace handbook (20% Platform Fees · 80% creator payout).',
    rules: { creatorName: 'Kenya Scouts Association' },
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
  {
    serviceKey: 'tuition_session',
    label: 'Tuition Marketplace Session',
    category: 'tuition',
    chargingUnit: 'per session',
    customerPriceKes: 500,
    providerCostKes: 0,
    platformFeeKes: 75,
    commissionPct: 15,
    creatorSharePct: 85,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 500,
    walletType: 'either',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: false,
    billingCycle: null,
    description: 'Tuition booking split (15% Platform Fees · 85% tutor payout).',
    rules: { defaultTutorSharePct: 85 },
    updatedAt: '2026-12-19T00:00:00.000Z',
  },
];

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function resolveEffectiveUnitPrice(config: ServicePricingConfig): {
  unitPriceKes: number;
  isPromoApplied: boolean;
} {
  if (config.isFreeForever || !config.isActive) {
    return { unitPriceKes: 0, isPromoApplied: false };
  }
  if (
    config.promoActive &&
    typeof config.promoPriceKes === 'number' &&
    Number.isFinite(config.promoPriceKes) &&
    config.promoPriceKes >= 0
  ) {
    return { unitPriceKes: roundMoney(config.promoPriceKes), isPromoApplied: true };
  }
  return { unitPriceKes: roundMoney(Math.max(0, config.customerPriceKes)), isPromoApplied: false };
}

/**
 * Calculates the transparent component breakdown for any paid service.
 * IMPORTANT: For SMS and external services, externalProviderCostKes and platformFeesKes
 * are COMPONENTS INSIDE totalDeductedKes — NEVER extra fees stacked on top.
 */
export function calculateServiceChargeBreakdown(
  config: ServicePricingConfig,
  quantity: number,
  providerUnitTariffOverrideKes?: number
): ChargeBreakdown {
  const safeQty = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const { unitPriceKes, isPromoApplied } = resolveEffectiveUnitPrice(config);
  const subtotal = roundMoney(unitPriceKes * safeQty);

  if (subtotal <= 0 || config.isFreeForever) {
    return {
      serviceKey: config.serviceKey,
      label: config.label,
      chargingUnit: config.chargingUnit,
      quantity: safeQty,
      unitPriceKes,
      isPromoApplied,
      subtotalServiceChargeKes: 0,
      externalProviderCostKes: 0,
      platformFeesKes: 0,
      creatorPayableKes: 0,
      taxKes: 0,
      totalDeductedKes: 0,
    };
  }

  let externalProviderCostKes = 0;
  let platformFeesKes = 0;
  let creatorPayableKes = 0;

  if (!config.isPlatformOwned && (config.category === 'marketplace' || config.category === 'tuition')) {
    const commissionPct = Math.min(100, Math.max(0, Number(config.commissionPct) || (config.category === 'tuition' ? 15 : 20)));
    platformFeesKes = roundMoney((subtotal * commissionPct) / 100);
    creatorPayableKes = roundMoney(Math.max(0, subtotal - platformFeesKes));
  } else {
    const unitProvider =
      typeof providerUnitTariffOverrideKes === 'number' && Number.isFinite(providerUnitTariffOverrideKes)
        ? Math.max(0, providerUnitTariffOverrideKes)
        : Math.max(0, Number(config.providerCostKes) || 0);
    externalProviderCostKes = roundMoney(Math.min(subtotal, unitProvider * safeQty));
    platformFeesKes = roundMoney(Math.max(0, subtotal - externalProviderCostKes));
  }

  const taxPct = Math.min(100, Math.max(0, Number(config.taxPct) || 0));
  const taxKes = taxPct > 0 ? roundMoney((subtotal * taxPct) / 100) : 0;
  const totalDeductedKes = roundMoney(subtotal + taxKes);

  return {
    serviceKey: config.serviceKey,
    label: config.label,
    chargingUnit: config.chargingUnit,
    quantity: safeQty,
    unitPriceKes,
    isPromoApplied,
    subtotalServiceChargeKes: subtotal,
    externalProviderCostKes,
    platformFeesKes,
    creatorPayableKes,
    taxKes,
    totalDeductedKes,
  };
}

export function resolveProviderTariffKes(
  provider: Pick<SmsProviderConfig, 'defaultTariffKes' | 'volumeTiers'>,
  totalSegments: number
): number {
  const tiers = Array.isArray(provider.volumeTiers)
    ? [...provider.volumeTiers].sort((a, b) => b.minSegments - a.minSegments)
    : [];
  for (const tier of tiers) {
    if (totalSegments >= tier.minSegments && Number.isFinite(tier.tariffKes) && tier.tariffKes >= 0) {
      return roundMoney(tier.tariffKes);
    }
  }
  return roundMoney(Math.max(0, Number(provider.defaultTariffKes) || 0));
}

export function generateInvoiceNumber(seqOrSeed?: string): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const suffix = (seqOrSeed || Math.random().toString(36).slice(2, 8))
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(-6)
    .padStart(6, '0');
  return `MH-INV-${y}${m}-${suffix}`;
}

export function formatKesDecimal(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  const hasCents = Math.abs(num - Math.round(num)) > 0.001;
  return `KSh ${num.toLocaleString('en-KE', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function isValidKenyanOrIntlPhone(raw: unknown): boolean {
  if (typeof raw !== 'string' && typeof raw !== 'number') return false;
  const cleaned = String(raw).replace(/[\s()-]/g, '').trim();
  if (!cleaned) return false;
  if (/^0[17]\d{8}$/.test(cleaned)) return true;
  if (/^254[17]\d{8}$/.test(cleaned)) return true;
  if (/^\+254[17]\d{8}$/.test(cleaned)) return true;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return true;
  return false;
}

// -----------------------------------------------------------------------------
// Category-Based SMS Billing Exemptions & Reporting Types
// -----------------------------------------------------------------------------

export type SmsSystemExemptCategoryKey =
  | 'otp_verification'
  | 'password_reset_otp'
  | 'account_security_alert'
  | 'system_operational_notification'
  | 'internal_admin_alert'
  | 'system_verification';

export type SmsBillableCategoryKey = 'bulk_school_sms' | 'custom_notification';

export type SmsBillingCategoryKey = SmsSystemExemptCategoryKey | SmsBillableCategoryKey;

export type SmsBillingStatus =
  | 'billable'
  | 'exempt_system'
  | 'failed'
  | 'refunded'
  | 'pending_reconciliation'
  | 'simulation';

export type SmsOrigin = 'user_request' | 'system_internal' | 'admin_internal';

export interface SmsExemptCategoryConfig {
  categoryKey: SmsSystemExemptCategoryKey;
  label: string;
  description: string;
  isExempt: boolean;
  maxPerRecipientPer15Min: number;
  maxPerRecipientPerHour: number;
  maxGlobalPerHour: number;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface SmsExemptionAuditRecord {
  id: string;
  categoryKey: SmsSystemExemptCategoryKey;
  previousValues: Partial<SmsExemptCategoryConfig>;
  newValues: Partial<SmsExemptCategoryConfig>;
  changedBy: string;
  changedByName: string;
  changeReason: string;
  changedAt: string;
}

export interface SmsBillingRecord {
  id: string;
  txId: string;
  reference: string;
  idempotencyKey?: string;
  providerMessageId?: string | null;
  category: SmsBillingCategoryKey;
  categoryLabel: string;
  isExempt: boolean;
  origin: SmsOrigin;
  billingStatus: SmsBillingStatus;
  deliveryStatus?: SmsDeliveryStatus;
  simulationMode?: boolean;
  acceptanceUncertain?: boolean;
  errorClass?: string;
  schoolId: string | null;
  schoolName?: string | null;
  userId: string | null;
  recipient: string;
  recipientCount: number;
  failedCount: number;
  providerKey: string;
  providerName: string;
  segments: number;
  unitsReportedByProvider?: number | null;
  unitCustomerRateKes: number;
  customerChargedKes: number;
  reservedKes?: number;
  providerUnitTariffKes: number;
  providerExpenditureKes: number;
  grossPlatformRevenueKes: number;
  platformFeeKes: number;
  refundedKes: number;
  failureReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SystemSmsLedgerRecord {
  id: string;
  txId: string;
  reference: string;
  providerMessageId?: string | null;
  category: SmsSystemExemptCategoryKey;
  categoryLabel: string;
  recipient: string;
  providerKey: string;
  providerName: string;
  segments: number;
  providerUnitTariffKes: number;
  providerCostKes: number;
  fundingSource: 'platform_funded';
  status: 'sent' | 'failed' | 'pending_reconciliation' | 'simulation';
  deliveryStatus?: SmsDeliveryStatus;
  simulationMode?: boolean;
  failureReason?: string;
  createdAt: string;
}

export interface SmsProviderComparisonRow {
  providerKey: string;
  displayName: string;
  isActive: boolean;
  productionApproved: boolean;
  isTestTarget: boolean;
  credentialsConfigured: boolean;
  priority: number;
  failoverEnabled: boolean;
  apiHealth: SmsProviderHealth;
  connectionStatus: SmsProviderConnectionStatus;
  defaultTariffKes: number;
  platformMarginAtStandardRateKes: number;
  lastBalanceKes: number | null;
  liveTestPassed: boolean;
  simulationModeDetected: boolean;
  billableSegments: number;
  exemptSegments: number;
  totalProviderCostKes: number;
  failedCount: number;
  pendingCount: number;
  deliverySuccessRatePct: number;
}

export interface SmsDashboardMetrics {
  totalSmsSent: number;
  billableUnits: number;
  exemptSystemUnits: number;
  totalCustomerCollectionsKes: number;
  platformFeesEarnedKes: number;
  providerCostsKes: number;
  platformFundedSystemSmsExpenditureKes: number;
  failedMessages: number;
  pendingMessages: number;
  simulationMessages: number;
  deliverySuccessRatePct: number;
}

export interface SmsReportsSummary {
  standardCustomerRateKes: number;
  metrics: SmsDashboardMetrics;
  providerComparison: SmsProviderComparisonRow[];
  providerTransactions: SmsProviderTransactionRecord[];
  billableSms: {
    messageCount: number;
    totalSegments: number;
    customerChargedKes: number;
    providerExpenditureKes: number;
    grossPlatformRevenueKes: number;
    records: SmsBillingRecord[];
  };
  exemptSystemSms: {
    messageCount: number;
    totalSegments: number;
    customerChargedKes: number; // Always 0
    platformFeesCollectedKes: number; // Always 0
    platformFundedProviderCostKes: number;
    byCategory: Array<{
      categoryKey: string;
      label: string;
      messageCount: number;
      segments: number;
      providerCostKes: number;
    }>;
    records: SystemSmsLedgerRecord[];
  };
  providerExpenditure: {
    billableProviderCostKes: number;
    exemptSystemProviderCostKes: number;
    totalProviderCostKes: number;
    byProvider: Array<{
      providerKey: string;
      providerName: string;
      billableSegments: number;
      exemptSegments: number;
      billableCostKes: number;
      exemptCostKes: number;
      totalCostKes: number;
    }>;
  };
  platformRevenue: {
    grossCustomerChargesKes: number;
    billableProviderCostKes: number;
    grossPlatformRevenueKes: number;
    exemptSmsRevenueKes: number; // Always 0
    note: string;
  };
  failedAndRefunded: {
    failedCount: number;
    failedSegments: number;
    pendingCount: number;
    refundedCount: number;
    totalRefundedKes: number;
    records: SmsBillingRecord[];
  };
  exemptCategories: SmsExemptCategoryConfig[];
  exemptionAudit: SmsExemptionAuditRecord[];
}

export const DEFAULT_SMS_EXEMPT_CATEGORIES: SmsExemptCategoryConfig[] = [
  {
    categoryKey: 'otp_verification',
    label: 'OTP verification',
    description: 'One-time verification codes for account onboarding and identity checks.',
    isExempt: true,
    maxPerRecipientPer15Min: 5,
    maxPerRecipientPerHour: 10,
    maxGlobalPerHour: 500,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    categoryKey: 'password_reset_otp',
    label: 'Password reset OTP',
    description: 'One-time recovery codes sent during password reset requests.',
    isExempt: true,
    maxPerRecipientPer15Min: 4,
    maxPerRecipientPerHour: 8,
    maxGlobalPerHour: 400,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    categoryKey: 'account_security_alert',
    label: 'Account security alerts',
    description: 'Suspicious sign-in, password change, and account lock security alerts.',
    isExempt: true,
    maxPerRecipientPer15Min: 6,
    maxPerRecipientPerHour: 15,
    maxGlobalPerHour: 500,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    categoryKey: 'system_operational_notification',
    label: 'System-generated operational notifications',
    description: 'Platform-generated maintenance, outage, and essential operational notices.',
    isExempt: true,
    maxPerRecipientPer15Min: 5,
    maxPerRecipientPerHour: 12,
    maxGlobalPerHour: 1000,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    categoryKey: 'internal_admin_alert',
    label: 'Internal administrator alerts',
    description: 'Internal platform alerts routed to authorised system administrators.',
    isExempt: true,
    maxPerRecipientPer15Min: 10,
    maxPerRecipientPerHour: 30,
    maxGlobalPerHour: 500,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    categoryKey: 'system_verification',
    label: 'System verification messages',
    description: 'Automated phone ownership and gateway delivery verification checks.',
    isExempt: true,
    maxPerRecipientPer15Min: 4,
    maxPerRecipientPerHour: 8,
    maxGlobalPerHour: 300,
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
];

export const SYSTEM_EXEMPT_CATEGORY_KEYS = new Set<string>(
  DEFAULT_SMS_EXEMPT_CATEGORIES.map((c) => c.categoryKey)
);

export function maskPhoneForReport(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '—';
  if (cleaned.length <= 6) return '***';
  return `${cleaned.slice(0, Math.min(6, cleaned.length - 3))}***${cleaned.slice(-3)}`;
}

export function calculateBillableSmsEconomics(params: {
  segments: number;
  customerUnitRateKes?: number;
  providerUnitTariffKes: number;
}): {
  segments: number;
  unitCustomerRateKes: number;
  customerChargedKes: number;
  providerUnitTariffKes: number;
  providerExpenditureKes: number;
  grossPlatformRevenueKes: number;
} {
  const segments = Math.max(0, Math.floor(Number.isFinite(params.segments) ? params.segments : 0));
  const unitCustomerRateKes = roundMoney(
    Math.max(0, Number(params.customerUnitRateKes ?? STANDARD_SMS_RATE_KES))
  );
  const providerUnitTariffKes = roundMoney(Math.max(0, Number(params.providerUnitTariffKes) || 0));
  const customerChargedKes = roundMoney(segments * unitCustomerRateKes);
  const providerExpenditureKes = roundMoney(segments * providerUnitTariffKes);
  const grossPlatformRevenueKes = roundMoney(Math.max(0, customerChargedKes - providerExpenditureKes));
  return {
    segments,
    unitCustomerRateKes,
    customerChargedKes,
    providerUnitTariffKes,
    providerExpenditureKes,
    grossPlatformRevenueKes,
  };
}
