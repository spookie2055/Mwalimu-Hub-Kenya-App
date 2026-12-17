import { formatServerError, isSessionExpiredError } from './errors';
import { notifySessionExpired } from './sessionEvents';
import { SUPABASE_ANON_KEY, SUPABASE_URL, resilientSupabaseFetch, supabase } from './supabase';

export async function callEdgeFunction<T = Record<string, unknown>>(
  fnName: 'api' | 'reset',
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
    const rawMsg = body.error || body.message || 'Request failed.';
    if (isSessionExpiredError(rawMsg)) {
      notifySessionExpired();
    }
    throw new Error(formatServerError(rawMsg));
  }

  return body as T;
}
