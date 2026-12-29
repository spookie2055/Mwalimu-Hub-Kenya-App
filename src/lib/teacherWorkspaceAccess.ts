import type { UserProfile } from '../types/app';
import {
  formatGradeLabel,
  getAssignEntries,
  gradesMatch,
  normalizeGradeKey,
  sortGrades,
} from './teachHelpers';

export interface ClassTeacherAssignmentRecord {
  id: string;
  school_id: string;
  teacher_id: string;
  grade: string;
  grade_norm: string;
  is_active: boolean;
  assigned_by: string | null;
  assigned_at: string;
  revoked_at: string | null;
  notes: string;
}

export type WorkspaceRoleTier =
  | 'headteacher'
  | 'deputy'
  | 'class_teacher'
  | 'subject_teacher'
  | 'platform_admin'
  | 'student';

export interface WorkspaceAccessContext {
  roleTier: WorkspaceRoleTier;
  isAuthorisedStaff: boolean;
  isHeadTeacher: boolean;
  isPlatformAdmin: boolean;
  isDeputyDelegated: boolean;
  delegatedScopes: string[];
  /** Automatically activated when assigned trole==='class' + cgrade or active assignment row */
  hasClassTeacherCapabilities: boolean;
  /** Grades where the teacher holds full class-teacher capabilities */
  classTeacherGrades: string[];
  /** Grades where the teacher has subject-level assignment */
  subjectGrades: string[];
  /** All grades visible to this teacher in the Workspace switcher */
  accessibleGrades: string[];
  /** Strictly isolated: false for platform admins, ordinary teachers, and learners */
  canAccessConfidentialGnc: boolean;
  canManageClassAssignments: boolean;
  canEditFridayRotation: boolean;
  canAccessPrivateTeacherLibrary: boolean;
}

/**
 * Checks whether a user belongs strictly to the specified school tenant.
 * Platform admins (school_id == null) are intentionally separated so they
 * cannot silently inspect confidential school counselling notes.
 */
export function isTenantMember(
  profile: UserProfile | null | undefined,
  schoolId: string | null | undefined
): boolean {
  if (!profile || !schoolId) return false;
  const userSchool = String(profile.school_id ?? '').trim();
  return Boolean(userSchool && userSchool === schoolId.trim());
}

/**
 * Reads Deputy Headteacher delegation settings from school/settings doc body.
 */
export function getDeputyDelegation(
  profile: UserProfile | null | undefined,
  settingsBody: Record<string, unknown> | null | undefined
): { isDelegated: boolean; scopes: string[] } {
  if (!profile || profile.role !== 'teacher') {
    return { isDelegated: false, scopes: [] };
  }
  const raw =
    settingsBody?.workspaceDelegation && typeof settingsBody.workspaceDelegation === 'object'
      ? (settingsBody.workspaceDelegation as Record<string, unknown>)
      : null;
  if (!raw) return { isDelegated: false, scopes: [] };

  const deputyIds = Array.isArray(raw.deputyUserIds)
    ? raw.deputyUserIds.map((v) => String(v ?? '').trim()).filter(Boolean)
    : [];
  const isDelegated = deputyIds.includes(profile.id);
  if (!isDelegated) return { isDelegated: false, scopes: [] };

  const scopes = Array.isArray(raw.scopes)
    ? raw.scopes.map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean)
    : [];
  return { isDelegated: true, scopes };
}

/**
 * STRICT CONFIDENTIALITY GUARD:
 * Confidential learner counselling records are NEVER automatically accessible to:
 * - learners/students
 * - platform admins without school membership
 * - ordinary subject or class teachers unless explicitly designated
 */
export function canAccessConfidentialGnc(
  profile: UserProfile | null | undefined,
  schoolId: string | null | undefined,
  settingsBody?: Record<string, unknown> | null,
  staffRolesMap?: Record<string, { category?: string; label?: string }>
): boolean {
  if (!profile || profile.role === 'student') return false;

  // Platform admin (no school_id) does NOT get automatic unrestricted access
  const isPlatformAdmin = profile.role === 'admin' && !String(profile.school_id ?? '').trim();
  if (isPlatformAdmin) return false;

  if (!isTenantMember(profile, schoolId)) return false;

  const gncAccess =
    settingsBody?.gncAccess && typeof settingsBody.gncAccess === 'object'
      ? (settingsBody.gncAccess as Record<string, unknown>)
      : null;

  const allowedUserIds = Array.isArray(gncAccess?.allowedUserIds)
    ? gncAccess.allowedUserIds.map((v) => String(v ?? '').trim()).filter(Boolean)
    : [];
  if (allowedUserIds.includes(profile.id)) return true;

  // School Headteacher can access unless explicitly revoked by school policy
  if (profile.role === 'admin' && gncAccess?.allowHeadteacher !== false) {
    return true;
  }

  // Explicitly designated Guidance / Counselling / Safeguarding staff role label
  const staffMeta = staffRolesMap?.[profile.id] ?? staffRolesMap?.[profile.username];
  const roleLabel = String(staffMeta?.label ?? '').toLowerCase();
  if (/(counsel|guidance|gnc|safeguard)/.test(roleLabel)) {
    return true;
  }

  return false;
}

/**
 * Central RBAC resolver for Teacher's Workspace.
 * Automatically activates class-teacher capabilities when a teacher is assigned
 * trole === 'class' with cgrade OR holds an active class_teacher_assignments record,
 * and revokes access automatically when neither is active.
 */
