import {
  DEFAULT_GEMINI_MODEL as SHARED_GEMINI_MODEL,
  diagnoseGeminiError,
  extractInteractionText,
  getSharedGeminiClient,
  resolveGeminiKey,
} from './geminiClient.ts';

export type WafulaProviderKey = 'gemini' | 'openai_compatible';

export interface WafulaProviderMeta {
  providerKey: WafulaProviderKey;
  displayName: string;
  defaultModel: string;
  baseUrl: string;
  secretEnvName: string;
  isEnabled: boolean;
  isActive: boolean;
  isFallback: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  timeoutMs: number;
  priority: number;
  credentialsConfigured: boolean;
}

export interface WafulaChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface WafulaGenerateRequest {
  systemInstruction: string;
  messages: WafulaChatTurn[];
  preferredProvider?: WafulaProviderKey;
  modelOverride?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface WafulaGenerateResult {
  ok: boolean;
  providerKey: WafulaProviderKey;
  model: string;
  text: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  usedFallback: boolean;
  error?: string;
  errorCode?: 'unconfigured' | 'timeout' | 'rate_limited' | 'auth_failed' | 'upstream_error' | 'aborted';
}

export interface WafulaProviderTestResult {
  providerKey: WafulaProviderKey;
  ok: boolean;
  configured: boolean;
  model: string;
  latencyMs: number;
  message: string;
}

export const DEFAULT_GEMINI_MODEL = SHARED_GEMINI_MODEL;
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export function buildDefaultProviderConfigs(): Omit<WafulaProviderMeta, 'credentialsConfigured'>[] {
  return [
    {
      providerKey: 'gemini',
      displayName: 'Google Gemini (Free-Tier Default)',
      defaultModel: DEFAULT_GEMINI_MODEL,
      baseUrl: '',
      secretEnvName: 'GEMINI_API_KEY',
      isEnabled: true,
      isActive: true,
      isFallback: false,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 25_000,
      priority: 1,
    },
    {
      providerKey: 'openai_compatible',
      displayName: 'OpenAI-Compatible Provider',
      defaultModel: DEFAULT_OPENAI_MODEL,
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
      secretEnvName: 'OPENAI_API_KEY',
      isEnabled: false,
      isActive: false,
      isFallback: true,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 30_000,
      priority: 2,
    },
  ];
}

const PLACEHOLDER_KEY_PATTERNS = [
  /^your[_-]/i,
  /^replace[_-]/i,
  /^placeholder/i,
  /^changeme/i,
  /^example/i,
  /^<.*>$/,
];

function readValidEnvSecret(name: string): string {
  const val = (process.env[name] || '').trim();
  if (!val || val.length < 10) return '';
  if (PLACEHOLDER_KEY_PATTERNS.some((re) => re.test(val))) return '';
  return val;
}

export interface OpenAiCompatibleBackend {
  id: 'groq' | 'openrouter' | 'openai';
  label: string;
  baseUrl: string;
  defaultModel: string;
  fallbackModels: string[];
  apiKey: string;
}

export function normalizeOpenAiChatEndpoint(baseUrl: string): string {
  const cleaned = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      if (/^(?:www\.|platform\.)?openai\.com$/i.test(parsed.hostname)) {
        return 'https://api.openai.com/v1/chat/completions';
      }
    } catch {
      // fall through
    }
    return cleaned;
  }
  // Ensure bare OpenAI origin or mistakenly entered openai.com web origin maps to api.openai.com/v1
  try {
    const parsed = new URL(cleaned);
    if (/^(?:www\.|platform\.)?openai\.com$/i.test(parsed.hostname)) {
      return 'https://api.openai.com/v1/chat/completions';
    }
    if (/^api\.openai\.com$/i.test(parsed.hostname) && (!parsed.pathname || parsed.pathname === '/')) {
      return `${cleaned}/v1/chat/completions`;
    }
    if (/^api\.groq\.com$/i.test(parsed.hostname) && (!parsed.pathname || parsed.pathname === '/')) {
      return `${cleaned}/openai/v1/chat/completions`;
    }
    if (/^openrouter\.ai$/i.test(parsed.hostname) && (!parsed.pathname || parsed.pathname === '/')) {
      return `${cleaned}/api/v1/chat/completions`;
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${cleaned}/v1/chat/completions`;
    }
  } catch {
    // Keep cleaned string if not a full URL
  }
  return `${cleaned}/chat/completions`;
}

export function describeOpenAiEndpointHosts(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const backend of resolveConfiguredOpenAiBackends()) {
    const endpoint = normalizeOpenAiChatEndpoint(backend.baseUrl);
    try {
      const u = new URL(endpoint);
      out[backend.id] = `${u.host}${u.pathname}`;
    } catch {
      out[backend.id] = 'invalid-url';
    }
  }
  return out;
}

const DISCOVERED_MODELS_CACHE = new Map<string, { models: string[]; expiresAt: number }>();

function pickBestDiscoveredModels(backendId: OpenAiCompatibleBackend['id'], ids: string[]): string[] {
  const excluded = /(whisper|tts|audio|speech|transcribe|embed|guard|moderation|dall-e|image|video|sora|realtime|rerank|babbage|davinci)/i;
  const candidates = ids.filter((id) => id && !excluded.test(id));
  const score = (id: string): number => {
    const low = id.toLowerCase();
    if (backendId === 'groq') {
      if (low.includes('llama-3.3-70b')) return 100;
      if (low.includes('llama-4')) return 95;
      if (low.includes('llama-3.1-8b')) return 90;
      if (low.includes('qwen')) return 85;
      if (low.includes('llama')) return 80;
      if (low.includes('gpt-oss')) return 75;
      if (low.includes('mixtral') || low.includes('gemma')) return 70;
      return 40;
    }
    if (backendId === 'openai') {
      if (low === 'gpt-4o-mini') return 100;
      if (low === 'gpt-4.1-mini') return 98;
      if (low.startsWith('gpt-4o-mini')) return 95;
      if (low.startsWith('gpt-4.1')) return 92;
      if (low.startsWith('gpt-5')) return 90;
      if (low === 'gpt-4o') return 88;
      if (low.includes('mini')) return 80;
      return 40;
    }
    if (low.endsWith(':free')) return 95;
    if (low.includes('gpt-4o-mini')) return 90;
    if (low.includes('llama')) return 85;
    return 40;
  };
  return candidates.sort((a, b) => score(b) - score(a)).slice(0, 3);
}

async function discoverLiveModelsForBackend(
  backend: OpenAiCompatibleBackend,
  chatEndpoint: string
): Promise<string[]> {
  const cached = DISCOVERED_MODELS_CACHE.get(backend.id);
  if (cached && cached.expiresAt > Date.now()) return cached.models;

  const modelsUrl = chatEndpoint.replace(/\/chat\/completions$/i, '/models');
  const { signal, cleanup } = combineSignals(8_000);
  try {
    const res = await fetch(modelsUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${backend.apiKey}` },
      signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = Array.isArray(data.data)
      ? data.data.map((m) => (typeof m?.id === 'string' ? m.id.trim() : '')).filter(Boolean)
      : [];
    const picked = pickBestDiscoveredModels(backend.id, ids);
    if (picked.length > 0) {
      DISCOVERED_MODELS_CACHE.set(backend.id, {
        models: picked,
        expiresAt: Date.now() + 5 * 60_000,
      });
    }
    return picked;
  } catch {
    return [];
  } finally {
    cleanup();
  }
}

