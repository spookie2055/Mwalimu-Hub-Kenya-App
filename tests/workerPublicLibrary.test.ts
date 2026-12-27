import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { isSearchCrawler } from '../src/lib/seo.ts';

const MOCK_ENV = {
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
};

function createFakeSupabase() {
  const state = {
    resources: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        slug: 'grade-7-maths-term-1',
        previous_slugs: ['old-grade-7-maths'],
        seller_user_id: 'teacher_1',
        seller_name: 'Mwalimu Jane',
        title: 'Grade 7 Mathematics Scheme of Work',
        short_description: 'Term 1 CBC scheme for Junior School.',
        full_description: 'Complete term 1 breakdown.',
        category: 'schemes_of_work',
        audience: 'teaching',
        grade_level: 'Grade 7',
        learning_area: 'Mathematics',
        term: 'Term 1',
        academic_year: '2026',
        product_type: 'digital_read',
        format: 'PDF',
        author_or_publisher: 'Mwalimu Jane',
        copyright_holder: 'Mwalimu Jane',
        access_model: 'free',
        price_kes: 0,
        is_downloadable: false,
        preview_text: 'Week 1: Whole numbers',
        full_content_text: 'Week 1 to 12 full scheme',
        file_storage_path: 'pub_test_1.pdf',
        file_name: 'grade-7-maths.pdf',
        file_mime_type: 'application/pdf',
        external_url: '',
        thumbnail_url: '',
        is_published: true,
        is_featured: true,
        verification_status: 'verified',
        verified_at: '2026-12-01T10:00:00.000Z',
        kicd_approved: false,
        kicd_approval_ref: '',
        is_sponsored: true,
        ad_type: 'sponsored',
        sponsor_label: 'Sponsored',
        view_count: 10,
        preview_count: 2,
        published_at: '2026-12-01T10:00:00.000Z',
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        slug: 'kcse-biology-revision-2026',
        previous_slugs: [],
        seller_user_id: 'teacher_1',
        seller_name: 'Mwalimu Jane',
        title: 'KCSE Biology Revision Notes 2026',
        short_description: 'Structured questions and answers.',
        full_description: 'Premium revision guide.',
        category: 'past_papers',
        audience: 'learning',
        grade_level: 'Form 4',
        learning_area: 'Biology',
        term: 'Term 2',
        academic_year: '2026',
        product_type: 'digital_read',
        format: 'PDF',
        author_or_publisher: 'Mwalimu Jane',
        copyright_holder: 'Mwalimu Jane',
        access_model: 'paid_read',
        price_kes: 150,
        is_downloadable: false,
        preview_text: 'Sample ecology question',
        full_content_text: 'Full KCSE Biology revision bank',
        file_storage_path: 'pub_test_paid.pdf',
        file_name: 'kcse-bio.pdf',
        file_mime_type: 'application/pdf',
        external_url: '',
        thumbnail_url: '',
        is_published: true,
        is_featured: false,
        verification_status: 'unverified',
        is_sponsored: false,
        ad_type: 'none',
        view_count: 4,
        preview_count: 1,
        published_at: '2026-12-02T10:00:00.000Z',
        created_at: '2026-12-02T10:00:00.000Z',
        updated_at: '2026-12-02T10:00:00.000Z',
      },
    ] as Array<Record<string, unknown>>,
    accounts: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<Record<string, unknown>>,
    purchases: [] as Array<Record<string, unknown>>,
    wallets: [] as Array<Record<string, unknown>>,
    salesLedger: [] as Array<Record<string, unknown>>,
    payouts: [] as Array<Record<string, unknown>>,
    platformPayouts: [] as Array<Record<string, unknown>>,
    events: [] as Array<Record<string, unknown>>,
    profiles: [
      { id: 'student_1', role: 'student', school_id: 'school_a', name: 'Amina' },
      { id: 'teacher_1', role: 'teacher', school_id: 'school_a', name: 'Mwalimu Jane' },
      { id: 'admin_a', role: 'admin', school_id: 'school_a', name: 'Headteacher A' },
      { id: 'platform_admin', role: 'admin', school_id: null, name: 'Hart Admin' },
    ],
    taxConfig: { key: 'tax_config', value: { taxPercent: 15 }, updated_at: '2026-12-01T00:00:00.000Z', updated_by: 'system' },
    storage: new Map<string, Uint8Array>([
      ['pub_test_1.pdf', new TextEncoder().encode('%PDF-1.4 free sample')],
      ['pub_test_paid.pdf', new TextEncoder().encode('%PDF-1.4 paid sample')],
    ]),
    rpcCalls: [] as Array<{ fn: string; body: Record<string, unknown> }>,
  };

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  const matchEq = (row: Record<string, unknown>, key: string, val: string) =>
    String(row[key] ?? '') === val;

  const filterRows = (rows: Array<Record<string, unknown>>, params: URLSearchParams) => {
    let out = [...rows];
    for (const [k, v] of params.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        const inner = v.replace(/^\(/, '').replace(/\)$/, '');
        const parts = inner.split(',');
        out = out.filter((r) =>
          parts.some((expr) => {
            const mEq = expr.match(/^([^.]+)\.eq\.(.+)$/);
            if (mEq) {
              if (mEq[1] === 'id' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mEq[2])) {
                throw new Error(`invalid input syntax for type uuid: "${mEq[2]}"`);
              }
              return String(r[mEq[1]] ?? '') === mEq[2];
            }
            const mIlike = expr.match(/^([^.]+)\.ilike\.(.+)$/);
            if (mIlike) {
              const target = mIlike[2].replace(/^\*|\*$/g, '').toLowerCase();
              return String(r[mIlike[1]] ?? '').toLowerCase().includes(target);
            }
            return false;
          })
        );
        continue;
      }
      if (v.startsWith('eq.')) out = out.filter((r) => matchEq(r, k, v.slice(3)));
      else if (v.startsWith('neq.')) out = out.filter((r) => !matchEq(r, k, v.slice(4)));
      else if (v.startsWith('ilike.')) {
        const target = v.slice(6).toLowerCase();
        out = out.filter((r) => String(r[k] ?? '').toLowerCase() === target);
      } else if (v.startsWith('like.')) {
        const prefix = v.slice(5).replace(/\*$/, '').toLowerCase();
        out = out.filter((r) => String(r[k] ?? '').toLowerCase().startsWith(prefix));
      } else if (v.startsWith('cs.{')) {
        const val = v.slice(4, -1).toLowerCase();
        out = out.filter((r) =>
          Array.isArray(r[k]) && (r[k] as string[]).some((x) => String(x).toLowerCase() === val)
        );
      }
    }
    const limit = Number(params.get('limit'));
    if (Number.isFinite(limit) && limit > 0) out = out.slice(0, limit);
    return out;
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const reqUrl = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    const bodyJson = bodyText ? JSON.parse(bodyText) : {};

    // Supabase Auth check
    if (reqUrl.pathname === '/auth/v1/user') {
      const auth = headers.get('Authorization') || '';
      const token = auth.replace(/^Bearer\s+/i, '');
      const known = state.profiles.find((p) => token === `jwt_${p.id}`);
      if (!known) return json({ message: 'Invalid JWT' }, 401);
      return json({ id: known.id });
    }

    // Supabase Storage
    if (reqUrl.pathname.startsWith('/storage/v1/object/public-library-files/')) {
      const name = decodeURIComponent(reqUrl.pathname.split('/').pop() || '');
      if (method === 'GET') {
        const data = state.storage.get(name);
        if (!data) return json({ error: 'Not found' }, 404);
        return new Response(new Blob([data.slice().buffer], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      if (method === 'POST') {
        state.storage.set(name, init?.body as Uint8Array);
        return json({ Key: `public-library-files/${name}` }, 200);
      }
      if (method === 'DELETE') {
        state.storage.delete(name);
        return json({ message: 'Deleted' }, 200);
      }
    }

    // Supabase RPCs
    if (reqUrl.pathname === '/rest/v1/rpc/credit_public_library_sale_atomic') {
      state.rpcCalls.push({ fn: 'credit_public_library_sale_atomic', body: bodyJson });
      const exists = state.salesLedger.some((s) => s.purchase_id === bodyJson.p_purchase_id);
      if (!exists) {
        state.salesLedger.push({
          id: bodyJson.p_ledger_id,
          purchase_id: bodyJson.p_purchase_id,
          resource_id: bodyJson.p_resource_id,
          resource_title: bodyJson.p_resource_title,
          seller_user_id: bodyJson.p_seller_user_id,
          seller_name: bodyJson.p_seller_name,
          buyer_phone_masked: bodyJson.p_buyer_phone_masked,
          gross_amount_kes: bodyJson.p_gross_kes,
          tax_percent: bodyJson.p_tax_pct,
          tax_amount_kes: bodyJson.p_tax_kes,
          net_seller_amount_kes: bodyJson.p_net_kes,
          created_at: new Date().toISOString(),
        });
      }
      return json(!exists);
    }

    if (reqUrl.pathname === '/rest/v1/rpc/request_seller_payout_atomic') {
      state.rpcCalls.push({ fn: 'request_seller_payout_atomic', body: bodyJson });
      const w = state.wallets.find((x) => x.user_id === bodyJson.p_seller_user_id);
      if (!w || w.status !== 'approved') {
        return json([{ ok: false, error_message: 'An approved Seller Wallet is required to request a payout.' }]);
      }
      const bal = Number(w.balance_kes) || 0;
      const amt = Number(bodyJson.p_amount_kes) || 0;
      if (amt > bal) {
        return json([{ ok: false, error_message: `Requested amount exceeds your available balance (KSh ${bal}).` }]);
      }
      w.balance_kes = Math.round((bal - amt) * 100) / 100;
      state.payouts.push({
        id: bodyJson.p_payout_id,
        seller_user_id: w.user_id,
        seller_name: w.display_name,
        amount_kes: amt,
        phone_masked: bodyJson.p_phone_masked,
        status: 'pending',
        requested_at: new Date().toISOString(),
      });
      return json([{ ok: true, payout_id: bodyJson.p_payout_id, new_balance_kes: w.balance_kes, seller_name: w.display_name, error_message: '' }]);
    }

    if (reqUrl.pathname === '/rest/v1/rpc/request_platform_profit_payout_atomic') {
      state.rpcCalls.push({ fn: 'request_platform_profit_payout_atomic', body: bodyJson });
      const amt = Math.round((Number(bodyJson.p_amount_kes) || 0) * 100) / 100;
      const earned = Math.round(
        state.salesLedger.reduce((s, x) => s + (Number(x.tax_amount_kes) || 0), 0) * 100
      ) / 100;
      const withdrawn = Math.round(
        state.platformPayouts
          .filter((p) => p.status === 'pending' || p.status === 'paid')
          .reduce((s, p) => s + (Number(p.amount_kes) || 0), 0) * 100
      ) / 100;
      const available = Math.max(0, Math.round((earned - withdrawn) * 100) / 100);
      if (amt < 50) {
        return json([{ ok: false, error_message: 'Minimum platform profit withdrawal is KSh 50.' }]);
      }
      if (amt > available) {
        return json([
          {
            ok: false,
            earned_kes: earned,
            withdrawn_kes: withdrawn,
            available_kes: available,
            error_message: `Requested amount exceeds available platform profit (KSh ${available}).`,
          },
        ]);
      }
      state.platformPayouts.unshift({
        id: bodyJson.p_payout_id,
        admin_user_id: bodyJson.p_admin_user_id,
        admin_name: bodyJson.p_admin_name,
        amount_kes: amt,
        phone_masked: bodyJson.p_phone_masked,
        status: 'pending',
        mpesa_receipt: '',
        note: bodyJson.p_note || '',
        requested_at: new Date().toISOString(),
        processed_at: null,
        processed_by: null,
      });
      const nextWithdrawn = Math.round((withdrawn + amt) * 100) / 100;
      const nextAvailable = Math.max(0, Math.round((earned - nextWithdrawn) * 100) / 100);
      return json([
        {
          ok: true,
          payout_id: bodyJson.p_payout_id,
          earned_kes: earned,
          withdrawn_kes: nextWithdrawn,
          available_kes: nextAvailable,
          error_message: '',
        },
      ]);
    }

    // Table mapping
    const table = reqUrl.pathname.replace(/^\/rest\/v1\//, '');
    const map: Record<string, Array<Record<string, unknown>>> = {
      public_library_resources: state.resources,
      public_library_reader_accounts: state.accounts,
      public_library_reader_sessions: state.sessions,
      public_library_purchases: state.purchases,
      public_library_seller_wallets: state.wallets,
      public_library_sales_ledger: state.salesLedger,
      public_library_payout_requests: state.payouts,
      public_library_platform_payouts: state.platformPayouts,
      public_library_events: state.events,
      public_library_config: [state.taxConfig],
      profiles: state.profiles,
    };

    const rows = map[table];
    if (!rows) return json({ error: `Unhandled fake table: ${table}` }, 404);

    if (method === 'GET') {
      return json(filterRows(rows, reqUrl.searchParams));
    }
    if (method === 'POST') {
      if (table === 'public_library_config') {
        state.taxConfig = { ...state.taxConfig, ...bodyJson };
        return json([state.taxConfig], 201);
      }
      rows.unshift(bodyJson);
      return json([bodyJson], 201);
    }
    if (method === 'PATCH') {
      const hits = filterRows(rows, reqUrl.searchParams);
      for (const h of hits) Object.assign(h, bodyJson);
      return json(hits, 200);
    }
    if (method === 'DELETE') {
      const hits = new Set(filterRows(rows, reqUrl.searchParams));
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (hits.has(rows[i])) rows.splice(i, 1);
      }
      return json({}, 200);
    }
    return json({ error: 'Unsupported method' }, 405);
  };

  return { state, fakeFetch };
}

test('Public Library returns honest 503 when Supabase Worker secrets are missing', async () => {
  const res = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/public-library/resources'),
    { ASSETS: MOCK_ENV.ASSETS }
  );
  assert.equal(res.status, 503);
  const body = (await res.json()) as { ok: boolean; code: string; missing: string[] };
  assert.equal(body.ok, false);
  assert.equal(body.code, 'supabase_not_configured');
  assert.deepEqual(body.missing, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
});

test('Public Library rejects sb_publishable_ key passed as SUPABASE_SERVICE_ROLE_KEY with clear 503', async () => {
  const res = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/public-library/resources'),
    {
      ASSETS: MOCK_ENV.ASSETS,
      SUPABASE_URL: 'https://testproj.supabase.co',
      SUPABASE_ANON_KEY: 'sb_publishable_fake_anon_key_123456',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_fake_anon_key_123456',
    }
  );
  assert.equal(res.status, 503);
  const body = (await res.json()) as { ok: boolean; code: string; error: string };
  assert.equal(body.ok, false);
  assert.equal(body.code, 'supabase_invalid_service_key');
  assert.match(body.error, /service_role|sb_secret_/i);
});

