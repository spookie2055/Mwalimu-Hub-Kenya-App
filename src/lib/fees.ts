/**
 * Fees Invoicing, Append-Only Payments & Reversals, Sequential Receipts,
 * Reminders (7-day throttle), Permissions & Audit Logging.
 *
 * Uses existing `docs` store and role system. Whole KES integers only.
 */

import { saveDoc } from './docs';
import { supabase } from './supabase';
import { isHeadTeacher } from './teachHelpers';
import type { DocRecord, UserProfile } from '../types/app';

export type FeeItemCategory =
  | 'Tuition'
  | 'Boarding'
  | 'Transport'
  | 'Lunch'
  | 'Activity'
  | 'Exams'
  | 'Uniform'
  | 'Other';

export const FEE_ITEM_CATEGORIES: FeeItemCategory[] = [
  'Tuition',
  'Boarding',
  'Transport',
  'Lunch',
  'Activity',
  'Exams',
  'Uniform',
  'Other',
];

export type FeeAppliesTo = 'all' | 'day' | 'boarding';
export type FeePaymentMethod = 'Cash' | 'M-Pesa' | 'Bank' | 'Cheque';
export const FEE_PAYMENT_METHODS: FeePaymentMethod[] = ['Cash', 'M-Pesa', 'Bank', 'Cheque'];

export interface FeeStructureItem {
  id: string;
  category: FeeItemCategory;
  label: string;
  amountKes: number;
  appliesTo: FeeAppliesTo;
}

export interface FeeStructureDoc {
  year: number;
  term: string;
  dueDate: string;
  /** grade label (e.g. "Grade 7") -> array of items */
  grades: Record<string, FeeStructureItem[]>;
  updatedAt: string;
  updatedBy: string;
}

export interface FeeAdjustment {
  id: string;
  kind: 'discount' | 'bursary' | 'waiver' | 'arrears';
  amountKes: number;
  reason: string;
  approvedBy: string;
  createdAt: string;
}

/**
 * Append-only ledger transaction. Payments are NEVER edited or deleted.
 * Corrections create a reversal entry with negative amountKes.
 */
export interface FeeTransaction {
  id: string;
  kind: 'payment' | 'reversal';
  receiptNo: string;
  reversesReceiptNo?: string;
  amountKes: number; // positive for payment, negative for reversal
  date: string; // YYYY-MM-DD
  method: FeePaymentMethod;
  reference: string;
  note: string;
  reason?: string;
  receivedBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface FeeReminderLog {
  id: string;
  channel: 'sms' | 'in_app' | 'email';
  sentAt: string;
  sentBy: string;
  balanceKes: number;
  message: string;
}

export interface LearnerFeeAccountDoc {
  learnerId: string;
  adm: string;
  name: string;
  grade: string;
  boarding: boolean;
  year: number;
  term: string;
  invoiceItems: Array<{ label: string; category: FeeItemCategory; amountKes: number }>;
  arrearsKes: number;
  adjustments: FeeAdjustment[];
  transactions: FeeTransaction[];
  reminders: FeeReminderLog[];
  updatedAt: string;
}

export const DEFAULT_REMINDER_TEMPLATE =
  'Dear parent/guardian of {name} ({adm}), fee balance for {term} {year} is KES {balance}. Please pay by {date}. {payment_instructions} — {head_teacher}, {school}.';

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function toWholeKes(raw: string | number | null | undefined): number {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(num)) return 0;
  return Math.round(num);
}

export function formatKes(amount: number): string {
  const whole = toWholeKes(amount);
  const abs = Math.abs(whole).toLocaleString('en-KE');
  return whole < 0 ? `-KES ${abs}` : `KES ${abs}`;
}

export function formatReceiptNumber(seq: number): string {
  const n = Math.max(1, Math.floor(seq));
  return `REC-${String(n).padStart(6, '0')}`;
}

export function kesToWords(amount: number): string {
  const n = Math.abs(toWholeKes(amount));
  if (n === 0) return 'Kenya Shillings Zero Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const belowThousand = (num: number): string => {
    const parts: string[] = [];
    if (num >= 100) {
      parts.push(`${ones[Math.floor(num / 100)]} Hundred`);
      num %= 100;
    }
    if (num >= 20) {
      parts.push(`${tens[Math.floor(num / 10)]}${num % 10 ? ` ${ones[num % 10]}` : ''}`);
    } else if (num > 0) {
      parts.push(ones[num]);
    }
    return parts.join(' ');
  };

  const scales = ['', 'Thousand', 'Million', 'Billion'];
  const chunks: string[] = [];
  let rem = n;
  let scaleIdx = 0;
  while (rem > 0 && scaleIdx < scales.length) {
    const chunk = rem % 1000;
    if (chunk > 0) {
      chunks.unshift(`${belowThousand(chunk)}${scales[scaleIdx] ? ` ${scales[scaleIdx]}` : ''}`);
    }
    rem = Math.floor(rem / 1000);
    scaleIdx += 1;
  }
  const prefix = amount < 0 ? 'Minus ' : '';
  return `${prefix}Kenya Shillings ${chunks.join(' ')} Only`;
}