export function resolveConfiguredOpenAiBackends(
  baseUrlOverride?: string
): OpenAiCompatibleBackend[] {
  const backends: OpenAiCompatibleBackend[] = [];
  const groqKey = readValidEnvSecret('GROQ_API_KEY');
  if (groqKey) {
    backends.push({
      id: 'groq',
      label: 'Groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      defaultModel: 'llama-3.3-70b-versatile',
      fallbackModels: ['llama-3.1-8b-instant'],
      apiKey: groqKey,
    });
  }
  const openRouterKey = readValidEnvSecret('OPENROUTER_API_KEY');
  if (openRouterKey) {
    backends.push({
      id: 'openrouter',
      label: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
      fallbackModels: ['openrouter/free', 'openai/gpt-4o-mini'],
      apiKey: openRouterKey,
    });
  }
  const openAiKey = readValidEnvSecret('OPENAI_API_KEY');
  if (openAiKey) {
    backends.push({
      id: 'openai',
      label: 'OpenAI',
      baseUrl: (baseUrlOverride || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
      defaultModel: DEFAULT_OPENAI_MODEL,
      fallbackModels: ['gpt-4.1-mini', 'gpt-4o'],
      apiKey: openAiKey,
    });
  }
  return backends;
}

export function getConfiguredProviderSummary() {
  const gemini = resolveGeminiKey().configured;
  const groq = Boolean(readValidEnvSecret('GROQ_API_KEY'));
  const openrouter = Boolean(readValidEnvSecret('OPENROUTER_API_KEY'));
  const openai = Boolean(readValidEnvSecret('OPENAI_API_KEY'));
  return {
    gemini,
    groq,
    openrouter,
    openai,
    anyConfigured: gemini || groq || openrouter || openai,
  };
}

export function isProviderSecretPresent(providerKey: WafulaProviderKey): boolean {
  if (providerKey === 'gemini') return resolveGeminiKey().configured;
  return resolveConfiguredOpenAiBackends().length > 0;
}

export function sanitizeProviderList(
  configs: Array<Omit<WafulaProviderMeta, 'credentialsConfigured'>>
): WafulaProviderMeta[] {
  return configs
    .map((cfg) => ({
      ...cfg,
      credentialsConfigured: isProviderSecretPresent(cfg.providerKey),
    }))
    .sort((a, b) => a.priority - b.priority);
}

function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(text.trim().length / 4));
}

function combineSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onExternalAbort = () => controller.abort(external?.reason ?? new Error('aborted'));
  if (external) {
    if (external.aborted) {
      onExternalAbort();
    } else {
      external.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (external) external.removeEventListener('abort', onExternalAbort);
    },
  };
}

function redactAiSecretText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .replace(/gsk_[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .replace(/AQ\.[0-9A-Za-z._-]{16,}/g, '[redacted]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [redacted]');
}

function classifyProviderError(err: unknown): { code: NonNullable<WafulaGenerateResult['errorCode']>; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Upstream AI error');
  const lower = raw.toLowerCase();
  if (lower.includes('timeout')) {
    return { code: 'timeout', message: 'The AI provider took too long to respond. Please try again.' };
  }
  if (lower.includes('abort')) {
    return { code: 'aborted', message: 'Generation stopped.' };
  }
  if (lower.includes('429') || lower.includes('rate') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return { code: 'rate_limited', message: 'The AI provider rate limit was reached momentarily. Please try again shortly.' };
  }
  if (lower.includes('api_key') || lower.includes('401') || lower.includes('403') || lower.includes('permission_denied') || lower.includes('unauthorized')) {
    return { code: 'auth_failed', message: 'Provider API credentials were rejected. Check server secret configuration.' };
  }
  const redacted = redactAiSecretText(raw);
  return { code: 'upstream_error', message: redacted.slice(0, 220) || 'AI provider returned an unexpected error.' };
}

async function runGemini(req: WafulaGenerateRequest, model: string): Promise<WafulaGenerateResult> {
  const startedAt = Date.now();
  const { ai } = getSharedGeminiClient();
  if (!ai) {
    return {
      ok: false,
      providerKey: 'gemini',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'GEMINI_API_KEY is not configured on the server.',
    };
  }

  const turns = req.messages.filter((m) => m.content.trim().length > 0);
  const inputPayload =
    turns.length <= 1
      ? (turns[0]?.content ?? '')
      : turns.map((turn) => ({
          type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
          content: [{ type: 'text' as const, text: turn.content }],
        }));

  const tokensIn = estimateTokens(req.systemInstruction + turns.map((t) => t.content).join(' '));
  const timeoutMs = req.timeoutMs ?? 25_000;

  try {
    const work = ai.interactions.create({
      model,
      input: inputPayload,
      system_instruction: req.systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      if (req.signal) {
        req.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          },
          { once: true }
        );
      }
      work.finally(() => clearTimeout(timer)).catch(() => {});
    });

    const interaction = await Promise.race([work, timeoutPromise]);
    const text = extractInteractionText(interaction);
    if (!text) {
      throw new Error('Empty response from Gemini.');
    }

    return {
      ok: true,
      providerKey: 'gemini',
      model,
      text,
      tokensIn,
      tokensOut: estimateTokens(text),
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
    };
  } catch (err) {
    const diagnosed = diagnoseGeminiError(err);
    return {
      ok: false,
      providerKey: 'gemini',
      model,
      text: '',
      tokensIn,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      error: diagnosed.message,
      errorCode:
        diagnosed.code === 'api_key_invalid'
          ? 'auth_failed'
          : diagnosed.code === 'model_error'
            ? 'upstream_error'
            : diagnosed.code,
    };
  }
}

