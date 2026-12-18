import type { SchoolBrandSettings } from '../components/teach/SchoolPrintShell';
import { getSchoolBrand } from './brand';
import { CBC_POINTS_PER_SUBJECT } from './cbc';
import { formatShortDate } from './learnHelpers';
import { buildReportPdfBlob, type PdfColumn, type PdfReportSpec, type PdfRow, type PdfTone } from './pdfGenerator';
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

/**
 * Collects published exam marks + learner Admission, Assessment Numbers, UPI, and photo
 * and pushes them to /api/portal/sync-exam so parents opening the link in any browser
 * can inspect results as tiles and download the official PDF report.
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
}): Promise<{ ok: boolean; count: number; slug?: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token || !schoolId) return { ok: false, count: 0 };

  const examId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
  const examPathId = getDocIdFromPath(examDoc.path);
  const examTitle = String(examDoc.body?.title ?? examDoc.body?.name ?? examId);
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
  const gradeMap = new Map<string, string>();
  for (const g of examGradesRaw) {
    const norm = normalizeGradeKey(g);
    if (norm && !gradeMap.has(norm)) gradeMap.set(norm, formatGradeLabel(g));
  }
  for (const l of learnerDocs) {
    if (!isLearnerArchived(l.body) && l.body?.grade) {
      const norm = normalizeGradeKey(String(l.body.grade));
      if (norm && !gradeMap.has(norm)) gradeMap.set(norm, formatGradeLabel(String(l.body.grade)));
    }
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

  const portalLearners: Array<Record<string, unknown>> = [];

  for (const gradeLabel of allGrades) {
    const gLearners = extractGradeLearners(learnerDocs, gradeLabel);
    if (gLearners.length === 0) continue;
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

      portalLearners.push({
        name: row.learner.name,
        adm: row.learner.adm,
        assessmentNo,
        upi,
        photoUrl,
        grade: formatGradeLabel(row.learner.grade),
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

  const anonKey = SUPABASE_ANON_KEY;
  const res = await fetch('/api/portal/sync-exam', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(anonKey ? { 'x-supabase-apikey': anonKey } : {}),
    },
    body: JSON.stringify({
      schoolId,
      schoolName: brand.name,
      schoolMotto: brand.motto || '',
      schoolContacts: contactsLine,
      schoolBadge: brand.badge || null,
      examId,
      examTitle,
      slug: toExamPortalSlug(examTitle, examId),
      term: String(examDoc.body?.term ?? ''),
      dateLabel: formatShortDate(
        (examDoc.body?.publishedAt ?? examDoc.body?.closed_at ?? examDoc.body?.created ?? Date.now()) as
          | string
          | number
      ),
      levelsOnly,
      showPosition: examOpts.showPosition !== false,
      showRemarks: examOpts.showRemarks !== false,
      publishedBy: approval?.publishedBy ?? '',
      publishedDateLabel: approval?.publishedDateLabel ?? '',
      learners: portalLearners,
    }),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !contentType.includes('application/json')) return { ok: false, count: 0 };
  const json = (await res.json().catch(() => ({}))) as { count?: number; slug?: string };
  return {
    ok: true,
    count: Number(json.count ?? portalLearners.length),
    slug: typeof json.slug === 'string' ? json.slug : undefined,
  };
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
  return buildReportPdfBlob(buildParentPortalReportSpec(data));
}
