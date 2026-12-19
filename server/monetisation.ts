import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  INITIAL_PRICING_CATALOGUE,
  calculateServiceChargeBreakdown,
  generateInvoiceNumber,
  resolveProviderTariffKes,
  roundMoney,
  type MonetisationInvoice,
  type PricingChangeAudit,
  type ServicePricingConfig,
  type SmsProviderConfig,
} from '../src/lib/monetisation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_FILE = path.join(DATA_DIR, 'monetisation_store.json');

export interface LedgerEntryRecord {
  id: string;
  txId: string;
  entryKind:
    | 'wallet_liability_credit'
    | 'wallet_liability_debit'
    | 'platform_fee_revenue'
    | 'provider_expense_payable'
    | 'creator_payable'
    | 'refund_reversal'
    | 'gateway_fee';
  accountType: 'school' | 'teacher' | 'platform';
  schoolId: string | null;
  userId: string | null;
  serviceKey: string;
  amountKes: number;
  signedDirection: 'credit' | 'debit';
  narrative: string;
  externalProviderCostKes: number;
  platformFeesKes: number;
  creatorPayableKes: number;
  createdAt: string;
}

export interface ReservationRecord {
  idempotencyKey: string;
  schoolId: string;
  userId: string;
  accountType: 'school' | 'teacher';
  serviceKey: string;
  reservedKes: number;
  status: 'reserved' | 'settled' | 'refunded';
  txId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallbackLogRecord {
  gateway: 'mpesa_daraja' | 'paystack';
  externalReference: string;
  eventType: string;
  amountKes: number;
  gatewayFeeKes: number;
  processedAt: string;
}

export interface OperatingExpenseRecord {
  id: string;
  label: string;
  category: string;
  amountKes: number;
  recordedBy: string;
  recordedAt: string;
}

interface MonetisationStoreData {
  pricing: ServicePricingConfig[];
  pricingHistory: PricingChangeAudit[];
  providers: SmsProviderConfig[];
  ledger: LedgerEntryRecord[];
  invoices: MonetisationInvoice[];
  reservations: Record<string, ReservationRecord>;
  callbacks: CallbackLogRecord[];
  expenses: OperatingExpenseRecord[];
}

function defaultProviders(): SmsProviderConfig[] {
  return [
    {
      providerKey: 'africas_talking',
      displayName: "Africa's Talking",
      isActive: true,
      senderId: (process.env.AT_SENDER_ID || process.env.AFRICASTALKING_SENDER_ID || '').trim(),
      defaultTariffKes: Number.isFinite(Number(process.env.AT_TARIFF_KES))
        ? Math.max(0, Number(process.env.AT_TARIFF_KES))
        : 0.8,
      networkRates: { safaricom: 0.8, airtel: 0.8, telkom: 0.8, other: 0.85 },
      volumeTiers: [
        { minSegments: 10_000, tariffKes: 0.72 },
        { minSegments: 50_000, tariffKes: 0.65 },
      ],
      secretEnvPrefix: 'AT_',
      supportsBalanceApi: true,
      updatedAt: new Date().toISOString(),
    },
  ];
}

function createInitialStore(): MonetisationStoreData {
  return {
    pricing: INITIAL_PRICING_CATALOGUE.map((p) => ({ ...p })),
    pricingHistory: [],
    providers: defaultProviders(),
    ledger: [],
    invoices: [],
    reservations: {},
    callbacks: [],
    expenses: [],
  };
}

let inFlightLocks = new Set<string>();

export async function withWalletLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  if (inFlightLocks.has(lockKey)) {
    throw new Error('Another wallet transaction is currently processing. Please wait a moment and try again.');
  }
  inFlightLocks.add(lockKey);
  try {
    return await fn();
  } finally {
    inFlightLocks.delete(lockKey);
  }
}

