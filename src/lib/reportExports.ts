import type { SchoolBrandSettings } from '../components/teach/SchoolPrintShell';
import { CBC_POINTS_PER_SUBJECT, markToCbc, type RankedEntry } from './cbc';
import { downloadCsvFile, downloadReportPdf } from './download';
import type { PdfColumn, PdfReportSpec, PdfRow, PdfTone } from './pdfGenerator';
import { computeKnecPathwayPercentages } from './resultsAnalysis';
import type {
  ExamApprovalInfo,
  LearnerRef,
  MeritRow,
  SubjectAnalysisRow,
} from './resultsHelpers';
import { formatGradeLabel } from './teachHelpers';

function toSlug(text: string): string {
  return (text || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'report';
}

function cbcTone(category?: 'EE' | 'ME' | 'AE' | 'BE' | null): PdfTone {
  switch (category) {
    case 'EE':
      return 'ee';
    case 'ME':
      return 'me';
    case 'AE':
      return 'ae';
    case 'BE':
      return 'be';
    default:
      return 'muted';
  }
}

function levelStringToTone(level?: string | null): PdfTone {
  const upper = (level || '').trim().toUpperCase();
  if (upper.startsWith('EE')) return 'ee';
  if (upper.startsWith('ME')) return 'me';
  if (upper.startsWith('AE')) return 'ae';
  if (upper.startsWith('BE')) return 'be';
  return 'muted';
}

export function exportMeritListCsv({
  examTitle,
  gradeLabel,
  rows,
  subjects,
  levelsOnly,
  positionLast = false,
}: {
  examTitle: string;
  gradeLabel: string;
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  levelsOnly: boolean;
  positionLast?: boolean;
}): void {
  if (rows.length === 0) return;

  const headers: string[] = positionLast ? ['Name', 'Adm'] : ['Position', 'Name', 'Adm'];
  for (const subj of subjects) headers.push(subj);
  if (!levelsOnly) headers.push('Total Marks');
  headers.push('Total Points', 'Level');
  if (positionLast) headers.push('Position');

  const csvRows: unknown[][] = [headers];
  for (const row of rows) {
    const posVal = row.position !== null ? String(row.position) : '';
    const cols: unknown[] = positionLast
      ? [row.learner.name, row.learner.adm]
      : [posVal, row.learner.name, row.learner.adm];

    for (const subj of subjects) {
      const cell = row.scores[subj];
      if (cell?.level) {
        cols.push(
          levelsOnly || cell.mark === null ? cell.level : `${cell.mark} (${cell.level})`
        );
      } else if (cell?.absent) {
        cols.push('A');
      } else {
        cols.push('');
      }
    }

    if (!levelsOnly) {
      cols.push(row.validCount > 0 && row.totalMarks > 0 ? String(row.totalMarks) : '');
    }
    cols.push(row.validCount > 0 ? String(row.totalPoints) : '');
    cols.push(row.meanLevel ?? '');
    if (positionLast) cols.push(posVal);
    csvRows.push(cols);
  }

  const filename = `${toSlug(examTitle)}-${toSlug(formatGradeLabel(gradeLabel))}-merit-list.csv`;
  downloadCsvFile(filename, csvRows);
}

export function exportMeritListPdf({
  brand,
  examTitle,
  gradeLabel,
  rows,
  subjects,
  levelsOnly,
  approval,
  positionLast = false,
}: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
  positionLast?: boolean;
}): void {
  const gradeText = formatGradeLabel(gradeLabel);
  const maxPossiblePts = subjects.length * CBC_POINTS_PER_SUBJECT;
  const topPts = rows[0]?.validCount ? rows[0].totalPoints : null;

  const columns: PdfColumn[] = [];
  if (!positionLast) {
    columns.push({ header: 'Pos', align: 'center', weight: 0.55, minWidthPt: 26 });
  }
  columns.push({ header: 'Learner Name', align: 'left', weight: 2.1, minWidthPt: 92 });
  columns.push({ header: 'Adm', align: 'left', weight: 0.85, minWidthPt: 38 });
  for (const subj of subjects) {
    columns.push({ header: subj, align: 'center', weight: 0.85, minWidthPt: 34 });
  }
  if (!levelsOnly) {
    columns.push({ header: 'Marks', align: 'right', weight: 0.8, minWidthPt: 34 });
  }
  columns.push({ header: 'Pts', align: 'right', weight: 0.7, minWidthPt: 30 });
  columns.push({ header: 'Level', align: 'center', weight: 0.75, minWidthPt: 34 });
  if (positionLast) {
    columns.push({ header: 'Pos', align: 'center', weight: 0.55, minWidthPt: 26 });
  }

  const pdfRows: PdfRow[] = rows.map((row) => {
    const posStr = row.position !== null ? String(row.position) : '-';
    const highlight: PdfRow['highlight'] =
      row.validCount > 0 && row.position === 1
        ? 'gold'
        : row.validCount > 0 && row.position === 2
        ? 'silver'
        : row.validCount > 0 && row.position === 3
        ? 'bronze'
        : undefined;

    const cells: PdfRow['cells'] = [];
    if (!positionLast) {
      cells.push({ text: posStr, bold: true, tone: 'navy' });
    }
    cells.push({ text: row.learner.name, bold: true, tone: 'navy' });
    cells.push({ text: row.learner.adm, tone: 'muted' });

    for (const subj of subjects) {
      const cell = row.scores[subj];
      if (cell?.level) {
        cells.push({
          text: levelsOnly || cell.mark === null ? cell.level : `${cell.mark} ${cell.level}`,
          bold: true,
          tone: cbcTone(cell.category),
        });
      } else if (cell?.absent) {
        cells.push({ text: 'A', tone: 'ae' });
      } else {
        cells.push({ text: '-', tone: 'muted' });
      }
    }

    if (!levelsOnly) {
      cells.push({
        text: row.validCount > 0 && row.totalMarks > 0 ? String(row.totalMarks) : '-',
        bold: true,
      });
    }
    cells.push({
      text: row.validCount > 0 ? String(row.totalPoints) : '-',
      bold: true,
      tone: 'navy',
    });
    cells.push({
      text: row.meanLevel ?? '-',
      bold: true,
      tone: levelStringToTone(row.meanLevel),
    });
    if (positionLast) {
      cells.push({ text: posStr, bold: true, tone: 'navy' });
    }

    return { cells, highlight };
  });

  const sections: PdfReportSpec['sections'] = [
    {
      kind: 'stats',
      items: [
        { label: 'Learners', value: String(rows.length) },
        { label: 'Subjects', value: String(subjects.length) },
        {
          label: 'Top Points',
          value: topPts !== null ? (maxPossiblePts > 0 ? `${topPts}/${maxPossiblePts}` : `${topPts} pts`) : '-',
        },
        { label: 'Format', value: levelsOnly ? 'Levels Only' : 'With Marks' },
      ],
    },
    {
      kind: 'table',
      columns,
      rows: pdfRows,
    },
  ];

  if (approval) {
    sections.push({
      kind: 'note',
      title: 'Official Approval',
      lines: [`Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`],
    });
  }

  downloadReportPdf(`${toSlug(examTitle)}-${toSlug(gradeText)}-merit-list.pdf`, {
    brand,
    reportTitle: levelsOnly ? 'CBC Levels Merit List' : 'Official Merit List',
    subtitle: `${examTitle} · ${gradeText}`,
    footerNote: `${examTitle} · ${gradeText}`,
    orientation: columns.length >= 7 ? 'landscape' : 'portrait',
    sections,
  });
}

