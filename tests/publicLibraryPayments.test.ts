import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker/index.js';

const CALLBACK_SECRET = 'cb_secret_test_token_1234567890';

const DARAJA_ENV = {
  ASSETS: {
    async fetch() {
      return new Response('<html>SPA</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    },
  },
  SUPABASE_URL: 'https://testproj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'srv_test_secret_key_value_1234567890abcdef',
  SUPABASE_ANON_KEY: 'anon_test_public_key_value_1234567890abcdef',
  MPESA_ENV: 'sandbox',
  MPESA_CONSUMER_KEY: 'daraja_key_test',
  MPESA_CONSUMER_SECRET: 'daraja_secret_test',
  MPESA_SHORTCODE: '174379',
  MPESA_PASSKEY: 'daraja_passkey_test',
  MPESA_CALLBACK_URL: 'https://mwalimuhubtool.online/api/public-library/mpesa/callback',
  MPESA_CALLBACK_SECRET: CALLBACK_SECRET,
};

const PAID_RESOURCE_ID = '22222222-2222-4222-8222-222222222222';

function createHarness() {
  const state = {
    resources: [
      {
        id: PAID_RESOURCE_ID,
        slug: 'grade-8-integrated-science-term-1',
        previous_slugs: [],
        seller_user_id: 'teacher_1',
        seller_name: 'Mwalimu Grace',
        title: 'Grade 8 Integrated Science Term 1',
        short_description: 'CBC scheme and notes.',
        full_description: 'Complete term 1 package.',
        category: 'schemes_of_work',
        audience: 'teaching',
        grade_level: 'Grade 8',
        learning_area: 'Integrated Science',
        term: 'Term 1',
        academic_year: '2026',
        access_model: 'paid_read',
        price_kes: 250,
        is_downloadable: false,
        full_content_text: 'Full protected science scheme content.',
        file_storage_name: 'sci.pdf',
        file_name: 'sci.pdf',
        file_mime_type: 'application/pdf',
        is_published: true,
        verification_status: 'verified',
        created_at: '2026-12-01T08:00:00.000Z',
        updated_at: '2026-12-01T08:00:00.000Z',
      },
    ] as Array<Record<string, unknown>>,
    accounts: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    purchases: [] as Array<Record<string, unknown>>,
    events: [] as Array<Record<string, unknown>>,
    creditCalls: 0,
    stkPushCalls: [] as Array<Record<string, unknown>>,
    stkQueryResult: { ResultCode: '1032', ResultDesc: 'Pending' } as Record<string, unknown>,
    stkPushShouldFail: false,
    stkCounter: 1,
    taxConfig: { key: 'tax_config', value: { taxPercent: 15 }, updated_at: '2026-12-01T00:00:00.000Z', updated_by: 'system' },
  };

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  const matchFilter = (row: Record<string, unknown>, key: string, raw: string) => {
    if (raw.startsWith('eq.')) return String(row[key] ?? '') === raw.slice(3);
    if (raw.startsWith('neq.')) return String(row[key] ?? '') !== raw.slice(4);
    if (raw.startsWith('ilike.')) return String(row[key] ?? '').toLowerCase() === raw.slice(6).toLowerCase();
    return true;
  };

  const filterRows = (rows: Array<Record<string, unknown>>, params: URLSearchParams) => {
    let out = [...rows];
    for (const [k, v] of params.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        const parts = v.replace(/^\(/, '').replace(/\)$/, '').split(',');
        out = out.filter((r) =>
          parts.some((expr) => {
            const m = expr.match(/^([^.]+)\.(eq|ilike)\.(.+)$/);
            if (!m) return false;
            return m[2] === 'eq'
              ? String(r[m[1]] ?? '') === m[3]
              : String(r[m[1]] ?? '').toLowerCase() === m[3].toLowerCase();
          })
        );
        continue;
      }
      out = out.filter((r) => matchFilter(r, k, v));
    }
    const limit = Number(params.get('limit'));
    if (Number.isFinite(limit) && limit > 0) out = out.slice(0, limit);
    return out;
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const reqUrl = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    const bodyJson = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    // Mock Safaricom Daraja OAuth
    if (reqUrl.hostname.includes('safaricom.co.ke') && reqUrl.pathname.includes('/oauth/')) {
      return json({ access_token: 'mock_daraja_oauth_token', expires_in: '3599' });
    }

    // Mock Safaricom Daraja STK Push
    if (reqUrl.hostname.includes('safaricom.co.ke') && reqUrl.pathname.includes('/stkpush/v1/processrequest')) {
      state.stkPushCalls.push(bodyJson);
      if (state.stkPushShouldFail) {
        return json({ errorMessage: 'Invalid phone number' }, 400);
      }
      const seq = state.stkCounter++;
      return json({
        MerchantRequestID: `MR-${seq}`,
        CheckoutRequestID: `ws_CO_TEST_${seq}`,
        ResponseCode: '0',
        ResponseDescription: 'Success. Request accepted for processing',
        CustomerMessage: 'Success. Request accepted for processing',
      });
    }

    // Mock Safaricom Daraja STK Push Query
    if (reqUrl.hostname.includes('safaricom.co.ke') && reqUrl.pathname.includes('/stkpushquery/v1/query')) {
      return json(state.stkQueryResult);
    }

    // Mock Supabase RPC
    if (reqUrl.pathname === '/rest/v1/rpc/credit_public_library_sale_atomic') {
      state.creditCalls += 1;
      return json({ ok: true });
    }

    // Mock Supabase REST tables
    if (reqUrl.pathname.startsWith('/rest/v1/')) {
      const table = reqUrl.pathname.slice('/rest/v1/'.length);
      if (table === 'public_library_config') {
        return json([state.taxConfig]);
      }
      if (table === 'public_library_events') {
        if (method === 'POST') {
          state.events.push(bodyJson);
          return new Response(null, { status: 201 });
        }
        return json(state.events);
      }

      const storeMap: Record<string, Array<Record<string, unknown>>> = {
        public_library_resources: state.resources,
        public_library_reader_accounts: state.accounts,
        public_library_reader_sessions: state.sessions,
        public_library_purchases: state.purchases,
      };
      const rows = storeMap[table];
      if (!rows) return json([]);

      if (method === 'GET') {
        return json(filterRows(rows, reqUrl.searchParams));
      }
      if (method === 'POST') {
        const created = {
          created_at: new Date().toISOString(),
          ...bodyJson,
        };
        rows.unshift(created);
        return new Response(JSON.stringify([created]), { status: 201, headers: { 'Content-Type': 'application/json' } });
      }
      if (method === 'PATCH') {
        const matched = filterRows(rows, reqUrl.searchParams);
        const updated: Array<Record<string, unknown>> = [];
        for (const r of matched) {
          Object.assign(r, bodyJson);
          updated.push({ ...r });
        }
        return json(updated);
      }
      if (method === 'DELETE') {
        const matched = new Set(filterRows(rows, reqUrl.searchParams));
        const kept = rows.filter((r) => !matched.has(r));
        rows.length = 0;
        rows.push(...kept);
        return new Response(null, { status: 204 });
      }
    }

    return json({ error: `Unmocked fetch: ${reqUrl.toString()}` }, 500);
  };

  return { state, fakeFetch };
}

test('No school/teacher wallet fallback remains in Public Library screens', () => {
  const libScreen = fs.readFileSync(path.resolve('src/screens/PublicLibraryScreen.tsx'), 'utf8');
  const detailScreen = fs.readFileSync(path.resolve('src/screens/PublicResourceDetailScreen.tsx'), 'utf8');
  assert.ok(!libScreen.includes('invokeWalletTopup'), 'PublicLibraryScreen must not invoke wallet top-up');
  assert.ok(!detailScreen.includes('invokeWalletTopup'), 'PublicResourceDetailScreen must not invoke wallet top-up');
});

test('Public Library auth separation, session restore, expiry handling, and logout stay self-contained', async () => {
  const { fakeFetch } = createHarness();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // Register independent reader account
    const reg = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Reader One', email: 'reader1@example.com', password: 'password123' }),
      }),
      DARAJA_ENV
    );
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { sessionToken: string; account: { email: string } };
    assert.equal(regBody.account.email, 'reader1@example.com');

    // Refresh restores session
    const me = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/me', {
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      DARAJA_ENV
    );
    assert.equal(me.status, 200);

    // Invalid/expired token returns 401 on /auth/me AND /checkout (never creates orphan guest purchase)
    const badCheckout = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-public-lib-token': 'expired_token_value' },
        body: JSON.stringify({ phone: '0712345678' }),
      }),
      DARAJA_ENV
    );
    assert.equal(badCheckout.status, 401);
    const badBody = (await badCheckout.json()) as { code: string };
    assert.equal(badBody.code, 'reader_session_expired');

    // Logout clears session cleanly
    const out = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/logout', {
        method: 'POST',
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      DARAJA_ENV
    );
    assert.equal(out.status, 200);

    const afterOut = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/me', {
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      DARAJA_ENV
    );
    assert.equal(afterOut.status, 401);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Daraja STK Push enforces authoritative price, idempotency, pending gate, callback security, amount check, and single atomic credit', async () => {
  const { state, fakeFetch } = createHarness();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // Sign in Reader A and Reader B
    const regA = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Reader A', email: 'a@example.com', password: 'password123' }),
      }),
      DARAJA_ENV
    );
    const { sessionToken: tokenA } = (await regA.json()) as { sessionToken: string };

    const regB = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Reader B', email: 'b@example.com', password: 'password123' }),
      }),
      DARAJA_ENV
    );
    const { sessionToken: tokenB } = (await regB.json()) as { sessionToken: string };

    // Checkout attempts to tamper price to KES 1 — backend MUST charge authoritative KES 250
    const ck1 = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-public-lib-token': tokenA,
          'Idempotency-Key': 'idem-key-attempt-001',
        },
        body: JSON.stringify({ phone: '0712345678', amount: 1, priceKes: 1 }),
      }),
      DARAJA_ENV
    );
    assert.equal(ck1.status, 200);
    const ck1Body = (await ck1.json()) as { checkoutRequestId: string; merchantRequestId: string; accessToken: string; amountKes: number };
    assert.equal(ck1Body.amountKes, 250);
    assert.equal(state.stkPushCalls.length, 1);
    assert.equal(state.stkPushCalls[0].Amount, 250);
    assert.ok(String(state.stkPushCalls[0].CallBackURL).includes(`token=${CALLBACK_SECRET}`));

    // Duplicate click with same Idempotency-Key reuses existing STK transaction
    const ckDup = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-public-lib-token': tokenA,
          'Idempotency-Key': 'idem-key-attempt-001',
        },
        body: JSON.stringify({ phone: '0712345678' }),
      }),
      DARAJA_ENV
    );
    assert.equal(ckDup.status, 200);
    const ckDupBody = (await ckDup.json()) as { reused: boolean; checkoutRequestId: string };
    assert.equal(ckDupBody.reused, true);
    assert.equal(ckDupBody.checkoutRequestId, ck1Body.checkoutRequestId);
    assert.equal(state.stkPushCalls.length, 1, 'Must not fire a second Daraja STK Push');

    // Duplicate click with DIFFERENT key within 90s for same phone+resource also dedupes
    const ckRecent = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-public-lib-token': tokenA,
          'Idempotency-Key': 'idem-key-attempt-002',
        },
        body: JSON.stringify({ phone: '0712345678' }),
      }),
      DARAJA_ENV
    );
    const ckRecentBody = (await ckRecent.json()) as { reused: boolean };
    assert.equal(ckRecentBody.reused, true);
    assert.equal(state.stkPushCalls.length, 1);

    // Access MUST stay locked (402) while pending
    const lockedViewer = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/viewer?token=${ck1Body.accessToken}`, {
        headers: { 'x-public-lib-token': tokenA },
      }),
      DARAJA_ENV
    );
    assert.equal(lockedViewer.status, 402);

    // Reader B cannot inspect Reader A's payment status
    const crossReaderStatus = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/purchases/${ck1Body.checkoutRequestId}/status`, {
        headers: { 'x-public-lib-token': tokenB },
      }),
      DARAJA_ENV
    );
    assert.equal(crossReaderStatus.status, 403);

    // Callback without secret token is rejected (403)
    const noTokenCb = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/mpesa/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: ck1Body.checkoutRequestId, ResultCode: 0 } } }),
      }),
      DARAJA_ENV
    );
    assert.equal(noTokenCb.status, 403);

    // Callback with wrong MerchantRequestID is rejected (403)
    const badMerchantCb = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/mpesa/callback?token=${CALLBACK_SECRET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Body: {
            stkCallback: {
              MerchantRequestID: 'WRONG-MERCHANT',
              CheckoutRequestID: ck1Body.checkoutRequestId,
              ResultCode: 0,
              CallbackMetadata: { Item: [{ Name: 'Amount', Value: 250 }, { Name: 'MpesaReceiptNumber', Value: 'QWE12345RT' }] },
            },
          },
        }),
      }),
      DARAJA_ENV
    );
    assert.equal(badMerchantCb.status, 403);

    // Callback with underpaid amount (KES 10 instead of 250) MUST NOT unlock
    const mismatchCb = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/mpesa/callback?token=${CALLBACK_SECRET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Body: {
            stkCallback: {
              MerchantRequestID: ck1Body.merchantRequestId,
              CheckoutRequestID: ck1Body.checkoutRequestId,
              ResultCode: 0,
              CallbackMetadata: { Item: [{ Name: 'Amount', Value: 10 }, { Name: 'MpesaReceiptNumber', Value: 'QWE12345RT' }] },
            },
          },
        }),
      }),
      DARAJA_ENV
    );
    assert.equal(mismatchCb.status, 200);
    assert.equal(state.creditCalls, 0, 'Underpaid callback must never credit seller');
    const stillLocked = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/viewer`, {
        headers: { 'x-public-lib-token': tokenA },
      }),
      DARAJA_ENV
    );
    assert.equal(stillLocked.status, 402);

    // Valid Daraja success callback unlocks & credits seller atomically once
    const goodCbPayload = JSON.stringify({
      Body: {
        stkCallback: {
          MerchantRequestID: ck1Body.merchantRequestId,
          CheckoutRequestID: ck1Body.checkoutRequestId,
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 250 },
              { Name: 'MpesaReceiptNumber', Value: 'UBC9X2K9LM' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    const okCb = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/mpesa/callback?token=${CALLBACK_SECRET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: goodCbPayload,
      }),
      DARAJA_ENV
    );
    assert.equal(okCb.status, 200);
    assert.equal(state.creditCalls, 1);

    // Replayed duplicate success callback must be idempotent (zero extra credits)
    const dupCb = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/mpesa/callback?token=${CALLBACK_SECRET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: goodCbPayload,
      }),
      DARAJA_ENV
    );
    assert.equal(dupCb.status, 200);
    assert.equal(state.creditCalls, 1);

    // Subsequent cancel callback must NEVER downgrade a verified purchase
    const lateCancel = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/mpesa/callback?token=${CALLBACK_SECRET}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Body: {
            stkCallback: {
              MerchantRequestID: ck1Body.merchantRequestId,
              CheckoutRequestID: ck1Body.checkoutRequestId,
              ResultCode: 1032,
              ResultDesc: 'Request cancelled by user',
            },
          },
        }),
      }),
      DARAJA_ENV
    );
    assert.equal(lateCancel.status, 200);
    assert.equal(state.purchases[0].status, 'verified');

    // Reader A can access resource; Reader B CANNOT
    const viewerA = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/viewer`, {
        headers: { 'x-public-lib-token': tokenA },
      }),
      DARAJA_ENV
    );
    assert.equal(viewerA.status, 200);

    const viewerB = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/viewer`, {
        headers: { 'x-public-lib-token': tokenB },
      }),
      DARAJA_ENV
    );
    assert.equal(viewerB.status, 402);

    // Reader B cannot hijack verified receipt via /verify-sms-code
    const hijackSms = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/verify-sms-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-public-lib-token': tokenB },
        body: JSON.stringify({ phone: '0799000111', mpesaCode: 'UBC9X2K9LM' }),
      }),
      DARAJA_ENV
    );
    assert.equal(hijackSms.status, 403);

    // Sign out and sign back in: purchase history persists & access stays unlocked
    await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/logout', {
        method: 'POST',
        headers: { 'x-public-lib-token': tokenA },
      }),
      DARAJA_ENV
    );
    const loginA2 = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/public-library/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.com', password: 'password123' }),
      }),
      DARAJA_ENV
    );
    const loginA2Body = (await loginA2.json()) as { sessionToken: string; purchases: Array<{ status: string; mpesaReceipt: string }> };
    assert.equal(loginA2Body.purchases.length, 1);
    assert.equal(loginA2Body.purchases[0].status, 'verified');
    assert.equal(loginA2Body.purchases[0].mpesaReceipt, 'UBC9X2K9LM');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Delayed callback reconciles via Daraja STK Query and failed/cancelled payments remain retryable', async () => {
  const { state, fakeFetch } = createHarness();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // Initiate checkout
    const ck = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-reconcile-001' },
        body: JSON.stringify({ phone: '0722000111' }),
      }),
      DARAJA_ENV
    );
    const ckBody = (await ck.json()) as { checkoutRequestId: string; accessToken: string };

    // Simulate user cancellation (1032) via Daraja query reconciliation
    state.stkQueryResult = { ResultCode: '1032', ResultDesc: 'Request cancelled by user' };
    const failedStatus = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/purchases/${ckBody.checkoutRequestId}/status?token=${ckBody.accessToken}`),
      DARAJA_ENV
    );
    const failedBody = (await failedStatus.json()) as { status: string; retryable: boolean; resultDesc: string };
    assert.equal(failedBody.status, 'failed');
    assert.equal(failedBody.retryable, true);
    assert.ok(failedBody.resultDesc.toLowerCase().includes('cancelled'));

    // Retry succeeds via delayed Daraja query reconciliation
    const ckRetry = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-reconcile-002' },
        body: JSON.stringify({ phone: '0722000111' }),
      }),
      DARAJA_ENV
    );
    const ckRetryBody = (await ckRetry.json()) as { checkoutRequestId: string; accessToken: string };
    state.stkQueryResult = { ResultCode: '0', ResultDesc: 'The service request is processed successfully.' };
    const okStatus = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/purchases/${ckRetryBody.checkoutRequestId}/status?token=${ckRetryBody.accessToken}`),
      DARAJA_ENV
    );
    const okBody = (await okStatus.json()) as { status: string; unlocked: boolean };
    assert.equal(okBody.status, 'verified');
    assert.equal(okBody.unlocked, true);
    assert.equal(state.creditCalls, 1);

    // Daraja gateway rejection returns retryable 502 without creating a paid record
    state.stkPushShouldFail = true;
    const rej = await worker.fetch(
      new Request(`https://mwalimuhubtool.online/api/public-library/resources/${PAID_RESOURCE_ID}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-reject-003' },
        body: JSON.stringify({ phone: '0733000222' }),
      }),
      DARAJA_ENV
    );
    assert.equal(rej.status, 502);
    const rejBody = (await rej.json()) as { retryable: boolean };
    assert.equal(rejBody.retryable, true);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