export function loadMonetisationStore(): MonetisationStoreData {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      const fresh = createInitialStore();
      saveMonetisationStore(fresh);
      return fresh;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    if (!raw.trim()) return createInitialStore();
    const parsed = JSON.parse(raw) as Partial<MonetisationStoreData>;
    const pricing = Array.isArray(parsed.pricing) && parsed.pricing.length > 0
      ? parsed.pricing
      : INITIAL_PRICING_CATALOGUE.map((p) => ({ ...p }));
    const providers = Array.isArray(parsed.providers) && parsed.providers.length > 0
      ? parsed.providers
      : defaultProviders();
    return {
      pricing,
      pricingHistory: Array.isArray(parsed.pricingHistory) ? parsed.pricingHistory : [],
      providers,
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      reservations: parsed.reservations && typeof parsed.reservations === 'object' ? parsed.reservations : {},
      callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
    };
  } catch {
    return createInitialStore();
  }
}

export function saveMonetisationStore(store: MonetisationStoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_FILE);
}

export function getPricingCatalogue(): ServicePricingConfig[] {
  return loadMonetisationStore().pricing;
}

export function getServicePricing(serviceKey: string): ServicePricingConfig | null {
  const store = loadMonetisationStore();
  return store.pricing.find((p) => p.serviceKey === serviceKey) ?? null;
}

export function getActiveSmsProvider(): SmsProviderConfig {
  const store = loadMonetisationStore();
  const active = store.providers.find((p) => p.isActive) ?? store.providers[0] ?? defaultProviders()[0];
  return decorateProviderSecretStatus(active);
}

export function listSmsProvidersSanitized(): SmsProviderConfig[] {
  return loadMonetisationStore().providers.map(decorateProviderSecretStatus);
}

function decorateProviderSecretStatus(provider: SmsProviderConfig): SmsProviderConfig {
  // Never return secrets or API keys — only a boolean indicating whether env credentials are set
  const prefix = provider.secretEnvPrefix || 'AT_';
  const configured =
    provider.providerKey === 'africas_talking'
      ? Boolean(
          (process.env.AT_USERNAME || process.env.AFRICASTALKING_USERNAME) &&
            (process.env.AT_API_KEY || process.env.AFRICASTALKING_API_KEY)
        )
      : Boolean(process.env[`${prefix}API_KEY`]);
  return {
    ...provider,
    credentialsConfigured: configured,
  };
}

