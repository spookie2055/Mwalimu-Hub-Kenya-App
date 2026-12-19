import { supabase } from './supabase';
import type {
  ChargeBreakdown,
  MonetisationInvoice,
  PricingChangeAudit,
  ServicePricingConfig,
  SmsProviderConfig,
} from './monetisation';

export interface OperatingExpenseItem {
  id: string;
  label: string;
  category: string;
  amountKes: number;
  recordedBy: string;
  recordedAt: string;
}

export interface LedgerEntryItem {
  id: string;
  txId: string;
  entryKind: string;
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

export interface FinancialControlCentreSummary {
  revenue: {
    totalPlatformFeesKes: number;
    smsRevenueKes: number;
    teacherToolsRevenueKes: number;
    marketplaceCommissionKes: number;
    tuitionCommissionKes: number;
    otherServiceRevenueKes: number;
    dailyPlatformFeesKes: number;
    weeklyPlatformFeesKes: number;
    monthlyPlatformFeesKes: number;
    annualPlatformFeesKes: number;
  };
  providerExpenses: {
    smsProviderCostKes: number;
    outstandingCreatorPayablesKes: number;
    gatewayFeesKes: number;
  };
  walletLiabilities: {
    depositsLiabilityKes: number;
    consumedDebitsKes: number;
    netOutstandingLiabilityKes: number;
    note: string;
  };
  profitability: {
    grossPlatformFeesKes: number;
    externalProviderCostsKes: number;
    gatewayFeesKes: number;
    refundsKes: number;
    operatingExpensesKes: number;
    netOperatingSurplusKes: number;
  };
  pricing: ServicePricingConfig[];
  pricingHistory: PricingChangeAudit[];
  providers: SmsProviderConfig[];
  recentInvoices: MonetisationInvoice[];
  recentLedger: LedgerEntryItem[];
  expenses: OperatingExpenseItem[];
  callbackCount: number;
}

async function getAuthHeaders(schoolId?: string | null): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session expired. Sign in again to continue.');
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (anonKey) headers['x-supabase-apikey'] = anonKey;
  if (schoolId) headers['x-school-id'] = schoolId;
  return headers;
}

async function requestJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; schoolId?: string | null } = {}
): Promise<T> {
  const headers = await getAuthHeaders(options.schoolId);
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
    throw new Error('Server returned an unexpected response.');
  }
  if (!res.ok) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status}).`);
  }
  return parsed as unknown as T;
}

export async function fetchPricingCatalogue(): Promise<{
  pricing: ServicePricingConfig[];
  activeSmsProvider: SmsProviderConfig;
}> {
  return requestJson('/api/monetisation/pricing');
}

export async function saveServicePricing(
  serviceKey: string,
  patch: Partial<ServicePricingConfig> & { reason?: string },
  isNew = false
): Promise<{ service: ServicePricingConfig; pricing: ServicePricingConfig[] }> {
  if (isNew) {
    return requestJson('/api/monetisation/pricing', {
      method: 'POST',
      body: { ...patch, serviceKey },
    });
  }
  return requestJson(`/api/monetisation/pricing/${encodeURIComponent(serviceKey)}`, {
    method: 'PUT',
    body: patch,
  });
}

export async function saveSmsProvider(
  providerKey: string,
  patch: Partial<SmsProviderConfig>
): Promise<{ provider: SmsProviderConfig; providers: SmsProviderConfig[] }> {
  return requestJson(`/api/monetisation/providers/${encodeURIComponent(providerKey)}`, {
    method: 'PUT',
    body: patch,
  });
}

export async function fetchFinancialControlCentre(): Promise<FinancialControlCentreSummary> {
  return requestJson('/api/monetisation/control-centre');
}

export async function addOperatingExpense(payload: {
  label: string;
  category: string;
  amountKes: number;
}): Promise<{ expense: OperatingExpenseItem; summary: FinancialControlCentreSummary }> {
  return requestJson('/api/monetisation/expenses', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchInvoices(options: {
  schoolId?: string | null;
  scope?: 'school' | 'all';
} = {}): Promise<{ invoices: MonetisationInvoice[] }> {
  const qs = options.scope === 'all' ? '?scope=all' : '';
  return requestJson(`/api/monetisation/invoices${qs}`, { schoolId: options.schoolId });
}

export async function fetchLedgerEntries(options: {
  schoolId?: string | null;
  scope?: 'school' | 'all';
} = {}): Promise<{ ledger: LedgerEntryItem[] }> {
  const qs = options.scope === 'all' ? '?scope=all' : '';
  return requestJson(`/api/monetisation/ledger${qs}`, { schoolId: options.schoolId });
}

export async function chargePaidService(payload: {
  serviceKey: string;
  quantity?: number;
  description?: string;
  accountType?: 'school' | 'teacher';
  idempotencyKey?: string;
  schoolId?: string | null;
  schoolName?: string;
}): Promise<{
  txId: string;
  balanceKes: number;
  breakdown?: ChargeBreakdown;
  invoice?: MonetisationInvoice | null;
  duplicatePrevented?: boolean;
}> {
  return requestJson('/api/monetisation/charge', {
    method: 'POST',
    body: payload,
    schoolId: payload.schoolId,
  });
}
