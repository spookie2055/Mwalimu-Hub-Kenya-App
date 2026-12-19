import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWalletStatementCsv,
  escapeCsvCell,
  generateWalletId,
} from '../src/lib/walletStatements';
import {
  buildParentProjectPayUrl,
  buildProjectSmsMessage,
  buildTempCollectionLedgerCsv,
  computeProjectTotals,
  computeTempCollectionBalance,
  getTempCollectionWalletId,
  isDosOrHeadApprover,
  normalizeTxnCode,
  searchPaymentsByTxnId,
  validateWithdrawalAmount,
  type ProjectMoneyRequestDoc,
  type ProjectPaymentRecord,
  type TempFeeWithdrawalDoc,
} from '../src/lib/projectFees';

test('generateWalletId produces deterministic unique prefixed IDs', () => {
  const s1 = generateWalletId('school', 'school-abc');
  const s2 = generateWalletId('school', 'school-abc');
  const s3 = generateWalletId('school', 'school-xyz');
  const t1 = generateWalletId('teacher', 'user-1');
  const f1 = getTempCollectionWalletId('school-abc');

  assert.equal(s1, s2);
  assert.notEqual(s1, s3);
  assert.match(s1, /^MH-SCH-[0-9A-F]{6}$/);
  assert.match(t1, /^MH-TCH-[0-9A-F]{6}$/);
  assert.match(f1, /^MH-FEE-[0-9A-F]{6}$/);
  assert.notEqual(s1, f1);
});

test('buildWalletStatementCsv escapes CSV cells and includes Wallet ID and closing balance', () => {
  assert.equal(escapeCsvCell('Hello, "world"'), '"Hello, ""world"""');
  const csv = buildWalletStatementCsv({
    walletId: 'MH-TCH-1234AB',
    walletLabel: 'Alice Teacher',
    schoolName: 'Mwalimu Academy',
    balanceKes: 450,
    transactions: [
      {
        id: 'tx-1',
        createdAt: '2026-04-01T10:00:00Z',
        kind: 'topup',
        amountKes: 500,
        status: 'success',
        phoneMasked: '0712 *** 678',
        mpesaReceipt: 'UBX999',
        resultDesc: 'Completed',
      },
    ],
  });
  assert.match(csv, /MH-TCH-1234AB/);
  assert.match(csv, /UBX999/);
  assert.match(csv, /CLOSING BALANCE,450/);
});

test('Project requests, DOS/Head approval check, balance, withdrawals & Txn ID search', () => {
  assert.equal(
    isDosOrHeadApprover({ id: 'u1', role: 'teacher', trole: 'Director of Studies' } as any),
    true
  );
  assert.equal(
    isDosOrHeadApprover({ id: 'u2', role: 'teacher', trole: 'Subject Teacher' } as any, { dosIds: ['u2'] }),
    true
  );
  assert.equal(
    isDosOrHeadApprover({ id: 'u3', role: 'teacher', trole: 'Subject Teacher' } as any),
    false
  );

  const req: ProjectMoneyRequestDoc = {
    id: 'proj_1',
    schoolId: 'sch_1',
    schoolName: 'Sunrise Primary',
    title: 'Clay Modeling',
    grade: 'Grade 4',
    learningArea: 'Creative Arts',
    amountPerLearnerKes: 20,
    targetLearners: 30,
    dueDate: '2026-05-10',
    description: 'Clay packs',
    paymentInstructions: 'Send to 0712345678',
    status: 'approved',
    requestedById: 't1',
    requestedByName: 'Teacher Wanjiku',
    createdAt: '2026-05-01T08:00:00Z',
  };

  const payments: ProjectPaymentRecord[] = [
    {
      id: 'p1',
      requestId: 'proj_1',
      requestTitle: 'Clay Modeling',
      schoolId: 'sch_1',
      learnerName: 'Brian',
      adm: '101',
      parentPhone: '0712000001',
      amountKes: 20,
      txnId: 'UBX12345AB',
      channel: 'Manual M-Pesa',
      status: 'confirmed',
      recordedBy: 'Teacher Wanjiku',
      createdAt: '2026-05-02T09:00:00Z',
    },
    {
      id: 'p2',
      requestId: 'proj_1',
      requestTitle: 'Clay Modeling',
      schoolId: 'sch_1',
      learnerName: 'Grace',
      adm: '102',
      parentPhone: '0712000002',
      amountKes: 20,
      txnId: 'UCY98765ZZ',
      channel: 'Manual M-Pesa',
      status: 'pending_verification',
      recordedBy: 'Parent',
      createdAt: '2026-05-02T10:00:00Z',
    },
  ];

  const withdrawals: TempFeeWithdrawalDoc[] = [
    {
      id: 'w1',
      schoolId: 'sch_1',
      walletId: getTempCollectionWalletId('sch_1'),
      amountKes: 15,
      channel: 'M-Pesa Mobile',
      accountName: 'Teacher Wanjiku',
      accountNumber: '0712345678',
      purpose: 'Clay purchase',
      reference: 'WD-001',
      withdrawnByName: 'Head Teacher',
      createdAt: '2026-05-03T11:00:00Z',
    },
  ];

  const pTotals = computeProjectTotals(req, payments);
  assert.equal(pTotals.confirmedCount, 1);
  assert.equal(pTotals.pendingCount, 1);
  assert.equal(pTotals.confirmedTotalKes, 20);
  assert.equal(pTotals.targetTotalKes, 600);

  const bal = computeTempCollectionBalance(payments, withdrawals);
  assert.equal(bal.collectedKes, 20);
  assert.equal(bal.withdrawnKes, 15);
  assert.equal(bal.availableBalanceKes, 5);

  assert.equal(validateWithdrawalAmount(5, bal.availableBalanceKes).ok, true);
  assert.equal(validateWithdrawalAmount(10, bal.availableBalanceKes).ok, false);

  assert.equal(normalizeTxnCode(' ubx 12345ab '), 'UBX12345AB');
  const found = searchPaymentsByTxnId(payments, 'ubx12345ab');
  assert.equal(found.length, 1);
  assert.equal(found[0].learnerName, 'Brian');

  const url = buildParentProjectPayUrl('https://mwalimu.example/', 'proj_1');
  assert.equal(url, 'https://mwalimu.example/pay/proj_1');
  const sms = buildProjectSmsMessage({
    schoolName: 'Sunrise Primary',
    title: 'Clay Modeling',
    grade: 'Grade 4',
    amountKes: 20,
    payUrl: url,
  });
  assert.match(sms, /KES 20/);
  assert.match(sms, /https:\/\/mwalimu\.example\/pay\/proj_1/);

  const ledgerCsv = buildTempCollectionLedgerCsv({
    walletId: getTempCollectionWalletId('sch_1'),
    schoolName: 'Sunrise Primary',
    payments,
    withdrawals,
  });
  assert.match(ledgerCsv, /COLLECTION/);
  assert.match(ledgerCsv, /WITHDRAWAL,-15/);
  assert.match(ledgerCsv, /AVAILABLE BALANCE,5/);
});
