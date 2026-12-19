import { GoogleGenAI } from '@google/genai';

export type WafulaProviderKey = 'gemini' | 'anthropic' | 'openai_compatible';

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

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-3-5-sonnet-latest';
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
      providerKey: 'anthropic',
      displayName: 'Anthropic Claude',
      defaultModel: DEFAULT_ANTHROPIC_MODEL,
      baseUrl: 'https://api.anthropic.com',
      secretEnvName: 'ANTHROPIC_API_KEY',
      isEnabled: false,
      isActive: false,
      isFallback: true,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 30_000,
      priority: 2,
    },
    {
      providerKey: 'openai_compatible',
      displayName: 'OpenAI-Compatible Provider',
      defaultModel: DEFAULT_OPENAI_MODEL,
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim(),
      secretEnvName: 'OPENAI_API_KEY',
      isEnabled: false,
      isActive: false,
      isFallback: false,
      supportsStreaming: true,
      supportsVision: true,
      timeoutMs: 30_000,
      priority: 3,
    },
  ];
}

export function isProviderSecretPresent(providerKey: WafulaProviderKey): boolean {
  if (providerKey === 'gemini') return Boolean(process.env.GEMINI_API_KEY?.trim());
  if (providerKey === 'anthropic') return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  return Boolean(process.env.OPENAI_API_KEY?.trim());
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

let cachedGeminiKey = '';
let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedGeminiClient;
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
  return { code: 'upstream_error', message: raw.slice(0, 220) || 'AI provider returned an unexpected error.' };
}

async function runGemini(req: WafulaGenerateRequest, model: string): Promise<WafulaGenerateResult> {
  const startedAt = Date.now();
  const ai = getGeminiClient();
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
    const text = (interaction.output_text || '').trim();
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
    const classified = classifyProviderError(err);
    return {
      ok: false,
      providerKey: 'gemini',
      model,
      text: '',
      tokensIn,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      error: classified.message,
      errorCode: classified.code,
    };
  }
}

async function runAnthropic(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const startedAt = Date.now();
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      providerKey: 'anthropic',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: 0,
      usedFallback: false,
      errorCode: 'unconfigured',
      error: 'ANTHROPIC_API_KEY is not configured on the server.',
    };
  }

  const endpoint = `${(baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`;
  const messages = req.messages.map((m) => ({ role: m.role, content: m.content }));
  const { signal, cleanup } = combineSignals(req.timeoutMs ?? 30_000, req.signal);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxOutputTokens ?? 1024,
        system: req.systemInstruction,
        messages,
      }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(`${res.status} ${data.error?.message || 'Anthropic request failed'}`);
    }
    const text = (data.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text ?? '')
      .join('\n')
      .trim();
    if (!text) throw new Error('Empty response from Anthropic.');

    return {
      ok: true,
      providerKey: 'anthropic',
      model,
      text,
      tokensIn: data.usage?.input_tokens ?? estimateTokens(req.systemInstruction + JSON.stringify(messages)),
      tokensOut: data.usage?.output_tokens ?? estimateTokens(text),
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
    };
  } catch (err) {
    const classified = classifyProviderError(err);
    return {
      ok: false,
      providerKey: 'anthropic',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      error: classified.message,
      errorCode: classified.code,
    };
  } finally {
    cleanup();
  }
}

async function runOpenAiCompatible(
  req: WafulaGenerateRequest,
  model: string,
  baseUrl: string
): Promise<WafulaGenerateResult> {
  const startedAt = Date.now();
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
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
      error: 'OPENAI_API_KEY is not configured on the server.',
    };
  }

  const normalizedBase = (baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = normalizedBase.endsWith('/chat/completions')
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;
  const messages = [
    { role: 'system', content: req.systemInstruction },
    ...req.messages.map((m) => ({ role: m.role, content: m.content })),
  ];
  const { signal, cleanup } = combineSignals(req.timeoutMs ?? 30_000, req.signal);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxOutputTokens ?? 1024,
        messages,
      }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(`${res.status} ${data.error?.message || 'OpenAI-compatible request failed'}`);
    }
    const text = (data.choices?.[0]?.message?.content || '').trim();
    if (!text) throw new Error('Empty response from OpenAI-compatible provider.');

    return {
      ok: true,
      providerKey: 'openai_compatible',
      model,
      text,
      tokensIn: data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(messages)),
      tokensOut: data.usage?.completion_tokens ?? estimateTokens(text),
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
    };
  } catch (err) {
    const classified = classifyProviderError(err);
    return {
      ok: false,
      providerKey: 'openai_compatible',
      model,
      text: '',
      tokensIn: 0,
      tokensOut: 0,
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      error: classified.message,
      errorCode: classified.code,
    };
  } finally {
    cleanup();
  }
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
        : cfg.providerKey === 'anthropic'
          ? await runAnthropic({ ...req, timeoutMs: req.timeoutMs ?? cfg.timeoutMs }, model, cfg.baseUrl)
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
      error: 'No AI provider is configured yet. Add GEMINI_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY in Settings > Secrets.',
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
