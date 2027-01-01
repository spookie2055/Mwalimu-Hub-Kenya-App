import { handlePublicLibraryRequest, isPublicLibraryPath } from './publicLibrary.js';
import { handleWafulaAdminRequest } from './wafulaAdmin.js';
import {
  detectWorkerSafeguardingLevel,
  getSearchHealthSnapshot,
  runWorkerResearch,
  sanitizeSearchQuery,
  shouldRunLiveWebSearch,
} from './wafulaSearch.js';
import {
  buildUnifiedWafulaSystemPrompt,
  inferWafulaMode,
  mascotStateForMode,
  shouldGenerateEducationalImage,
} from './wafulaPersonality.js';
import {
  generateEducationalImage,
  getImageAdapterStatus,
} from './wafulaImage.js';
import { buildRobotsTxt } from '../src/lib/seoConfig.ts';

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
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, Authorization, Idempotency-Key, x-wafula-ticket, x-public-lib-token, x-supabase-apikey',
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

function buildWafulaSystemPrompt(
  mode = 'research',
  grade = '',
  subject = '',
  language = 'en',
  options = {}
) {
  return buildUnifiedWafulaSystemPrompt({
    mode,
    verifiedRole: options.verifiedRole === 'teacher' || options.verifiedRole === 'admin' ? options.verifiedRole : 'student',
    gradeLevel: grade,
    subject,
    language,
    socraticHints: options.socraticHints !== false,
    referenceContext: options.referenceContext || '',
    sourceNotice: options.sourceNotice || '',
    safeguarding: options.safeguarding || null,
    imageAttached: Boolean(options.imageAttached),
  });
}

async function handleWafulaImageStatus(request, env) {
  const cors = corsHeadersFor(request);
  return jsonResponse(
    {
      ok: true,
      image: getImageAdapterStatus(env, 'student', buildWorkerClientKey(request)),
    },
    200,
    cors
  );
}

async function handleWafulaImageGenerate(request, env) {
  const cors = corsHeadersFor(request);
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, cors);
  const body = parsed.data;
  const prompt = String(body.prompt ?? body.description ?? '').trim();
  const aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio : '4:3';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
  const gradeLevel = typeof body.gradeLevel === 'string' ? body.gradeLevel.trim().slice(0, 40) : '';

  // Guests and unauthenticated callers receive conservative student/guest quotas
  const hasAuth = /^Bearer\s+.+/i.test(request.headers.get('Authorization') || '');
  const callerRole = hasAuth ? 'student' : 'guest';

  const result = await generateEducationalImage({
    prompt,
    aspectRatio,
    subject,
    gradeLevel,
    role: callerRole,
    clientKey: buildWorkerClientKey(request),
    env,
  });

  return jsonResponse(result, result.status || (result.ok ? 200 : 502), cors);
}

