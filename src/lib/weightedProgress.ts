import { markToCbc, type CbcCategory, type CbcLevel } from './cbc';
import type { PdfBrandInfo, PdfCell, PdfColumn, PdfReportSpec, PdfRow, PdfTone } from './pdfGenerator';
import { getExamMarksMap, type LearnerRef, type MeritRow } from './resultsHelpers';
import { formatGradeLabel, getDocIdFromPath, gradesMatch, normalizeGradeKey, sortGrades } from './teachHelpers';
import type { DocRecord } from '../types/app';

export type ExamCategory = 'exam' | 'cat' | 'quiz';
export type WeightedSourceKind = 'exam' | 'assignment';

export const EXAM_CATEGORY_LABELS: Record<ExamCategory, string> = {
  exam: 'Exam',
  cat: 'CAT',
  quiz: 'Quiz',
};

export interface WeightedComponent {
  id: string;
  sourceKind: WeightedSourceKind;
  sourceId: string;
  altSourceId?: string;
  label: string;
  type: ExamCategory;
  weightPct: number;
}

export interface WeightedProgressConfig {
  id: string;
  title: string;
  term: string;
  year: string;
  grades: string[];
  components: WeightedComponent[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface WeightedComponentContribution {
  componentId: string;
  label: string;
  type: ExamCategory;
  weightPct: number;
  rawMark: number | null;
  weightedContribution: number | null;
}

export interface WeightedSubjectResult {
  subject: string;
  finalMark: number | null;
  level: CbcLevel | null;
  points: number | null;
  category: CbcCategory | null;
  weightUsedPct: number;
  contributions: WeightedComponentContribution[];
}

export interface WeightedLearnerRow {
  learner: LearnerRef;
  position: number | null;
  totalPoints: number;
  totalMarks: number;
  meanMark: number | null;
  meanLevel: CbcLevel | null;
  subjectsWithScores: number;
  subjectResults: Record<string, WeightedSubjectResult>;
  componentMeans: Record<string, number | null>;
}

export interface WeightedClassSummary {
  gradeLabel: string;
  learnerCount: number;
  assessedCount: number;
  meanMark: number | null;
  meanLevel: CbcLevel | null;
  eeMeRatePct: number | null;
  topSubject: string | null;
  weakSubject: string | null;
}

export interface WeightedProgressReport {
  config: WeightedProgressConfig;
  participatingGrades: string[];
  excludedGrades: string[];
  subjects: string[];
  rows: WeightedLearnerRow[];
  classSummaries: WeightedClassSummary[];
  totalWeightPct: number;
  overallMeanMark: number | null;
  overallMeanLevel: CbcLevel | null;
  overallEeMeRatePct: number | null;
}

/**
 * Returns true only if the grade has at least one actual exam entry
 * (a valid numeric score OR an explicit 'A' absent marker).
 * Zero-entry grades are treated as non-participating and excluded from analysis.
 */
export function gradeHasExamParticipation(meritList: ReadonlyArray<MeritRow>): boolean {
  for (const row of meritList) {
    if (row.validCount > 0) return true;
    for (const cell of Object.values(row.scores)) {
      if (cell.absent) return true;
    }
  }
  return false;
}

/**
 * Reads an exam's explicit category, or infers one from its title for older exams.
 */
export function inferExamCategory(body: Record<string, unknown> | null | undefined): ExamCategory {
  const raw = typeof body?.category === 'string' ? body.category.trim().toLowerCase() : '';
  if (raw === 'cat') return 'cat';
  if (raw === 'quiz') return 'quiz';
  if (raw === 'exam') return 'exam';

  const title = String(body?.title ?? body?.name ?? '').toLowerCase();
  if (/\bcat\b|\bcontinuous\s+assessment\b|\bmid[\s-]?term\b/.test(title)) return 'cat';
  if (/\bquiz\b|\bclass\s+test\b|\bweekly\s+test\b|\bassignment\b/.test(title)) return 'quiz';
  return 'exam';
}

export function normalizeExamCategory(raw: unknown): ExamCategory {
  if (typeof raw !== 'string') return 'exam';
  const v = raw.trim().toLowerCase();
  if (v === 'cat') return 'cat';
  if (v === 'quiz') return 'quiz';
  return 'exam';
}

/**
 * Distributes 100% evenly across components, ensuring exact sum = 100.
 */
export function balanceComponentWeights(
  components: ReadonlyArray<WeightedComponent>
): WeightedComponent[] {
  const n = components.length;
  if (n === 0) return [];
  const base = Math.floor(100 / n);
  let remainder = 100 - base * n;
  return components.map((c) => {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    return { ...c, weightPct: base + extra };
  });
}

/**
 * Applies the standard 60% Exam / 30% CAT / 10% Quiz preset proportionally across
 * whatever categories are present in the linked list, always summing strictly to 100.
 */
export function applyStandardCbcPreset(
  components: ReadonlyArray<WeightedComponent>
): WeightedComponent[] {
  if (components.length === 0) return [];

  const targetPool: Record<ExamCategory, number> = {
    exam: 60,
    cat: 30,
    quiz: 10,
  };

  const groups: Record<ExamCategory, WeightedComponent[]> = {
    exam: [],
    cat: [],
    quiz: [],
  };
  for (const c of components) {
    groups[c.type].push(c);
  }

  const activeTypes = (['exam', 'cat', 'quiz'] as const).filter((t) => groups[t].length > 0);
  if (activeTypes.length === 1) {
    return balanceComponentWeights(components);
  }

  const totalTarget = activeTypes.reduce((sum, t) => sum + targetPool[t], 0);
  const exactById = new Map<string, number>();

  for (const t of activeTypes) {
    const pool = (targetPool[t] / totalTarget) * 100;
    const each = pool / groups[t].length;
    for (const c of groups[t]) {
      exactById.set(c.id, each);
    }
  }

  // Largest remainder rounding so sum is guaranteed to equal 100
  const floored = components.map((c) => {
    const exact = exactById.get(c.id) ?? 0;
    const floorVal = Math.floor(exact);
    return { id: c.id, floorVal, rem: exact - floorVal };
  });

  let remaining = 100 - floored.reduce((sum, item) => sum + item.floorVal, 0);
  const order = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < order.length && remaining > 0; i += 1) {
    order[i].floorVal += 1;
    remaining -= 1;
  }

  const finalMap = new Map(floored.map((item) => [item.id, item.floorVal]));
  return components.map((c) => ({ ...c, weightPct: finalMap.get(c.id) ?? 0 }));
}

export function getTotalWeightPct(components: ReadonlyArray<WeightedComponent>): number {
  const sum = components.reduce((acc, c) => acc + (Number.isFinite(c.weightPct) ? c.weightPct : 0), 0);
  return Math.round(sum * 10) / 10;
}

/**
 * Extracts normalized percentage marks per learner/subject for a given assignment/quiz doc
 * from its graded submissions.
 */
export function buildAssignmentMarksByLearner(
  assignmentDoc: DocRecord<Record<string, unknown>>,
  submissionDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  learners: ReadonlyArray<LearnerRef>
): Map<string, Record<string, number>> {
  const result = new Map<string, Record<string, number>>();
  const asgId = getDocIdFromPath(assignmentDoc.path);
  const altAsgId = String(assignmentDoc.body?.id ?? asgId);
  const subj = String(assignmentDoc.body?.subj ?? '').trim().toUpperCase();
  if (!subj) return result;

  const byId = new Map<string, LearnerRef>();
  const byAdm = new Map<string, LearnerRef>();
  for (const l of learners) {
    byId.set(l.id, l);
    if (l.adm && l.adm !== '—') {
      byAdm.set(l.adm.trim().toLowerCase(), l);
    }
  }

  for (const sub of submissionDocs) {
    const sb = sub.body ?? {};
    const subAsgId = String(sb.assignmentId ?? '').trim();
    if (!subAsgId || (subAsgId !== asgId && subAsgId !== altAsgId)) continue;

    let pct: number | null = null;
    if (typeof sb.percentage === 'number' && Number.isFinite(sb.percentage)) {
      pct = Math.max(0, Math.min(100, sb.percentage));
    } else if (typeof sb.totalScore === 'number' && Number.isFinite(sb.totalScore)) {
      const maxScore = Number(sb.maxScore ?? 0);
      if (Number.isFinite(maxScore) && maxScore > 0) {
        pct = Math.max(0, Math.min(100, (sb.totalScore / maxScore) * 100));
      }
    }
    if (pct === null) continue;

    const rawLid = String(sb.learnerId ?? '').trim();
    const rawAdm = String(sb.adm ?? '').trim().toLowerCase();
    const matchedLearner = byId.get(rawLid) ?? (rawAdm ? byAdm.get(rawAdm) : undefined);
    const key = matchedLearner?.id ?? rawLid;
    if (!key) continue;

    const prev = result.get(key) ?? {};
    prev[subj] = Math.round(pct * 10) / 10;
    result.set(key, prev);
  }

  return result;
}

/**
 * Helper to build a lookup map of examId -> learnerId -> { [SUBJECT]: numericMark }.
 */
export function buildExamScoresBySource(
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>
): Map<string, Map<string, Record<string, number>>> {
  const out = new Map<string, Map<string, Record<string, number>>>();
  for (const exam of examDocs) {
    const examId = String(exam.body?.id ?? getDocIdFromPath(exam.path));
    const altId = getDocIdFromPath(exam.path);
    const mMap = getExamMarksMap(markDocs, examId, altId);
    const perLearner = new Map<string, Record<string, number>>();
    for (const [learnerId, doc] of mMap.entries()) {
      const vObj =
        doc.body?.v && typeof doc.body.v === 'object'
          ? (doc.body.v as Record<string, unknown>)
          : {};
      const parsed: Record<string, number> = {};
      for (const [subjKey, rawVal] of Object.entries(vObj)) {
        const cbc = markToCbc(rawVal);
        if (cbc) {
          parsed[subjKey.trim().toUpperCase()] = cbc.mark;
        }
      }
      if (Object.keys(parsed).length > 0) {
        perLearner.set(learnerId, parsed);
      }
    }
    out.set(examId, perLearner);
    if (altId && altId !== examId) {
      out.set(altId, perLearner);
    }
  }
  return out;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Computes a complete weighted end-of-term / end-of-year progress report across linked
 * exams, CATs, and in-class quizzes/assignments.
 * Any class/grade with zero entries across all linked components is automatically excluded.
 */
export function computeWeightedProgress({
  config,
  learners,
  examScoresById,
  assignmentScoresById,
  gradeFilter,
  subjectFilter,
}: {
  config: WeightedProgressConfig;
  learners: ReadonlyArray<LearnerRef>;
  examScoresById: Map<string, Map<string, Record<string, number>>>;
  assignmentScoresById?: Map<string, Map<string, Record<string, number>>>;
  gradeFilter?: string | null;
  subjectFilter?: string | null;
}): WeightedProgressReport {
  const activeComponents = config.components.filter((c) => c.weightPct > 0);
  const totalWeightPct = getTotalWeightPct(activeComponents);

  // Determine candidate grades
  const candidateMap = new Map<string, string>();
  const addCandidate = (g: string) => {
    const norm = normalizeGradeKey(g);
    if (norm && !candidateMap.has(norm)) {
      candidateMap.set(norm, formatGradeLabel(g));
    }
  };

  if (config.grades.length > 0) {
    config.grades.forEach(addCandidate);
  } else {
    learners.forEach((l) => {
      if (l.grade) addCandidate(l.grade);
    });
  }
  const allCandidateGrades = sortGrades(Array.from(candidateMap.values()));

  const getComponentLearnerScores = (
    comp: WeightedComponent,
    learnerId: string
  ): Record<string, number> | undefined => {
    if (comp.sourceKind === 'assignment') {
      return (
        assignmentScoresById?.get(comp.sourceId)?.get(learnerId) ??
        (comp.altSourceId ? assignmentScoresById?.get(comp.altSourceId)?.get(learnerId) : undefined)
      );
    }
    return (
      examScoresById.get(comp.sourceId)?.get(learnerId) ??
      (comp.altSourceId ? examScoresById.get(comp.altSourceId)?.get(learnerId) : undefined)
    );
  };

  // Determine which candidate grades actually have at least one score across linked components
  const participatingGrades: string[] = [];
  const excludedGrades: string[] = [];

  for (const gradeLabel of allCandidateGrades) {
    const gLearners = learners.filter((l) => gradesMatch(l.grade, gradeLabel));
    let hasEntry = false;
    for (const l of gLearners) {
      if (hasEntry) break;
      for (const comp of activeComponents) {
        const sc = getComponentLearnerScores(comp, l.id);
        if (sc && Object.keys(sc).length > 0) {
          hasEntry = true;
          break;
        }
      }
    }
    if (hasEntry) {
      participatingGrades.push(gradeLabel);
    } else {
      excludedGrades.push(gradeLabel);
    }
  }

  // Apply optional gradeFilter only against participating grades
  const targetGrades =
    gradeFilter && gradeFilter !== 'all'
      ? participatingGrades.filter((g) => gradesMatch(g, gradeFilter))
      : participatingGrades;

  const targetLearners = learners.filter((l) =>
    targetGrades.some((g) => gradesMatch(l.grade, g))
  );

  // Discover all subjects with any score across linked components for target learners
  const subjectSet = new Set<string>();
  for (const l of targetLearners) {
    for (const comp of activeComponents) {
      const sc = getComponentLearnerScores(comp, l.id);
      if (!sc) continue;
      for (const subj of Object.keys(sc)) {
        if (sc[subj] !== undefined && Number.isFinite(sc[subj])) {
          subjectSet.add(subj.trim().toUpperCase());
        }
      }
    }
  }

  const allSubjects = Array.from(subjectSet).sort((a, b) => a.localeCompare(b));
  const normalizedSubjectFilter =
    subjectFilter && subjectFilter !== 'all' ? subjectFilter.trim().toUpperCase() : null;
  const activeSubjects = normalizedSubjectFilter
    ? allSubjects.filter((s) => s === normalizedSubjectFilter)
    : allSubjects;

  const scoredRows: Omit<WeightedLearnerRow, 'position'>[] = [];
  const emptyRows: Omit<WeightedLearnerRow, 'position'>[] = [];

  for (const learner of targetLearners) {
    const subjectResults: Record<string, WeightedSubjectResult> = {};
    let totalPoints = 0;
    let totalMarks = 0;
    let subjectsWithScores = 0;

    for (const subj of activeSubjects) {
      let weightedSum = 0;
      let weightUsed = 0;
      const contributions: WeightedComponentContribution[] = [];

      for (const comp of activeComponents) {
        const sc = getComponentLearnerScores(comp, learner.id);
        const rawMark =
          sc && typeof sc[subj] === 'number' && Number.isFinite(sc[subj]) ? sc[subj] : null;
        if (rawMark !== null) {
          const contribution = (rawMark * comp.weightPct) / 100;
          weightedSum += rawMark * comp.weightPct;
          weightUsed += comp.weightPct;
          contributions.push({
            componentId: comp.id,
            label: comp.label,
            type: comp.type,
            weightPct: comp.weightPct,
            rawMark: round1(rawMark),
            weightedContribution: round1(contribution),
          });
        } else {
          contributions.push({
            componentId: comp.id,
            label: comp.label,
            type: comp.type,
            weightPct: comp.weightPct,
            rawMark: null,
            weightedContribution: null,
          });
        }
      }

      if (weightUsed > 0) {
        const finalMark = round1(weightedSum / weightUsed);
        const cbc = markToCbc(Math.round(finalMark));
        subjectResults[subj] = {
          subject: subj,
          finalMark,
          level: cbc?.level ?? null,
          points: cbc?.points ?? null,
          category: cbc?.category ?? null,
          weightUsedPct: round1(weightUsed),
          contributions,
        };
        if (cbc) {
          totalPoints += cbc.points;
        }
        totalMarks += finalMark;
        subjectsWithScores += 1;
      }
    }

    // Per-component mean mark across the active subjects for quick breakdown display
    const componentMeans: Record<string, number | null> = {};
    for (const comp of activeComponents) {
      const sc = getComponentLearnerScores(comp, learner.id);
      if (!sc) {
        componentMeans[comp.id] = null;
        continue;
      }
      const vals: number[] = [];
      for (const subj of activeSubjects) {
        const m = sc[subj];
        if (typeof m === 'number' && Number.isFinite(m)) {
          vals.push(m);
        }
      }
      componentMeans[comp.id] =
        vals.length > 0 ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    }

    const meanMark = subjectsWithScores > 0 ? round1(totalMarks / subjectsWithScores) : null;
    const meanCbc = meanMark !== null ? markToCbc(Math.round(meanMark)) : null;

    const row: Omit<WeightedLearnerRow, 'position'> = {
      learner,
      totalPoints,
      totalMarks: round1(totalMarks),
      meanMark,
      meanLevel: meanCbc?.level ?? null,
      subjectsWithScores,
      subjectResults,
      componentMeans,
    };

    if (subjectsWithScores > 0) {
      scoredRows.push(row);
    } else {
      emptyRows.push(row);
    }
  }

  // Tie-aware ranking: totalPoints desc, then meanMark desc, then learner name asc
  scoredRows.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    const am = a.meanMark ?? -1;
    const bm = b.meanMark ?? -1;
    if (bm !== am) return bm - am;
    return a.learner.name.localeCompare(b.learner.name);
  });

