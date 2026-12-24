import { getSubjectDisplayName } from './schemes';
import { resolveStaffCategoryAndLabel, type StaffRoleMeta } from './staffRoles';
import { formatGradeLabel, getAssignEntries } from './teachHelpers';
import type { UserProfile } from '../types/app';

// [5] Communications & learner privacy rule:
// Outside Staff Profiles, learners NEVER see a teacher's official name; show the role label only
// (e.g., "Mathematics Teacher", "English Teacher", "Grade 6 Class Teacher", "Head Teacher").
export function formatSubjectRoleLabel(
  subject?: unknown,
  explicitRoleLabel?: unknown
): string {
  const explicit = typeof explicitRoleLabel === 'string' ? explicitRoleLabel.trim() : '';
  if (
    explicit &&
    !explicit.includes('@') &&
    explicit.toLowerCase() !== 'teacher' &&
    explicit.toLowerCase() !== 'facilitator'
  ) {
    return explicit.replace(/\bfacilitator\b/gi, 'Teacher');
  }

  const rawSubj = typeof subject === 'string' ? subject.trim() : '';
  if (rawSubj) {
    const low = rawSubj.toLowerCase();
    if (low === 'general' || low === 'all' || low === 'all subjects') {
      return 'Subject Teacher';
    }
    const full = getSubjectDisplayName(rawSubj) || rawSubj;
    const clean = full.replace(/\s+teacher$/i, '').replace(/\s+facilitator$/i, '').trim();
    if (clean) return `${clean} Teacher`;
  }
  return 'School Teacher';
}

export function resolveTeacherRoleLabel(
  senderProfile: UserProfile | null | undefined,
  dosIdSet?: Set<string>,
  fallbackRole?: unknown,
  rolesMap?: Record<string, StaffRoleMeta>
): string {
  if (senderProfile) {
    if (senderProfile.role === 'admin') {
      return 'Head Teacher';
    }
    if (
      dosIdSet &&
      (dosIdSet.has(senderProfile.id) || dosIdSet.has(senderProfile.username))
    ) {
      return 'Director of Studies (DOS)';
    }
    if (String(senderProfile.trole ?? '').toLowerCase() === 'dos') {
      return 'Director of Studies (DOS)';
    }
    if (rolesMap) {
      const resolved = resolveStaffCategoryAndLabel(senderProfile, rolesMap);
      if (!resolved.isTeaching) {
        return resolved.label;
      }
    }
    const entries = getAssignEntries(senderProfile);
    for (const entry of entries) {
      if (entry.subjects.length > 0) {
        const subjFull = getSubjectDisplayName(entry.subjects[0]);
        if (subjFull) return `${subjFull} Teacher`;
      }
    }
    if (senderProfile.trole === 'class') {
      return senderProfile.cgrade
        ? `${formatGradeLabel(senderProfile.cgrade)} Class Teacher`
        : 'Class Teacher';
    }
    return 'Subject Teacher';
  }

  const fb = typeof fallbackRole === 'string' ? fallbackRole.trim() : '';
  if (fb === 'admin') return 'Head Teacher';
  if (fb === 'dos') return 'Director of Studies (DOS)';
  if (fb && !fb.includes('@') && fb.toLowerCase() !== 'teacher' && fb.toLowerCase() !== 'facilitator') {
    return fb.replace(/\bfacilitator\b/gi, 'Teacher');
  }
  return 'School Teacher';
}

export function getRoleInitials(roleLabel: string): string {
  const words = roleLabel.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'ST';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
