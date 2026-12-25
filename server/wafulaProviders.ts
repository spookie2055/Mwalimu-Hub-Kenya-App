import {
  DEFAULT_GEMINI_MODEL as SHARED_GEMINI_MODEL,
  diagnoseGeminiError,
  extractInteractionText,
  getSharedGeminiClient,
  resolveGeminiKey,
} from './geminiClient.ts';
import {
  estimateAiCostUsd,
  recordAiUsageMetric,
  type WafulaTaskType,
} from './wafulaMetrics.ts';

/**
 * First-class Wafula AI providers: OpenAI, Google Gemini, and Groq.
 * Anthropic is completely removed as a required or built-in provider.
 */
export type WafulaProviderKey = 'gemini' | 'openai' | 'groq';

export type WafulaErrorCode =
  | 'unconfigured'
  | 'timeout'
  | 'rate_limited'
  | 'auth_failed'
  | 'invalid_request'
  | 'insufficient_credits'
  | 'network_error'
  | 'provider_down'
  | 'upstream_error'
  | 'aborted';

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
  maxOutputTokens?: number;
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
  taskType?: WafulaTaskType;
  featureName?: string;
  userCategory?: 'student' | 'teacher' | 'admin' | 'guest';
  hasAttachment?: boolean;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}

export interface WafulaGenerateResult {
  ok: boolean;
  providerKey: WafulaProviderKey;
  model: string;
  text: string;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd?: number;
  latencyMs: number;
  usedFallback: boolean;
  switchedFromProvider?: string;
  error?: string;
  errorCode?: WafulaErrorCode;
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
export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

export function buildDefaultProviderConfigs(): Omit<WafulaProviderMeta, 'credentialsConfigured'>[] {
  return [
    {
      providerKey: 'gemini',
      displayName: 'Google Gemini',
      defaultModel: DEFAULT_GEMINI_MODEL,
      baseUrl: '',
      secretEnvName: 'GEMINI_API_KEY',
      isEnabled: true,
      isActive: true,
      isFallback: true,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 25_000,
      maxOutputTokens: 2048,
      priority: 1,
    },
    {
      providerKey: 'openai',
      displayName: 'OpenAI',
      defaultModel: DEFAULT_OPENAI_MODEL,
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
      secretEnvName: 'OPENAI_API_KEY',
      isEnabled: true,
      isActive: false,
      isFallback: true,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 30_000,
      maxOutputTokens: 2048,
      priority: 2,
    },
    {
      providerKey: 'groq',
      displayName: 'Groq',
      defaultModel: DEFAULT_GROQ_MODEL,
      baseUrl: 'https://api.groq.com/openai/v1',
      secretEnvName: 'GROQ_API_KEY',
      isEnabled: true,
      isActive: false,
      isFallback: true,
      supportsStreaming: true,
      supportsVision: false,
      timeoutMs: 20_000,
      maxOutputTokens: 2048,
      priority: 3,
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
      defaultModel: DEFAULT_GROQ_MODEL,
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
  if (providerKey === 'groq') return Boolean(readValidEnvSecret('GROQ_API_KEY'));
  if (providerKey === 'openai') {
    return Boolean(readValidEnvSecret('OPENAI_API_KEY'));
  }
  return false;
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

export function redactAiSecretText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .replace(/gsk_[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .replace(/AQ\.[0-9A-Za-z._-]{16,}/g, '[redacted]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [redacted]');
}

/**
 * Classifies provider failures precisely so orchestration avoids blind retries
 * on invalid requests, user cancellations, or malformed payloads.
 */
export function classifyProviderError(err: unknown, httpStatus?: number): { code: WafulaErrorCode; message: string; retryableWithFallback: boolean } {
  const raw = err instanceof Error ? err.message : String(err || 'Upstream AI error');
  const lower = raw.toLowerCase();
  if (lower.includes('abort')) {
    return { code: 'aborted', message: 'Generation stopped.', retryableWithFallback: false };
  }
  if (lower.includes('timeout')) {
    return { code: 'timeout', message: 'The AI provider took too long to respond. Please try again.', retryableWithFallback: true };
  }
  if (httpStatus === 402 || lower.includes('insufficient_quota') || lower.includes('insufficient credit') || lower.includes('billing') || lower.includes('exceeded your current quota')) {
    return { code: 'insufficient_credits', message: 'AI provider account has insufficient credits or quota.', retryableWithFallback: true };
  }
  if (httpStatus === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return { code: 'rate_limited', message: 'The AI provider rate limit was reached momentarily. Switching to an available backup provider.', retryableWithFallback: true };
  }
  if (httpStatus === 401 || httpStatus === 403 || lower.includes('api_key') || lower.includes('invalid_api_key') || lower.includes('unauthorized') || lower.includes('permission_denied')) {
    return { code: 'auth_failed', message: 'Provider API credentials were rejected. Check server secret configuration.', retryableWithFallback: true };
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return { code: 'invalid_request', message: redactAiSecretText(raw).slice(0, 200) || 'Invalid AI request parameters.', retryableWithFallback: false };
  }
  if (httpStatus && httpStatus >= 500) {
    return { code: 'provider_down', message: 'The AI provider is temporarily unavailable.', retryableWithFallback: true };
  }
  if (lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('econnreset') || lower.includes('network')) {
    return { code: 'network_error', message: 'Could not reach the AI provider over the network.', retryableWithFallback: true };
  }
  return {
    code: 'upstream_error',
    message: redactAiSecretText(raw).slice(0, 220) || 'AI provider returned an unexpected error.',
    retryableWithFallback: true,
  };
}

/**
 * Infers task type automatically from mode, message complexity, and attachments
 * so Wafula routes intelligently for capability, speed, and cost.
 */
export function inferWafulaTaskType(params: {
  mode?: string;
  message?: string;
  hasAttachment?: boolean;
  explicit?: WafulaTaskType;
}): WafulaTaskType {
  if (params.explicit) return params.explicit;
  if (params.hasAttachment) return 'multimodal';
  const mode = (params.mode || '').toLowerCase();
  if (mode === 'research') return 'reasoning';
  if (mode === 'career') return 'career';
  const msg = (params.message || '').trim();
  if (/scheme of work|lesson plan|rubric|marking scheme|exam|differentiate/i.test(msg)) {
    return 'schemes_lessons';
  }
  if (mode === 'teacher') return 'reasoning';
  if (mode === 'learner' && msg.length > 25) return 'tutoring';
  if (msg.length > 0 && msg.length <= 60 && !/explain|derive|compare|analyse|analyze|proof|essay|why|how/i.test(msg)) {
    return 'simple';
  }
  if (/derive|compare|analyse|analyze|prove|essay|step by step|critique|evaluate/i.test(msg)) {
    return 'reasoning';
  }
  return 'conversation';
}

/**
 * Orders eligible configured providers based on task capability, speed, and cost.
 */
export function selectProviderOrderForTask(params: {
  taskType: WafulaTaskType;
  providers: WafulaProviderMeta[];
  preferredProvider?: WafulaProviderKey;
}): WafulaProviderMeta[] {
  const { taskType, providers, preferredProvider } = params;
  const enabled = providers.filter((p) => p.isEnabled !== false);
  const pool = enabled.length > 0 ? enabled : providers;

  const preferredOrderByTask: Record<WafulaTaskType, WafulaProviderKey[]> = {
    simple: ['gemini', 'groq', 'openai'],
    conversation: ['gemini', 'groq', 'openai'],
    tutoring: ['gemini', 'groq', 'openai'],
    reasoning: ['gemini', 'openai', 'groq'],
    schemes_lessons: ['gemini', 'openai', 'groq'],
    research: ['gemini', 'openai', 'groq'],
    career: ['gemini', 'groq', 'openai'],
    multimodal: ['gemini', 'openai'],
  };

  const taskRank = preferredOrderByTask[taskType] ?? ['gemini', 'openai', 'groq'];
  const ranked: WafulaProviderMeta[] = [];

  if (preferredProvider) {
    const explicit = pool.find((p) => p.providerKey === preferredProvider);
    if (explicit) ranked.push(explicit);
  }

  for (const key of taskRank) {
    const match = pool.find((p) => p.providerKey === key);
    if (match && !ranked.some((r) => r.providerKey === match.providerKey)) {
      ranked.push(match);
    }
  }

  for (const p of pool) {
    if (!ranked.some((r) => r.providerKey === p.providerKey)) {
      ranked.push(p);
    }
  }

  // Prefer configured providers first, keeping admin-selected active provider as tiebreaker when no task match
  return ranked.sort((a, b) => {
    if (a.credentialsConfigured !== b.credentialsConfigured) {
      return a.credentialsConfigured ? -1 : 1;
    }
    if (preferredProvider) {
      if (a.providerKey === preferredProvider) return -1;
      if (b.providerKey === preferredProvider) return 1;
    }
    const ai = taskRank.indexOf(a.providerKey);
    const bi = taskRank.indexOf(b.providerKey);
    if (ai >= 0 && bi >= 0 && ai !== bi) return ai - bi;
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return a.priority - b.priority;
  });
}

/**
 * Adapter 1: Google Gemini (Interactions API)
 */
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
  const timeoutMs = req.timeoutMs ?? 20_000;
  const supportsMinimalThinking =
    model === 'gemini-helium' || model === 'gemini-3.5-flash-lite';
  const thinkingLevel =
    req.taskType === 'schemes_lessons'
      ? 'low'
      : supportsMinimalThinking
        ? 'minimal'
        : 'low';

  try {
    if (req.onDelta) {
      let aborted = false;
      const timer = setTimeout(() => {
        aborted = true;
      }, timeoutMs);
      const onAbort = () => {
        aborted = true;
      };
      req.signal?.addEventListener('abort', onAbort, { once: true });

      try {
        const stream = await ai.interactions.create({
          model,
          input: inputPayload,
          system_instruction: req.systemInstruction,
          generation_config: {
            thinking_level: thinkingLevel,
          },
          stream: true,
          store: false,
        });

        let fullText = '';
        for await (const event of stream) {
          if (aborted || req.signal?.aborted) {
            throw new Error(req.signal?.aborted ? 'aborted' : 'timeout');
          }
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            fullText += event.delta.text;
            req.onDelta(event.delta.text);
          }
        }
        const text = fullText.trim();
        if (!text) throw new Error('Empty response from Gemini.');

        const tokensOut = estimateTokens(text);
        return {
          ok: true,
          providerKey: 'gemini',
          model,
          text,
          tokensIn,
          tokensOut,
          estimatedCostUsd: estimateAiCostUsd(model, tokensIn, tokensOut),
          latencyMs: Date.now() - startedAt,
          usedFallback: false,
        };
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener('abort', onAbort);
      }
    }

    const work = ai.interactions.create({
      model,
      input: inputPayload,
      system_instruction: req.systemInstruction,
      generation_config: {
        thinking_level: thinkingLevel,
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
    if (!text) throw new Error('Empty response from Gemini.');

    const tokensOut = estimateTokens(text);
    return {
      ok: true,
      providerKey: 'gemini',
      model,
      text,
      tokensIn,
      tokensOut,
      estimatedCostUsd: estimateAiCostUsd(model, tokensIn, tokensOut),
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
    };
  } catch (err) {
    const diagnosed = diagnoseGeminiError(err);
    const mappedCode: WafulaErrorCode =
      diagnosed.code === 'api_key_invalid'
        ? 'auth_failed'
        : diagnosed.code === 'model_error'
          ? 'upstream_error'
          : diagnosed.code;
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
      errorCode: mappedCode,
    };
  }
}

/**
 * Shared HTTP executor for single OpenAI-compatible backend adapter (OpenAI or Groq)
 */
async function runSingleOpenAiBackend(params: {
  providerKey: WafulaProviderKey;
  backend: OpenAiCompatibleBackend;
  req: WafulaGenerateRequest;
  model: string;
}): Promise<WafulaGenerateResult> {
  const { providerKey, backend, req, model } = params;
  const startedAt = Date.now();
  const endpoint = normalizeOpenAiChatEndpoint(backend.baseUrl);
  const messages = [
    { role: 'system', content: req.systemInstruction },
    ...req.messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const primaryModel = !model ? backend.defaultModel : model;
  const modelsToTry = Array.from(new Set([primaryModel, ...backend.fallbackModels]));
  let triedDiscovery = false;
  let lastFailure: WafulaGenerateResult | null = null;

  for (let m = 0; m < modelsToTry.length; m += 1) {
    const effectiveModel = modelsToTry[m];
    const { signal, cleanup } = combineSignals(req.timeoutMs ?? 30_000, req.signal);
    let httpStatus: number | undefined;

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
          max_tokens: req.maxOutputTokens ?? 1536,
          messages,
        }),
        signal,
      });
      httpStatus = res.status;

      const rawText = await res.text();
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const looksLikeHtml = contentType.includes('text/html') || /^\s*<(?:!doctype|html)/i.test(rawText);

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
        const detail = redactAiSecretText(
          looksLikeHtml
            ? `Non-API HTML page returned by ${backend.label} endpoint.`
            : data.error?.message ||
                rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
                `${backend.label} request failed`
        );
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
          continue;
        }
        throw new Error(`${res.status} ${detail}`);
      }

      if (looksLikeHtml) {
        throw new Error(`${backend.label} returned HTML instead of a JSON API response.`);
      }

      const text = (data.choices?.[0]?.message?.content || '').trim();
      if (!text) throw new Error(`Empty response from ${backend.label}.`);

      const tokensIn = data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(messages));
      const tokensOut = data.usage?.completion_tokens ?? estimateTokens(text);

