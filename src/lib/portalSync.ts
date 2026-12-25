import type { SchoolBrandSettings } from '../components/teach/SchoolPrintShell';
import { getSchoolBrand, getSchoolInitials } from './brand';
import { CBC_POINTS_PER_SUBJECT } from './cbc';
import { formatShortDate } from './learnHelpers';
import { type PdfColumn, type PdfReportSpec, type PdfRow, type PdfTone } from './pdfGenerator';
import { buildReportCardPdfBlob } from './reportCardPdf';
import { computeKnecPathwayPercentages } from './resultsAnalysis';
import {
  buildMeritList,
  extractGradeLearners,
  getExamApprovalInfo,
  getExamMarksMap,
  getSafeBadgeUrl,
  resolveGradeSubjects,
} from './resultsHelpers';
import { SUPABASE_ANON_KEY, supabase } from './supabase';
import {
  formatGradeLabel,
  getDocIdFromPath,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from './teachHelpers';
import type { DocRecord, SchoolRecord } from '../types/app';

export interface PortalScoreCell {
  code: string;
  mark: number | null;
  absent: boolean;
  level: string | null;
  points: number | null;
  category: 'EE' | 'ME' | 'AE' | 'BE' | null;
}

export interface PortalLookupResponse {
  ok: boolean;
  school: {
    schoolId: string;
    schoolName: string;
    schoolMotto: string;
    schoolContacts: string;
    schoolBadge: string | null;
  };
  exam: {
    examId: string;
    examTitle: string;
    term: string;
    dateLabel: string;
    levelsOnly: boolean;
    showPosition: boolean;
    showRemarks: boolean;
    publishedBy: string;
    publishedDateLabel: string;
  };
  learner: {
    name: string;
    adm: string;
    assessmentNo: string;
    upi?: string;
    photoUrl?: string | null;
    grade: string;
    position: number | null;
    cohortSize: number;
    totalPoints: number;
    maxPoints: number;
    meanMark: number | null;
    meanLevel: string | null;
    scores: PortalScoreCell[];
  };
}

export function toExamPortalSlug(examTitle?: string | null, examId?: string | null): string {
  const base = String(examTitle || examId || 'results')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'results';
}

export function buildParentPortalPath(
  schoolId: string | null,
  examId?: string,
  examTitle?: string,
  portalSlug?: string
): string {
  const slug = (portalSlug || '').trim() || (examTitle ? toExamPortalSlug(examTitle, examId) : '');
  if (slug) {
    return `/results/${encodeURIComponent(slug)}`;
  }
  const params = new URLSearchParams();
  if (schoolId) params.set('school', schoolId);
  if (examId) params.set('exam', examId);
  const qs = params.toString();
  return qs ? `/results-portal?${qs}` : '/results';
}

export function buildParentPortalUrl(
  schoolId: string | null,
  examId?: string,
  examTitle?: string,
  portalSlug?: string
): string {
  const configuredPublic =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_PUBLIC_APP_URL === 'string' &&
    import.meta.env.VITE_PUBLIC_APP_URL.trim()
      ? import.meta.env.VITE_PUBLIC_APP_URL.trim().replace(/\/+$/, '')
      : null;

  const origin =
    configuredPublic ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  return `${origin}${buildParentPortalPath(schoolId, examId, examTitle, portalSlug)}`;
}

export function buildParentPortalShareText(examTitle: string, portalUrl: string): string {
  const cleanTitle = examTitle.trim();
  const label = cleanTitle
    ? `${cleanTitle} — Mwalimu Hub Results View Link`
    : 'Mwalimu Hub Results View Link';
  return `${label}:\n${portalUrl}`;
}

export interface PortalSchoolMeta {
  schoolId: string;
  schoolName: string;
  schoolMotto: string;
  schoolBadge: string | null;
}

export interface PortalExamMeta {
  schoolId: string;
  schoolName: string;
  examId: string;
  slug?: string;
  examTitle: string;
  term: string;
  dateLabel: string;
  publishedDateLabel?: string;
  grades?: string[];
}

export function extractFirstName(fullName: string): string {
  const cleaned = String(fullName ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.split(' ')[0].toLowerCase();
}

export function firstNameMatches(entered: string, fullName: string): boolean {
  const normEntered = String(entered ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const normFull = String(fullName ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!normEntered || !normFull) return false;
  if (normEntered.length < 2) return false;
  const firstToken = normFull.split(' ')[0];
  if (normEntered === firstToken) return true;
  if (normEntered.includes(' ') && (normFull === normEntered || normFull.startsWith(`${normEntered} `))) {
    return true;
  }
  return false;
}

interface PromotionChangeLike {
  path?: string;
  id?: string;
  name?: string;
  prevGrade?: string;
  nextGrade?: string;
}

interface PromotionRecordLike {
  at?: string;
  examId?: string | null;
  changes?: PromotionChangeLike[];
}

function parseEpochMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) return num;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseYearFromText(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 2000 && raw <= 2100) {
    return Math.trunc(raw);
  }
  if (typeof raw !== 'string') return null;
  const match = raw.match(/\b(20\d{2})\b/);
  if (!match) return null;
  const yr = Number.parseInt(match[1], 10);
  return Number.isFinite(yr) && yr >= 2000 && yr <= 2100 ? yr : null;
}

export function inferExamAcademicYear(
  examDoc: DocRecord<Record<string, unknown>>
): number | null {
  const body = examDoc.body ?? {};
  const explicit =
    parseYearFromText(body.academicYear) ??
    parseYearFromText(body.academic_year) ??
    parseYearFromText(body.year);
  if (explicit) return explicit;

  const fromText =
    parseYearFromText(body.title) ??
    parseYearFromText(body.name) ??
    parseYearFromText(body.term) ??
    parseYearFromText(body.id) ??
    parseYearFromText(getDocIdFromPath(examDoc.path));
  if (fromText) return fromText;

  const ts =
    parseEpochMs(body.date) ??
    parseEpochMs(body.created) ??
    parseEpochMs(body.created_at) ??
    parseEpochMs(body.closed_at) ??
    parseEpochMs(body.publishedAt);
  if (ts !== null) return new Date(ts).getUTCFullYear();
  return null;
}

export function isYearEndOrTerm3Exam(
  examDoc: DocRecord<Record<string, unknown>>
): boolean {
  const body = examDoc.body ?? {};
  const combined = [body.title, body.name, body.term, body.id, getDocIdFromPath(examDoc.path)]
    .map((v) => (typeof v === 'string' ? v : ''))
    .join(' ')
    .toLowerCase();
  if (/end[\s_-]*(of[\s_-]*)?(year|term[\s_-]*3)|term[\s_-]*3|t3\b|eoy\b|final[\s_-]*exam/.test(combined)) {
    return true;
  }
  const examTs =
    parseEpochMs(body.date) ??
    parseEpochMs(body.created) ??
    parseEpochMs(body.created_at);
  if (examTs !== null) {
    const month = new Date(examTs).getUTCMonth(); // 0-indexed: Sep=8, Oct=9, Nov=10, Dec=11
    if (month >= 8) return true;
  }
  return false;
}

function doesPromotionCoverExam(params: {
  promoTs: number | null;
  examTs: number | null;
  examYear: number | null;
  isYearEnd: boolean;
  matchesExamId: boolean;
  currentGrade: string;
  nextGrade?: string;
  prevGrade?: string;
}): boolean {
  if (params.matchesExamId) return true;
  if (
    params.examTs !== null &&
    params.promoTs !== null &&
    params.promoTs >= params.examTs - 60_000
  ) {
    return true;
  }
  // If an exam was from an earlier academic year (e.g. 2026 Term 3 End of Term) and was
  // re-published or re-synced after year-end promotion, the promotion still happened after that exam.
  if (params.examYear !== null && params.promoTs !== null) {
    const promoYear = new Date(params.promoTs).getUTCFullYear();
    if (params.examYear < promoYear) return true;
    if (params.isYearEnd && params.examYear === promoYear) {
      const matchesPromotedTarget =
        Boolean(params.nextGrade) &&
        normalizeGradeKey(params.currentGrade) === normalizeGradeKey(String(params.nextGrade));
      if (matchesPromotedTarget || !params.nextGrade) return true;
    }
  }
  if (
    params.examTs === null &&
    Boolean(params.nextGrade) &&
    normalizeGradeKey(params.currentGrade) === normalizeGradeKey(String(params.nextGrade))
  ) {
    return true;
  }
  return false;
}

/**
 * Resolves the grade a learner actually sat an exam in, so promoting learners
 * for the next academic year never relabels previous exam results with the new grade.
 */
export function resolveLearnerExamGrade(
  learnerDoc: DocRecord<Record<string, unknown>>,
  examDoc: DocRecord<Record<string, unknown>>,
  settingsBody: Record<string, unknown>,
  examMarksMap?: Map<string, DocRecord<Record<string, unknown>>>
): string {
  const b = learnerDoc.body ?? {};
  const learnerId = String(b.id ?? getDocIdFromPath(learnerDoc.path));
  const examId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
  const currentGrade = String(b.grade ?? '').trim();

  // 1. Explicit grade snapshot saved on the mark document for this exam
  const markDoc = examMarksMap?.get(learnerId);
  const markGrade = markDoc?.body?.examGrade ?? markDoc?.body?.grade;
  if (typeof markGrade === 'string' && markGrade.trim()) {
    return formatGradeLabel(markGrade.trim());
  }

  const examTs =
    parseEpochMs(examDoc.body?.publishedAt) ??
    parseEpochMs(examDoc.body?.closed_at) ??
    parseEpochMs(examDoc.body?.created) ??
    parseEpochMs(examDoc.updated_at);
  const examYear = inferExamAcademicYear(examDoc);
  const isYearEnd = isYearEndOrTerm3Exam(examDoc);

  // 2. Promotion records (lastPromotion + optional promotionHistory) in school/settings
  const promoRecords: PromotionRecordLike[] = [];
  if (Array.isArray(settingsBody.promotionHistory)) {
    for (const item of settingsBody.promotionHistory) {
      if (item && typeof item === 'object') promoRecords.push(item as PromotionRecordLike);
    }
  }
  if (settingsBody.lastPromotion && typeof settingsBody.lastPromotion === 'object') {
    const lastPromo = settingsBody.lastPromotion as PromotionRecordLike;
    const alreadyAdded = promoRecords.some((p) => p.at && lastPromo.at && p.at === lastPromo.at);
    if (!alreadyAdded) promoRecords.push(lastPromo);
  }

  // Sort oldest -> newest so the earliest promotion after this exam gives the exam-time grade
  promoRecords.sort((a, c) => (parseEpochMs(a.at) ?? 0) - (parseEpochMs(c.at) ?? 0));

  for (const promo of promoRecords) {
    const changes = Array.isArray(promo.changes) ? promo.changes : [];
    const hit = changes.find(
      (ch) =>
        (ch.id && learnerId && String(ch.id) === learnerId) ||
        (ch.path && ch.path === learnerDoc.path)
    );
    if (!hit || !hit.prevGrade) continue;

    const promoTs = parseEpochMs(promo.at);
    const matchesExamId = Boolean(promo.examId && examId && String(promo.examId) === examId);
    if (
      doesPromotionCoverExam({
        promoTs,
        examTs,
        examYear,
        isYearEnd,
        matchesExamId,
        currentGrade,
        nextGrade: hit.nextGrade ? String(hit.nextGrade) : undefined,
        prevGrade: String(hit.prevGrade),
      })
    ) {
      return formatGradeLabel(String(hit.prevGrade));
    }
  }

  // 3. Learner-level gradeHistory entries written during promotion
  if (Array.isArray(b.gradeHistory)) {
    const entries = [...(b.gradeHistory as Array<Record<string, unknown>>)].sort(
      (a, c) => (parseEpochMs(a.at) ?? 0) - (parseEpochMs(c.at) ?? 0)
    );
    for (const entry of entries) {
      const fromGrade = typeof entry?.from === 'string' ? entry.from.trim() : '';
      if (!fromGrade) continue;
      const toGrade = typeof entry?.to === 'string' ? entry.to.trim() : undefined;
      const entryExamId = typeof entry?.examId === 'string' ? entry.examId.trim() : '';
      const entryTs = parseEpochMs(entry?.at);
      if (
        doesPromotionCoverExam({
          promoTs: entryTs,
          examTs,
          examYear,
          isYearEnd,
          matchesExamId: Boolean(entryExamId && examId && entryExamId === examId),
          currentGrade,
          nextGrade: toGrade,
          prevGrade: fromGrade,
        })
      ) {
        return formatGradeLabel(fromGrade);
      }
    }
  }

  // 4. Direct promotedFrom fallback (Senior School graduation or post-exam promotion)
  const promotedFrom = typeof b.promotedFrom === 'string' ? b.promotedFrom.trim() : '';
  if (promotedFrom) {
    const promotedAtTs = parseEpochMs(b.promotedAt);
    const isSeniorGrad =
      normalizeGradeKey(currentGrade) === 'senior school' ||
      b.seniorSchool === true ||
      b.graduated === true;
    if (
      isSeniorGrad ||
      doesPromotionCoverExam({
        promoTs: promotedAtTs,
        examTs,
        examYear,
        isYearEnd,
        matchesExamId: false,
        currentGrade,
        prevGrade: promotedFrom,
      }) ||
      (isYearEnd && examYear !== null && promotedFrom.trim() !== '' && promotedAtTs === null)
    ) {
      return formatGradeLabel(promotedFrom);
    }
  }

  return formatGradeLabel(currentGrade);
}

export interface PortalSyncResult {
  ok: boolean;
  count: number;
  slug?: string;
  syncedVia?: 'both' | 'supabase' | 'server';
  error?: string;
}

function isMissingPortalTableError(msg: string): boolean {
  return /parent_portal_exams|get_parent_portal_meta|lookup_parent_portal_result|schema cache|does not exist|42P01|PGRST205|PGRST202/i.test(
    msg
  );
}

/**
 * Strips heavy inline base64 learner photos when the cohort is large so
 * requests stay lightweight on mobile data and never hit body-size limits.
 */
function compactPortalLearnersForSync(
  learners: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const dropInlinePhotos = learners.length > 40;
  const cleaned = learners.map((l) => {
    const raw = typeof l.photoUrl === 'string' ? l.photoUrl : null;
    const isInline = Boolean(raw && raw.startsWith('data:'));
    if (isInline && (dropInlinePhotos || (raw && raw.length > 90_000))) {
      return { ...l, photoUrl: null };
    }
    return l;
  });

  // Safety check: if serialized JSON is still > 1.8 MB, strip remaining inline learner photos
  try {
    if (JSON.stringify(cleaned).length > 1_800_000) {
      return cleaned.map((l) => {
        const raw = typeof l.photoUrl === 'string' ? l.photoUrl : null;
        return raw && raw.startsWith('data:') ? { ...l, photoUrl: null } : l;
      });
    }
  } catch {
    // Ignore stringify check errors
  }
  return cleaned;
}

/**
 * Collects published exam marks + learner Admission, Assessment Numbers, UPI, and photo
 * and persists them to both Supabase (for static Cloudflare hosting) and /api/portal/sync-exam
 * so parents opening the link in any browser can view tiles and download the PDF report.
 */
export async function syncExamToParentPortal({
  schoolId,
  activeSchool,
  schoolDocs,
  examDoc,
  learnerDocs,
  markDocs,
  levelsOnlyOverride,
}: {
  schoolId: string;
  activeSchool: SchoolRecord | null;
  schoolDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDoc: DocRecord<Record<string, unknown>>;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  levelsOnlyOverride?: boolean;
}): Promise<PortalSyncResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const userId = data.session?.user?.id ?? null;
  if (!token || !schoolId) {
    return {
      ok: false,
      count: 0,
      error: 'Your session expired. Please sign in again and retry syncing.',
    };
  }

  const examId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
  const examPathId = getDocIdFromPath(examDoc.path);
  const examTitle = String(examDoc.body?.title ?? examDoc.body?.name ?? examId);
  const slug = toExamPortalSlug(examTitle, examId);
  const marksMap = getExamMarksMap(markDocs, examId, examPathId);
  const brand = getSchoolBrand(schoolDocs, activeSchool);
  const settingsBody = (schoolDocs.find((d) => d.path === 'school/settings')?.body ?? {}) as Record<
    string,
    unknown
  >;
  const approval = getExamApprovalInfo(examDoc.body);

  const selectedExamSubjects =
    examDoc.body?.subjectMode === 'selected' && Array.isArray(examDoc.body?.subjects)
      ? (examDoc.body.subjects as unknown[]).map(String).filter(Boolean)
      : undefined;

  const examGradesRaw = Array.isArray(examDoc.body?.grades)
    ? (examDoc.body?.grades as unknown[]).map(String).filter(Boolean)
    : [];
  // Build learners grouped by the grade they ACTUALLY sat the exam in (not post-promotion grade)
  const learnerEntriesWithExamGrade = learnerDocs
    .filter((l) => {
      const lid = String(l.body?.id ?? getDocIdFromPath(l.path));
      // Include active learners, plus archived/graduated learners who have marks in this exam
      return !isLearnerArchived(l.body) || (lid !== '' && marksMap.has(lid));
    })
    .map((l) => {
      const b = l.body ?? {};
      const lid = String(b.id ?? getDocIdFromPath(l.path));
      const examGrade = resolveLearnerExamGrade(l, examDoc, settingsBody, marksMap);
      return { doc: l, lid, examGrade };
    })
    .filter((item) => Boolean(item.examGrade));

  const gradeMap = new Map<string, string>();
  for (const g of examGradesRaw) {
    const norm = normalizeGradeKey(g);
    if (norm && !gradeMap.has(norm)) gradeMap.set(norm, formatGradeLabel(g));
  }
  for (const item of learnerEntriesWithExamGrade) {
    const norm = normalizeGradeKey(item.examGrade);
    if (norm && !gradeMap.has(norm)) gradeMap.set(norm, item.examGrade);
  }
  const allGrades = sortGrades(Array.from(gradeMap.values()));

  // Lookup map of learner ID -> assessment number, UPI, and photo
  const metaById = new Map<string, { assessmentNo: string; upi: string; photoUrl: string | null }>();
  for (const l of learnerDocs) {
    const b = l.body ?? {};
    const lid = String(b.id ?? getDocIdFromPath(l.path));
    const assess = String(b.assessmentNo ?? b.assessment_no ?? b.assess ?? '').trim();
    const upi = String(b.upi ?? b.kemisUpi ?? b.kemis_upi ?? '').trim();
    const photoUrl = getSafeBadgeUrl(b.photo ?? b.avatar ?? b.img);
    if (lid) metaById.set(lid, { assessmentNo: assess, upi, photoUrl });
  }

  const portalLearnersRaw: Array<Record<string, unknown>> = [];
  const participatingGrades: string[] = [];

  for (const gradeLabel of allGrades) {
    const targetNorm = normalizeGradeKey(gradeLabel);
    const matchingDocs = learnerEntriesWithExamGrade.filter(
      (item) => normalizeGradeKey(item.examGrade) === targetNorm
    );
    const gLearners = matchingDocs
      .map(({ doc, lid }) => {
        const b = doc.body ?? {};
        return {
          id: lid,
          name: String(b.name ?? 'Unnamed'),
          adm: b.adm ? String(b.adm) : '—',
          grade: gradeLabel,
        };
      })
      .sort((a, c) => a.name.localeCompare(c.name));
    if (gLearners.length === 0) continue;

    // Exclude grades with zero marks entries in this exam
    const hasAnyMarks = gLearners.some((gl) => marksMap.has(gl.id));
    if (examGradesRaw.length === 0 && !hasAnyMarks) continue;

    participatingGrades.push(gradeLabel);
    const subjects = resolveGradeSubjects(gradeLabel, gLearners, marksMap, selectedExamSubjects);
    const merit = buildMeritList(gLearners, subjects, marksMap);

    for (const row of merit) {
      const meta = metaById.get(row.learner.id);
      const assessmentNo = meta?.assessmentNo || '';
      const upi = meta?.upi || '';
      const photoUrl = meta?.photoUrl ?? null;
      const scoreCells: PortalScoreCell[] = subjects.map((subj) => {
        const cell = row.scores[subj];
        return {
          code: subj,
          mark: cell?.mark ?? null,
          absent: Boolean(cell?.absent),
          level: cell?.level ?? null,
          points: cell?.points ?? null,
          category: cell?.category ?? null,
        };
      });

      portalLearnersRaw.push({
        name: row.learner.name,
        adm: row.learner.adm,
        assessmentNo,
        upi,
        photoUrl,
        grade: formatGradeLabel(gradeLabel),
        position: row.position,
        cohortSize: merit.length,
        totalPoints: row.totalPoints,
        maxPoints: subjects.length * CBC_POINTS_PER_SUBJECT,
        meanMark: row.meanMark,
        meanLevel: row.meanLevel,
        scores: scoreCells,
      });
    }
  }

  // Fallback if an exam had marks/active learners before filtering
  if (portalLearnersRaw.length === 0) {
    for (const gradeLabel of allGrades) {
      const gLearners = extractGradeLearners(learnerDocs, gradeLabel);
      if (gLearners.length === 0) continue;
      const subjects = resolveGradeSubjects(gradeLabel, gLearners, marksMap, selectedExamSubjects);
      const merit = buildMeritList(gLearners, subjects, marksMap);
      for (const row of merit) {
        const meta = metaById.get(row.learner.id);
        portalLearnersRaw.push({
          name: row.learner.name,
          adm: row.learner.adm,
          assessmentNo: meta?.assessmentNo || '',
          upi: meta?.upi || '',
          photoUrl: meta?.photoUrl ?? null,
          grade: formatGradeLabel(row.learner.grade),
          position: row.position,
          cohortSize: merit.length,
          totalPoints: row.totalPoints,
          maxPoints: subjects.length * CBC_POINTS_PER_SUBJECT,
          meanMark: row.meanMark,
          meanLevel: row.meanLevel,
          scores: subjects.map((subj) => {
            const cell = row.scores[subj];
            return {
              code: subj,
              mark: cell?.mark ?? null,
              absent: Boolean(cell?.absent),
              level: cell?.level ?? null,
              points: cell?.points ?? null,
              category: cell?.category ?? null,
            };
          }),
        });
      }
    }
  }

  const portalLearners = compactPortalLearnersForSync(portalLearnersRaw);

  const contactsLine = [
    typeof settingsBody.phone === 'string' ? settingsBody.phone : '',
    typeof settingsBody.email === 'string' ? settingsBody.email : '',
    typeof settingsBody.address === 'string' ? settingsBody.address : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const examOpts = (settingsBody.examOpts ?? {}) as Record<string, unknown>;
  const levelsOnly =
    typeof levelsOnlyOverride === 'boolean'
      ? levelsOnlyOverride
      : Boolean(examOpts.levelsOnly);
  const term = String(examDoc.body?.term ?? '');
  const dateLabel = formatShortDate(
    (examDoc.body?.publishedAt ?? examDoc.body?.closed_at ?? examDoc.body?.created ?? Date.now()) as
      | string
      | number
  );
  const safeBadge =
    brand.badge && brand.badge.length <= 200_000 ? brand.badge : null;

  const serverPayload = {
    schoolId,
    schoolName: brand.name,
    schoolMotto: brand.motto || '',
    schoolContacts: contactsLine,
    schoolBadge: safeBadge,
    examId,
    examTitle,
    slug,
    term,
    dateLabel,
    levelsOnly,
    showPosition: examOpts.showPosition !== false,
    showRemarks: examOpts.showRemarks !== false,
    publishedBy: approval?.publishedBy ?? '',
    publishedDateLabel: approval?.publishedDateLabel ?? '',
    learners: portalLearners,
  };

  let serverOk = false;
  let serverSlug: string | undefined;
  let serverCount = portalLearners.length;
  let serverError = '';

  const anonKey = SUPABASE_ANON_KEY;
  try {
    const res = await fetch('/api/portal/sync-exam', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(anonKey ? { 'x-supabase-apikey': anonKey } : {}),
      },
      body: JSON.stringify(serverPayload),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json().catch(() => ({}))) as { count?: number; slug?: string };
      serverOk = true;
      serverCount = Number(json.count ?? portalLearners.length);
      serverSlug = typeof json.slug === 'string' ? json.slug : undefined;
    } else if (!contentType.includes('application/json')) {
      serverError = 'Static hosting does not expose /api/portal/sync-exam.';
    } else {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      serverError = errJson.error || `Portal server returned HTTP ${res.status}.`;
    }
  } catch (err) {
    serverError = err instanceof Error ? err.message : 'Could not reach portal server.';
  }

  let supabaseOk = false;
  let supabaseSlug = serverSlug || slug;
  let supabaseError = '';

  try {
    const { data: existingRow } = await supabase
      .from('parent_portal_exams')
      .select('slug')
      .eq('school_id', schoolId)
      .eq('exam_id', examId)
      .maybeSingle();

    const preferredSlug =
      typeof existingRow?.slug === 'string' && existingRow.slug.trim()
        ? existingRow.slug.trim()
        : supabaseSlug;

    const upsertRow = {
      school_id: schoolId,
      school_name: brand.name || 'Mwalimu Hub School',
      school_motto: brand.motto || '',
      school_contacts: contactsLine,
      school_badge: safeBadge,
      exam_id: examId,
      slug: preferredSlug,
      exam_title: examTitle,
      term,
      date_label: dateLabel,
      levels_only: levelsOnly,
      show_position: examOpts.showPosition !== false,
      show_remarks: examOpts.showRemarks !== false,
      published_by: approval?.publishedBy ?? '',
      published_date_label: approval?.publishedDateLabel ?? '',
      learners: portalLearners,
      synced_by: userId,
      synced_at: new Date().toISOString(),
    };

    const { error: upErr } = await supabase
      .from('parent_portal_exams')
      .upsert(upsertRow, { onConflict: 'school_id,exam_id' });

    if (upErr) {
      // Handle rare slug collision across two different schools/exams
      if (/duplicate key|23505/i.test(upErr.message)) {
        const dedupedSlug = `${slug}-${examId.slice(-5).toLowerCase().replace(/[^a-z0-9]/g, '') || 'v2'}`;
        const retry = await supabase
          .from('parent_portal_exams')
          .upsert({ ...upsertRow, slug: dedupedSlug }, { onConflict: 'school_id,exam_id' });
        if (!retry.error) {
          supabaseOk = true;
          supabaseSlug = dedupedSlug;
        } else {
          supabaseError = retry.error.message;
        }
      } else {
        supabaseError = upErr.message;
      }
    } else {
      supabaseOk = true;
      supabaseSlug = preferredSlug;
    }
  } catch (err) {
    supabaseError = err instanceof Error ? err.message : 'Supabase sync failed.';
  }

  if (supabaseOk || serverOk) {
    return {
      ok: true,
      count: serverOk ? serverCount : portalLearners.length,
      slug: supabaseOk ? supabaseSlug : serverSlug || slug,
      syncedVia: supabaseOk && serverOk ? 'both' : supabaseOk ? 'supabase' : 'server',
    };
  }

  if (isMissingPortalTableError(supabaseError)) {
    return {
      ok: false,
      count: 0,
      error:
        'Cloud parent portal storage is not set up on Supabase yet. Run the 20261223_parent_portal_exams.sql migration in Supabase SQL Editor so links work on Cloudflare hosting.',
    };
  }

  return {
    ok: false,
    count: 0,
    error: supabaseError || serverError || 'Could not sync results to the parent portal.',
  };
}

