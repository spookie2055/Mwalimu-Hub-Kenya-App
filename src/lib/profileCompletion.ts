import { cleanEmailValue, getStaffContactField } from './addressBook';
import type { DocRecord, UserProfile } from '../types/app';

const COMPLETION_CACHE_PREFIX = 'mh_profile_completed_';
const COMPLETION_DEFERRED_PREFIX = 'mh_profile_deferred_';
const COMPLETION_PCT_PREFIX = 'mh_profile_pct_';

export interface ProfileCompletionDraft {
  fullName?: string;
  phone: string;
  email: string;
  county: string;
  roleDetail: string; // Class/Grade or Subject/Staff role details
  guardianName: string;
  guardianPhone: string;
  tsc?: string;
  photo?: string;
  bio?: string;
  kemisCode: string;
  upiOrTsc: string;
  completed?: boolean;
  deferred?: boolean;
  pct?: number;
  completedAt?: number | null;
  updatedAt?: number;
}

export interface ProfileCompletionStatus {
  isStudent: boolean;
  pct: number;
  completed: boolean;
  remainingSections: string[];
  checks: Array<{ id: string; label: string; done: boolean }>;
}

export function isProfileCompletionDone(userId: string): boolean {
  if (!userId || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${COMPLETION_CACHE_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function setProfileCompletionCache(userId: string, done: boolean): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    if (done) {
      window.localStorage.setItem(`${COMPLETION_CACHE_PREFIX}${userId}`, '1');
    } else {
      window.localStorage.removeItem(`${COMPLETION_CACHE_PREFIX}${userId}`);
    }
  } catch {
    // Ignore
  }
}

export function isProfileCompletionDeferred(userId: string): boolean {
  if (!userId || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${COMPLETION_DEFERRED_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function setProfileCompletionDeferred(userId: string, deferred: boolean): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    if (deferred) {
      window.localStorage.setItem(`${COMPLETION_DEFERRED_PREFIX}${userId}`, '1');
    } else {
      window.localStorage.removeItem(`${COMPLETION_DEFERRED_PREFIX}${userId}`);
    }
  } catch {
    // Ignore
  }
}

export function setCachedProfilePct(userId: string, pct: number): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${COMPLETION_PCT_PREFIX}${userId}`, String(Math.max(0, Math.min(100, Math.round(pct)))));
  } catch {
    // Ignore
  }
}

export function getCachedProfilePct(userId: string): number | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${COMPLETION_PCT_PREFIX}${userId}`);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
  } catch {
    return null;
  }
}

export function isProfileOnboardingDismissed(userId: string): boolean {
  return isProfileCompletionDone(userId) || isProfileCompletionDeferred(userId);
}

export function clearProfileOnboardingFlags(userId: string): void {
  setProfileCompletionCache(userId, false);
  setProfileCompletionDeferred(userId, false);
}

export function getStaffContactPhone(
  staffContactsDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  userId?: string
): string {
  if (!userId) return '';
  const main =
    staffContactsDocs.find((d) => d.path === 'staff_contacts/main') ?? staffContactsDocs[0];
  const phones =
    main?.body?.phones && typeof main.body.phones === 'object'
      ? (main.body.phones as Record<string, unknown>)
      : {};
  const val = phones[userId];
  return typeof val === 'string' ? val.trim() : '';
}

export function getProfileMeta(userMeta?: Record<string, unknown> | null): Record<string, unknown> {
  if (!userMeta || typeof userMeta !== 'object') return {};
  const mh = userMeta.mh_profile;
  return mh && typeof mh === 'object' && !Array.isArray(mh)
    ? (mh as Record<string, unknown>)
    : {};
}

