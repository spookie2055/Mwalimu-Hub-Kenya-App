export type DarajaEnvironment = 'production' | 'sandbox';

export const SAFARICOM_PRODUCTION_BASE_URL = 'https://api.safaricom.co.ke';
export const SAFARICOM_SANDBOX_BASE_URL = 'https://sandbox.safaricom.co.ke';

export const SAFARICOM_PRODUCTION_PATHS = {
  oauthToken: '/oauth/v1/generate',
  stkPush: '/mpesa/stkpush/v1/processrequest',
  stkPushQuery: '/mpesa/stkpushquery/v1/query',
  transactionStatus: '/mpesa/transactionstatus/v1/query',
  accountBalance: '/mpesa/accountbalance/v1/query',
  reversal: '/mpesa/reversal/v1/request',
  c2bRegisterV1: '/mpesa/c2b/v1/registerurl',
  c2bRegisterV2: '/mpesa/c2b/v2/registerurl',
  b2cPayment: '/mpesa/b2c/v1/paymentrequest',
  b2bPayment: '/mpesa/b2b/v1/paymentrequest',
  dynamicQr: '/mpesa/qrcode/v1/generate',
  billManagerOptIn: '/v1/billmanager-invoice/v1/billmanager-invoice/optin',
  billManagerSingleInvoice: '/v1/billmanager-invoice/v1/billmanager-invoice/single-invoicing',
  billManagerBulkInvoice: '/v1/billmanager-invoice/v1/billmanager-invoice/bulk-invoicing',
  billManagerReconciliation: '/v1/billmanager-invoice/v1/billmanager-invoice/reconciliation',
  billManagerCancelSingle: '/v1/billmanager-invoice/v1/billmanager-invoice/cancel-single-invoice',
  billManagerCancelBulk: '/v1/billmanager-invoice/v1/billmanager-invoice/cancel-bulk-invoice',
  billManagerUpdateOnboarding: '/v1/billmanager-invoice/v1/billmanager-invoice/change-optin-details',
  billManagerUpdateSingle: '/v1/billmanager-invoice/v1/billmanager-invoice/change-invoice',
  billManagerUpdateBulk: '/v1/billmanager-invoice/v1/billmanager-invoice/change-invoices',
} as const;

export interface DarajaEndpoints {
  environment: DarajaEnvironment;
  baseUrl: string;
  oauthTokenUrl: string;
  stkPushUrl: string;
  stkPushQueryUrl: string;
  transactionStatusUrl: string;
  accountBalanceUrl: string;
  reversalUrl: string;
  c2bRegisterV1Url: string;
  c2bRegisterV2Url: string;
  b2cPaymentUrl: string;
  b2bPaymentUrl: string;
  dynamicQrUrl: string;
}

export interface DarajaConfig {
  environment: DarajaEnvironment;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  partyB: string;
  transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  callbackUrl: string;
  missing: string[];
  isConfigured: boolean;
  endpoints: DarajaEndpoints;
}