  const rankedRows: WeightedLearnerRow[] = [];
  for (let i = 0; i < scoredRows.length; i += 1) {
    const curr = scoredRows[i];
    let position = i + 1;
    if (i > 0) {
      const prev = rankedRows[i - 1];
      if (prev.totalPoints === curr.totalPoints && prev.meanMark === curr.meanMark) {
        position = prev.position ?? i + 1;
      }
    }
    rankedRows.push({ ...curr, position });
  }
  for (const r of emptyRows) {
    rankedRows.push({ ...r, position: null });
  }

  // Build participating class summaries (only participating grades with actual entries)
  const classSummaries: WeightedClassSummary[] = [];
  for (const gradeLabel of participatingGrades) {
    const gLearners = learners.filter((l) => gradesMatch(l.grade, gradeLabel));
    const gRows = rankedRows.filter((r) => gradesMatch(r.learner.grade, gradeLabel));
    const assessedRows = gRows.filter((r) => r.subjectsWithScores > 0);
    if (assessedRows.length === 0) continue;

    const meanVals = assessedRows
      .map((r) => r.meanMark)
      .filter((v): v is number => v !== null);
    const gMean =
      meanVals.length > 0 ? round1(meanVals.reduce((a, b) => a + b, 0) / meanVals.length) : null;
    const gMeanCbc = gMean !== null ? markToCbc(Math.round(gMean)) : null;

    let eeMeCount = 0;
    let totalSubjEntries = 0;
    const subjMeans = new Map<string, { sum: number; count: number }>();
    for (const row of assessedRows) {
      for (const [subj, sr] of Object.entries(row.subjectResults)) {
        if (sr.finalMark === null) continue;
        totalSubjEntries += 1;
        if (sr.category === 'EE' || sr.category === 'ME') eeMeCount += 1;
        const agg = subjMeans.get(subj) ?? { sum: 0, count: 0 };
        agg.sum += sr.finalMark;
        agg.count += 1;
        subjMeans.set(subj, agg);
      }
    }

    const sortedSubjs = Array.from(subjMeans.entries())
      .map(([subj, agg]) => ({ subj, avg: agg.sum / agg.count }))
      .sort((a, b) => b.avg - a.avg);

    classSummaries.push({
      gradeLabel,
      learnerCount: gLearners.length,
      assessedCount: assessedRows.length,
      meanMark: gMean,
      meanLevel: gMeanCbc?.level ?? null,
      eeMeRatePct:
        totalSubjEntries > 0 ? round1((eeMeCount / totalSubjEntries) * 100) : null,
      topSubject: sortedSubjs[0]?.subj ?? null,
      weakSubject:
        sortedSubjs.length > 1 ? sortedSubjs[sortedSubjs.length - 1]?.subj ?? null : null,
    });
  }

