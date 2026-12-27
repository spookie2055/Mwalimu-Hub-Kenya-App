import { handlePublicLibraryRequest, isPublicLibraryPath } from './publicLibrary.js';
import { handleWafulaAdminRequest } from './wafulaAdmin.js';

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const MAX_BODY_BYTES = 100_000;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const GEMINI_TIMEOUT_MS = 25_000;
const ALLOWED_CORS_ORIGINS = new Set([
  'https://www.mwalimuhubtool.online',
  'https://mwalimuhubtool.online',
]);

function corsHeadersFor(request) {
  const origin = request.headers.get('Origin') || '';
  if (!ALLOWED_CORS_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, Authorization, x-wafula-ticket, x-public-lib-token, x-supabase-apikey',
    Vary: 'Origin',
  };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function redactSecret(text, secret = '') {
  let out = String(text || '');
  if (secret && secret.length >= 8) {
    out = out.split(secret).join('[redacted]');
  }
  return out
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .slice(0, 240);
}

function stripSurroundingQuotes(raw) {
  const trimmed = String(raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function resolveApiKeyInfo(env) {
  const candidates = [
    ['GEMINI_API_KEY', env?.GEMINI_API_KEY],
    ['GOOGLE_API_KEY', env?.GOOGLE_API_KEY],
    ['GOOGLE_GEMINI_API_KEY', env?.GOOGLE_GEMINI_API_KEY],
    ['GEMINI_KEY', env?.GEMINI_KEY],
  ];
  for (const [source, raw] of candidates) {
    if (typeof raw !== 'string') continue;
    const val = stripSurroundingQuotes(raw);
    if (!val || val.length < 10) continue;
    if (/^(your[_-]|replace[_-]|placeholder|changeme|example|<.*>)/i.test(val)) continue;
    return { apiKey: val, source };
  }
  return { apiKey: '', source: 'none' };
}

function resolveApiKey(env) {
  return resolveApiKeyInfo(env).apiKey;
}

function diagnoseUpstreamError(status, rawText, secret = '') {
  let msg = rawText || '';
  try {
    const errJson = JSON.parse(rawText);
    msg = errJson?.error?.message || rawText;
  } catch {
    /* keep rawText */
  }
  const lower = String(msg).toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 502,
      code: 'api_key_invalid',
      error:
        'Your Gemini API key was rejected by Google. Check GEMINI_API_KEY in Cloudflare Workers → Settings → Variables and Secrets (Production) and verify it is active.',
    };
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'rate_limited',
      error:
        'Gemini rate limit or quota reached momentarily. Please wait a moment and try again.',
    };
  }
  if (status === 404 && lower.includes('model')) {
    return {
      status: 502,
      code: 'model_error',
      error: `Requested Gemini model was not found. Defaulting to ${DEFAULT_GEMINI_MODEL} is recommended.`,
    };
  }
  return {
    status: status >= 400 ? status : 502,
    code: 'upstream_error',
    error: redactSecret(msg, secret) || 'Gemini request failed.',
  };
}

function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== 'object') return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.steps)) {
    const parts = [];
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') {
            parts.push(block.text);
          }
        }
      }
    }
    if (parts.length > 0) return parts.join('').trim();
  }
  if (Array.isArray(interaction.outputs)) {
    const parts = [];
    for (const out of interaction.outputs) {
      if (typeof out?.text === 'string') parts.push(out.text);
      else if (Array.isArray(out?.content)) {
        for (const c of out.content) {
          if (typeof c?.text === 'string') parts.push(c.text);
        }
      }
    }
    if (parts.length > 0) return parts.join('').trim();
  }
  return '';
}

