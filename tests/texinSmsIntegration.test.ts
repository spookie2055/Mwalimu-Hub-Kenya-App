import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  TEXIN_BASE_URL,
  beepSendSms,
  beepTestConnection,
  detectKenyanNetwork,
  dispatchSmsViaProvider,
  estimateSmsSegmentsDetail,
  generateSmsIdempotencyKey,
  normalizePhoneE164,
  redactSmsSecrets,
  selectCheapestEligibleProvider,
  texinCheckStatus,
  texinCheckTopupStatus,
  texinGetBalance,
  texinGetSenderIds,
  texinInitiateTopup,
  texinSendBulkSms,
  texinSendSms,
  texinTestConnection,
  toTexinRecipient,
} from '../server/smsProviders.ts';
import {
  approveSmsProviderForProduction,
  buildSmsBillingReports,
  createSmsReservation,
  listSmsProvidersSanitized,
  recordBillableSmsEvent,
  recordCompletedServiceCharge,
  recordExemptSystemSmsEvent,
  resetSystemSmsRateLimitsForTests,
  updateSmsProviderHealth,
  updateSmsRecordDeliveryStatus,
  updateSmsReservationStatus,
  upsertSmsProviderConfig,
} from '../server/monetisation.ts';
import { normalizeOpenAiChatEndpoint } from '../server/wafulaProviders.ts';
import type { SmsProviderConfig } from '../src/lib/monetisation.ts';

const MOCK_KEY = 'tx_test_mock_secret_key_for_unit_tests_only_12345';

function makeProvider(overrides: Partial<SmsProviderConfig>): SmsProviderConfig {
  const defaultTariffKes = overrides.defaultTariffKes ?? 0.29;
  return {
    providerKey: 'texin',
    displayName: 'Texin',
    isActive: false,
    defaultTariffKes,
    networkRates: {
      safaricom: defaultTariffKes,
      airtel: defaultTariffKes,
      telkom: defaultTariffKes,
      other: defaultTariffKes,
    },
    supportsBalanceApi: true,
    senderId: 'Texin',
    secretEnvPrefix: 'TEXIN_',
    volumeTiers: [],
    priority: 2,
    failoverEnabled: true,
    supportedNetworks: ['safaricom', 'airtel', 'telkom'],
    apiHealth: 'healthy',
    productionApproved: false,
    updatedAt: new Date().toISOString(),
    updatedByName: 'Test',
    ...overrides,
  };
}

test('OpenAI-compatible endpoint normalizer appends /v1/chat/completions for bare origins', () => {
  assert.equal(
    normalizeOpenAiChatEndpoint('https://api.openai.com'),
    'https://api.openai.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiChatEndpoint('https://api.openai.com/v1'),
    'https://api.openai.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiChatEndpoint('https://api.openai.com/v1/chat/completions'),
    'https://api.openai.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiChatEndpoint('https://api.groq.com'),
    'https://api.groq.com/openai/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiChatEndpoint('https://openrouter.ai'),
    'https://openrouter.ai/api/v1/chat/completions'
  );
});

test('phone normalization and Kenyan network detection work cleanly', () => {
  assert.equal(normalizePhoneE164('0712345678'), '+254712345678');
  assert.equal(toTexinRecipient('+254712345678'), '254712345678');
  assert.equal(toTexinRecipient('0112345678'), '254112345678');
  assert.equal(toTexinRecipient('not-a-phone'), null);
  assert.equal(detectKenyanNetwork('0712345678'), 'safaricom');
  assert.equal(detectKenyanNetwork('0733123456'), 'airtel');
  assert.equal(detectKenyanNetwork('0770123456'), 'telkom');
});

