import { Building2, Plus } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDocs } from '../hooks/useDocs';
import { formatServerError, isSessionExpiredError } from '../lib/errors';
import { notifySessionExpired } from '../lib/sessionEvents';
import { fetchAllRows, supabase } from '../lib/supabase';
import { isLearnerArchived } from '../lib/teachHelpers';
import { QueryErrorBanner } from './QueryErrorBanner';
import { SchoolBadge } from './brand/SchoolBadge';
import { GlassCard, SaveButton, Sheet } from './ui';

export function AddSchoolSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (schoolId: string) => void;
}) {
  const { reloadSchools, setSelectedSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();

  const [name, setName] = useState('');
  const [county, setCounty] = useState('');
  const [address, setAddress] = useState('');
  const [abbreviation, setAbbreviation] = useState('');
  const [motto, setMotto] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setName('');
    setCounty('');
    setAddress('');
    setAbbreviation('');
    setMotto('');
    setPhone('');
    setEmail('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      showError('Enter the school name.');
      return;
    }
    setSaving(true);
    try {
      const slug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      const id = `${slug || 'school'}-${Date.now().toString(36).slice(-4)}`;

      // Try rich insert first, then fall back to minimal { id, name, county, address }
      let createdId: string | null = null;
      const attempts: Array<Record<string, unknown>> = [
        {
          id,
          name: cleanName,
          county: county.trim() || null,
          address: address.trim() || null,
        },
        {
          name: cleanName,
          county: county.trim() || null,
          address: address.trim() || null,
        },
        {
          name: cleanName,
        },
      ];

      let lastErr: unknown = null;
      for (const payload of attempts) {
        const res = await supabase.from('schools').insert(payload).select('id').single();
        if (!res.error && res.data?.id) {
          createdId = String(res.data.id);
          lastErr = null;
          break;
        }
        lastErr = res.error;
      }

      if (!createdId) {
        throw lastErr ?? new Error('Could not create school record.');
      }

      // Seed initial school/settings doc for the newly added school
      await supabase.from('docs').upsert(
        {
          school: createdId,
          path: 'school/settings',
          coll: 'school',
          body: {
            name: cleanName,
            abbreviation: abbreviation.trim() || undefined,
            school: {
              name: cleanName,
              abbreviation: abbreviation.trim() || undefined,
              motto: motto.trim() || undefined,
              county: county.trim() || undefined,
              address: address.trim() || undefined,
              phone: phone.trim() || undefined,
              email: email.trim() || undefined,
            },
            dos: null,
            dosIds: [],
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'school,path' }
      );

      await reloadSchools();
      setSelectedSchoolId(createdId);
      showSuccess(`${cleanName} added successfully.`);
      resetForm();
      onCreated?.(createdId);
      onClose();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Add new school"
      subtitle="Register another school on Mwalimu Hub. Only Platform Admin can add schools."
      maxWidthClass="min-[600px]:max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor="new-school-name" className="mh-label block">
            School name *
          </label>
          <input
            id="new-school-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Ryal Christian School"
            className="w-full !text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="new-school-abbr" className="mh-label block">
              Abbreviation
            </label>
            <input
              id="new-school-abbr"
              type="text"
              value={abbreviation}
              onChange={(e) => setAbbreviation(e.target.value)}
              placeholder="e.g. RCS"
              className="w-full !text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="new-school-county" className="mh-label block">
              County
            </label>
            <input
              id="new-school-county"
              type="text"
              value={county}
              onChange={(e) => setCounty(e.target.value)}
              placeholder="e.g. Nairobi"
              className="w-full !text-sm"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="new-school-address" className="mh-label block">
            Address / P.O. Box
          </label>
          <input
            id="new-school-address"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="e.g. P.O. Box 123, Eldoret"
            className="w-full !text-sm"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="new-school-motto" className="mh-label block">
            School motto
          </label>
          <input
            id="new-school-motto"
            type="text"
            value={motto}
            onChange={(e) => setMotto(e.target.value)}
            placeholder="e.g. Excellence in Knowledge & Character"
            className="w-full !text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="new-school-phone" className="mh-label block">
              Phone
            </label>
            <input
              id="new-school-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 0712 345 678"
              className="w-full !text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="new-school-email" className="mh-label block">
              Email
            </label>
            <input
              id="new-school-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="info@school.ac.ke"
              className="w-full !text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--mh-line)]">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="btn-tonal !min-h-[46px] !text-xs"
          >
            Cancel
          </button>
          <SaveButton
            type="submit"
            saving={saving}
            idleLabel="Add school"
            savingLabel="Adding..."
            icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
            className="!min-h-[46px] !px-5 !text-xs"
          />
        </div>
      </form>
    </Sheet>
  );
}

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
  const [addOpen, setAddOpen] = useState(false);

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
            Active school ({schools.length})
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
        {schoolsLoading ? (
          <span className="text-xs font-semibold text-[var(--mh-muted)]">Loading schools...</span>
        ) : schools.length === 0 ? (
          <span className="text-xs font-semibold text-[var(--mh-ae)]">
            No schools yet. Add your first school.
          </span>
        ) : (
          <select
            id="admin-school-picker"
            value={activeSchoolId ?? ''}
            onChange={(e) => setSelectedSchoolId(e.target.value)}
            className={
              variant === 'embedded'
                ? 'w-full min-w-0 !min-h-[46px] !text-sm'
                : 'flex-1 sm:flex-none sm:min-w-[240px] min-w-0 !min-h-[44px]'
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

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className={
            variant === 'embedded'
              ? 'w-full btn-tonal !min-h-[42px] !text-xs inline-flex items-center justify-center gap-1.5'
              : 'btn-primary !min-h-[44px] !px-3.5 !text-xs inline-flex items-center justify-center gap-1.5 shrink-0'
          }
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Add school</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {variant === 'embedded' ? (
        <div className="rounded-[18px] bg-[var(--mh-bg)]/80 dark:bg-white/5 border border-[var(--mh-line)] p-3.5 space-y-2.5 print:hidden">
          {content}
        </div>
      ) : (
        <GlassCard
          padding="none"
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden"
        >
          {content}
        </GlassCard>
      )}
      <AddSchoolSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </>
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