export function upsertPricingConfig(params: {
  serviceKey: string;
  patch: Partial<ServicePricingConfig>;
  actorId: string;
  actorName: string;
  reason?: string;
}): ServicePricingConfig {
  const store = loadMonetisationStore();
  const cleanKey = params.serviceKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 64);
  if (!cleanKey) throw new Error('Invalid service key.');

  const idx = store.pricing.findIndex((p) => p.serviceKey === cleanKey);
  const nowIso = new Date().toISOString();
  const existing = idx >= 0 ? store.pricing[idx] : null;

  const customerPriceKes = roundMoney(
    Math.max(0, Number(params.patch.customerPriceKes ?? existing?.customerPriceKes ?? 0))
  );
  const providerCostKes = roundMoney(
    Math.max(0, Number(params.patch.providerCostKes ?? existing?.providerCostKes ?? 0))
  );
  const commissionPct = Math.min(
    100,
    Math.max(0, Number(params.patch.commissionPct ?? existing?.commissionPct ?? 0))
  );
  const creatorSharePct = params.patch.creatorSharePct !== undefined
    ? Math.min(100, Math.max(0, Number(params.patch.creatorSharePct)))
    : existing?.isPlatformOwned === false || params.patch.isPlatformOwned === false
      ? roundMoney(Math.max(0, 100 - commissionPct))
      : 0;
  const isPlatformOwned =
    params.patch.isPlatformOwned !== undefined
      ? Boolean(params.patch.isPlatformOwned)
      : existing?.isPlatformOwned ?? true;
  const derivedPlatformFee = isPlatformOwned
    ? roundMoney(Math.max(0, customerPriceKes - providerCostKes))
    : roundMoney((customerPriceKes * commissionPct) / 100);

  const next: ServicePricingConfig = {
    serviceKey: cleanKey,
    label: String(params.patch.label ?? existing?.label ?? cleanKey).trim().slice(0, 80),
    category: (params.patch.category ?? existing?.category ?? 'school_service') as ServicePricingConfig['category'],
    chargingUnit: String(params.patch.chargingUnit ?? existing?.chargingUnit ?? 'per transaction').trim().slice(0, 50),
    customerPriceKes,
    providerCostKes,
    platformFeeKes:
      params.patch.platformFeeKes !== undefined
        ? roundMoney(Math.max(0, Number(params.patch.platformFeeKes)))
        : derivedPlatformFee,
    commissionPct,
    creatorSharePct,
    taxPct: Math.min(100, Math.max(0, Number(params.patch.taxPct ?? existing?.taxPct ?? 0))),
    promoPriceKes:
      params.patch.promoPriceKes === null
        ? null
        : params.patch.promoPriceKes !== undefined
          ? roundMoney(Math.max(0, Number(params.patch.promoPriceKes)))
          : existing?.promoPriceKes ?? null,
    promoActive:
      params.patch.promoActive !== undefined ? Boolean(params.patch.promoActive) : existing?.promoActive ?? false,
    minWalletBalanceKes: roundMoney(
      Math.max(0, Number(params.patch.minWalletBalanceKes ?? existing?.minWalletBalanceKes ?? 0))
    ),
    walletType: (params.patch.walletType ?? existing?.walletType ?? 'school') as ServicePricingConfig['walletType'],
    isActive: params.patch.isActive !== undefined ? Boolean(params.patch.isActive) : existing?.isActive ?? true,
    isFreeForever:
      params.patch.isFreeForever !== undefined
        ? Boolean(params.patch.isFreeForever)
        : existing?.isFreeForever ?? false,
    isPlatformOwned,
    billingCycle:
      params.patch.billingCycle === null
        ? null
        : String(params.patch.billingCycle ?? existing?.billingCycle ?? '').trim() || null,
    description: String(params.patch.description ?? existing?.description ?? '').trim().slice(0, 240),
    rules:
      params.patch.rules && typeof params.patch.rules === 'object'
        ? params.patch.rules
        : existing?.rules ?? {},
    updatedBy: params.actorId,
    updatedByName: params.actorName,
    updatedAt: nowIso,
  };

  if (idx >= 0) {
    store.pricing[idx] = next;
  } else {
    store.pricing.push(next);
  }

  store.pricingHistory.unshift({
    id: `ph_${crypto.randomUUID()}`,
    serviceKey: cleanKey,
    previousValues: existing
      ? {
          customerPriceKes: existing.customerPriceKes,
          providerCostKes: existing.providerCostKes,
          platformFeeKes: existing.platformFeeKes,
          commissionPct: existing.commissionPct,
          taxPct: existing.taxPct,
          promoPriceKes: existing.promoPriceKes,
          promoActive: existing.promoActive,
          isActive: existing.isActive,
        }
      : {},
    newValues: {
      customerPriceKes: next.customerPriceKes,
      providerCostKes: next.providerCostKes,
      platformFeeKes: next.platformFeeKes,
      commissionPct: next.commissionPct,
      taxPct: next.taxPct,
      promoPriceKes: next.promoPriceKes,
      promoActive: next.promoActive,
      isActive: next.isActive,
    },
    changedBy: params.actorId,
    changedByName: params.actorName,
    changeReason: String(params.reason ?? (existing ? 'Pricing updated' : 'Service created')).slice(0, 160),
    changedAt: nowIso,
  });

  if (store.pricingHistory.length > 500) {
    store.pricingHistory = store.pricingHistory.slice(0, 500);
  }
  saveMonetisationStore(store);
  return next;
}