export function computeInvoiceTotal(items: Array<{ amountKes: number }>): number {
  return items.reduce((sum, item) => sum + toWholeKes(item.amountKes), 0);
}

export function computeDiscountsTotal(adjustments: FeeAdjustment[]): number {
  return adjustments
    .filter((a) => a.kind !== 'arrears')
    .reduce((sum, a) => sum + toWholeKes(a.amountKes), 0);
}

export function computePaymentsTotal(transactions: FeeTransaction[]): number {
  return transactions.reduce((sum, tx) => sum + toWholeKes(tx.amountKes), 0);
}

export interface FeeBalanceSummary {
  invoiceTotalKes: number;
  arrearsKes: number;
  discountsKes: number;
  paymentsKes: number;
  /** Positive = owing, 0 = paid, negative = credit carried forward */
  balanceKes: number;
  creditKes: number;
  status: 'Paid' | 'Part paid' | 'Owing';
}

export function computeLearnerFeeBalance(account: Pick<
  LearnerFeeAccountDoc,
  'invoiceItems' | 'arrearsKes' | 'adjustments' | 'transactions'
>): FeeBalanceSummary {
  const invoiceTotalKes = computeInvoiceTotal(account.invoiceItems ?? []);
  const extraArrears = (account.adjustments ?? [])
    .filter((a) => a.kind === 'arrears')
    .reduce((s, a) => s + toWholeKes(a.amountKes), 0);
  const arrearsKes = toWholeKes(account.arrearsKes) + extraArrears;
  const discountsKes = computeDiscountsTotal(account.adjustments ?? []);
  const paymentsKes = computePaymentsTotal(account.transactions ?? []);
  const balanceKes = invoiceTotalKes + arrearsKes - discountsKes - paymentsKes;
  const creditKes = balanceKes < 0 ? Math.abs(balanceKes) : 0;
  const status: 'Paid' | 'Part paid' | 'Owing' =
    balanceKes <= 0 ? 'Paid' : paymentsKes > 0 ? 'Part paid' : 'Owing';
  return {
    invoiceTotalKes,
    arrearsKes,
    discountsKes,
    paymentsKes,
    balanceKes,
    creditKes,
    status,
  };
}

export function buildInvoiceItemsForLearner(
  structure: FeeStructureDoc | null | undefined,
  grade: string,
  isBoarding: boolean
): Array<{ label: string; category: FeeItemCategory; amountKes: number }> {
  if (!structure?.grades) return [];
  const norm = grade.trim().toLowerCase();
  const key = Object.keys(structure.grades).find((k) => k.trim().toLowerCase() === norm);
  const items = key ? structure.grades[key] : [];
  return (items ?? [])
    .filter((item) => {
      if (item.appliesTo === 'all') return true;
      if (item.appliesTo === 'boarding') return isBoarding;
      return !isBoarding;
    })
    .map((item) => ({
      label: item.label || item.category,
      category: item.category,
      amountKes: Math.max(0, toWholeKes(item.amountKes)),
    }));
}

