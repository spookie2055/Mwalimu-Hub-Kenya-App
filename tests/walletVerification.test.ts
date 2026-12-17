import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  MISMATCH_SUPPORT_MESSAGE,
  POLL_TIMEOUT_PENDING_MESSAGE,
  WAITING_FOR_PIN_MESSAGE,
  WALLET_MAX_AMOUNT_KES,
  WALLET_MIN_AMOUNT_KES,
  WALLET_POLL_INTERVAL_MS,
  WALLET_POLL_TIMEOUT_MS,
  formatWalletFailureReason,
  mapWalletTopupError,
  maskKenyanPhone,
  normalizeWalletLedgerRow,
  normalizeWalletPhone,
  normalizeWalletTxnRow,
  normalizeWalletTxnStatus,
  pollWalletTxnUntilSettled,
  validateTopUpAmount,
} from '../src/lib/walletBackend';
import { isHeadTeacher } from '../src/lib/teachHelpers';
import { lookupCareerProfile } from '../src/lib/careerCatalog';
import {
  buildFullYearLearnerAnalysis,
  buildLearnerPersonalAnalysis,
  buildWafulaCareerGuidance,
  computeKnecPathwayPercentages,
} from '../src/lib/resultsAnalysis';
import {
  SAFARICOM_PRODUCTION_BASE_URL,
  SAFARICOM_SANDBOX_BASE_URL,
  getDarajaBaseUrl,
  getDarajaConfig,
  getDarajaEndpoints,
  resolveDarajaEnvironment,
} from '../server/daraja';
import { isSafeApkUrl } from '../src/lib/appVersion';
import type { UserProfile } from '../src/types/app';

function makeProfile(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: 'user-1',
    username: 'user1',
    name: 'Test User',
    role: 'teacher',
    assign: null,
    must_change: false,
    school_id: 'school-1',
    photo: null,
    trole: null,
    cgrade: null,
    learner_id: null,
    ...overrides,
  };
}

test('Role visibility guard: Head Teacher only (hidden for teachers, learners, DOS, non-head staff)', () => {
  assert.equal(isHeadTeacher(makeProfile({ role: 'admin' })), true);
  assert.equal(isHeadTeacher(makeProfile({ role: 'head' as UserProfile['role'] })), true);
  assert.equal(isHeadTeacher(makeProfile({ role: 'teacher', trole: 'subject' })), false);
  assert.equal(isHeadTeacher(makeProfile({ role: 'teacher', trole: 'class' })), false);
  assert.equal(
    isHeadTeacher(makeProfile({ role: 'teacher', trole: 'dos' as UserProfile['trole'] })),
    false
  );
  assert.equal(isHeadTeacher(makeProfile({ role: 'student' })), false);
  assert.equal(isHeadTeacher(null), false);
});

test('Kenyan phone normalization accepts 07..., 01..., +254..., 254... and rejects invalid formats', () => {
  assert.deepEqual(normalizeWalletPhone('0712345678'), {
    ok: true,
    phone: '+254712345678',
    local10: '0712345678',
  });
  assert.deepEqual(normalizeWalletPhone('0112 345 678'), {
    ok: true,
    phone: '+254112345678',
    local10: '0112345678',
  });
  assert.deepEqual(normalizeWalletPhone('+254712345678'), {
    ok: true,
    phone: '+254712345678',
    local10: '0712345678',
  });
  assert.deepEqual(normalizeWalletPhone('254712345678'), {
    ok: true,
    phone: '+254712345678',
    local10: '0712345678',
  });

  assert.equal(normalizeWalletPhone('0812345678').ok, false);
  assert.equal(normalizeWalletPhone('12345').ok, false);
  assert.equal(normalizeWalletPhone('+12025550123').ok, false);
  assert.equal(normalizeWalletPhone('').ok, false);
});

test('Kenyan phone masking formats cleanly as "07XX XXX 123"', () => {
  assert.equal(maskKenyanPhone('0712345123'), '07XX XXX 123');
  assert.equal(maskKenyanPhone('+254712345123'), '07XX XXX 123');
  assert.equal(maskKenyanPhone('0112345789'), '01XX XXX 789');
  assert.equal(maskKenyanPhone('07XX XXX 123'), '07XX XXX 123');
  assert.equal(maskKenyanPhone(''), '—');
});