test('Worker ignores bare supabase.co URL mistakenly configured as BACKEND_ORIGIN', async () => {
  const { fakeFetch } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const res = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources'),
      { ...MOCK_ENV, BACKEND_ORIGIN: 'https://testproj.supabase.co' }
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; resources: Array<{ id: string }> };
    assert.equal(body.ok, true);
    assert.equal(body.resources.length, 2);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Download endpoint permanently returns 403 and payment instructions return honest status', async () => {
  const dl = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/public-library/resources/11111111-1111-4111-8111-111111111111/download'),
    { ASSETS: MOCK_ENV.ASSETS }
  );
  assert.equal(dl.status, 403);

  const pi = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/public-library/payment-instructions'),
    { ASSETS: MOCK_ENV.ASSETS, PUBLIC_LIBRARY_PAYBILL: '522522' }
  );
  assert.equal(pi.status, 200);
  const piBody = (await pi.json()) as { ok: boolean; darajaConfigured: boolean; manualConfigured: boolean; paybillNumber: string };
  assert.equal(piBody.ok, true);
  assert.equal(piBody.darajaConfigured, false);
  assert.equal(piBody.manualConfigured, true);
  assert.equal(piBody.paybillNumber, '522522');
});

test('Public catalogue supports filters, slug redirect, inline viewer, and 402 paywall', async () => {
  const { fakeFetch } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const listRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources?audience=teaching&verified=true'),
      MOCK_ENV
    );
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as { resources: Array<{ id: string }>; sponsored: Array<{ id: string }> };
    assert.deepEqual(listBody.resources.map((r) => r.id), ['11111111-1111-4111-8111-111111111111']);
    assert.equal(listBody.sponsored.length, 1);

    // Previous slug redirects cleanly
    const redirRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources/old-grade-7-maths'),
      MOCK_ENV
    );
    assert.equal(redirRes.status, 200);
    const redirBody = (await redirRes.json()) as { redirectedFromSlug: string; canonicalPath: string };
    assert.equal(redirBody.redirectedFromSlug, 'old-grade-7-maths');
    assert.equal(redirBody.canonicalPath, '/library/resource/grade-7-maths-term-1');

    // Free resource streams inline with strict headers
    const streamRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources/11111111-1111-4111-8111-111111111111/stream'),
      MOCK_ENV
    );
    assert.equal(streamRes.status, 200);
    assert.equal(streamRes.headers.get('Content-Disposition'), 'inline');
    assert.equal(streamRes.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.match(streamRes.headers.get('Cache-Control') || '', /no-store/);

    // Paid resource returns 402 without purchase token
    const lockedRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources/22222222-2222-4222-8222-222222222222/viewer'),
      MOCK_ENV
    );
    assert.equal(lockedRes.status, 402);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Public Library reader auth hashes passwords, validates sessions, and logs out cleanly', async () => {
  const { fakeFetch, state } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const reg = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'reader@example.com', password: 'StrongPassword1!', name: 'Reader' }),
      }),
      MOCK_ENV
    );
    assert.equal(reg.status, 201);
    const regBody = (await reg.json()) as { sessionToken: string; account: { email: string } };
    assert.equal(regBody.account.email, 'reader@example.com');
    assert.notEqual(state.accounts[0].password_hash, 'StrongPassword1!');
    assert.equal(state.accounts[0].password_algo, 'pbkdf2-sha256');
    assert.notEqual(state.sessions[0].token_hash, regBody.sessionToken);

    const me = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/auth/me', {
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      MOCK_ENV
    );
    assert.equal(me.status, 200);

    const logout = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/auth/logout', {
        method: 'POST',
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      MOCK_ENV
    );
    assert.equal(logout.status, 200);

    const afterLogout = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/auth/me', {
        headers: { 'x-public-lib-token': regBody.sessionToken },
      }),
      MOCK_ENV
    );
    assert.equal(afterLogout.status, 401);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Manual SMS verification, admin approval, atomic sale credit, and paid unlock work end-to-end', async () => {
  const { fakeFetch, state } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // STK Push without Daraja secrets returns honest 503
    const stk = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources/22222222-2222-4222-8222-222222222222/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '0712345678' }),
      }),
      MOCK_ENV
    );
    assert.equal(stk.status, 503);

    // Submit SMS confirmation code
    const sms = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/resources/22222222-2222-4222-8222-222222222222/verify-sms-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '0712345678', mpesaCode: 'TJG8X2K9LM' }),
      }),
      MOCK_ENV
    );
    assert.equal(sms.status, 202);
    const smsBody = (await sms.json()) as { purchaseId: string; accessToken: string; status: string };
    assert.equal(smsBody.status, 'pending_verification');

    // Non-admin cannot approve
    const deny = await worker.fetch(
      new Request(`https://www.mwalimuhubtool.online/api/admin/public-library/sms-verifications/${smsBody.purchaseId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_teacher_1' },
        body: JSON.stringify({ decision: 'approve' }),
      }),
      MOCK_ENV
    );
    assert.equal(deny.status, 403);

    // Platform admin approves
    const approve = await worker.fetch(
      new Request(`https://www.mwalimuhubtool.online/api/admin/public-library/sms-verifications/${smsBody.purchaseId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_platform_admin' },
        body: JSON.stringify({ decision: 'approve', note: 'Confirmed on Paybill' }),
      }),
      MOCK_ENV
    );
    assert.equal(approve.status, 200);
    assert.equal(state.rpcCalls.some((c) => c.fn === 'credit_public_library_sale_atomic'), true);

    // Buyer now unlocks paid resource viewer
    const unlocked = await worker.fetch(
      new Request(`https://www.mwalimuhubtool.online/api/public-library/resources/22222222-2222-4222-8222-222222222222/viewer?token=${encodeURIComponent(smsBody.accessToken)}`),
      MOCK_ENV
    );
    assert.equal(unlocked.status, 200);
    const viewerBody = (await unlocked.json()) as { ok: boolean; viewOnly: boolean; fileUrl: string };
    assert.equal(viewerBody.ok, true);
    assert.equal(viewerBody.viewOnly, true);
    assert.match(viewerBody.fileUrl, /\/stream\?token=/);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Seller Wallet enforces RBAC (blocks students, allows teachers to apply)', async () => {
  const { fakeFetch } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const noAuth = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/me'),
      MOCK_ENV
    );
    assert.equal(noAuth.status, 401);

    const studentRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/me', {
        headers: { Authorization: 'Bearer jwt_student_1' },
      }),
      MOCK_ENV
    );
    assert.equal(studentRes.status, 403);

    const applyRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_teacher_1' },
        body: JSON.stringify({ displayName: 'Mwalimu Jane', phone: '0712345678', bio: 'CBC Maths educator' }),
      }),
      MOCK_ENV
    );
    assert.equal(applyRes.status, 201);
    const applyBody = (await applyRes.json()) as { wallet: { status: string } };
    assert.equal(applyBody.wallet.status, 'pending');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Worker serves /api/seo/public, /api/app/release-approval, and /api/app/release-info without BACKEND_ORIGIN', async () => {
  const seoRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/seo/public'),
    { ASSETS: MOCK_ENV.ASSETS }
  );
  assert.equal(seoRes.status, 200);
  const seoJson = (await seoRes.json()) as { pages: Record<string, unknown> };
  assert.deepEqual(seoJson.pages, {});

  const approvalRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/app/release-approval'),
    { ASSETS: MOCK_ENV.ASSETS, GITHUB_REPO: 'hart/mwalimuhub' }
  );
  assert.equal(approvalRes.status, 200);
  const approvalJson = (await approvalRes.json()) as { githubRepo: string };
  assert.equal(approvalJson.githubRepo, 'hart/mwalimuhub');

  const infoRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/app/release-info'),
    { ASSETS: MOCK_ENV.ASSETS, GITHUB_REPO: 'hart/mwalimuhub' }
  );
  assert.equal(infoRes.status, 200);
  const infoJson = (await infoRes.json()) as { repoConfigured: boolean; repo: string };
  assert.equal(infoJson.repoConfigured, true);
  assert.equal(infoJson.repo, 'hart/mwalimuhub');
});

