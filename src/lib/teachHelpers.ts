import { parseGradeNumber } from './cbc';
import type { UserProfile } from '../types/app';

export function normalizeGradeKey(grade: string | number | null | undefined): string {
  if (grade === null || grade === undefined) return '';
  const text = String(grade).trim();
  if (!text) return '';
  const num = parseGradeNumber(text);
  return num !== null ? `grade:${num}` : text.toLowerCase();
}

export function gradesMatch(
  a: string | number | null | undefined,
  b: string | number | null | undefined
): boolean {
  const na = normalizeGradeKey(a);
  const nb = normalizeGradeKey(b);
  return Boolean(na && nb && na === nb);
}

export function formatGradeLabel(grade: unknown): string {
  if (grade === null || grade === undefined) return '';
  const trimmed = String(grade).trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return `Grade ${trimmed}`;
  }
  return trimmed;
}

export function sortGrades(grades: ReadonlyArray<unknown>): string[] {
  return [...grades]
    .map((g) => (g === null || g === undefined ? '' : String(g).trim()))
    .filter(Boolean)
    .sort((a, b) => {
      const na = parseGradeNumber(a);
      const nb = parseGradeNumber(b);
      if (na !== null && nb !== null && na !== nb) return na - nb;
      if (na !== null && nb === null) return -1;
      if (na === null && nb !== null) return 1;
      return a.localeCompare(b, undefined, { numeric: true });
    });
}

export function isHeadTeacher(profile: UserProfile | null): boolean {
  if (!profile) return false;
  const role = String(profile.role ?? '').trim().toLowerCase();
  return (
    role === 'admin' ||
    role === 'head' ||
    role === 'headteacher' ||
    role === 'head_teacher' ||
    role === 'school_admin' ||
    role === 'super_admin'
  );
}

/**
 * School calendar editing is strictly limited to the Head Teacher of the school and Admins.
 * Regular teachers and learners have read-only access.
 */
export function canEditSchoolCalendar(
  profile: UserProfile | null,
  isPlatformAdmin = false
): boolean {
  if (isPlatformAdmin) return true;
  return isHeadTeacher(profile);
}

export function getPrimaryDosId(
  schoolSettingsBody?: Record<string, unknown> | null
): string | null {
  if (!schoolSettingsBody || typeof schoolSettingsBody !== 'object') return null;
  if (typeof schoolSettingsBody.dos === 'string' && schoolSettingsBody.dos.trim()) {
    return schoolSettingsBody.dos.trim();
  }
  if (Array.isArray(schoolSettingsBody.dosIds)) {
    for (const val of schoolSettingsBody.dosIds) {
      const clean = String(val ?? '').trim();
      if (clean) return clean;
    }
  }
  return null;
}

export function isPlatformAdminProfile(profile: UserProfile | null): boolean {
  return Boolean(profile && profile.role === 'admin' && !profile.school_id);
}

export function hasAssignedDos(
  schoolSettingsBody?: Record<string, unknown> | null
): boolean {
  return Boolean(getPrimaryDosId(schoolSettingsBody));
}

export function isDosOfficer(
  profile: UserProfile | null,
  schoolSettingsBody?: Record<string, unknown> | null
): boolean {
  if (!profile) return false;
  const troleRaw = String(profile.trole ?? '').trim().toLowerCase();
  if (troleRaw === 'dos') return true;
  const raw = profile as unknown as Record<string, unknown>;
  if (raw.dos === true || raw.is_dos === true) return true;
  if (schoolSettingsBody && typeof schoolSettingsBody === 'object') {
    const ids = [profile.id, profile.username].filter(Boolean).map(String);
    const primaryDos = getPrimaryDosId(schoolSettingsBody);
    if (primaryDos && ids.includes(primaryDos)) {
      return true;
    }
  }
  return false;
}

/**
 * DOS controls academic approvals, exam publishing, schemes, and learner content access.
 * Falls back to Head Teacher (admin) only when no DOS has been appointed yet.
 * Platform Admin always has override powers throughout the system for support fixes.
 */
export function canControlAcademic(
  profile: UserProfile | null,
  schoolSettingsBody?: Record<string, unknown> | null,
  isPlatformAdmin?: boolean
): boolean {
  if (!profile) return false;
  if (isPlatformAdmin ?? isPlatformAdminProfile(profile)) return true;
  if (isDosOfficer(profile, schoolSettingsBody)) return true;
  if (profile.role === 'admin' && !hasAssignedDos(schoolSettingsBody)) return true;
  return false;
}

/**
 * Only the school's single appointed Director of Studies (DOS) creates and edits timetables.
 * Falls back to the school's Head Teacher only when no DOS has been appointed yet.
 * Platform Admin always has override powers throughout the system for support fixes.
 */
export function canManageTimetable(
  profile: UserProfile | null,
  schoolSettingsBody?: Record<string, unknown> | null,
  isPlatformAdmin?: boolean
): boolean {
  if (!profile) return false;
  if (isPlatformAdmin ?? isPlatformAdminProfile(profile)) return true;
  if (isDosOfficer(profile, schoolSettingsBody)) return true;
  if (isHeadTeacher(profile) && profile.school_id && !hasAssignedDos(schoolSettingsBody)) {
    return true;
  }
  return false;
}

export function isDosOrHeadTeacher(
  profile: UserProfile | null,
  schoolSettingsBody?: Record<string, unknown> | null
): boolean {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  return isDosOfficer(profile, schoolSettingsBody);
}

export function isLearnerArchived(
  body: Record<string, unknown> | null | undefined
): boolean {
  if (!body) return false;
  const raw = body.arch ?? body.archived;
  return raw === true || String(raw).toLowerCase() === 'true';
}

export function getLearnerIdFromPath(
  path: string,
  body?: Record<string, unknown> | null
): string {
  if (path.startsWith('learners/')) {
    return path.replace('learners/', '');
  }
  return String(body?.id ?? body?.learner_id ?? getDocIdFromPath(path));
}

export function isClassTeacherForGrade(
  profile: UserProfile | null,
  grade: string | number | null | undefined
): boolean {
  if (!profile || profile.role !== 'teacher' || profile.trole !== 'class') {
    return false;
  }
  return gradesMatch(profile.cgrade, grade);
}

export function getAssignEntries(
  profile: Pick<UserProfile, 'assign'> | null | undefined
): Array<{ grade: string; subjects: string[] }> {
  let rawAssign: unknown = profile?.assign;
  if (typeof rawAssign === 'string') {
    try {
      rawAssign = JSON.parse(rawAssign);
    } catch {
      return [];
    }
  }
  if (!rawAssign || typeof rawAssign !== 'object' || Array.isArray(rawAssign)) return [];

  const entries = Object.entries(rawAssign as Record<string, unknown>).map(([grade, subjects]) => ({
    grade: String(grade).trim(),
    subjects: Array.isArray(subjects)
      ? subjects.map(String)
      : typeof subjects === 'string' && subjects.trim()
      ? subjects.split(',').map((s) => s.trim()).filter(Boolean)
      : [],
  }));
  const sortedGrades = sortGrades(entries.map((e) => e.grade));
  return sortedGrades
    .map((g) => entries.find((e) => e.grade === g)!)
    .filter(Boolean);
}

export function getDocIdFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join('/') : path;
}