/**
 * Loads public school/exam metadata for the parent portal.
 * Tries /api/portal/school-meta first, then falls back cleanly to the Supabase RPC
 * so static Cloudflare hosting works identically to the live Node server.
 */
export async function fetchParentPortalMeta(params: {
  schoolId?: string;
  slug?: string;
}): Promise<{ schools: PortalSchoolMeta[]; exams: PortalExamMeta[] }> {
  const qsParams = new URLSearchParams();
  if (params.schoolId) qsParams.set('school', params.schoolId);
  if (params.slug) qsParams.set('slug', params.slug);
  const qs = qsParams.toString() ? `?${qsParams.toString()}` : '';

  try {
    const res = await fetch(`/api/portal/school-meta${qs}`, {
      headers: { Accept: 'application/json' },
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json()) as {
        schools?: PortalSchoolMeta[];
        exams?: PortalExamMeta[];
      };
      const schools = Array.isArray(json.schools) ? json.schools : [];
      const exams = Array.isArray(json.exams) ? json.exams : [];
      if (schools.length > 0 || exams.length > 0) {
        return { schools, exams };
      }
    }
  } catch {
    // Fall through to Supabase RPC
  }

  const { data, error } = await supabase.rpc('get_parent_portal_meta', {
    p_slug: params.slug || null,
    p_school_id: params.schoolId || null,
  });

  if (error) {
    if (isMissingPortalTableError(error.message)) {
      throw new Error(
        'Parent portal cloud storage is not enabled yet. Ask the school administrator to finish setup.'
      );
    }
    throw new Error('Could not load published exam portal details.');
  }

  const payload = (data ?? {}) as {
    schools?: PortalSchoolMeta[];
    exams?: PortalExamMeta[];
  };
  return {
    schools: Array.isArray(payload.schools) ? payload.schools : [],
    exams: Array.isArray(payload.exams) ? payload.exams : [],
  };
}