export function upsertSmsProviderConfig(params: {
  providerKey: string;
  patch: Partial<SmsProviderConfig>;
  actorName: string;
}): SmsProviderConfig {
  const store = loadMonetisationStore();
  const cleanKey = params.providerKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 48);
  if (!cleanKey) throw new Error('Invalid provider key.');
  const nowIso = new Date().toISOString();
  const idx = store.providers.findIndex((p) => p.providerKey === cleanKey);
  const existing = idx >= 0 ? store.providers[idx] : null;
  const makeActive = params.patch.isActive === true;

  if (makeActive) {
    store.providers = store.providers.map((p) => ({ ...p, isActive: false }));
  }

  const next: SmsProviderConfig = {
    providerKey: cleanKey,
    displayName: String(params.patch.displayName ?? existing?.displayName ?? cleanKey).trim().slice(0, 60),
    isActive: makeActive ? true : existing?.isActive ?? false,
    senderId: String(params.patch.senderId ?? existing?.senderId ?? '').trim().slice(0, 20),
    defaultTariffKes: roundMoney(
      Math.max(0, Number(params.patch.defaultTariffKes ?? existing?.defaultTariffKes ?? 0.8))
    ),
    networkRates: {
      safaricom: roundMoney(Math.max(0, Number(params.patch.networkRates?.safaricom ?? existing?.networkRates?.safaricom ?? 0.8))),
      airtel: roundMoney(Math.max(0, Number(params.patch.networkRates?.airtel ?? existing?.networkRates?.airtel ?? 0.8))),
      telkom: roundMoney(Math.max(0, Number(params.patch.networkRates?.telkom ?? existing?.networkRates?.telkom ?? 0.8))),
      other: roundMoney(Math.max(0, Number(params.patch.networkRates?.other ?? existing?.networkRates?.other ?? 0.85))),
    },
    volumeTiers: Array.isArray(params.patch.volumeTiers)
      ? params.patch.volumeTiers
          .map((t) => ({
            minSegments: Math.max(1, Math.round(Number(t.minSegments) || 0)),
            tariffKes: roundMoney(Math.max(0, Number(t.tariffKes) || 0)),
          }))
          .filter((t) => t.minSegments > 0)
      : existing?.volumeTiers ?? [],
    secretEnvPrefix: String(params.patch.secretEnvPrefix ?? existing?.secretEnvPrefix ?? `${cleanKey.toUpperCase()}_`)
      .replace(/[^A-Z0-9_]/g, '')
      .slice(0, 24),
    supportsBalanceApi: Boolean(params.patch.supportsBalanceApi ?? existing?.supportsBalanceApi ?? false),
    updatedByName: params.actorName,
    updatedAt: nowIso,
  };

  if (idx >= 0) {
    store.providers[idx] = next;
  } else {
    store.providers.push(next);
  }
  saveMonetisationStore(store);
  return decorateProviderSecretStatus(next);
}

export function checkIdempotencyReservation(idempotencyKey: string): ReservationRecord | null {
  if (!idempotencyKey) return null;
  return loadMonetisationStore().reservations[idempotencyKey] ?? null;
}

export function recordCallbackIfNew(entry: Omit<CallbackLogRecord, 'processedAt'>): boolean {
  const store = loadMonetisationStore();
  const exists = store.callbacks.some(
    (c) =>
      c.gateway === entry.gateway &&
      c.externalReference === entry.externalReference &&
      c.eventType === entry.eventType
  );
  if (exists) return false;
  store.callbacks.unshift({
    ...entry,
    processedAt: new Date().toISOString(),
  });
  if (store.callbacks.length > 1000) store.callbacks = store.callbacks.slice(0, 1000);
  saveMonetisationStore(store);
  return true;
}