test('Whole-shilling top-up amount validation (1 to 250,000)', () => {
  assert.equal(WALLET_MIN_AMOUNT_KES, 1);
  assert.equal(WALLET_MAX_AMOUNT_KES, 250_000);
  assert.deepEqual(validateTopUpAmount(1), { ok: true, amount: 1 });
  assert.deepEqual(validateTopUpAmount('10'), { ok: true, amount: 10 });
  assert.deepEqual(validateTopUpAmount(250_000), { ok: true, amount: 250_000 });

  assert.equal(validateTopUpAmount(0).ok, false);
  assert.equal(validateTopUpAmount(-50).ok, false);
  assert.equal(validateTopUpAmount(10.5).ok, false);
  assert.equal(validateTopUpAmount(250_001).ok, false);
  assert.equal(validateTopUpAmount('abc').ok, false);
  assert.equal(validateTopUpAmount('').ok, false);
});

test('Friendly error code mapping covers all Edge Function codes without exposing secret names', () => {
  const codes = [
    'not_signed_in',
    'head_only',
    'not_configured',
    'bad_amount',
    'bad_phone',
    'pending',
    'daraja_auth',
    'daraja_rejected',
  ] as const;

  for (const code of codes) {
    const mapped = mapWalletTopupError(code, undefined);
    assert.ok(mapped.message.length > 10, `Missing friendly copy for ${code}`);
  }

  // Ensure not_configured does not reveal internal missing secret names
  const notCfg = mapWalletTopupError(
    'not_configured',
    'Missing DARAJA_CONSUMER_KEY, MPESA_PASSKEY'
  );
  assert.equal(notCfg.code, 'not_configured');
  assert.equal(notCfg.message.includes('DARAJA_CONSUMER_KEY'), false);
  assert.equal(notCfg.message.includes('MPESA_PASSKEY'), false);
});

test('Transaction status normalization & ledger row normalization', () => {
  assert.equal(normalizeWalletTxnStatus('success'), 'success');
  assert.equal(normalizeWalletTxnStatus('pending'), 'pending');
  assert.equal(normalizeWalletTxnStatus('cancelled'), 'cancelled');
  assert.equal(normalizeWalletTxnStatus('timed_out'), 'timed_out');
  assert.equal(normalizeWalletTxnStatus('failed'), 'failed');
  assert.equal(normalizeWalletTxnStatus('mismatch'), 'mismatch');

  const txn = normalizeWalletTxnRow({
    id: 'txn-1',
    amount: 500,
    phone: '+254712345123',
    status: 'success',
    mpesa_receipt: 'SGH123XYZ9',
    created_at: '2026-12-15T00:00:00Z',
  });
  assert.equal(txn.amountKes, 500);
  assert.equal(txn.phoneMasked, '07XX XXX 123');
  assert.equal(txn.receipt, 'SGH123XYZ9');
  assert.equal(txn.status, 'success');

  const credit = normalizeWalletLedgerRow({
    id: 42,
    entry_type: 'credit',
    amount: 500,
    description: 'M-Pesa Top-up',
  });
  assert.equal(credit.direction, 'credit');
  assert.equal(credit.signedAmountKes, 500);

  const debit = normalizeWalletLedgerRow({
    id: 43,
    entry_type: 'debit',
    amount: 120,
    description: 'Bulk SMS dispatch',
  });
  assert.equal(debit.direction, 'debit');
  assert.equal(debit.signedAmountKes, -120);
});

