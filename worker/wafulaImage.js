/**
 * Wafula AI — Provider-Independent Educational Image Generation Adapter.
 *
 * Pure Web-standard JS module (zero Node.js imports) shared by Cloudflare Workers
 * and Express. Uses the official Gemini Interactions API (`v1beta/interactions`)
 * with verified Gemini image models (`gemini-3.1-flash-lite-image` default,
 * `gemini-nano-banana-3` optional high-res upgrade).
 *
 * Security & cost-control rules:
 * - Reads API keys strictly from server/Worker env bindings (never exposed to browser).
 * - Never invents fake image URLs or silent placeholder images when generation fails.
 * - Enforces role-tiered daily quotas and per-minute burst rate limits.
 * - Blocks inappropriate / unsafe prompts before calling the provider.
 * - Never uses deprecated `response_modalities` (always `response_format: { type: 'image', ... }`).
 */

import { buildEducationalImagePrompt } from './wafulaPersonality.js';

export const GEMINI_IMAGE_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
export const SUPPORTED_IMAGE_MODELS = new Set([
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-3',
  'gemini-3-pro-image',
]);
export const ALLOWED_ASPECT_RATIOS = new Set(['1:1', '4:3', '3:4', '16:9', '3:2', '2:3']);

const DEFAULT_TIMEOUT_MS = 35_000;
const PLACEHOLDER_SECRET_RE = /^(your[_-]|replace[_-]|placeholder|changeme|example|<.*>|todo)/i;

const UNSAFE_IMAGE_PROMPT_RE = /\b(nude|nudity|naked|porn|nsfw|explicit sex|erotic|gore|dismember|behead|self[- ]harm|suicide|cut myself|graphic violence|weapon blueprint|how to make a bomb)\b/i;

// Role-tiered cost-control quotas (isolate/process scoped)
const ROLE_DAILY_LIMITS = {
  admin: 30,
  teacher: 15,
  student: 6,
  guest: 2,
};
const BURST_WINDOW_MS = 60_000;
const BURST_MAX_REQUESTS = 2;

/** @type {Map<string, { day: string; count: number; timestamps: number[] }>} */
const quotaBuckets = new Map();

export function resetImageQuotaState() {
  quotaBuckets.clear();
}

function stripSurroundingQuotes(raw) {
  const trimmed = String(raw ?? '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function cleanSecret(raw) {
  if (typeof raw !== 'string') return '';
  const val = stripSurroundingQuotes(raw);
  if (val.length < 10 || PLACEHOLDER_SECRET_RE.test(val)) return '';
  return val;
}

export function redactImageSecret(text, secret = '') {
  let out = String(text ?? '');
  if (secret && secret.length >= 6) {
    out = out.split(secret).join('[redacted]');
  }
  return out
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, '[redacted]')
    .replace(/Bearer\s+[0-9A-Za-z._-]{10,}/gi, 'Bearer [redacted]')
    .slice(0, 240);
}

/**
 * Resolves the configured image provider, model, and secret binding without leaking the key.
 * @param {Record<string, any>} [env]
 */
export function resolveImageConfig(env = {}) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const explicitProvider = stripSurroundingQuotes(safeEnv.WAFULA_IMAGE_PROVIDER).toLowerCase();
  const explicitlyDisabled =
    explicitProvider === 'none' || explicitProvider === 'off' || explicitProvider === 'disabled';

  const keyCandidates = [
    ['WAFULA_IMAGE_API_KEY', safeEnv.WAFULA_IMAGE_API_KEY],
    ['GEMINI_API_KEY', safeEnv.GEMINI_API_KEY],
    ['GOOGLE_API_KEY', safeEnv.GOOGLE_API_KEY],
    ['GOOGLE_GEMINI_API_KEY', safeEnv.GOOGLE_GEMINI_API_KEY],
    ['GEMINI_KEY', safeEnv.GEMINI_KEY],
  ];
  let apiKey = '';
  let keySource = 'none';
  for (const [name, raw] of keyCandidates) {
    const cleaned = cleanSecret(raw);
    if (cleaned) {
      apiKey = cleaned;
      keySource = name;
      break;
    }
  }

  const rawModel = stripSurroundingQuotes(safeEnv.WAFULA_IMAGE_MODEL);
  const model = SUPPORTED_IMAGE_MODELS.has(rawModel) ? rawModel : DEFAULT_GEMINI_IMAGE_MODEL;
  const provider = explicitlyDisabled ? 'none' : explicitProvider || (apiKey ? 'gemini' : 'none');

  return {
    provider: provider === 'gemini' ? 'gemini' : 'none',
    model,
    apiKey,
    keySource,
    explicitlyDisabled,
    credentialsConfigured: Boolean(apiKey),
    active: !explicitlyDisabled && provider === 'gemini' && Boolean(apiKey),
    endpoint: GEMINI_IMAGE_ENDPOINT,
  };
}

