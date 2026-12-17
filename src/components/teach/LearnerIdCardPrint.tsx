import { SchoolBadge } from '../brand/SchoolBadge';
import { getSafeBadgeUrl } from '../../lib/resultsHelpers';
import { formatGradeLabel } from '../../lib/teachHelpers';
import type { SchoolBrandSettings } from './SchoolPrintShell';

export interface LearnerIdCardItem {
  id: string;
  name: string;
  adm: string;
  grade: string;
  assessmentNo?: string;
  upi?: string;
  guardian?: string;
  phone?: string;
  photoUrl?: string | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function LearnerIdCard({
  learner,
  brand,
  headTeacherSignatureUrl,
  academicYear,
}: {
  learner: LearnerIdCardItem;
  brand: SchoolBrandSettings;
  headTeacherSignatureUrl?: string | null;
  academicYear?: string;
}) {
  const yearLabel = academicYear || String(new Date().getFullYear());
  const safePhoto = getSafeBadgeUrl(learner.photoUrl ?? '');
  const safeSignature = getSafeBadgeUrl(headTeacherSignatureUrl ?? '');
  const gradeLabel = formatGradeLabel(learner.grade) || 'Learner';
  const regToken = learner.upi || learner.assessmentNo || '';

  return (
    <article
      className="mh-id-card rounded-[14px] border border-slate-300 bg-white text-slate-900 overflow-hidden shadow-sm print-avoid-break flex flex-col justify-between"
      style={{
        width: '100%',
        maxWidth: '340px',
        aspectRatio: '85.6 / 54',
      }}
    >
      {/* Top School Header Band */}
      <div className="bg-[#0d1b5e] text-white px-3 py-2 flex items-center gap-2 border-b-[3px] border-[#d9a21b]">
        <div className="h-8 w-8 rounded-[8px] bg-white p-0.5 flex items-center justify-center shrink-0">
          <SchoolBadge
            size={28}
            badge={brand.badgeUrl}
            name={brand.schoolName}
            initials={brand.initials}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-extrabold uppercase tracking-wider truncate leading-tight">
            {brand.schoolName}
          </p>
          <p className="text-[8.5px] font-semibold text-amber-200 uppercase tracking-widest truncate">
            Student Identity Card · {yearLabel}
          </p>
        </div>
      </div>

      {/* Center Body: Portrait + Identity Details */}
      <div className="px-3 py-2 flex items-center gap-3 flex-1 min-h-0">
        <div className="flex flex-col items-center gap-1 shrink-0">
          <div className="h-[68px] w-[56px] rounded-[10px] border border-slate-300 bg-slate-100 overflow-hidden flex items-center justify-center">
            {safePhoto ? (
              <img
                src={safePhoto}
                alt={learner.name}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-sm font-extrabold text-[#0d1b5e] font-mono">
                {getInitials(learner.name)}
              </span>
            )}
          </div>
          <span className="text-[8.5px] font-bold font-mono tabular-nums text-[#0d1b5e] bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 max-w-[66px] truncate">
            {learner.adm || 'NO ADM'}
          </span>
        </div>

        <dl className="flex-1 min-w-0 space-y-1 text-[10px] leading-tight">
          <div className="min-w-0">
            <dt className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
              Learner Name
            </dt>
            <dd className="text-[11.5px] font-extrabold text-[#0d1b5e] truncate">
              {learner.name}
            </dd>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="min-w-0">
              <dt className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
                Class
              </dt>
              <dd className="font-bold text-slate-900 truncate">{gradeLabel}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
                Adm No.
              </dt>
              <dd className="font-bold font-mono tabular-nums text-slate-900 truncate">
                {learner.adm || '—'}
              </dd>
            </div>
          </div>

          {(regToken || learner.phone || brand.phone) && (
            <div className="grid grid-cols-2 gap-1.5">
              {regToken ? (
                <div className="min-w-0">
                  <dt className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
                    UPI / KEMIS
                  </dt>
                  <dd className="font-semibold font-mono text-slate-800 truncate">
                    {regToken}
                  </dd>
                </div>
              ) : null}
              <div className={`min-w-0 ${regToken ? '' : 'col-span-2'}`}>
                <dt className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
                  Contact
                </dt>
                <dd className="font-semibold font-mono text-slate-800 truncate">
                  {learner.phone || brand.phone || 'School Office'}
                </dd>
              </div>
            </div>
          )}
        </dl>
      </div>

      {/* Bottom Signatory & Validity Strip */}
      <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[8px] font-semibold text-slate-600 truncate">
          {brand.motto ? brand.motto : `Valid Academic Year ${yearLabel}`}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {safeSignature && (
            <img
              src={safeSignature}
              alt="Head Teacher Signature"
              className="h-4 max-w-[54px] object-contain"
            />
          )}
          <span className="text-[8px] font-bold uppercase tracking-wider text-[#0d1b5e]">
            Head Teacher
          </span>
        </div>
      </div>
    </article>
  );
}

export function LearnerIdCardsPrintSheet({
  learners,
  brand,
  headTeacherSignatureUrl,
  academicYear,
}: {
  learners: ReadonlyArray<LearnerIdCardItem>;
  brand: SchoolBrandSettings;
  headTeacherSignatureUrl?: string | null;
  academicYear?: string;
}) {
  if (learners.length === 0) return null;

  return (
    <section className="hidden print-only print-id-cards-sheet">
      <div className="grid grid-cols-2 gap-4 justify-items-center">
        {learners.map((learner) => (
          <div key={learner.id} className="w-[85.6mm] print-avoid-break">
            <LearnerIdCard
              learner={learner}
              brand={brand}
              headTeacherSignatureUrl={headTeacherSignatureUrl}
              academicYear={academicYear}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
