/**
 * Temporary Small-Amount Fee Collection, Project Money Requests,
 * Withdrawals to Account of Choice, Parent Payment Links & Transaction ID Search.
 *
 * NOTE: This acts strictly as a SUPPLEMENT for small amounts (e.g. KES 20 for a class project),
 * NOT the main school fees payment method.
 */

import { isHeadTeacher } from './teachHelpers';
import { buildCsvString, generateWalletId } from './walletStatements';
import type { UserProfile } from '../types/app';

export type ProjectRequestStatus = 'pending' | 'approved' | 'declined';
export type WithdrawalChannel = 'M-Pesa Mobile' | 'M-Pesa Till' | 'M-Pesa Paybill' | 'Bank Account';

export const WITHDRAWAL_CHANNELS: WithdrawalChannel[] = [
  'M-Pesa Mobile',
  'M-Pesa Till',
  'M-Pesa Paybill',
  'Bank Account',
];

export interface ProjectAttachment {
  name: string;
  mimeType?: string;
  /** Safe data URL (small resized image) or https:// URL */
  dataUrl?: string;
  url?: string;
  note?: string;
}

export interface ProjectMoneyRequestDoc {
  id: string;
  schoolId: string;
  schoolName: string;
  title: string;
  grade: string;
  learningArea: string;
  amountPerLearnerKes: number;
  targetLearners?: number;
  dueDate: string;
  description: string;
  paymentInstructions: string;
  paymentPhoneOrPaybill?: string;
  attachment?: ProjectAttachment | null;
  status: ProjectRequestStatus;
  requestedById: string;
  requestedByName: string;
  createdAt: string;
  reviewedByName?: string;
  reviewedByRole?: string;
  reviewedAt?: string;
  reviewNote?: string;
  smsSentAt?: string;
  smsSentCount?: number;
}

export interface ProjectPaymentRecord {
  id: string;
  requestId: string;
  requestTitle: string;
  schoolId: string;
  learnerName: string;
  adm: string;
  parentPhone: string;
  amountKes: number;
  txnId: string; // e.g. UBX12345AB
  channel: 'STK Push' | 'Manual M-Pesa' | 'Cash / Other';
  status: 'confirmed' | 'pending_verification';
  recordedBy: string;
  createdAt: string;
  confirmedAt?: string;
}

export interface TempFeeWithdrawalDoc {
  id: string;
  schoolId: string;
  walletId: string;
  amountKes: number;
  channel: WithdrawalChannel;
  accountName: string;
  accountNumber: string; // mobile number, till, paybill or bank acct
  purpose: string;
  reference: string;
  relatedRequestId?: string;
  withdrawnByName: string;
  createdAt: string;
}

export function getTempCollectionWalletId(schoolId: string | null | undefined): string {
  return generateWalletId('fees_temp', schoolId);
}

export function normalizeTxnCode(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

export function isValidSafeAttachmentUrl(raw: string | null | undefined): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s)) return true;
  if (/^data:application\/pdf;base64,/i.test(s)) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isDosOrHeadApprover(
  profile: UserProfile | null | undefined,
  schoolSettingsBody?: Record<string, unknown> | null
): boolean {
  if (!profile) return false;
  if (isHeadTeacher(profile)) return true;
  const trole = String(profile.trole ?? '').toLowerCase();
  if (trole.includes('dos') || trole.includes('director of studies') || trole.includes('deputy')) {
    return true;
  }
  const dosIds = Array.isArray(schoolSettingsBody?.dosIds)
    ? (schoolSettingsBody?.dosIds as unknown[]).map(String)
    : [];
  if (dosIds.includes(profile.id)) return true;
  const dosId = typeof schoolSettingsBody?.dosId === 'string' ? schoolSettingsBody.dosId : '';
  return Boolean(dosId && dosId === profile.id);
}

export function computeProjectTotals(
  request: ProjectMoneyRequestDoc,
  payments: ReadonlyArray<ProjectPaymentRecord>
): {
  confirmedCount: number;
  pendingCount: number;
  confirmedTotalKes: number;
  targetTotalKes: number | null;
} {
  const matching = payments.filter((p) => p.requestId === request.id);
  const confirmed = matching.filter((p) => p.status === 'confirmed');
  const pending = matching.filter((p) => p.status === 'pending_verification');
  const confirmedTotalKes = confirmed.reduce((sum, p) => sum + Math.round(Number(p.amountKes) || 0), 0);
  const targetTotalKes =
    request.targetLearners && request.targetLearners > 0
      ? Math.round(request.amountPerLearnerKes * request.targetLearners)
      : null;

  return {
    confirmedCount: confirmed.length,
    pendingCount: pending.length,
    confirmedTotalKes,
    targetTotalKes,
  };
}