export function exportSubjectRankingPdf({
  brand,
  examTitle,
  gradeLabel,
  subject,
  ranking,
  levelsOnly,
  approval,
}: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  subject: string;
  ranking: ReadonlyArray<RankedEntry<LearnerRef>>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
}): void {
  const gradeText = formatGradeLabel(gradeLabel);
  const columns: PdfColumn[] = [
    { header: 'Pos', align: 'center', weight: 0.6 },
    { header: 'Adm', align: 'left', weight: 1.0 },
    { header: 'Learner Name', align: 'left', weight: 2.6 },
    ...(!levelsOnly ? [{ header: 'Mark (%)', align: 'right' as const, weight: 0.9 }] : []),
    { header: 'Level', align: 'center', weight: 0.9 },
    { header: 'Points', align: 'right', weight: 0.8 },
  ];

  const rows: PdfRow[] = ranking.map((entry) => {
    const posStr = entry.position !== null ? String(entry.position) : '-';
    const cbc = entry.mark !== null ? markToCbc(entry.mark) : null;
    const highlight: PdfRow['highlight'] =
      entry.position === 1
        ? 'gold'
        : entry.position === 2
        ? 'silver'
        : entry.position === 3
        ? 'bronze'
        : undefined;

    const cells: PdfRow['cells'] = [
      { text: posStr, bold: true, tone: 'navy' },
      { text: entry.item.adm, tone: 'muted' },
      { text: entry.item.name, bold: true, tone: 'navy' },
    ];
    if (!levelsOnly) {
      cells.push({
        text: entry.isAbsent ? 'A' : entry.mark !== null ? `${entry.mark}%` : '-',
        bold: true,
      });
    }
    cells.push({
      text: cbc?.level ?? (entry.isAbsent ? 'Absent' : '-'),
      bold: true,
      tone: cbcTone(cbc?.category),
    });
    cells.push({
      text: cbc ? String(cbc.points) : '-',
      bold: true,
      tone: 'navy',
    });

    return { cells, highlight };
  });

  const sections: PdfReportSpec['sections'] = [
    {
      kind: 'stats',
      items: [
        { label: 'Subject', value: subject },
        { label: 'Class', value: gradeText },
        { label: 'Learners', value: String(ranking.length) },
      ],
    },
    { kind: 'table', columns, rows },
  ];

  if (approval) {
    sections.push({
      kind: 'note',
      title: 'Official Approval',
      lines: [`Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`],
    });
  }

  downloadReportPdf(`${toSlug(examTitle)}-${toSlug(gradeText)}-${toSlug(subject)}-ranking.pdf`, {
    brand,
    reportTitle: `${subject} Subject Ranking`,
    subtitle: `${examTitle} · ${gradeText}`,
    footerNote: `${examTitle} · ${gradeText} · ${subject}`,
    orientation: 'portrait',
    sections,
  });
}