test('Polling checks every 3s for up to 2m and handles pending, success, cancelled, failed, mismatch states accurately', async () => {
  assert.equal(WALLET_POLL_INTERVAL_MS, 3000);
  assert.equal(WALLET_POLL_TIMEOUT_MS, 120_000);
  assert.ok(WAITING_FOR_PIN_MESSAGE.includes('Check your phone'));
  assert.ok(POLL_TIMEOUT_PENDING_MESSAGE.includes('We have not received confirmation yet'));
  assert.ok(MISMATCH_SUPPORT_MESSAGE.includes('contact support'));

  // 1. Transitions from pending -> success only when status is 'success'
  let calls = 0;
  const resSuccess = await pollWalletTxnUntilSettled({
    txnId: 't-success',
    intervalMs: 5,
    maxDurationMs: 200,
    fetchTxn: async () => {
      calls += 1;
      return normalizeWalletTxnRow({
        id: 't-success',
        amount: 100,
        phone: '0712345123',
        status: calls >= 2 ? 'success' : 'pending',
        mpesa_receipt: calls >= 2 ? 'QWE999888' : null,
      });
    },
  });
  assert.equal(resSuccess.outcome, 'terminal');
  if (resSuccess.outcome === 'terminal') {
    assert.equal(resSuccess.txn.status, 'success');
    assert.equal(resSuccess.txn.receipt, 'QWE999888');
  }

  // 2. Cancelled, failed, mismatch, timed_out return exact terminal states (never 'success')
  for (const terminal of ['cancelled', 'failed', 'mismatch', 'timed_out'] as const) {
    const res = await pollWalletTxnUntilSettled({
      txnId: `t-${terminal}`,
      intervalMs: 5,
      maxDurationMs: 200,
      fetchTxn: async () =>
        normalizeWalletTxnRow({
          id: `t-${terminal}`,
          amount: 100,
          phone: '0712345123',
          status: terminal,
        }),
    });
    assert.equal(res.outcome, 'terminal');
    if (res.outcome === 'terminal') {
      assert.equal(res.txn.status, terminal);
    }
  }

  // 3. Stays pending past maxDurationMs -> returns timed_out_pending (never fakes success)
  const resTimeout = await pollWalletTxnUntilSettled({
    txnId: 't-pending-forever',
    intervalMs: 10,
    maxDurationMs: 25,
    fetchTxn: async () =>
      normalizeWalletTxnRow({
        id: 't-pending-forever',
        amount: 100,
        phone: '0712345123',
        status: 'pending',
      }),
  });
  assert.equal(resTimeout.outcome, 'timed_out_pending');
});

test('Wafula naming & career guidance: zero "Wafila", no client pay-callback calls, Wafula provides career guidance', () => {
  const root = process.cwd();
  const wafilaHits = execSync(
    'grep -rni "wafila" src public index.html server.ts || true',
    { cwd: root, encoding: 'utf8' }
  ).trim();
  assert.equal(wafilaHits, '', `Unexpected "Wafila" references found:\n${wafilaHits}`);

  const callbackHits = execSync(
    'grep -rn "pay-callback" src || true',
    { cwd: root, encoding: 'utf8' }
  ).trim();
  assert.equal(callbackHits, '', `Frontend must never call pay-callback:\n${callbackHits}`);

  const analysis = buildLearnerPersonalAnalysis(
    {
      examId: 'ex1',
      title: 'Term 2 End Term',
      totalPoints: 28,
      meanMark: 76,
      meanLevel: 'EE2',
      subjects: [
        { code: 'MAT', absent: false, mark: 88, level: 'EE2', points: 7, category: 'EE' },
        { code: 'INT_SCI', absent: false, mark: 82, level: 'EE2', points: 7, category: 'EE' },
        { code: 'ENG', absent: false, mark: 58, level: 'ME1', points: 6, category: 'ME' },
      ],
    },
    []
  );
  const career = buildWafulaCareerGuidance(analysis, 'Mark');
  assert.ok(career.headline.includes('Wafula'));
  assert.ok(career.pathway.includes('STEM'));
  assert.ok(career.careers.length > 0);
});

test('Static security check: no hardcoded M-Pesa / service_role / pay-callback secrets in frontend bundle source', () => {
  const srcFiles = execSync('find src -type f', { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /DARAJA_CONSUMER|MPESA_PASSKEY|MPESA_SHORTCODE|SUPABASE_SERVICE_ROLE_KEY/i.test(content),
      false,
      `Secret variable referenced in client file: ${file}`
    );
  }
});

test('KNEC KJSEA pathway percentages calculate Arts & Sports, Social Science, and STEM scores accurately', () => {
  const pathways = computeKnecPathwayPercentages([
    { code: 'ENG', mark: 72, points: 7 },
    { code: 'KIS', mark: 68, points: 6 },
    { code: 'SST', mark: 70, points: 7 },
    { code: 'MAT', mark: 84, points: 8 },
    { code: 'INT', mark: 80, points: 7 },
    { code: 'AGR', mark: 76, points: 7 },
    { code: 'CAS', mark: 64, points: 6 },
  ]);

  assert.equal(pathways.stem.pct, 80);
  assert.equal(pathways.socialScience.pct, 70);
  assert.equal(pathways.artsSports.pct, 64);
  assert.equal(pathways.topPathway?.key, 'stem');
});