export function computeTempCollectionBalance(
  payments: ReadonlyArray<ProjectPaymentRecord>,
  withdrawals: ReadonlyArray<TempFeeWithdrawalDoc>
): {
  collectedKes: number;
  withdrawnKes: number;
  availableBalanceKes: number;
  pendingVerificationKes: number;
} {
  const collectedKes = payments
    .filter((p) => p.status === 'confirmed')
    .reduce((sum, p) => sum + Math.round(Number(p.amountKes) || 0), 0);
  const pendingVerificationKes = payments
    .filter((p) => p.status === 'pending_verification')
    .reduce((sum, p) => sum + Math.round(Number(p.amountKes) || 0), 0);
  const withdrawnKes = withdrawals.reduce(
    (sum, w) => sum + Math.round(Number(w.amountKes) || 0),
    0
  );
  return {
    collectedKes,
    withdrawnKes,
    availableBalanceKes: collectedKes - withdrawnKes,
    pendingVerificationKes,
  };
}

export function searchPaymentsByTxnId(
  payments: ReadonlyArray<ProjectPaymentRecord>,
  query: string
): ProjectPaymentRecord[] {
  const norm = normalizeTxnCode(query);
  if (!norm) return [];
  return payments.filter((p) => normalizeTxnCode(p.txnId).includes(norm));
}

export function validateWithdrawalAmount(
  amountRaw: number | string,
  availableBalanceKes: number
): { ok: true; amountKes: number } | { ok: false; error: string } {
  const num = typeof amountRaw === 'number' ? amountRaw : Number(String(amountRaw).replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return { ok: false, error: 'Enter a positive whole KES amount.' };
  }
  if (num > availableBalanceKes) {
    return {
      ok: false,
      error: `Amount (KES ${num.toLocaleString('en-KE')}) exceeds available collected balance (KES ${Math.max(0, availableBalanceKes).toLocaleString('en-KE')}).`,
    };
  }
  return { ok: true, amountKes: num };
}

export function buildParentProjectPayUrl(origin: string, requestId: string): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  return `${cleanOrigin}/pay/${encodeURIComponent(requestId)}`;
}

export function buildProjectSmsMessage(params: {
  schoolName: string;
  title: string;
  grade: string;
  amountKes: number;
  payUrl: string;
}): string {
  return `${params.schoolName}: ${params.grade} project "${params.title}" contribution is KES ${Math.round(
    params.amountKes
  )}. Open link for payment steps / STK push & receipt check: ${params.payUrl}`;
}

export function buildTempCollectionLedgerCsv(params: {
  walletId: string;
  schoolName: string;
  payments: ReadonlyArray<ProjectPaymentRecord>;
  withdrawals: ReadonlyArray<TempFeeWithdrawalDoc>;
}): string {
  const headers = [
    'Collection Wallet ID',
    'School',
    'Date',
    'Entry Type',
    'Amount (KES)',
    'Status',
    'Transaction / Ref ID',
    'Project / Account',
    'Payer / Recipient',
    'Phone / Account No',
    'Recorded By',
  ];

  type RowWithTs = { ts: number; cols: Array<unknown> };
  const combined: RowWithTs[] = [];

  params.payments.forEach((p) => {
    combined.push({
      ts: Date.parse(p.createdAt) || 0,
      cols: [
        params.walletId,
        params.schoolName,
        p.createdAt ? new Date(p.createdAt).toLocaleString('en-KE') : '',
        'COLLECTION',
        p.amountKes,
        p.status,
        p.txnId,
        p.requestTitle,
        `${p.learnerName}${p.adm ? ` (${p.adm})` : ''}`,
        p.parentPhone,
        p.recordedBy,
      ],
    });
  });

  params.withdrawals.forEach((w) => {
    combined.push({
      ts: Date.parse(w.createdAt) || 0,
      cols: [
        params.walletId,
        params.schoolName,
        w.createdAt ? new Date(w.createdAt).toLocaleString('en-KE') : '',
        'WITHDRAWAL',
        -Math.abs(w.amountKes),
        'withdrawn',
        w.reference || w.id,
        `${w.channel} — ${w.purpose}`,
        w.accountName,
        w.accountNumber,
        w.withdrawnByName,
      ],
    });
  });

  combined.sort((a, b) => b.ts - a.ts);

  const summary = computeTempCollectionBalance(params.payments, params.withdrawals);
  const rows = combined.map((c) => c.cols);
  rows.push([
    params.walletId,
    params.schoolName,
    new Date().toISOString().slice(0, 10),
    'AVAILABLE BALANCE',
    summary.availableBalanceKes,
    'statement',
    '',
    `Collected: ${summary.collectedKes} | Withdrawn: ${summary.withdrawnKes}`,
    '',
    '',
    '',
  ]);

  return buildCsvString(headers, rows);
}