test('GSM-7 and Unicode SMS segment calculator handles single, multi, and emoji text', () => {
  const shortGsm = estimateSmsSegmentsDetail('Hello parents, meeting tomorrow at 9am.');
  assert.equal(shortGsm.encoding, 'GSM-7');
  assert.equal(shortGsm.segments, 1);
  assert.equal(shortGsm.containsEmojiOrSpecial, false);

  const longGsm = estimateSmsSegmentsDetail('A'.repeat(161));
  assert.equal(longGsm.encoding, 'GSM-7');
  assert.equal(longGsm.segments, 2);

  const emojiMsg = estimateSmsSegmentsDetail('Hello parents! 😊');
  assert.equal(emojiMsg.encoding, 'Unicode');
  assert.equal(emojiMsg.containsEmojiOrSpecial, true);
  assert.equal(emojiMsg.segments, 1);

  const longUnicodeBmp = estimateSmsSegmentsDetail('é'.repeat(71));
  assert.equal(longUnicodeBmp.encoding, 'Unicode');
  assert.equal(longUnicodeBmp.segments, 2);

  // Emoji are UTF-16 surrogate pairs (2 code units each in UCS-2 SMS billing)
  const longEmoji = estimateSmsSegmentsDetail('😊'.repeat(71));
  assert.equal(longEmoji.encoding, 'Unicode');
  assert.equal(longEmoji.characterCount, 142);
  assert.equal(longEmoji.segments, 3);
});

test('redactSmsSecrets strips Texin and bearer tokens from diagnostic strings', () => {
  const leaked = `Failed auth with api_key="${MOCK_KEY}" and Authorization: Bearer secret_tok_987654`;
  const redacted = redactSmsSecrets(leaked, MOCK_KEY);
  assert.equal(redacted.includes(MOCK_KEY), false);
  assert.equal(redacted.includes('secret_tok_987654'), false);
});

