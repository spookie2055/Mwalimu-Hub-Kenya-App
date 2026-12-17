export function isForbiddenError(err: unknown): boolean {
  const msg = extractRawMessage(err);
  return msg.trim().toLowerCase().startsWith('forbidden:');
}

export function isNetworkError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const maybe = err as { status?: unknown; name?: unknown };
    if (typeof maybe.status === 'number' && maybe.status >= 400) {
      return false;
    }
    if (maybe.name === 'AuthApiError') {
      return false;
    }
    if (maybe.name === 'AuthRetryableFetchError' && maybe.status === 0) {
      return true;
    }
  }

  const msg = extractRawMessage(err).toLowerCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_connection') ||
    msg.includes('err_name_not_resolved') ||
    msg.includes('network error')
  ) {
    return true;
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    !msg.includes('invalid login credentials')
  ) {
    return true;
  }

  return false;
}

export function extractErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object') {
    const maybe = err as { code?: unknown; status?: unknown };
    if (typeof maybe.code === 'string' && maybe.code.trim()) {
      return maybe.code.trim();
    }
    if (typeof maybe.status === 'number' && maybe.status > 0) {
      return `HTTP ${maybe.status}`;
    }
  }
  return null;
}

export function extractRawMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const maybe = err as { message?: unknown; error?: unknown; error_description?: unknown };
    if (typeof maybe.message === 'string') return maybe.message;
    if (typeof maybe.error_description === 'string') return maybe.error_description;
    if (typeof maybe.error === 'string') return maybe.error;
  }
  return 'Something went wrong. Please try again.';
}

export function isSessionExpiredError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const maybe = err as { status?: unknown; code?: unknown };
    if (maybe.status === 401 || maybe.code === 'PGRST301') {
      return true;
    }
  }
  const lower = extractRawMessage(err).trim().toLowerCase();
  return (
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('session has expired') ||
    lower.includes('session_not_found') ||
    lower.includes('refresh_token_not_found') ||
    lower.includes('invalid refresh token') ||
    lower.includes('auth session missing')
  );
}

export function formatServerError(err: unknown): string {
  const raw = extractRawMessage(err).trim();
  const code = extractErrorCode(err);
  const codeSuffix = code ? ` (code: ${code})` : '';
  const lower = raw.toLowerCase();

  if (isSessionExpiredError(err)) {
    return `Your session has expired. Please sign in again.${codeSuffix}`;
  }

  if (lower.startsWith('forbidden:')) {
    const detail = raw.slice('forbidden:'.length).trim();
    if (!detail) {
      return `You do not have permission to do this.${codeSuffix}`;
    }
    const detailLower = detail.toLowerCase();
    if (detailLower.includes('read') || detailLower.includes('view')) {
      return `You are not allowed to view this record.${codeSuffix}`;
    }
    if (detailLower.includes('write') || detailLower.includes('update') || detailLower.includes('edit')) {
      return `You do not have permission to save changes here.${codeSuffix}`;
    }
    if (detailLower.includes('admin') || detailLower.includes('head')) {
      return `Only a school administrator can perform this action.${codeSuffix}`;
    }
    if (detailLower.includes('grade') || detailLower.includes('class') || detailLower.includes('subject')) {
      return `Access restricted: you are not assigned to this ${detailLower.includes('grade') ? 'grade' : 'subject'}.${codeSuffix}`;
    }
    return `You do not have permission: ${detail}.${codeSuffix}`;
  }

  if (isNetworkError(err)) {
    return `You appear to be offline. Check your connection and try again.${codeSuffix}`;
  }

  if (lower.includes('invalid login credentials')) {
    return 'Incorrect username or password.';
  }

  if (
    lower === 'server error' ||
    lower === 'internal server error' ||
    lower.includes('unexpected_failure') ||
    lower.includes('database error querying schema') ||
    (code && /^HTTP 5\d\d$/.test(code))
  ) {
    return 'The sign-in service is momentarily busy. Please wait a second and try again.';
  }

  const base = raw || 'Something went wrong. Please try again.';
  return code && !base.includes(code) ? `${base}${codeSuffix}` : base;
}