/**
 * Non-secret status summary for UI & health checks.
 * @param {Record<string, any>} [env]
 * @param {'student' | 'teacher' | 'admin' | 'guest'} [role]
 * @param {string} [clientKey]
 */
export function getImageAdapterStatus(env = {}, role = 'student', clientKey = '') {
  const cfg = resolveImageConfig(env);
  const limitPerDay = ROLE_DAILY_LIMITS[role] ?? ROLE_DAILY_LIMITS.student;
  const today = new Date().toISOString().slice(0, 10);
  const bucket = clientKey ? quotaBuckets.get(`${role}:${clientKey}`) : undefined;
  const usedToday = bucket && bucket.day === today ? bucket.count : 0;

  return {
    configured: cfg.active,
    provider: cfg.provider,
    model: cfg.model,
    requiresPaidTier: true,
    quota: {
      usedToday,
      limitPerDay,
      remainingToday: Math.max(0, limitPerDay - usedToday),
      burstPerMinute: BURST_MAX_REQUESTS,
    },
  };
}

function checkAndConsumeQuota(role, clientKey, consume) {
  const safeRole = ROLE_DAILY_LIMITS[role] ? role : 'student';
  const limitPerDay = ROLE_DAILY_LIMITS[safeRole];
  const key = `${safeRole}:${String(clientKey || 'anon').slice(0, 80)}`;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);

  let bucket = quotaBuckets.get(key);
  if (!bucket || bucket.day !== today) {
    bucket = { day: today, count: 0, timestamps: [] };
  }
  const freshBurst = bucket.timestamps.filter((ts) => now - ts < BURST_WINDOW_MS);

  if (bucket.count >= limitPerDay) {
    return {
      allowed: false,
      code: 'daily_quota_exceeded',
      message: `Daily visual generation limit reached (${limitPerDay}/day). You can keep chatting normally and generate more visuals tomorrow.`,
      usedToday: bucket.count,
      limitPerDay,
      remainingToday: 0,
    };
  }
  if (freshBurst.length >= BURST_MAX_REQUESTS) {
    return {
      allowed: false,
      code: 'burst_rate_limited',
      message: 'Please wait a moment before generating another image.',
      usedToday: bucket.count,
      limitPerDay,
      remainingToday: Math.max(0, limitPerDay - bucket.count),
    };
  }

  if (consume) {
    bucket.count += 1;
    freshBurst.push(now);
    bucket.timestamps = freshBurst;
    quotaBuckets.set(key, bucket);
    if (quotaBuckets.size > 1000) {
      const oldest = quotaBuckets.keys().next().value;
      if (oldest) quotaBuckets.delete(oldest);
    }
  }

  return {
    allowed: true,
    usedToday: bucket.count,
    limitPerDay,
    remainingToday: Math.max(0, limitPerDay - bucket.count),
  };
}

function extractGeneratedImage(interaction) {
  if (!interaction || typeof interaction !== 'object') return null;

  // 1. Convenience property `output_image`
  if (interaction.output_image && typeof interaction.output_image.data === 'string' && interaction.output_image.data.trim()) {
    const mimeType =
      typeof interaction.output_image.mime_type === 'string' && interaction.output_image.mime_type.startsWith('image/')
        ? interaction.output_image.mime_type
        : 'image/png';
    return { data: interaction.output_image.data.trim(), mimeType };
  }

  // 2. Chronological `steps[].content[]` inspection
  if (Array.isArray(interaction.steps)) {
    for (let i = interaction.steps.length - 1; i >= 0; i -= 1) {
      const step = interaction.steps[i];
      if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const block of step.content) {
        if (block?.type === 'image' && typeof block.data === 'string' && block.data.trim()) {
          const mimeType =
            typeof block.mime_type === 'string' && block.mime_type.startsWith('image/')
              ? block.mime_type
              : 'image/png';
          return { data: block.data.trim(), mimeType };
        }
      }
    }
  }

  return null;
}

function extractOptionalText(interaction) {
  if (!interaction || typeof interaction !== 'object') return '';
  if (typeof interaction.output_text === 'string') return interaction.output_text.trim().slice(0, 260);
  return '';
}

function diagnoseImageError(status, rawText, secret) {
  let msg = rawText || '';
  try {
    const parsed = JSON.parse(rawText);
    msg = parsed?.error?.message || rawText;
  } catch {
    /* keep rawText */
  }
  const lower = String(msg).toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return {
      status: 502,
      code: 'image_auth_or_billing',
      error:
        'Image generation could not authenticate with Gemini. Ensure a valid, billing-enabled GEMINI_API_KEY is configured in Settings → Secrets or Cloudflare Worker Secrets.',
    };
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'image_quota_or_tier',
      error:
        'Image generation quota was reached (Gemini image models require a paid billing-enabled API key). Your text explanation is still available.',
    };
  }
  if (status === 404 && lower.includes('model')) {
    return {
      status: 502,
      code: 'image_model_unavailable',
      error:
        'The configured image model is currently unavailable on this endpoint. Defaulting to gemini-3.1-flash-lite-image is recommended.',
    };
  }
  return {
    status: status >= 400 ? status : 502,
    code: 'image_upstream_error',
    error: redactImageSecret(msg, secret) || 'Image generation failed. Please try again shortly.',
  };
}