function buildWafulaSystemPrompt(mode = 'research', grade = '', subject = '', language = 'en') {
  const modeGuidance = {
    research: 'Give clear, accurate facts with practical Kenyan context.',
    explain: 'Explain simply with everyday Kenyan examples, like a warm mentor sitting beside them.',
    quiz: 'Give 3 crisp practice questions followed by a short answer key at the bottom.',
    career: 'Discuss Kenyan CBC Senior School pathways (STEM, Social Sciences, Arts & Sports) honestly.',
    teacher: 'Collaborate as a practical Kenyan CBC/CBE colleague for schemes, lesson plans, and rubrics.',
    learner: 'Guide patiently with relatable examples and warm encouragement.',
    admin: 'Help with practical school planning and clear staff communication.',
  };
  return [
    'You are Wafula — a warm, genuine, approachable blue bird companion and study buddy at Mwalimu Hub (Kenyan CBC schools).',
    'Speak like a kind, sharp friend sitting beside the learner or teacher. Use natural contractions, match their mood, keep simple chats snappy (1-3 sentences), and avoid stiff AI openers like "Certainly!", "Great question!", or "As an AI".',
    language === 'sw'
      ? 'Respond primarily in warm, natural everyday Kiswahili.'
      : 'Respond in clear, warm Kenyan/international English.',
    modeGuidance[mode] || modeGuidance.research,
    grade ? `Grade/Level: ${grade}` : '',
    subject ? `Subject/Learning Area: ${subject}` : '',
    'Never invent sources, page numbers, or stats. Say plainly if unsure.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildQuotaSnapshot() {
  const tomorrow = new Date();
  tomorrow.setUTCHours(24, 0, 0, 0);
  return {
    usedToday: 0,
    limitPerDay: 25,
    libraryLimitPerDay: 250,
    remaining: 25,
    resetsAt: tomorrow.toISOString(),
    activeRequests: 0,
    maxConcurrent: 8,
  };
}

function buildInputPayload(history, question) {
  const cleanHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .map((turn) => {
          if (!turn || typeof turn !== 'object') return null;
          const role = turn.role === 'assistant' ? 'assistant' : turn.role === 'user' ? 'user' : null;
          const rawText = typeof turn.content === 'string' ? turn.content : typeof turn.text === 'string' ? turn.text : '';
          const text = rawText.trim().slice(0, 1800);
          return role && text ? { role, text } : null;
        })
        .filter(Boolean)
    : [];

  if (cleanHistory.length === 0) return question;
  return [
    ...cleanHistory.map((item) => ({
      type: item.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: item.text }],
    })),
    {
      type: 'user_input',
      content: [{ type: 'text', text: question }],
    },
  ];
}

function thinkingLevelForModel(model, requested) {
  const allowed = new Set(['minimal', 'low', 'medium', 'high']);
  if (typeof requested === 'string' && allowed.has(requested.toLowerCase())) {
    const lower = requested.toLowerCase();
    if (lower === 'minimal' && model !== 'gemini-helium' && model !== 'gemini-3.5-flash-lite') {
      return 'low';
    }
    return lower;
  }
  return model === 'gemini-helium' || model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low';
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (!raw.trim()) return { ok: false, status: 400, error: 'Request body is required.' };
  if (raw.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Request body is too large.' };
  }
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: 400, error: 'Expected a JSON object body.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }
}

async function callGeminiInteractions(apiKey, payload, timeoutMs = GEMINI_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function handleGeminiProxy(request, env) {
  const apiKey = resolveApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'GEMINI_API_KEY is not configured on this Cloudflare Worker. Run `wrangler secret put GEMINI_API_KEY`.',
      },
      503
    );
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const body = parsed.data;

  const model =
    typeof body.model === 'string' && body.model.trim() ? body.model.trim() : DEFAULT_GEMINI_MODEL;
  const input = body.input ?? (typeof body.prompt === 'string' ? body.prompt.trim() : '');
  if (!input || (typeof input === 'string' && !input.trim())) {
    return jsonResponse({ error: 'Provide either "input" or "prompt".' }, 400);
  }

  const wantStream = Boolean(body.stream);
  const genCfg =
    body.generation_config && typeof body.generation_config === 'object'
      ? { ...body.generation_config }
      : {};
  genCfg.thinking_level = thinkingLevelForModel(model, genCfg.thinking_level);
  // Never pass deprecated sampling parameters to Gemini 4 / Helium models
  delete genCfg.temperature;
  delete genCfg.top_p;
  delete genCfg.top_k;
  delete genCfg.thinking_budget;

  const upstreamPayload = {
    model,
    input,
    ...(typeof body.system_instruction === 'string' && body.system_instruction.trim()
      ? { system_instruction: body.system_instruction.trim() }
      : {}),
    generation_config: genCfg,
    store: false,
    ...(wantStream ? { stream: true } : {}),
  };

  const cors = corsHeadersFor(request);
  try {
    const response = await callGeminiInteractions(apiKey, upstreamPayload, wantStream ? 45_000 : GEMINI_TIMEOUT_MS);
    if (wantStream && response.ok) {
      return new Response(response.body, {
        status: response.status,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          ...cors,
        },
      });
    }

    const rawText = await response.text();
    if (!response.ok) {
      const diagnosed = diagnoseUpstreamError(response.status, rawText, apiKey);
      return jsonResponse({ error: diagnosed.error, code: diagnosed.code }, diagnosed.status, cors);
    }

    return new Response(rawText, {
      status: response.status,
      headers: { ...JSON_HEADERS, ...cors },
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        error: isAbort
          ? 'Gemini took too long to respond. Please try again.'
          : redactSecret(err instanceof Error ? err.message : 'Failed to reach Gemini API.', apiKey),
        code: isAbort ? 'timeout' : 'upstream_error',
      },
      isAbort ? 504 : 502,
      cors
    );
  }
}

