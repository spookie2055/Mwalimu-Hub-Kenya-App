import { lookupErrorCode } from './errorDictionary';

export function isForbiddenError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const code = String((err as { code?: unknown }).code ?? '').trim().toUpperCase();
    if (code === 'PT403' || code === '42501') return true;
  }
  const msg = extractRawMessage(err);
  return msg.trim().toLowerCase().startsWith('forbidden:') || msg.toUpperCase().includes('PT403');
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
  const dictEntry = lookupErrorCode(code);

  if (isSessionExpiredError(err)) {
    return `Your session has expired. Please sign in again.${codeSuffix}`;
  }

  if (lower.startsWith('forbidden:') || (code && (code.toUpperCase() === 'PT403' || code === '42501'))) {
    const detail = lower.startsWith('forbidden:') ? raw.slice('forbidden:'.length).trim() : raw;
    if (!detail) {
      return `You do not have permission to do this.${codeSuffix}`;
    }
    const detailLower = detail.toLowerCase();
    if (detailLower.includes('learner') || detailLower.includes('student') || detailLower.includes('class') || detailLower.includes('grade')) {
      return `Permission denied while updating this learner record. Ask the Head Teacher to confirm you are assigned as this class's teacher and that class-teacher edits are enabled for this grade.${codeSuffix}`;
    }
    if (detailLower.includes('read') || detailLower.includes('view')) {
      return `You are not allowed to view this record.${codeSuffix}`;
    }
    if (detailLower.includes('write') || detailLower.includes('update') || detailLower.includes('edit')) {
      return `You do not have permission to save changes here.${codeSuffix}`;
    }
    if (detailLower.includes('admin') || detailLower.includes('head')) {
      return `Only a school administrator can perform this action.${codeSuffix}`;
    }
    if (detailLower.includes('subject')) {
      return `Access restricted: you are not assigned to this subject.${codeSuffix}`;
    }
    if (code && code.toUpperCase() === 'PT403') {
      return `Access denied by school policy (PT403). Admins can look up PT403 in System Audit -> Error Code Dictionary.${codeSuffix}`;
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
    code === 'HTTP 501' ||
    lower.includes('not yet migrated') ||
    lower.includes('backend_origin')
  ) {
    return 'This optional server feature is not available on this host. Please try again.';
  }

  if (
    lower === 'server error' ||
    lower === 'internal server error' ||
    lower.includes('unexpected_failure') ||
    lower.includes('database error querying schema') ||
    (code && /^HTTP 5\d\d$/.test(code))
  ) {
    return 'Unable to reach the service right now. Please try again in a moment.';
  }

  const base = raw || dictEntry?.meaning || 'Something went wrong. Please try again.';
  return code && !base.includes(code) ? `${base}${codeSuffix}` : base;
}