/**
 * Looks up ONE learner's released result by Admission Number AND First Name.
 * Tries /api/portal/lookup first, then falls back cleanly to the Supabase RPC
 * so links opened on static Cloudflare hosting work in any external browser.
 */
export async function lookupParentPortalResult(params: {
  slug?: string;
  schoolId?: string;
  examId?: string;
  adm: string;
  firstName: string;
  assessmentNo?: string;
}): Promise<PortalLookupResponse> {
  const cleanFirstName = params.firstName.trim();
  if (!cleanFirstName) {
    throw new Error('Enter your child’s First Name along with their Admission Number.');
  }

  let apiNotFoundMessage = '';

  try {
    const res = await fetch('/api/portal/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: params.slug || undefined,
        schoolId: params.schoolId || undefined,
        examId: params.examId || undefined,
        adm: params.adm,
        firstName: cleanFirstName,
        assessmentNo: params.assessmentNo || undefined,
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => ({}))) as Partial<PortalLookupResponse> & {
        error?: string;
      };
      if (res.ok && data.ok && data.learner && data.exam && data.school) {
        if (!firstNameMatches(cleanFirstName, data.learner.name)) {
          throw new Error(
            'No matching result found. Please check both the Admission Number and First Name.'
          );
        }
        return data as PortalLookupResponse;
      }
      if (res.status === 400 || res.status === 404) {
        apiNotFoundMessage = data.error || '';
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('No matching result found')) {
      throw err;
    }
    // Fall through to Supabase RPC
  }

  // Prefer the 6-arg RPC that checks first name server-side; fall back to legacy 5-arg RPC
  // only if PostgREST reports the new parameter signature isn't migrated yet.
  let rpcCall = await supabase.rpc('lookup_parent_portal_result', {
    p_adm: params.adm,
    p_slug: params.slug || null,
    p_school_id: params.schoolId || null,
    p_exam_id: params.examId || null,
    p_assessment_no: params.assessmentNo || null,
    p_first_name: cleanFirstName,
  });

  if (
    rpcCall.error &&
    /p_first_name|PGRST202|Could not find the function/i.test(rpcCall.error.message || '')
  ) {
    rpcCall = await supabase.rpc('lookup_parent_portal_result', {
      p_adm: params.adm,
      p_slug: params.slug || null,
      p_school_id: params.schoolId || null,
      p_exam_id: params.examId || null,
      p_assessment_no: params.assessmentNo || null,
    });
  }

  const { data, error } = rpcCall;

  if (error) {
    if (apiNotFoundMessage) {
      throw new Error(apiNotFoundMessage);
    }
    if (isMissingPortalTableError(error.message)) {
      throw new Error(
        'Published exam lookup service is unavailable on this host until the Supabase migration is applied.'
      );
    }
    throw new Error('Could not verify Admission Number right now.');
  }

  const result = (data ?? {}) as Partial<PortalLookupResponse> & { error?: string };
  if (!result.ok || !result.learner || !result.exam || !result.school) {
    throw new Error(
      result.error ||
        apiNotFoundMessage ||
        'No matching result found. Please check both the Admission Number and First Name.'
    );
  }

  // Defense-in-depth: never reveal marks unless First Name matches the learner record
  if (!firstNameMatches(cleanFirstName, result.learner.name)) {
    throw new Error(
      'No matching result found. Please check both the Admission Number and First Name.'
    );
  }

  return result as PortalLookupResponse;
}