export function recordCompletedServiceCharge(params: {
  idempotencyKey: string;
  txId: string;
  accountType: 'school' | 'teacher';
  schoolId: string | null;
  schoolName: string;
  userId: string;
  customerName: string;
  serviceKey: string;
  quantity: number;
  description: string;
  paymentMethod?: string;
  providerTariffOverrideKes?: number;
}): {
  breakdown: ReturnType<typeof calculateServiceChargeBreakdown>;
  invoice: MonetisationInvoice;
} {
  const store = loadMonetisationStore();
  const config = store.pricing.find((p) => p.serviceKey === params.serviceKey);
  if (!config) {
    throw new Error(`Pricing configuration for "${params.serviceKey}" not found.`);
  }
  if (!config.isActive) {
    throw new Error(`${config.label} is currently inactive.`);
  }

  const provider =
    params.serviceKey === 'sms_segment'
      ? store.providers.find((p) => p.isActive) ?? store.providers[0]
      : null;
  const effectiveTariff =
    typeof params.providerTariffOverrideKes === 'number'
      ? params.providerTariffOverrideKes
      : provider
        ? resolveProviderTariffKes(provider, params.quantity)
        : undefined;

  const breakdown = calculateServiceChargeBreakdown(config, params.quantity, effectiveTariff);
  const nowIso = new Date().toISOString();

  // Immutable ledger entries — never merge provider expense with PLATFORM FEES
  if (breakdown.totalDeductedKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'wallet_liability_debit',
      accountType: params.accountType,
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: config.serviceKey,
      amountKes: breakdown.totalDeductedKes,
      signedDirection: 'debit',
      narrative: params.description,
      externalProviderCostKes: breakdown.externalProviderCostKes,
      platformFeesKes: breakdown.platformFeesKes,
      creatorPayableKes: breakdown.creatorPayableKes,
      createdAt: nowIso,
    });
  }
  if (breakdown.platformFeesKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'platform_fee_revenue',
      accountType: 'platform',
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: config.serviceKey,
      amountKes: breakdown.platformFeesKes,
      signedDirection: 'credit',
      narrative: `PLATFORM FEES: ${params.description}`,
      externalProviderCostKes: 0,
      platformFeesKes: breakdown.platformFeesKes,
      creatorPayableKes: 0,
      createdAt: nowIso,
    });
  }
  if (breakdown.externalProviderCostKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'provider_expense_payable',
      accountType: 'platform',
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: config.serviceKey,
      amountKes: breakdown.externalProviderCostKes,
      signedDirection: 'credit',
      narrative: `External service provider cost: ${params.description}`,
      externalProviderCostKes: breakdown.externalProviderCostKes,
      platformFeesKes: 0,
      creatorPayableKes: 0,
      createdAt: nowIso,
    });
  }
  if (breakdown.creatorPayableKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'creator_payable',
      accountType: 'platform',
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: config.serviceKey,
      amountKes: breakdown.creatorPayableKes,
      signedDirection: 'credit',
      narrative: `Creator / tutor payable (${config.creatorSharePct}%): ${config.label}`,
      externalProviderCostKes: 0,
      platformFeesKes: 0,
      creatorPayableKes: breakdown.creatorPayableKes,
      createdAt: nowIso,
    });
  }

  const invoice: MonetisationInvoice = {
    id: `inv_${crypto.randomUUID()}`,
    invoiceNumber: generateInvoiceNumber(params.txId),
    transactionId: params.txId,
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    userId: params.userId,
    customerName: params.customerName,
    accountType: params.accountType === 'school' ? 'School Wallet' : 'Teacher Wallet',
    serviceKey: config.serviceKey,
    serviceDescription: params.description,
    quantity: breakdown.quantity,
    unitPriceKes: breakdown.unitPriceKes,
    totalServiceChargeKes: breakdown.subtotalServiceChargeKes,
    externalProviderCostKes: breakdown.externalProviderCostKes,
    platformFeesKes: breakdown.platformFeesKes,
    taxKes: breakdown.taxKes,
    totalDeductedKes: breakdown.totalDeductedKes,
    paymentMethod:
      params.paymentMethod ||
      (params.accountType === 'school' ? 'School Wallet' : 'Teacher Wallet'),
    status: 'completed',
    issuedAt: nowIso,
  };
  store.invoices.unshift(invoice);

  store.reservations[params.idempotencyKey] = {
    idempotencyKey: params.idempotencyKey,
    schoolId: params.schoolId || '',
    userId: params.userId,
    accountType: params.accountType,
    serviceKey: config.serviceKey,
    reservedKes: breakdown.totalDeductedKes,
    status: 'settled',
    txId: params.txId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (store.ledger.length > 5000) store.ledger = store.ledger.slice(0, 5000);
  if (store.invoices.length > 2000) store.invoices = store.invoices.slice(0, 2000);
  saveMonetisationStore(store);
  return { breakdown, invoice };
}