async function handleWafulaChat(request, env) {
  const apiKey = resolveApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Wafula AI is waiting for GEMINI_API_KEY on this Cloudflare Worker. Run `wrangler secret put GEMINI_API_KEY`.',
        code: 'ai_not_configured',
        quota: buildQuotaSnapshot(),
      },
      503
    );
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const body = parsed.data;
  const question = String(body.question ?? body.message ?? '').trim().slice(0, 2000);
  if (!question) {
    return jsonResponse({ error: 'Please type a question for Wafula first.' }, 400);
  }

  const mode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'research';
  const grade = typeof body.grade === 'string' ? body.grade.trim().slice(0, 40) : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 60) : '';
  const language = body.language === 'sw' ? 'sw' : 'en';

  const cors = corsHeadersFor(request);
  try {
    const response = await callGeminiInteractions(apiKey, {
      model: DEFAULT_GEMINI_MODEL,
      input: buildInputPayload(body.history, question),
      system_instruction: buildWafulaSystemPrompt(mode, grade, subject, language),
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const rawText = await response.text();
    if (!response.ok) {
      const diagnosed = diagnoseUpstreamError(response.status, rawText, apiKey);
      return jsonResponse(
        { error: diagnosed.error, code: diagnosed.code, quota: buildQuotaSnapshot() },
        diagnosed.status,
        cors
      );
    }

    const interaction = JSON.parse(rawText);
    const reply = extractInteractionText(interaction);
    if (!reply) {
      return jsonResponse({ error: 'Wafula returned an empty response. Please try again.' }, 502, cors);
    }

    return jsonResponse(
      {
        ok: true,
        reply,
        assistant: 'Wafula',
        model: DEFAULT_GEMINI_MODEL,
        mode,
        quota: buildQuotaSnapshot(),
      },
      200,
      cors
    );
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        error: isAbort
          ? 'Wafula took too long to respond. Please try again.'
          : redactSecret(err instanceof Error ? err.message : 'Failed to reach Gemini API.', apiKey),
        code: isAbort ? 'timeout' : 'upstream_error',
        quota: buildQuotaSnapshot(),
      },
      isAbort ? 504 : 502,
      cors
    );
  }
}

async function handleWafulaStream(request, env) {
  const apiKey = resolveApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error:
          'Wafula AI is waiting for GEMINI_API_KEY on this Cloudflare Worker. Run `wrangler secret put GEMINI_API_KEY`.',
      },
      503
    );
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const body = parsed.data;
  const message = String(body.message ?? body.question ?? '').trim().slice(0, 3000);
  if (!message) return jsonResponse({ error: 'Please enter a message for Wafula.' }, 400);

  const mode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'learner';
  const grade = typeof body.gradeLevel === 'string' ? body.gradeLevel.trim().slice(0, 40) : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
  const language = body.language === 'sw' ? 'sw' : 'en';

  const encoder = new TextEncoder();
  const formatEvent = (event, data) =>
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => controller.enqueue(formatEvent(event, data));
      send('meta', {
        conversationId: typeof body.conversationId === 'string' ? body.conversationId : null,
        mode,
        sourceMode: 'general_knowledge',
        sourceNotice: '',
        citations: [],
        safeguarding: null,
        migrationRequired: false,
      });

      try {
        const upstream = await callGeminiInteractions(
          apiKey,
          {
            model: DEFAULT_GEMINI_MODEL,
            input: buildInputPayload(body.history, message),
            system_instruction: buildWafulaSystemPrompt(mode, grade, subject, language),
            generation_config: { thinking_level: 'minimal' },
            stream: true,
            store: false,
          },
          45_000
        );

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => '');
          const diagnosed = diagnoseUpstreamError(upstream.status, errText, apiKey);
          send('error', { error: diagnosed.error, code: diagnosed.code });
          controller.close();
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullReply = '';

        const processBlock = (block) => {
          const lines = block.split(/\r?\n/);
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr || dataStr === '[DONE]') return;
          try {
            const evt = JSON.parse(dataStr);
            if (evt?.event_type === 'step.delta' && evt?.delta?.type === 'text' && evt.delta.text) {
              fullReply += evt.delta.text;
              send('delta', { text: evt.delta.text });
            }
          } catch {
            /* ignore malformed upstream SSE chunk */
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/\r?\n\r?\n/);
          buffer = parts.pop() || '';
          for (const block of parts) processBlock(block);
        }
        if (buffer.trim()) {
          processBlock(buffer);
        }

        send('done', {
          conversationId: typeof body.conversationId === 'string' ? body.conversationId : null,
          reply: fullReply.trim(),
          providerKey: 'gemini',
          model: DEFAULT_GEMINI_MODEL,
          mascotState: 'explaining',
          sourceMode: 'general_knowledge',
          citations: [],
          safeguarding: null,
          migrationRequired: false,
        });
      } catch (err) {
        send('error', {
          error: redactSecret(
            err instanceof Error ? err.message : 'Wafula stream interrupted.',
            apiKey
          ),
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...corsHeadersFor(request),
    },
  });
}

