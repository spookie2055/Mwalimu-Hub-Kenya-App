import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  claimReferralAttribution,
  ensureUserReferralProfile,
  exportReferralsCsv,
  getReferralAdminOverview,
  getUserReferralDashboard,
  loadReferralStore,
  processFirstMeaningfulActivityEvent,
  processQualifyingPurchaseEvent,
  processUserVerifiedEvent,
  recordReferralLinkVisit,
  requestReferralWithdrawal,
  reverseReferralCommission,
  settleWithdrawalOutcome,
  updateReferralConfigAdmin,
  validateReferralCodePublic,
} from '../server/referrals.ts';
import { calculateEligibleNetRevenue, calculateMpesaWithdrawalQuote } from '../src/lib/referrals.ts';

function withIsolatedStore(name: string): () => void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mh-ref-${name}-`));
  const storePath = path.join(dir, 'referrals_store.json');
  process.env.REFERRALS_STORE_PATH = storePath;
  return () => {
    delete process.env.REFERRALS_STORE_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  };
}

test('1-2. Valid referral link visit tracking & no referral link leaves user unattributed', async () => {
  const cleanup = withIsolatedStore('s1-2');
  try {
    const referrer = await ensureUserReferralProfile({ userId: 'u_ref', name: 'Jane Wanjiku', role: 'teacher' });
    const valid = await validateReferralCodePublic(referrer.referralCode);
    assert.equal(valid.valid, true);
    assert.equal(valid.referrerLabel, 'Jane W.');

    const visit = await recordReferralLinkVisit({ rawCode: referrer.referralCode, ip: '197.10.1.1', userAgent: 'Mozilla Mobile' });
    assert.equal(visit.ok, true);
    assert.equal(visit.validCode, true);

    const noRefUser = await ensureUserReferralProfile({ userId: 'u_noref', name: 'Peter Otieno' });
    const dash = getUserReferralDashboard({ userId: noRefUser.userId });
    assert.equal(dash.attributionApplied, false);
    assert.equal(getUserReferralDashboard({ userId: referrer.userId }).stats.linkVisits, 1);
  } finally {
    cleanup();
  }
});

test('3-5. Existing user claim blocked, self-referral blocked, duplicate phone flagged', async () => {
  const cleanup = withIsolatedStore('s3-5');
  try {
    const ref = await ensureUserReferralProfile({ userId: 'u_r1', name: 'Alice Kamau', phone: '0712000111' });

    // Existing account claim blocked
    const existingClaim = await claimReferralAttribution({
      referredUserId: 'u_old',
      referralCode: ref.referralCode,
      source: 'manual_code',
      isNewAccount: false,
    });
    assert.equal(existingClaim.ok, false);

    // Self-referral blocked
    const selfClaim = await claimReferralAttribution({
      referredUserId: 'u_r1',
      referralCode: ref.referralCode,
      source: 'manual_code',
    });
    assert.equal(selfClaim.ok, false);

    // Matching contact phone with referrer blocked
    const matchPhone = await claimReferralAttribution({
      referredUserId: 'u_samephone',
      referralCode: ref.referralCode,
      referredPhone: '0712000111',
      source: 'link',
    });
    assert.equal(matchPhone.ok, false);

    // First new user with unique phone succeeds
    const first = await claimReferralAttribution({
      referredUserId: 'u_t1',
      referralCode: ref.referralCode,
      referredName: 'Brian Mwangi',
      referredPhone: '0722333444',
      source: 'link',
    });
    assert.equal(first.ok, true);
    assert.equal(first.attribution?.isSuspicious, false);

    // Re-claiming same referred user to lock another referrer is blocked
    const ref2 = await ensureUserReferralProfile({ userId: 'u_r2', name: 'Other Teacher' });
    const hijack = await claimReferralAttribution({
      referredUserId: 'u_t1',
      referralCode: ref2.referralCode,
      source: 'manual_code',
    });
    assert.equal(hijack.ok, false);

    // Duplicate phone hash across another referred user is flagged suspicious
    const dup = await claimReferralAttribution({
      referredUserId: 'u_t2',
      referralCode: ref.referralCode,
      referredName: 'Clone Account',
      referredPhone: '254722333444',
      source: 'link',
    });
    assert.equal(dup.ok, true);
    assert.equal(dup.attribution?.isSuspicious, true);
  } finally {
    cleanup();
  }
});

test('6-8. Teacher lifecycle: verify credit (10), first activity credit (10), first purchase credit (30) + 10% net commission, subsequent purchases earn 0', async () => {
  const cleanup = withIsolatedStore('s6-8');
  try {
    const ref = await ensureUserReferralProfile({ userId: 'u_ref', name: 'Mary Njeri' });
    await claimReferralAttribution({
      referredUserId: 'u_teacher',
      referredName: 'John Kiprop',
      referralCode: ref.referralCode,
      source: 'link',
    });

    const v = await processUserVerifiedEvent({ referredUserId: 'u_teacher' });
    assert.equal(v.rewarded, true);
    assert.equal(v.amountKes, 10);

    const act = await processFirstMeaningfulActivityEvent({
      referredUserId: 'u_teacher',
      activityType: 'created_class',
    });
    assert.equal(act.rewarded, true);
    assert.equal(act.amountKes, 10);

    // First qualifying purchase: Gross 1000, SMS provider cost 300, tax 100 => Net eligible 600 => 10% = KSh 60
    const eligible = calculateEligibleNetRevenue({
      grossPurchaseKes: 1000,
      smsProviderCostKes: 300,
      taxCollectedKes: 100,
    });
    assert.equal(eligible.eligibleNetRevenueKes, 600);

    const p1 = await processQualifyingPurchaseEvent({
      txId: 'tx_1',
      buyerUserId: 'u_teacher',
      grossPurchaseKes: 1000,
      smsProviderCostKes: 300,
      taxCollectedKes: 100,
    });
    assert.equal(p1.creditIssuedKes, 30);
    assert.equal(p1.commissionIssuedKes, 60);

    // Subsequent purchase earns NO recurring credit or commission!
    const p2 = await processQualifyingPurchaseEvent({
      txId: 'tx_2',
      buyerUserId: 'u_teacher',
      grossPurchaseKes: 2000,
      smsProviderCostKes: 200,
    });
    assert.equal(p2.creditIssuedKes, 0);
    assert.equal(p2.commissionIssuedKes, 0);

    const dash = getUserReferralDashboard({ userId: ref.userId });
    assert.equal(dash.finances.rewardCreditsAvailableKes, 50); // 10 + 10 + 30
    assert.equal(dash.finances.cashPendingKes, 60);
    assert.equal(dash.finances.cashAvailableKes, 0);
  } finally {
    cleanup();
  }
});

test('9-12. School activation bonus (300) + 10% net commission ONCE per school & duplicate payment callback ignored', async () => {
  const cleanup = withIsolatedStore('s9-12');
  try {
    const ref = await ensureUserReferralProfile({ userId: 'u_ref', name: 'David Mutua' });
    await claimReferralAttribution({
      referredUserId: 'u_head',
      referredRole: 'admin',
      referredSchoolId: 'school_abc',
      referredName: 'Grace Head',
      referralCode: ref.referralCode,
      source: 'link',
    });

    const first = await processQualifyingPurchaseEvent({
      txId: 'tx_school_1',
      buyerUserId: 'u_head',
      schoolId: 'school_abc',
      schoolName: 'Kibwezi Primary',
      isSchoolPurchase: true,
      schoolVerified: true,
      grossPurchaseKes: 5000,
      smsProviderCostKes: 1000,
      taxCollectedKes: 500,
    });
    assert.equal(first.schoolBonusIssuedKes, 300);
    assert.equal(first.eligibleNetRevenueKes, 3500);
    assert.equal(first.commissionIssuedKes, 350);

    // Duplicate callback with same txId
    const dup = await processQualifyingPurchaseEvent({
      txId: 'tx_school_1',
      buyerUserId: 'u_head',
      schoolId: 'school_abc',
      isSchoolPurchase: true,
      grossPurchaseKes: 5000,
    });
    assert.equal(dup.duplicate, true);
    assert.equal(dup.commissionIssuedKes, 0);

    // Subsequent purchase by same school earns NO repeat bonus or commission
    const second = await processQualifyingPurchaseEvent({
      txId: 'tx_school_2',
      buyerUserId: 'u_head',
      schoolId: 'school_abc',
      isSchoolPurchase: true,
      grossPurchaseKes: 8000,
    });
    assert.equal(second.schoolBonusIssuedKes, 0);
    assert.equal(second.commissionIssuedKes, 0);
  } finally {
    cleanup();
  }
});

test('13-17. Reversal, withdrawal min KSh 500, insufficient balance, payout success, payout failure restore', async () => {
  const cleanup = withIsolatedStore('s13-17');
  try {
    // Set hold days to 0 for immediate testing of withdrawals
    await updateReferralConfigAdmin({ settlementHoldDays: 0 }, { userId: 'admin', label: 'Admin' });

    const ref = await ensureUserReferralProfile({ userId: 'u_ref', name: 'Faith Wambui' });
    await claimReferralAttribution({
      referredUserId: 'u_school_admin',
      referredSchoolId: 'sch_1',
      referralCode: ref.referralCode,
      source: 'link',
    });

    await processQualifyingPurchaseEvent({
      txId: 'tx_rev_test',
      buyerUserId: 'u_school_admin',
      schoolId: 'sch_1',
      isSchoolPurchase: true,
      grossPurchaseKes: 10000,
      smsProviderCostKes: 2000,
    });
    // Earned: 300 bonus + 800 comm = 1100 available

    // Below minimum KSh 500 rejected
    const tooLow = await requestReferralWithdrawal({
      userId: ref.userId,
      mpesaPhone: '0712345678',
      amountKes: 499,
    });
    assert.equal(tooLow.ok, false);

    // Above available balance rejected
    const tooHigh = await requestReferralWithdrawal({
      userId: ref.userId,
      mpesaPhone: '0712345678',
      amountKes: 5000,
    });
    assert.equal(tooHigh.ok, false);

    // Fee quote accuracy
    const quote = calculateMpesaWithdrawalQuote(600);
    assert.equal(quote.mpesaFeeKes, 13);
    assert.equal(quote.netPayoutKes, 587);

    // First withdrawal succeeds (600 reserved -> payout failed -> restored)
    const wd1 = await requestReferralWithdrawal({
      userId: ref.userId,
      mpesaPhone: '0712345678',
      amountKes: 600,
    });
    assert.equal(wd1.ok, true);
    assert.equal(getUserReferralDashboard({ userId: ref.userId }).finances.cashAvailableKes, 500);
    assert.equal(getUserReferralDashboard({ userId: ref.userId }).finances.cashReservedKes, 600);

    await settleWithdrawalOutcome({
      withdrawalId: wd1.withdrawal!.id,
      outcome: 'failed',
      resultDesc: 'Simulated Daraja failure',
      actorLabel: 'Test',
    });
    assert.equal(getUserReferralDashboard({ userId: ref.userId }).finances.cashAvailableKes, 1100);

    // Second withdrawal completes (500 reserved -> completed)
    const wd2 = await requestReferralWithdrawal({
      userId: ref.userId,
      mpesaPhone: '0712345678',
      amountKes: 500,
    });
    assert.equal(wd2.ok, true);
    await settleWithdrawalOutcome({
      withdrawalId: wd2.withdrawal!.id,
      outcome: 'completed',
      mpesaReceipt: 'UJK12345AB',
      actorLabel: 'Admin',
    });
    const afterPaid = getUserReferralDashboard({ userId: ref.userId });
    assert.equal(afterPaid.finances.cashWithdrawnKes, 500);
    assert.equal(afterPaid.finances.cashAvailableKes, 600);

    // Reverse the 800 commission when only 600 available => flagged_reconciliation, never negative!
    const store = loadReferralStore();
    const bigComm = store.commissions.find((c) => c.commissionType === 'school_first_purchase_pct')!;
    const rev = await reverseReferralCommission({
      commissionId: bigComm.id,
      reason: 'Customer refunded',
      actorLabel: 'Admin',
    });
    assert.equal(rev.ok, true);
    assert.equal(rev.status, 'flagged_reconciliation');
    assert.ok(getUserReferralDashboard({ userId: ref.userId }).finances.cashAvailableKes >= 0);
  } finally {
    cleanup();
  }
});

test('18-20. Cross-user isolation, admin rate change, concurrent double-commission lock & CSV neutralization', async () => {
  const cleanup = withIsolatedStore('s18-20');
  try {
    const uA = await ensureUserReferralProfile({ userId: 'u_a', name: 'Teacher A' });
    const uB = await ensureUserReferralProfile({ userId: 'u_b', name: '=CMD() Evil' });

    // Cross-user isolation
    await claimReferralAttribution({
      referredUserId: 'u_child_a',
      referralCode: uA.referralCode,
      source: 'link',
    });
    assert.equal(getUserReferralDashboard({ userId: uB.userId }).referrals.length, 0);
    assert.equal(getUserReferralDashboard({ userId: uA.userId }).referrals.length, 1);

    // Admin rate change reflected immediately
    await updateReferralConfigAdmin(
      { teacherFirstPurchaseCommissionPct: 12, teacherFirstPurchaseCreditKes: 40 },
      { userId: 'admin_1', label: 'Super Admin' }
    );

    // Concurrent purchase callbacks on SAME transaction must never double-credit
    const [r1, r2, r3] = await Promise.all([
      processQualifyingPurchaseEvent({ txId: 'tx_race', buyerUserId: 'u_child_a', grossPurchaseKes: 1000 }),
      processQualifyingPurchaseEvent({ txId: 'tx_race', buyerUserId: 'u_child_a', grossPurchaseKes: 1000 }),
      processQualifyingPurchaseEvent({ txId: 'tx_race', buyerUserId: 'u_child_a', grossPurchaseKes: 1000 }),
    ]);
    const totalCredits = r1.creditIssuedKes + r2.creditIssuedKes + r3.creditIssuedKes;
    const totalComms = r1.commissionIssuedKes + r2.commissionIssuedKes + r3.commissionIssuedKes;
    assert.equal(totalCredits, 40);
    assert.equal(totalComms, 120);

    // CSV formula injection neutralized
    const csv = exportReferralsCsv('referrers');
    assert.ok(csv.includes("'=CMD()"));

    // Admin overview aggregates accurately
    const overview = getReferralAdminOverview();
    assert.equal(overview.counts.participants, 3);
    assert.equal(overview.finances.totalCreditsIssuedKes, 40);
  } finally {
    cleanup();
  }
});
