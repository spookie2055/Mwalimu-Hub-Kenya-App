import { createClient } from '@supabase/supabase-js';
import {
  getLiveServerOrigin,
  isStandaloneApkHost,
  usernameSlugToEmail,
} from './authHelpers';
import { beginRequest, endRequest, recordSessionBytes } from './requestTracker';

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const SUPABASE_URL =
  metaEnv.VITE_SUPABASE_URL ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_URL : undefined) ||
  'https://ljibrxmcxmnlpxvcwoxv.supabase.co';

const DEFAULT_PUBLIC_SUPABASE_ANON_KEY =
  'sb_publishable_wPNzyPsy41gHX7gWYylYjQ_KmPXef2I';

export const SUPABASE_ANON_KEY =
  metaEnv.VITE_SUPABASE_ANON_KEY ||
  (typeof process !== 'undefined' ? process.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  DEFAULT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const SUPABASE_ORIGIN = SUPABASE_URL.replace(/\/+$/, '');

function shouldRetryViaProxyStatus(status: number): boolean {
  return (
    status === 408 ||
    status === 425 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    (status >= 520 && status <= 530)
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
 * the Express `/api/sb/*` proxy (or retries cleanly) if direct connectivity
 * fails or returns a transient 5xx / server error.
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
    if (!isSupabaseTarget || typeof window === 'undefined') {
      const res = await fetch(input, init);
      trackResponseBytes(res, init);
      return res;
    }

    const onApk = isStandaloneApkHost();
    const liveOrigin = onApk ? getLiveServerOrigin() : '';

    // Clone body upfront if input is a Request so we can safely retry via proxy or direct retry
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
    const proxyPath = `/api/sb${relativePath.startsWith('/') ? relativePath : `/${relativePath}`}`;
    const proxyUrl = !onApk ? proxyPath : liveOrigin ? `${liveOrigin}${proxyPath}` : '';

    const isHtmlFallback = (res: Response) =>
      (res.headers.get('content-type') || '').toLowerCase().includes('text/html');

    const isUnusableProxyResponse = (res: Response) =>
      isHtmlFallback(res) ||
      res.status === 404 ||
      res.status === 405 ||
      res.status === 501;

    try {
      const directRes = await fetch(input, init);
      if (!shouldRetryViaProxyStatus(directRes.status)) {
        trackResponseBytes(directRes, fallbackInit);
        return directRes;
      }

      if (proxyUrl) {
        try {
          const proxyRes = await fetch(proxyUrl, fallbackInit);
          if (proxyRes.status < 500 && !isUnusableProxyResponse(proxyRes)) {
            trackResponseBytes(proxyRes, fallbackInit);
            return proxyRes;
          }
        } catch {
          // Fall through to one quick direct retry
        }
      }

      await sleepMs(260);
      const retryRes = await fetch(input, fallbackInit);
      trackResponseBytes(retryRes, fallbackInit);
      return retryRes;
    } catch (directErr) {
      if (init?.signal?.aborted) {
        throw directErr;
      }
      if (proxyUrl) {
        try {
          const proxyRes = await fetch(proxyUrl, fallbackInit);
          if (!isUnusableProxyResponse(proxyRes) && proxyRes.status < 500) {
            trackResponseBytes(proxyRes, fallbackInit);
            return proxyRes;
          }
        } catch {
          // Fall through to one direct retry
        }
      }
      await sleepMs(300);
      const retryRes = await fetch(input, fallbackInit);
      trackResponseBytes(retryRes, fallbackInit);
      return retryRes;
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
  return usernameSlugToEmail(username);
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