      return {
        ok: true,
        providerKey,
        model: effectiveModel,
        text,
        tokensIn,
        tokensOut,
        estimatedCostUsd: estimateAiCostUsd(effectiveModel, tokensIn, tokensOut),
        latencyMs: Date.now() - startedAt,
        usedFallback: m > 0,
      };
    } catch (err) {
      const classified = classifyProviderError(err, httpStatus);
      lastFailure = {
        ok: false,
        providerKey,
        model: effectiveModel,
        text: '',
        tokensIn: 0,
        tokensOut: 0,
        latencyMs: Date.now() - startedAt,
        usedFallback: m > 0,
        error: classified.message,
        errorCode: classified.code,
      };
      // Stop immediately on non-retryable errors (invalid request / user abort)
      if (!classified.retryableWithFallback) return lastFailure;
      break;
    } finally {
      cleanup();
    }
  }

  return (
    lastFailure ?? {
      ok: false,
      providerKey,
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      errorCode: 'upstream_error',
      error: `${backend.label} returned an unexpected error.`,
    }
  );
}

/**
 * Adapter 2: OpenAI
 */
async function runOpenAi(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const apiKey = readValidEnvSecret('OPENAI_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      providerKey: 'openai',
      model: model || DEFAULT_OPENAI_MODEL,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'OPENAI_API_KEY is not configured on the server.',
    };
  }
  return runSingleOpenAiBackend({
    providerKey: 'openai',
    backend: {
      id: 'openai',
      label: 'OpenAI',
      baseUrl: (baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
      defaultModel: model || DEFAULT_OPENAI_MODEL,
      fallbackModels: ['gpt-4.1-mini', 'gpt-4o'],
      apiKey,
    },
    req,
    model: model || DEFAULT_OPENAI_MODEL,
  });
}