test('Full-year all-exams trend detects subject drop across exams and generates Wafula coaching alert', () => {
  const yearAnalysis = buildFullYearLearnerAnalysis(
    [
      {
        examId: 'ex-t1',
        title: 'Term 1 Opener',
        dateMs: Date.UTC(2026, 1, 15),
        totalPoints: 34,
        meanMark: 74,
        subjects: [
          { code: 'MAT', mark: 82, points: 8 },
          { code: 'ENG', mark: 66, points: 6 },
        ],
      },
      {
        examId: 'ex-t2',
        title: 'Term 2 Mid-Term',
        dateMs: Date.UTC(2026, 5, 18),
        totalPoints: 30,
        meanMark: 68,
        subjects: [
          { code: 'MAT', mark: 64, points: 6 },
          { code: 'ENG', mark: 72, points: 7 },
        ],
      },
    ],
    '2026',
    'Amina'
  );

  assert.equal(yearAnalysis.yearLabel, '2026');
  assert.equal(yearAnalysis.examCount, 2);
  assert.equal(yearAnalysis.droppingSubjects.length, 1);
  assert.equal(yearAnalysis.droppingSubjects[0].code, 'MAT');
  assert.ok(
    yearAnalysis.wafulaStatements.some(
      (msg) => msg.includes('MAT') && msg.includes('drop') && msg.includes('Amina')
    )
  );
  assert.equal(yearAnalysis.improvingSubjects[0].code, 'ENG');
});

test('Platform Admin wallet errors never show head_only restriction and career explorer returns rich detail', () => {
  const mappedAdmin = mapWalletTopupError('head_only', 'head_only', { isAdmin: true });
  assert.equal(mappedAdmin.message.toLowerCase().includes('only the head teacher'), false);

  const career = lookupCareerProfile('Software & Data Engineering', 'STEM Pathway');
  assert.equal(career.title, 'Software & Data Engineering');
  assert.ok(career.kenyanInstitutions.length > 0);
  assert.ok(career.starterSteps.length > 0);

  const apkPath = path.join(process.cwd(), 'public', 'mwalimu-hub.apk');
  assert.equal(fs.existsSync(apkPath), true, 'Expected public/mwalimu-hub.apk on disk');
  const fd = fs.openSync(apkPath, 'r');
  const header = Buffer.alloc(4);
  fs.readSync(fd, header, 0, 4, 0);
  fs.closeSync(fd);
  assert.equal(header[0], 0x50); // P
  assert.equal(header[1], 0x4b); // K

  const unresolved = formatWalletFailureReason('Failed due to an unresolved reason type.');
  assert.ok(unresolved.includes('Safaricom'));
  assert.ok(unresolved.toLowerCase().includes('no m-pesa pin prompt'));
  const rejectedUnresolved = mapWalletTopupError(
    'daraja_rejected',
    'Failed due to an unresolved reason type.'
  );
  assert.equal(rejectedUnresolved.code, 'daraja_rejected');
  assert.ok(rejectedUnresolved.message.toLowerCase().includes('no m-pesa pin prompt'));
  const schoolReq = mapWalletTopupError('school_required');
  assert.ok(schoolReq.message.toLowerCase().includes('select a school'));
  const schoolWithActive = mapWalletTopupError('school_required', 'School mismatch from backend', {
    isAdmin: true,
    hasSchoolId: true,
  });
  assert.equal(schoolWithActive.message, 'School mismatch from backend');
  const adminMissingCfg = mapWalletTopupError('not_configured', undefined, {
    isAdmin: true,
    missing: ['MPESA_PASSKEY'],
  });
  assert.ok(adminMissingCfg.message.includes('MPESA_PASSKEY'));
  const timeoutMsg = formatWalletFailureReason('1037 DS timeout user cannot be reached');
  assert.ok(timeoutMsg.toLowerCase().includes('timed out'));
});

