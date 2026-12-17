import { createClient } from '@supabase/supabase-js';
import { beginRequest, endRequest, recordSessionBytes } from './requestTracker';

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const SUPABASE_URL =
  metaEnv.VITE_SUPABASE_URL ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_URL : undefined) ||
  'https://ljibrxmcxmnlpxvcwoxv.supabase.co';

export const SUPABASE_ANON_KEY =
  metaEnv.VITE_SUPABASE_ANON_KEY ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const SUPABASE_ORIGIN = SUPABASE_URL.replace(/\/+$/, '');

function shouldRetryViaProxyStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

function trackResponseBytes(res: Response, reqInit?: RequestInit) {
  let reqBytes = 0;
  if (typeof reqInit?.body === 'string') {
    reqBytes = reqInit.body.length;
  } else if (reqInit?.body instanceof ArrayBuffer) {
    reqBytes = reqInit.body.byteLength;
  }
  const lenHeader = Number(res.headers.get('content-length') ?? 0);
  if (Number.isFinite(lenHeader) && lenHeader > 0) {
    recordSessionBytes(lenHeader + reqBytes);
    return;
  }
  // Fallback estimate when chunked/gzipped response omits content-length
  try {
    void res
      .clone()
      .arrayBuffer()
      .then((buf) => recordSessionBytes(buf.byteLength + reqBytes))
      .catch(() => recordSessionBytes(512 + reqBytes));
  } catch {
    recordSessionBytes(512 + reqBytes);
  }
}

/**
 * Performs a direct fetch to Supabase first and automatically falls back to
 * the same-origin `/api/sb/*` Express proxy if direct browser connectivity
 * fails (e.g. blocked `*.supabase.co`, DNS/TLS errors, or transient 52x).
 */
export async function resilientSupabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  beginRequest();
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.toString()
        : input.url;

    const isSupabaseTarget = rawUrl.startsWith(SUPABASE_ORIGIN);
    const isStandaloneApk =
      typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';
    if (!isSupabaseTarget || typeof window === 'undefined' || isStandaloneApk) {
      const res = await fetch(input, init);
      trackResponseBytes(res, init);
      return res;
    }

    // Clone body upfront if input is a Request so we can safely retry via proxy
    let fallbackInit: RequestInit | undefined = init;
    if (input instanceof Request && !init) {
      const cloned = input.clone();
      const method = cloned.method.toUpperCase();
      const body =
        method !== 'GET' && method !== 'HEAD' ? await cloned.arrayBuffer() : undefined;
      fallbackInit = {
        method: cloned.method,
        headers: cloned.headers,
        body,
        signal: input.signal,
      };
    }

    const relativePath = rawUrl.slice(SUPABASE_ORIGIN.length) || '/';
    const proxyUrl = `/api/sb${relativePath.startsWith('/') ? relativePath : `/${relativePath}`}`;

    try {
      const directRes = await fetch(input, init);
      if (!shouldRetryViaProxyStatus(directRes.status)) {
        trackResponseBytes(directRes, fallbackInit);
        return directRes;
      }
      try {
        const proxyRes = await fetch(proxyUrl, fallbackInit);
        trackResponseBytes(proxyRes, fallbackInit);
        return proxyRes;
      } catch {
        trackResponseBytes(directRes, fallbackInit);
        return directRes;
      }
    } catch (directErr) {
      if (init?.signal?.aborted) {
        throw directErr;
      }
      const proxyRes = await fetch(proxyUrl, fallbackInit);
      trackResponseBytes(proxyRes, fallbackInit);
      return proxyRes;
    }
  } finally {
    endRequest();
  }
}

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY || 'anon-key-not-configured',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    global: {
      fetch: resilientSupabaseFetch,
    },
  }
);

export function usernameToEmail(username: string): string {
  return (
    username
      .trim()
      .toLowerCase()
      .replace(/@/g, '_at_')
      .replace(/\+/g, '_plus_') + '@mwalimuhub.app'
  );
}

const DEFAULT_PAGE_SIZE = 1000;

/**
 * Paginates a Supabase query using `.range(from, to)` so tables with more than 1000 rows
 * return all rows without silent truncation.
 */
export async function fetchAllRows<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) {
      throw error;
    }
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return all;
}
