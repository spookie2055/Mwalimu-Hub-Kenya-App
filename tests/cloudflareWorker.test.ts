import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

function createMockAssets() {
  return {
    calledWith: '',
    async fetch(req: Request) {
      this.calledWith = new URL(req.url).pathname;
      return new Response('<html>SPA</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    },
  };
}

test('worker /api/wafula/status reports unconfigured honestly when key is missing', async () => {
  const assets = createMockAssets();
  const res = await worker.fetch(
    new Request('https://mwalimuhubtool.online/api/wafula/status', { method: 'GET' }),
    { ASSETS: assets }
  );
  assert.equal(res.status, 200);
  const json = (await res.json()) as { ok: boolean; configured: boolean; model: string };
  assert.equal(json.ok, true);
  assert.equal(json.configured, false);
  assert.equal(json.model, 'gemini-helium');
});

test('worker requires a signed-in administrator for Wafula Admin APIs', async () => {
  const res = await worker.fetch(
    new Request('https://mwalimuhubtool.online/api/wafula/admin/providers'),
    { ASSETS: createMockAssets(), SUPABASE_ANON_KEY: 'test-publishable-key-long-enough' }
  );
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'Sign in required.' });
});

test('worker serves Wafula Admin provider configuration from Supabase', async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: '11111111-1111-4111-8111-111111111111' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/profiles?')) {
      return new Response(JSON.stringify([{ id: '11111111-1111-4111-8111-111111111111', role: 'admin', school_id: null }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/wafula_provider_config?')) {
      return new Response(JSON.stringify([
        {
          provider_key: 'gemini',
          display_name: 'Google Gemini',
          default_model: 'gemini-helium',
          base_url: '',
          secret_env_name: 'GEMINI_API_KEY',
          is_enabled: true,
          is_active: true,
          is_fallback: true,
          supports_streaming: true,
          supports_vision: true,
          timeout_ms: 25000,
          max_output_tokens: 2048,
          priority: 1,
        },
      ]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch ${url}`);
  }) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/wafula/admin/providers', {
        headers: {
          Authorization: 'Bearer header.payload.signature',
          'x-supabase-apikey': 'test-publishable-key-long-enough',
        },
      }),
      {
        ASSETS: createMockAssets(),
        SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co',
        GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890',
      }
    );
    assert.equal(res.status, 200);
    const json = await res.json() as { ok: boolean; providers: Array<Record<string, unknown>> };
    assert.equal(json.ok, true);
    assert.equal(json.providers.length, 1);
    assert.equal(json.providers[0].credentialsConfigured, true);
    assert.equal(json.providers[0].secretEnvName, 'GEMINI_API_KEY');
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker /api/gemini returns 503 when GEMINI_API_KEY is missing', async () => {
  const res = await worker.fetch(
    new Request('https://mwalimuhubtool.online/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hello' }),
    }),
    { ASSETS: createMockAssets() }
  );
  assert.equal(res.status, 503);
});

test('worker /api/gemini calls Interactions API with x-goog-api-key header, minimal thinking, and store: false', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders = new Headers();
  let capturedBody: Record<string, unknown> = {};

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = new Headers(init?.headers);
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({ output_text: 'Habari rafiki!' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Hi',
          generation_config: { temperature: 0.7, thinking_budget: 100 },
        }),
      }),
      { ASSETS: createMockAssets(), GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890' }
    );
    assert.equal(res.status, 200);
    assert.equal(capturedUrl, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(capturedHeaders.get('x-goog-api-key'), 'AIzaSyTestFakeKey1234567890');
    assert.equal(capturedHeaders.get('User-Agent'), 'aistudio-build');
    assert.equal(capturedBody.model, 'gemini-helium');
    assert.equal(capturedBody.store, false);
    const gc = capturedBody.generation_config as Record<string, unknown>;
    assert.equal(gc.thinking_level, 'minimal');
    assert.equal(gc.temperature, undefined);
    assert.equal(gc.thinking_budget, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker /api/gemini rejects invalid JSON with 400', async () => {
  const res = await worker.fetch(
    new Request('https://mwalimuhubtool.online/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    }),
    { ASSETS: createMockAssets(), GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890' }
  );
  assert.equal(res.status, 400);
});

test('worker /api/wafula/chat/stream emits meta, delta, and done SSE events', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"event_type":"step.delta","delta":{"type":"text","text":"Habari "}}\n\n'
          )
        );
        controller.enqueue(
          encoder.encode(
            'data: {"event_type":"step.delta","delta":{"type":"text","text":"rafiki!"}}\n\n'
          )
        );
        controller.close();
      },
    });
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/wafula/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Hi Wafula', mode: 'learner' }),
      }),
      { ASSETS: createMockAssets(), GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890' }
    );
    assert.equal(res.status, 200);
    const sse = await res.text();
    assert.ok(sse.includes('event: meta'));
    assert.ok(sse.includes('event: delta'));
    assert.ok(sse.includes('Habari '));
    assert.ok(sse.includes('rafiki!'));
    assert.ok(sse.includes('event: done'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker serves SPA assets for non-API routes and 501 JSON for unproxied API routes', async () => {
  const assets = createMockAssets();
  const spaRes = await worker.fetch(
    new Request('https://mwalimuhubtool.online/library?category=schemes_of_work'),
    { ASSETS: assets }
  );
  assert.equal(spaRes.status, 200);
  assert.equal(assets.calledWith, '/index.html');

  const apiRes = await worker.fetch(
    new Request('https://mwalimuhubtool.online/api/unknown-route'),
    { ASSETS: assets }
  );
  assert.equal(apiRes.status, 501);
  assert.ok((apiRes.headers.get('content-type') || '').includes('application/json'));
});

test('worker forwards API requests using the BACKEND_ORIGIN binding', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    capturedUrl = String(input);
    return new Response('proxied', { status: 200 });
  }) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/example?enabled=true'),
      {
        ASSETS: createMockAssets(),
        BACKEND_ORIGIN: 'https://api.example.com/',
      }
    );
    assert.equal(res.status, 200);
    assert.equal(
      capturedUrl,
      'https://api.example.com/api/example?enabled=true'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker does not proxy Express API routes to a Supabase project origin', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response('unexpected proxy', { status: 200 });
  }) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request('https://mwalimuhubtool.online/api/example'),
      {
        ASSETS: createMockAssets(),
        BACKEND_ORIGIN: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co',
      }
    );
    assert.equal(res.status, 501);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker serves valid discovery files with clean headers and blocks HTML fallback', async () => {
  const files: Record<string, { body: string; type: string }> = {
    '/sitemap.xml': {
      body: '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://www.mwalimuhubtool.online/</loc></url></urlset>',
      type: 'application/xml',
    },
    '/robots.txt': {
      body: 'User-agent: *\nAllow: /\nSitemap: https://www.mwalimuhubtool.online/sitemap.xml\n',
      type: 'text/plain',
    },
    '/llms.txt': {
      body: '# Mwalimu Hub\n\n> Kenyan education platform.\n',
      type: 'text/plain',
    },
    '/.well-known/ard.json': {
      body: JSON.stringify({ specVersion: '1.0', entries: [] }),
      type: 'application/json',
    },
    '/.well-known/ai-catalog.json': {
      body: JSON.stringify({ specVersion: '1.0', entries: [] }),
      type: 'application/json',
    },
  };

  const assets = {
    async fetch(req: Request) {
      const p = new URL(req.url).pathname;
      if (files[p]) {
        return new Response(files[p].body, {
          status: 200,
          headers: {
            'Content-Type': files[p].type,
            'Cache-Control': 'no-cache, no-store, must-revalidate, public, max-age=3600',
          },
        });
      }
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    },
  };

  for (const [pathname, expectedType] of [
    ['/sitemap.xml', 'application/xml; charset=utf-8'],
    ['/robots.txt', 'text/plain; charset=utf-8'],
    ['/llms.txt', 'text/plain; charset=utf-8'],
    ['/.well-known/ard.json', 'application/json; charset=utf-8'],
    ['/.well-known/ai-catalog.json', 'application/json; charset=utf-8'],
  ] as const) {
    const res = await worker.fetch(
      new Request(`https://www.mwalimuhubtool.online${pathname}`),
      { ASSETS: assets }
    );
    assert.equal(res.status, 200, `${pathname} should return 200`);
    assert.equal(res.headers.get('content-type'), expectedType, `${pathname} content-type`);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=3600', `${pathname} clean cache-control`);
    const body = await res.text();
    assert.ok(!/<!doctype\s+html/i.test(body), `${pathname} must not return HTML`);
  }

  // Unknown .well-known file must return 404 JSON instead of HTML SPA shell
  const unknown = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/.well-known/missing.json'),
    { ASSETS: assets }
  );
  assert.equal(unknown.status, 404);
  assert.ok((unknown.headers.get('content-type') || '').includes('application/json'));
});

test('worker detects quoted and aliased Gemini keys without leaking them', async () => {
  const assets = createMockAssets();
  const statusAlias = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/status', { method: 'GET' }),
    { ASSETS: assets, GOOGLE_GEMINI_API_KEY: '  "AIzaSyQuotedTestKey123456789"  ' }
  );
  assert.equal(statusAlias.status, 200);
  const body = await statusAlias.text();
  assert.ok(!body.includes('AIzaSyQuotedTestKey123456789'), 'must never leak key');
  const json = JSON.parse(body) as { configured: boolean; keySource: string };
  assert.equal(json.configured, true);
  assert.equal(json.keySource, 'GOOGLE_GEMINI_API_KEY');
});

