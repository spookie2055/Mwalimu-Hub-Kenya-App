import { CBC_POINTS_PER_SUBJECT, parseGradeNumber, type CbcCategory, type CbcLevel } from './cbc';
import { pointsToSubLevel, toFullSubjectName } from './meritTemplate';
import { formatGradeLabel } from './teachHelpers';

const CATEGORY_LABELS: Record<CbcCategory, string> = {
  EE: 'Exceeding Expectations',
  ME: 'Meeting Expectations',
  AE: 'Approaching Expectations',
  BE: 'Below Expectations',
};

export interface ReportCardSubjectInput {
  code: string;
  absent?: boolean;
  mark?: number | null;
  level?: string | null;
  points?: number | null;
  category?: CbcCategory | null;
}

export interface ReportCardSubjectRow {
  code: string;
  name: string;
  markLabel: string;
  levelLabel: string;
  pointsLabel: string;
  performanceLabel: string;
  category: CbcCategory | null;
  points: number | null;
  mark: number | null;
  absent: boolean;
}

export interface ReportCardTemplateData {
  examTitle: string;
  examTitleUpper: string;
  subtitle: string;
  classTeacherName: string;
  learnerName: string;
  admLabel: string;
  gradeDisplay: string;
  gradeLabel: string;
  datePrinted: string;
  assessmentLabel: string;
  photoUrl: string | null;
  subjects: ReportCardSubjectRow[];
  totalPoints: number;
  maxPoints: number;
  totalPointsLabel: string;
  meanPoints: number | null;
  meanPointsLabel: string;
  overallLevel: CbcLevel | null;
  overallPerformanceLabel: string;
  eeCount: number;
  positionInGradeLabel: string;
  positionAllGradesLabel: string | null;
  showPosition: boolean;
  levelsOnly: boolean;
  footnoteText: string;
  teacherComment: string;
  systemRemark: string;
  requirementNote: string;
  showRemarks: boolean;
  runningExamFooter: string;
}

export const REPORT_CARD_FOOTNOTE =
  'Levels: EE1 = 8 points, EE2 = 7, ME1 = 6, ME2 = 5, AE1 = 4, AE2 = 3, BE1 = 2, BE2 = 1. EE = Exceeding, ME = Meeting, AE = Approaching, BE = Below Expectations.';