/**
 * Generates an original educational image via the Gemini Interactions API.
 *
 * @param {{
 *   prompt: string;
 *   aspectRatio?: string;
 *   subject?: string;
 *   gradeLevel?: string;
 *   role?: 'student' | 'teacher' | 'admin' | 'guest';
 *   clientKey?: string;
 *   env?: Record<string, any>;
 *   fetchImpl?: (input: any, init?: RequestInit) => Promise<Response>;
 *   timeoutMs?: number;
 * }} options
 */
export async function generateEducationalImage({
  prompt,
  aspectRatio = '4:3',
  subject = '',
  gradeLevel = '',
  role = 'student',
  clientKey = 'anon',
  env = {},
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const rawPrompt = String(prompt || '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);

  if (!rawPrompt || rawPrompt.length < 3) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_prompt',
      error: 'Describe the educational diagram or illustration you would like Wafula to draw.',
    };
  }

  if (UNSAFE_IMAGE_PROMPT_RE.test(rawPrompt)) {
    return {
      ok: false,
      status: 400,
      code: 'unsafe_prompt',
      error: 'Wafula can only generate safe, age-appropriate educational visuals.',
    };
  }

  const config = resolveImageConfig(env);
  if (config.explicitlyDisabled) {
    return {
      ok: false,
      status: 503,
      code: 'image_disabled',
      error: 'Visual generation is currently turned off by the administrator.',
    };
  }
  if (!config.active) {
    return {
      ok: false,
      status: 503,
      code: 'image_not_configured',
      error: 'Image generation is not configured yet on this server. Add GEMINI_API_KEY (billing-enabled for Gemini image models) to enable inline diagrams.',
    };
  }

  const quotaCheck = checkAndConsumeQuota(role, clientKey, false);
  if (!quotaCheck.allowed) {
    return {
      ok: false,
      status: 429,
      code: quotaCheck.code,
      error: quotaCheck.message,
      quota: {
        usedToday: quotaCheck.usedToday,
        limitPerDay: quotaCheck.limitPerDay,
        remainingToday: quotaCheck.remainingToday,
      },
    };
  }

  const safeRatio = ALLOWED_ASPECT_RATIOS.has(String(aspectRatio)) ? String(aspectRatio) : '4:3';
  const refinedPrompt = buildEducationalImagePrompt(rawPrompt, {
    subject,
    gradeLevel,
    verifiedRole: role,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    const response = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify({
        model: config.model,
        input: refinedPrompt,
        response_format: {
          type: 'image',
          aspect_ratio: safeRatio,
        },
        store: false,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      const diagnosed = diagnoseImageError(response.status, rawText, config.apiKey);
      return {
        ok: false,
        status: diagnosed.status,
        code: diagnosed.code,
        error: diagnosed.error,
        provider: config.provider,
        model: config.model,
      };
    }

    let interaction;
    try {
      interaction = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        status: 502,
        code: 'image_invalid_response',
        error: 'The image generator returned an unreadable response. Please try again.',
      };
    }

    const extracted = extractGeneratedImage(interaction);
    if (!extracted) {
      return {
        ok: false,
        status: 502,
        code: 'image_empty_output',
        error: 'No image was returned for that prompt. Try rephrasing with clearer visual details.',
      };
    }

    const consumed = checkAndConsumeQuota(role, clientKey, true);
    const caption = extractOptionalText(interaction) || `Illustration: ${rawPrompt.slice(0, 120)}`;
    const dataUrl = `data:${extracted.mimeType};base64,${extracted.data}`;

    return {
      ok: true,
      status: 200,
      image: {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dataUrl,
        mimeType: extracted.mimeType,
        aspectRatio: safeRatio,
        altText: `Educational visual of ${rawPrompt.slice(0, 140)}`,
        caption,
        promptSummary: rawPrompt.slice(0, 140),
        originType: 'ai_generated',
        attribution: 'Original educational visual generated by Wafula AI',
        provider: config.provider,
        model: config.model,
        latencyMs: Date.now() - started,
        createdAt: new Date().toISOString(),
      },
      quota: {
        usedToday: consumed.usedToday,
        limitPerDay: consumed.limitPerDay,
        remainingToday: consumed.remainingToday,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      code: isAbort ? 'image_timeout' : 'image_network_error',
      error: isAbort
        ? 'Generating that visual took too long. Please try a simpler description.'
        : redactImageSecret(err instanceof Error ? err.message : 'Network error reaching image provider.', config.apiKey),
    };
  } finally {
    clearTimeout(timer);
  }
}
