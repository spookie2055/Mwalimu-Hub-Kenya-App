import { useMemo } from 'react';
import { PRODUCT_ATTRIBUTION } from '../../lib/brand';
import {
  buildReportCardTemplateData,
  type ReportCardSubjectInput,
} from '../../lib/reportCardTemplate';

interface ReportCardTemplateViewProps {
  schoolName: string;
  schoolMotto?: string | null;
  schoolAddress?: string | null;
  schoolBadgeUrl?: string | null;
  schoolInitials?: string;
  examTitle: string;
  gradeLabel?: string | null;
  classTeacherName?: string | null;
  learnerName: string;
  adm?: string | null;
  photoUrl?: string | null;
  datePrinted?: string | null;
  totalPoints?: number;
  position?: number | null;
  cohortSize?: number;
  allGradesPosition?: number | null;
  allGradesCohortSize?: number | null;
  subjects: ReadonlyArray<ReportCardSubjectInput>;
  levelsOnly?: boolean;
  showPosition?: boolean;
  showRemarks?: boolean;
  minTotalPointsPct?: number;
  customComment?: string | null;
  hideHeader?: boolean;
}

export function ReportCardTemplateView({
  schoolName,
  schoolMotto,
  schoolAddress,
  schoolBadgeUrl,
  schoolInitials = 'MH',
  examTitle,
  gradeLabel,
  classTeacherName,
  learnerName,
  adm,
  photoUrl,
  datePrinted,
  totalPoints,
  position,
  cohortSize,
  allGradesPosition,
  allGradesCohortSize,
  subjects,
  levelsOnly = true,
  showPosition = true,
  showRemarks = true,
  minTotalPointsPct = 50,
  customComment,
  hideHeader = false,
}: ReportCardTemplateViewProps) {
  const data = useMemo(
    () =>
      buildReportCardTemplateData({
        learnerName,
        adm,
        gradeLabel,
        examTitle,
        classTeacherName,
        photoUrl,
        datePrinted,
        totalPoints,
        position,
        cohortSize,
        allGradesPosition,
        allGradesCohortSize,
        subjects,
        levelsOnly,
        showPosition,
        showRemarks,
        minTotalPointsPct,
        customComment,
      }),
    [
      learnerName,
      adm,
      gradeLabel,
      examTitle,
      classTeacherName,
      photoUrl,
      datePrinted,
      totalPoints,
      position,
      cohortSize,
      allGradesPosition,
      allGradesCohortSize,
      subjects,
      levelsOnly,
      showPosition,
      showRemarks,
      minTotalPointsPct,
      customComment,
    ]
  );

  const initials = data.learnerName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <article className="bg-white dark:bg-[#141c2f] border border-[#222]/30 dark:border-white/15 rounded-[12px] print:!rounded-none print:!border-0 shadow-[var(--mh-shadow-sm)] print:shadow-none px-4 sm:px-7 py-5 sm:py-7 font-serif text-[#111] dark:text-[var(--mh-text)] space-y-4">
      {/* School Header + Double Navy Rule */}
      {!hideHeader && (
        <header className="space-y-3">
          <div className="grid grid-cols-[52px_1fr] sm:grid-cols-[64px_1fr_64px] items-center gap-3">
            <div className="flex items-center justify-center">
              {schoolBadgeUrl ? (
                <img
                  src={schoolBadgeUrl}
                  alt={schoolName}
                  className="h-12 w-12 sm:h-14 sm:w-14 object-contain"
                />
              ) : (
                <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-b-[18px] rounded-t-[4px] bg-[#0d1b5e] border-2 border-[#d9a21b] text-[#d9a21b] flex items-center justify-center font-bold text-sm tracking-wide">
                  {(schoolInitials || 'MH').slice(0, 3).toUpperCase()}
                </div>
              )}
            </div>
            <div className="text-center min-w-0">
              <h2 className="text-base sm:text-xl font-bold uppercase tracking-[0.02em] text-[#0d1b5e] dark:text-[#b6c6ff] leading-tight">
                {schoolName}
              </h2>
              {schoolMotto && (
                <p className="text-[11.5px] sm:text-xs italic text-[#222] dark:text-[var(--mh-text)] mt-0.5">
                  {schoolMotto}
                </p>
              )}
              {schoolAddress && (
                <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.03em] text-[#4b5563] dark:text-[var(--mh-muted)] mt-0.5">
                  {schoolAddress}
                </p>
              )}
            </div>
            <div className="hidden sm:block" aria-hidden="true" />
          </div>
          <div className="space-y-[2.5px]">
            <div className="h-[3px] w-full bg-[#0d1b5e]" />
            <div className="h-[1px] w-full bg-[#0d1b5e]" />
          </div>
        </header>
      )}

      {/* Exam Title Block */}
      <div className="text-center space-y-0.5">
        <p className="text-sm sm:text-base font-bold uppercase tracking-[0.02em] text-[#0d1b5e] dark:text-[#b6c6ff]">
          {data.examTitleUpper}
        </p>
        <p className="text-xs sm:text-[13px] font-medium text-[#111] dark:text-[var(--mh-text)]">
          {data.subtitle}
        </p>
        {data.classTeacherName && (
          <p className="text-[11.5px] italic text-[#374151] dark:text-[var(--mh-muted)]">
            Class teacher: {data.classTeacherName}
          </p>
        )}
      </div>

      {/* Learner Details Grid + Framed Photo Box */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-start">
        <div className="flex-1 min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-[12px] sm:text-[12.5px]">
            <tbody>
              <tr>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent w-[96px]">
                  Learner
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5">
                  {data.learnerName}
                </td>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent w-[108px]">
                  Admission No
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 num whitespace-nowrap">
                  {data.admLabel}
                </td>
              </tr>
              <tr>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent">
                  Grade
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 num">
                  {data.gradeDisplay}
                </td>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent">
                  Date printed
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 whitespace-nowrap">
                  {data.datePrinted}
                </td>
              </tr>
              <tr>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent">
                  Class teacher
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5">
                  {data.classTeacherName || '-'}
                </td>
                <th className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5 text-left font-bold whitespace-nowrap bg-transparent">
                  Assessment
                </th>
                <td className="border border-[#333]/55 dark:border-white/20 px-2.5 py-1.5">
                  {data.assessmentLabel}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          className="self-center sm:self-start w-[82px] bg-white border border-[#333]/70 p-1 pb-4 shrink-0"
          aria-label="Learner photo"
        >
          <div className="w-full h-[76px] bg-[#f8f9fb] border border-[#333]/30 overflow-hidden flex items-center justify-center">
            {data.photoUrl ? (
              <img
                src={data.photoUrl}
                alt={data.learnerName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-lg font-bold text-[#64748b] select-none">
                {initials || 'MH'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Subject Results Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px] sm:text-[12.5px]">
          <thead>
            <tr className="bg-[#dcdcdc] dark:bg-[#1c2640] text-[#111] dark:text-white font-bold">
              <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[165px]">
                Subject
              </th>
              {!data.levelsOnly && (
                <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center w-[62px]">
                  Mark
                </th>
              )}
              <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center w-[66px]">
                Level
              </th>
              <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center w-[76px]">
                Points
              </th>
              <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[195px]">
                Performance
              </th>
            </tr>
          </thead>
          <tbody>
            {data.subjects.map((subj, idx) => (
              <tr
                key={`${subj.code}-${idx}`}
                className={
                  idx % 2 === 1
                    ? 'bg-[#f4f4f4] dark:bg-white/[0.04]'
                    : 'bg-white dark:bg-[#141c2f]'
                }
              >
                <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left">
                  {subj.name}
                </td>
                {!data.levelsOnly && (
                  <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num">
                    {subj.markLabel}
                  </td>
                )}
                <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num">
                  {subj.levelLabel}
                </td>
                <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num">
                  {subj.pointsLabel}
                </td>
                <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left">
                  {subj.performanceLabel}
                </td>
              </tr>
            ))}
            <tr className="bg-[#f4f4f4] dark:bg-[#1c2640]/80 font-bold">
              <td className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left">
                Total points
              </td>
              {!data.levelsOnly && (
                <td className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center">
                  -
                </td>
              )}
              <td className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center num">
                {data.overallLevel ?? '-'}
              </td>
              <td className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center num whitespace-nowrap">
                {data.totalPointsLabel}
              </td>
              <td className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left">
                {data.overallPerformanceLabel}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Summary Metrics Table */}
      <div className="space-y-2">
        <table className="w-full border-collapse text-[12px] sm:text-[12.5px]">
          <tbody>
            <tr className="bg-[#f4f4f4] dark:bg-white/[0.04]">
              <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5 w-[62%]">
                Number of EEs
              </td>
              <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5 font-bold num">
                {data.eeCount}
              </td>
            </tr>
            {data.showPosition && (
              <>
                <tr className="bg-white dark:bg-[#141c2f]">
                  <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5">
                    {data.gradeLabel
                      ? `Position in ${data.gradeLabel} (by mean)`
                      : 'Position in class (by mean)'}
                  </td>
                  <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5 font-bold num">
                    {data.positionInGradeLabel}
                  </td>
                </tr>
                {data.positionAllGradesLabel && (
                  <tr className="bg-[#f4f4f4] dark:bg-white/[0.04]">
                    <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5">
                      Position, all grades (by mean)
                    </td>
                    <td className="border border-[#333]/50 dark:border-white/15 py-1.5 px-2.5 font-bold num">
                      {data.positionAllGradesLabel}
                    </td>
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>

        <p className="text-[10.5px] sm:text-[11px] italic leading-relaxed text-[#333] dark:text-[var(--mh-muted)]">
          {data.footnoteText}
        </p>
      </div>

      {/* Teacher Comment & System Remarks */}
      {data.showRemarks && (
        <div className="space-y-3 pt-1">
          <div className="space-y-1">
            <h3 className="text-[12.5px] font-bold text-[#111] dark:text-white">
              Class teacher&apos;s comment
            </h3>
            <div className="border border-[#333]/50 dark:border-white/20 px-3 py-2.5 min-h-[52px] text-[12px] sm:text-[12.5px] leading-relaxed bg-white dark:bg-transparent">
              {data.teacherComment}
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="text-[12.5px] font-bold text-[#111] dark:text-white">
              System remarks
            </h3>
            <div className="border border-[#333]/50 dark:border-white/20 px-3 py-2 text-[12px] sm:text-[12.5px] font-bold bg-white dark:bg-transparent">
              {data.systemRemark}
            </div>
            {data.requirementNote && (
              <p className="text-[10.5px] italic text-[#374151] dark:text-[var(--mh-muted)] pt-0.5">
                {data.requirementNote}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Signature Lines */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 pt-5 text-[12px] sm:text-[12.5px]">
        <div className="space-y-4">
          <div className="flex items-end gap-2">
            <span className="whitespace-nowrap">Class teacher:</span>
            <span className="flex-1 border-b border-[#333]/65 dark:border-white/30" />
          </div>
          <div className="flex items-end gap-2">
            <span className="whitespace-nowrap">Date:</span>
            <span className="flex-1 border-b border-[#333]/65 dark:border-white/30" />
          </div>
        </div>
        <div className="space-y-4">
          <div className="flex items-end gap-2">
            <span className="whitespace-nowrap">Parent/Guardian:</span>
            <span className="flex-1 border-b border-[#333]/65 dark:border-white/30" />
          </div>
          <div className="flex items-end gap-2">
            <span className="whitespace-nowrap">Date:</span>
            <span className="flex-1 border-b border-[#333]/65 dark:border-white/30" />
          </div>
        </div>
      </div>

      {/* Footer Attribution */}
      <div className="pt-4 text-center space-y-1">
        <p className="text-[11px] font-bold text-[#111] dark:text-[var(--mh-text)]">
          {PRODUCT_ATTRIBUTION}
        </p>
        <div className="flex items-center justify-between text-[10.5px] italic text-[#4b5563] dark:text-[var(--mh-muted)]">
          <span>{data.runningExamFooter}</span>
          <span>Page 1 of 1</span>
        </div>
      </div>
    </article>
  );
}