  const allAssessed = rankedRows.filter((r) => r.subjectsWithScores > 0 && r.meanMark !== null);
  const overallMeanMark =
    allAssessed.length > 0
      ? round1(
          allAssessed.reduce((sum, r) => sum + (r.meanMark ?? 0), 0) / allAssessed.length
        )
      : null;
  const overallMeanLevel =
    overallMeanMark !== null ? markToCbc(Math.round(overallMeanMark))?.level ?? null : null;

  let overallEeMe = 0;
  let overallEntries = 0;
  for (const r of allAssessed) {
    for (const sr of Object.values(r.subjectResults)) {
      if (sr.finalMark === null) continue;
      overallEntries += 1;
      if (sr.category === 'EE' || sr.category === 'ME') overallEeMe += 1;
    }
  }

  return {
    config,
    participatingGrades,
    excludedGrades,
    subjects: allSubjects,
    rows: rankedRows,
    classSummaries,
    totalWeightPct,
    overallMeanMark,
    overallMeanLevel,
    overallEeMeRatePct: overallEntries > 0 ? round1((overallEeMe / overallEntries) * 100) : null,
  };
}

function levelToPdfTone(level: CbcLevel | null): PdfTone {
  if (!level) return 'muted';
  if (level.startsWith('EE')) return 'ee';
  if (level.startsWith('ME')) return 'me';
  if (level.startsWith('AE')) return 'ae';
  return 'be';
}

