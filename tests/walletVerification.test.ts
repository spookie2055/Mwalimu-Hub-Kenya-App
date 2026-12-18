import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  MISMATCH_SUPPORT_MESSAGE,
  NOT_CONFIGURED_MESSAGE,
  POLL_TIMEOUT_PENDING_MESSAGE,
  WAITING_FOR_PIN_MESSAGE,
  WALLET_MAX_AMOUNT_KES,
  WALLET_MIN_AMOUNT_KES,
  WALLET_POLL_INTERVAL_MS,
  WALLET_POLL_TIMEOUT_MS,
  WalletApiError,
  formatCouponHint,
  formatKes,
  formatWalletCallError,
  formatWalletFailureReason,
  formatWalletTxnKindLabel,
  maskKenyanPhone,
  normalizeCouponCodeInput,
  normalizeWalletCouponRow,
  normalizeWalletLedgerRow,
  normalizeWalletPhone,
  normalizeWalletTxnRow,
  normalizeWalletTxnStatus,
  parseWalletStatusPayload,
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

test('Test (a): Signed in as head teacher parses empty wallet cleanly (balance 0, empty txns & coupons)', () => {
  const parsed = parseWalletStatusPayload({
    ok: true,
    role: 'head',
    account: 'school',
    currency: 'KES',
    balance: 0,
    transactions: [],
    coupons: [],
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.role, 'head');
  assert.equal(parsed.account, 'school');
  assert.equal(parsed.balance, 0);
  assert.deepEqual(parsed.transactions, []);
  assert.deepEqual(parsed.coupons, []);
  assert.equal(formatKes(parsed.balance), 'KES 0');
});

test('Test (b): 401 / not_signed_in maps to "Your session expired. Sign in again" with Sign in action and polling stops immediately', async () => {
  const errMissingSession = formatWalletCallError({
    status: 401,
    code: 'not_signed_in',
    message: 'Please sign in again',
  });
  assert.equal(errMissingSession.requiresSignIn, true);
  assert.ok(errMissingSession.message.includes('Your session expired'));

  const err401 = formatWalletCallError({
    status: 401,
    code: '',
    message: 'Unauthorized',
  });
  assert.equal(err401.requiresSignIn, true);
  assert.equal(err401.message, 'Your session expired. Sign in again');

  // Polling must NOT retry in a loop on 401
  let pollCount = 0;
  const pollOutcome = await pollWalletTxnUntilSettled({
    txnId: 'txn-auth-expired',
    intervalMs: 5,
    maxDurationMs: 200,
    fetchStatusSnapshot: async () => {
      pollCount += 1;
      throw new WalletApiError(err401);
    },
  });
  assert.equal(pollOutcome.outcome, 'auth_error');
  assert.equal(pollCount, 1);

  const walletScreenSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/screens/teach/TeachWalletScreen.tsx'),
    'utf8'
  );
  assert.ok(walletScreenSrc.includes('errorInfo.requiresSignIn'));
  assert.ok(walletScreenSrc.includes('Sign in'));
});

test('Test (c): Failed calls format exact error messages, server messages first, support Code line, and top-up never enters pending', () => {
  // 403 not_allowed / head_only
  const err403 = formatWalletCallError({
    status: 403,
    code: 'head_only',
    message: 'Head only',
  });
  assert.equal(err403.message, 'Only the head teacher or a teacher can use the wallet');

  // 404 School wallet is not configured
  const err404 = formatWalletCallError({
    status: 404,
    code: 'not_found',
    message: 'School wallet is not configured',
  });
  assert.equal(err404.message, "This school's wallet is not set up yet");

  // 400 school_required -> platform owner sees school picker
  const errSchoolOwner = formatWalletCallError(
    { status: 400, code: 'school_required', message: 'Choose a school' },
    { isPlatformAdmin: true }
  );
  assert.equal(errSchoolOwner.requiresSchoolPicker, true);

  // 503 not_configured
  const err503 = formatWalletCallError({
    status: 503,
    code: 'not_configured',
    message: 'Missing secrets',
  });
  assert.equal(err503.message, NOT_CONFIGURED_MESSAGE);

  // 502 daraja_auth / daraja_rejected -> server message
  const err502 = formatWalletCallError({
    status: 502,
    code: 'daraja_rejected',
    message: 'Invalid phone number rejected by gateway',
  });
  assert.equal(err502.message, 'Invalid phone number rejected by gateway');

  // 429 pending / too_many_attempts -> server message
  const err429 = formatWalletCallError({
    status: 429,
    code: 'too_many_attempts',
    message: 'Too many invalid attempts. Try again in 10 minutes.',
  });
  assert.equal(err429.message, 'Too many invalid attempts. Try again in 10 minutes.');

  // Network failure
  const errNet = formatWalletCallError({
    status: 0,
    code: 'network_error',
    message: '',
    isNetworkError: true,
  });
  assert.equal(errNet.isNetworkError, true);
  assert.equal(errNet.message, 'No connection. Check your internet and tap Retry');

  // Anything else -> server message + Code: <status> <code>
  const errOther = formatWalletCallError({
    status: 400,
    code: 'bad_phone',
    message: 'Kenyan phone number must start with 07 or 254',
  });
  assert.equal(errOther.message, 'Kenyan phone number must start with 07 or 254');
  assert.equal(errOther.supportCodeLine, 'Code: 400 bad_phone');

  // Ensure MpesaTopUpSheet returns to form immediately when res.ok is false
  const sheetSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/wallet/MpesaTopUpSheet.tsx'),
    'utf8'
  );
  assert.ok(sheetSrc.includes('if (!res.ok) {\n      setPhase(\'form\');'));
});