export function recordWalletDepositLiability(params: {
  txId: string;
  accountType: 'school' | 'teacher';
  schoolId: string | null;
  userId: string | null;
  amountKes: number;
  gatewayFeeKes?: number;
  channel: string;
}): void {
  const store = loadMonetisationStore();
  const nowIso = new Date().toISOString();
  // Deposits are customer wallet liabilities — NEVER earned platform revenue!
  store.ledger.unshift({
    id: `ld_${crypto.randomUUID()}`,
    txId: params.txId,
    entryKind: 'wallet_liability_credit',
    accountType: params.accountType,
    schoolId: params.schoolId,
    userId: params.userId,
    serviceKey: 'wallet_deposit',
    amountKes: roundMoney(Math.max(0, params.amountKes)),
    signedDirection: 'credit',
    narrative: `Wallet deposit (${params.channel}) — customer funds liability`,
    externalProviderCostKes: 0,
    platformFeesKes: 0,
    creatorPayableKes: 0,
    createdAt: nowIso,
  });
  if (params.gatewayFeeKes && params.gatewayFeeKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'gateway_fee',
      accountType: 'platform',
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: 'payment_gateway',
      amountKes: roundMoney(params.gatewayFeeKes),
      signedDirection: 'debit',
      narrative: `Payment gateway processing cost (${params.channel})`,
      externalProviderCostKes: roundMoney(params.gatewayFeeKes),
      platformFeesKes: 0,
      creatorPayableKes: 0,
      createdAt: nowIso,
    });
  }
  saveMonetisationStore(store);
}

export function recordOperatingExpense(params: {
  label: string;
  category: string;
  amountKes: number;
  recordedBy: string;
}): OperatingExpenseRecord {
  const store = loadMonetisationStore();
  const entry: OperatingExpenseRecord = {
    id: `exp_${crypto.randomUUID()}`,
    label: params.label.trim().slice(0, 120),
    category: params.category.trim().slice(0, 60) || 'Operations',
    amountKes: roundMoney(Math.max(0, params.amountKes)),
    recordedBy: params.recordedBy,
    recordedAt: new Date().toISOString(),
  };
  store.expenses.unshift(entry);
  saveMonetisationStore(store);
  return entry;
}

