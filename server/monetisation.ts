import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_SMS_EXEMPT_CATEGORIES,
  INITIAL_PRICING_CATALOGUE,
  STANDARD_SMS_RATE_KES,
  SYSTEM_EXEMPT_CATEGORY_KEYS,
  calculateBillableSmsEconomics,
  calculateServiceChargeBreakdown,
  generateInvoiceNumber,
  maskPhoneForReport,
  resolveProviderTariffKes,
  roundMoney,
  type MonetisationInvoice,
  type PricingChangeAudit,
  type ServicePricingConfig,
  type SmsBillingCategoryKey,
  type SmsBillingRecord,
  type SmsDeliveryStatus,
  type SmsExemptCategoryConfig,
  type SmsExemptionAuditRecord,
  type SmsOrigin,
  type SmsProviderComparisonRow,
  type SmsProviderConfig,
  type SmsProviderConnectionStatus,
  type SmsProviderHealth,
  type SmsProviderTransactionRecord,
  type SmsReportsSummary,
  type SmsSystemExemptCategoryKey,
  type SystemSmsLedgerRecord,
} from '../src/lib/monetisation.ts';
import {
  getProviderMissingSecretNames,
  isProviderCredentialsConfigured,
} from './smsProviders.ts';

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
  status: 'reserved' | 'settled' | 'refunded' | 'pending_reconciliation';
  txId?: string;
  providerKey?: string;
  providerMessageId?: string | null;
  note?: string;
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
  providerTransactions: SmsProviderTransactionRecord[];
  ledger: LedgerEntryRecord[];
  invoices: MonetisationInvoice[];
  reservations: Record<string, ReservationRecord>;
  callbacks: CallbackLogRecord[];
  expenses: OperatingExpenseRecord[];
  smsExemptCategories: SmsExemptCategoryConfig[];
  smsExemptionAudit: SmsExemptionAuditRecord[];
  smsBillingRecords: SmsBillingRecord[];
  systemSmsLedger: SystemSmsLedgerRecord[];
}

function defaultProviders(): SmsProviderConfig[] {
  const nowIso = new Date().toISOString();
  return [
    {
      providerKey: 'texin',
      displayName: 'Texin',
      isActive: true,
      senderId: (process.env.TEXIN_SENDER_ID || 'Texin').trim() || 'Texin',
      defaultTariffKes: 0.29,
      networkRates: { safaricom: 0.29, airtel: 0.29, telkom: 0.29, other: 0.29 },
      volumeTiers: [],
      secretEnvPrefix: 'TEXIN_',
      supportsBalanceApi: true,
      priority: 1,
      failoverEnabled: false,
      supportedNetworks: ['safaricom', 'airtel', 'telkom'],
      apiHealth: 'unknown',
      connectionStatus: 'untested',
      lastBalanceKes: null,
      lastBalanceAt: null,
      lastTestAt: null,
      lastTestOk: null,
      lastError: null,
      liveTestPassed: false,
      productionApproved: true,
      isTestTarget: false,
      simulationModeDetected: false,
      availableSenderIds: [],
      updatedAt: nowIso,
    },
    {
      providerKey: 'africas_talking',
      displayName: "Africa's Talking",
      isActive: false,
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
      priority: 2,
      failoverEnabled: false,
      supportedNetworks: ['safaricom', 'airtel', 'telkom'],
      apiHealth: 'unknown',
      connectionStatus: 'untested',
      lastBalanceKes: null,
      lastBalanceAt: null,
      lastTestAt: null,
      lastTestOk: null,
      lastError: null,
      liveTestPassed: true,
      productionApproved: true,
      isTestTarget: false,
      simulationModeDetected: false,
      availableSenderIds: [],
      updatedAt: nowIso,
    },
    {
      providerKey: 'beep_africa',
      displayName: 'Beep Africa',
      isActive: false,
      senderId: (process.env.BEEP_SENDER_ID || '').trim(),
      defaultTariffKes: 0.35,
      networkRates: { safaricom: 0.35, airtel: 0.35, telkom: 0.35, other: 0.35 },
      volumeTiers: [],
      secretEnvPrefix: 'BEEP_',
      supportsBalanceApi: false,
      priority: 3,
      failoverEnabled: false,
      supportedNetworks: ['safaricom', 'airtel', 'telkom'],
      apiHealth: 'unknown',
      connectionStatus: 'untested',
      lastBalanceKes: null,
      lastBalanceAt: null,
      lastTestAt: null,
      lastTestOk: null,
      lastError: null,
      liveTestPassed: false,
      productionApproved: false,
      isTestTarget: false,
      simulationModeDetected: false,
      availableSenderIds: [],
      updatedAt: nowIso,
    },
  ];
}

function defaultSmsExemptCategories(): SmsExemptCategoryConfig[] {
  return DEFAULT_SMS_EXEMPT_CATEGORIES.map((c) => ({ ...c }));
}

