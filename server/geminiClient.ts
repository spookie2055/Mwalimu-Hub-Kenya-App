import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

const PLACEHOLDER_KEY_PATTERNS = [
  /^your[_-]/i,
  /^replace[_-]/i,
  /^placeholder/i,
  /^changeme/i,
  /^example/i,
  /^<.*>$/,
];

export interface GeminiKeyInfo {
  apiKey: string;
  configured: boolean;
  source: 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | 'none';
}

/**
 * Resolves the server-side Gemini API key safely without ever exposing it to clients.
 * Checks GEMINI_API_KEY first, then GOOGLE_API_KEY as an alias, rejecting obvious placeholders.
 */
export function resolveGeminiKey(): GeminiKeyInfo {
  const candidates: Array<{ source: 'GEMINI_API_KEY' | 'GOOGLE_API_KEY'; value: string }> = [
    { source: 'GEMINI_API_KEY', value: (process.env.GEMINI_API_KEY || '').trim() },
    { source: 'GOOGLE_API_KEY', value: (process.env.GOOGLE_API_KEY || '').trim() },
  ];

  for (const item of candidates) {
    if (!item.value || item.value.length < 10) continue;
    if (PLACEHOLDER_KEY_PATTERNS.some((re) => re.test(item.value))) continue;
    return {
      apiKey: item.value,
      configured: true,
      source: item.source,
    };
  }

  return {
    apiKey: '',
    configured: false,
    source: 'none',
  };
}

let cachedKey = '';
let cachedClient: GoogleGenAI | null = null;

/**
 * Returns a shared server-side GoogleGenAI client configured with the required
 * `User-Agent: aistudio-build` header, automatically refreshing if the key changes.
 */
export function getSharedGeminiClient(): {
  ai: GoogleGenAI | null;
  keyInfo: GeminiKeyInfo;
} {
  const keyInfo = resolveGeminiKey();
  if (!keyInfo.configured) {
    return { ai: null, keyInfo };
  }
  if (!cachedClient || cachedKey !== keyInfo.apiKey) {
    cachedKey = keyInfo.apiKey;
    cachedClient = new GoogleGenAI({
      apiKey: keyInfo.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return { ai: cachedClient, keyInfo };
}

/**
 * Extracts text cleanly from a Gemini Interactions API response across SDK versions.
 */
export function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    outputs?: Array<{
      text?: unknown;
      content?: Array<{ type?: unknown; text?: unknown }>;
    }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const parts: string[] = [];
    for (const out of obj.outputs) {
      if (typeof out?.text === 'string' && out.text) {
        parts.push(out.text);
      } else if (Array.isArray(out?.content)) {
        for (const c of out.content) {
          if (typeof c?.text === 'string' && c.text) parts.push(c.text);
        }
      }
    }
    if (parts.length > 0) return parts.join('').trim();
  }
  return '';
}

export interface DiagnosedGeminiError {
  httpStatus: number;
  code: 'unconfigured' | 'api_key_invalid' | 'rate_limited' | 'timeout' | 'aborted' | 'model_error' | 'upstream_error';
  message: string;
}

/**
 * Maps raw Gemini SDK errors into honest, user-friendly diagnostics without leaking keys.
 */
export function diagnoseGeminiError(err: unknown): DiagnosedGeminiError {
  const raw = err instanceof Error ? err.message : String(err || 'Upstream AI error');
  const lower = raw.toLowerCase();

  if (lower.includes('timeout')) {
    return {
      httpStatus: 504,
      code: 'timeout',
      message: 'Gemini took too long to respond. Please try again.',
    };
  }
  if (lower.includes('abort')) {
    return {
      httpStatus: 499,
      code: 'aborted',
      message: 'Generation stopped.',
    };
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return {
      httpStatus: 502,
      code: 'api_key_invalid',
      message:
        'Your Gemini API key was rejected. Check GEMINI_API_KEY in Settings > Secrets and verify it is active.',
    };
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('429')
  ) {
    return {
      httpStatus: 429,
      code: 'rate_limited',
      message: 'Gemini free-tier rate limit or quota reached momentarily. Please wait a moment and try again.',
    };
  }
  if (lower.includes('model') && (lower.includes('not found') || lower.includes('404'))) {
    return {
      httpStatus: 502,
      code: 'model_error',
      message: `Requested Gemini model was not found. Defaulting to ${DEFAULT_GEMINI_MODEL} is recommended.`,
    };
  }
  return {
    httpStatus: 502,
    code: 'upstream_error',
    message: raw.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]').slice(0, 220) || 'Failed to reach Gemini.',
  };
}
