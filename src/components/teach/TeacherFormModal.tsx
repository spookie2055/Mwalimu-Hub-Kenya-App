import { useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Plus, RefreshCw } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import {
  LOWER_PRIMARY_SUBJECTS,
  UPPER_PRIMARY_SUBJECTS,
  extractSubjectKeysFromMarks,
  parseGradeNumber,
} from '../../lib/cbc';
import {
  STAFF_ROLE_OPTIONS,
  isNonTeachingCategory,
  type StaffRoleCategory,
} from '../../lib/staffRoles';
import { formatGradeLabel, getAssignEntries, gradesMatch } from '../../lib/teachHelpers';
import type { DocRecord, UserProfile } from '../../types/app';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard, Pill } from '../ui';

const JSS_DEFAULT_SUBJECTS = [
  'ENG',
  'KIS',
  'MAT',
  'INT',
  'AGR',
  'SST',
  'CRE',
  'CAS',
  'PRE',
] as const;

const LEVEL_SECTIONS: ReadonlyArray<{
  id: string;
  title: string;
  grades: readonly string[];
}> = [
  {
    id: 'lower',
    title: 'Lower Primary (Grades 1–3)',
    grades: ['Grade 1', 'Grade 2', 'Grade 3'],
  },
  {
    id: 'upper',
    title: 'Upper Primary (Grades 4–6)',
    grades: ['Grade 4', 'Grade 5', 'Grade 6'],
  },
  {
    id: 'jss',
    title: 'Junior Secondary (Grades 7–9)',
    grades: ['Grade 7', 'Grade 8', 'Grade 9'],
  },
];

const ALL_GRADES = LEVEL_SECTIONS.flatMap((s) => s.grades);

export function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

interface TeacherFormModalProps {
  mode: 'add' | 'edit';
  initialTeacher: UserProfile | null;
  initialPhone?: string;
  initialStaffCategory?: StaffRoleCategory;
  initialCustomRoleLabel?: string;
  initialFeesOfficer?: boolean;
  allTeachers: ReadonlyArray<UserProfile>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  onClose: () => void;
  onSubmitAdd: (payload: {
    name: string;
    tsc: string;
    phone: string;
    password: string;
    trole: 'class' | 'subject';
    staffCategory: StaffRoleCategory;
    customRoleLabel?: string;
    feesOfficer?: boolean;
    cgrade: string | null;
    assign: Record<string, string[]>;
  }) => Promise<void>;
  onSubmitEdit: (payload: {
    id: string;
    name: string;
    tsc: string;
    phone: string;
    trole: 'class' | 'subject';
    staffCategory: StaffRoleCategory;
    customRoleLabel?: string;
    feesOfficer?: boolean;
    cgrade: string | null;
    assign: Record<string, string[]>;
  }) => Promise<void>;
}

function buildInitialAssignMap(teacher: UserProfile | null): Record<string, string[]> {
  if (!teacher) return {};
  const entries = getAssignEntries(teacher);
  const map: Record<string, string[]> = {};
  for (const entry of entries) {
    const label = formatGradeLabel(entry.grade);
    if (label && entry.subjects.length > 0) {
      map[label] = Array.from(new Set(entry.subjects.map((s) => s.trim()).filter(Boolean)));
    }
  }
  return map;
}

