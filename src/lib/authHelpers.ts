const LIVE_ORIGIN_KEY = 'mh_live_server_origin';

function readBuildPublicUrl(): string {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
    const raw = (env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
    if (raw && /^https?:\/\//i.test(raw) && !raw.includes('app.mwalimuhub.hub')) {
      return raw;
    }
  } catch {
    // Ignore non-Vite runtime
  }
  return '';
}

export function isStandaloneApkHost(): boolean {
  return typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';
}

export function saveLiveServerOrigin(origin: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (
    !trimmed ||
    !/^https:\/\//i.test(trimmed) ||
    trimmed.includes('app.mwalimuhub.hub') ||
    trimmed.includes('localhost') ||
    trimmed.includes('127.0.0.1')
  ) {
    return;
  }
  try {
    window.localStorage.setItem(LIVE_ORIGIN_KEY, trimmed);
  } catch {
    // Ignore storage write errors
  }
}

export function getLiveServerOrigin(): string {
  const fromEnv = readBuildPublicUrl();
  if (typeof window === 'undefined') return fromEnv;
  if (!isStandaloneApkHost() && window.location?.origin) {
    const cur = window.location.origin.replace(/\/+$/, '');
    if (!cur.includes('localhost') && !cur.includes('127.0.0.1')) {
      return cur;
    }
  }
  try {
    const saved = window.localStorage.getItem(LIVE_ORIGIN_KEY)?.trim().replace(/\/+$/, '') ?? '';
    if (saved && /^https?:\/\//i.test(saved) && !saved.includes('app.mwalimuhub.hub')) {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return fromEnv;
}

export function resolveServerApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window === 'undefined') return normalizedPath;
  if (!isStandaloneApkHost()) {
    return normalizedPath;
  }
  const liveOrigin = getLiveServerOrigin();
  return liveOrigin ? `${liveOrigin}${normalizedPath}` : '';
}

export function normalizeUsernameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim();
}

export function usernameSlugToEmail(username: string): string {
  return (
    normalizeUsernameInput(username)
      .toLowerCase()
      .replace(/@/g, '_at_')
      .replace(/\+/g, '_plus_') + '@mwalimuhub.app'
  );
}

/**
 * Generates ordered, deduplicated email candidates for teacher/learner/admin login.
 * Handles `@username`, uppercase variations, accidental spaces, or real email inputs.
 */
export function buildLoginEmailCandidates(rawInput: string): string[] {
  const cleaned = normalizeUsernameInput(rawInput);
  if (!cleaned) return [];

  const lower = cleaned.toLowerCase();
  const candidates: string[] = [];
  const push = (val: string) => {
    const v = val.trim().toLowerCase();
    if (v && !candidates.includes(v)) {
      candidates.push(v);
    }
  };

  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lower)) {
    push(lower);
    if (!lower.endsWith('@mwalimuhub.app')) {
      push(usernameSlugToEmail(cleaned));
    }
    return candidates;
  }

  push(usernameSlugToEmail(cleaned));

  if (/\s+/.test(cleaned)) {
    push(usernameSlugToEmail(cleaned.replace(/\s+/g, '.')));
    push(usernameSlugToEmail(cleaned.replace(/\s+/g, '_')));
    push(usernameSlugToEmail(cleaned.replace(/\s+/g, '')));
  }

  return candidates;
}

export function isInvalidCredentialsError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : '';
  const lower = msg.trim().toLowerCase();
  return (
    lower.includes('invalid login credentials') ||
    lower.includes('incorrect username or password') ||
    lower.includes('invalid_grant') ||
    lower.includes('email not confirmed')
  );
}

export function isRetryableAuthOrServerError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object') {
    const obj = err as { status?: unknown; code?: unknown; name?: unknown; message?: unknown };
    const status = typeof obj.status === 'number' ? obj.status : Number(obj.status);
    if (Number.isFinite(status) && (status >= 500 || status === 408 || status === 425 || status === 429)) {
      return true;
    }
    if (obj.name === 'AuthRetryableFetchError') {
      return true;
    }
  }
  const msg =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : '';
  const lower = msg.trim().toLowerCase();
  return (
    lower.includes('server error') ||
    lower.includes('internal server error') ||
    lower.includes('unexpected_failure') ||
    lower.includes('database error') ||
    lower.includes('bad gateway') ||
    lower.includes('gateway timeout') ||
    lower.includes('service unavailable') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('timeout') ||
    lower.includes('http 5')
  );
}
