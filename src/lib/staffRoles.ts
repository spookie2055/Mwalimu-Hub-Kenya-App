import { formatGradeLabel, isDosOfficer, isHeadTeacher } from './teachHelpers';
import type { DocRecord, UserProfile } from '../types/app';

export type StaffRoleCategory =
  | 'subject'
  | 'class'
  | 'manager'
  | 'director'
  | 'secretary'
  | 'accountant'
  | 'security'
  | 'other';

export interface StaffRoleMeta {
  category: StaffRoleCategory;
  label?: string;
}

export const STAFF_ROLE_OPTIONS: ReadonlyArray<{
  id: StaffRoleCategory;
  label: string;
  shortLabel: string;
  teaching: boolean;
}> = [
  { id: 'subject', label: 'Subject Teacher', shortLabel: 'Subject teacher', teaching: true },
  { id: 'class', label: 'Class Teacher', shortLabel: 'Class teacher', teaching: true },
  { id: 'manager', label: 'Manager', shortLabel: 'Manager', teaching: false },
  { id: 'director', label: 'Director', shortLabel: 'Director', teaching: false },
  { id: 'secretary', label: 'Secretary', shortLabel: 'Secretary', teaching: false },
  { id: 'accountant', label: 'Accountant', shortLabel: 'Accountant', teaching: false },
  { id: 'security', label: 'Security', shortLabel: 'Security', teaching: false },
  { id: 'other', label: 'Other Staff', shortLabel: 'Other staff', teaching: false },
];

export function isNonTeachingCategory(category: StaffRoleCategory): boolean {
  return category !== 'subject' && category !== 'class';
}

export function getStaffRolesMap(
  staffContactsDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>
): Record<string, StaffRoleMeta> {
  const main =
    staffContactsDocs.find((d) => d.path === 'staff_contacts/main') ?? staffContactsDocs[0];
  const rawRoles = main?.body?.roles;
  if (!rawRoles || typeof rawRoles !== 'object' || Array.isArray(rawRoles)) {
    return {};
  }
  const out: Record<string, StaffRoleMeta> = {};
  for (const [uid, val] of Object.entries(rawRoles as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const cat = String(rec.category ?? 'subject') as StaffRoleCategory;
    const valid = STAFF_ROLE_OPTIONS.some((o) => o.id === cat) ? cat : 'subject';
    out[uid] = {
      category: valid,
      label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : undefined,
    };
  }
  return out;
}

export function resolveStaffCategoryAndLabel(
  user: UserProfile | null | undefined,
  rolesMap: Record<string, StaffRoleMeta>
): { category: StaffRoleCategory; label: string; shortLabel: string; isTeaching: boolean } {
  if (!user) {
    return { category: 'subject', label: 'Staff', shortLabel: 'Staff', isTeaching: true };
  }
  if (user.role === 'admin') {
    const label = user.school_id ? 'Head Teacher' : 'Platform Admin';
    return { category: 'director', label, shortLabel: label, isTeaching: true };
  }
  if (user.role === 'student') {
    return { category: 'other', label: 'Learner', shortLabel: 'Learner', isTeaching: false };
  }

  const stored = rolesMap[user.id] ?? rolesMap[user.username];
  if (user.trole === 'class') {
    return {
      category: 'class',
      label: user.cgrade ? `Class Teacher · ${formatGradeLabel(user.cgrade)}` : 'Class Teacher',
      shortLabel: 'Class Teacher',
      isTeaching: true,
    };
  }

  if (stored && isNonTeachingCategory(stored.category)) {
    const opt = STAFF_ROLE_OPTIONS.find((o) => o.id === stored.category);
    const title = stored.label || opt?.label || 'Other Staff';
    return {
      category: stored.category,
      label: title,
      shortLabel: title,
      isTeaching: false,
    };
  }

  return {
    category: 'subject',
    label: 'Subject Teacher',
    shortLabel: 'Subject Teacher',
    isTeaching: true,
  };
}

export interface IdCardAccessPolicy {
  allowDos: boolean;
  allowClassTeachers: boolean;
  allowedUserIds: string[];
}

export function parseIdCardAccessPolicy(
  schoolSettingsBody?: Record<string, unknown> | null
): IdCardAccessPolicy {
  const raw =
    schoolSettingsBody?.idCardAccess &&
    typeof schoolSettingsBody.idCardAccess === 'object' &&
    !Array.isArray(schoolSettingsBody.idCardAccess)
      ? (schoolSettingsBody.idCardAccess as Record<string, unknown>)
      : {};

  return {
    allowDos: Boolean(raw.allowDos),
    allowClassTeachers: Boolean(raw.allowClassTeachers),
    allowedUserIds: Array.isArray(raw.allowedUserIds)
      ? raw.allowedUserIds.map(String).filter(Boolean)
      : [],
  };
}

/**
 * Only the Head Teacher can view/generate Learner ID cards by default,
 * plus any staff/roles explicitly granted access by the Head Teacher.
 */
export function canViewLearnerIdCards(
  profile: UserProfile | null,
  schoolSettingsBody?: Record<string, unknown> | null
): boolean {
  if (!profile) return false;
  if (isHeadTeacher(profile)) return true;

  const policy = parseIdCardAccessPolicy(schoolSettingsBody);
  if (policy.allowDos && isDosOfficer(profile, schoolSettingsBody)) {
    return true;
  }
  if (
    policy.allowClassTeachers &&
    profile.role === 'teacher' &&
    profile.trole === 'class'
  ) {
    return true;
  }
  if (
    policy.allowedUserIds.includes(profile.id) ||
    policy.allowedUserIds.includes(profile.username)
  ) {
    return true;
  }
  return false;
}