function createInitialStore(): MonetisationStoreData {
  return {
    pricing: INITIAL_PRICING_CATALOGUE.map((p) => ({ ...p })),
    pricingHistory: [],
    providers: defaultProviders(),
    providerTransactions: [],
    ledger: [],
    invoices: [],
    reservations: {},
    callbacks: [],
    expenses: [],
    smsExemptCategories: defaultSmsExemptCategories(),
    smsExemptionAudit: [],
    smsBillingRecords: [],
    systemSmsLedger: [],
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
      ? parsed.pricing.map((p) => {
          // Upgrade unedited default sms_segment price from legacy KSh 1 to standard KSh 0.80
          if (
            p.serviceKey === 'sms_segment' &&
            !p.updatedBy &&
            (p.customerPriceKes === 1 || p.providerCostKes === 0.8)
          ) {
            const nextProviderCost = 0.29;
            return {
              ...p,
              customerPriceKes: STANDARD_SMS_RATE_KES,
              providerCostKes: nextProviderCost,
              minWalletBalanceKes: STANDARD_SMS_RATE_KES,
              platformFeeKes: roundMoney(Math.max(0, STANDARD_SMS_RATE_KES - nextProviderCost)),
              rules: {
                ...(p.rules ?? {}),
                categoryBasedExemptions: true,
                standardCustomerRateKes: STANDARD_SMS_RATE_KES,
              },
            };
          }
          return p;
        })
      : INITIAL_PRICING_CATALOGUE.map((p) => ({ ...p }));
    const defaults = defaultProviders();
    const existingProviders = Array.isArray(parsed.providers) ? parsed.providers : [];
    const mergedProviders: SmsProviderConfig[] = defaults.map((def) => {
      const existing = existingProviders.find((p) => p.providerKey === def.providerKey);
      if (!existing) return def;
      return {
        ...def,
        ...existing,
        supportedNetworks: Array.isArray(existing.supportedNetworks) && existing.supportedNetworks.length > 0
          ? existing.supportedNetworks
          : def.supportedNetworks,
        availableSenderIds: Array.isArray(existing.availableSenderIds) ? existing.availableSenderIds : [],
        productionApproved:
          existing.productionApproved !== undefined ? existing.productionApproved : def.productionApproved,
      };
    });
    for (const extra of existingProviders) {
      if (!mergedProviders.some((p) => p.providerKey === extra.providerKey)) {
        mergedProviders.push(extra);
      }
    }
    const existingCats = Array.isArray(parsed.smsExemptCategories) ? parsed.smsExemptCategories : [];
    const mergedCats = DEFAULT_SMS_EXEMPT_CATEGORIES.map((def) => {
      const match = existingCats.find((c) => c.categoryKey === def.categoryKey);
      return match ? { ...def, ...match } : { ...def };
    });
    return {
      pricing,
      pricingHistory: Array.isArray(parsed.pricingHistory) ? parsed.pricingHistory : [],
      providers: mergedProviders,
      providerTransactions: Array.isArray(parsed.providerTransactions) ? parsed.providerTransactions : [],
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      reservations: parsed.reservations && typeof parsed.reservations === 'object' ? parsed.reservations : {},
      callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      smsExemptCategories: mergedCats,
      smsExemptionAudit: Array.isArray(parsed.smsExemptionAudit) ? parsed.smsExemptionAudit : [],
      smsBillingRecords: Array.isArray(parsed.smsBillingRecords) ? parsed.smsBillingRecords : [],
      systemSmsLedger: Array.isArray(parsed.systemSmsLedger) ? parsed.systemSmsLedger : [],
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
  const approvedActive = store.providers.find((p) => p.isActive && p.productionApproved);
  const active = approvedActive ?? store.providers.find((p) => p.isActive) ?? store.providers[0] ?? defaultProviders()[0];
  return decorateProviderSecretStatus(active);
}

export function listSmsProvidersSanitized(): SmsProviderConfig[] {
  return loadMonetisationStore()
    .providers.slice()
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
    .map(decorateProviderSecretStatus);
}

export function getSmsProviderByKey(providerKey: string): SmsProviderConfig | null {
  const match = loadMonetisationStore().providers.find((p) => p.providerKey === providerKey);
  return match ? decorateProviderSecretStatus(match) : null;
}

function decorateProviderSecretStatus(provider: SmsProviderConfig): SmsProviderConfig {
  // Never return secrets or API keys — only booleans and missing variable names.
  const configured = isProviderCredentialsConfigured(provider);
  const missingSecretNames = getProviderMissingSecretNames(provider);
  return {
    ...provider,
    credentialsConfigured: configured,
    missingSecretNames,
    connectionStatus:
      !configured
        ? 'missing_secret'
        : provider.connectionStatus ?? 'untested',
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

  // Providers remain independently configurable for cheapest-eligible routing.
  // Production activation for Texin requires explicit approval after live test passes.
  if (cleanKey === 'texin' && params.patch.isActive === true && !existing?.productionApproved) {
    throw new Error(
      'Texin must pass a controlled live SMS test and receive explicit production approval before activation.'
    );
  }
  if (cleanKey === 'beep_africa' && params.patch.isActive === true && !existing?.productionApproved) {
    throw new Error('Beep Africa remains disabled until separately configured and verified.');
  }

  const next: SmsProviderConfig = {
    providerKey: cleanKey,
    displayName: String(params.patch.displayName ?? existing?.displayName ?? cleanKey).trim().slice(0, 60),
    isActive: params.patch.isActive !== undefined ? Boolean(params.patch.isActive) : existing?.isActive ?? false,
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
    priority:
      params.patch.priority !== undefined
        ? Math.max(1, Math.min(99, Math.round(Number(params.patch.priority) || 1)))
        : existing?.priority ?? 10,
    failoverEnabled:
      params.patch.failoverEnabled !== undefined
        ? Boolean(params.patch.failoverEnabled)
        : existing?.failoverEnabled ?? false,
    supportedNetworks:
      Array.isArray(params.patch.supportedNetworks) && params.patch.supportedNetworks.length > 0
        ? params.patch.supportedNetworks.filter(
            (n): n is 'safaricom' | 'airtel' | 'telkom' =>
              n === 'safaricom' || n === 'airtel' || n === 'telkom'
          )
        : existing?.supportedNetworks ?? ['safaricom', 'airtel', 'telkom'],
    apiHealth: existing?.apiHealth ?? 'unknown',
    connectionStatus: existing?.connectionStatus ?? 'untested',
    lastBalanceKes: existing?.lastBalanceKes ?? null,
    lastBalanceAt: existing?.lastBalanceAt ?? null,
    lastTestAt: existing?.lastTestAt ?? null,
    lastTestOk: existing?.lastTestOk ?? null,
    lastError: existing?.lastError ?? null,
    liveTestPassed: existing?.liveTestPassed ?? false,
    liveTestPassedAt: existing?.liveTestPassedAt ?? null,
    liveTestMessageId: existing?.liveTestMessageId ?? null,
    productionApproved: existing?.productionApproved ?? (cleanKey === 'africas_talking'),
    isTestTarget: existing?.isTestTarget ?? (cleanKey === 'texin'),
    simulationModeDetected: existing?.simulationModeDetected ?? false,
    availableSenderIds: existing?.availableSenderIds ?? [],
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

export function updateSmsProviderHealth(params: {
  providerKey: string;
  apiHealth?: SmsProviderHealth;
  connectionStatus?: SmsProviderConnectionStatus;
  lastBalanceKes?: number | null;
  lastTestOk?: boolean;
  lastError?: string | null;
  liveTestPassed?: boolean;
  liveTestMessageId?: string | null;
  simulationModeDetected?: boolean;
  availableSenderIds?: string[];
  senderId?: string;
}): SmsProviderConfig {
  const store = loadMonetisationStore();
  const idx = store.providers.findIndex((p) => p.providerKey === params.providerKey);
  if (idx < 0) throw new Error(`SMS provider "${params.providerKey}" not found.`);
  const existing = store.providers[idx];
  const nowIso = new Date().toISOString();

  const updated: SmsProviderConfig = {
    ...existing,
    ...(params.apiHealth !== undefined ? { apiHealth: params.apiHealth } : {}),
    ...(params.connectionStatus !== undefined ? { connectionStatus: params.connectionStatus } : {}),
    ...(params.lastBalanceKes !== undefined
      ? { lastBalanceKes: params.lastBalanceKes, lastBalanceAt: nowIso }
      : {}),
    ...(params.lastTestOk !== undefined ? { lastTestOk: params.lastTestOk, lastTestAt: nowIso } : {}),
    ...(params.lastError !== undefined ? { lastError: params.lastError } : {}),
    ...(params.liveTestPassed === true
      ? {
          liveTestPassed: true,
          liveTestPassedAt: nowIso,
          ...(params.liveTestMessageId ? { liveTestMessageId: params.liveTestMessageId } : {}),
        }
      : {}),
    ...(params.simulationModeDetected !== undefined
      ? { simulationModeDetected: params.simulationModeDetected }
      : {}),
    ...(params.availableSenderIds !== undefined
      ? { availableSenderIds: params.availableSenderIds }
      : {}),
    ...(params.senderId ? { senderId: params.senderId.slice(0, 20) } : {}),
    updatedAt: nowIso,
  };

  store.providers[idx] = updated;
  saveMonetisationStore(store);
  return decorateProviderSecretStatus(updated);
}

export function approveSmsProviderForProduction(params: {
  providerKey: string;
  actorName: string;
  enableImmediately?: boolean;
}): SmsProviderConfig {
  const store = loadMonetisationStore();
  const idx = store.providers.findIndex((p) => p.providerKey === params.providerKey);
  if (idx < 0) throw new Error(`SMS provider "${params.providerKey}" not found.`);
  const existing = store.providers[idx];
  if (!existing.liveTestPassed) {
    throw new Error(
      `${existing.displayName} must pass a real (non-simulated) controlled live SMS test before production approval.`
    );
  }
  if (existing.simulationModeDetected) {
    throw new Error(
      `${existing.displayName} is reporting simulation mode. Disable simulation mode and re-run a live SMS test before approval.`
    );
  }
  const nowIso = new Date().toISOString();
  const updated: SmsProviderConfig = {
    ...existing,
    productionApproved: true,
    isActive: params.enableImmediately !== false,
    failoverEnabled: true,
    updatedByName: params.actorName,
    updatedAt: nowIso,
  };
  store.providers[idx] = updated;
  saveMonetisationStore(store);
  return decorateProviderSecretStatus(updated);
}

export function recordSmsProviderTransaction(
  entry: Omit<SmsProviderTransactionRecord, 'id' | 'createdAt'>
): SmsProviderTransactionRecord {
  const store = loadMonetisationStore();
  const record: SmsProviderTransactionRecord = {
    ...entry,
    id: `smsp_${crypto.randomUUID()}`,
    summary: String(entry.summary || '').slice(0, 260),
    createdAt: new Date().toISOString(),
  };
  store.providerTransactions.unshift(record);
  if (store.providerTransactions.length > 2000) {
    store.providerTransactions = store.providerTransactions.slice(0, 2000);
  }
  saveMonetisationStore(store);
  return record;
}

export function createSmsReservation(params: {
  idempotencyKey: string;
  schoolId: string;
  userId: string;
  reservedKes: number;
  providerKey?: string;
}): ReservationRecord {
  const store = loadMonetisationStore();
  const nowIso = new Date().toISOString();
  const rec: ReservationRecord = {
    idempotencyKey: params.idempotencyKey,
    schoolId: params.schoolId,
    userId: params.userId,
    accountType: 'school',
    serviceKey: 'sms_segment',
    reservedKes: roundMoney(Math.max(0, params.reservedKes)),
    status: 'reserved',
    providerKey: params.providerKey,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.reservations[params.idempotencyKey] = rec;
  saveMonetisationStore(store);
  return rec;
}

export function updateSmsReservationStatus(params: {
  idempotencyKey: string;
  status: ReservationRecord['status'];
  txId?: string;
  providerMessageId?: string | null;
  note?: string;
}): void {
  const store = loadMonetisationStore();
  const existing = store.reservations[params.idempotencyKey];
  if (!existing) return;
  store.reservations[params.idempotencyKey] = {
    ...existing,
    status: params.status,
    ...(params.txId ? { txId: params.txId } : {}),
    ...(params.providerMessageId !== undefined ? { providerMessageId: params.providerMessageId } : {}),
    ...(params.note ? { note: params.note.slice(0, 200) } : {}),
    updatedAt: new Date().toISOString(),
  };
  saveMonetisationStore(store);
}

export function updateSmsRecordDeliveryStatus(params: {
  providerKey: string;
  providerMessageId: string;
  deliveryStatus: SmsDeliveryStatus;
  unitsUsed?: number | null;
  costKes?: number | null;
  simulationMode?: boolean;
}): { updatedBillingCount: number; updatedSystemCount: number } {
  const store = loadMonetisationStore();
  const nowIso = new Date().toISOString();
  let updatedBillingCount = 0;
  let updatedSystemCount = 0;

  for (const r of store.smsBillingRecords) {
    if (r.providerKey === params.providerKey && r.providerMessageId === params.providerMessageId) {
      r.deliveryStatus = params.deliveryStatus;
      if (params.unitsUsed !== undefined && params.unitsUsed !== null) {
        r.unitsReportedByProvider = params.unitsUsed;
      }
      if (params.costKes !== undefined && params.costKes !== null && !r.isExempt) {
        r.providerExpenditureKes = roundMoney(Math.max(0, params.costKes));
        r.grossPlatformRevenueKes = roundMoney(Math.max(0, r.customerChargedKes - r.providerExpenditureKes));
        r.platformFeeKes = r.grossPlatformRevenueKes;
      }
      if (params.simulationMode !== undefined) r.simulationMode = params.simulationMode;
      r.updatedAt = nowIso;
      updatedBillingCount += 1;
    }
  }

  for (const s of store.systemSmsLedger) {
    if (s.providerKey === params.providerKey && s.providerMessageId === params.providerMessageId) {
      s.deliveryStatus = params.deliveryStatus;
      if (params.deliveryStatus === 'delivered' || params.deliveryStatus === 'submitted') {
        s.status = 'sent';
      } else if (params.deliveryStatus === 'failed') {
        s.status = 'failed';
      } else if (params.deliveryStatus === 'simulation') {
        s.status = 'simulation';
      }
      if (params.costKes !== undefined && params.costKes !== null) {
        s.providerCostKes = roundMoney(Math.max(0, params.costKes));
      }
      if (params.simulationMode !== undefined) s.simulationMode = params.simulationMode;
      updatedSystemCount += 1;
    }
  }

  if (updatedBillingCount > 0 || updatedSystemCount > 0) {
    saveMonetisationStore(store);
  }
  return { updatedBillingCount, updatedSystemCount };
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
  providerKey?: string;
  refundedKes?: number;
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
      ? (params.providerKey
          ? store.providers.find((p) => p.providerKey === params.providerKey)
          : undefined) ??
        store.providers.find((p) => p.isActive && p.productionApproved) ??
        store.providers.find((p) => p.isActive) ??
        store.providers[0]
      : null;
  const effectiveTariff =
    typeof params.providerTariffOverrideKes === 'number'
      ? params.providerTariffOverrideKes
      : provider
        ? resolveProviderTariffKes(provider, params.quantity)
        : undefined;

  const breakdown = calculateServiceChargeBreakdown(config, params.quantity, effectiveTariff);
  const nowIso = new Date().toISOString();

  if (params.refundedKes && params.refundedKes > 0) {
    store.ledger.unshift({
      id: `ld_${crypto.randomUUID()}`,
      txId: params.txId,
      entryKind: 'refund_reversal',
      accountType: params.accountType,
      schoolId: params.schoolId,
      userId: params.userId,
      serviceKey: config.serviceKey,
      amountKes: roundMoney(params.refundedKes),
      signedDirection: 'credit',
      narrative: `Excess reservation released/refunded: ${params.description}`,
      externalProviderCostKes: 0,
      platformFeesKes: 0,
      creatorPayableKes: 0,
      createdAt: nowIso,
    });
  }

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
    smsBilling: buildSmsBillingReports(store),
  };
}

// -----------------------------------------------------------------------------
// Category-Based SMS Billing Exemptions, Rate Limits & Separate Reports
// -----------------------------------------------------------------------------

const systemSmsRecipientHits = new Map<string, number[]>();
const systemSmsGlobalHits = new Map<string, number[]>();

export function resetSystemSmsRateLimitsForTests(): void {
  systemSmsRecipientHits.clear();
  systemSmsGlobalHits.clear();
}

export function listSmsExemptCategories(): SmsExemptCategoryConfig[] {
  return loadMonetisationStore().smsExemptCategories;
}

export function getSmsExemptCategory(
  categoryKey: string
): SmsExemptCategoryConfig | null {
  return (
    loadMonetisationStore().smsExemptCategories.find((c) => c.categoryKey === categoryKey) ?? null
  );
}

/**
 * Trusted server-side billing category resolver.
 * NEVER trusts client-submitted flags (e.g. `isExempt`, `skipBilling`, `free`).
 * Only internally originated system/admin calls matching an actively exempt category qualify.
 */
export function resolveTrustedSmsCategory(params: {
  origin: SmsOrigin;
  requestedCategory?: string;
  categories?: SmsExemptCategoryConfig[];
}): {
  category: SmsBillingCategoryKey;
  categoryLabel: string;
  isExempt: boolean;
} {
  if (params.origin === 'user_request') {
    return {
      category: 'bulk_school_sms',
      categoryLabel: 'Bulk School SMS',
      isExempt: false,
    };
  }

  const key = String(params.requestedCategory || '').trim().toLowerCase();
  if (!SYSTEM_EXEMPT_CATEGORY_KEYS.has(key)) {
    return {
      category: 'custom_notification',
      categoryLabel: 'Custom Notification SMS',
      isExempt: false,
    };
  }

  const list = params.categories ?? loadMonetisationStore().smsExemptCategories;
  const cfg = list.find((c) => c.categoryKey === key);
  if (!cfg) {
    return {
      category: 'custom_notification',
      categoryLabel: 'Custom Notification SMS',
      isExempt: false,
    };
  }

  return {
    category: cfg.categoryKey,
    categoryLabel: cfg.label,
    isExempt: Boolean(cfg.isExempt),
  };
}

/**
 * Abuse prevention and rate limiting for platform-funded exempt system SMS.
 */
export function checkSystemSmsRateLimit(params: {
  categoryKey: SmsSystemExemptCategoryKey;
  recipient: string;
  nowMs?: number;
}): { allowed: boolean; reason?: string; retryAfterSeconds?: number } {
  const cfg = getSmsExemptCategory(params.categoryKey);
  if (!cfg) {
    return { allowed: false, reason: 'Unknown system SMS category.' };
  }
  const now = params.nowMs ?? Date.now();
  const min15Ago = now - 15 * 60_000;
  const hourAgo = now - 60 * 60_000;

  const recipientKey = `${params.categoryKey}:${String(params.recipient || '').trim().toLowerCase()}`;
  const recHits = (systemSmsRecipientHits.get(recipientKey) ?? []).filter((t) => t > hourAgo);
  const rec15Min = recHits.filter((t) => t > min15Ago);

  if (rec15Min.length >= Math.max(1, cfg.maxPerRecipientPer15Min)) {
    return {
      allowed: false,
      reason: `Rate limit reached for ${cfg.label} (max ${cfg.maxPerRecipientPer15Min} per 15 minutes per recipient).`,
      retryAfterSeconds: Math.max(1, Math.ceil((rec15Min[0] + 15 * 60_000 - now) / 1000)),
    };
  }

  if (recHits.length >= Math.max(1, cfg.maxPerRecipientPerHour)) {
    return {
      allowed: false,
      reason: `Hourly limit reached for ${cfg.label} (max ${cfg.maxPerRecipientPerHour} per hour per recipient).`,
      retryAfterSeconds: Math.max(1, Math.ceil((recHits[0] + 60 * 60_000 - now) / 1000)),
    };
  }

  const globalHits = (systemSmsGlobalHits.get(params.categoryKey) ?? []).filter((t) => t > hourAgo);
  if (globalHits.length >= Math.max(1, cfg.maxGlobalPerHour)) {
    return {
      allowed: false,
      reason: `Global hourly abuse guard reached for ${cfg.label}.`,
      retryAfterSeconds: Math.max(1, Math.ceil((globalHits[0] + 60 * 60_000 - now) / 1000)),
    };
  }

  recHits.push(now);
  globalHits.push(now);
  systemSmsRecipientHits.set(recipientKey, recHits);
  systemSmsGlobalHits.set(params.categoryKey, globalHits);
  return { allowed: true };
}

export function recordBillableSmsEvent(params: {
  txId: string;
  reference: string;
  idempotencyKey?: string;
  providerMessageId?: string | null;
  schoolId: string | null;
  schoolName?: string | null;
  userId: string | null;
  recipientSummary: string;
  recipientCount: number;
  failedCount: number;
  providerKey: string;
  providerName: string;
  segments: number;
  unitsReportedByProvider?: number | null;
  customerUnitRateKes: number;
  providerUnitTariffKes: number;
  actualProviderCostKes?: number | null;
  reservedKes?: number;
  refundedKes?: number;
  deliveryStatus?: SmsDeliveryStatus;
  simulationMode?: boolean;
  acceptanceUncertain?: boolean;
  errorClass?: string;
  failureReason?: string;
}): SmsBillingRecord {
  const store = loadMonetisationStore();
  const effectiveSegments =
    typeof params.unitsReportedByProvider === 'number' && params.unitsReportedByProvider > 0
      ? Math.round(params.unitsReportedByProvider)
      : params.segments;
  const econ = calculateBillableSmsEconomics({
    segments: effectiveSegments,
    customerUnitRateKes: params.customerUnitRateKes,
    providerUnitTariffKes: params.providerUnitTariffKes,
  });
  const providerExpenditureKes =
    typeof params.actualProviderCostKes === 'number' && Number.isFinite(params.actualProviderCostKes)
      ? roundMoney(Math.max(0, params.actualProviderCostKes))
      : econ.providerExpenditureKes;
  const grossPlatformRevenueKes = params.simulationMode
    ? 0
    : roundMoney(Math.max(0, econ.customerChargedKes - providerExpenditureKes));
  const refundedKes = roundMoney(Math.max(0, params.refundedKes ?? 0));
  const nowIso = new Date().toISOString();
  const billingStatus: SmsBillingRecord['billingStatus'] = params.simulationMode
    ? 'simulation'
    : params.acceptanceUncertain
    ? 'pending_reconciliation'
    : refundedKes > 0 && params.recipientCount === 0
    ? 'refunded'
    : 'billable';

  const record: SmsBillingRecord = {
    id: `smsr_${crypto.randomUUID()}`,
    txId: params.txId,
    reference: params.reference,
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    ...(params.providerMessageId !== undefined ? { providerMessageId: params.providerMessageId } : {}),
    category: 'bulk_school_sms',
    categoryLabel: 'Bulk School SMS',
    isExempt: false,
    origin: 'user_request',
    billingStatus,
    deliveryStatus:
      params.deliveryStatus ??
      (params.simulationMode
        ? 'simulation'
        : params.acceptanceUncertain
        ? 'pending_reconciliation'
        : 'submitted'),
    simulationMode: Boolean(params.simulationMode),
    acceptanceUncertain: Boolean(params.acceptanceUncertain),
    ...(params.errorClass ? { errorClass: params.errorClass } : {}),
    schoolId: params.schoolId,
    ...(params.schoolName ? { schoolName: params.schoolName } : {}),
    userId: params.userId,
    recipient: params.recipientSummary,
    recipientCount: Math.max(0, params.recipientCount),
    failedCount: Math.max(0, params.failedCount),
    providerKey: params.providerKey,
    providerName: params.providerName,
    segments: econ.segments,
    ...(params.unitsReportedByProvider !== undefined
      ? { unitsReportedByProvider: params.unitsReportedByProvider }
      : {}),
    unitCustomerRateKes: params.simulationMode ? 0 : econ.unitCustomerRateKes,
    customerChargedKes: params.simulationMode ? 0 : econ.customerChargedKes,
    ...(params.reservedKes !== undefined ? { reservedKes: roundMoney(params.reservedKes) } : {}),
    providerUnitTariffKes: econ.providerUnitTariffKes,
    providerExpenditureKes: params.simulationMode ? 0 : providerExpenditureKes,
    grossPlatformRevenueKes,
    platformFeeKes: grossPlatformRevenueKes,
    refundedKes,
    ...(params.failureReason ? { failureReason: params.failureReason.slice(0, 200) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.smsBillingRecords.unshift(record);
  if (store.smsBillingRecords.length > 5000) {
    store.smsBillingRecords = store.smsBillingRecords.slice(0, 5000);
  }
  saveMonetisationStore(store);
  return record;
}

export function recordFailedSmsEvent(params: {
  txId: string;
  reference: string;
  idempotencyKey?: string;
  providerMessageId?: string | null;
  origin: SmsOrigin;
  category?: SmsBillingCategoryKey;
  schoolId: string | null;
  schoolName?: string | null;
  userId: string | null;
  recipientSummary: string;
  recipientCount: number;
  providerKey: string;
  providerName: string;
  segments: number;
  reservedKes?: number;
  refundedKes?: number;
  acceptanceUncertain?: boolean;
  deliveryStatus?: SmsDeliveryStatus;
  errorClass?: string;
  failureReason: string;
}): SmsBillingRecord {
  const store = loadMonetisationStore();
  const resolved = resolveTrustedSmsCategory({
    origin: params.origin,
    requestedCategory: params.category,
    categories: store.smsExemptCategories,
  });
  const refundedKes = roundMoney(Math.max(0, params.refundedKes ?? 0));
  const nowIso = new Date().toISOString();
  const billingStatus: SmsBillingRecord['billingStatus'] = params.acceptanceUncertain
    ? 'pending_reconciliation'
    : refundedKes > 0
    ? 'refunded'
    : 'failed';

  const record: SmsBillingRecord = {
    id: `smsr_${crypto.randomUUID()}`,
    txId: params.txId,
    reference: params.reference,
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    ...(params.providerMessageId !== undefined ? { providerMessageId: params.providerMessageId } : {}),
    category: resolved.category,
    categoryLabel: resolved.categoryLabel,
    isExempt: resolved.isExempt,
    origin: params.origin,
    billingStatus,
    deliveryStatus:
      params.deliveryStatus ??
      (params.acceptanceUncertain ? 'pending_reconciliation' : refundedKes > 0 ? 'refunded' : 'failed'),
    acceptanceUncertain: Boolean(params.acceptanceUncertain),
    ...(params.errorClass ? { errorClass: params.errorClass } : {}),
    schoolId: params.schoolId,
    ...(params.schoolName ? { schoolName: params.schoolName } : {}),
    userId: params.userId,
    recipient: params.recipientSummary,
    recipientCount: 0,
    failedCount: params.acceptanceUncertain ? 0 : Math.max(1, params.recipientCount),
    providerKey: params.providerKey,
    providerName: params.providerName,
    segments: Math.max(0, params.segments),
    unitCustomerRateKes: 0,
    customerChargedKes: 0,
    ...(params.reservedKes !== undefined ? { reservedKes: roundMoney(params.reservedKes) } : {}),
    providerUnitTariffKes: 0,
    providerExpenditureKes: 0,
    grossPlatformRevenueKes: 0,
    platformFeeKes: 0,
    refundedKes,
    failureReason: params.failureReason.slice(0, 200),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.smsBillingRecords.unshift(record);
  if (store.smsBillingRecords.length > 5000) {
    store.smsBillingRecords = store.smsBillingRecords.slice(0, 5000);
  }
  saveMonetisationStore(store);
  return record;
}

/**
 * Records an exempt system SMS in the SEPARATE platform-funded system SMS ledger.
 * Never deducts from school or teacher wallets and never collects platform fees.
 */
export function recordExemptSystemSmsEvent(params: {
  txId: string;
  reference: string;
  providerMessageId?: string | null;
  category: SmsSystemExemptCategoryKey;
  recipient: string;
  providerKey: string;
  providerName: string;
  segments: number;
  providerUnitTariffKes: number;
  actualProviderCostKes?: number | null;
  status?: 'sent' | 'failed' | 'pending_reconciliation' | 'simulation';
  deliveryStatus?: SmsDeliveryStatus;
  simulationMode?: boolean;
  failureReason?: string;
}): {
  ledgerRecord: SystemSmsLedgerRecord;
  billingRecord: SmsBillingRecord;
} {
  const store = loadMonetisationStore();
  const catCfg = store.smsExemptCategories.find((c) => c.categoryKey === params.category);
  const categoryLabel = catCfg?.label ?? params.category;
  const safeSegments = Math.max(0, Math.floor(Number.isFinite(params.segments) ? params.segments : 0));
  const safeTariff = roundMoney(Math.max(0, Number(params.providerUnitTariffKes) || 0));
  const status = params.simulationMode ? 'simulation' : params.status ?? 'sent';
  const providerCostKes =
    status === 'sent'
      ? typeof params.actualProviderCostKes === 'number' && Number.isFinite(params.actualProviderCostKes)
        ? roundMoney(Math.max(0, params.actualProviderCostKes))
        : roundMoney(safeSegments * safeTariff)
      : 0;
  const maskedRecipient = maskPhoneForReport(params.recipient);
  const nowIso = new Date().toISOString();
  const deliveryStatus: SmsDeliveryStatus =
    params.deliveryStatus ??
    (status === 'simulation'
      ? 'simulation'
      : status === 'pending_reconciliation'
      ? 'pending_reconciliation'
      : status === 'failed'
      ? 'failed'
      : 'submitted');

  const ledgerRecord: SystemSmsLedgerRecord = {
    id: `sys_sms_${crypto.randomUUID()}`,
    txId: params.txId,
    reference: params.reference,
    ...(params.providerMessageId !== undefined ? { providerMessageId: params.providerMessageId } : {}),
    category: params.category,
    categoryLabel,
    recipient: maskedRecipient,
    providerKey: params.providerKey,
    providerName: params.providerName,
    segments: safeSegments,
    providerUnitTariffKes: safeTariff,
    providerCostKes,
    fundingSource: 'platform_funded',
    status,
    deliveryStatus,
    simulationMode: Boolean(params.simulationMode),
    ...(params.failureReason ? { failureReason: params.failureReason.slice(0, 200) } : {}),
    createdAt: nowIso,
  };

  const billingRecord: SmsBillingRecord = {
    id: `smsr_${crypto.randomUUID()}`,
    txId: params.txId,
    reference: params.reference,
    ...(params.providerMessageId !== undefined ? { providerMessageId: params.providerMessageId } : {}),
    category: params.category,
    categoryLabel,
    isExempt: true,
    origin: 'system_internal',
    billingStatus:
      status === 'simulation'
        ? 'simulation'
        : status === 'pending_reconciliation'
        ? 'pending_reconciliation'
        : status === 'sent'
        ? 'exempt_system'
        : 'failed',
    deliveryStatus,
    simulationMode: Boolean(params.simulationMode),
    acceptanceUncertain: status === 'pending_reconciliation',
    schoolId: null,
    userId: null,
    recipient: maskedRecipient,
    recipientCount: status === 'sent' ? 1 : 0,
    failedCount: status === 'failed' ? 1 : 0,
    providerKey: params.providerKey,
    providerName: params.providerName,
    segments: safeSegments,
    unitCustomerRateKes: 0,
    customerChargedKes: 0,
    providerUnitTariffKes: safeTariff,
    providerExpenditureKes: providerCostKes,
    grossPlatformRevenueKes: 0,
    platformFeeKes: 0,
    refundedKes: 0,
    ...(params.failureReason ? { failureReason: params.failureReason.slice(0, 200) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.systemSmsLedger.unshift(ledgerRecord);
  store.smsBillingRecords.unshift(billingRecord);
  if (store.systemSmsLedger.length > 5000) {
    store.systemSmsLedger = store.systemSmsLedger.slice(0, 5000);
  }
  if (store.smsBillingRecords.length > 5000) {
    store.smsBillingRecords = store.smsBillingRecords.slice(0, 5000);
  }
  saveMonetisationStore(store);
  return { ledgerRecord, billingRecord };
}

export function updateSmsExemptCategory(params: {
  categoryKey: string;
  patch: Partial<
    Pick<
      SmsExemptCategoryConfig,
      'isExempt' | 'maxPerRecipientPer15Min' | 'maxPerRecipientPerHour' | 'maxGlobalPerHour' | 'description'
    >
  >;
  actorId: string;
  actorName: string;
  reason: string;
}): {
  category: SmsExemptCategoryConfig;
  audit: SmsExemptionAuditRecord;
} {
  const cleanKey = params.categoryKey.trim().toLowerCase();
  if (!SYSTEM_EXEMPT_CATEGORY_KEYS.has(cleanKey)) {
    throw new Error(`Invalid SMS exemption category "${params.categoryKey}".`);
  }
  const cleanReason = params.reason.trim().slice(0, 200);
  if (!cleanReason) {
    throw new Error('An audit reason is required when changing SMS billing exemptions.');
  }

  const store = loadMonetisationStore();
  const idx = store.smsExemptCategories.findIndex((c) => c.categoryKey === cleanKey);
  if (idx < 0) {
    throw new Error(`Category "${cleanKey}" not found.`);
  }
  const existing = store.smsExemptCategories[idx];
  const nowIso = new Date().toISOString();

  const next: SmsExemptCategoryConfig = {
    ...existing,
    isExempt:
      params.patch.isExempt !== undefined ? Boolean(params.patch.isExempt) : existing.isExempt,
    maxPerRecipientPer15Min:
      params.patch.maxPerRecipientPer15Min !== undefined
        ? Math.min(200, Math.max(1, Math.round(Number(params.patch.maxPerRecipientPer15Min) || 1)))
        : existing.maxPerRecipientPer15Min,
    maxPerRecipientPerHour:
      params.patch.maxPerRecipientPerHour !== undefined
        ? Math.min(500, Math.max(1, Math.round(Number(params.patch.maxPerRecipientPerHour) || 1)))
        : existing.maxPerRecipientPerHour,
    maxGlobalPerHour:
      params.patch.maxGlobalPerHour !== undefined
        ? Math.min(50_000, Math.max(1, Math.round(Number(params.patch.maxGlobalPerHour) || 1)))
        : existing.maxGlobalPerHour,
    description:
      params.patch.description !== undefined
        ? String(params.patch.description).trim().slice(0, 240)
        : existing.description,
    updatedBy: params.actorId,
    updatedByName: params.actorName,
    updatedAt: nowIso,
  };

  store.smsExemptCategories[idx] = next;

  const audit: SmsExemptionAuditRecord = {
    id: `smsa_${crypto.randomUUID()}`,
    categoryKey: next.categoryKey,
    previousValues: {
      isExempt: existing.isExempt,
      maxPerRecipientPer15Min: existing.maxPerRecipientPer15Min,
      maxPerRecipientPerHour: existing.maxPerRecipientPerHour,
      maxGlobalPerHour: existing.maxGlobalPerHour,
    },
    newValues: {
      isExempt: next.isExempt,
      maxPerRecipientPer15Min: next.maxPerRecipientPer15Min,
      maxPerRecipientPerHour: next.maxPerRecipientPerHour,
      maxGlobalPerHour: next.maxGlobalPerHour,
    },
    changedBy: params.actorId,
    changedByName: params.actorName,
    changeReason: cleanReason,
    changedAt: nowIso,
  };

  store.smsExemptionAudit.unshift(audit);
  if (store.smsExemptionAudit.length > 500) {
    store.smsExemptionAudit = store.smsExemptionAudit.slice(0, 500);
  }

  saveMonetisationStore(store);
  return { category: next, audit };
}

export interface SmsReportFilters {
  from?: string;
  to?: string;
  schoolId?: string;
  providerKey?: string;
}

export function buildSmsBillingReports(
  existingStore?: MonetisationStoreData,
  filters?: SmsReportFilters
): SmsReportsSummary {
  const store = existingStore ?? loadMonetisationStore();
  const smsPricing = store.pricing.find((p) => p.serviceKey === 'sms_segment');
  const standardCustomerRateKes = smsPricing
    ? roundMoney(Math.max(0, smsPricing.customerPriceKes))
    : STANDARD_SMS_RATE_KES;

  const fromMs = filters?.from ? Date.parse(filters.from) : NaN;
  const toMs = filters?.to ? Date.parse(filters.to) : NaN;
  const toEndMs = Number.isFinite(toMs)
    ? filters?.to && filters.to.length <= 10
      ? toMs + 86_400_000 - 1
      : toMs
    : NaN;
  const schoolFilter = filters?.schoolId?.trim().toLowerCase() || '';
  const providerFilter = filters?.providerKey?.trim().toLowerCase() || '';

  const matchesDate = (iso: string): boolean => {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return true;
    if (Number.isFinite(fromMs) && ts < fromMs) return false;
    if (Number.isFinite(toEndMs) && ts > toEndMs) return false;
    return true;
  };

  const filteredBilling = store.smsBillingRecords.filter((r) => {
    if (!matchesDate(r.createdAt)) return false;
    if (schoolFilter && (r.schoolId || '').toLowerCase() !== schoolFilter) return false;
    if (providerFilter && r.providerKey.toLowerCase() !== providerFilter) return false;
    return true;
  });

  const filteredSystemLedger = store.systemSmsLedger.filter((s) => {
    if (!matchesDate(s.createdAt)) return false;
    if (schoolFilter) return false; // System SMS is platform-funded, not school-scoped
    if (providerFilter && s.providerKey.toLowerCase() !== providerFilter) return false;
    return true;
  });

  const filteredProviderTxns = store.providerTransactions.filter((t) => {
    if (!matchesDate(t.createdAt)) return false;
    if (providerFilter && t.providerKey.toLowerCase() !== providerFilter) return false;
    return true;
  });

  const billableRecords = filteredBilling.filter(
    (r) => !r.isExempt && r.billingStatus === 'billable' && !r.simulationMode
  );
  const simulationCount = filteredBilling.filter(
    (r) => r.billingStatus === 'simulation' || r.simulationMode
  ).length;
  const failedAndRefundedRecords = filteredBilling.filter(
    (r) =>
      r.billingStatus === 'failed' ||
      r.billingStatus === 'refunded' ||
      r.billingStatus === 'pending_reconciliation' ||
      r.refundedKes > 0 ||
      r.failedCount > 0
  );

  let billableSegments = 0;
  let billableChargedKes = 0;
  let billableProviderCostKes = 0;
  let grossPlatformRevenueKes = 0;
  let totalAcceptedRecipients = 0;

  const providerMap = new Map<
    string,
    {
      providerKey: string;
      providerName: string;
      billableSegments: number;
      exemptSegments: number;
      billableCostKes: number;
      exemptCostKes: number;
      totalCostKes: number;
      acceptedCount: number;
      failedCount: number;
      pendingCount: number;
    }
  >();

  const ensureProvider = (providerKey: string, providerName: string) => {
    const key = providerKey || 'unknown';
    let entry = providerMap.get(key);
    if (!entry) {
      entry = {
        providerKey: key,
        providerName: providerName || key,
        billableSegments: 0,
        exemptSegments: 0,
        billableCostKes: 0,
        exemptCostKes: 0,
        totalCostKes: 0,
        acceptedCount: 0,
        failedCount: 0,
        pendingCount: 0,
      };
      providerMap.set(key, entry);
    }
    return entry;
  };

  for (const r of billableRecords) {
    billableSegments += r.segments;
    billableChargedKes += r.customerChargedKes;
    billableProviderCostKes += r.providerExpenditureKes;
    grossPlatformRevenueKes += r.grossPlatformRevenueKes;
    totalAcceptedRecipients += Math.max(0, r.recipientCount);
    const p = ensureProvider(r.providerKey, r.providerName);
    p.billableSegments += r.segments;
    p.billableCostKes = roundMoney(p.billableCostKes + r.providerExpenditureKes);
    p.totalCostKes = roundMoney(p.billableCostKes + p.exemptCostKes);
    p.acceptedCount += Math.max(0, r.recipientCount);
  }

  let exemptMessageCount = 0;
  let exemptSegments = 0;
  let exemptProviderCostKes = 0;
  const exemptByCat = new Map<
    string,
    { categoryKey: string; label: string; messageCount: number; segments: number; providerCostKes: number }
  >();
  for (const cat of store.smsExemptCategories) {
    exemptByCat.set(cat.categoryKey, {
      categoryKey: cat.categoryKey,
      label: cat.label,
      messageCount: 0,
      segments: 0,
      providerCostKes: 0,
    });
  }

  for (const sys of filteredSystemLedger) {
    if (sys.status === 'simulation' || sys.simulationMode) continue;
    if (sys.status === 'pending_reconciliation') {
      const p = ensureProvider(sys.providerKey, sys.providerName);
      p.pendingCount += 1;
      continue;
    }
    if (sys.status !== 'sent') continue;
    exemptMessageCount += 1;
    exemptSegments += sys.segments;
    exemptProviderCostKes += sys.providerCostKes;
    totalAcceptedRecipients += 1;
    const existing = exemptByCat.get(sys.category) ?? {
      categoryKey: sys.category,
      label: sys.categoryLabel,
      messageCount: 0,
      segments: 0,
      providerCostKes: 0,
    };
    existing.messageCount += 1;
    existing.segments += sys.segments;
    existing.providerCostKes = roundMoney(existing.providerCostKes + sys.providerCostKes);
    exemptByCat.set(sys.category, existing);

    const p = ensureProvider(sys.providerKey, sys.providerName);
    p.exemptSegments += sys.segments;
    p.exemptCostKes = roundMoney(p.exemptCostKes + sys.providerCostKes);
    p.totalCostKes = roundMoney(p.billableCostKes + p.exemptCostKes);
    p.acceptedCount += 1;
  }

  let failedCount = 0;
  let failedSegments = 0;
  let pendingCount = 0;
  let refundedCount = 0;
  let totalRefundedKes = 0;
  for (const r of failedAndRefundedRecords) {
    if (r.billingStatus === 'pending_reconciliation') {
      pendingCount += 1;
      const p = ensureProvider(r.providerKey, r.providerName);
      p.pendingCount += 1;
    }
    if (r.billingStatus === 'failed' || r.failedCount > 0) {
      failedCount += Math.max(0, r.failedCount);
      if (r.billingStatus === 'failed') failedSegments += r.segments;
      const p = ensureProvider(r.providerKey, r.providerName);
      p.failedCount += Math.max(0, r.failedCount);
    }
    if (r.refundedKes > 0 || r.billingStatus === 'refunded') {
      refundedCount += 1;
      totalRefundedKes += r.refundedKes;
    }
  }

  const totalAttempts = totalAcceptedRecipients + failedCount;
  const deliverySuccessRatePct =
    totalAttempts > 0 ? roundMoney((totalAcceptedRecipients / totalAttempts) * 100) : 0;

  const decoratedProviders = store.providers
    .slice()
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
    .map(decorateProviderSecretStatus);

  const providerComparison: SmsProviderComparisonRow[] = decoratedProviders.map((prov) => {
    const stats = providerMap.get(prov.providerKey);
    const accepted = stats?.acceptedCount ?? 0;
    const failed = stats?.failedCount ?? 0;
    const attempts = accepted + failed;
    return {
      providerKey: prov.providerKey,
      displayName: prov.displayName,
      isActive: prov.isActive,
      productionApproved: Boolean(prov.productionApproved),
      isTestTarget: Boolean(prov.isTestTarget),
      credentialsConfigured: Boolean(prov.credentialsConfigured),
      priority: prov.priority ?? 99,
      failoverEnabled: Boolean(prov.failoverEnabled),
      apiHealth: prov.apiHealth ?? 'unknown',
      connectionStatus: prov.connectionStatus ?? 'untested',
      defaultTariffKes: prov.defaultTariffKes,
      platformMarginAtStandardRateKes: roundMoney(
        Math.max(0, standardCustomerRateKes - prov.defaultTariffKes)
      ),
      lastBalanceKes: prov.lastBalanceKes ?? null,
      liveTestPassed: Boolean(prov.liveTestPassed),
      simulationModeDetected: Boolean(prov.simulationModeDetected),
      billableSegments: stats?.billableSegments ?? 0,
      exemptSegments: stats?.exemptSegments ?? 0,
      totalProviderCostKes: stats?.totalCostKes ?? 0,
      failedCount: failed,
      pendingCount: stats?.pendingCount ?? 0,
      deliverySuccessRatePct: attempts > 0 ? roundMoney((accepted / attempts) * 100) : 0,
    };
  });

  return {
    standardCustomerRateKes,
    metrics: {
      totalSmsSent: totalAcceptedRecipients,
      billableUnits: billableSegments,
      exemptSystemUnits: exemptSegments,
      totalCustomerCollectionsKes: roundMoney(billableChargedKes),
      platformFeesEarnedKes: roundMoney(grossPlatformRevenueKes),
      providerCostsKes: roundMoney(billableProviderCostKes + exemptProviderCostKes),
      platformFundedSystemSmsExpenditureKes: roundMoney(exemptProviderCostKes),
      failedMessages: failedCount,
      pendingMessages: pendingCount,
      simulationMessages: simulationCount,
      deliverySuccessRatePct,
    },
    providerComparison,
    providerTransactions: filteredProviderTxns.slice(0, 120),
    billableSms: {
      messageCount: billableRecords.length,
      totalSegments: billableSegments,
      customerChargedKes: roundMoney(billableChargedKes),
      providerExpenditureKes: roundMoney(billableProviderCostKes),
      grossPlatformRevenueKes: roundMoney(grossPlatformRevenueKes),
      records: billableRecords.slice(0, 200),
    },
    exemptSystemSms: {
      messageCount: exemptMessageCount,
      totalSegments: exemptSegments,
      customerChargedKes: 0,
      platformFeesCollectedKes: 0,
      platformFundedProviderCostKes: roundMoney(exemptProviderCostKes),
      byCategory: Array.from(exemptByCat.values()),
      records: filteredSystemLedger.slice(0, 200),
    },
    providerExpenditure: {
      billableProviderCostKes: roundMoney(billableProviderCostKes),
      exemptSystemProviderCostKes: roundMoney(exemptProviderCostKes),
      totalProviderCostKes: roundMoney(billableProviderCostKes + exemptProviderCostKes),
      byProvider: Array.from(providerMap.values()).map((p) => ({
        providerKey: p.providerKey,
        providerName: p.providerName,
        billableSegments: p.billableSegments,
        exemptSegments: p.exemptSegments,
        billableCostKes: p.billableCostKes,
        exemptCostKes: p.exemptCostKes,
        totalCostKes: p.totalCostKes,
      })),
    },
    platformRevenue: {
      grossCustomerChargesKes: roundMoney(billableChargedKes),
      billableProviderCostKes: roundMoney(billableProviderCostKes),
      grossPlatformRevenueKes: roundMoney(grossPlatformRevenueKes),
      exemptSmsRevenueKes: 0,
      note: 'Gross platform revenue reflects billable customer charges minus actual billable provider cost before other applicable costs and taxes. Exempt system SMS is platform-funded and never generates revenue or customer charges.',
    },
    failedAndRefunded: {
      failedCount,
      failedSegments,
      pendingCount,
      refundedCount,
      totalRefundedKes: roundMoney(totalRefundedKes),
      records: failedAndRefundedRecords.slice(0, 200),
    },
    exemptCategories: store.smsExemptCategories,
    exemptionAudit: store.smsExemptionAudit.slice(0, 100),
  };
}