function buildWorkerClientKey(request) {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim().slice(0, 64);
  const fwd = request.headers.get('X-Forwarded-For');
  if (fwd && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return 'worker-anon';
}

async function fetchWorkerKbChunks(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!/^Bearer\s+.+/i.test(authHeader)) return [];
  const supabaseUrl = String(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(
    env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || env?.SUPABASE_PUBLISHABLE_KEY || ''
  ).trim();
  if (!/^https:\/\//i.test(supabaseUrl) || !anonKey) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_500);
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/wafula_document_chunks?select=id,content,metadata&order=created_at.desc&limit=40`,
      {
        headers: {
          apikey: anonKey,
          Authorization: authHeader,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => {
      const meta = row && typeof row.metadata === 'object' && row.metadata ? row.metadata : {};
      return {
        id: String(row?.id || ''),
        title: String(meta.title || 'School Knowledge Base'),
        authority: String(meta.authority || 'School Library'),
        url: typeof meta.url === 'string' ? meta.url : undefined,
        content: String(row?.content || ''),
        sourceType: String(meta.sourceType || 'knowledge_base'),
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function handleWafulaResearch(request, env) {
  const cors = corsHeadersFor(request);
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, cors);
  const query = sanitizeSearchQuery(parsed.data.query ?? parsed.data.q ?? '');
  if (!query) {
    return jsonResponse({ error: 'Enter a research topic or question.' }, 400, cors);
  }
  const kbChunks = await fetchWorkerKbChunks(request, env);
  const result = await runWorkerResearch({
    query,
    env,
    kbChunks,
    clientKey: buildWorkerClientKey(request),
  });
  return jsonResponse({ ok: true, ...result }, 200, cors);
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

  const requestedMode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'auto';
  const mode = inferWafulaMode(question, requestedMode, 'student');
  const suggestImage = shouldGenerateEducationalImage(question, mode);
  const grade = typeof body.grade === 'string' ? body.grade.trim().slice(0, 40) : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 60) : '';
  const language = body.language === 'sw' ? 'sw' : 'en';
  const safeguarding = detectWorkerSafeguardingLevel(question);

  const cors = corsHeadersFor(request);
  const needsLiveSearch = shouldRunLiveWebSearch(question, mode, body.useWebSearch === true);
  const research = needsLiveSearch
    ? await runWorkerResearch({
        query: question,
        env,
        kbChunks: await fetchWorkerKbChunks(request, env),
        clientKey: buildWorkerClientKey(request),
      })
    : {
        sourceMode: 'general_knowledge',
        notice: '',
        referenceContext: '',
        citations: [],
        searchStatus: 'skipped',
        searchProvider: getSearchHealthSnapshot(env).provider,
      };

  try {
    const response = await callGeminiInteractions(apiKey, {
      model: DEFAULT_GEMINI_MODEL,
      input: buildInputPayload(body.history, question),
      system_instruction: buildWafulaSystemPrompt(mode, grade, subject, language, {
        referenceContext: research.referenceContext,
        sourceNotice: research.notice,
        safeguarding,
        imageAttached: suggestImage,
      }),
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
        inferredMode: mode,
        suggestImage,
        mascotState: mascotStateForMode(mode),
        sourceMode: research.sourceMode,
        sourceNotice: research.notice,
        citations: research.citations,
        searchStatus: research.searchStatus,
        searchProvider: research.searchProvider,
        safeguarding,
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

  const requestedMode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'auto';
  const mode = inferWafulaMode(message, requestedMode, 'student');
  const suggestImage = shouldGenerateEducationalImage(message, mode);
  const grade = typeof body.gradeLevel === 'string' ? body.gradeLevel.trim().slice(0, 40) : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
  const language = body.language === 'sw' ? 'sw' : 'en';
  const safeguarding = detectWorkerSafeguardingLevel(message);
  const clientKey = buildWorkerClientKey(request);

  const encoder = new TextEncoder();
  const formatEvent = (event, data) =>
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => controller.enqueue(formatEvent(event, data));

      const needsLiveSearch = shouldRunLiveWebSearch(message, mode, body.useWebSearch === true);
      const research = needsLiveSearch
        ? await runWorkerResearch({
            query: message,
            env,
            kbChunks: await fetchWorkerKbChunks(request, env),
            clientKey,
          })
        : {
            sourceMode: 'general_knowledge',
            notice: '',
            referenceContext: '',
            citations: [],
            searchStatus: 'skipped',
            searchProvider: getSearchHealthSnapshot(env).provider,
          };

      send('meta', {
        conversationId: typeof body.conversationId === 'string' ? body.conversationId : null,
        mode,
        inferredMode: mode,
        suggestImage,
        sourceMode: research.sourceMode,
        sourceNotice: research.notice,
        citations: research.citations,
        safeguarding,
        migrationRequired: false,
      });

      try {
        const upstream = await callGeminiInteractions(
          apiKey,
          {
            model: DEFAULT_GEMINI_MODEL,
            input: buildInputPayload(body.history, message),
            system_instruction: buildWafulaSystemPrompt(mode, grade, subject, language, {
              referenceContext: research.referenceContext,
              sourceNotice: research.notice,
              safeguarding,
              imageAttached: suggestImage,
            }),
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
          mascotState: research.citations.length > 0 ? 'researching' : mascotStateForMode(mode),
          inferredMode: mode,
          suggestImage,
          sourceMode: research.sourceMode,
          sourceNotice: research.notice,
          citations: research.citations,
          safeguarding,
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

function getValidBackendOrigin(env) {
  const configuredOrigin = env?.backendOrigin ?? env?.BACKEND_ORIGIN;
  const origin = typeof configuredOrigin === 'string' ? configuredOrigin.trim().replace(/\/+$/, '') : '';
  if (!origin) return null;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') return null;
    // Never proxy /api/* to a bare Supabase project URL (Supabase doesn't expose Express /api routes)
    if (/\.supabase\.(co|in)$/i.test(parsedOrigin.hostname)) return null;
    return parsedOrigin;
  } catch {
    return null;
  }
}

async function proxyToBackendOrigin(request, env, url) {
  const parsedOrigin = getValidBackendOrigin(env);
  if (!parsedOrigin) return null;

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
  '/robots.txt': { contentType: 'text/plain; charset=utf-8', kind: 'robots' },
  '/llms.txt': { contentType: 'text/plain; charset=utf-8', kind: 'markdown' },
  '/.well-known/ard.json': { contentType: 'application/json; charset=utf-8', kind: 'json' },
  '/.well-known/ai-catalog.json': { contentType: 'application/json; charset=utf-8', kind: 'json' },
};

const CANONICAL_HOST = 'mwalimuhubtool.online';
const WWW_HOST = 'www.mwalimuhubtool.online';
const CANONICAL_ORIGIN = `https://${CANONICAL_HOST}`;

function isStagingOrPreviewEnvironment(url, env) {
  const appEnv = String(env?.APP_ENV || 'production').trim().toLowerCase();
  if (appEnv !== 'production') return true;
  const host = String(url?.hostname || '').toLowerCase();
  if (host === CANONICAL_HOST || host === WWW_HOST) return false;
  return true;
}

const PRERENDERED_SEO_ROUTES = {
  '/library/schemes-of-work': '/seo/schemes-of-work.html',
  '/library/lesson-plans': '/seo/lesson-plans.html',
  '/library/revision-resources': '/seo/revision-resources.html',
  '/library/marking-schemes': '/seo/marking-schemes.html',
  '/library/study-notes': '/seo/study-notes.html',
  '/library/ebooks': '/seo/ebooks.html',
  '/library/learner-courses': '/seo/learner-courses.html',
  '/library/other-learning': '/seo/other-learning.html',
  '/library/teacher-development': '/seo/teacher-development.html',
  '/library/teacher-courses': '/seo/teacher-courses.html',
  '/library/online-courses': '/seo/online-courses.html',
  '/library/teaching-resources': '/seo/teaching-resources.html',
  '/library/learning-resources': '/seo/learning-resources.html',
  '/library': '/seo/library.html',
  '/results-portal': '/seo/results-portal.html',
  '/results': '/seo/results.html',
  '/wafula': '/seo/wafula.html',
  '/about': '/seo/about.html',
  '/contact': '/seo/contact.html',
  '/support': '/seo/support.html',
  '/privacy': '/seo/privacy.html',
  '/terms': '/seo/terms.html',
};

const COURSE_CATEGORIES = new Set([
  'online_courses',
  'teacher_courses',
  'learner_courses',
]);

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function appendPublishedResourcesToSitemap(baseXml, env) {
  const supabaseUrl = typeof env?.SUPABASE_URL === 'string' ? env.SUPABASE_URL.trim().replace(/\/+$/, '') : '';
  const serviceKey = typeof env?.SUPABASE_SERVICE_ROLE_KEY === 'string' ? env.SUPABASE_SERVICE_ROLE_KEY.trim() : '';
  if (!supabaseUrl || !serviceKey || serviceKey.startsWith('sb_publishable_')) {
    return baseXml;
  }
  if (!/^https:\/\//i.test(supabaseUrl)) return baseXml;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const endpoint = `${supabaseUrl}/rest/v1/public_library_resources?is_published=eq.true&select=id,slug,category,product_type,verification_status,updated_at&limit=500`;
    const res = await fetch(endpoint, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return baseXml;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return baseXml;

    const existingLocs = new Set(
      Array.from(baseXml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1])
    );
    const extraEntries = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      if (row.verification_status === 'pending' || row.verification_status === 'rejected') continue;
      const slugOrId = String(row.slug || row.id || '').trim();
      if (!slugOrId) continue;
      const isCourse =
        COURSE_CATEGORIES.has(String(row.category || '')) ||
        String(row.product_type || '') === 'online_course';
      const loc = `${CANONICAL_ORIGIN}/library/${isCourse ? 'course' : 'resource'}/${encodeURIComponent(slugOrId)}`;
      if (existingLocs.has(loc)) continue;
      existingLocs.add(loc);
      const lm =
        typeof row.updated_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(row.updated_at)
          ? row.updated_at.slice(0, 10)
          : '';
      extraEntries.push(
        lm
          ? `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${lm}</lastmod>\n  </url>`
          : `  <url>\n    <loc>${escapeXml(loc)}</loc>\n  </url>`
      );
    }
    if (extraEntries.length === 0) return baseXml;
    return baseXml.replace('</urlset>', `${extraEntries.join('\n')}\n</urlset>`);
  } catch {
    return baseXml;
  }
}

const REQUIRED_ROBOTS_DISALLOWS = [
  '/api/',
  '/admin/',
  '/teach/',
  '/learn/',
  '/login',
  '/pay/',
  '/change-password',
  '/results/',
  '/seo/',
  '/ref/',
];

function isValidRobotsTxt(bodyText, contentTypeHeader) {
  const lowerType = String(contentTypeHeader || '').toLowerCase();
  if (lowerType.includes('text/html') || lowerType.includes('application/json') || lowerType.includes('xml')) {
    return false;
  }
  const trimmed = String(bodyText || '').trimStart();
  if (!trimmed) return false;
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) return false;
  if (!/^User-agent:\s*\S+/im.test(trimmed)) return false;
  const expectedSitemap = `${CANONICAL_ORIGIN}/sitemap.xml`;
  const hasCanonicalSitemap = trimmed
    .split(/\r?\n/)
    .some((line) => {
      const m = line.match(/^\s*Sitemap:\s*(\S+)\s*$/i);
      return Boolean(m && m[1] === expectedSitemap);
    });
  if (!hasCanonicalSitemap) return false;
  for (const disallowedPath of REQUIRED_ROBOTS_DISALLOWS) {
    const hasRule = trimmed.split(/\r?\n/).some((line) => {
      const m = line.match(/^\s*Disallow:\s*(\S+)\s*$/i);
      return Boolean(m && m[1] === disallowedPath);
    });
    if (!hasRule) return false;
  }
  return true;
}

function isValidDiscoveryPayload(kind, bodyText, contentTypeHeader) {
  if (kind === 'robots') {
    return isValidRobotsTxt(bodyText, contentTypeHeader);
  }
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

const UTF8_ENCODER = new TextEncoder();

function buildDiscoveryResponse(bodyText, contentType, status = 200, method = 'GET') {
  const text = String(bodyText ?? '');
  const byteLength = UTF8_ENCODER.encode(text).byteLength;
  return new Response(method === 'HEAD' ? null : text, {
    status,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(byteLength),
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
    if (env?.ASSETS?.fetch) {
      try {
        const assetRes = await env.ASSETS.fetch(request);
        const assetType = (assetRes.headers.get('content-type') || '').toLowerCase();
        if (assetRes.ok && !assetType.includes('text/html')) {
          const headers = new Headers(assetRes.headers);
          headers.set('X-Content-Type-Options', 'nosniff');
          return new Response(assetRes.body, { status: assetRes.status, headers });
        }
      } catch {
        // Fall through to clean 404 JSON
      }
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

  // Never allow staging, preview, or non-production environments to be crawled
  if (url.pathname === '/robots.txt' && isStagingOrPreviewEnvironment(url, env)) {
    const body = 'User-agent: *\nDisallow: /\n';
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': String(UTF8_ENCODER.encode(body).byteLength),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    });
  }

  // Always fetch underlying assets/upstream with GET so HEAD requests can validate
  // the real payload and return identical HTTP 200 headers + Content-Length.
  const getAssetUrl = new URL(url.pathname, url.origin).toString();

  // Prefer dynamic backend sitemap when a valid non-Supabase BACKEND_ORIGIN is configured
  if (url.pathname === '/sitemap.xml' && getValidBackendOrigin(env)) {
    try {
      const upstreamReq =
        request.method === 'HEAD'
          ? new Request(`${getAssetUrl}${url.search}`, { method: 'GET', headers: request.headers })
          : request;
      const upstream = await proxyToBackendOrigin(upstreamReq, env, url);
      if (upstream && upstream.ok) {
        const text = await upstream.text();
        if (isValidDiscoveryPayload('xml', text, upstream.headers.get('content-type'))) {
          const resp = buildDiscoveryResponse(text, spec.contentType, 200, request.method);
          if (isStagingOrPreviewEnvironment(url, env)) {
            resp.headers.set('X-Robots-Tag', 'noindex, nofollow');
          }
          return resp;
        }
      }
    } catch {
      // Fall through to bundled static sitemap.xml
    }
  }

  if (env?.ASSETS?.fetch) {
    try {
      const assetRes = await env.ASSETS.fetch(new Request(getAssetUrl, { method: 'GET' }));
      if (assetRes.ok) {
        let text = await assetRes.text();
        if (isValidDiscoveryPayload(spec.kind, text, assetRes.headers.get('content-type'))) {
          if (url.pathname === '/sitemap.xml') {
            text = await appendPublishedResourcesToSitemap(text, env);
          }
          const resp = buildDiscoveryResponse(text, spec.contentType, 200, request.method);
          if (isStagingOrPreviewEnvironment(url, env)) {
            resp.headers.set('X-Robots-Tag', 'noindex, nofollow');
          }
          return resp;
        }
      }
    } catch {
      // Fall through to canonical fallback (for /robots.txt) or 404
    }
  }

  // Serve validated canonical robots.txt from src/lib/seoConfig.ts if static asset is unavailable
  // or invalid — completely independent of Supabase, BACKEND_ORIGIN, auth, and React rendering.
  if (url.pathname === '/robots.txt') {
    const fallbackRobots = buildRobotsTxt();
    if (isValidRobotsTxt(fallbackRobots, spec.contentType)) {
      return buildDiscoveryResponse(fallbackRobots, spec.contentType, 200, request.method);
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

    // Consolidate www hostname and HTTP apex requests to the canonical https://mwalimuhubtool.online origin
    // and strip trailing slashes on canonical SEO routes in a single 301 hop.
    // Keep /api/* and crawler discovery files (/sitemap.xml, /robots.txt, /llms.txt, /.well-known/*) directly reachable with 200.
    const isDiscoveryPath = Boolean(DISCOVERY_ROUTES[url.pathname]) || url.pathname.startsWith('/.well-known/');
    if (
      !url.pathname.startsWith('/api/') &&
      !isDiscoveryPath &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const normalizedNoSlash = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
      const isTrailingSlashOnCanonicalSeo =
        url.pathname.length > 1 &&
        url.pathname !== normalizedNoSlash &&
        Object.prototype.hasOwnProperty.call(PRERENDERED_SEO_ROUTES, normalizedNoSlash.toLowerCase());
      const host = url.hostname.toLowerCase();
      const isWwwHost = host === WWW_HOST;
      const isInsecureCanonicalHost = url.protocol === 'http:' && (host === CANONICAL_HOST || host === WWW_HOST);

      if (isWwwHost || isInsecureCanonicalHost || isTrailingSlashOnCanonicalSeo) {
        const targetPath = isTrailingSlashOnCanonicalSeo ? normalizedNoSlash.toLowerCase() : url.pathname;
        const target = `${CANONICAL_ORIGIN}${targetPath}${url.search}`;
        return new Response(null, {
          status: 301,
          headers: {
            Location: target,
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }
    }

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

      if (url.pathname === '/api/health' && request.method === 'GET') {
        const supabaseUrl = String(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '').trim();
        const serviceKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || '').trim();
        const serviceRoleConfigured = Boolean(
          serviceKey.length >= 10 &&
            !/^sb_publishable_/i.test(serviceKey) &&
            !/^(your[_-]|replace[_-]|placeholder|changeme|example|<.*>)/i.test(serviceKey)
        );
        const supabaseConfigured = /^https:\/\//i.test(supabaseUrl);
        const geminiConfigured = Boolean(resolveApiKey(env));
        const searchHealth = getSearchHealthSnapshot(env);
        return jsonResponse(
          {
            ok: true,
            runtime: 'cloudflare-workers',
            environment: String(env?.APP_ENV || 'production'),
            publicLibraryReady: supabaseConfigured && serviceRoleConfigured,
            supabaseConfigured,
            serviceRoleConfigured,
            geminiConfigured,
            searchConfigured: searchHealth.configured,
            search: {
              provider: searchHealth.provider,
              credentialsStatus: searchHealth.credentialsStatus,
              serviceStatus: searchHealth.serviceStatus,
              lastSuccessfulSearchAt: searchHealth.lastSuccessfulSearchAt,
            },
            backendOriginConfigured: Boolean(getValidBackendOrigin(env)),
          },
          200,
          corsHeadersFor(request)
        );
      }

      if (url.pathname === '/api/wafula/status' && request.method === 'GET') {
        const keyInfo = resolveApiKeyInfo(env);
        const searchHealth = getSearchHealthSnapshot(env);
        return jsonResponse(
          {
            ok: true,
            assistant: 'Wafula',
            model: DEFAULT_GEMINI_MODEL,
            configured: Boolean(keyInfo.apiKey),
            keySource: keyInfo.source,
            requiresLogin: false,
            search: {
              provider: searchHealth.provider,
              providerDisplayName: searchHealth.providerDisplayName,
              credentialsStatus: searchHealth.credentialsStatus,
              serviceStatus: searchHealth.serviceStatus,
              lastSuccessfulSearchAt: searchHealth.lastSuccessfulSearchAt,
            },
            quota: buildQuotaSnapshot(),
          },
          200,
          corsHeadersFor(request)
        );
      }

      if (url.pathname === '/api/wafula/image/status' && request.method === 'GET') {
        return handleWafulaImageStatus(request, env);
      }

      if (url.pathname === '/api/wafula/image' && request.method === 'POST') {
        return handleWafulaImageGenerate(request, env);
      }

      if (url.pathname === '/api/wafula/research' && request.method === 'POST') {
        return handleWafulaResearch(request, env);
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
        const rawApk = typeof env?.APK_DOWNLOAD_URL === 'string' ? env.APK_DOWNLOAD_URL.trim() : '';
        const safeApk = /^https:\/\/[^\s]+$/i.test(rawApk) ? rawApk : '';
        return jsonResponse(
          {
            githubRepo,
            customApkUrl: safeApk,
            approvedVersion: '',
            approvedTag: '',
            approvedApkUrl: safeApk,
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
        const rawApk = typeof env?.APK_DOWNLOAD_URL === 'string' ? env.APK_DOWNLOAD_URL.trim() : '';
        const fallbackApkUrl = /^https:\/\/[^\s]+$/i.test(rawApk) ? rawApk : null;
        const rawCanonical = typeof env?.APP_CANONICAL_URL === 'string' ? env.APP_CANONICAL_URL.trim().replace(/\/+$/, '') : '';
        const appUrl = /^https:\/\/[^\s]+$/i.test(rawCanonical) ? rawCanonical : url.origin;
        return jsonResponse(
          {
            currentVersion: typeof env?.APP_VERSION === 'string' && env.APP_VERSION.trim() ? env.APP_VERSION.trim() : '1.0.0',
            appUrl,
            repoConfigured: Boolean(repo),
            repo,
            latestRelease: null,
            latestCommit: null,
            fallbackApkUrl,
            localApkAvailable: false,
            isNewerAvailable: false,
          },
          200,
          corsHeadersFor(request)
        );
      }

      const subsystem = url.pathname.split('/')[2] || 'general';
      return jsonResponse(
        {
          error:
            'This API endpoint is not yet migrated to Cloudflare Workers and requires BACKEND_ORIGIN.',
          code: 'endpoint_not_migrated',
          subsystem,
          path: url.pathname,
          hint: 'Public Library, Seller Wallet, Wafula AI chat, and Wafula Admin routes run natively on Cloudflare Workers + Supabase without BACKEND_ORIGIN. Point BACKEND_ORIGIN only to an Express API server (never a bare *.supabase.co URL).',
        },
        501,
        corsHeadersFor(request)
      );
    }

    // Serve crawler/agent discovery endpoints explicitly before SPA fallback
    if (DISCOVERY_ROUTES[url.pathname] || url.pathname.startsWith('/.well-known/')) {
      return handleDiscoveryFile(request, env, url);
    }

    // Block direct access to internal prerender HTML templates so they are never indexed as duplicates
    const cleanPath = url.pathname.toLowerCase();
    if (cleanPath === '/seo' || cleanPath.startsWith('/seo/')) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store',
        },
      });
    }

    // Helper to return genuine HTTP 404 with branded 404.html when available
    const serveGenuine404 = async () => {
      try {
        const notFoundRes = await env.ASSETS.fetch(new Request(new URL('/404.html', url.origin).toString(), { method: 'GET' }));
        if (notFoundRes.ok) {
          const body = await notFoundRes.text();
          if (body && body.includes('404')) {
            return new Response(request.method === 'HEAD' ? null : body, {
              status: 404,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'X-Content-Type-Options': 'nosniff',
                'X-Robots-Tag': 'noindex, nofollow',
              },
            });
          }
        }
      } catch {
        // Fall back to plain text 404
      }
      return new Response('Page Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    };

    // Helper to serve the SPA shell (/index.html) explicitly since not_found_handling is "404-page"
    const serveSpaShell = async (isPrivate) => {
      const spaRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin).toString(), { method: 'GET' }));
      if (!spaRes.ok) {
        return env.ASSETS.fetch(request);
      }
      const headers = new Headers(spaRes.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      headers.delete('X-Powered-By');
      headers.delete('Server');
      const staging = isStagingOrPreviewEnvironment(url, env);
      if (isPrivate || staging) {
        headers.set('X-Robots-Tag', 'noindex, nofollow');
      }
      return new Response(request.method === 'HEAD' ? null : spaRes.body, {
        status: 200,
        headers,
      });
    };

    // Serve prerendered semantic HTML for public SEO landing pages with HTTP 200 and zero SPA-shell delay
    const prerenderAssetPath = PRERENDERED_SEO_ROUTES[cleanPath];
    if (prerenderAssetPath && (request.method === 'GET' || request.method === 'HEAD')) {
      const prerenderUrl = new URL(prerenderAssetPath, url.origin);
      const prerenderRes = await env.ASSETS.fetch(new Request(prerenderUrl.toString(), { method: 'GET' }));
      if (prerenderRes.ok) {
        const htmlText = await prerenderRes.text();
        if (htmlText && htmlText.includes('<link rel="canonical"')) {
          const headers = new Headers();
          headers.set('Content-Type', 'text/html; charset=utf-8');
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          headers.set('X-Content-Type-Options', 'nosniff');
          headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
          headers.set(
            'X-Robots-Tag',
            isStagingOrPreviewEnvironment(url, env) ? 'noindex, nofollow' : 'index, follow'
          );
          return new Response(request.method === 'HEAD' ? null : htmlText, {
            status: 200,
            headers,
          });
        }
      }
      return serveSpaShell(false);
    }

    // Handle /library/* routes that are not prerendered category/audience hubs:
    // - /library/resource/:slug and /library/course/:slug serve SSR-aware SPA (or 404 when confirmed missing)
    // - Unknown /library/:unknown slugs return genuine HTTP 404 (unless published flat slug redirects 301)
    if (cleanPath.startsWith('/library/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const rest = url.pathname.slice('/library/'.length).replace(/\/+$/, '');
      const segments = rest.split('/').filter(Boolean);
      const isCanonicalItemRoute =
        segments.length === 2 && (segments[0] === 'resource' || segments[0] === 'course');
      const supabaseUrl = String(env?.SUPABASE_URL || env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
      const supabaseKey = String(
        env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || ''
      ).trim();

      const lookupResourceBySlug = async (slug) => {
        if (!/^https:\/\//i.test(supabaseUrl) || !supabaseKey) return { state: 'unconfigured' };
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2500);
          const safeSlug = encodeURIComponent(slug);
          const endpoint = `${supabaseUrl}/rest/v1/public_library_resources?is_published=eq.true&or=(slug.eq.${safeSlug},id.eq.${safeSlug})&select=id,slug,title,short_description,category,product_type,verification_status&limit=1`;
          const res = await fetch(endpoint, {
            headers: {
              apikey: supabaseKey,
              Authorization: `Bearer ${supabaseKey}`,
              Accept: 'application/json',
            },
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!res.ok) return { state: 'error' };
          const rows = await res.json();
          if (!Array.isArray(rows) || rows.length === 0) return { state: 'missing' };
          const row = rows[0];
          if (row.verification_status === 'pending' || row.verification_status === 'rejected') {
            return { state: 'missing' };
          }
          return { state: 'found', row };
        } catch {
          return { state: 'error' };
        }
      };

      if (isCanonicalItemRoute) {
        const result = await lookupResourceBySlug(decodeURIComponent(segments[1]));
        if (result.state === 'missing') {
          return serveGenuine404();
        }
        return serveSpaShell(false);
      }

      if (segments.length === 1) {
        const result = await lookupResourceBySlug(decodeURIComponent(segments[0]));
        if (result.state === 'found' && result.row) {
          const isCourse =
            COURSE_CATEGORIES.has(String(result.row.category || '')) ||
            String(result.row.product_type || '') === 'online_course';
          const canonicalSlug = encodeURIComponent(String(result.row.slug || result.row.id));
          return new Response(null, {
            status: 301,
            headers: {
              Location: `${CANONICAL_ORIGIN}/library/${isCourse ? 'course' : 'resource'}/${canonicalSlug}`,
              'Cache-Control': 'public, max-age=3600',
            },
          });
        }
        return serveGenuine404();
      }

      return serveGenuine404();
    }

    // Serve Vite SPA shell explicitly for known private and interactive app routes
    const isPrivateRoute =
      ['/login', '/admin', '/teach', '/learn', '/pay', '/change-password', '/ref'].some(
        (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
      ) || cleanPath.startsWith('/results/');
    const isKnownSpaRoute =
      isPrivateRoute ||
      cleanPath === '/' ||
      cleanPath === '/portal' ||
      cleanPath === '/library-assistant' ||
      cleanPath === '/guides' ||
      cleanPath.startsWith('/guides/') ||
      Boolean(PRERENDERED_SEO_ROUTES[cleanPath]);

    if (isKnownSpaRoute) {
      return serveSpaShell(isPrivateRoute);
    }

    // Serve static Vite assets or genuine 404 from Cloudflare Assets (404-page mode)
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    headers.delete('X-Powered-By');
    headers.delete('Server');
    if (assetResponse.status === 404) {
      headers.set('X-Robots-Tag', 'noindex, nofollow');
    }
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  },
};