export function exportAnalysisPdf({
  brand,
  examTitle,
  gradeLabel,
  previousExamTitle,
  analysisRows,
  levelsOnly,
  approval,
}: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  previousExamTitle?: string | null;
  analysisRows: ReadonlyArray<SubjectAnalysisRow>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
}): void {
  const gradeText = formatGradeLabel(gradeLabel);
  const columns: PdfColumn[] = [
    { header: 'Subject', align: 'left', weight: 1.5 },
    { header: 'Assessed', align: 'right', weight: 0.8 },
    ...(!levelsOnly ? [{ header: 'Mean %', align: 'right' as const, weight: 0.9 }] : []),
    { header: 'Mean Pts', align: 'right', weight: 0.9 },
    { header: 'Level', align: 'center', weight: 0.8 },
    { header: 'vs Prev', align: 'right', weight: 0.9 },
    { header: 'EE', align: 'center', weight: 0.6 },
    { header: 'ME', align: 'center', weight: 0.6 },
    { header: 'AE', align: 'center', weight: 0.6 },
    { header: 'BE', align: 'center', weight: 0.6 },
  ];

  const rows: PdfRow[] = analysisRows.map((row) => {
    const delta = levelsOnly ? row.pointsDelta : row.markDelta;
    const deltaText =
      delta === null
        ? '-'
        : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}${levelsOnly ? ' pts' : '%'}`;

    const cells: PdfRow['cells'] = [
      { text: row.subject, bold: true, tone: 'navy' },
      { text: String(row.satCount), tone: 'muted' },
    ];
    if (!levelsOnly) {
      cells.push({
        text: row.meanMark !== null ? `${row.meanMark.toFixed(1)}%` : '-',
        bold: true,
      });
    }
    cells.push({
      text: row.meanPoints !== null ? row.meanPoints.toFixed(2) : '-',
      bold: true,
      tone: 'navy',
    });
    cells.push({
      text: row.meanLevel ?? '-',
      bold: true,
      tone: levelStringToTone(row.meanLevel),
    });
    cells.push({
      text: deltaText,
      bold: delta !== null && delta !== 0,
      tone: delta === null || delta === 0 ? 'muted' : delta > 0 ? 'ee' : 'be',
    });
    cells.push({ text: String(row.counts.EE), bold: true, tone: 'ee' });
    cells.push({ text: String(row.counts.ME), bold: true, tone: 'me' });
    cells.push({ text: String(row.counts.AE), bold: true, tone: 'ae' });
    cells.push({ text: String(row.counts.BE), bold: true, tone: 'be' });

    return { cells };
  });

  const sections: PdfReportSpec['sections'] = [
    {
      kind: 'stats',
      items: [
        { label: 'Class', value: gradeText },
        { label: 'Subjects', value: String(analysisRows.length) },
        {
          label: 'Comparison',
          value: previousExamTitle ? previousExamTitle : 'Baseline exam',
        },
      ],
    },
    { kind: 'table', columns, rows },
  ];

  if (approval) {
    sections.push({
      kind: 'note',
      title: 'Official Approval',
      lines: [`Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`],
    });
  }

  downloadReportPdf(`${toSlug(examTitle)}-${toSlug(gradeText)}-analysis.pdf`, {
    brand,
    reportTitle: 'Subject Performance Analysis',
    subtitle: `${examTitle} · ${gradeText}`,
    footerNote: `${examTitle} · ${gradeText} · Analysis`,
    orientation: 'landscape',
    sections,
  });
}

export function exportLearnerReportPdf({
  brand,
  learnerName,
  adm,
  gradeLabel,
  examTitle,
  term,
  dateLabel,
  totalPoints,
  meanLevel,
  meanMark,
  position,
  cohortSize,
  subjects,
  levelsOnly,
  approval,
}: {
  brand: SchoolBrandSettings;
  learnerName: string;
  adm?: string;
  gradeLabel?: string;
  examTitle: string;
  term?: string;
  dateLabel?: string;
  totalPoints: number;
  meanLevel: string | null;
  meanMark: number | null;
  position: number | null;
  cohortSize: number;
  subjects: ReadonlyArray<{
    code: string;
    absent: boolean;
    mark: number | null;
    level: string | null;
    points: number | null;
    category: 'EE' | 'ME' | 'AE' | 'BE' | null;
  }>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
}): void {
  const columns: PdfColumn[] = [
    { header: 'Subject', align: 'left', weight: 2.2 },
    ...(!levelsOnly ? [{ header: 'Mark (%)', align: 'right' as const, weight: 1.0 }] : []),
    { header: 'CBC Level', align: 'center', weight: 1.1 },
    { header: 'Points', align: 'right', weight: 0.9 },
    { header: 'Status', align: 'left', weight: 1.4 },
  ];

  const rows: PdfRow[] = subjects.map((subj) => {
    const cells: PdfRow['cells'] = [{ text: subj.code, bold: true, tone: 'navy' }];
    if (!levelsOnly) {
      cells.push({
        text: subj.absent ? 'A' : subj.mark !== null ? `${subj.mark}%` : '-',
        bold: true,
      });
    }
    cells.push({
      text: subj.level ?? (subj.absent ? 'Absent' : '-'),
      bold: true,
      tone: cbcTone(subj.category),
    });
    cells.push({
      text: subj.points !== null ? `${subj.points} / 8` : '-',
      bold: true,
      tone: 'navy',
    });
    cells.push({
      text: subj.absent
        ? 'Absent'
        : subj.category === 'EE'
        ? 'Exceeding Expectations'
        : subj.category === 'ME'
        ? 'Meeting Expectations'
        : subj.category === 'AE'
        ? 'Approaching Expectations'
        : subj.category === 'BE'
        ? 'Below Expectations'
        : 'Not entered',
      tone: cbcTone(subj.category),
    });
    return { cells };
  });

  const maxPts = subjects.length * CBC_POINTS_PER_SUBJECT;
  const statItems: Array<{ label: string; value: string }> = [
    { label: 'Total Points', value: maxPts > 0 ? `${totalPoints}/${maxPts}` : `${totalPoints}` },
    {
      label: 'Mean Level',
      value:
        meanLevel && !levelsOnly && meanMark !== null
          ? `${meanLevel} (${Math.round(meanMark)}%)`
          : meanLevel ?? '-',
    },
  ];
  if (brand.examOpts.showPosition) {
    statItems.push({
      label: 'Position',
      value: position ? `#${position}${cohortSize > 0 ? ` of ${cohortSize}` : ''}` : '-',
    });
  }

  const sections: PdfReportSpec['sections'] = [
    { kind: 'stats', items: statItems },
    { kind: 'table', columns, rows },
  ];

  const pathways = computeKnecPathwayPercentages(subjects);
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

  if (brand.examOpts.showRemarks) {
    sections.push({
      kind: 'note',
      title: 'Remarks',
      lines: [
        'Class Teacher: ____________________________________________________________',
        'Head Teacher:  ____________________________________________________________',
      ],
    });
  }

  if (approval) {
    sections.push({
      kind: 'note',
      title: 'Official Approval',
      lines: [`Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`],
    });
  }

  const subtitleParts = [
    learnerName,
    adm && adm !== '—' ? `Adm ${adm}` : '',
    gradeLabel ? formatGradeLabel(gradeLabel) : '',
    examTitle,
    term,
    dateLabel,
  ].filter(Boolean);

  downloadReportPdf(`${toSlug(learnerName)}-${toSlug(examTitle)}-report-card.pdf`, {
    brand,
    reportTitle: 'Learner Assessment Report Card',
    subtitle: subtitleParts.join(' · '),
    footerNote: `${learnerName} · ${examTitle}`,
    orientation: 'portrait',
    sections,
  });
}

