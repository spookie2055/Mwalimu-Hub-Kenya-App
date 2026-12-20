import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_SMS_EXEMPT_CATEGORIES,
  STANDARD_SMS_RATE_KES,
  calculateBillableSmsEconomics,
  maskPhoneForReport,
} from '../src/lib/monetisation.ts';
import {
  buildSmsBillingReports,
  checkSystemSmsRateLimit,
  recordBillableSmsEvent,
  recordExemptSystemSmsEvent,
  recordFailedSmsEvent,
  resetSystemSmsRateLimitsForTests,
  resolveTrustedSmsCategory,
  updateSmsExemptCategory,
} from '../server/monetisation.ts';

const STORE_FILE = path.resolve('.data/monetisation_store.json');

function withPreservedStore<T>(fn: () => T): T {
  const existed = fs.existsSync(STORE_FILE);
  const backup = existed ? fs.readFileSync(STORE_FILE, 'utf8') : null;
  try {
    return fn();
  } finally {
    if (existed && backup !== null) {
      fs.writeFileSync(STORE_FILE, backup, 'utf8');
    } else if (!existed && fs.existsSync(STORE_FILE)) {
      fs.unlinkSync(STORE_FILE);
    }
    resetSystemSmsRateLimitsForTests();
  }
}

test('standard SMS rate is KSh 0.80 and all 6 required exempt categories are defined', () => {
  assert.equal(STANDARD_SMS_RATE_KES, 0.8);
  const keys = DEFAULT_SMS_EXEMPT_CATEGORIES.map((c) => c.categoryKey);
  assert.deepEqual(keys, [
    'otp_verification',
    'password_reset_otp',
    'account_security_alert',
    'system_operational_notification',
    'internal_admin_alert',
    'system_verification',
  ]);
  for (const cat of DEFAULT_SMS_EXEMPT_CATEGORIES) {
    assert.equal(cat.isExempt, true);
  }
});

test('billable SMS economics compute KSh 0.80 charge, provider cost, and gross platform revenue accurately', () => {
  const econ = calculateBillableSmsEconomics({
    segments: 100,
    customerUnitRateKes: STANDARD_SMS_RATE_KES,
    providerUnitTariffKes: 0.72,
  });
  assert.equal(econ.customerChargedKes, 80);
  assert.equal(econ.providerExpenditureKes, 72);
  assert.equal(econ.grossPlatformRevenueKes, 8);
});

test('trusted category assignment refuses client-origin exemption attempts', () => {
  const clientAttempt = resolveTrustedSmsCategory({
    origin: 'user_request',
    requestedCategory: 'otp_verification',
  });
  assert.equal(clientAttempt.isExempt, false);
  assert.equal(clientAttempt.category, 'bulk_school_sms');

  const unknownInternal = resolveTrustedSmsCategory({
    origin: 'system_internal',
    requestedCategory: 'promo_blast',
  });
  assert.equal(unknownInternal.isExempt, false);

  const validSystem = resolveTrustedSmsCategory({
    origin: 'system_internal',
    requestedCategory: 'password_reset_otp',
  });
  assert.equal(validSystem.isExempt, true);
  assert.equal(validSystem.category, 'password_reset_otp');
});

test('exempt system SMS enforces per-recipient abuse rate limits', () => {
  withPreservedStore(() => {
    resetSystemSmsRateLimitsForTests();
    const now = Date.now();
    // password_reset_otp default maxPerRecipientPer15Min is 4
    for (let i = 0; i < 4; i += 1) {
      const check = checkSystemSmsRateLimit({
        categoryKey: 'password_reset_otp',
        recipient: '+254712345678',
        nowMs: now + i * 1000,
      });
      assert.equal(check.allowed, true);
    }
    const blocked = checkSystemSmsRateLimit({
      categoryKey: 'password_reset_otp',
      recipient: '+254712345678',
      nowMs: now + 5000,
    });
    assert.equal(blocked.allowed, false);
    assert.ok((blocked.retryAfterSeconds ?? 0) > 0);
  });
});