test('worker diagnoses invalid key errors, redacts secrets, handles OPTIONS preflight, and flushes trailing CRLF SSE chunk', async () => {
  const preflight = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/chat', {
      method: 'OPTIONS',
      headers: { Origin: 'https://mwalimuhubtool.online' },
    }),
    { ASSETS: createMockAssets() }
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://mwalimuhubtool.online');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({ error: { message: 'API key not valid: AIzaSyBadKey1234567890' } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;
  try {
    const res = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/wafula/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Hi',
          history: [{ role: 'user', text: 'Previous note' }],
        }),
      }),
      { ASSETS: createMockAssets(), GEMINI_API_KEY: 'AIzaSyBadKey1234567890' }
    );
    assert.equal(res.status, 502);
    const json = (await res.json()) as { code: string; error: string };
    assert.equal(json.code, 'api_key_invalid');
    assert.ok(!json.error.includes('AIzaSyBadKey1234567890'));
  } finally {
    globalThis.fetch = originalFetch;
  }

  // CRLF stream with trailing chunk missing final blank line
  globalThis.fetch = (async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"event_type":"step.delta","delta":{"type":"text","text":"Sawa "}}\r\n\r\n' +
              'data: {"event_type":"step.delta","delta":{"type":"text","text":"rafiki!"}}'
          )
        );
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }) as typeof fetch;
  try {
    const streamRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/wafula/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Hi' }),
      }),
      { ASSETS: createMockAssets(), GEMINI_API_KEY: 'AIzaSyStreamTestKey123456' }
    );
    const sse = await streamRes.text();
    assert.ok(sse.includes('Sawa '));
    assert.ok(sse.includes('rafiki!'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker serves honest /api/health, PATCH CORS preflight, and diagnostic 501 responses', async () => {
  const healthRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/health', {
      headers: { Origin: 'https://www.mwalimuhubtool.online' },
    }),
    {
      ASSETS: createMockAssets(),
      APP_ENV: 'production',
      SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_not_a_service_key',
    }
  );
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as {
    ok: boolean;
    runtime: string;
    publicLibraryReady: boolean;
    serviceRoleConfigured: boolean;
    backendOriginConfigured: boolean;
  };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.runtime, 'cloudflare-workers');
  assert.equal(healthJson.serviceRoleConfigured, false);
  assert.equal(healthJson.publicLibraryReady, false);
  assert.equal(healthJson.backendOriginConfigured, false);
  assert.equal(healthRes.headers.get('access-control-allow-origin'), 'https://www.mwalimuhubtool.online');

  const preflight = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/wafula/admin/providers', {
      method: 'OPTIONS',
      headers: { Origin: 'https://www.mwalimuhubtool.online' },
    }),
    { ASSETS: createMockAssets() }
  );
  assert.equal(preflight.status, 204);
  assert.ok((preflight.headers.get('access-control-allow-methods') || '').includes('PATCH'));

  const unmigratedRes = await worker.fetch(
    new Request('https://www.mwalimuhubtool.online/api/sms/send', {
      headers: { Origin: 'https://www.mwalimuhubtool.online' },
    }),
    { ASSETS: createMockAssets() }
  );
  assert.equal(unmigratedRes.status, 501);
  assert.equal(unmigratedRes.headers.get('access-control-allow-origin'), 'https://www.mwalimuhubtool.online');
  const unmigratedJson = (await unmigratedRes.json()) as {
    code: string;
    subsystem: string;
    hint: string;
  };
  assert.equal(unmigratedJson.code, 'endpoint_not_migrated');
  assert.equal(unmigratedJson.subsystem, 'sms');
  assert.ok(unmigratedJson.hint.includes('BACKEND_ORIGIN'));
});