test('Test (d): Teacher sees "My Wallet" only; Head sees "School Wallet"; Student sees no wallet', () => {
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

  const routerSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/RoleRouter.tsx'), 'utf8');
  const teachWalletIndex = routerSrc.indexOf('<Route path="wallet" element={<TeachWalletScreen />} />');
  const headOnlyGateIndex = routerSrc.indexOf("{(profile.role === 'admin'");
  const learnBlockIndex = routerSrc.indexOf("{profile.role === 'student'");
  assert.ok(teachWalletIndex !== -1, 'Expected /teach/wallet route');
  assert.ok(teachWalletIndex < headOnlyGateIndex, 'Teachers must be able to open /teach/wallet');
  assert.equal(routerSrc.slice(learnBlockIndex).includes('wallet'), false, 'Students must have no wallet route');

  const moreSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/screens/teach/TeachMoreScreen.tsx'),
    'utf8'
  );
  assert.ok(moreSrc.includes("label: isAdmin ? 'School Wallet' : 'My Wallet'"));
});

test('Kenyan phone normalization, masking ("0712 *** 678"), amount bounds, and KES formatting', () => {
  assert.deepEqual(normalizeWalletPhone('0712345678'), {
    ok: true,
    phone: '254712345678',
    local10: '0712345678',
  });
  assert.deepEqual(normalizeWalletPhone('0112 345 678'), {
    ok: true,
    phone: '254112345678',
    local10: '0112345678',
  });
  assert.deepEqual(normalizeWalletPhone('+254712345678'), {
    ok: true,
    phone: '254712345678',
    local10: '0712345678',
  });
  assert.equal(normalizeWalletPhone('0812345678').ok, false);
  assert.equal(normalizeWalletPhone('12345').ok, false);

  assert.equal(maskKenyanPhone('0712345678'), '0712 *** 678');
  assert.equal(maskKenyanPhone('+254712345678'), '0712 *** 678');
  assert.equal(maskKenyanPhone('0112345789'), '0112 *** 789');
  assert.equal(maskKenyanPhone(''), '—');

  assert.equal(formatKes(1000), 'KES 1,000');
  assert.equal(WALLET_MIN_AMOUNT_KES, 1);
  assert.equal(WALLET_MAX_AMOUNT_KES, 250_000);
  assert.deepEqual(validateTopUpAmount(500), { ok: true, amount: 500 });
  assert.equal(validateTopUpAmount(0).ok, false);
  assert.equal(validateTopUpAmount(10.5).ok, false);
});

test('Coupon code normalization, hint formatting, transaction kind labels, and status normalization', () => {
  assert.equal(normalizeCouponCodeInput(' mh-abc12-xyz90 '), 'MH-ABC12-XYZ90');
  assert.equal(normalizeCouponCodeInput('mhabc12xyz90'), 'MHABC12XYZ90');
  assert.equal(formatCouponHint('ABCD'), '…ABCD');
  assert.equal(formatWalletTxnKindLabel('topup'), 'Top-up');
  assert.equal(formatWalletTxnKindLabel('coupon_issue'), 'Coupon issued');
  assert.equal(formatWalletTxnKindLabel('coupon_redeem'), 'Coupon redeemed');
  assert.equal(formatWalletTxnKindLabel('coupon_refund'), 'Coupon refunded');

  const coupon = normalizeWalletCouponRow({
    id: 'cpn-1',
    code_hint: 'ABCD',
    amount: 250,
    status: 'active',
  });
  assert.equal(coupon.codeHint, 'ABCD');
  assert.equal(coupon.amountKes, 250);

  assert.equal(normalizeWalletTxnStatus('success'), 'success');
  assert.equal(normalizeWalletTxnStatus('timeout'), 'timed_out');
  assert.equal(normalizeWalletTxnStatus('cancelled'), 'cancelled');
  assert.equal(normalizeWalletTxnStatus('mismatch'), 'mismatch');

  const txn = normalizeWalletTxnRow({
    id: 'txn-1',
    kind: 'topup',
    amount: 500,
    phone: '254712345678',
    status: 'success',
    mpesa_receipt: 'SGH123XYZ9',
  });
  assert.equal(txn.phoneMasked, '0712 *** 678');
  assert.equal(txn.mpesaReceipt, 'SGH123XYZ9');

  const credit = normalizeWalletLedgerRow({ id: 1, entry_type: 'credit', amount: 500 });
  assert.equal(credit.signedAmountKes, 500);
});