export function renderReminderMessage(
  template: string,
  vars: {
    name: string;
    adm: string;
    term: string;
    year: string | number;
    balance: number;
    date: string;
    payment_instructions: string;
    head_teacher: string;
    school: string;
  }
): string {
  return (template || DEFAULT_REMINDER_TEMPLATE)
    .replaceAll('{name}', vars.name)
    .replaceAll('{adm}', vars.adm)
    .replaceAll('{term}', vars.term)
    .replaceAll('{year}', String(vars.year))
    .replaceAll('{balance}', toWholeKes(vars.balance).toLocaleString('en-KE'))
    .replaceAll('{date}', vars.date || 'end of week')
    .replaceAll('{payment_instructions}', vars.payment_instructions || '')
    .replaceAll('{head_teacher}', vars.head_teacher || 'Head Teacher')
    .replaceAll('{school}', vars.school || 'School')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canRemindLearner(
  reminders: FeeReminderLog[],
  nowMs = Date.now(),
  forceSend = false
): { allowed: boolean; lastSentAt: string | null; daysSinceLast: number | null } {
  if (!reminders || reminders.length === 0) {
    return { allowed: true, lastSentAt: null, daysSinceLast: null };
  }
  const latest = [...reminders].sort(
    (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime()
  )[0];
  const lastMs = new Date(latest.sentAt).getTime();
  if (!Number.isFinite(lastMs)) {
    return { allowed: true, lastSentAt: latest.sentAt, daysSinceLast: null };
  }
  const diff = nowMs - lastMs;
  const days = Math.max(0, Math.floor(diff / (24 * 60 * 60 * 1000)));
  if (diff < SEVEN_DAYS_MS && !forceSend) {
    return { allowed: false, lastSentAt: latest.sentAt, daysSinceLast: days };
  }
  return { allowed: true, lastSentAt: latest.sentAt, daysSinceLast: days };
}

export function getFeesOfficersMap(staffContactsDocs: DocRecord[]): Record<string, boolean> {
  const main = staffContactsDocs.find((d) => d.path === 'staff_contacts/main');
  const raw = main?.body?.feesOfficers;
  if (!raw || typeof raw !== 'object') return {};
  return raw as Record<string, boolean>;
}

export function isFeesOfficer(
  profile: UserProfile | null | undefined,
  staffContactsDocs: DocRecord[]
): boolean {
  if (!profile) return false;
  const map = getFeesOfficersMap(staffContactsDocs);
  return Boolean(map[profile.id]);
}

export function canAccessFees(
  profile: UserProfile | null | undefined,
  staffContactsDocs: DocRecord[]
): boolean {
  if (!profile) return false;
  if (profile.role === 'student') return false;
  return isHeadTeacher(profile) || isFeesOfficer(profile, staffContactsDocs);
}

export function canLearnersSeeFees(schoolSettingsBody: Record<string, unknown> | null | undefined): boolean {
  const opts = schoolSettingsBody?.feesOpts as Record<string, unknown> | undefined;
  return Boolean(opts?.learnersCanSeeFees);
}

export async function allocateNextReceiptNumber(currentSeq: number): Promise<{
  nextSeq: number;
  receiptNo: string;
}> {
  const nextSeq = Math.max(1, Math.floor(currentSeq) + 1);
  await saveDoc('fees_meta/counters', {
    lastReceiptSeq: nextSeq,
    updatedAt: new Date().toISOString(),
  });
  return { nextSeq, receiptNo: formatReceiptNumber(nextSeq) };
}

export async function logFeesEvent(
  eventType: string,
  details: Record<string, unknown>
): Promise<void> {
  try {
    const { error } = await supabase.rpc('log_event', {
      p_event: eventType,
      p_meta: details,
    });
    if (!error) return;
  } catch {
    // RPC optional; fall back to docs audit trail
  }
  try {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveDoc(`fees_log/${id}`, {
      event: eventType,
      ...details,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Never block financial writes on audit log failures
  }
}

export function createPaymentTransaction(params: {
  receiptNo: string;
  amountKes: number;
  date: string;
  method: FeePaymentMethod;
  reference: string;
  note: string;
  receivedBy: string;
}): FeeTransaction {
  const whole = toWholeKes(params.amountKes);
  if (whole <= 0) {
    throw new Error('Payment amount must be a positive whole KES integer.');
  }
  return {
    id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'payment',
    receiptNo: params.receiptNo,
    amountKes: whole,
    date: params.date,
    method: params.method,
    reference: params.reference.trim(),
    note: params.note.trim(),
    receivedBy: params.receivedBy,
    createdAt: new Date().toISOString(),
  };
}

export function createReversalTransaction(params: {
  originalTx: FeeTransaction;
  receiptNo: string;
  reason: string;
  approvedBy: string;
}): FeeTransaction {
  if (!params.reason.trim()) {
    throw new Error('A reason is required to reverse a payment.');
  }
  return {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'reversal',
    receiptNo: params.receiptNo,
    reversesReceiptNo: params.originalTx.receiptNo,
    amountKes: -Math.abs(toWholeKes(params.originalTx.amountKes)),
    date: new Date().toISOString().slice(0, 10),
    method: params.originalTx.method,
    reference: `REV-${params.originalTx.receiptNo}`,
    note: `Reversal of ${params.originalTx.receiptNo}: ${params.reason.trim()}`,
    reason: params.reason.trim(),
    receivedBy: params.approvedBy,
    approvedBy: params.approvedBy,
    createdAt: new Date().toISOString(),
  };
}