export async function runOpenAiCompatible(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const startedAt = Date.now();
  const backends = resolveConfiguredOpenAiBackends(baseUrl);
  if (backends.length === 0) {
    return {
      ok: false,
      providerKey: 'openai_compatible',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'No OPENAI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY is configured on the server.',
    };
  }

  const messages = [
    { role: 'system', content: req.systemInstruction },
    ...req.messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  let lastFailure: WafulaGenerateResult | null = null;
  const attemptSummaries: string[] = [];

  for (let i = 0; i < backends.length; i += 1) {
    const backend = backends[i];
    const endpoint = normalizeOpenAiChatEndpoint(backend.baseUrl);
    const primaryModel =
      !model || model === DEFAULT_OPENAI_MODEL ? backend.defaultModel : model;
    const modelsToTry = Array.from(new Set([primaryModel, ...backend.fallbackModels]));

    let triedDiscovery = false;
    for (let m = 0; m < modelsToTry.length; m += 1) {
      const effectiveModel = modelsToTry[m];
      const { signal, cleanup } = combineSignals(req.timeoutMs ?? 30_000, req.signal);

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${backend.apiKey}`,
        };
        if (backend.id === 'openrouter') {
          headers['HTTP-Referer'] = 'https://mwalimuhub.app';
          headers['X-Title'] = 'Mwalimu Hub Wafula AI';
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: effectiveModel,
            max_tokens: req.maxOutputTokens ?? 1024,
            messages,
          }),
          signal,
        });

        const rawText = await res.text();
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const looksLikeHtml =
          contentType.includes('text/html') || /^\s*<(?:!doctype|html)/i.test(rawText);
        let data: {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          error?: { message?: string; code?: string };
        } = {};
        if (!looksLikeHtml) {
          try {
            data = rawText ? (JSON.parse(rawText) as typeof data) : {};
          } catch {
            data = {};
          }
        }

        if (!res.ok) {
          const endpointHost = (() => {
            try {
              const u = new URL(endpoint);
              return `${u.host}${u.pathname}`;
            } catch {
              return backend.label;
            }
          })();
          const detail = redactAiSecretText(
            looksLikeHtml
              ? `Non-API HTML page at ${endpointHost} (verify base URL)`
              : data.error?.message ||
                  rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) ||
                  `${backend.label} request failed`
          );
          console.warn(
            `[wafula-ai] ${backend.id} model=${effectiveModel} status=${res.status} endpoint=${endpointHost} detail=${detail}`
          );
          const err = new Error(`${res.status} ${detail}`);
          const isModelMissing =
            !looksLikeHtml &&
            (res.status === 404 ||
              /model.*(not found|decommission|unavailable|deprecated|does not exist)/i.test(detail));
          if (isModelMissing && m === modelsToTry.length - 1 && !triedDiscovery) {
            triedDiscovery = true;
            const discovered = await discoverLiveModelsForBackend(backend, endpoint);
            for (const candidate of discovered) {
              if (!modelsToTry.includes(candidate)) modelsToTry.push(candidate);
            }
          }
          if (isModelMissing && m < modelsToTry.length - 1) {
            attemptSummaries.push(`${backend.label} (${effectiveModel}): HTTP ${res.status}`);
            continue;
          }
          throw err;
        }

        if (looksLikeHtml) {
          throw new Error(`${backend.label} returned HTML instead of JSON API response.`);
        }

        const text = (data.choices?.[0]?.message?.content || '').trim();
        if (!text) throw new Error(`Empty response from ${backend.label}.`);

        return {
          ok: true,
          providerKey: 'openai_compatible',
          model: effectiveModel,
          text,
          tokensIn: data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(messages)),
          tokensOut: data.usage?.completion_tokens ?? estimateTokens(text),
          latencyMs: Date.now() - startedAt,
          usedFallback: i > 0 || m > 0,
        };
      } catch (err) {
        const classified = classifyProviderError(err);
        const rawErr = redactAiSecretText(err instanceof Error ? err.message : String(err || ''));
        attemptSummaries.push(`${backend.label}: ${rawErr.slice(0, 110) || classified.code}`);
        lastFailure = {
          ok: false,
          providerKey: 'openai_compatible',
          model: effectiveModel,
          text: '',
          tokensIn: 0,
          tokensOut: 0,
          latencyMs: Date.now() - startedAt,
          usedFallback: i > 0 || m > 0,
          error: classified.message,
          errorCode: classified.code,
        };
        if (classified.code === 'aborted') return lastFailure;
        // Move to next backend when current backend fails with auth/rate/network/upstream error
        break;
      } finally {
        cleanup();
      }
    }
  }

  const combinedMessage =
    attemptSummaries.length > 0
      ? `AI providers could not reply right now (${attemptSummaries.join(' | ')}).`
      : lastFailure?.error || 'AI provider returned an unexpected error.';

  return {
    ...(lastFailure ?? {
      ok: false,
      providerKey: 'openai_compatible',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      errorCode: 'upstream_error',
    }),
    error: combinedMessage.slice(0, 320),
  };
}

export async function generateWithOrchestration(
  req: WafulaGenerateRequest,
  providerConfigs: Array<Omit<WafulaProviderMeta, 'credentialsConfigured'>>
): Promise<WafulaGenerateResult> {
  const ordered = sanitizeProviderList(providerConfigs);
  const candidates: WafulaProviderMeta[] = [];

  if (req.preferredProvider) {
    const preferred = ordered.find((p) => p.providerKey === req.preferredProvider);
    if (preferred) candidates.push(preferred);
  }
  for (const p of ordered) {
    if (p.isActive && !candidates.some((c) => c.providerKey === p.providerKey)) {
      candidates.push(p);
    }
  }
  for (const p of ordered) {
    if (p.isEnabled && p.isFallback && !candidates.some((c) => c.providerKey === p.providerKey)) {
      candidates.push(p);
    }
  }
  // Automatically try any other provider whose server-side secret is configured
  for (const p of ordered) {
    if (p.credentialsConfigured && !candidates.some((c) => c.providerKey === p.providerKey)) {
      candidates.push(p);
    }
  }
  if (candidates.length === 0 && ordered[0]) {
    candidates.push(ordered[0]);
  }

  let firstFailure: WafulaGenerateResult | null = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const cfg = candidates[i];
    if (!cfg.credentialsConfigured && i > 0) continue;

    const model = req.modelOverride?.trim() || cfg.defaultModel;
    const result =
      cfg.providerKey === 'gemini'
        ? await runGemini({ ...req, timeoutMs: req.timeoutMs ?? cfg.timeoutMs }, model)
        : await runOpenAiCompatible({ ...req, timeoutMs: req.timeoutMs ?? cfg.timeoutMs }, model, cfg.baseUrl);

    if (result.ok) {
      return { ...result, usedFallback: i > 0 };
    }
    if (!firstFailure) firstFailure = result;
    if (result.errorCode === 'aborted') return result;
  }

  return (
    firstFailure ?? {
      ok: false,
      providerKey: 'gemini',
      model: DEFAULT_GEMINI_MODEL,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'No AI provider is configured yet. Add GEMINI_API_KEY or OPENAI_API_KEY (or GROQ_API_KEY / OPENROUTER_API_KEY) in Settings > Secrets.',
    }
  );
}

export async function testProviderConnection(
  cfg: Omit<WafulaProviderMeta, 'credentialsConfigured'>
): Promise<WafulaProviderTestResult> {
  const configured = isProviderSecretPresent(cfg.providerKey);
  if (!configured) {
    return {
      providerKey: cfg.providerKey,
      ok: false,
      configured: false,
      model: cfg.defaultModel,
      latencyMs: 0,
      message: `Missing server secret ${cfg.secretEnvName}. Configure it in Settings > Secrets before activating.`,
    };
  }

  const probe = await generateWithOrchestration(
    {
      systemInstruction: 'Reply with exactly: WAFULA_OK',
      messages: [{ role: 'user', content: 'Connection health check.' }],
      preferredProvider: cfg.providerKey,
      maxOutputTokens: 16,
      timeoutMs: 12_000,
    },
    [cfg]
  );

  return {
    providerKey: cfg.providerKey,
    ok: probe.ok,
    configured: true,
    model: probe.model,
    latencyMs: probe.latencyMs,
    message: probe.ok
      ? `Connected to ${cfg.displayName} (${probe.model}) in ${probe.latencyMs}ms.`
      : probe.error || 'Connection test failed.',
  };
}
