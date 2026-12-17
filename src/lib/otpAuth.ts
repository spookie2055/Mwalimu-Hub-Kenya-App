import { SUPABASE_ANON_KEY, supabase } from './supabase';

export type OtpResetScope = 'self_forgot' | 'self_authenticated' | 'staff_reset';

export interface SendOtpResponse {
  ok: true;
  challengeId: string;
  maskedEmail: string;
  username: string;
  expiresInSeconds: number;
}

export interface VerifyOtpResetResponse {
  ok: true;
  username: string;
  message: string;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (SUPABASE_ANON_KEY) {
    headers['x-supabase-apikey'] = SUPABASE_ANON_KEY;
  }
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public / unauthenticated call
  }
  return headers;
}

export async function sendPasswordResetOtp(params: {
  scope: OtpResetScope;
  identifier?: string;
  targetUserId?: string;
  deliveryTarget?: 'admin' | 'staff';
}): Promise<SendOtpResponse> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/auth/otp/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SendOtpResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok || !data.challengeId) {
    throw new Error(data.error || 'Could not send OTP verification code.');
  }
  return data as SendOtpResponse;
}

export async function verifyOtpAndResetPassword(params: {
  challengeId: string;
  otp: string;
  newPassword: string;
}): Promise<VerifyOtpResetResponse> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/auth/otp/verify-reset', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<VerifyOtpResetResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not verify OTP and reset password.');
  }
  return data as VerifyOtpResetResponse;
}

export type ForgotDetectResponse =
  | {
      ok: true;
      flow: 'otp';
      challengeId: string;
      maskedEmail: string;
      username: string;
      name?: string;
      expiresInSeconds: number;
    }
  | {
      ok: true;
      flow: 'contact_head';
      username: string;
      name?: string;
      roleLabel: string;
      message: string;
    };

export async function detectAndSendForgotPasswordOtp(
  identifier: string
): Promise<ForgotDetectResponse> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/auth/otp/forgot-detect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ identifier }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ForgotDetectResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok || !data.flow) {
    throw new Error(data.error || 'Could not verify username for password reset.');
  }
  return data as ForgotDetectResponse;
}