export function formatReportPrintedDate(date: Date = new Date()): string {
  try {
    return date.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatCompactGradeValue(gradeLabel?: string | null): string {
  const clean = (gradeLabel ?? '').trim();
  if (!clean) return '-';
  const num = parseGradeNumber(clean);
  if (num !== null) return String(num);
  return clean;
}

export function getNextGradeLabel(gradeLabel?: string | null): string | null {
  const clean = (gradeLabel ?? '').trim();
  if (!clean) return null;
  if (/^pp\s*1$/i.test(clean)) return 'PP2';
  if (/^pp\s*2$/i.test(clean)) return 'Grade 1';
  const num = parseGradeNumber(clean);
  if (num !== null && num >= 1 && num < 12) return `Grade ${num + 1}`;
  return null;
}

function getCategoryPerformance(
  category: CbcCategory | null | undefined,
  absent: boolean,
  hasMarkOrLevel: boolean
): string {
  if (absent) return 'Absent';
  if (category && CATEGORY_LABELS[category]) return CATEGORY_LABELS[category];
  return hasMarkOrLevel ? '-' : 'Not entered';
}

function getFirstName(fullName: string): string {
  const first = (fullName || '').trim().split(/\s+/)[0];
  return first || 'The learner';
}

export function buildAutoTeacherComment(
  learnerName: string,
  counts: Record<CbcCategory, number>,
  scoredCount: number
): string {
  const first = getFirstName(learnerName);
  if (scoredCount <= 0) {
    return `${first} has no scored learning areas recorded for this assessment yet.`;
  }
  const eeRatio = counts.EE / scoredCount;
  const eeMeRatio = (counts.EE + counts.ME) / scoredCount;
  const beRatio = counts.BE / scoredCount;

  if (eeRatio >= 0.6) {
    return `${first} has exceeded expectations in most learning areas. Excellent work.`;
  }
  if (eeMeRatio >= 0.6) {
    return `${first} is meeting or exceeding expectations in most learning areas. Keep up the good work.`;
  }
  if (beRatio >= 0.5) {
    return `${first} needs close support and regular practice across key learning areas to improve.`;
  }
  return `${first} shows developing progress across learning areas. Consistent revision will help strengthen results.`;
}

export function buildSystemRemark({
  totalPoints,
  maxPoints,
  gradeLabel,
  minTotalPointsPct = 50,
  scoredCount,
}: {
  totalPoints: number;
  maxPoints: number;
  gradeLabel?: string | null;
  minTotalPointsPct?: number;
  scoredCount: number;
}): { remark: string; requirementNote: string } {
  const pct =
    Number.isFinite(minTotalPointsPct) && minTotalPointsPct > 0
      ? Math.min(100, Math.max(1, Math.round(minTotalPointsPct)))
      : 50;
  const required = maxPoints > 0 ? Math.ceil((maxPoints * pct) / 100) : 0;
  const nextGrade = getNextGradeLabel(gradeLabel);

  if (scoredCount <= 0 || maxPoints <= 0) {
    return {
      remark: 'Assessment results incomplete. Please enter all learning area marks.',
      requirementNote:
        maxPoints > 0 ? `Requirement: at least ${required} of ${maxPoints} total points (${pct}%).` : '',
    };
  }

  const met = totalPoints >= required;
  const remark = met
    ? nextGrade
      ? `Minimal requirements met. Proceed to ${nextGrade}.`
      : 'Minimal requirements met.'
    : nextGrade
    ? `Minimal requirements not met. Remedial support recommended before proceeding to ${nextGrade}.`
    : 'Minimal requirements not met. Remedial support recommended.';

  return {
    remark,
    requirementNote: `Requirement: at least ${required} of ${maxPoints} total points (${pct}%).`,
  };
}

export function buildReportCardTemplateData({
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
  levelsOnly = true,
  showPosition = true,
  showRemarks = true,
  minTotalPointsPct = 50,
  customComment,
}: {
  learnerName: string;
  adm?: string | null;
  gradeLabel?: string | null;
  examTitle: string;
  classTeacherName?: string | null;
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
}): ReportCardTemplateData {
  const cleanTitle = (examTitle || 'Assessment').trim();
  const formattedGrade = gradeLabel ? formatGradeLabel(gradeLabel) : '';
  const compactGrade = formatCompactGradeValue(gradeLabel);
  const cleanTeacher = (classTeacherName ?? '').trim();
  const cleanName = (learnerName || 'Learner').trim();
  const cleanAdm = adm && adm !== '—' ? String(adm).trim() : '-';

  const counts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
  let computedTotalPoints = 0;
  let scoredCount = 0;

  const subjectRows: ReportCardSubjectRow[] = subjects.map((subj) => {
    const levelRaw = subj.level ? String(subj.level).trim().toUpperCase() : '';
    const derivedCat: CbcCategory | null =
      subj.category ??
      (levelRaw.startsWith('EE')
        ? 'EE'
        : levelRaw.startsWith('ME')
        ? 'ME'
        : levelRaw.startsWith('AE')
        ? 'AE'
        : levelRaw.startsWith('BE')
        ? 'BE'
        : null);

    const isAbsent = Boolean(subj.absent);
    const pts = typeof subj.points === 'number' && Number.isFinite(subj.points) ? subj.points : null;
    if (!isAbsent && derivedCat) {
      counts[derivedCat] += 1;
      scoredCount += 1;
    }
    if (!isAbsent && pts !== null) {
      computedTotalPoints += pts;
    }

    const mark = typeof subj.mark === 'number' && Number.isFinite(subj.mark) ? subj.mark : null;

    return {
      code: subj.code,
      name: toFullSubjectName(subj.code),
      markLabel: isAbsent ? 'X' : mark !== null ? String(mark) : '-',
      levelLabel: isAbsent ? 'X' : levelRaw || '-',
      pointsLabel: isAbsent ? '-' : pts !== null ? String(pts) : '-',
      performanceLabel: getCategoryPerformance(derivedCat, isAbsent, Boolean(levelRaw || mark !== null)),
      category: derivedCat,
      points: pts,
      mark,
      absent: isAbsent,
    };
  });

  const finalTotalPoints =
    typeof totalPoints === 'number' && Number.isFinite(totalPoints) && totalPoints >= 0
      ? totalPoints
      : computedTotalPoints;

  const maxPoints = subjects.length * CBC_POINTS_PER_SUBJECT;
  const meanPoints = scoredCount > 0 ? finalTotalPoints / scoredCount : null;
  const meanPointsLabel = meanPoints !== null ? meanPoints.toFixed(1) : '-';
  const overallLevel = pointsToSubLevel(meanPoints);
  const overallCat = overallLevel ? (overallLevel.slice(0, 2) as CbcCategory) : null;
  const overallPerformanceLabel =
    meanPoints !== null && overallCat
      ? `Mean ${meanPointsLabel} - ${CATEGORY_LABELS[overallCat]}`
      : '-';

  const totalPointsLabel =
    maxPoints > 0 ? `${finalTotalPoints} / ${maxPoints}` : String(finalTotalPoints);

  const posInGradeLabel =
    position && cohortSize && cohortSize > 0
      ? `${position} of ${cohortSize}`
      : position
      ? String(position)
      : '-';

  const posAllGradesLabel =
    allGradesPosition && allGradesCohortSize && allGradesCohortSize > 0
      ? `${allGradesPosition} of ${allGradesCohortSize}`
      : null;

  const teacherComment =
    customComment && customComment.trim()
      ? customComment.trim()
      : buildAutoTeacherComment(cleanName, counts, scoredCount);

  const { remark, requirementNote } = buildSystemRemark({
    totalPoints: finalTotalPoints,
    maxPoints,
    gradeLabel: formattedGrade,
    minTotalPointsPct,
    scoredCount,
  });

  return {
    examTitle: cleanTitle,
    examTitleUpper: cleanTitle.toUpperCase(),
    subtitle: 'Learner Assessment Report',
    classTeacherName: cleanTeacher,
    learnerName: cleanName,
    admLabel: cleanAdm,
    gradeDisplay: compactGrade,
    gradeLabel: formattedGrade,
    datePrinted: (datePrinted || '').trim() || formatReportPrintedDate(),
    assessmentLabel: cleanTitle,
    photoUrl: photoUrl?.trim() ? photoUrl.trim() : null,
    subjects: subjectRows,
    totalPoints: finalTotalPoints,
    maxPoints,
    totalPointsLabel,
    meanPoints,
    meanPointsLabel,
    overallLevel,
    overallPerformanceLabel,
    eeCount: counts.EE,
    positionInGradeLabel: posInGradeLabel,
    positionAllGradesLabel: posAllGradesLabel,
    showPosition,
    levelsOnly,
    footnoteText: REPORT_CARD_FOOTNOTE,
    teacherComment,
    systemRemark: remark,
    requirementNote,
    showRemarks,
    runningExamFooter: cleanTitle,
  };
}