async function proxyToBackendOrigin(request, env, url) {
  const configuredOrigin = env?.backendOrigin ?? env?.BACKEND_ORIGIN;
  const origin = typeof configuredOrigin === 'string' ? configuredOrigin.trim().replace(/\/+$/, '') : '';
  if (!origin) return null;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') return null;
    // Never proxy /api/* to a bare Supabase project URL (Supabase doesn't expose Express /api routes)
    if (/\.supabase\.(co|in)$/i.test(parsedOrigin.hostname)) return null;
  } catch {
    return null;
  }

  const targetUrl = `${parsedOrigin.origin}${url.pathname}${url.search}`;
  const headers = new Headers(request.headers);
  headers.delete('host');
  const init = {
    method: request.method,
    headers,
    ...(request.method !== 'GET' && request.method !== 'HEAD' ? { body: request.body } : {}),
  };
  return fetch(targetUrl, init);
}

const DISCOVERY_ROUTES = {
  '/sitemap.xml': { contentType: 'application/xml; charset=utf-8', kind: 'xml' },
  '/robots.txt': { contentType: 'text/plain; charset=utf-8', kind: 'text' },
  '/llms.txt': { contentType: 'text/plain; charset=utf-8', kind: 'markdown' },
  '/.well-known/ard.json': { contentType: 'application/json; charset=utf-8', kind: 'json' },
  '/.well-known/ai-catalog.json': { contentType: 'application/json; charset=utf-8', kind: 'json' },
};

function isValidDiscoveryPayload(kind, bodyText, contentTypeHeader) {
  const lowerType = String(contentTypeHeader || '').toLowerCase();
  if (lowerType.includes('text/html')) return false;
  const trimmed = String(bodyText || '').trimStart();
  if (!trimmed) return false;
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) return false;
  if (kind === 'xml') {
    return trimmed.startsWith('<?xml') && trimmed.includes('<urlset');
  }
  if (kind === 'markdown') {
    return /^#\s+\S/m.test(trimmed);
  }
  if (kind === 'json') {
    try {
      const parsed = JSON.parse(trimmed);
      return Boolean(parsed && typeof parsed === 'object' && Array.isArray(parsed.entries));
    } catch {
      return false;
    }
  }
  return true;
}