test('all 8 Texin endpoints use exact base URL and api_key in JSON body', async () => {
  const prevKey = process.env.TEXIN_API_KEY;
  const prevFetch = globalThis.fetch;
  process.env.TEXIN_API_KEY = MOCK_KEY;
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method || 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ url, method, body });

    if (url.endsWith('test_connection')) {
      return new Response(JSON.stringify({ success: true, message: 'OK' }), { status: 200 });
    }
    if (url.endsWith('get_balance')) {
      return new Response(JSON.stringify({ success: true, balance: 250.5, currency: 'KES' }), { status: 200 });
    }
    if (url.endsWith('get_sender_ids')) {
      return new Response(JSON.stringify({ success: true, sender_ids: ['Texin', 'MWALIMU'] }), { status: 200 });
    }
    if (url.endsWith('send_sms')) {
      return new Response(
        JSON.stringify({
          success: true,
          message_id: 'tx_msg_001',
          units_used: 1,
          cost: 0.29,
          new_balance: 250.21,
          simulation_mode: false,
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('send_bulk_sms')) {
      return new Response(
        JSON.stringify({
          success: true,
          message_id: 'tx_bulk_001',
          units_used: 2,
          cost: 0.58,
          new_balance: 249.63,
          simulation_mode: false,
          failed_recipients: [],
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('check_status')) {
      return new Response(
        JSON.stringify({
          success: true,
          delivery_status: 'Delivered',
          units_used: 1,
          cost: 0.29,
          simulation_mode: false,
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('topup')) {
      return new Response(
        JSON.stringify({ success: true, reference: 'TOPUP-123', status: 'pending', amount: 500 }),
        { status: 200 }
      );
    }
    if (url.endsWith('check_topup_status')) {
      return new Response(
        JSON.stringify({ success: true, status: 'completed', amount: 500 }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const conn = await texinTestConnection();
    assert.equal(conn.ok, true);

    const bal = await texinGetBalance();
    assert.equal(bal.ok, true);
    assert.equal(bal.balanceKes, 250.5);

    const senders = await texinGetSenderIds();
    assert.equal(senders.ok, true);
    assert.deepEqual(senders.senderIds, ['Texin', 'MWALIMU']);

    const single = await texinSendSms({ recipient: '0712345678', message: 'Test hello', senderId: 'Texin' });
    assert.equal(single.ok, true);
    assert.equal(single.messageId, 'tx_msg_001');
    assert.equal(single.unitsUsed, 1);
    assert.equal(single.costKes, 0.29);
    assert.equal(single.newBalanceKes, 250.21);
    assert.equal(single.simulationMode, false);

    const bulk = await texinSendBulkSms({
      recipients: ['0712345678', '0722345678'],
      message: 'Bulk test',
      senderId: 'Texin',
    });
    assert.equal(bulk.ok, true);
    assert.equal(bulk.acceptedCount, 2);
    assert.equal(bulk.costKes, 0.58);

    const status = await texinCheckStatus({ messageId: 'tx_msg_001' });
    assert.equal(status.ok, true);
    assert.equal(status.status, 'delivered');

    const topup = await texinInitiateTopup({ phone: '0712345678', amountKes: 500 });
    assert.equal(topup.ok, true);
    assert.equal(topup.reference, 'TOPUP-123');

    const topupStatus = await texinCheckTopupStatus({ reference: 'TOPUP-123' });
    assert.equal(topupStatus.ok, true);
    assert.equal(topupStatus.status, 'completed');

    assert.equal(calls.length, 8);
    assert.equal(calls[0].url, `${TEXIN_BASE_URL}test_connection`);
    assert.equal(calls[0].method, 'GET');
    for (const postCall of calls.slice(1)) {
      assert.equal(postCall.method, 'POST');
      assert.equal(postCall.body?.api_key, MOCK_KEY);
    }
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.TEXIN_API_KEY;
    else process.env.TEXIN_API_KEY = prevKey;
  }
});

test('simulation_mode responses are NEVER treated as real SMS deliveries', async () => {
  const prevKey = process.env.TEXIN_API_KEY;
  const prevFetch = globalThis.fetch;
  process.env.TEXIN_API_KEY = MOCK_KEY;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        success: true,
        message_id: 'sim_001',
        units_used: 1,
        cost: 0.29,
        simulation_mode: true,
      }),
      { status: 200 }
    )) as typeof fetch;

  try {
    const res = await texinSendSms({ recipient: '0712345678', message: 'Sim test' });
    assert.equal(res.simulationMode, true);
    assert.equal(res.deliveryStatus, 'simulation');
    assert.equal(res.ok, false);
    assert.equal(res.errorClass, 'simulation_mode');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.TEXIN_API_KEY;
    else process.env.TEXIN_API_KEY = prevKey;
  }
});

test('timeout on Texin send_sms marks acceptanceUncertain so failover/retry is blocked', async () => {
  const prevKey = process.env.TEXIN_API_KEY;
  const prevFetch = globalThis.fetch;
  process.env.TEXIN_API_KEY = MOCK_KEY;
  globalThis.fetch = (async () => {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }) as typeof fetch;

  try {
    const res = await texinSendSms({ recipient: '0712345678', message: 'Timeout test', timeoutMs: 50 });
    assert.equal(res.ok, false);
    assert.equal(res.acceptanceUncertain, true);
    assert.equal(res.errorClass, 'timeout_uncertain');
    assert.equal(res.deliveryStatus, 'pending_reconciliation');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.TEXIN_API_KEY;
    else process.env.TEXIN_API_KEY = prevKey;
  }
});

test('CHEAPEST ELIGIBLE PROVIDER router respects approval gate, disables Beep, preserves Africa\'s Talking', () => {
  const prevTexin = process.env.TEXIN_API_KEY;
  const prevAtUser = process.env.AT_USERNAME;
  const prevAtKey = process.env.AT_API_KEY;
  const prevBeep = process.env.BEEP_API_KEY;

  process.env.TEXIN_API_KEY = MOCK_KEY;
  process.env.AT_USERNAME = 'sandbox';
  process.env.AT_API_KEY = 'at_test_key_12345';
  process.env.BEEP_API_KEY = 'beep_test_key_12345';

  try {
    const unapprovedTexin = makeProvider({ providerKey: 'texin', isActive: true, defaultTariffKes: 0.29, productionApproved: false });
    const activeAt = makeProvider({
      providerKey: 'africas_talking',
      displayName: "Africa's Talking",
      isActive: true,
      defaultTariffKes: 0.8,
      productionApproved: true,
      priority: 1,
    });
    const beep = makeProvider({
      providerKey: 'beep_africa',
      displayName: 'Beep Africa',
      isActive: false,
      defaultTariffKes: 0.2,
      productionApproved: false,
      priority: 3,
    });

    // Before approval, Africa's Talking must be selected (Texin & Beep blocked)
    const before = selectCheapestEligibleProvider({
      providers: [activeAt, unapprovedTexin, beep],
      estimatedSegments: 10,
      networks: ['safaricom'],
    });
    assert.equal(before.selected?.providerKey, 'africas_talking');

    // After explicit live test approval, Texin (0.29) beats Africa's Talking (0.80)
    const approvedTexin = { ...unapprovedTexin, productionApproved: true, liveTestPassed: true };
    const after = selectCheapestEligibleProvider({
      providers: [activeAt, approvedTexin, beep],
      estimatedSegments: 10,
      networks: ['safaricom'],
    });
    assert.equal(after.selected?.providerKey, 'texin');
  } finally {
    if (prevTexin === undefined) delete process.env.TEXIN_API_KEY;
    else process.env.TEXIN_API_KEY = prevTexin;
    if (prevAtUser === undefined) delete process.env.AT_USERNAME;
    else process.env.AT_USERNAME = prevAtUser;
    if (prevAtKey === undefined) delete process.env.AT_API_KEY;
    else process.env.AT_API_KEY = prevAtKey;
    if (prevBeep === undefined) delete process.env.BEEP_API_KEY;
    else process.env.BEEP_API_KEY = prevBeep;
  }
});

test('dispatchSmsViaProvider keeps unconfigured Beep disabled', async () => {
  const beep = makeProvider({ providerKey: 'beep_africa', displayName: 'Beep Africa', isActive: false });
  const res = await dispatchSmsViaProvider({ provider: beep, recipients: ['0712345678'], message: 'Hi' });
  assert.equal(res.ok, false);
  assert.equal(res.errorClass, 'not_configured');
});

test('KSh 0.80 customer charge, KSh 0.29 provider cost, KSh 0.51 margin, reservation refund, exempt ledger, and filtered reports', () => {
  const storePath = path.resolve(process.cwd(), '.data', 'monetisation_store.json');
  const hadStore = fs.existsSync(storePath);
  const storeSnapshot = hadStore ? fs.readFileSync(storePath, 'utf8') : null;

  try {
    resetSystemSmsRateLimitsForTests();
    const idem = generateSmsIdempotencyKey({
      schoolId: 'school_texin_test',
      userId: 'user_1',
      recipients: ['+254712345678'],
      message: `Unit test ${Date.now()}`,
    });

    createSmsReservation({
      idempotencyKey: idem,
      schoolId: 'school_texin_test',
      userId: 'user_1',
      reservedKes: 1.6,
      providerKey: 'texin',
    });

    const txId = `tx_texin_${Date.now()}`;
    const charged = recordCompletedServiceCharge({
      idempotencyKey: idem,
      txId,
      accountType: 'school',
      schoolId: 'school_texin_test',
      schoolName: 'Test School',
      userId: 'user_1',
      customerName: 'Head Teacher',
      serviceKey: 'sms_segment',
      quantity: 1,
      description: 'Texin economics test',
      paymentMethod: 'School Wallet',
      providerKey: 'texin',
      providerTariffOverrideKes: 0.29,
      refundedKes: 0.8,
    });
    assert.equal(charged.breakdown.totalDeductedKes, 0.8);
    assert.equal(charged.breakdown.externalProviderCostKes, 0.29);
    assert.equal(charged.breakdown.platformFeesKes, 0.51);

    recordBillableSmsEvent({
      txId,
      reference: `REF-${txId}`,
      schoolId: 'school_texin_test',
      userId: 'user_1',
      recipientSummary: '1 Parent',
      recipientCount: 1,
      failedCount: 0,
      providerKey: 'texin',
      providerName: 'Texin',
      segments: 1,
      customerUnitRateKes: 0.8,
      providerUnitTariffKes: 0.29,
      actualProviderCostKes: 0.29,
      providerMessageId: `msg_${txId}`,
      unitsReportedByProvider: 1,
      deliveryStatus: 'submitted',
      refundedKes: 0.8,
    });

    const updatedCounts = updateSmsRecordDeliveryStatus({
      providerKey: 'texin',
      providerMessageId: `msg_${txId}`,
      deliveryStatus: 'delivered',
      unitsUsed: 1,
      costKes: 0.29,
    });
    assert.equal(updatedCounts.updatedBillingCount >= 1, true);

    recordExemptSystemSmsEvent({
      txId: `sys_${txId}`,
      reference: `SYS-${txId}`,
      category: 'system_verification',
      recipient: '254712345678',
      providerKey: 'texin',
      providerName: 'Texin',
      segments: 1,
      providerUnitTariffKes: 0.29,
      actualProviderCostKes: 0.29,
      providerMessageId: `sys_msg_${txId}`,
      deliveryStatus: 'delivered',
      status: 'sent',
    });

    updateSmsReservationStatus({
      idempotencyKey: idem,
      status: 'settled',
      txId,
      providerMessageId: `msg_${txId}`,
    });

    const texinReport = buildSmsBillingReports(undefined, { providerKey: 'texin', schoolId: 'school_texin_test' });
    assert.equal(texinReport.billableSms.records.some((r) => r.txId === txId), true);
    assert.equal(texinReport.metrics?.totalSmsSent !== undefined, true);
    assert.equal((texinReport.providerComparison ?? []).some((p) => p.providerKey === 'texin'), true);

    // Confirm productionApproved / liveTestPassed gate enforced for unapproved standby providers (Beep Africa)
    assert.throws(() => {
      upsertSmsProviderConfig({
        providerKey: 'beep_africa',
        patch: { isActive: true },
        actorName: 'Admin',
      });
    });

    updateSmsProviderHealth({
      providerKey: 'beep_africa',
      liveTestPassed: false,
      simulationModeDetected: true,
    });
    assert.throws(() => {
      approveSmsProviderForProduction({
        providerKey: 'beep_africa',
        actorName: 'Admin',
      });
    });

    const providers = listSmsProvidersSanitized();
    assert.equal(providers.some((p) => p.providerKey === 'africas_talking'), true);
    assert.equal(providers.some((p) => p.providerKey === 'texin'), true);
    assert.equal(providers.some((p) => p.providerKey === 'beep_africa'), true);
  } finally {
    if (hadStore && storeSnapshot !== null) {
      fs.writeFileSync(storePath, storeSnapshot, 'utf8');
    } else if (!hadStore && fs.existsSync(storePath)) {
      fs.unlinkSync(storePath);
    }
  }
});

test('frontend src/ never contains real secret keys or forbidden env variable names', () => {
  const forbidden = ['DARAJA_CONSUMER', 'MPESA_PASSKEY', 'MPESA_SHORTCODE', 'SUPABASE_SERVICE_ROLE_KEY', 'sk-proj-', 'gsk_', 'tx_live_'];
  const srcRoot = path.resolve(process.cwd(), 'src');

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx|css)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  for (const file of walk(srcRoot)) {
    const content = fs.readFileSync(file, 'utf8');
    for (const token of forbidden) {
      assert.equal(content.includes(token), false, `Forbidden token "${token}" found in ${file}`);
    }
  }
});

test('Beep Africa adapter uses SMSApi v1 form encoding, apikey header, timeout uncertainty, and secret redaction', async () => {
  const prevKey = process.env.BEEP_API_KEY;
  const prevUser = process.env.BEEP_USER_ID;
  const prevFetch = globalThis.fetch;
  const mockBeepKey = 'beep_test_secret_key_999';
  process.env.BEEP_API_KEY = mockBeepKey;
  process.env.BEEP_USER_ID = 'mwalimuhub';

  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, headers, body });

    if (url.endsWith('/account/readstatus')) {
      return new Response(JSON.stringify({ status: 'success', smsBalance: 145.5, currency: 'KES' }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ status: 'success', statusCode: '300', transactionId: 'beep_tx_01', cost: 0.35 }),
      { status: 200 }
    );
  }) as typeof fetch;

  try {
    const conn = await beepTestConnection();
    assert.equal(conn.ok, true);
    assert.equal(conn.balanceKes, 145.5);
    assert.equal(calls[0].headers.get('apikey'), mockBeepKey);
    assert.ok(calls[0].url.endsWith('/SMSApi/account/readstatus'));
    assert.ok(calls[0].body.includes('userid=mwalimuhub'));

    const sent = await beepSendSms({
      recipients: ['0712345678', '+254733123456'],
      message: 'Beep test',
      senderId: 'MWALIMU',
    });
    assert.equal(sent.ok, true);
    assert.equal(sent.providerKey, 'beep_africa');
    assert.equal(sent.messageId, 'beep_tx_01');
    assert.equal(sent.acceptedCount, 2);
    assert.equal(sent.costKes, 0.35);
    assert.ok(calls[1].url.endsWith('/SMSApi/send'));
    assert.ok(calls[1].body.includes('mobile=254712345678%2C254733123456'));
    assert.ok(calls[1].body.includes('senderid=MWALIMU'));

    // Timeout safety: never auto-retry POST timeout
    globalThis.fetch = (async () => {
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;
    const timedOut = await beepSendSms({ recipients: ['0712345678'], message: 'Timeout', timeoutMs: 25 });
    assert.equal(timedOut.ok, false);
    assert.equal(timedOut.acceptanceUncertain, true);
    assert.equal(timedOut.errorClass, 'timeout_uncertain');

    // Redact apikey=... in diagnostics
    const scrubbed = redactSmsSecrets(`Rejected apikey=${mockBeepKey}&output=json`, mockBeepKey);
    assert.equal(scrubbed.includes(mockBeepKey), false);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.BEEP_API_KEY;
    else process.env.BEEP_API_KEY = prevKey;
    if (prevUser === undefined) delete process.env.BEEP_USER_ID;
    else process.env.BEEP_USER_ID = prevUser;
  }
});

test('Texin operates completely independently when all Beep Africa env vars are missing', () => {
  const savedBeep = {
    key: process.env.BEEP_API_KEY,
    user: process.env.BEEP_USER_ID,
    base: process.env.BEEP_BASE_URL,
    sender: process.env.BEEP_SENDER_ID,
  };
  const savedTexin = process.env.TEXIN_API_KEY;
  delete process.env.BEEP_API_KEY;
  delete process.env.BEEP_USER_ID;
  delete process.env.BEEP_BASE_URL;
  delete process.env.BEEP_SENDER_ID;
  process.env.TEXIN_API_KEY = MOCK_KEY;

  try {
    const texin = makeProvider({
      providerKey: 'texin',
      displayName: 'Texin',
      isActive: true,
      defaultTariffKes: 0.29,
      productionApproved: true,
      liveTestPassed: true,
    });
    const beep = makeProvider({
      providerKey: 'beep_africa',
      displayName: 'Beep Africa',
      isActive: false,
      defaultTariffKes: 0.25,
      productionApproved: false,
    });
    const selected = selectCheapestEligibleProvider({
      providers: [beep, texin],
      estimatedSegments: 1,
      networks: ['safaricom'],
    });
    assert.equal(selected.selected?.providerKey, 'texin');
  } finally {
    if (savedBeep.key === undefined) delete process.env.BEEP_API_KEY;
    else process.env.BEEP_API_KEY = savedBeep.key;
    if (savedBeep.user === undefined) delete process.env.BEEP_USER_ID;
    else process.env.BEEP_USER_ID = savedBeep.user;
    if (savedBeep.base === undefined) delete process.env.BEEP_BASE_URL;
    else process.env.BEEP_BASE_URL = savedBeep.base;
    if (savedBeep.sender === undefined) delete process.env.BEEP_SENDER_ID;
    else process.env.BEEP_SENDER_ID = savedBeep.sender;
    if (savedTexin === undefined) delete process.env.TEXIN_API_KEY;
    else process.env.TEXIN_API_KEY = savedTexin;
  }
});