export function buildFinancialControlCentreSummary() {
  const store = loadMonetisationStore();
  const now = Date.now();
  const dayMs = 86_400_000;

  let totalPlatformFeesKes = 0;
  let smsRevenueKes = 0;
  let teacherToolsRevenueKes = 0;
  let marketplaceCommissionKes = 0;
  let tuitionCommissionKes = 0;
  let otherServiceRevenueKes = 0;

  let smsProviderCostKes = 0;
  let totalCreatorPayableKes = 0;
  let totalGatewayFeesKes = 0;
  let totalRefundsKes = 0;
  let walletDepositsLiabilityKes = 0;
  let walletDebitsKes = 0;

  let dailyPlatformFeesKes = 0;
  let weeklyPlatformFeesKes = 0;
  let monthlyPlatformFeesKes = 0;
  let annualPlatformFeesKes = 0;

  const pricingByKey = new Map(store.pricing.map((p) => [p.serviceKey, p]));

  for (const entry of store.ledger) {
    const ts = Date.parse(entry.createdAt) || 0;
    const ageMs = now - ts;

    if (entry.entryKind === 'platform_fee_revenue') {
      totalPlatformFeesKes += entry.amountKes;
      if (ageMs <= dayMs) dailyPlatformFeesKes += entry.amountKes;
      if (ageMs <= dayMs * 7) weeklyPlatformFeesKes += entry.amountKes;
      if (ageMs <= dayMs * 30) monthlyPlatformFeesKes += entry.amountKes;
      if (ageMs <= dayMs * 365) annualPlatformFeesKes += entry.amountKes;

      const cfg = pricingByKey.get(entry.serviceKey);
      if (entry.serviceKey === 'sms_segment' || cfg?.category === 'sms') {
        smsRevenueKes += entry.amountKes;
      } else if (cfg?.category === 'teacher_tool') {
        teacherToolsRevenueKes += entry.amountKes;
      } else if (cfg?.category === 'marketplace') {
        marketplaceCommissionKes += entry.amountKes;
      } else if (cfg?.category === 'tuition') {
        tuitionCommissionKes += entry.amountKes;
      } else {
        otherServiceRevenueKes += entry.amountKes;
      }
    } else if (entry.entryKind === 'provider_expense_payable') {
      smsProviderCostKes += entry.amountKes;
    } else if (entry.entryKind === 'creator_payable') {
      totalCreatorPayableKes += entry.amountKes;
    } else if (entry.entryKind === 'gateway_fee') {
      totalGatewayFeesKes += entry.amountKes;
    } else if (entry.entryKind === 'refund_reversal') {
      totalRefundsKes += entry.amountKes;
    } else if (entry.entryKind === 'wallet_liability_credit') {
      walletDepositsLiabilityKes += entry.amountKes;
    } else if (entry.entryKind === 'wallet_liability_debit') {
      walletDebitsKes += entry.amountKes;
    }
  }

  const totalOperatingExpensesKes = store.expenses.reduce((sum, e) => sum + e.amountKes, 0);
  const netOperatingSurplusKes = roundMoney(
    totalPlatformFeesKes - totalGatewayFeesKes - totalRefundsKes - totalOperatingExpensesKes
  );

  return {
    revenue: {
      totalPlatformFeesKes: roundMoney(totalPlatformFeesKes),
      smsRevenueKes: roundMoney(smsRevenueKes),
      teacherToolsRevenueKes: roundMoney(teacherToolsRevenueKes),
      marketplaceCommissionKes: roundMoney(marketplaceCommissionKes),
      tuitionCommissionKes: roundMoney(tuitionCommissionKes),
      otherServiceRevenueKes: roundMoney(otherServiceRevenueKes),
      dailyPlatformFeesKes: roundMoney(dailyPlatformFeesKes),
      weeklyPlatformFeesKes: roundMoney(weeklyPlatformFeesKes),
      monthlyPlatformFeesKes: roundMoney(monthlyPlatformFeesKes),
      annualPlatformFeesKes: roundMoney(annualPlatformFeesKes),
    },
    providerExpenses: {
      smsProviderCostKes: roundMoney(smsProviderCostKes),
      outstandingCreatorPayablesKes: roundMoney(totalCreatorPayableKes),
      gatewayFeesKes: roundMoney(totalGatewayFeesKes),
    },
    walletLiabilities: {
      depositsLiabilityKes: roundMoney(walletDepositsLiabilityKes),
      consumedDebitsKes: roundMoney(walletDebitsKes),
      netOutstandingLiabilityKes: roundMoney(Math.max(0, walletDepositsLiabilityKes - walletDebitsKes)),
      note: 'Customer wallet deposits are liabilities until paid services are consumed — never counted as platform revenue.',
    },
    profitability: {
      grossPlatformFeesKes: roundMoney(totalPlatformFeesKes),
      externalProviderCostsKes: roundMoney(smsProviderCostKes),
      gatewayFeesKes: roundMoney(totalGatewayFeesKes),
      refundsKes: roundMoney(totalRefundsKes),
      operatingExpensesKes: roundMoney(totalOperatingExpensesKes),
      netOperatingSurplusKes,
    },
    pricing: store.pricing,
    pricingHistory: store.pricingHistory.slice(0, 100),
    providers: store.providers.map(decorateProviderSecretStatus),
    recentInvoices: store.invoices.slice(0, 60),
    recentLedger: store.ledger.slice(0, 100),
    expenses: store.expenses.slice(0, 60),
    callbackCount: store.callbacks.length,
  };
}