export function resolveWorkspaceAccess(params: {
  profile: UserProfile | null | undefined;
  activeSchoolId: string | null | undefined;
  allGradeLabels?: ReadonlyArray<string>;
  settingsBody?: Record<string, unknown> | null;
  classAssignments?: ReadonlyArray<ClassTeacherAssignmentRecord>;
  staffRolesMap?: Record<string, { category?: string; label?: string }>;
}): WorkspaceAccessContext {
  const {
    profile,
    activeSchoolId,
    allGradeLabels = [],
    settingsBody,
    classAssignments = [],
    staffRolesMap,
  } = params;

  if (!profile || profile.role === 'student') {
    return {
      roleTier: 'student',
      isAuthorisedStaff: false,
      isHeadTeacher: false,
      isPlatformAdmin: false,
      isDeputyDelegated: false,
      delegatedScopes: [],
      hasClassTeacherCapabilities: false,
      classTeacherGrades: [],
      subjectGrades: [],
      accessibleGrades: [],
      canAccessConfidentialGnc: false,
      canManageClassAssignments: false,
      canEditFridayRotation: false,
      canAccessPrivateTeacherLibrary: false,
    };
  }

  const isPlatformAdmin = profile.role === 'admin' && !String(profile.school_id ?? '').trim();
  const isSchoolHead =
    profile.role === 'admin' && !isPlatformAdmin && isTenantMember(profile, activeSchoolId);
  const delegation = getDeputyDelegation(profile, settingsBody);
  const isDeputyAll = delegation.isDelegated && delegation.scopes.includes('all');

  // Collect active class-teacher grades (profile auto-activation + assignment table)
  const classGradeMap = new Map<string, string>();
  const addClassGrade = (raw: string | null | undefined) => {
    if (!raw) return;
    const formatted = formatGradeLabel(String(raw));
    const norm = normalizeGradeKey(formatted);
    if (norm && !classGradeMap.has(norm)) classGradeMap.set(norm, formatted);
  };

  if (profile.role === 'teacher' && profile.trole === 'class' && profile.cgrade) {
    addClassGrade(profile.cgrade);
  }
  for (const row of classAssignments) {
    if (
      row.is_active &&
      row.teacher_id === profile.id &&
      (!activeSchoolId || row.school_id === activeSchoolId)
    ) {
      addClassGrade(row.grade);
    }
  }

  // Collect subject-teacher grades
  const subjectGradeMap = new Map<string, string>();
  for (const entry of getAssignEntries(profile)) {
    const formatted = formatGradeLabel(entry.grade);
    const norm = normalizeGradeKey(formatted);
    if (norm && !subjectGradeMap.has(norm)) subjectGradeMap.set(norm, formatted);
  }

  const classTeacherGrades = sortGrades(Array.from(classGradeMap.values()));
  const subjectGrades = sortGrades(Array.from(subjectGradeMap.values()));

  // Resolve accessible grades in switcher
  let accessibleGrades: string[];
  if (isSchoolHead || isPlatformAdmin || isDeputyAll || delegation.scopes.includes('classes')) {
    const merged = new Map<string, string>();
    for (const g of [...allGradeLabels, ...classTeacherGrades, ...subjectGrades]) {
      const f = formatGradeLabel(g);
      const n = normalizeGradeKey(f);
      if (n && !merged.has(n)) merged.set(n, f);
    }
    accessibleGrades = sortGrades(Array.from(merged.values()));
  } else {
    const merged = new Map<string, string>();
    for (const g of [...classTeacherGrades, ...subjectGrades]) {
      const f = formatGradeLabel(g);
      const n = normalizeGradeKey(f);
      if (n && !merged.has(n)) merged.set(n, f);
    }
    accessibleGrades = sortGrades(Array.from(merged.values()));
  }

  const hasClassTeacherCapabilities =
    isSchoolHead || isDeputyAll || classTeacherGrades.length > 0;

  let roleTier: WorkspaceRoleTier = 'subject_teacher';
  if (isPlatformAdmin) roleTier = 'platform_admin';
  else if (isSchoolHead) roleTier = 'headteacher';
  else if (delegation.isDelegated) roleTier = 'deputy';
  else if (classTeacherGrades.length > 0) roleTier = 'class_teacher';

  return {
    roleTier,
    isAuthorisedStaff: true,
    isHeadTeacher: isSchoolHead || isPlatformAdmin,
    isPlatformAdmin,
    isDeputyDelegated: delegation.isDelegated,
    delegatedScopes: delegation.scopes,
    hasClassTeacherCapabilities,
    classTeacherGrades,
    subjectGrades,
    accessibleGrades,
    canAccessConfidentialGnc: canAccessConfidentialGnc(
      profile,
      activeSchoolId,
      settingsBody,
      staffRolesMap
    ),
    canManageClassAssignments:
      isSchoolHead || isPlatformAdmin || isDeputyAll || delegation.scopes.includes('assignments'),
    canEditFridayRotation:
      isSchoolHead || isPlatformAdmin || isDeputyAll || delegation.scopes.includes('cocurricular'),
    canAccessPrivateTeacherLibrary: true,
  };
}

export function canAccessGradeInWorkspace(
  access: WorkspaceAccessContext,
  targetGrade: string
): boolean {
  if (!access.isAuthorisedStaff) return false;
  if (access.isHeadTeacher) return true;
  if (access.isDeputyDelegated && (access.delegatedScopes.includes('all') || access.delegatedScopes.includes('classes'))) {
    return true;
  }
  return access.accessibleGrades.some((g) => gradesMatch(g, targetGrade));
}

export function isClassTeacherForGradeInWorkspace(
  access: WorkspaceAccessContext,
  targetGrade: string
): boolean {
  if (access.isHeadTeacher) return true;
  return access.classTeacherGrades.some((g) => gradesMatch(g, targetGrade));
}