test('worker Wafula Admin writes chunk_index and blocks invalid sourceUrl / provider baseUrl', async () => {
  const originalFetch = globalThis.fetch;
  let capturedChunks: Array<Record<string, unknown>> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: '11111111-1111-4111-8111-111111111111' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/profiles?')) {
      return new Response(
        JSON.stringify([{ id: '11111111-1111-4111-8111-111111111111', role: 'admin', school_id: null }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/rest/v1/wafula_knowledge_sources')) {
      return new Response(
        JSON.stringify([{ id: '22222222-2222-4222-8222-222222222222' }]),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/rest/v1/wafula_document_chunks')) {
      capturedChunks = JSON.parse(String(init?.body || '[]')) as Array<Record<string, unknown>>;
      return new Response('', { status: 201 });
    }
    if (url.includes('/rest/v1/wafula_provider_config?provider_key=eq.openai')) {
      return new Response(
        JSON.stringify([{ provider_key: 'openai', timeout_ms: 30000, max_output_tokens: 2048, priority: 2 }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch ${url}`);
  }) as typeof fetch;

  const env = {
    ASSETS: createMockAssets(),
    SUPABASE_URL: 'https://ljibrxmcxmnlpxvcwoxv.supabase.co',
    SUPABASE_ANON_KEY: 'test-publishable-key-long-enough',
  };
  const headers = {
    Authorization: 'Bearer header.payload.signature',
    'Content-Type': 'application/json',
    Origin: 'https://www.mwalimuhubtool.online',
  };

  try {
    // Reject javascript: source URL
    const badSourceRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/wafula/admin/knowledge', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'Bad URL Source',
          content: 'Sample reference text.',
          sourceUrl: 'javascript:alert(1)',
        }),
      }),
      env
    );
    assert.equal(badSourceRes.status, 400);
    assert.equal(badSourceRes.headers.get('access-control-allow-origin'), 'https://www.mwalimuhubtool.online');

    // Valid source emits chunk_index (matches live schema) and never emits `index`
    const okSourceRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/wafula/admin/knowledge', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'CBC Science Guide',
          content: 'Grade 7 integrated science notes for Term 1.',
          sourceUrl: 'https://kicd.ac.ke/curriculum',
        }),
      }),
      env
    );
    assert.equal(okSourceRes.status, 200);
    assert.equal(capturedChunks.length, 1);
    assert.equal(capturedChunks[0].chunk_index, 0);
    assert.equal(capturedChunks[0].index, undefined);

    // Reject private/non-HTTPS provider baseUrl
    const badProviderRes = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/api/wafula/admin/providers', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          providerKey: 'openai',
          baseUrl: 'http://127.0.0.1:8080/v1',
        }),
      }),
      env
    );
    assert.equal(badProviderRes.status, 400);
    assert.equal(badProviderRes.headers.get('access-control-allow-origin'), 'https://www.mwalimuhubtool.online');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker serves valid robots.txt and discovery HEAD requests reliably on www and apex with canonical fallback', async () => {
  const realHeadAwareAssets = (files: Record<string, { body: string; type: string }>) => ({
    async fetch(req: Request) {
      const p = new URL(req.url).pathname;
      const entry = files[p];
      if (!entry) {
        return new Response('<!doctype html><html><body>404</body></html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      // Mimic real Cloudflare Assets behaviour: HEAD returns empty body
      return new Response(req.method === 'HEAD' ? null : entry.body, {
        status: 200,
        headers: { 'Content-Type': entry.type },
      });
    },
  });

  const validSitemap = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://mwalimuhubtool.online/</loc></url></urlset>';
  const validLlms = '# Mwalimu Hub Kenya\n\n> Overview.\n';
  const validRobots = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin/',
    'Disallow: /teach/',
    'Disallow: /learn/',
    'Disallow: /login',
    'Disallow: /pay/',
    'Disallow: /change-password',
    'Disallow: /results/',
    'Disallow: /seo/',
    'Disallow: /ref/',
    'Sitemap: https://mwalimuhubtool.online/sitemap.xml',
    '',
  ].join('\n');

  const assets = realHeadAwareAssets({
    '/robots.txt': { body: validRobots, type: 'text/plain; charset=utf-8' },
    '/sitemap.xml': { body: validSitemap, type: 'application/xml; charset=utf-8' },
    '/llms.txt': { body: validLlms, type: 'text/plain; charset=utf-8' },
  });

  // HEAD on /sitemap.xml and /llms.txt must return 200 (never 404 due to empty HEAD body)
  for (const [p, expectedType] of [
    ['/sitemap.xml', 'application/xml; charset=utf-8'],
    ['/llms.txt', 'text/plain; charset=utf-8'],
  ] as const) {
    const headRes = await worker.fetch(
      new Request(`https://mwalimuhubtool.online${p}`, { method: 'HEAD' }),
      { ASSETS: assets }
    );
    assert.equal(headRes.status, 200, `HEAD ${p} must return 200`);
    assert.equal(headRes.headers.get('content-type'), expectedType);
    assert.equal(headRes.headers.get('cache-control'), 'public, max-age=3600');
    assert.equal(await headRes.text(), '');
  }

  // Both GET and HEAD on apex and www /robots.txt must return 200 directly with zero redirects
  for (const origin of ['https://mwalimuhubtool.online', 'https://www.mwalimuhubtool.online']) {
    const getRes = await worker.fetch(new Request(`${origin}/robots.txt`, { method: 'GET' }), { ASSETS: assets });
    assert.equal(getRes.status, 200, `GET ${origin}/robots.txt must return 200`);
    assert.equal(getRes.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(getRes.headers.get('cache-control'), 'public, max-age=3600');
    assert.equal(getRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const body = await getRes.text();
    assert.equal(Number(getRes.headers.get('content-length')), new TextEncoder().encode(body).byteLength);
    assert.ok(body.includes('Sitemap: https://mwalimuhubtool.online/sitemap.xml'));
    assert.ok(body.includes('Disallow: /admin/'));
    assert.ok(body.includes('Disallow: /ref/'));
    assert.ok(!/<!doctype\s+html/i.test(body));

    const headRes = await worker.fetch(new Request(`${origin}/robots.txt`, { method: 'HEAD' }), { ASSETS: assets });
    assert.equal(headRes.status, 200, `HEAD ${origin}/robots.txt must return 200`);
    assert.equal(headRes.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(headRes.headers.get('cache-control'), 'public, max-age=3600');
    assert.equal(headRes.headers.get('content-length'), getRes.headers.get('content-length'));
    assert.equal(await headRes.text(), '');
  }

  // Canonical fallback when ASSETS is missing, throws, returns 404, HTML, empty, or incomplete robots.txt
  const brokenEnvs = [
    {},
    { ASSETS: { fetch: async () => { throw new Error('ASSETS outage'); } } },
    { ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) } },
    { ASSETS: { fetch: async () => new Response('<!doctype html><html>SPA</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) } },
    { ASSETS: { fetch: async () => new Response('   ', { status: 200, headers: { 'Content-Type': 'text/plain' } }) } },
    { ASSETS: { fetch: async () => new Response('User-agent: *\nAllow: /\n', { status: 200, headers: { 'Content-Type': 'text/plain' } }) } },
  ];

  for (const [idx, env] of brokenEnvs.entries()) {
    const getFallback = await worker.fetch(
      new Request('https://mwalimuhubtool.online/robots.txt', { method: 'GET' }),
      env
    );
    assert.equal(getFallback.status, 200, `fallback scenario #${idx} GET must return 200`);
    assert.equal(getFallback.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(getFallback.headers.get('cache-control'), 'public, max-age=3600');
    const txt = await getFallback.text();
    assert.ok(txt.includes('User-agent: *'));
    assert.ok(txt.includes('Sitemap: https://mwalimuhubtool.online/sitemap.xml'));
    for (const priv of ['/api/', '/admin/', '/teach/', '/learn/', '/login', '/pay/', '/change-password', '/results/', '/seo/', '/ref/']) {
      assert.ok(txt.includes(`Disallow: ${priv}`), `fallback #${idx} must preserve Disallow: ${priv}`);
    }
    assert.ok(!/BACKEND_ORIGIN|SUPABASE|GEMINI/i.test(txt), 'robots.txt must never leak backend config');
    assert.ok(!/<!doctype\s+html/i.test(txt));

    const headFallback = await worker.fetch(
      new Request('https://www.mwalimuhubtool.online/robots.txt', { method: 'HEAD' }),
      env
    );
    assert.equal(headFallback.status, 200, `fallback scenario #${idx} www HEAD must return 200`);
    assert.equal(headFallback.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(headFallback.headers.get('content-length'), getFallback.headers.get('content-length'));
    assert.equal(await headFallback.text(), '');
  }

  // Unsupported method returns 405
  const postRes = await worker.fetch(
    new Request('https://mwalimuhubtool.online/robots.txt', { method: 'POST' }),
    { ASSETS: assets }
  );
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get('allow'), 'GET, HEAD');
});

