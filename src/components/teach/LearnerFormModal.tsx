import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Lock, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { saveDoc } from '../../lib/docs';
import { getSafeBadgeUrl } from '../../lib/resultsHelpers';
import { supabase } from '../../lib/supabase';
import { formatGradeLabel } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard } from '../ui';

const GRADE_OPTIONS = [
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
] as const;

const MAX_PHOTO_DIM = 240;
const MAX_PHOTO_BYTES = 150 * 1024;

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((base64.length * 3) / 4);
}

function resizePhotoUnder150Kb(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const tryEncode = (maxDim: number, mime: string, quality?: number): string => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return String(reader.result);
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL(mime, quality);
        };

        for (const dim of [MAX_PHOTO_DIM, 200, 160, 128]) {
          for (const mime of ['image/webp', 'image/jpeg']) {
            for (const q of [0.88, 0.78, 0.68, 0.58, 0.48]) {
              const candidate = tryEncode(dim, mime, q);
              if (
                candidate.length <= MAX_PHOTO_BYTES &&
                estimateDataUrlBytes(candidate) <= MAX_PHOTO_BYTES
              ) {
                resolve(candidate);
                return;
              }
            }
          }
        }

        reject(new Error('Photo could not be compressed under 150 KB.'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export interface LearnerFormValues {
  path: string | null;
  name: string;
  adm: string;
  grade: string;
  originalGrade?: string;
  assessmentNo: string;
  upi: string;
  dob: string;
  gender: string;
  birthCert: string;
  nationality: string;
  county: string;
  subCounty: string;
  village: string;
  guardian: string;
  relationship: string;
  phone: string;
  parentId: string;
  specialNeeds: string;
  prevSchool: string;
  photo: string;
}

export function buildLearnerFormValues(
  doc: DocRecord<Record<string, unknown>> | null,
  defaultGrade: string
): LearnerFormValues {
  const b = doc?.body ?? {};
  const rawGrade = b.grade !== undefined && b.grade !== null ? String(b.grade).trim() : '';
  return {
    path: doc?.path ?? null,
    name: String(b.name ?? ''),
    adm: String(b.adm ?? ''),
    grade: formatGradeLabel(rawGrade || defaultGrade) || defaultGrade,
    originalGrade: doc ? rawGrade : undefined,
    assessmentNo: String(b.assessmentNo ?? b.assessment_no ?? b.assess ?? ''),
    upi: String(b.upi ?? b.nemis ?? ''),
    dob: String(b.dob ?? ''),
    gender: String(b.gender ?? ''),
    birthCert: String(b.birthCert ?? b.birth_cert ?? ''),
    nationality: String(b.nationality ?? ''),
    county: String(b.county ?? b.home_county ?? ''),
    subCounty: String(b.subCounty ?? b.sub_county ?? ''),
    village: String(b.village ?? ''),
    guardian: String(b.guardian ?? b.parentName ?? b.parent_name ?? ''),
    relationship: String(b.relationship ?? ''),
    phone: String(b.phone ?? b.parentPhone ?? b.parent_phone ?? ''),
    parentId: String(b.parentId ?? b.parent_id ?? ''),
    specialNeeds: String(b.specialNeeds ?? b.special_needs ?? ''),
    prevSchool: String(b.prevSchool ?? b.prev_school ?? ''),
    photo: String(b.photo ?? b.avatar ?? ''),
  };
}

interface LearnerFormModalProps {
  initialValues: LearnerFormValues;
  allLearners: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  lockGrade: boolean;
  allowAdmOverride?: boolean;
  generatedAdm?: string;
  onClose: () => void;
  onSaved: (savedPath: string, info?: { admUsed: string; generatedAdm?: string }) => Promise<void> | void;
}

export function LearnerFormModal({
  initialValues,
  allLearners,
  lockGrade,
  allowAdmOverride = false,
  generatedAdm,
  onClose,
  onSaved,
}: LearnerFormModalProps) {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const [form, setForm] = useState<LearnerFormValues>(initialValues);
  const [saving, setSaving] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);

  // [8] Admission numbers are locked unless admin enabled Allow admission number override
  const isAdmLocked = !allowAdmOverride && Boolean(initialValues.adm.trim());

  const safePhotoUrl = getSafeBadgeUrl(form.photo);

  const gradeChoices = Array.from(
    new Set([
      ...GRADE_OPTIONS,
      ...(form.grade.trim() ? [formatGradeLabel(form.grade.trim())] : []),
    ])
  );

  const handlePhotoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('Select an image file smaller than 10 MB.');
      e.target.value = '';
      return;
    }
    setProcessingPhoto(true);
    try {
      const resized = await resizePhotoUnder150Kb(file);
      setForm((prev) => ({ ...prev, photo: resized }));
    } catch (err) {
      showError(err);
    } finally {
      setProcessingPhoto(false);
      e.target.value = '';
    }
  };

  const submitForm = async () => {
    const trimmedName = form.name.trim();
    const trimmedAdm = form.adm.trim();
    const trimmedGrade = formatGradeLabel(form.grade.trim());

    if (!trimmedName) {
      showError('Enter the learner’s full name.');
      return;
    }
    if (!trimmedAdm) {
      showError('Enter an admission number.');
      return;
    }
    if (!trimmedGrade) {
      showError('Select a grade.');
      return;
    }

    const normalizedAdm = trimmedAdm.toLowerCase();
    const duplicate = allLearners.find((doc) => {
      if (form.path && doc.path === form.path) return false;
      const existingAdm = String(doc.body?.adm ?? '').trim().toLowerCase();
      return Boolean(existingAdm && existingAdm === normalizedAdm);
    });

    if (duplicate) {
      showError(
        `Admission number "${trimmedAdm}" is already assigned to ${String(
          duplicate.body?.name ?? 'another learner'
        )}.`
      );
      return;
    }

    const trimmedPhoto = form.photo.trim();
    if (trimmedPhoto && !getSafeBadgeUrl(trimmedPhoto)) {
      showError('Enter a valid photo URL or upload an image file.');
      return;
    }

    setSaving(true);
    try {
      const targetPath =
        form.path ??
        `learners/${
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
        }`;

      // Preserve exact stored grade representation when a class teacher edits an existing learner
      // so strict DB equality checks comparing doc.body.grade vs profile.cgrade never raise PT403.
      const gradeToSave =
        lockGrade && form.path && form.originalGrade
          ? form.originalGrade
          : lockGrade && !form.path && profile?.cgrade
          ? String(profile.cgrade).trim() || trimmedGrade
          : trimmedGrade;

      const payload: Record<string, unknown> = {
        name: trimmedName,
        adm: trimmedAdm,
        grade: gradeToSave,
        assessmentNo: form.assessmentNo.trim(),
        upi: form.upi.trim(),
        dob: form.dob.trim(),
        gender: form.gender.trim(),
        birthCert: form.birthCert.trim(),
        nationality: form.nationality.trim(),
        county: form.county.trim(),
        subCounty: form.subCounty.trim(),
        village: form.village.trim(),
        guardian: form.guardian.trim(),
        relationship: form.relationship.trim(),
        phone: form.phone.trim(),
        parentId: form.parentId.trim(),
        specialNeeds: form.specialNeeds.trim(),
        prevSchool: form.prevSchool.trim(),
        photo: trimmedPhoto,
      };

      await saveDoc(targetPath, payload);

      // [8] Write every admission number override to the audit log
      const originalAdm = initialValues.adm.trim();
      const admWasOverridden = allowAdmOverride && originalAdm && trimmedAdm !== originalAdm;
      if (admWasOverridden && activeSchoolId) {
        const auditPayload = {
          action: 'admission_override',
          learnerName: trimmedName,
          learnerPath: targetPath,
          oldAdm: originalAdm,
          newAdm: trimmedAdm,
          by: profile?.id ?? '',
          byName: profile?.name || profile?.username || 'Admin',
          ts: Date.now(),
        };
        await Promise.allSettled([
          saveDoc(`activity/adm_ovr_${Date.now()}`, auditPayload),
          supabase.from('audit').insert({
            school_id: activeSchoolId,
            actor_id: profile?.id ?? null,
            action: 'admission_override',
            details: auditPayload,
          }),
        ]);
      }

      showSuccess(form.path ? 'Learner details updated.' : 'Learner added.');
      await onSaved(targetPath, { admUsed: trimmedAdm, generatedAdm });
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitForm();
  };

  const inputClass = 'w-full !text-sm';

  return (
    <M3FullScreenPage
      open
      onClose={onClose}
      title={form.path ? 'Edit learner' : 'Add learner'}
      subtitle="Admission number must be unique within the school."
      onSave={() => void submitForm()}
      saveLabel="Save"
      saving={saving}
      saveDisabled={processingPhoto}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {/* Photo Upload Card */}
        <GlassCard as="section" padding="md" className="flex flex-wrap items-center gap-4">
          <div className="h-16 w-16 rounded-[16px] bg-[var(--mh-bg)] dark:bg-[#1b2747] border border-[var(--mh-line)] overflow-hidden flex items-center justify-center shrink-0">
            {safePhotoUrl ? (
              <img
                src={safePhotoUrl}
                alt={form.name || 'Learner photo'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <Camera className="h-6 w-6 text-[var(--mh-muted)]" aria-hidden="true" />
            )}
          </div>

          <div className="flex-1 min-w-[min(200px,100%)] space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-tonal !min-h-[48px] !px-4 !text-xs cursor-pointer">
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{processingPhoto ? 'Resizing...' : 'Upload photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoFile}
                  disabled={processingPhoto}
                  className="sr-only"
                />
              </label>

              {form.photo && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, photo: '' }))}
                  className="min-h-[48px] px-3.5 rounded-[14px] bg-[var(--mh-be-bg)] text-xs font-extrabold text-[var(--mh-be)] inline-flex items-center gap-1.5"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <input
              type="url"
              value={form.photo.startsWith('data:') ? '' : form.photo}
              onChange={(e) => setForm((prev) => ({ ...prev, photo: e.target.value }))}
              placeholder={
                form.photo.startsWith('data:')
                  ? 'Uploaded photo ready (or paste image URL)'
                  : 'Or paste image URL (https://...)'
              }
              className={inputClass}
            />
          </div>
        </GlassCard>

        {/* Section 1: Identity & Placement */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <h3 className="mh-label">Identity & placement</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="mh-label block">
                Full name <span className="text-[var(--mh-be)]">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Amani Wanjiku Otieno"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <label className="mh-label block">
                  Admission number <span className="text-red-500">*</span>
                </label>
                {isAdmLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--mh-muted)]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Auto-locked</span>
                  </span>
                )}
              </div>
              <input
                type="text"
                required
                readOnly={isAdmLocked}
                value={form.adm}
                onChange={(e) => {
                  if (!isAdmLocked) setForm({ ...form, adm: e.target.value });
                }}
                placeholder="e.g. ADM/2026/0001"
                className={`${inputClass} font-mono ${isAdmLocked ? 'opacity-75 cursor-not-allowed' : ''}`}
              />
              {allowAdmOverride && (
                <p className="text-[10.5px] font-semibold text-[var(--mh-ae)]">
                  Override active — changes are logged to the audit trail.
                </p>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Grade <span className="text-red-500">*</span>
              </label>
              {lockGrade ? (
                <input
                  type="text"
                  readOnly
                  value={form.grade}
                  className="w-full !text-sm opacity-75 cursor-not-allowed"
                />
              ) : (
                <select
                  value={form.grade}
                  onChange={(e) => setForm({ ...form, grade: e.target.value })}
                  className={inputClass}
                >
                  {gradeChoices.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Assessment number
              </label>
              <input
                type="text"
                value={form.assessmentNo}
                onChange={(e) => setForm({ ...form, assessmentNo: e.target.value })}
                placeholder="KNEC assessment no."
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                UPI / NEMIS
              </label>
              <input
                type="text"
                value={form.upi}
                onChange={(e) => setForm({ ...form, upi: e.target.value })}
                placeholder="NEMIS UPI code"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </GlassCard>

        {/* Section 2: Birth & Residence */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <h3 className="mh-label">
            Birth & residence
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Date of birth
              </label>
              <input
                type="date"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Gender
              </label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className={inputClass}
              >
                <option value="">Select gender</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Birth certificate no.
              </label>
              <input
                type="text"
                value={form.birthCert}
                onChange={(e) => setForm({ ...form, birthCert: e.target.value })}
                placeholder="Entry / certificate no."
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Nationality
              </label>
              <input
                type="text"
                value={form.nationality}
                onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                placeholder="e.g. Kenyan"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Home county
              </label>
              <input
                type="text"
                value={form.county}
                onChange={(e) => setForm({ ...form, county: e.target.value })}
                placeholder="e.g. Nakuru"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Sub-county
              </label>
              <input
                type="text"
                value={form.subCounty}
                onChange={(e) => setForm({ ...form, subCounty: e.target.value })}
                placeholder="e.g. Naivasha"
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="mh-label block">
                Village / Estate
              </label>
              <input
                type="text"
                value={form.village}
                onChange={(e) => setForm({ ...form, village: e.target.value })}
                placeholder="Home village or estate"
                className={inputClass}
              />
            </div>
          </div>
        </GlassCard>

        {/* Section 3: Parent / Guardian */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <h3 className="mh-label">
            Parent or guardian
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Parent or guardian name
              </label>
              <input
                type="text"
                value={form.guardian}
                onChange={(e) => setForm({ ...form, guardian: e.target.value })}
                placeholder="Full name"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Relationship
              </label>
              <input
                type="text"
                value={form.relationship}
                onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                placeholder="e.g. Mother, Father, Guardian"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Parent phone
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="e.g. 0712 345 678"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Parent ID no.
              </label>
              <input
                type="text"
                value={form.parentId}
                onChange={(e) => setForm({ ...form, parentId: e.target.value })}
                placeholder="National ID / Passport"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </GlassCard>

        {/* Section 4: Background & Needs */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <h3 className="mh-label">
            Background & special needs
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Previous school
              </label>
              <input
                type="text"
                value={form.prevSchool}
                onChange={(e) => setForm({ ...form, prevSchool: e.target.value })}
                placeholder="Transferring from (if any)"
                className={inputClass}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="mh-label block">
                Special needs / medical notes
              </label>
              <input
                type="text"
                value={form.specialNeeds}
                onChange={(e) => setForm({ ...form, specialNeeds: e.target.value })}
                placeholder="e.g. None, Visual support, Asthma"
                className={inputClass}
              />
            </div>
          </div>
        </GlassCard>
      </form>
    </M3FullScreenPage>
  );
}