test('Polling checks wallet-status every 3s for up to 2m and settles cleanly', async () => {
  assert.equal(WALLET_POLL_INTERVAL_MS, 3000);
  assert.equal(WALLET_POLL_TIMEOUT_MS, 120_000);
  assert.ok(WAITING_FOR_PIN_MESSAGE.includes('Check your phone'));
  assert.ok(POLL_TIMEOUT_PENDING_MESSAGE.includes('We have not received confirmation yet'));
  assert.ok(MISMATCH_SUPPORT_MESSAGE.includes('contact support'));

  let calls = 0;
  const resSuccess = await pollWalletTxnUntilSettled({
    txnId: 't-success',
    intervalMs: 5,
    maxDurationMs: 200,
    fetchStatusSnapshot: async () => {
      calls += 1;
      return {
        ok: true,
        role: 'head',
        account: 'school',
        currency: 'KES',
        balance: calls >= 2 ? 1500 : 1400,
        recentTopups: [],
        coupons: [],
        transactions: [
          normalizeWalletTxnRow({
            id: 't-success',
            kind: 'topup',
            amount: 100,
            phone: '0712345678',
            status: calls >= 2 ? 'success' : 'pending',
            mpesa_receipt: calls >= 2 ? 'QWE999888' : null,
          }),
        ],
      };
    },
  });
  assert.equal(resSuccess.outcome, 'terminal');
  if (resSuccess.outcome === 'terminal') {
    assert.equal(resSuccess.txn.status, 'success');
    assert.equal(resSuccess.snapshot?.balance, 1500);
  }

  const resTimeout = await pollWalletTxnUntilSettled({
    txnId: 't-pending-forever',
    intervalMs: 10,
    maxDurationMs: 25,
    fetchTxn: async () =>
      normalizeWalletTxnRow({
        id: 't-pending-forever',
        amount: 100,
        phone: '0712345678',
        status: 'pending',
      }),
  });
  assert.equal(resTimeout.outcome, 'timed_out_pending');
});

test('Static security check: ZERO Cloud Run wallet/mpesa routes, keys/secrets, safaricom URLs, or hand-built auth in wallet code', () => {
  const root = process.cwd();
  const srcFiles = execSync('find src -type f', { cwd: root, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);

  for (const file of srcFiles) {
    const content = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(/\/api\/wallet|\/api\/mpesa/i.test(content), false, `Old server route in ${file}`);
    assert.equal(/safaricom\.co\.ke/i.test(content), false, `Safaricom URL in ${file}`);
    assert.equal(
      /DARAJA_CONSUMER|MPESA_PASSKEY|MPESA_SHORTCODE|SUPABASE_SERVICE_ROLE_KEY/i.test(content),
      false,
      `Secret variable referenced in ${file}`
    );
  }

  const walletBackendSrc = fs.readFileSync(path.join(root, 'src/lib/walletBackend.ts'), 'utf8');
  assert.equal(walletBackendSrc.includes('callWallet'), true);
  assert.equal(/Authorization['"\s]*:|Bearer\s+/i.test(walletBackendSrc), false, 'callWallet must never hand-build Authorization header');

  const walletScreenSrc = fs.readFileSync(
    path.join(root, 'src/screens/teach/TeachWalletScreen.tsx'),
    'utf8'
  );
  assert.equal(/localStorage|sessionStorage/i.test(walletScreenSrc), false);
});

test('Wafula naming, KNEC pathways, career explorer, APK header, and hosting checks', () => {
  const root = process.cwd();
  const wafilaHits = execSync('grep -rni "wafila" src public index.html server.ts || true', {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  assert.equal(wafilaHits, '');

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
  assert.equal(yearAnalysis.droppingSubjects[0].code, 'MAT');

  const explorer = lookupCareerProfile('Software & Data Engineering', 'STEM Pathway');
  assert.ok(explorer.kenyanInstitutions.length > 0);
  assert.equal(formatWalletFailureReason('Request cancelled by user'), 'Request cancelled by user');

  assert.equal(
    isSafeApkUrl('https://mwalimuhubkenya.co.ke/mwalimu-hub.apk'),
    'https://mwalimuhubkenya.co.ke/mwalimu-hub.apk'
  );
  assert.equal(isSafeApkUrl('http://127.0.0.1:3000/mwalimu-hub.apk'), null);
});