test('isSearchCrawler detects Googlebot and ignores regular browsers', () => {
  const origNav = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
      configurable: true,
    });
    assert.equal(isSearchCrawler(), true);

    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36' },
      configurable: true,
    });
    assert.equal(isSearchCrawler(), false);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
  }
});

test('Payment instructions default to Buy Goods Till 4374216', async () => {
  const { fakeFetch } = createFakeSupabase();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const res = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/payment-instructions'),
      MOCK_ENV
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      type: string;
      tillNumber: string;
      manualConfigured: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.type, 'till');
    assert.equal(body.tillNumber, '4374216');
    assert.equal(body.manualConfigured, true);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Delayed payment lookup protects verified access and admin search enforces RBAC', async () => {
  const { state, fakeFetch } = createFakeSupabase();
  state.purchases.push({
    id: '33333333-3333-4333-8333-333333333333',
    resource_id: '22222222-2222-4222-8222-222222222222',
    resource_title: 'KCSE Biology Revision Notes 2026',
    seller_user_id: 'teacher_1',
    buyer_email: 'buyer@example.com',
    buyer_phone_masked: '2547 *** 678',
    amount_kes: 150,
    tax_percent: 15,
    tax_amount_kes: 22.5,
    net_seller_amount_kes: 127.5,
    payment_method: 'sms_code',
    mpesa_receipt: 'TJG8X2K9LM',
    checkout_request_id: 'SMS-TJG8X2K9LM',
    status: 'verified',
    created_at: new Date().toISOString(),
    verified_at: new Date().toISOString(),
  });
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // Unknown code
    const missRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/purchases/lookup?code=ZZZ1234567&resourceId=22222222-2222-4222-8222-222222222222'),
      MOCK_ENV
    );
    assert.equal(missRes.status, 200);
    const missBody = (await missRes.json()) as { found: boolean; unlocked: boolean };
    assert.equal(missBody.found, false);
    assert.equal(missBody.unlocked, false);

    // Verified code WITHOUT matching phone/email requires confirmation (no hijack / no PII leak)
    const unconfirmed = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/purchases/lookup?code=TJG8X2K9LM&resourceId=22222222-2222-4222-8222-222222222222'),
      MOCK_ENV
    );
    assert.equal(unconfirmed.status, 200);
    const unconfirmedBody = (await unconfirmed.json()) as {
      found: boolean;
      unlocked: boolean;
      needsPhoneConfirm: boolean;
      buyerEmail?: string;
    };
    assert.equal(unconfirmedBody.found, true);
    assert.equal(unconfirmedBody.unlocked, false);
    assert.equal(unconfirmedBody.needsPhoneConfirm, true);
    assert.equal(unconfirmedBody.buyerEmail, undefined);

    // Verified code WITH matching phone unlocks and returns fresh accessToken
    const confirmed = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/public-library/purchases/lookup?code=tjg8x2k9lm&resourceId=22222222-2222-4222-8222-222222222222&phone=0712345678'),
      MOCK_ENV
    );
    assert.equal(confirmed.status, 200);
    const confirmedBody = (await confirmed.json()) as { unlocked: boolean; accessToken?: string };
    assert.equal(confirmedBody.unlocked, true);
    assert.ok(confirmedBody.accessToken);

    // Admin purchase search blocks teachers, allows admins
    const teacherSearch = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/admin/public-library/purchases/search?q=TJG8X2K9LM', {
        headers: { Authorization: 'Bearer jwt_teacher_1' },
      }),
      MOCK_ENV
    );
    assert.equal(teacherSearch.status, 403);

    const adminSearch = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/admin/public-library/purchases/search?q=TJG8X2K9LM', {
        headers: { Authorization: 'Bearer jwt_platform_admin' },
      }),
      MOCK_ENV
    );
    assert.equal(adminSearch.status, 200);
    const searchBody = (await adminSearch.json()) as { purchases: Array<{ mpesaReceipt: string }> };
    assert.equal(searchBody.purchases.length, 1);
    assert.equal(searchBody.purchases[0].mpesaReceipt, 'TJG8X2K9LM');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Platform profit withdrawals enforce platform-admin RBAC and prevent overdrafts', async () => {
  const { state, fakeFetch } = createFakeSupabase();
  state.salesLedger.push({
    id: 'sale_1',
    purchase_id: '44444444-4444-4444-8444-444444444444',
    resource_id: '22222222-2222-4222-8222-222222222222',
    resource_title: 'KCSE Biology Revision Notes 2026',
    seller_user_id: 'teacher_1',
    seller_name: 'Mwalimu Jane',
    buyer_phone_masked: '2547 *** 678',
    gross_amount_kes: 1000,
    tax_percent: 15,
    tax_amount_kes: 150,
    net_seller_amount_kes: 850,
    created_at: new Date().toISOString(),
  });
  const prevFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    // School admin cannot withdraw platform profit
    const schoolAdminRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/admin/platform-withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_admin_a' },
        body: JSON.stringify({ amountKes: 100, phone: '0712345678' }),
      }),
      MOCK_ENV
    );
    assert.equal(schoolAdminRes.status, 403);

    // Overdraft attempt by platform admin is rejected
    const overRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/admin/platform-withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_platform_admin' },
        body: JSON.stringify({ amountKes: 200, phone: '0712345678' }),
      }),
      MOCK_ENV
    );
    assert.equal(overRes.status, 400);

    // Valid withdrawal deducts platform profit balance atomically
    const okRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/admin/platform-withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt_platform_admin' },
        body: JSON.stringify({ amountKes: 100, phone: '0712345678', note: 'April profit' }),
      }),
      MOCK_ENV
    );
    assert.equal(okRes.status, 201);
    const okBody = (await okRes.json()) as {
      ok: boolean;
      b2cDispatched: boolean;
      totals: { earnedKes: number; withdrawnKes: number; availableProfitKes: number };
    };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.b2cDispatched, false);
    assert.equal(okBody.totals.earnedKes, 150);
    assert.equal(okBody.totals.withdrawnKes, 100);
    assert.equal(okBody.totals.availableProfitKes, 50);

    // Overview reflects remaining available profit
    const ovRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/seller-wallet/admin/overview', {
        headers: { Authorization: 'Bearer jwt_platform_admin' },
      }),
      MOCK_ENV
    );
    assert.equal(ovRes.status, 200);
    const ovBody = (await ovRes.json()) as {
      isPlatformAdmin: boolean;
      totals: { platformWithdrawnKes: number; platformAvailableProfitKes: number };
      platformPayouts: Array<{ amountKes: number }>;
    };
    assert.equal(ovBody.isPlatformAdmin, true);
    assert.equal(ovBody.totals.platformWithdrawnKes, 100);
    assert.equal(ovBody.totals.platformAvailableProfitKes, 50);
    assert.equal(ovBody.platformPayouts.length, 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