function stripWrappingQuotes(raw: string): string {
  let v = raw.trim();
  if (
    (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
    (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

function readFirstEnv(
  env: Record<string, string | undefined>,
  keys: string[]
): string {
  for (const key of keys) {
    const raw = env[key];
    if (!raw) continue;
    const val = stripWrappingQuotes(raw);
    if (val) return val;
  }
  return '';
}

function normalizeUrlOverride(raw: string): string {
  if (!raw) return '';
  if (/^https:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  return '';
}

export function resolveDarajaEnvironment(
  env: Record<string, string | undefined> = process.env
): DarajaEnvironment {
  const rawEnv = readFirstEnv(env, ['MPESA_ENV', 'DARAJA_ENV', 'SAFARICOM_ENV']).toLowerCase();
  if (rawEnv === 'sandbox' || rawEnv === 'test' || rawEnv === 'dev') {
    return 'sandbox';
  }
  if (rawEnv === 'production' || rawEnv === 'prod' || rawEnv === 'live') {
    return 'production';
  }

  const baseOverride = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_BASE_URL', 'DARAJA_BASE_URL'])
  );
  if (baseOverride.includes('sandbox.safaricom.co.ke')) {
    return 'sandbox';
  }
  if (baseOverride.includes('api.safaricom.co.ke')) {
    return 'production';
  }

  const shortcode = readFirstEnv(env, [
    'MPESA_SHORTCODE',
    'DARAJA_SHORTCODE',
    'MPESA_BUSINESS_SHORTCODE',
    'MPESA_PAYBILL',
    'MPESA_TILL',
    'SAFARICOM_SHORTCODE',
  ]);
  if (shortcode === '174379') {
    return 'sandbox';
  }
  return 'production';
}

export function getDarajaBaseUrl(
  env: Record<string, string | undefined> = process.env
): string {
  const baseOverride = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_BASE_URL', 'DARAJA_BASE_URL'])
  );
  if (baseOverride) return baseOverride;

  return resolveDarajaEnvironment(env) === 'production'
    ? SAFARICOM_PRODUCTION_BASE_URL
    : SAFARICOM_SANDBOX_BASE_URL;
}

export function getDarajaEndpoints(
  env: Record<string, string | undefined> = process.env
): DarajaEndpoints {
  const environment = resolveDarajaEnvironment(env);
  const baseUrl = getDarajaBaseUrl(env);

  const oauthOverride = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_OAUTH_URL', 'DARAJA_OAUTH_URL'])
  );
  const oauthBase = oauthOverride || `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.oauthToken}`;
  const oauthTokenUrl = oauthBase.includes('grant_type=')
    ? oauthBase
    : `${oauthBase}${oauthBase.includes('?') ? '&' : '?'}grant_type=client_credentials`;

  const stkPushUrl =
    normalizeUrlOverride(readFirstEnv(env, ['MPESA_STKPUSH_URL', 'DARAJA_STKPUSH_URL'])) ||
    `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.stkPush}`;

  const stkPushQueryUrl =
    normalizeUrlOverride(readFirstEnv(env, ['MPESA_STKQUERY_URL', 'DARAJA_STKQUERY_URL'])) ||
    `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.stkPushQuery}`;

  return {
    environment,
    baseUrl,
    oauthTokenUrl,
    stkPushUrl,
    stkPushQueryUrl,
    transactionStatusUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.transactionStatus}`,
    accountBalanceUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.accountBalance}`,
    reversalUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.reversal}`,
    c2bRegisterV1Url: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.c2bRegisterV1}`,
    c2bRegisterV2Url: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.c2bRegisterV2}`,
    b2cPaymentUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.b2cPayment}`,
    b2bPaymentUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.b2bPayment}`,
    dynamicQrUrl: `${baseUrl}${SAFARICOM_PRODUCTION_PATHS.dynamicQr}`,
  };
}

export function getDarajaConfig(
  env: Record<string, string | undefined> = process.env
): DarajaConfig {
  const consumerKey = readFirstEnv(env, [
    'MPESA_CONSUMER_KEY',
    'DARAJA_CONSUMER_KEY',
    'MPESA_KEY',
    'DARAJA_KEY',
    'SAFARICOM_CONSUMER_KEY',
  ]);
  const consumerSecret = readFirstEnv(env, [
    'MPESA_CONSUMER_SECRET',
    'DARAJA_CONSUMER_SECRET',
    'MPESA_SECRET',
    'DARAJA_SECRET',
    'SAFARICOM_CONSUMER_SECRET',
  ]);
  const shortcode = readFirstEnv(env, [
    'MPESA_SHORTCODE',
    'DARAJA_SHORTCODE',
    'MPESA_BUSINESS_SHORTCODE',
    'MPESA_PAYBILL',
    'MPESA_TILL',
    'SAFARICOM_SHORTCODE',
  ]);
  const passkey = readFirstEnv(env, [
    'MPESA_PASSKEY',
    'DARAJA_PASSKEY',
    'MPESA_LIPA_NA_MPESA_PASSKEY',
    'LIPA_NA_MPESA_PASSKEY',
    'SAFARICOM_PASSKEY',
  ]);
  const partyB =
    readFirstEnv(env, [
      'MPESA_PARTY_B',
      'DARAJA_PARTY_B',
      'MPESA_TILL_NUMBER',
      'DARAJA_TILL_NUMBER',
    ]) || shortcode;
  const rawTxnType = readFirstEnv(env, ['MPESA_TRANSACTION_TYPE', 'DARAJA_TRANSACTION_TYPE']);
  const transactionType =
    rawTxnType === 'CustomerBuyGoodsOnline' || rawTxnType.toLowerCase() === 'buygoods'
      ? 'CustomerBuyGoodsOnline'
      : 'CustomerPayBillOnline';
  const callbackUrl = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_CALLBACK_URL', 'DARAJA_CALLBACK_URL'])
  );

  const missing: string[] = [];
  if (!consumerKey) missing.push('MPESA_CONSUMER_KEY');
  if (!consumerSecret) missing.push('MPESA_CONSUMER_SECRET');
  if (!shortcode) missing.push('MPESA_SHORTCODE');
  if (!passkey) missing.push('MPESA_PASSKEY');

  const endpoints = getDarajaEndpoints(env);

  return {
    environment: endpoints.environment,
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    partyB,
    transactionType,
    callbackUrl,
    missing,
    isConfigured: missing.length === 0,
    endpoints,
  };
}

export function formatDarajaTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(date.getFullYear()) +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}

export async function parseDarajaJson(res: globalThis.Response): Promise<{
  data: Record<string, unknown>;
  errorText: string;
}> {
  const text = await res.text().catch(() => '');
  let data: Record<string, unknown> = {};
  if (text.trim()) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON response (e.g. gateway HTML error)
    }
  }

  const fault =
    data.fault && typeof data.fault === 'object'
      ? (data.fault as { faultstring?: unknown })
      : null;

  const candidates = [
    data.errorMessage,
    data.ResponseDescription,
    data.CustomerMessage,
    data.ResultDesc,
    fault?.faultstring,
    data.message,
  ];
  const firstMsg = candidates.find(
    (item): item is string => typeof item === 'string' && item.trim().length > 0
  );
  const errorText =
    firstMsg?.trim() ||
    (!res.ok ? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) : '');

  return { data, errorText };
}

export interface DarajaB2cConfig {
  environment: DarajaEnvironment;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  initiatorName: string;
  securityCredential: string;
  commandId: 'BusinessPayment' | 'PromotionPayment' | 'SalaryPayment';
  resultUrl: string;
  queueTimeoutUrl: string;
  endpointUrl: string;
  missing: string[];
  isConfigured: boolean;
}

export function getDarajaB2cConfig(
  env: Record<string, string | undefined> = process.env
): DarajaB2cConfig {
  const base = getDarajaConfig(env);
  const shortcode =
    readFirstEnv(env, ['MPESA_B2C_SHORTCODE', 'DARAJA_B2C_SHORTCODE']) || base.shortcode;
  const initiatorName = readFirstEnv(env, ['MPESA_INITIATOR_NAME', 'DARAJA_INITIATOR_NAME']);
  const securityCredential = readFirstEnv(env, [
    'MPESA_SECURITY_CREDENTIAL',
    'DARAJA_SECURITY_CREDENTIAL',
  ]);
  const rawCommand = readFirstEnv(env, ['MPESA_B2C_COMMAND_ID', 'DARAJA_B2C_COMMAND_ID']);
  const commandId: DarajaB2cConfig['commandId'] =
    rawCommand === 'PromotionPayment' || rawCommand === 'SalaryPayment'
      ? rawCommand
      : 'BusinessPayment';
  const resultUrl = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_B2C_RESULT_URL', 'DARAJA_B2C_RESULT_URL'])
  );
  const queueTimeoutUrl = normalizeUrlOverride(
    readFirstEnv(env, ['MPESA_B2C_QUEUE_TIMEOUT_URL', 'DARAJA_B2C_QUEUE_TIMEOUT_URL'])
  );

  const missing: string[] = [];
  if (!base.consumerKey) missing.push('MPESA_CONSUMER_KEY');
  if (!base.consumerSecret) missing.push('MPESA_CONSUMER_SECRET');
  if (!shortcode) missing.push('MPESA_B2C_SHORTCODE');
  if (!initiatorName) missing.push('MPESA_INITIATOR_NAME');
  if (!securityCredential) missing.push('MPESA_SECURITY_CREDENTIAL');
  if (!resultUrl) missing.push('MPESA_B2C_RESULT_URL');
  if (!queueTimeoutUrl) missing.push('MPESA_B2C_QUEUE_TIMEOUT_URL');

  return {
    environment: base.environment,
    consumerKey: base.consumerKey,
    consumerSecret: base.consumerSecret,
    shortcode,
    initiatorName,
    securityCredential,
    commandId,
    resultUrl,
    queueTimeoutUrl,
    endpointUrl: base.endpoints.b2cPaymentUrl,
    missing,
    isConfigured: missing.length === 0,
  };
}

