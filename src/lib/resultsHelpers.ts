import {
  computeMean,
  getSubjectsForGrade,
  markToCbc,
  rankByMark,
  type CbcCategory,
  type CbcLevel,
  type RankedEntry,
} from './cbc';
import {
  getDocIdFromPath,
  getLearnerIdFromPath,
  gradesMatch,
  isLearnerArchived,
} from './teachHelpers';
import type { DocRecord } from '../types/app';

export interface LearnerRef {
  id: string;
  name: string;
  adm: string;
  grade: string;
}

export interface SubjectScoreCell {
  raw: unknown;
  mark: number | null;
  level: CbcLevel | null;
  points: number | null;
  category: CbcCategory | null;
  absent: boolean;
}

export interface MeritRow {
  learner: LearnerRef;
  position: number | null;
  totalPoints: number;
  totalMarks: number;
  meanMark: number | null;
  meanLevel: CbcLevel | null;
  validCount: number;
  scores: Record<string, SubjectScoreCell>;
}

export interface SubjectAnalysisRow {
  subject: string;
  satCount: number;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: CbcLevel | null;
  counts: Record<CbcCategory, number>;
  prevMeanMark: number | null;
  prevMeanPoints: number | null;
  markDelta: number | null;
  pointsDelta: number | null;
}