/**
 * Adapter 3: Groq
 */
async function runGroq(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const apiKey = readValidEnvSecret('GROQ_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      providerKey: 'groq',
      model: model || DEFAULT_GROQ_MODEL,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'GROQ_API_KEY is not configured on the server.',
    };
  }
  return runSingleOpenAiBackend({
    providerKey: 'groq',
    backend: {
      id: 'groq',
      label: 'Groq',
      baseUrl: (baseUrl || 'https://api.groq.com/openai/v1').trim(),
      defaultModel: model || DEFAULT_GROQ_MODEL,
      fallbackModels: ['llama-3.1-8b-instant'],
      apiKey,
    },
    req,
    model: model || DEFAULT_GROQ_MODEL,
  });
}

/**
 * Backwards-compatible helper exported for existing /api/wafula/chat routes.
 */
export async function runOpenAiCompatible(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const backends = resolveConfiguredOpenAiBackends(baseUrl);
  if (backends.length === 0) {
    return {
      ok: false,
      providerKey: 'openai',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'No OPENAI_API_KEY or GROQ_API_KEY is configured on the server.',
    };
  }
  let lastFail: WafulaGenerateResult | null = null;
  for (let i = 0; i < backends.length; i += 1) {
    const b = backends[i];
    const providerKey: WafulaProviderKey = b.id === 'groq' ? 'groq' : 'openai';
    const res = await runSingleOpenAiBackend({
      providerKey,
      backend: b,
      req,
      model: model && model !== DEFAULT_OPENAI_MODEL ? model : b.defaultModel,
    });
    if (res.ok) return { ...res, usedFallback: i > 0 };
    lastFail = res;
    if (res.errorCode === 'aborted' || res.errorCode === 'invalid_request') return res;
  }
  return lastFail!;
}