export function buildWeightedProgressPdfSpec({
  report,
  brand,
  levelsOnly,
  scopeLabel,
}: {
  report: WeightedProgressReport;
  brand: PdfBrandInfo;
  levelsOnly: boolean;
  scopeLabel?: string;
}): PdfReportSpec {
  const { config, rows, classSummaries, excludedGrades } = report;
  const activeComponents = config.components.filter((c) => c.weightPct > 0);
  const assessedCount = rows.filter((r) => r.subjectsWithScores > 0).length;

  const weightColumns: PdfColumn[] = [
    { header: 'Linked Assessment', align: 'left', weight: 2.5 },
    { header: 'Type', align: 'center', weight: 0.9 },
    { header: 'Weight', align: 'right', weight: 0.9 },
  ];
  const weightRows: PdfRow[] = activeComponents.map((c) => ({
    cells: [
      c.label,
      EXAM_CATEGORY_LABELS[c.type],
      { text: `${c.weightPct}%`, bold: true, tone: 'primary' },
    ],
  }));

  const learnerColumns: PdfColumn[] = [
    { header: 'Pos', align: 'center', weight: 0.55 },
    { header: 'Learner', align: 'left', weight: 2.2 },
    { header: 'Adm', align: 'center', weight: 0.9 },
    { header: 'Class', align: 'center', weight: 1.0 },
    ...activeComponents.map((c) => ({
      header: `${c.label.slice(0, 12)} (${c.weightPct}%)`,
      align: 'center' as const,
      weight: 1.15,
    })),
    ...(levelsOnly
      ? []
      : [{ header: 'Final %', align: 'center' as const, weight: 0.9 }]),
    { header: 'Level', align: 'center', weight: 0.8 },
    { header: 'Pts', align: 'center', weight: 0.7 },
  ];

  const learnerRows: PdfRow[] = rows.map((row) => {
    const highlight =
      row.position === 1
        ? 'gold'
        : row.position === 2
        ? 'silver'
        : row.position === 3
        ? 'bronze'
        : undefined;

    const compCells: Array<string | PdfCell> = activeComponents.map((c) => {
      const m = row.componentMeans[c.id];
      if (m === null || m === undefined) return { text: '—', tone: 'muted' };
      if (levelsOnly) {
        const lvl = markToCbc(Math.round(m))?.level ?? '—';
        return { text: lvl, tone: levelToPdfTone(markToCbc(Math.round(m))?.level ?? null) };
      }
      return `${m.toFixed(1)}%`;
    });

    const finalCells: Array<string | PdfCell> = levelsOnly
      ? []
      : [
          row.meanMark !== null
            ? { text: `${row.meanMark.toFixed(1)}%`, bold: true, tone: 'navy' }
            : { text: '—', tone: 'muted' },
        ];

    return {
      highlight,
      cells: [
        row.position !== null ? String(row.position) : '—',
        { text: row.learner.name, bold: true },
        row.learner.adm,
        formatGradeLabel(row.learner.grade),
        ...compCells,
        ...finalCells,
        {
          text: row.meanLevel ?? '—',
          bold: true,
          tone: levelToPdfTone(row.meanLevel),
        },
        row.subjectsWithScores > 0 ? String(row.totalPoints) : '—',
      ],
    };
  });

  const sections: PdfReportSpec['sections'] = [
    {
      kind: 'stats',
      items: [
        { label: 'Term / Year', value: `${config.term} ${config.year}` },
        { label: 'Classes Assessed', value: String(report.participatingGrades.length) },
        { label: 'Learners Assessed', value: String(assessedCount) },
        {
          label: 'Overall Mean',
          value:
            !levelsOnly && report.overallMeanMark !== null
              ? `${report.overallMeanMark.toFixed(1)}% (${report.overallMeanLevel ?? '—'})`
              : report.overallMeanLevel ?? '—',
        },
        {
          label: 'EE + ME Rate',
          value:
            report.overallEeMeRatePct !== null ? `${report.overallEeMeRatePct.toFixed(1)}%` : '—',
        },
      ],
    },
    {
      kind: 'table',
      title: `Assessment Weighting (Total ${report.totalWeightPct}%)`,
      columns: weightColumns,
      rows: weightRows,
    },
  ];

  if (classSummaries.length > 0) {
    sections.push({
      kind: 'table',
      title: 'Participating Class Summary',
      columns: [
        { header: 'Class', align: 'left', weight: 1.4 },
        { header: 'Assessed', align: 'center', weight: 0.9 },
        ...(levelsOnly ? [] : [{ header: 'Mean %', align: 'center' as const, weight: 0.9 }]),
        { header: 'Level', align: 'center', weight: 0.8 },
        { header: 'EE+ME %', align: 'center', weight: 0.9 },
        { header: 'Top Subj', align: 'center', weight: 0.9 },
        { header: 'Focus Subj', align: 'center', weight: 0.9 },
      ],
      rows: classSummaries.map((cs) => ({
        cells: [
          { text: cs.gradeLabel, bold: true },
          `${cs.assessedCount}/${cs.learnerCount}`,
          ...(levelsOnly
            ? []
            : [cs.meanMark !== null ? `${cs.meanMark.toFixed(1)}%` : '—']),
          { text: cs.meanLevel ?? '—', bold: true, tone: levelToPdfTone(cs.meanLevel) },
          cs.eeMeRatePct !== null ? `${cs.eeMeRatePct.toFixed(1)}%` : '—',
          cs.topSubject ?? '—',
          cs.weakSubject ?? '—',
        ],
      })),
    });
  }

  sections.push({
    kind: 'table',
    title: scopeLabel
      ? `Final Weighted Progress Results — ${scopeLabel}`
      : 'Final Weighted Progress Results',
    columns: learnerColumns,
    rows: learnerRows,
  });

  if (excludedGrades.length > 0 || config.notes?.trim()) {
    const noteLines: string[] = [];
    if (excludedGrades.length > 0) {
      noteLines.push(
        `Non-participating classes (zero entries, excluded from analysis): ${excludedGrades.join(', ')}.`
      );
    }
    if (config.notes?.trim()) {
      noteLines.push(config.notes.trim());
    }
    sections.push({
      kind: 'note',
      title: 'Notes',
      lines: noteLines,
    });
  }

  return {
    brand,
    reportTitle: config.title || 'Weighted Progress Report',
    subtitle: `${config.term} ${config.year}${scopeLabel ? ` · ${scopeLabel}` : ''} · ${activeComponents
      .map((c) => `${c.weightPct}% ${EXAM_CATEGORY_LABELS[c.type]}`)
      .join(' + ')}`,
    footerNote: `Weighted End-of-Term / End-of-Year Progress Report · Generated ${new Date().toLocaleDateString('en-KE')}`,
    orientation: 'landscape',
    sections,
  };
}