export function extractGradeLearners(
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  grade: string
): LearnerRef[] {
  return learnerDocs
    .filter(
      (doc) =>
        !isLearnerArchived(doc.body) &&
        gradesMatch(doc.body?.grade ? String(doc.body.grade) : '', grade)
    )
    .map((doc) => {
      const body = doc.body ?? {};
      return {
        id: getLearnerIdFromPath(doc.path, body),
        name: String(body.name ?? 'Unnamed'),
        adm: body.adm ? String(body.adm) : '—',
        grade: String(body.grade ?? grade),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getExamMarksMap(
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  examId: string,
  altExamId?: string
): Map<string, DocRecord<Record<string, unknown>>> {
  const map = new Map<string, DocRecord<Record<string, unknown>>>();
  const ids = Array.from(new Set([examId, altExamId].filter((v): v is string => Boolean(v && v.trim()))));
  if (ids.length === 0) return map;

  for (const doc of markDocs) {
    const bodyExam = doc.body?.e ? String(doc.body.e).trim() : '';
    let matchedPrefix: string | null = null;
    for (const id of ids) {
      const prefix = `marks/${id}__`;
      if (doc.path.startsWith(prefix)) {
        matchedPrefix = prefix;
        break;
      }
    }
    const matchesBodyExam = bodyExam !== '' && ids.includes(bodyExam);
    if (!matchedPrefix && !matchesBodyExam) continue;

    const suffixId = matchedPrefix
      ? doc.path.slice(matchedPrefix.length)
      : doc.path.includes('__')
      ? doc.path.split('__').slice(1).join('__')
      : getDocIdFromPath(doc.path);
    const learnerId = String(doc.body?.l ?? suffixId);
    if (learnerId) {
      map.set(learnerId, doc);
    }
  }
  return map;
}

export function resolveGradeSubjects(
  grade: string,
  learners: ReadonlyArray<LearnerRef>,
  examMarksMap: Map<string, DocRecord<Record<string, unknown>>>,
  examSubjects?: ReadonlyArray<string> | null
): string[] {
  const explicitList = Array.isArray(examSubjects)
    ? examSubjects.map((s) => String(s).trim()).filter(Boolean)
    : [];

  if (explicitList.length > 0) {
    const allowedUpper = new Set(explicitList.map((s) => s.toUpperCase()));
    const base = getSubjectsForGrade(grade, []);
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const s of base) {
      if (allowedUpper.has(s.toUpperCase()) && !seen.has(s)) {
        seen.add(s);
        ordered.push(s);
      }
    }
    for (const s of explicitList) {
      if (!seen.has(s)) {
        seen.add(s);
        ordered.push(s);
      }
    }
    return ordered;
  }

  const relevantMarksDocs: DocRecord<Record<string, unknown>>[] = [];
  for (const learner of learners) {
    const mDoc = examMarksMap.get(learner.id);
    if (mDoc) relevantMarksDocs.push(mDoc);
  }

  const base = getSubjectsForGrade(grade, relevantMarksDocs);
  const seen = new Set(base);
  const result = [...base];

  for (const doc of relevantMarksDocs) {
    const v = doc.body?.v;
    if (!v || typeof v !== 'object') continue;
    for (const key of Object.keys(v as Record<string, unknown>)) {
      const trimmed = key.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }

  return result;
}

/**
 * Builds the grade merit list ranked by total points descending, then total marks descending.
 * Equal (totalPoints, totalMarks) share a position. Learners with no valid marks are ranked last.
 */
export function buildMeritList(
  learners: ReadonlyArray<LearnerRef>,
  subjects: ReadonlyArray<string>,
  examMarksMap: Map<string, DocRecord<Record<string, unknown>>>
): MeritRow[] {
  const scored: Omit<MeritRow, 'position'>[] = [];
  const noMarks: Omit<MeritRow, 'position'>[] = [];

  for (const learner of learners) {
    const markDoc = examMarksMap.get(learner.id);
    const vObj =
      markDoc?.body?.v && typeof markDoc.body.v === 'object'
        ? (markDoc.body.v as Record<string, unknown>)
        : {};

    const scores: Record<string, SubjectScoreCell> = {};
    const rawMarks: unknown[] = [];
    let totalPoints = 0;
    let totalMarks = 0;
    let validCount = 0;

    for (const subj of subjects) {
      const raw = vObj[subj];
      rawMarks.push(raw);
      const cbc = markToCbc(raw);
      const isExplicitAbsent =
        typeof raw === 'string' && raw.trim().toUpperCase() === 'A';

      if (cbc) {
        totalPoints += cbc.points;
        totalMarks += cbc.mark;
        validCount += 1;
        scores[subj] = {
          raw,
          mark: cbc.mark,
          level: cbc.level,
          points: cbc.points,
          category: cbc.category,
          absent: false,
        };
      } else {
        scores[subj] = {
          raw,
          mark: null,
          level: null,
          points: null,
          category: null,
          absent: isExplicitAbsent,
        };
      }
    }

    const meanMark = computeMean(rawMarks);
    const meanCbc = meanMark !== null ? markToCbc(Math.round(meanMark)) : null;

    const row: Omit<MeritRow, 'position'> = {
      learner,
      totalPoints,
      totalMarks,
      meanMark,
      meanLevel: meanCbc?.level ?? null,
      validCount,
      scores,
    };

    if (validCount > 0) {
      scored.push(row);
    } else {
      noMarks.push(row);
    }
  }

  scored.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
    return a.learner.name.localeCompare(b.learner.name);
  });

  const result: MeritRow[] = [];
  let currentPos = 0;
  let prevPts: number | null = null;
  let prevMarks: number | null = null;

  for (let i = 0; i < scored.length; i += 1) {
    const item = scored[i];
    if (
      prevPts === null ||
      item.totalPoints !== prevPts ||
      item.totalMarks !== prevMarks
    ) {
      currentPos = i + 1;
      prevPts = item.totalPoints;
      prevMarks = item.totalMarks;
    }
    result.push({ ...item, position: currentPos });
  }

  const lastPosition = scored.length > 0 ? scored.length + 1 : null;
  for (const item of noMarks) {
    result.push({ ...item, position: lastPosition });
  }

  return result;
}

export function buildSubjectRanking(
  learners: ReadonlyArray<LearnerRef>,
  subject: string,
  examMarksMap: Map<string, DocRecord<Record<string, unknown>>>
): RankedEntry<LearnerRef>[] {
  return rankByMark(learners, (learner) => {
    const markDoc = examMarksMap.get(learner.id);
    const vObj =
      markDoc?.body?.v && typeof markDoc.body.v === 'object'
        ? (markDoc.body.v as Record<string, unknown>)
        : {};
    return vObj[subject];
  });
}

function computeSubjectStats(
  learners: ReadonlyArray<LearnerRef>,
  subject: string,
  examMarksMap: Map<string, DocRecord<Record<string, unknown>>>
): {
  satCount: number;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: CbcLevel | null;
  counts: Record<CbcCategory, number>;
} {
  const counts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
  const rawList: unknown[] = [];
  let pointsSum = 0;
  let satCount = 0;

  for (const learner of learners) {
    const markDoc = examMarksMap.get(learner.id);
    const vObj =
      markDoc?.body?.v && typeof markDoc.body.v === 'object'
        ? (markDoc.body.v as Record<string, unknown>)
        : {};
    const raw = vObj[subject];
    rawList.push(raw);
    const cbc = markToCbc(raw);
    if (cbc) {
      counts[cbc.category] += 1;
      pointsSum += cbc.points;
      satCount += 1;
    }
  }

  const meanMark = computeMean(rawList);
  const meanPoints = satCount > 0 ? pointsSum / satCount : null;
  const meanLevel = meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;

  return { satCount, meanMark, meanPoints, meanLevel, counts };
}

export function buildSubjectAnalysis(
  learners: ReadonlyArray<LearnerRef>,
  subjects: ReadonlyArray<string>,
  currentMarksMap: Map<string, DocRecord<Record<string, unknown>>>,
  prevMarksMap: Map<string, DocRecord<Record<string, unknown>>> | null
): SubjectAnalysisRow[] {
  return subjects.map((subject) => {
    const current = computeSubjectStats(learners, subject, currentMarksMap);
    const prev = prevMarksMap
      ? computeSubjectStats(learners, subject, prevMarksMap)
      : null;

    const markDelta =
      current.meanMark !== null && prev?.meanMark !== null && prev?.meanMark !== undefined
        ? current.meanMark - prev.meanMark
        : null;

    const pointsDelta =
      current.meanPoints !== null &&
      prev?.meanPoints !== null &&
      prev?.meanPoints !== undefined
        ? current.meanPoints - prev.meanPoints
        : null;

    return {
      subject,
      satCount: current.satCount,
      meanMark: current.meanMark,
      meanPoints: current.meanPoints,
      meanLevel: current.meanLevel,
      counts: current.counts,
      prevMeanMark: prev?.meanMark ?? null,
      prevMeanPoints: prev?.meanPoints ?? null,
      markDelta,
      pointsDelta,
    };
  });
}

export function getSafeBadgeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function getExamTimestamp(doc: DocRecord<Record<string, unknown>>): number {
  const raw = doc.body?.created ?? doc.body?.created_at ?? doc.body?.date;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ts = Date.parse(raw.trim());
    if (Number.isFinite(ts)) return ts;
  }
  return 0;
}

export type ExamVisibility = 'draft' | 'teachers' | 'all';

export function getExamVisibility(
  body: Record<string, unknown> | null | undefined
): ExamVisibility {
  const raw = String(body?.vis ?? '').trim().toLowerCase();
  if (raw === 'all' || raw === 'teachers') {
    return raw;
  }
  if (raw === 'draft') {
    // If an exam is already published/closed and visibility was never explicitly
    // locked to Draft by the head teacher, treat it as released ('all').
    if (body?.closed === true && body?.visExplicit !== true) {
      return 'all';
    }
    return 'draft';
  }
  if (body?.closed === true) {
    return 'all';
  }
  return 'draft';
}

export function isExamVisibleToTeacher(
  body: Record<string, unknown> | null | undefined,
  headTeacher: boolean
): boolean {
  if (headTeacher) return true;
  const vis = getExamVisibility(body);
  return vis === 'teachers' || vis === 'all';
}

export function isExamVisibleToLearner(
  body: Record<string, unknown> | null | undefined
): boolean {
  return body?.closed === true && getExamVisibility(body) === 'all';
}

export interface ExamApprovalInfo {
  publishedBy: string;
  publishedAt: string;
  publishedDateLabel: string;
  publishedSignature: string | null;
}

export function getExamApprovalInfo(
  body: Record<string, unknown> | null | undefined
): ExamApprovalInfo | null {
  if (!body || body.closed !== true) return null;
  const by = typeof body.publishedBy === 'string' ? body.publishedBy.trim() : '';
  if (!by) return null;

  const rawDate =
    typeof body.publishedAt === 'string' && body.publishedAt.trim()
      ? body.publishedAt.trim()
      : typeof body.closed_at === 'string' && body.closed_at.trim()
      ? body.closed_at.trim()
      : '';

  let dateLabel = '';
  if (rawDate) {
    const parsed = Date.parse(rawDate);
    if (Number.isFinite(parsed)) {
      dateLabel = new Date(parsed).toLocaleDateString('en-KE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  if (!dateLabel) {
    dateLabel = new Date().toLocaleDateString('en-KE', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  const sig = getSafeBadgeUrl(body.publishedSignature);
  return {
    publishedBy: by,
    publishedAt: rawDate,
    publishedDateLabel: dateLabel,
    publishedSignature: sig,
  };
}

function parseRpcSubjectCell(raw: unknown): SubjectScoreCell {
  if (raw === null || raw === undefined || raw === '') {
    return {
      raw,
      mark: null,
      level: null,
      points: null,
      category: null,
      absent: false,
    };
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const candidateMark = obj.mark ?? obj.score ?? obj.val ?? obj.v;
    const candidateLevel = typeof obj.level === 'string' ? obj.level.trim() : null;
    const cbc = markToCbc(candidateMark);
    if (cbc) {
      return {
        raw: candidateMark,
        mark: cbc.mark,
        level: cbc.level,
        points: cbc.points,
        category: cbc.category,
        absent: false,
      };
    }
    const isAbsent =
      obj.absent === true ||
      (typeof candidateMark === 'string' && candidateMark.trim().toUpperCase() === 'A') ||
      (candidateLevel !== null && candidateLevel.toUpperCase() === 'A');

    if (candidateLevel && !isAbsent) {
      const catRaw = candidateLevel.slice(0, 2).toUpperCase();
      const cat: CbcCategory | null =
        catRaw === 'EE' || catRaw === 'ME' || catRaw === 'AE' || catRaw === 'BE'
          ? catRaw
          : null;
      const pts =
        typeof obj.points === 'number' && Number.isFinite(obj.points)
          ? obj.points
          : null;
      return {
        raw: candidateLevel,
        mark: null,
        level: candidateLevel as CbcLevel,
        points: pts,
        category: cat,
        absent: false,
      };
    }
    return {
      raw,
      mark: null,
      level: null,
      points: null,
      category: null,
      absent: isAbsent,
    };
  }

  const cbc = markToCbc(raw);
  if (cbc) {
    return {
      raw,
      mark: cbc.mark,
      level: cbc.level,
      points: cbc.points,
      category: cbc.category,
      absent: false,
    };
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim().toUpperCase();
    if (trimmed === 'A') {
      return {
        raw,
        mark: null,
        level: null,
        points: null,
        category: null,
        absent: true,
      };
    }
    const catRaw = trimmed.slice(0, 2);
    if (catRaw === 'EE' || catRaw === 'ME' || catRaw === 'AE' || catRaw === 'BE') {
      return {
        raw,
        mark: null,
        level: trimmed as CbcLevel,
        points: null,
        category: catRaw,
        absent: false,
      };
    }
  }

  return {
    raw,
    mark: null,
    level: null,
    points: null,
    category: null,
    absent: false,
  };
}

/**
 * Normalizes rows returned from RPC `merit_list(p_exam text, p_grade int)`:
 * [{pos, name, adm, grade, total_points, level, subjects}]
 */
export function normalizeRpcMeritRows(
  rawData: unknown,
  fallbackGrade: string
): { rows: MeritRow[]; subjects: string[] } {
  const rawArray = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && Array.isArray((rawData as Record<string, unknown>).rows)
    ? ((rawData as Record<string, unknown>).rows as unknown[])
    : [];

  const subjectSet = new Set<string>();
  const interim: Array<{
    rowObj: Record<string, unknown>;
    scores: Record<string, SubjectScoreCell>;
    validCount: number;
    totalMarks: number;
    totalPointsComputed: number;
  }> = [];

  for (const item of rawArray) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const scores: Record<string, SubjectScoreCell> = {};
    let validCount = 0;
    let totalMarks = 0;
    let totalPointsComputed = 0;

    const rawSubjects = obj.subjects;
    if (Array.isArray(rawSubjects)) {
      for (const entry of rawSubjects) {
        if (!entry || typeof entry !== 'object') continue;
        const eObj = entry as Record<string, unknown>;
        const code = String(eObj.subject ?? eObj.subj ?? eObj.code ?? eObj.name ?? '').trim();
        if (!code) continue;
        subjectSet.add(code);
        const cell = parseRpcSubjectCell(eObj);
        scores[code] = cell;
        if (cell.mark !== null || cell.level !== null) {
          validCount += 1;
          if (cell.mark !== null) totalMarks += cell.mark;
          if (cell.points !== null) totalPointsComputed += cell.points;
        }
      }
    } else if (rawSubjects && typeof rawSubjects === 'object') {
      for (const [key, val] of Object.entries(rawSubjects as Record<string, unknown>)) {
        const code = key.trim();
        if (!code) continue;
        subjectSet.add(code);
        const cell = parseRpcSubjectCell(val);
        scores[code] = cell;
        if (cell.mark !== null || cell.level !== null) {
          validCount += 1;
          if (cell.mark !== null) totalMarks += cell.mark;
          if (cell.points !== null) totalPointsComputed += cell.points;
        }
      }
    }

    interim.push({
      rowObj: obj,
      scores,
      validCount,
      totalMarks,
      totalPointsComputed,
    });
  }

  const orderedBase = getSubjectsForGrade(fallbackGrade, []);
  const subjects: string[] = [];
  for (const s of orderedBase) {
    if (subjectSet.has(s)) subjects.push(s);
  }
  for (const s of subjectSet) {
    if (!subjects.includes(s)) subjects.push(s);
  }

  const rows: MeritRow[] = interim.map((entry, idx) => {
    const obj = entry.rowObj;
    const rawPos = Number(obj.pos ?? obj.position);
    const position = Number.isFinite(rawPos) && rawPos > 0 ? rawPos : null;

    const rawPts = Number(obj.total_points ?? obj.totalPoints);
    const totalPoints = Number.isFinite(rawPts) ? rawPts : entry.totalPointsComputed;

    const rawTotalMarks = Number(obj.total_marks ?? obj.totalMarks);
    const totalMarks = Number.isFinite(rawTotalMarks) ? rawTotalMarks : entry.totalMarks;

    const meanMark = entry.validCount > 0 && entry.totalMarks > 0
      ? entry.totalMarks / entry.validCount
      : null;

    const rawLevel =
      typeof obj.level === 'string' && obj.level.trim()
        ? (obj.level.trim() as CbcLevel)
        : meanMark !== null
        ? markToCbc(Math.round(meanMark))?.level ?? null
        : null;

    const adm = obj.adm !== undefined && obj.adm !== null && String(obj.adm).trim()
      ? String(obj.adm).trim()
      : '—';
    const learnerId = String(obj.learner_id ?? obj.id ?? `${adm}-${idx}`);

    return {
      learner: {
        id: learnerId,
        name: String(obj.name ?? 'Unnamed').trim() || 'Unnamed',
        adm,
        grade: String(obj.grade ?? fallbackGrade),
      },
      position,
      totalPoints,
      totalMarks,
      meanMark,
      meanLevel: rawLevel,
      validCount: entry.validCount > 0 ? entry.validCount : totalPoints > 0 ? 1 : 0,
      scores: entry.scores,
    };
  });

  rows.sort((a, b) => {
    if (a.position !== null && b.position !== null && a.position !== b.position) {
      return a.position - b.position;
    }
    if (a.position !== null && b.position === null) return -1;
    if (a.position === null && b.position !== null) return 1;
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
    return a.learner.name.localeCompare(b.learner.name);
  });

  return { rows, subjects };
}

export type EducationLevelKey = 'lower_primary' | 'upper_primary' | 'junior_school' | 'senior_school';

export interface EducationLevelInfo {
  key: EducationLevelKey;
  label: string;
  grades: string;
  fullLabel: string;
}

export function getEducationLevel(grade: string | number | null | undefined): EducationLevelInfo | null {
  const num =
    typeof grade === 'number' && Number.isFinite(grade)
      ? Math.round(grade)
      : (() => {
          const m = String(grade ?? '').match(/\b(\d{1,2})\b/);
          return m ? Number(m[1]) : null;
        })();
  if (num === null || num < 1 || num > 12) return null;
  if (num <= 3) {
    return {
      key: 'lower_primary',
      label: 'Lower Primary',
      grades: 'Grades 1-3',
      fullLabel: 'Lower Primary (Grades 1-3)',
    };
  }
  if (num <= 6) {
    return {
      key: 'upper_primary',
      label: 'Upper Primary',
      grades: 'Grades 4-6',
      fullLabel: 'Upper Primary (Grades 4-6)',
    };
  }
  if (num <= 9) {
    return {
      key: 'junior_school',
      label: 'Junior School',
      grades: 'Grades 7-9',
      fullLabel: 'Junior School (Grades 7-9)',
    };
  }
  return {
    key: 'senior_school',
    label: 'Senior School',
    grades: 'Grades 10-12',
    fullLabel: 'Senior School (Grades 10-12)',
  };
}

export interface RankedMeritRow extends MeritRow {
  classPosition: number | null;
  levelPosition: number;
}

/**
 * Filters rows strictly to the learner's education level (never mixes levels),
 * preserves server `position` as `classPosition`, and computes `levelPosition`
 * sorted by totalPoints desc, totalMarks desc (ties share position).
 */
export function groupAndRankByLevel(
  allRows: MeritRow[],
  learnerGrade: string | number
): {
  levelInfo: EducationLevelInfo | null;
  levelRows: RankedMeritRow[];
  classRows: RankedMeritRow[];
} {
  const levelInfo = getEducationLevel(learnerGrade);
  const learnerGradeNum = (() => {
    const m = String(learnerGrade ?? '').match(/\b(\d{1,2})\b/);
    return m ? Number(m[1]) : null;
  })();

  const sameLevel = levelInfo
    ? allRows.filter((r) => getEducationLevel(r.learner.grade)?.key === levelInfo.key)
    : allRows;

  const sorted = [...sameLevel].sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
    return a.learner.name.localeCompare(b.learner.name);
  });

  const levelRows: RankedMeritRow[] = [];
  let prevPts: number | null = null;
  let prevMarks: number | null = null;
  let prevRank = 0;

  sorted.forEach((row, idx) => {
    const isTie = prevPts === row.totalPoints && prevMarks === row.totalMarks;
    const rank = isTie ? prevRank : idx + 1;
    prevPts = row.totalPoints;
    prevMarks = row.totalMarks;
    prevRank = rank;
    levelRows.push({
      ...row,
      classPosition: row.position,
      levelPosition: rank,
    });
  });

  const classRows = levelRows.filter((r) => {
    const m = String(r.learner.grade ?? '').match(/\b(\d{1,2})\b/);
    const gNum = m ? Number(m[1]) : null;
    if (learnerGradeNum !== null && gNum !== null) return gNum === learnerGradeNum;
    return r.learner.grade.trim().toLowerCase() === String(learnerGrade).trim().toLowerCase();
  });

  // Sort class rows by server position if present, else by level order
  classRows.sort((a, b) => {
    if (a.classPosition !== null && b.classPosition !== null) return a.classPosition - b.classPosition;
    return a.levelPosition - b.levelPosition;
  });

  return { levelInfo, levelRows, classRows };
}

/**
 * Own results are available whenever exam is published (closed === true).
 * Merit list is allowed only when closed === true AND vis === 'all'.
 */
export function isMeritListAllowedForLearner(examBody: Record<string, unknown> | null | undefined): boolean {
  if (!examBody) return false;
  return examBody.closed === true && String(examBody.vis ?? '') === 'all';
}

export function isOwnResultsAllowedForLearner(examBody: Record<string, unknown> | null | undefined): boolean {
  if (!examBody) return false;
  return examBody.closed === true;
}