test('all 5 SMS reports reconcile separately and exempt SMS never deducts wallet or collects fees', () => {
  withPreservedStore(() => {
    if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE);

    recordBillableSmsEvent({
      txId: 'tx_bill_1',
      reference: 'MH-INV-202612-000001',
      schoolId: 'sch_demo',
      userId: 'usr_demo',
      recipientSummary: '10 Parents',
      recipientCount: 10,
      failedCount: 0,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      segments: 100,
      customerUnitRateKes: 0.8,
      providerUnitTariffKes: 0.72,
      refundedKes: 4,
    });

    const exempt = recordExemptSystemSmsEvent({
      txId: 'tx_sys_1',
      reference: 'SYS-OTP-1',
      category: 'otp_verification',
      recipient: '+254712345678',
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      segments: 2,
      providerUnitTariffKes: 0.8,
      status: 'sent',
    });
    assert.equal(exempt.ledgerRecord.fundingSource, 'platform_funded');
    assert.equal(exempt.ledgerRecord.providerCostKes, 1.6);
    assert.equal(exempt.billingRecord.customerChargedKes, 0);
    assert.equal(exempt.billingRecord.platformFeeKes, 0);
    assert.equal(exempt.ledgerRecord.recipient, maskPhoneForReport('+254712345678'));

    recordFailedSmsEvent({
      txId: 'tx_fail_1',
      reference: 'FAIL-1',
      origin: 'user_request',
      schoolId: 'sch_demo',
      userId: 'usr_demo',
      recipientSummary: '3 recipient(s)',
      recipientCount: 3,
      providerKey: 'africas_talking',
      providerName: "Africa's Talking",
      segments: 3,
      failureReason: 'Gateway unreachable',
    });

    const reports = buildSmsBillingReports();
    assert.equal(reports.billableSms.totalSegments, 100);
    assert.equal(reports.billableSms.customerChargedKes, 80);
    assert.equal(reports.billableSms.grossPlatformRevenueKes, 8);

    assert.equal(reports.exemptSystemSms.totalSegments, 2);
    assert.equal(reports.exemptSystemSms.customerChargedKes, 0);
    assert.equal(reports.exemptSystemSms.platformFeesCollectedKes, 0);
    assert.equal(reports.exemptSystemSms.platformFundedProviderCostKes, 1.6);

    assert.equal(reports.providerExpenditure.billableProviderCostKes, 72);
    assert.equal(reports.providerExpenditure.exemptSystemProviderCostKes, 1.6);
    assert.equal(reports.providerExpenditure.totalProviderCostKes, 73.6);

    assert.equal(reports.platformRevenue.grossPlatformRevenueKes, 8);
    assert.equal(reports.platformRevenue.exemptSmsRevenueKes, 0);

    assert.equal(reports.failedAndRefunded.failedCount, 3);
    assert.equal(reports.failedAndRefunded.totalRefundedKes, 4);
  });
});

test('admin exemption changes require an audit reason and record immutable audit history', () => {
  withPreservedStore(() => {
    if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE);

    assert.throws(() =>
      updateSmsExemptCategory({
        categoryKey: 'otp_verification',
        patch: { maxPerRecipientPer15Min: 3 },
        actorId: 'admin_1',
        actorName: 'Platform Admin',
        reason: '   ',
      })
    );

    const updated = updateSmsExemptCategory({
      categoryKey: 'otp_verification',
      patch: { maxPerRecipientPer15Min: 3, isExempt: true },
      actorId: 'admin_1',
      actorName: 'Platform Admin',
      reason: 'Tightened OTP abuse limit',
    });
    assert.equal(updated.category.maxPerRecipientPer15Min, 3);
    assert.equal(updated.audit.previousValues.maxPerRecipientPer15Min, 5);
    assert.equal(updated.audit.newValues.maxPerRecipientPer15Min, 3);
    assert.equal(updated.audit.changeReason, 'Tightened OTP abuse limit');
  });
});

test('server /api/sms/send strictly assigns user_request category and exposes admin exemption endpoints', () => {
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes("resolveTrustedSmsCategory({ origin: 'user_request' })"));
  assert.ok(serverSrc.includes('/api/sms/system/send'));
  assert.ok(serverSrc.includes('/api/monetisation/sms-reports'));
  assert.ok(serverSrc.includes('/api/monetisation/sms-exemptions/:categoryKey'));
});
