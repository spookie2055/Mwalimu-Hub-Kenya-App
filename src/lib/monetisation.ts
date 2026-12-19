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
  updatedByName?: string;
  updatedAt: string;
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

export const INITIAL_PRICING_CATALOGUE: ServicePricingConfig[] = [
  {
    serviceKey: 'sms_segment',
    label: 'SMS Messaging',
    category: 'sms',
    chargingUnit: 'per SMS segment',
    customerPriceKes: 1,
    providerCostKes: 0.8,
    platformFeeKes: 0.2,
    commissionPct: 0,
    creatorSharePct: 0,
    taxPct: 0,
    promoPriceKes: null,
    promoActive: false,
    minWalletBalanceKes: 1,
    walletType: 'school',
    isActive: true,
    isFreeForever: false,
    isPlatformOwned: true,
    billingCycle: null,
    description: 'Prepaid bulk SMS billed per segment with automatic external provider cost accounting.',
    rules: { refundUnusedReserved: true, reserveBeforeSend: true },
    updatedAt: '2026-12-19T00:00:00.000Z',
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
