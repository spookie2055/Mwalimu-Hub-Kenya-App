import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useDocs } from '../hooks/useDocs';
import { formatServerError, isSessionExpiredError } from '../lib/errors';
import { notifySessionExpired } from '../lib/sessionEvents';
import { fetchAllRows, supabase } from '../lib/supabase';
import { isLearnerArchived } from '../lib/teachHelpers';
import { QueryErrorBanner } from './QueryErrorBanner';
import { SchoolBadge } from './brand/SchoolBadge';
import { GlassCard } from './ui';

export function AdminSchoolPicker({
  variant = 'card',
}: {
  variant?: 'card' | 'embedded';
}) {
  const {
    profile,
    isPlatformAdmin,
    schools,
    schoolsLoading,
    schoolsError,
    activeSchool,
    activeSchoolId,
    setSelectedSchoolId,
    reloadSchools,
  } = useAuth();

  if (!profile || !isPlatformAdmin) return null;

  if (schoolsError) {
    return (
      <div className={variant === 'embedded' ? 'print:hidden' : 'mb-4 print:hidden'}>
        <QueryErrorBanner
          error={schoolsError}
          title="Could not load schools"
          onRetry={() => void reloadSchools()}
        />
      </div>
    );
  }

  const content = (
    <>
      <div className="flex items-center gap-2.5 min-w-0">
        <SchoolBadge
          size={34}
          badge={activeSchool?.logo ?? null}
          name={activeSchool?.name ?? 'Active school'}
        />
        <div className="min-w-0">
          <label
            htmlFor="admin-school-picker"
            className="mh-label block whitespace-nowrap"
          >
            Active school
          </label>
        </div>
      </div>

      {schoolsLoading ? (
        <span className="text-xs font-semibold text-[var(--mh-muted)]">Loading schools...</span>
      ) : schools.length === 0 ? (
        <span className="text-xs font-semibold text-[var(--mh-ae)]">
          No schools returned (0 rows).
        </span>
      ) : (
        <select
          id="admin-school-picker"
          value={activeSchoolId ?? ''}
          onChange={(e) => setSelectedSchoolId(e.target.value)}
          className={
            variant === 'embedded'
              ? 'w-full min-w-0 !min-h-[46px] !text-sm'
              : 'w-full sm:w-auto sm:min-w-[260px] min-w-0'
          }
        >
          {!activeSchoolId && <option value="">Select a school...</option>}
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name || s.id}
            </option>
          ))}
        </select>
      )}
    </>
  );

  if (variant === 'embedded') {
    return (
      <div className="rounded-[18px] bg-[var(--mh-bg)]/80 dark:bg-white/5 border border-[var(--mh-line)] p-3.5 space-y-2.5 print:hidden">
        {content}
      </div>
    );
  }

  return (
    <GlassCard
      padding="none"
      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden"
    >
      {content}
    </GlassCard>
  );
}

export function AdminDataCheckLine() {
  const { profile, activeSchoolId, activeSchool, schoolsError } = useAuth();
  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
  } = useDocs('learners');

  const [teacherCount, setTeacherCount] = useState<number | null>(null);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [loadingTeachers, setLoadingTeachers] = useState<boolean>(false);

  const loadTeacherCount = useCallback(async () => {
    if (!profile || profile.role !== 'admin' || !activeSchoolId) {
      setTeacherCount(null);
      setTeacherError(null);
      setLoadingTeachers(false);
      return;
    }

    setLoadingTeachers(true);
    try {
      const rows = await fetchAllRows<{ id: string }>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('role', 'teacher')
          .range(from, to)
      );
      setTeacherCount(rows.length);
      setTeacherError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setTeacherCount(null);
      setTeacherError(formatServerError(err));
    } finally {
      setLoadingTeachers(false);
    }
  }, [profile, activeSchoolId]);

  useEffect(() => {
    void loadTeacherCount();

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadTeacherCount();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const intervalId = window.setInterval(() => {
      void loadTeacherCount();
    }, 45_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(intervalId);
    };
  }, [loadTeacherCount]);

  if (!profile || profile.role !== 'admin') return null;

  const activeLearnerCount = learnerDocs.filter((d) => !isLearnerArchived(d.body)).length;

  const learnerStatus = learnersError
    ? `error (${learnersError})`
    : loadingLearners
    ? 'loading'
    : `${learnerDocs.length} (${activeLearnerCount} active)`;

  const teacherStatus = teacherError
    ? `error (${teacherError})`
    : loadingTeachers
    ? 'loading'
    : teacherCount === null
    ? '0'
    : String(teacherCount);

  return (
    <div className="mt-8 pt-3 border-t border-[var(--mh-line)] text-[11px] font-semibold text-[var(--mh-muted)] break-words print:hidden">
      Data check: user={profile.username} · role={profile.role} · school_id=
      {profile.school_id ?? 'null'} · active_school_id={activeSchoolId ?? 'null'}
      {activeSchool?.name ? ` (${activeSchool.name})` : ''} · learners={learnerStatus} · teachers=
      {teacherStatus}
      {schoolsError ? ` · schools_error=${schoolsError}` : ''}
    </div>
  );
}