export function TeacherFormModal({
  mode,
  initialTeacher,
  initialPhone = '',
  initialStaffCategory,
  initialCustomRoleLabel = '',
  initialFeesOfficer = false,
  allTeachers,
  markDocs,
  onClose,
  onSubmitAdd,
  onSubmitEdit,
}: TeacherFormModalProps) {
  const { showError } = useToast();

  const classTeacherByGrade = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const t of allTeachers) {
      if (initialTeacher && t.id === initialTeacher.id) continue;
      if (t.trole === 'class' && t.cgrade) {
        map.set(formatGradeLabel(t.cgrade), t);
      }
    }
    return map;
  }, [allTeachers, initialTeacher]);

  const initialCgrade = useMemo(() => {
    if (initialTeacher?.cgrade) return formatGradeLabel(initialTeacher.cgrade);
    const firstAvailable = ALL_GRADES.find((g) => !classTeacherByGrade.has(g));
    return firstAvailable ?? 'Grade 1';
  }, [initialTeacher, classTeacherByGrade]);

  const defaultCategory: StaffRoleCategory =
    initialStaffCategory ??
    (initialTeacher?.trole === 'class' ? 'class' : 'subject');

  const [name, setName] = useState(initialTeacher?.name ?? '');
  const [tsc, setTsc] = useState(initialTeacher?.tsc ?? '');
  const [phone, setPhone] = useState(initialPhone);
  const [password, setPassword] = useState(() =>
    mode === 'add' ? generateTempPassword() : ''
  );
  const [staffCategory, setStaffCategory] = useState<StaffRoleCategory>(defaultCategory);
  const [customRoleLabel, setCustomRoleLabel] = useState(initialCustomRoleLabel);
  const [feesOfficer, setFeesOfficer] = useState(initialFeesOfficer);
  const [cgrade, setCgrade] = useState(initialCgrade);
  const [assignMap, setAssignMap] = useState<Record<string, string[]>>(() =>
    buildInitialAssignMap(initialTeacher)
  );
  const [customSubject, setCustomSubject] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const trole: 'class' | 'subject' = staffCategory === 'class' ? 'class' : 'subject';
  const nonTeaching = isNonTeachingCategory(staffCategory);

  const subjectsForGrade = useMemo(() => {
    const jssExtra = extractSubjectKeysFromMarks(markDocs);
    const map: Record<string, string[]> = {};
    for (const grade of ALL_GRADES) {
      const num = parseGradeNumber(grade);
      let base: string[] = [];
      if (num !== null && num >= 1 && num <= 3) {
        base = [...LOWER_PRIMARY_SUBJECTS];
      } else if (num !== null && num >= 4 && num <= 6) {
        base = [...UPPER_PRIMARY_SUBJECTS];
      } else {
        base = Array.from(new Set([...JSS_DEFAULT_SUBJECTS, ...jssExtra]));
      }
      const existing = assignMap[grade] ?? [];
      map[grade] = Array.from(new Set([...base, ...existing]));
    }
    return map;
  }, [markDocs, assignMap]);

  const conflictingClassTeacher =
    trole === 'class' ? classTeacherByGrade.get(formatGradeLabel(cgrade)) ?? null : null;

  const toggleSubject = (grade: string, subject: string) => {
    setAssignMap((prev) => {
      const curr = prev[grade] ?? [];
      const exists = curr.includes(subject);
      const nextList = exists
        ? curr.filter((s) => s !== subject)
        : [...curr, subject];
      const next = { ...prev };
      if (nextList.length === 0) {
        delete next[grade];
      } else {
        next[grade] = nextList;
      }
      return next;
    });
  };

  const toggleAllSubjectsForGrade = (grade: string) => {
    const available = subjectsForGrade[grade] ?? [];
    const current = assignMap[grade] ?? [];
    setAssignMap((prev) => {
      const next = { ...prev };
      if (current.length === available.length && available.length > 0) {
        delete next[grade];
      } else {
        next[grade] = [...available];
      }
      return next;
    });
  };

  const addCustomSubject = (grade: string) => {
    const raw = (customSubject[grade] ?? '').trim().toUpperCase();
    if (!raw) return;
    setAssignMap((prev) => {
      const curr = prev[grade] ?? [];
      if (curr.includes(raw)) return prev;
      return { ...prev, [grade]: [...curr, raw] };
    });
    setCustomSubject((prev) => ({ ...prev, [grade]: '' }));
  };

  const submitForm = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      showError('Enter the staff member’s full name.');
      return;
    }
    if (mode === 'add' && password.length < 6) {
      showError('Starting password must be at least 6 characters.');
      return;
    }
    if (staffCategory === 'other' && !customRoleLabel.trim()) {
      showError('Enter the custom staff role title (e.g. Bursar, Librarian).');
      return;
    }
    if (trole === 'class') {
      if (!cgrade.trim()) {
        showError('Select a class grade.');
        return;
      }
      const existingOwner = Array.from(classTeacherByGrade.entries()).find(([g]) =>
        gradesMatch(g, cgrade)
      )?.[1];
      if (existingOwner) {
        showError(
          `${formatGradeLabel(cgrade)} already has a class teacher (${
            existingOwner.name || existingOwner.username
          }). Only one class teacher is allowed per grade.`
        );
        return;
      }
    }

    const cleanAssign: Record<string, string[]> = {};
    if (!nonTeaching) {
      for (const [g, subs] of Object.entries(assignMap)) {
        if (subs.length > 0) cleanAssign[g] = subs;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'add') {
        await onSubmitAdd({
          name: trimmedName,
          tsc: tsc.trim(),
          phone: phone.trim(),
          password,
          trole,
          staffCategory,
          customRoleLabel:
            staffCategory === 'other' ? customRoleLabel.trim() : undefined,
          feesOfficer,
          cgrade: trole === 'class' ? formatGradeLabel(cgrade) : null,
          assign: cleanAssign,
        });
      } else if (initialTeacher) {
        await onSubmitEdit({
          id: initialTeacher.id,
          name: trimmedName,
          tsc: tsc.trim(),
          phone: phone.trim(),
          trole,
          staffCategory,
          customRoleLabel:
            staffCategory === 'other' ? customRoleLabel.trim() : undefined,
          feesOfficer,
          cgrade: trole === 'class' ? formatGradeLabel(cgrade) : null,
          assign: cleanAssign,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitForm();
  };

  const totalSelectedSubjects = Object.values(assignMap).reduce(
    (sum, subs) => sum + subs.length,
    0
  );

  const inputClass = 'w-full !text-sm';

  return (
    <M3FullScreenPage
      open
      onClose={onClose}
      title={
        mode === 'add'
          ? 'Add staff account'
          : `Edit ${initialTeacher?.name || initialTeacher?.username || 'staff'}`
      }
      subtitle={
        mode === 'add'
          ? 'Create teaching or support staff login (teacher, manager, director, secretary, accountant, security).'
          : `Role, contact details, and assignments for @${initialTeacher?.username ?? ''}.`
      }
      onSave={() => void submitForm()}
      saveLabel="Save"
      saving={submitting}
      saveDisabled={Boolean(conflictingClassTeacher)}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Basic Details */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="mh-label block">
                Full name <span className="text-[var(--mh-be)]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Grace Wanjiku Mwangi"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">TSC number (optional)</label>
              <input
                type="text"
                value={tsc}
                onChange={(e) => setTsc(e.target.value)}
                placeholder="Optional (leave blank if non-teaching)"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="mh-label block">Phone number (for bulk SMS)</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0712345678"
                className={`${inputClass} font-mono`}
              />
            </div>

            {mode === 'add' && (
              <div className="sm:col-span-2 space-y-1.5">
                <label className="mh-label block">
                  Starting password <span className="text-[var(--mh-be)]">*</span>
                </label>
                <div className="flex flex-col min-[360px]:flex-row min-[360px]:items-center gap-2">
                  <input
                    type="text"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className={`flex-1 min-w-0 ${inputClass} font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setPassword(generateTempPassword())}
                    className="btn-tonal !min-h-[52px] !px-4 !text-xs shrink-0"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Generate</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </GlassCard>

        {/* Staff Role Category & Class Grade */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <div className="space-y-2">
            <label className="mh-label block">Staff role</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STAFF_ROLE_OPTIONS.map((opt) => {
                const selected = staffCategory === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStaffCategory(opt.id)}
                    className={`min-h-[46px] min-w-0 px-2 py-1.5 rounded-[12px] text-[11px] sm:text-xs font-extrabold leading-tight border transition-colors ${
                      selected
                        ? 'border-transparent bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                        : 'border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e] text-[var(--mh-muted)]'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {staffCategory === 'other' && (
            <div className="space-y-1.5">
              <label className="mh-label block">
                Custom role title <span className="text-[var(--mh-be)]">*</span>
              </label>
              <input
                type="text"
                value={customRoleLabel}
                onChange={(e) => setCustomRoleLabel(e.target.value)}
                placeholder="e.g. Bursar, Librarian, Matron, Driver, Catering"
                className={inputClass}
              />
            </div>
          )}

          {staffCategory === 'class' && (
            <div className="space-y-1.5">
              <label className="mh-label block">
                Class grade (one class teacher per grade)
              </label>
              <select
                value={cgrade}
                onChange={(e) => setCgrade(e.target.value)}
                className={inputClass}
              >
                {ALL_GRADES.map((g) => {
                  const holder = classTeacherByGrade.get(g);
                  return (
                    <option key={g} value={g} disabled={Boolean(holder)}>
                      {holder ? `${g} — taken (${holder.name || holder.username})` : g}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {conflictingClassTeacher && (
            <p className="text-xs font-semibold text-[var(--mh-be)] inline-flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {formatGradeLabel(cgrade)} already has a class teacher (
                {conflictingClassTeacher.name || conflictingClassTeacher.username}). Select an
                available grade.
              </span>
            </p>
          )}
        </GlassCard>

        {/* Subject Grid per Level and Grade (Teaching Roles Only) */}
        {!nonTeaching ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <h3 className="mh-label">Subject grid per level &amp; grade</h3>
                <p className="text-xs text-[var(--mh-muted)] mt-0.5">
                  Select subjects this teacher teaches for each grade ({totalSelectedSubjects}{' '}
                  selected)
                </p>
              </div>
              {totalSelectedSubjects > 0 && (
                <button
                  type="button"
                  onClick={() => setAssignMap({})}
                  className="min-h-[44px] px-3 rounded-[12px] text-xs font-extrabold text-[var(--mh-be)]"
                >
                  Clear all
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              {LEVEL_SECTIONS.map((level) => (
                <GlassCard key={level.id} padding="none" className="overflow-hidden">
                  <div className="px-4 py-3 bg-[var(--mh-bg)]/80 dark:bg-[#10182e]/80 border-b border-[var(--mh-line)]">
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {level.title}
                    </p>
                  </div>

                  <div className="divide-y divide-[var(--mh-line)]">
                    {level.grades.map((grade) => {
                      const available = subjectsForGrade[grade] ?? [];
                      const selected = assignMap[grade] ?? [];
                      const allChecked =
                        available.length > 0 && selected.length === available.length;

                      return (
                        <div key={grade} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                {grade}
                              </span>
                              {trole === 'class' && gradesMatch(cgrade, grade) && (
                                <Pill tone="me" className="!h-5 !px-2 !text-[10px]">
                                  Class grade
                                </Pill>
                              )}
                              {selected.length > 0 && (
                                <span className="num text-[11px] text-[var(--mh-muted)]">
                                  ({selected.length}/{available.length})
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleAllSubjectsForGrade(grade)}
                              className="min-h-[44px] px-3 rounded-[12px] text-xs font-extrabold text-[#0029b7] dark:text-[#8da2ff]"
                            >
                              {allChecked ? 'Unselect all' : 'Select all'}
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {available.map((subj) => {
                              const checked = selected.includes(subj);
                              return (
                                <button
                                  key={subj}
                                  type="button"
                                  aria-pressed={checked}
                                  onClick={() => toggleSubject(grade, subj)}
                                  className={`min-h-[46px] px-3.5 rounded-[14px] text-xs font-mono font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                                    checked
                                      ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                                      : 'border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-text)]'
                                  }`}
                                >
                                  {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                                  <span>{subj}</span>
                                </button>
                              );
                            })}

                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="text"
                                value={customSubject[grade] ?? ''}
                                onChange={(e) =>
                                  setCustomSubject((prev) => ({
                                    ...prev,
                                    [grade]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addCustomSubject(grade);
                                  }
                                }}
                                placeholder="+ Code"
                                aria-label={`Custom subject code for ${grade}`}
                                className="w-24 max-w-full !min-h-[46px] !px-3 !text-xs font-mono uppercase placeholder:normal-case"
                              />
                              {(customSubject[grade] ?? '').trim() && (
                                <button
                                  type="button"
                                  onClick={() => addCustomSubject(grade)}
                                  aria-label={`Add subject to ${grade}`}
                                  className="btn-tonal !min-h-[46px] !min-w-[46px] !px-0"
                                >
                                  <Plus className="h-4 w-4" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </GlassCard>
              ))}
            </div>
          </section>
        ) : (
          <GlassCard padding="md" className="border border-[var(--mh-line)]">
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Support &amp; administrative role selected — subject &amp; grade teaching assignments are skipped automatically.
            </p>
          </GlassCard>
        )}

        <GlassCard padding="md" className="border border-[var(--mh-line)]">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={feesOfficer}
              onChange={(e) => setFeesOfficer(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#0d1b5e]"
            />
            <div>
              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Fees officer
              </p>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Allow this staff member to record fee payments, view balances, print receipts/statements, and send reminders (cannot approve waivers or reversals).
              </p>
            </div>
          </label>
        </GlassCard>
      </form>
    </M3FullScreenPage>
  );
}