function buildDiscoveryResponse(body, contentType, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

async function handleDiscoveryFile(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const spec = DISCOVERY_ROUTES[url.pathname];
  if (!spec) {
    // Never let unknown /.well-known/* fall back to the HTML SPA shell
    const assetRes = await env.ASSETS.fetch(request);
    const assetType = (assetRes.headers.get('content-type') || '').toLowerCase();
    if (assetRes.ok && !assetType.includes('text/html')) {
      const headers = new Headers(assetRes.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // Prefer dynamic backend sitemap when BACKEND_ORIGIN is configured and returns valid XML
  if (url.pathname === '/sitemap.xml' && env?.BACKEND_ORIGIN) {
    try {
      const upstream = await proxyToBackendOrigin(request, env, url);
      if (upstream && upstream.ok) {
        const text = await upstream.text();
        if (isValidDiscoveryPayload('xml', text, upstream.headers.get('content-type'))) {
          return buildDiscoveryResponse(request.method === 'HEAD' ? null : text, spec.contentType, 200);
        }
      }
    } catch {
      // Fall through to bundled static sitemap.xml
    }
  }

  const assetRes = await env.ASSETS.fetch(request);
  if (assetRes.ok) {
    const text = await assetRes.text();
    if (isValidDiscoveryPayload(spec.kind, text, assetRes.headers.get('content-type'))) {
      return buildDiscoveryResponse(request.method === 'HEAD' ? null : text, spec.contentType, 200);
    }
  }

  return new Response(
    spec.kind === 'json'
      ? JSON.stringify({ error: 'Discovery manifest unavailable' })
      : 'Discovery resource unavailable',
    {
      status: 404,
      headers: {
        'Content-Type': spec.kind === 'json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle same-domain CORS preflight cleanly for Gemini, Wafula, and Public Library endpoints
    if (
      request.method === 'OPTIONS' &&
      (url.pathname === '/api/gemini' ||
        url.pathname.startsWith('/api/wafula/') ||
        isPublicLibraryPath(url.pathname))
    ) {
      return new Response(null, { status: 204, headers: corsHeadersFor(request) });
    }

    // Handle /api/gemini directly on the Worker
    if (url.pathname === '/api/gemini') {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeadersFor(request));
      }
      return handleGeminiProxy(request, env);
    }

    // Serve Wafula Public Library, Seller Wallet & Admin API directly on Workers + Supabase
    // (Eliminates BACKEND_ORIGIN dependency for all marketplace routes)
    if (isPublicLibraryPath(url.pathname)) {
      return handlePublicLibraryRequest(request, env, url, corsHeadersFor(request));
    }

    const wafulaAdminResponse = await handleWafulaAdminRequest(
      request,
      env,
      url,
      corsHeadersFor(request)
    );
    if (wafulaAdminResponse) return wafulaAdminResponse;

    // Handle all other /api/* requests
    if (url.pathname.startsWith('/api/')) {
      const proxied = await proxyToBackendOrigin(request, env, url);
      if (proxied) return proxied;

      if (url.pathname === '/api/wafula/status' && request.method === 'GET') {
        const keyInfo = resolveApiKeyInfo(env);
        return jsonResponse(
          {
            ok: true,
            assistant: 'Wafula',
            model: DEFAULT_GEMINI_MODEL,
            configured: Boolean(keyInfo.apiKey),
            keySource: keyInfo.source,
            requiresLogin: false,
            quota: buildQuotaSnapshot(),
          },
          200,
          corsHeadersFor(request)
        );
      }

      if (url.pathname === '/api/wafula/chat' && request.method === 'POST') {
        return handleWafulaChat(request, env);
      }

      if (url.pathname === '/api/wafula/chat/stream' && request.method === 'POST') {
        return handleWafulaStream(request, env);
      }

      if (url.pathname === '/api/seo/public' && request.method === 'GET') {
        return new Response(
          JSON.stringify({
            globalTitle: '',
            globalDescription: '',
            pages: {},
            updatedAt: null,
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300',
              ...corsHeadersFor(request),
            },
          }
        );
      }

      if (url.pathname === '/api/app/release-approval' && request.method === 'GET') {
        const githubRepo = typeof env?.GITHUB_REPO === 'string' ? env.GITHUB_REPO.trim() : '';
        return jsonResponse(
          {
            githubRepo,
            customApkUrl: '',
            approvedVersion: '',
            approvedTag: '',
            approvedApkUrl: '',
            approvedNotes: '',
            approvedBy: '',
            approvedById: '',
            approvedAt: null,
            requireAdminApproval: false,
          },
          200,
          corsHeadersFor(request)
        );
      }

      if (url.pathname === '/api/app/release-info' && request.method === 'GET') {
        const repoParam = (url.searchParams.get('repo') || '').trim();
        const envRepo = typeof env?.GITHUB_REPO === 'string' ? env.GITHUB_REPO.trim() : '';
        const repo = repoParam || envRepo || null;
        return jsonResponse(
          {
            currentVersion: typeof env?.APP_VERSION === 'string' && env.APP_VERSION.trim() ? env.APP_VERSION.trim() : '1.0.0',
            appUrl: url.origin,
            repoConfigured: Boolean(repo),
            repo,
            latestRelease: null,
            latestCommit: null,
            fallbackApkUrl: null,
            localApkAvailable: false,
            isNewerAvailable: false,
          },
          200,
          corsHeadersFor(request)
        );
      }

      return jsonResponse(
        {
          error:
            'This API endpoint is not yet migrated to Cloudflare Workers and requires BACKEND_ORIGIN.',
          path: url.pathname,
        },
        501
      );
    }

    // Serve crawler/agent discovery endpoints explicitly before SPA fallback
    if (DISCOVERY_ROUTES[url.pathname] || url.pathname.startsWith('/.well-known/')) {
      return handleDiscoveryFile(request, env, url);
    }

    // Serve Vite SPA assets for all non-API routes
    const assetResponse = await env.ASSETS.fetch(request);
    const cleanPath = url.pathname.toLowerCase();
    const isPrivateRoute = ['/login', '/teach', '/learn', '/pay', '/change-password'].some(
      (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
    );
    if (!isPrivateRoute) {
      return assetResponse;
    }
    const headers = new Headers(assetResponse.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  },
};
