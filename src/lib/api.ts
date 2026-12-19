import { formatServerError, isSessionExpiredError } from './errors';
import { notifySessionExpired } from './sessionEvents';
import { SUPABASE_ANON_KEY, SUPABASE_URL, resilientSupabaseFetch, supabase } from './supabase';

export async function callEdgeFunction<T = Record<string, unknown>>(
  fnName: 'api' | 'reset' | 'recover',
  payload: Record<string, unknown>
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    notifySessionExpired();
    throw new Error('Your session has expired. Please sign in again.');
  }

  const response = await resilientSupabaseFetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // Empty body
  }

  if (response.status === 401) {
    notifySessionExpired();
    throw new Error('Your session has expired. Please sign in again.');
  }

  if (!response.ok || body.error) {
    const rawMsg =
      fnName === 'recover' && typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : body.error || body.message || 'Request failed.';
    if (isSessionExpiredError(rawMsg)) {
      notifySessionExpired();
    }
    throw new Error(fnName === 'recover' && typeof rawMsg === 'string' ? rawMsg : formatServerError(rawMsg));
  }

  return body as T;
}

export interface RecoveryEmailStatusResponse {
  set: boolean;
  email?: string | null;
  masked?: string | null;
  message?: string;
}

export async function callRecoverStatus(): Promise<RecoveryEmailStatusResponse> {
  return callEdgeFunction<RecoveryEmailStatusResponse>('recover', {
    action: 'recovery_email_status',
  });
}

export async function callRecoverSave(
  email: string,
  currentPassword: string
): Promise<{ ok?: boolean; set?: boolean; email?: string | null; masked?: string | null; message?: string }> {
  return callEdgeFunction('recover', {
    action: 'recovery_email_save',
    email: email.trim(),
    current_password: currentPassword,
  });
}

export function maskEmail(raw: string | null | undefined): string {
  const email = (raw ?? '').trim();
  if (!email) return '';
  if (email.includes('***')) return email;
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return email;
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (!domain) return email;
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}