export function computeProfileCompletion(params: {
  profile: UserProfile | null | undefined;
  completionDoc?: DocRecord<Record<string, unknown>> | null;
  learnerDoc?: DocRecord<Record<string, unknown>> | null;
  settingsDoc?: DocRecord<Record<string, unknown>> | null;
  staffContactsDocs?: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  userMeta?: Record<string, unknown> | null;
}): ProfileCompletionStatus {
  const {
    profile,
    completionDoc,
    learnerDoc,
    settingsDoc,
    staffContactsDocs = [],
    userMeta = null,
  } = params;

  if (!profile) {
    return {
      isStudent: false,
      pct: 0,
      completed: false,
      remainingSections: [],
      checks: [],
    };
  }

  const isStudent = profile.role === 'student';
  const b = (completionDoc?.body ?? {}) as Partial<ProfileCompletionDraft>;
  const meta = userMeta && typeof userMeta === 'object' ? userMeta : {};
  const mh = getProfileMeta(userMeta);
  const rawProfile = profile as unknown as Record<string, unknown>;
  const lb = (learnerDoc?.body ?? {}) as Record<string, unknown>;
  const sb = (settingsDoc?.body?.school ?? {}) as Record<string, unknown>;

  const rawRecoveryEmail =
    typeof rawProfile.recovery_email === 'string'
      ? rawProfile.recovery_email
      : typeof meta.recovery_email === 'string'
      ? meta.recovery_email
      : typeof rawProfile.email === 'string' &&
        !rawProfile.email.endsWith('@mwalimuhub.app')
      ? rawProfile.email
      : '';

  const staffPhone =
    getStaffContactPhone(staffContactsDocs, profile.id) ||
    getStaffContactField(staffContactsDocs, 'phones', profile.id, profile.username);
  const staffEmail = getStaffContactField(staffContactsDocs, 'emails', profile.id, profile.username);
  const staffCounty = getStaffContactField(staffContactsDocs, 'counties', profile.id, profile.username);

  const phone = String(mh.phone || b.phone || meta.phone || staffPhone || lb.phone || '').trim();
  const email = cleanEmailValue(mh.email || b.email || staffEmail || rawRecoveryEmail || lb.email);
  const county = String(mh.county || b.county || staffCounty || lb.county || sb.county || '').trim();

  if (isStudent) {
    const roleDetail = String(mh.roleDetail || b.roleDetail || profile.cgrade || lb.grade || '').trim();
    const guardianName = String(mh.guardianName || b.guardianName || lb.guardian || '').trim();
    const kemisCode = String(
      mh.kemisCode || b.kemisCode || settingsDoc?.body?.kemisCode || sb.kemisCode || ''
    ).trim();
    const upi = String(mh.upiOrTsc || b.upiOrTsc || lb.upi || '').trim();

    // 6 individual required learner fields
    const checks = [
      { id: 'phone', label: 'Phone number', done: Boolean(phone) },
      { id: 'county', label: 'County / Home town', done: Boolean(county) },
      { id: 'roleDetail', label: 'Grade / Class', done: Boolean(roleDetail) },
      { id: 'guardianName', label: 'Parent / Guardian', done: Boolean(guardianName) },
      { id: 'kemisCode', label: 'School KEMIS code', done: Boolean(kemisCode) },
      { id: 'upi', label: 'Learner UPI / Birth cert', done: Boolean(upi) },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const pct = Math.round((doneCount / checks.length) * 100);
    return {
      isStudent: true,
      pct,
      completed: doneCount === checks.length,
      remainingSections: checks.filter((c) => !c.done).map((c) => c.label),
      checks,
    };
  }

  // Teachers & non-teaching staff: 5 individual required parts (20% each).
  // TSC number is optional (for non-TSC staff) and auto-syncs to Schemes & Lesson Plans when provided.
  const fullName = String(mh.fullName || b.fullName || meta.name || profile.name || '').trim();
  const hasPhoto = Boolean(
    String(b.photo || profile.photo || mh.photoUrl || '').trim() || mh.hasPhoto === true
  );
  const roleDetail = String(
    mh.roleDetail ||
      b.roleDetail ||
      profile.cgrade ||
      (profile.role === 'admin'
        ? profile.school_id
          ? 'Head Teacher'
          : 'Platform Admin'
        : 'Teaching & Staff')
  ).trim();

  const checks = [
    { id: 'fullName', label: 'Full name', done: Boolean(fullName) },
    { id: 'phone', label: 'Phone number', done: Boolean(phone) },
    { id: 'email', label: 'Email address', done: Boolean(email) },
    { id: 'roleDetail', label: 'Role / Teaching focus', done: Boolean(roleDetail) },
    { id: 'photo', label: 'Profile photo', done: hasPhoto },
  ];
  const doneCount = checks.filter((c) => c.done).length;
  const pct = Math.round((doneCount / checks.length) * 100);

  return {
    isStudent: false,
    pct,
    completed: doneCount === checks.length,
    remainingSections: checks.filter((c) => !c.done).map((c) => c.label),
    checks,
  };
}