export function exportMarksheetPdf({
  brand,
  examTitle,
  gradeLabel,
  subject,
  rows,
  levelsOnly,
  classMean,
  classMeanPoints,
  classMeanLevel,
}: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  subject: string;
  rows: ReadonlyArray<{
    index: number;
    adm: string;
    name: string;
    mark: number | null;
    absent: boolean;
    level: string | null;
    points: number | null;
    category: 'EE' | 'ME' | 'AE' | 'BE' | null;
  }>;
  levelsOnly: boolean;
  classMean: number | null;
  classMeanPoints: number | null;
  classMeanLevel: string | null;
}): void {
  const gradeText = formatGradeLabel(gradeLabel);
  const columns: PdfColumn[] = [
    { header: '#', align: 'center', weight: 0.5 },
    { header: 'Adm', align: 'left', weight: 1.0 },
    { header: 'Learner Name', align: 'left', weight: 2.6 },
    ...(!levelsOnly ? [{ header: 'Mark (%)', align: 'right' as const, weight: 0.9 }] : []),
    { header: 'CBC Level', align: 'center', weight: 0.9 },
    { header: 'Points', align: 'right', weight: 0.8 },
  ];

  const pdfRows: PdfRow[] = rows.map((r) => {
    const cells: PdfRow['cells'] = [
      { text: String(r.index), tone: 'muted' },
      { text: r.adm, tone: 'muted' },
      { text: r.name, bold: true, tone: 'navy' },
    ];
    if (!levelsOnly) {
      cells.push({
        text: r.absent ? 'A' : r.mark !== null ? String(r.mark) : '-',
        bold: true,
      });
    }
    cells.push({
      text: r.level ?? (r.absent ? 'Absent' : '-'),
      bold: true,
      tone: cbcTone(r.category),
    });
    cells.push({
      text: r.points !== null ? String(r.points) : '-',
      bold: true,
      tone: 'navy',
    });
    return { cells };
  });

  const statItems: Array<{ label: string; value: string }> = [
    { label: 'Class', value: gradeText },
    { label: 'Subject', value: subject },
    { label: 'Learners', value: String(rows.length) },
  ];
  if (!levelsOnly && classMean !== null) {
    statItems.push({ label: 'Mean Mark', value: `${classMean.toFixed(1)}%` });
  }
  statItems.push({
    label: 'Mean Points',
    value:
      classMeanPoints !== null
        ? `${classMeanPoints.toFixed(2)}/8${classMeanLevel ? ` (${classMeanLevel})` : ''}`
        : '-',
  });

  downloadReportPdf(`${toSlug(examTitle)}-${toSlug(gradeText)}-${toSlug(subject)}-marks.pdf`, {
    brand,
    reportTitle: `${subject} Assessment Marksheet`,
    subtitle: `${examTitle} · ${gradeText}`,
    footerNote: `${examTitle} · ${gradeText} · ${subject}`,
    orientation: 'portrait',
    sections: [
      { kind: 'stats', items: statItems },
      { kind: 'table', columns, rows: pdfRows },
    ],
  });
}

export function exportTimetablePdf({
  brand,
  filename,
  reportTitle,
  subtitle,
  tables,
}: {
  brand: SchoolBrandSettings;
  filename: string;
  reportTitle: string;
  subtitle: string;
  tables: Array<{
    title?: string;
    columns: PdfColumn[];
    rows: PdfRow[];
  }>;
}): void {
  const sections: PdfReportSpec['sections'] = tables.map((t) => ({
    kind: 'table',
    title: t.title,
    columns: t.columns,
    rows: t.rows,
  }));

  downloadReportPdf(filename, {
    brand,
    reportTitle,
    subtitle,
    footerNote: subtitle,
    orientation: 'landscape',
    sections,
  });
}
