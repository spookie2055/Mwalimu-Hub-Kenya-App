import { supabase } from './supabase';
import type {
  ChargeBreakdown,
  MonetisationInvoice,
  PricingChangeAudit,
  ServicePricingConfig,
  SmsDeliveryStatus,
  SmsExemptCategoryConfig,
  SmsExemptionAuditRecord,
  SmsProviderConfig,
  SmsReportsSummary,
  TexinLiveTestResult,
  TexinTestSequenceResult,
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
  smsBilling?: SmsReportsSummary;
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

export interface SmsReportQueryFilters {
  from?: string;
  to?: string;
  schoolId?: string;
  providerKey?: string;
}

export async function fetchSmsBillingReports(
  filters: SmsReportQueryFilters = {}
): Promise<SmsReportsSummary> {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.schoolId) params.set('schoolId', filters.schoolId);
  if (filters.providerKey) params.set('providerKey', filters.providerKey);
  const qs = params.toString();
  return requestJson(`/api/monetisation/sms-reports${qs ? `?${qs}` : ''}`);
}

export async function runTexinConnectionTest(): Promise<TexinTestSequenceResult> {
  return requestJson('/api/monetisation/providers/texin/test-connection', {
    method: 'POST',
  });
}

export async function refreshTexinBalance(): Promise<{
  ok: boolean;
  balanceKes: number | null;
  currency: string;
  message: string;
  provider?: SmsProviderConfig;
}> {
  return requestJson('/api/monetisation/providers/texin/balance', {
    method: 'POST',
  });
}

export async function runTexinLiveTest(payload: {
  confirmed: boolean;
  recipient: string;
  message?: string;
  senderId?: string;
}): Promise<TexinLiveTestResult> {
  return requestJson('/api/monetisation/providers/texin/live-test', {
    method: 'POST',
    body: payload,
  });
}

export async function runBeepConnectionTest(): Promise<TexinTestSequenceResult> {
  return requestJson('/api/monetisation/providers/beep_africa/test-connection', {
    method: 'POST',
  });
}

export async function refreshBeepBalance(): Promise<{
  ok: boolean;
  balanceKes: number | null;
  currency: string;
  message: string;
  provider?: SmsProviderConfig;
}> {
  return requestJson('/api/monetisation/providers/beep_africa/balance', {
    method: 'POST',
  });
}

export async function runBeepLiveTest(payload: {
  confirmed: boolean;
  recipient: string;
  message?: string;
  senderId?: string;
}): Promise<TexinLiveTestResult> {
  return requestJson('/api/monetisation/providers/beep_africa/live-test', {
    method: 'POST',
    body: payload,
  });
}

export async function checkSmsDeliveryStatus(
  providerKey: string,
  messageId: string
): Promise<{
  ok: boolean;
  providerKey: string;
  messageId: string;
  status: SmsDeliveryStatus | 'unknown';
  providerStatusText: string;
  unitsUsed: number | null;
  costKes: number | null;
  simulationMode: boolean;
  message: string;
}> {
  return requestJson(`/api/monetisation/providers/${encodeURIComponent(providerKey)}/check-status`, {
    method: 'POST',
    body: { messageId },
  });
}

export async function approveSmsProvider(
  providerKey: string,
  enableImmediately = true
): Promise<{ provider: SmsProviderConfig; providers: SmsProviderConfig[] }> {
  return requestJson(`/api/monetisation/providers/${encodeURIComponent(providerKey)}/approve-production`, {
    method: 'POST',
    body: { enableImmediately },
  });
}

export async function updateSmsExemptionRule(
  categoryKey: string,
  patch: Partial<
    Pick<
      SmsExemptCategoryConfig,
      'isExempt' | 'maxPerRecipientPer15Min' | 'maxPerRecipientPerHour' | 'maxGlobalPerHour' | 'description'
    >
  > & { reason: string }
): Promise<{
  category: SmsExemptCategoryConfig;
  audit: SmsExemptionAuditRecord;
  smsBilling: SmsReportsSummary;
}> {
  return requestJson(`/api/monetisation/sms-exemptions/${encodeURIComponent(categoryKey)}`, {
    method: 'PUT',
    body: patch,
  });
}