/**
 * Central Wafula orchestration engine across OpenAI, Google Gemini, and Groq.
 * Routes intelligently by task, records aggregated cost/usage metrics (never private chats),
 * and falls back safely only on retryable/availability errors.
 */
export async function generateWithOrchestration(
  req: WafulaGenerateRequest,
  providerConfigs: Array<Omit<WafulaProviderMeta, 'credentialsConfigured'>>
): Promise<WafulaGenerateResult> {
  const sanitized = sanitizeProviderList(providerConfigs);
  const lastUserMsg = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const taskType = inferWafulaTaskType({
    message: lastUserMsg,
    hasAttachment: req.hasAttachment,
    explicit: req.taskType,
  });

  const ordered = selectProviderOrderForTask({
    taskType,
    providers: sanitized,
    preferredProvider: req.preferredProvider,
  });

  if (ordered.length === 0) {
    return {
      ok: false,
      providerKey: 'gemini',
      model: DEFAULT_GEMINI_MODEL,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'No AI provider is configured yet. Add OPENAI_API_KEY, GEMINI_API_KEY, or GROQ_API_KEY in Settings > Secrets.',
    };
  }

  let firstFailure: WafulaGenerateResult | null = null;
  let switchedFrom = '';

  for (let i = 0; i < ordered.length; i += 1) {
    const cfg = ordered[i];
    if (!cfg.credentialsConfigured && i > 0) continue;

    const model = req.modelOverride?.trim() || cfg.defaultModel;
    const timeoutMs = req.timeoutMs ?? cfg.timeoutMs;
    const maxOutputTokens = req.maxOutputTokens ?? cfg.maxOutputTokens ?? 1536;
    const enrichedReq: WafulaGenerateRequest = { ...req, taskType, timeoutMs, maxOutputTokens };

    const result =
      cfg.providerKey === 'gemini'
        ? await runGemini(enrichedReq, model)
        : cfg.providerKey === 'openai'
          ? await runOpenAi(enrichedReq, model, cfg.baseUrl)
          : await runGroq(enrichedReq, model, cfg.baseUrl);

    const usedFallback = i > 0;
    recordAiUsageMetric({
      providerKey: cfg.providerKey,
      model: result.model || model,
      taskType,
      featureName: req.featureName || 'chat',
      userCategory: req.userCategory || 'guest',
      success: result.ok,
      errorCode: result.errorCode,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      latencyMs: result.latencyMs,
      usedFallback,
      switchedFromProvider: usedFallback ? switchedFrom : '',
    });

    if (result.ok) {
      return {
        ...result,
        usedFallback,
        switchedFromProvider: usedFallback ? switchedFrom : '',
      };
    }

    if (!firstFailure) firstFailure = result;
    if (!switchedFrom) switchedFrom = cfg.providerKey;

    // Never blindly fallback on invalid_request or user abort
    if (result.errorCode === 'aborted' || result.errorCode === 'invalid_request') {
      return result;
    }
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
      error: 'No AI provider is configured yet. Add OPENAI_API_KEY, GEMINI_API_KEY, or GROQ_API_KEY in Settings > Secrets.',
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
      featureName: 'admin_health_test',
      userCategory: 'admin',
      taskType: 'simple',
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