function catTone(cat?: 'EE' | 'ME' | 'AE' | 'BE' | null): PdfTone {
  if (cat === 'EE') return 'ee';
  if (cat === 'ME') return 'me';
  if (cat === 'AE') return 'ae';
  if (cat === 'BE') return 'be';
  return 'muted';
}

export function buildParentPortalReportSpec(data: PortalLookupResponse): PdfReportSpec {
  const { school, exam, learner } = data;
  const brand: SchoolBrandSettings['contacts'] extends string
    ? { schoolName: string; motto?: string; contacts?: string }
    : never = {
    schoolName: school.schoolName,
    motto: school.schoolMotto || undefined,
    contacts: school.schoolContacts || undefined,
  };

  const columns: PdfColumn[] = [
    { header: 'Learning Area / Subject', align: 'left', weight: 2.3 },
    ...(!exam.levelsOnly ? [{ header: 'Mark (%)', align: 'right' as const, weight: 0.9 }] : []),
    { header: 'CBC Level', align: 'center', weight: 1.0 },
    { header: 'Points', align: 'right', weight: 0.8 },
  ];

  const rows: PdfRow[] = learner.scores.map((s) => {
    const cells: PdfRow['cells'] = [{ text: s.code, bold: true, tone: 'navy' }];
    if (!exam.levelsOnly) {
      cells.push({
        text: s.absent ? 'A' : s.mark !== null ? String(s.mark) : '-',
        bold: true,
      });
    }
    cells.push({
      text: s.level ?? (s.absent ? 'Absent' : '-'),
      bold: true,
      tone: catTone(s.category),
    });
    cells.push({
      text: s.points !== null ? String(s.points) : '-',
      bold: true,
      tone: 'navy',
    });
    return { cells };
  });

  const statItems: Array<{ label: string; value: string }> = [
    { label: 'Admission No.', value: learner.adm || '-' },
    ...(learner.assessmentNo ? [{ label: 'Assessment No.', value: learner.assessmentNo }] : []),
    {
      label: 'Total Points',
      value: learner.maxPoints > 0 ? `${learner.totalPoints}/${learner.maxPoints}` : String(learner.totalPoints),
    },
    {
      label: 'Mean Level',
      value:
        learner.meanLevel && !exam.levelsOnly && learner.meanMark !== null
          ? `${learner.meanLevel} (${Math.round(learner.meanMark)}%)`
          : learner.meanLevel ?? '-',
    },
  ];
  if (exam.showPosition) {
    statItems.push({
      label: 'Position',
      value: learner.position
        ? `#${learner.position}${learner.cohortSize > 0 ? ` of ${learner.cohortSize}` : ''}`
        : '-',
    });
  }

  const sections: PdfReportSpec['sections'] = [
    { kind: 'stats', items: statItems },
    { kind: 'table', columns, rows },
  ];

  const pathways = computeKnecPathwayPercentages(learner.scores);
  if (
    pathways.artsSports.pct !== null ||
    pathways.socialScience.pct !== null ||
    pathways.stem.pct !== null
  ) {
    sections.push({
      kind: 'table',
      title: 'PATHWAYS',
      columns: [
        { header: 'Arts & Sports Pathway', align: 'center', weight: 1 },
        { header: 'Social Science Pathway', align: 'center', weight: 1 },
        { header: 'STEM Pathway', align: 'center', weight: 1 },
      ],
      rows: [
        {
          cells: [
            {
              text: pathways.artsSports.pct !== null ? `${pathways.artsSports.pct.toFixed(4)}%` : '-',
              bold: true,
              tone: 'navy',
            },
            {
              text:
                pathways.socialScience.pct !== null
                  ? `${pathways.socialScience.pct.toFixed(4)}%`
                  : '-',
              bold: true,
              tone: 'navy',
            },
            {
              text: pathways.stem.pct !== null ? `${pathways.stem.pct.toFixed(4)}%` : '-',
              bold: true,
              tone: 'navy',
            },
          ],
        },
      ],
    });
  }

  if (exam.showRemarks) {
    sections.push({
      kind: 'note',
      title: 'Official Remarks',
      lines: [
        'Class Teacher: ____________________________________________________________',
        'Head Teacher:  ____________________________________________________________',
      ],
    });
  }

  if (exam.publishedBy) {
    sections.push({
      kind: 'note',
      title: 'Official Approval',
      lines: [`Published by ${exam.publishedBy}${exam.publishedDateLabel ? `, ${exam.publishedDateLabel}` : ''}`],
    });
  }

  const subtitle = [
    learner.name,
    `Adm ${learner.adm}`,
    learner.assessmentNo ? `KNEC ${learner.assessmentNo}` : '',
    learner.grade,
    exam.examTitle,
    exam.term,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    brand,
    reportTitle: 'KNEC-Style CBC Assessment Report Card',
    subtitle,
    footerNote: `${learner.name} · Adm ${learner.adm} · ${exam.examTitle}`,
    orientation: 'portrait',
    sections,
  };
}

export function buildParentPortalPdfBlob(data: PortalLookupResponse): Blob {
  const { school, exam, learner } = data;
  return buildReportCardPdfBlob({
    brand: {
      schoolName: school.schoolName,
      motto: school.schoolMotto || '',
      address: school.schoolContacts || '',
      contacts: school.schoolContacts || '',
      county: '',
      initials: getSchoolInitials(school.schoolName),
      badgeUrl: school.schoolBadge ?? null,
      examOpts: {
        levelsOnly: exam.levelsOnly,
        showPosition: exam.showPosition,
        showRemarks: exam.showRemarks,
      },
    },
    learnerName: learner.name,
    adm: learner.adm,
    gradeLabel: learner.grade,
    examTitle: exam.examTitle,
    totalPoints: learner.totalPoints,
    position: learner.position,
    cohortSize: learner.cohortSize,
    subjects: learner.scores,
    levelsOnly: exam.levelsOnly,
    showPosition: exam.showPosition,
    showRemarks: exam.showRemarks,
  });
}
