/**
 * Generates predictable school-friendly default passwords for one-click account resets.
 * Admins hand these to staff/learners once, and accounts change them on next sign-in.
 */
export function getDefaultAccountPassword(opts: {
  role: 'student' | 'teacher' | 'admin' | 'head' | string;
  adm?: string | number | null;
  username?: string | null;
  year?: number;
}): string {
  const year = opts.year ?? new Date().getFullYear();
  const role = String(opts.role ?? '').trim().toLowerCase();

  if (role === 'student') {
    const cleanAdm = String(opts.adm ?? '')
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '');
    if (cleanAdm.length >= 2) {
      const candidate = `Student@${cleanAdm}`;
      return candidate.length >= 6 ? candidate : `${candidate}${year}`;
    }
    return `Learner@${year}`;
  }

  return `Mwalimu@${year}`;
}

export function getDefaultStaffPasswordLabel(year?: number): string {
  return getDefaultAccountPassword({ role: 'teacher', year });
}
