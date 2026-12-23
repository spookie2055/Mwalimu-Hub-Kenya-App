import { getAssignEntries, gradesMatch, normalizeGradeKey } from './teachHelpers';
import type { UserProfile } from '../types/app';

export interface SubjectTeacherCandidate {
  id?: string | null;
  name?: string | null;
  username?: string | null;
  role?: string | null;
  trole?: string | null;
  cgrade?: string | number | null;
  assign?: UserProfile['assign'] | Record<string, unknown> | string | null;
}

export interface ResolvedSubjectTeacher {
  name: string;
  id: string | null;
  source: 'subject_assignment' | 'class_teacher' | 'document_owner' | 'current_user' | 'unassigned';
}

function normSubjectToken(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function subjectTokensMatch(
  assignedToken: string,
  targetCode?: string | null,
  targetName?: string | null
): boolean {
  const a = normSubjectToken(assignedToken);
  if (!a) return false;
  const code = normSubjectToken(targetCode);
  const name = normSubjectToken(targetName);

  if (code && a === code) return true;
  if (name && a === name) return true;
  if (code && code.length >= 3 && (a.startsWith(code) || code.startsWith(a))) return true;
  if (name && name.length >= 4 && (a.includes(name) || name.includes(a))) return true;
  return false;
}

function pickDisplayName(t: SubjectTeacherCandidate): string {
  return String(t.name ?? t.username ?? '').trim();
}

function isAdminLikeRole(role: string | null | undefined): boolean {
  const r = String(role ?? '').trim().toLowerCase();
  return (
    r === 'admin' ||
    r === 'head' ||
    r === 'headteacher' ||
    r === 'head_teacher' ||
    r === 'school_admin' ||
    r === 'super_admin'
  );
}

/**
 * Resolves the actual subject teacher for a given (grade, subject) so printed/exported
 * cover pages (Schemes of Work, Lesson Plans, etc.) always credit the subject teacher
 * rather than an administrator who generated or printed the document.
 */
export function resolveSubjectTeacherForDoc(params: {
  grade: string | number | null | undefined;
  subjectCode?: string | null;
  subjectName?: string | null;
  teachers: ReadonlyArray<SubjectTeacherCandidate>;
  ownerId?: string | null;
  ownerName?: string | null;
  currentUser?: SubjectTeacherCandidate | null;
}): ResolvedSubjectTeacher {
  const { grade, subjectCode, subjectName, teachers, ownerId, ownerName, currentUser } = params;
  const targetGradeKey = normalizeGradeKey(grade);

  const staffCandidates = teachers.filter((t) => {
    const r = String(t.role ?? '').trim().toLowerCase();
    return r !== 'student' && Boolean(pickDisplayName(t));
  });

  // 1. Exact subject teacher assignment for this grade + subject (prefer non-admin teachers)
  if (targetGradeKey && (subjectCode || subjectName)) {
    const matching = staffCandidates.filter((t) => {
      const entries = getAssignEntries({ assign: t.assign as UserProfile['assign'] });
      return entries.some(
        (entry) =>
          gradesMatch(entry.grade, grade) &&
          entry.subjects.some((s) => subjectTokensMatch(s, subjectCode, subjectName))
      );
    });

    if (matching.length > 0) {
      const nonAdminMatch = matching.find((t) => !isAdminLikeRole(t.role));
      const chosen = nonAdminMatch ?? matching[0];
      return {
        name: pickDisplayName(chosen),
        id: chosen.id ? String(chosen.id) : null,
        source: 'subject_assignment',
      };
    }
  }

  // 2. Document owner — if explicitly stored and belongs to a non-admin teacher
  const cleanOwnerName = String(ownerName ?? '').trim();
  if (ownerId) {
    const ownerProfile = staffCandidates.find((t) => String(t.id ?? '') === String(ownerId));
    if (ownerProfile && !isAdminLikeRole(ownerProfile.role)) {
      return {
        name: pickDisplayName(ownerProfile),
        id: ownerProfile.id ? String(ownerProfile.id) : null,
        source: 'document_owner',
      };
    }
  }

  // 3. Class teacher assigned to this grade (never an admin unless nobody else matches)
  if (targetGradeKey) {
    const classTeacher = staffCandidates.find(
      (t) =>
        !isAdminLikeRole(t.role) &&
        String(t.trole ?? '').trim().toLowerCase() === 'class' &&
        gradesMatch(t.cgrade, grade)
    );
    if (classTeacher) {
      return {
        name: pickDisplayName(classTeacher),
        id: classTeacher.id ? String(classTeacher.id) : null,
        source: 'class_teacher',
      };
    }
  }

  // 4. Explicit stored ownerName (provided it isn't the current admin printing a blank doc)
  if (cleanOwnerName) {
    const currentIsAdmin = isAdminLikeRole(currentUser?.role);
    const currentName = currentUser ? pickDisplayName(currentUser) : '';
    const isAdminSelf =
      currentIsAdmin &&
      Boolean(currentName) &&
      cleanOwnerName.toLowerCase() === currentName.toLowerCase();
    if (!isAdminSelf) {
      return {
        name: cleanOwnerName,
        id: ownerId ? String(ownerId) : null,
        source: 'document_owner',
      };
    }
  }

  // 5. Current user only when they are a teacher (never stamp an admin as the subject teacher)
  if (currentUser && !isAdminLikeRole(currentUser.role)) {
    const me = pickDisplayName(currentUser);
    if (me) {
      return {
        name: me,
        id: currentUser.id ? String(currentUser.id) : null,
        source: 'current_user',
      };
    }
  }

  return {
    name: '',
    id: null,
    source: 'unassigned',
  };
}
