/**
 * Unique readable Wallet IDs and downloadable CSV ledger statements
 * for School Wallets, Individual Teacher Wallets, and Temporary Fee Collection Wallets.
 */

export type WalletAccountKind = 'school' | 'teacher' | 'fees_temp';

const PREFIX_MAP: Record<WalletAccountKind, string> = {
  school: 'MH-SCH',
  teacher: 'MH-TCH',
  fees_temp: 'MH-FEE',
};

/**
 * Deterministic, human-readable unique Wallet ID (e.g. MH-SCH-7A3F9C, MH-TCH-B24D10).
 * Uses FNV-1a 32-bit hashing so the same entity always gets the exact same Wallet ID.
 */
export function generateWalletId(kind: WalletAccountKind, entityId: string | null | undefined): string {
  const clean = String(entityId ?? 'default').trim().toLowerCase() || 'default';
  let hash = 0x811c9dc5;
  const seed = `${kind}:${clean}`;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
  return `${PREFIX_MAP[kind]}-${hex}`;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvString(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\r\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof document === 'undefined') return;
  const safeName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface WalletStatementTxnInput {
  id: string;
  createdAt?: string | null;
  kind: string;
  amountKes: number;
  status: string;
  phoneMasked?: string | null;
  mpesaReceipt?: string | null;
  resultDesc?: string | null;
}

export function buildWalletStatementCsv(params: {
  walletId: string;
  walletLabel: string;
  schoolName: string;
  balanceKes: number;
  transactions: ReadonlyArray<WalletStatementTxnInput>;
}): string {
  const generatedAt = new Date().toISOString();
  const headers = [
    'Wallet ID',
    'Wallet Account',
    'School',
    'Date',
    'Type',
    'Amount (KES)',
    'Status',
    'Phone / Channel',
    'Provider Receipt / Ref',
    'Notes',
    'Transaction ID',
  ];

  const rows: Array<Array<unknown>> = params.transactions.map((tx) => [
    params.walletId,
    params.walletLabel,
    params.schoolName,
    tx.createdAt ? new Date(tx.createdAt).toLocaleString('en-KE') : 'Recent',
    tx.kind,
    tx.amountKes,
    tx.status,
    tx.phoneMasked || '—',
    tx.mpesaReceipt || '—',
    tx.resultDesc || '',
    tx.id,
  ]);

  // Append summary footer row
  rows.push([
    params.walletId,
    params.walletLabel,
    params.schoolName,
    generatedAt,
    'CLOSING BALANCE',
    params.balanceKes,
    'statement',
    '',
    '',
    `Exported ${generatedAt.slice(0, 10)}`,
    '',
  ]);

  return buildCsvString(headers, rows);
}
