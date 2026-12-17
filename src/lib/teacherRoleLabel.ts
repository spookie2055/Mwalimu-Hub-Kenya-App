import { getSubjectDisplayName } from './schemes';
import { resolveStaffCategoryAndLabel, type StaffRoleMeta } from './staffRoles';
import { formatGradeLabel, getAssignEntries } from './teachHelpers';
import type { UserProfile } from '../types/app';

// [5] Communications privacy rule:
// Teacher messages NEVER display the teacher's real name; show the role label only
// (e.g., "English facilitator", "Mathematics teacher", "Grade 6 Class facilitator", "Head Teacher").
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
        if (subjFull) return `${subjFull} facilitator`;
      }
    }
    if (senderProfile.trole === 'class') {
      return senderProfile.cgrade
        ? `${formatGradeLabel(senderProfile.cgrade)} Class facilitator`
        : 'Class facilitator';
    }
    return 'Subject facilitator';
  }

  const fb = typeof fallbackRole === 'string' ? fallbackRole.trim() : '';
  if (fb === 'admin') return 'Head Teacher';
  if (fb === 'dos') return 'Director of Studies (DOS)';
  if (fb && !fb.includes('@') && fb.toLowerCase() !== 'teacher') return fb;
  return 'School facilitator';
}

export function getRoleInitials(roleLabel: string): string {
  const words = roleLabel.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'SF';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