test('Safaricom Daraja production URLs and credential resolution match Go-Live endpoints', () => {
  const prodEndpoints = getDarajaEndpoints({ MPESA_ENV: 'production' });
  assert.equal(prodEndpoints.environment, 'production');
  assert.equal(prodEndpoints.baseUrl, SAFARICOM_PRODUCTION_BASE_URL);
  assert.equal(
    prodEndpoints.oauthTokenUrl,
    'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials'
  );
  assert.equal(
    prodEndpoints.stkPushUrl,
    'https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest'
  );
  assert.equal(
    prodEndpoints.stkPushQueryUrl,
    'https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query'
  );

  // Live shortcode without MPESA_ENV auto-routes to production rather than sandbox
  assert.equal(resolveDarajaEnvironment({ MPESA_SHORTCODE: '400200' }), 'production');
  assert.equal(getDarajaBaseUrl({ MPESA_ENV: 'live', MPESA_SHORTCODE: '400200' }), SAFARICOM_PRODUCTION_BASE_URL);

  // Explicit sandbox or sandbox test shortcode 174379 resolves cleanly to sandbox
  assert.equal(resolveDarajaEnvironment({ MPESA_SHORTCODE: '174379' }), 'sandbox');
  assert.equal(getDarajaBaseUrl({ MPESA_ENV: 'sandbox' }), SAFARICOM_SANDBOX_BASE_URL);

  const cfg = getDarajaConfig({
    DARAJA_CONSUMER_KEY: 'live-key',
    DARAJA_CONSUMER_SECRET: 'live-secret',
    DARAJA_SHORTCODE: '600988',
    DARAJA_PASSKEY: 'live-passkey',
  });
  assert.equal(cfg.isConfigured, true);
  assert.equal(cfg.environment, 'production');
  assert.equal(cfg.endpoints.stkPushUrl, 'https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest');
  assert.deepEqual(cfg.missing, []);

  // Wrapping quotes and common Safaricom portal alias names are stripped cleanly
  const quotedAliasCfg = getDarajaConfig({
    MPESA_KEY: ' "quoted-key" ',
    MPESA_SECRET: "'quoted-secret'",
    MPESA_PAYBILL: '400200',
    LIPA_NA_MPESA_PASSKEY: '"quoted-passkey"',
  });
  assert.equal(quotedAliasCfg.isConfigured, true);
  assert.equal(quotedAliasCfg.consumerKey, 'quoted-key');
  assert.equal(quotedAliasCfg.consumerSecret, 'quoted-secret');
  assert.equal(quotedAliasCfg.shortcode, '400200');
  assert.equal(quotedAliasCfg.passkey, 'quoted-passkey');

  // Admin sees exact OAuth diagnostic on daraja_auth while non-admin sees safe generic copy
  const adminDarajaAuth = mapWalletTopupError(
    'daraja_auth',
    'Safaricom Daraja OAuth failed (production, HTTP 400 · 400.008.01): Invalid Authentication passed',
    { isAdmin: true }
  );
  assert.ok(adminDarajaAuth.message.includes('400.008.01'));
  assert.ok(adminDarajaAuth.message.includes('MPESA_ENV=production'));
  const userDarajaAuth = mapWalletTopupError(
    'daraja_auth',
    'Safaricom Daraja OAuth failed (production, HTTP 400 · 400.008.01): Invalid Authentication passed',
    { isAdmin: false }
  );
  assert.equal(userDarajaAuth.message.includes('400.008.01'), false);
});

test('Free hosting domains work without paid custom domain and Install App buttons are removed from app screens', () => {
  assert.equal(
    isSafeApkUrl('https://mwalimuhubkenya.co.ke/mwalimu-hub.apk'),
    'https://mwalimuhubkenya.co.ke/mwalimu-hub.apk'
  );
  assert.equal(
    isSafeApkUrl('https://mwalimu-hub.onrender.com/mwalimu-hub.apk'),
    'https://mwalimu-hub.onrender.com/mwalimu-hub.apk'
  );
  assert.equal(
    isSafeApkUrl('https://ais-pre-example.europe-west3.run.app/mwalimu-hub.apk'),
    'https://ais-pre-example.europe-west3.run.app/mwalimu-hub.apk'
  );
  assert.equal(
    isSafeApkUrl('https://mwalimuhub.pages.dev/mwalimu-hub.apk'),
    'https://mwalimuhub.pages.dev/mwalimu-hub.apk'
  );
  assert.equal(isSafeApkUrl('http://127.0.0.1:3000/mwalimu-hub.apk'), null);

  const installHits = execSync(
    'grep -rn "<PWAInstallButton" src/screens src/components || true',
    { cwd: process.cwd(), encoding: 'utf8' }
  ).trim();
  assert.equal(installHits, '', `Install App buttons should not appear on app screens:\n${installHits}`);
});



