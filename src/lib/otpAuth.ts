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

export interface EmailOtpEligibilityProfile {
  id?: string | null;
  username?: string | null;
  school_id?: string | null;
  role?: string | null;
  trole?: string | null;
  dos?: boolean | null;
  is_dos?: boolean | null;
  position?: string | null;
  title?: string | null;
  staff_role?: string | null;
}

export interface EmailOtpEligibilityContext {
  schoolSettingsBody?: Record<string, unknown> | null;
  staffContactsRoles?: Record<string, { category?: unknown; label?: unknown }> | null;
}

const PRIVILEGED_EXACT_ROLES = new Set([
  'admin',
  'super_admin',
  'school_admin',
  'platform_admin',
  'head',
  'headteacher',
  'head_teacher',
  'principal',
  'deputy',
  'deputy_head',
  'deputy_principal',
  'dos',
  'director',
  'director_of_studies',
  'manager',
  'school_manager',
  'administrator',
  'proprietor',
  'chairperson',
]);

const PRIVILEGED_LABEL_RE =
  /\b(head\s*teacher|headteacher|head\s*of\s*school|principal|deputy(?:\s+head|\s+principal)?|dos|director(?:\s+of\s+studies)?|manager|school\s+admin|platform\s+admin|super\s+admin|administrator|proprietor|chairperson)\b/i;

export function getEmailOtpRoleLabel(
  profile: EmailOtpEligibilityProfile | null | undefined,
  context: EmailOtpEligibilityContext = {}
): string | null {
  if (!profile) return null;

  const role = String(profile.role ?? '').trim().toLowerCase();
  // Learners can never self-reset via Email OTP.
  if (role === 'student' || role === 'learner' || role === 'parent') {
    return null;
  }

  if (role === 'admin' || role === 'super_admin' || role === 'platform_admin') {
    return profile.school_id ? 'Head Teacher' : 'Platform Admin';
  }
  if (role === 'school_admin' || role === 'head' || role === 'headteacher' || role === 'head_teacher') {
    return 'Head Teacher';
  }
  if (PRIVILEGED_EXACT_ROLES.has(role)) {
    return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  const trole = String(profile.trole ?? '').trim().toLowerCase();
  if (trole === 'head' || trole === 'headteacher' || trole === 'head_teacher') {
    return 'Head Teacher';
  }
  if (trole === 'dos' || profile.dos === true || profile.is_dos === true) {
    return 'DOS';
  }
  if (PRIVILEGED_EXACT_ROLES.has(trole)) {
    return trole.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // Check DOS assignment in school/settings
  const settings = context.schoolSettingsBody;
  if (settings && typeof settings === 'object') {
    const ids = [profile.id, profile.username].filter(Boolean).map((v) => String(v).trim().toLowerCase());
    const dosSingle = typeof settings.dos === 'string' ? settings.dos.trim().toLowerCase() : '';
    const dosIds = Array.isArray(settings.dosIds)
      ? settings.dosIds.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
      : [];
    if ((dosSingle && ids.includes(dosSingle)) || ids.some((id) => dosIds.includes(id))) {
      return 'DOS';
    }
  }

  // Check explicit leadership titles stored on the profile
  for (const field of [profile.position, profile.title, profile.staff_role]) {
    const val = String(field ?? '').trim();
    if (val && PRIVILEGED_LABEL_RE.test(val)) {
      return val;
    }
  }

  // Check staff_contacts/main roles map for Manager, Director, or custom leadership labels
  const rolesMap = context.staffContactsRoles;
  if (rolesMap && typeof rolesMap === 'object') {
    const candidateKeys = [profile.id, profile.username].filter(Boolean).map(String);
    for (const key of candidateKeys) {
      const entry = rolesMap[key];
      if (!entry || typeof entry !== 'object') continue;
      const category = String(entry.category ?? '').trim().toLowerCase();
      const label = String(entry.label ?? '').trim();
      if (category === 'manager') return label || 'Manager';
      if (category === 'director') return label || 'Director';
      if (PRIVILEGED_EXACT_ROLES.has(category)) {
        return label || category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      }
      if (label && PRIVILEGED_LABEL_RE.test(label)) {
        return label;
      }
    }
  }

  return null;
}

export function isEligibleForEmailOtpReset(
  profile: EmailOtpEligibilityProfile | null | undefined,
  context: EmailOtpEligibilityContext = {}
): boolean {
  return Boolean(getEmailOtpRoleLabel(profile, context));
}

export const EMAIL_OTP_ELIGIBLE_SUMMARY =
  'Email OTP password reset is available for Head Teachers, DOS, Platform Admins, and leadership roles (Manager, Director, Principal, Deputy Head).';
export const EMAIL_OTP_BLOCKED_MESSAGE =
  'Learners, teachers, and regular staff must request a password reset through their Head Teacher account.';
