import { PRODUCT_ATTRIBUTION } from './brand';
import { triggerBlobDownload } from './download';
import { formatSubjectRoleLabel } from './teacherRoleLabel';
import { parseGradeNumber } from './cbc';
import {
  DAYS,
  DAY_SHORT_UPPER,
  DEFAULT_CLUB_CONFIG,
  JSS_GRADES,
  UPPER_PRIMARY_GRADES,
  buildTeacherCodeEntries,
  buildTeacherCodeLookup,
  buildTeacherUnifiedDaySchedule,
  computeRoutineColumnSegments,
  formatMatrixCellLabel,
  formatTime12h,
  getClubSpanRange,
  getWholeColumnRoutineLabel,
  isNonTeachingPeriod,
  sortTimetableGrades,
  type ClubConfig,
  type DayKey,
  type PeriodsByLevel,
  type SlotsMap,
  type TeacherCodeEntry,
  type TimetableLevel,
  type TimetablePeriod,
} from './timetableHelpers';
import { formatGradeLabel, gradesMatch } from './teachHelpers';
import type { UserProfile } from '../types/app';

const PAGE_W = 841.89; // A4 landscape pt
const PAGE_H = 595.28;
const MARGIN_X = 28;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

type Rgb = readonly [number, number, number];

const C = {
  black: [0.06, 0.08, 0.14] as Rgb,
  navy: [0.051, 0.106, 0.369] as Rgb,
  primary: [0.0, 0.19, 0.72] as Rgb,
  gold: [0.851, 0.635, 0.106] as Rgb,
  muted: [0.34, 0.38, 0.48] as Rgb,
  border: [0.16, 0.19, 0.27] as Rgb,
  borderLight: [0.55, 0.59, 0.68] as Rgb,
  headerFill: [0.945, 0.957, 0.985] as Rgb,
  bandFill: [0.968, 0.972, 0.982] as Rgb,
  clubFill: [0.94, 0.975, 0.96] as Rgb,
  watermark: [0.935, 0.942, 0.962] as Rgb,
  white: [1, 1, 1] as Rgb,
} as const;

function f(n: number): string {
  return n.toFixed(2);
}

function pdfEscape(raw: string): string {
  const safe = raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u00B7]/g, ' - ')
    .replace(/[^\x20-\x7E]/g, ' ');
  return safe.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function approxTextWidth(text: string, size: number, bold = false): number {
  const factor = bold ? 0.55 : 0.5;
  return text.length * size * factor;
}

class PageCanvas {
  ops: string[] = [];

  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    opts?: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }
  ) {
    if (opts?.fill) {
      this.ops.push(`${f(opts.fill[0])} ${f(opts.fill[1])} ${f(opts.fill[2])} rg`);
    }
    if (opts?.stroke) {
      this.ops.push(`${f(opts.stroke[0])} ${f(opts.stroke[1])} ${f(opts.stroke[2])} RG`);
      this.ops.push(`${f(opts.lineWidth ?? 0.5)} w`);
    }
    const op = opts?.fill && opts?.stroke ? 'B' : opts?.fill ? 'f' : 'S';
    this.ops.push(`${f(x)} ${f(y)} ${f(w)} ${f(h)} re ${op}`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.5) {
    this.ops.push(`${f(color[0])} ${f(color[1])} ${f(color[2])} RG`);
    this.ops.push(`${f(width)} w`);
    this.ops.push(`${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`);
  }

  text(
    raw: string,
    x: number,
    y: number,
    opts: {
      font?: 'F1' | 'F2' | 'F3' | 'F4';
      size: number;
      color?: Rgb;
      align?: 'left' | 'center' | 'right';
      boxW?: number;
      maxW?: number;
    }
  ) {
    const clean = pdfEscape(raw);
    if (!clean.trim()) return;
    const isBold = opts.font === 'F2' || opts.font === 'F4';
    let textToDraw = clean;
    const maxW = opts.maxW ?? opts.boxW;
    if (maxW && maxW > 6) {
      while (textToDraw.length > 2 && approxTextWidth(textToDraw, opts.size, isBold) > maxW) {
        textToDraw = textToDraw.slice(0, -1);
      }
    }
    const estW = approxTextWidth(textToDraw, opts.size, isBold);
    let drawX = x;
    if (opts.align === 'center' && opts.boxW !== undefined) {
      drawX = x + Math.max(0, (opts.boxW - estW) / 2);
    } else if (opts.align === 'right' && opts.boxW !== undefined) {
      drawX = x + Math.max(0, opts.boxW - estW);
    }
    const col = opts.color ?? C.black;
    this.ops.push('BT');
    this.ops.push(`/${opts.font ?? 'F1'} ${f(opts.size)} Tf`);
    this.ops.push(`${f(col[0])} ${f(col[1])} ${f(col[2])} rg`);
    this.ops.push(`1 0 0 1 ${f(drawX)} ${f(y)} Tm`);
    this.ops.push(`(${textToDraw}) Tj`);
    this.ops.push('ET');
  }

  /**
   * Draws rotated vertical text reading bottom-to-top, centered inside box (x, y, w, h).
   */
  verticalText(
    raw: string,
    x: number,
    y: number,
    w: number,
    h: number,
    opts: {
      font?: 'F1' | 'F2' | 'F3' | 'F4';
      size: number;
      color?: Rgb;
    }
  ) {
    const clean = pdfEscape(raw);
    if (!clean.trim()) return;
    const isBold = opts.font === 'F2' || opts.font === 'F4';
    let fontSize = opts.size;
    while (fontSize > 4.2 && approxTextWidth(clean, fontSize, isBold) > h - 8) {
      fontSize -= 0.4;
    }
    const textW = approxTextWidth(clean, fontSize, isBold);
    const drawX = x + w / 2 + fontSize * 0.34;
    const drawY = y + Math.max(4, (h - textW) / 2);
    const col = opts.color ?? C.navy;
    this.ops.push('BT');
    this.ops.push(`/${opts.font ?? 'F2'} ${f(fontSize)} Tf`);
    this.ops.push(`${f(col[0])} ${f(col[1])} ${f(col[2])} rg`);
    this.ops.push(`0 1 -1 0 ${f(drawX)} ${f(drawY)} Tm`);
    this.ops.push(`(${clean}) Tj`);
    this.ops.push('ET');
  }

  watermarkMH() {
    // Subtle geometric Mwalimu Hub monogram behind the grid (never obscures text)
    const cx = PAGE_W / 2;
    const cy = PAGE_H / 2 - 8;
    this.rect(cx - 122, cy - 95, 28, 190, { fill: C.watermark });
    this.rect(cx + 94, cy - 95, 28, 190, { fill: C.watermark });
    this.rect(cx - 56, cy - 95, 24, 150, { fill: C.watermark });
    this.rect(cx + 32, cy - 95, 24, 150, { fill: C.watermark });
    this.rect(cx - 32, cy - 8, 64, 24, { fill: C.watermark });
    // Diagonal wing strokes
    this.ops.push(`${f(C.watermark[0])} ${f(C.watermark[1])} ${f(C.watermark[2])} rg`);
    this.ops.push(
      `${f(cx - 122)} ${f(cy + 95)} m ${f(cx - 94)} ${f(cy + 95)} l ${f(cx - 44)} ${f(cy + 2)} l ${f(cx - 72)} ${f(cy + 2)} l f`
    );
    this.ops.push(
      `${f(cx + 122)} ${f(cy + 95)} m ${f(cx + 94)} ${f(cy + 95)} l ${f(cx + 44)} ${f(cy + 2)} l ${f(cx + 72)} ${f(cy + 2)} l f`
    );
  }
}

function assemblePdf(pages: PageCanvas[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let byteLength = encoder.encode(chunks[0]).length;

  const pushObj = (id: number, body: string) => {
    offsets[id] = byteLength;
    const serialized = `${id} 0 obj\n${body}\nendobj\n`;
    chunks.push(serialized);
    byteLength += encoder.encode(serialized).length;
  };

  const pageObjIds: number[] = [];
  let nextObjId = 7;
  const pagePairs = pages.map((canvas) => {
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    pageObjIds.push(pageId);
    return { pageId, contentId, stream: canvas.ops.join('\n') };
  });

  pushObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  pushObj(
    2,
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`
  );
  pushObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pushObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pushObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  pushObj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>');

  for (const pair of pagePairs) {
    const streamBytes = encoder.encode(pair.stream).length;
    pushObj(
      pair.pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PAGE_W)} ${f(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${pair.contentId} 0 R >>`
    );
    pushObj(
      pair.contentId,
      `<< /Length ${streamBytes} >>\nstream\n${pair.stream}\nendstream`
    );
  }

  const xrefOffset = byteLength;
  const totalObjs = offsets.length;
  const xrefLines = [`xref\n0 ${totalObjs}\n0000000000 65535 f \n`];
  for (let i = 1; i < totalObjs; i += 1) {
    xrefLines.push(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  return encoder.encode(chunks.join('') + xrefLines.join(''));
}

function drawExecutiveHeader(
  c: PageCanvas,
  opts: {
    schoolName: string;
    title: string;
    subtitle: string;
    metaRight?: string;
  }
): number {
  const topY = PAGE_H - 22;
  // Crisp top navy + gold hairline rule
  c.rect(MARGIN_X, topY - 3, CONTENT_W, 3, { fill: C.navy });
  c.rect(MARGIN_X, topY - 4.5, 96, 1.5, { fill: C.gold });

  // School name uppercase tracked style
  c.text(opts.schoolName.toUpperCase(), MARGIN_X, topY - 21, {
    font: 'F2',
    size: 10.5,
    color: C.muted,
    align: 'center',
    boxW: CONTENT_W,
  });

  // Main timetable title
  c.text(opts.title.toUpperCase(), MARGIN_X, topY - 40, {
    font: 'F2',
    size: 17,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });

  // Subtitle row
  c.text(opts.subtitle, MARGIN_X, topY - 52, {
    font: 'F1',
    size: 7.5,
    color: C.muted,
    align: 'center',
    boxW: CONTENT_W,
  });

  if (opts.metaRight) {
    c.text(opts.metaRight, MARGIN_X, topY - 52, {
      font: 'F3',
      size: 7.5,
      color: C.muted,
      align: 'right',
      boxW: CONTENT_W,
    });
  }

  return topY - 62;
}

function drawFooter(
  c: PageCanvas,
  leftText: string,
  pageNum: number,
  totalPages: number
) {
  const ruleY = 28;
  c.line(MARGIN_X, ruleY, PAGE_W - MARGIN_X, ruleY, C.borderLight, 0.5);
  c.text(leftText, MARGIN_X, 16, {
    font: 'F3',
    size: 7.5,
    color: C.muted,
    align: 'left',
  });
  c.text(PRODUCT_ATTRIBUTION, MARGIN_X, 16, {
    font: 'F4',
    size: 7.5,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });
  c.text(`Page ${pageNum} of ${totalPages}`, MARGIN_X, 16, {
    font: 'F3',
    size: 7.5,
    color: C.muted,
    align: 'right',
    boxW: CONTENT_W,
  });
}

function getSlot(
  slotsMap: SlotsMap,
  grade: string,
  day: DayKey,
  periodId: string
) {
  const gKey = Object.keys(slotsMap).find((k) => gradesMatch(k, grade));
  if (!gKey) return null;
  return slotsMap[gKey]?.[day]?.[periodId] ?? null;
}

function shortGradeNumber(grade: string): string {
  const num = parseGradeNumber(grade);
  return num !== null ? String(num) : formatGradeLabel(grade).replace(/^Grade\s+/i, '');
}

function drawMasterLevelPage(
  c: PageCanvas,
  opts: {
    schoolName: string;
    level: TimetableLevel;
    periods: ReadonlyArray<TimetablePeriod>;
    grades: ReadonlyArray<string>;
    slotsMap: SlotsMap;
    clubConfig: ClubConfig;
    teacherEntries: ReadonlyArray<TeacherCodeEntry>;
    teacherLookup: Map<string, number>;
    preparedBy?: string;
    termLabel?: string;
    pageNum: number;
    totalPages: number;
  }
) {
  c.watermarkMH();

  const isJss = opts.level === 'jss';
  const title = isJss ? 'JSS MASTER TIMETABLE' : 'UPPER PRIMARY MASTER TIMETABLE';
  const gradeRange = isJss ? 'Grades 7 - 9' : 'Grades 4 - 6';
  const subtitle = [gradeRange, opts.termLabel || 'Monday to Friday'].filter(Boolean).join('  |  ');
  const gridTopY = drawExecutiveHeader(c, {
    schoolName: opts.schoolName,
    title,
    subtitle,
    metaRight: opts.preparedBy ? `Prepared by: ${opts.preparedBy}` : 'Prepared by DOS',
  });

  const dayColW = 34;
  const grColW = 24;
  const periodsAreaW = CONTENT_W - dayColW - grColW;

  // Give narrow band columns slightly less width so lesson cells breathe cleanly
  const weights = opts.periods.map((p) => (isNonTeachingPeriod(p) ? 0.62 : 1));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  const colWidths = weights.map((w) => (w / totalWeight) * periodsAreaW);
  const colXs: number[] = [];
  let cursorX = MARGIN_X + dayColW + grColW;
  for (const w of colWidths) {
    colXs.push(cursorX);
    cursorX += w;
  }

  const headerH = 26;
  const legendReserve = 78;
  const availableGridH = Math.max(240, gridTopY - (34 + legendReserve) - headerH);
  const numGrades = opts.grades.length || 3;
  const rowH = availableGridH / (DAYS.length * numGrades);
  const dayH = rowH * numGrades;

  // Draw Header Row
  const hdrY = gridTopY - headerH;
  c.rect(MARGIN_X, hdrY, dayColW, headerH, { fill: C.headerFill, stroke: C.border, lineWidth: 0.7 });
  c.text('DAY', MARGIN_X, hdrY + headerH / 2 - 2.6, {
    font: 'F2',
    size: 7.5,
    color: C.navy,
    align: 'center',
    boxW: dayColW,
  });

  c.rect(MARGIN_X + dayColW, hdrY, grColW, headerH, {
    fill: C.headerFill,
    stroke: C.border,
    lineWidth: 0.7,
  });
  c.text('GR', MARGIN_X + dayColW, hdrY + headerH / 2 - 2.6, {
    font: 'F2',
    size: 7.5,
    color: C.navy,
    align: 'center',
    boxW: grColW,
  });

  opts.periods.forEach((p, idx) => {
    const cx = colXs[idx];
    const cw = colWidths[idx];
    c.rect(cx, hdrY, cw, headerH, {
      fill: isNonTeachingPeriod(p) ? C.bandFill : C.headerFill,
      stroke: C.border,
      lineWidth: 0.6,
    });
    c.text(formatTime12h(p.start) || p.label, cx, hdrY + 15.2, {
      font: 'F2',
      size: 5.5,
      color: C.navy,
      align: 'center',
      boxW: cw,
    });
    c.text(formatTime12h(p.end), cx, hdrY + 6.2, {
      font: 'F1',
      size: 5.3,
      color: C.muted,
      align: 'center',
      boxW: cw,
    });
  });

  // Draw Day & Grade Rows
  const usedTeacherCodes = new Set<number>();

  DAYS.forEach((day, dayIdx) => {
    const dayTopY = hdrY - dayIdx * dayH;
    const dayBottomY = dayTopY - dayH;

    // Merged DAY label cell
    c.rect(MARGIN_X, dayBottomY, dayColW, dayH, {
      stroke: C.border,
      lineWidth: 0.9,
    });
    c.text(DAY_SHORT_UPPER[day], MARGIN_X, dayBottomY + dayH / 2 - 2.5, {
      font: 'F2',
      size: 7.5,
      color: C.navy,
      align: 'center',
      boxW: dayColW,
    });

    const clubSpan = getClubSpanRange(opts.periods, day, opts.clubConfig, opts.level);

    // Draw each grade row inside the day
    opts.grades.forEach((grade, gIdx) => {
      const rTopY = dayTopY - gIdx * rowH;
      const rBotY = rTopY - rowH;

      // GR cell
      c.rect(MARGIN_X + dayColW, rBotY, grColW, rowH, {
        stroke: C.borderLight,
        lineWidth: 0.45,
      });
      c.text(shortGradeNumber(grade), MARGIN_X + dayColW, rBotY + rowH / 2 - 2.5, {
        font: 'F2',
        size: 7.5,
        color: C.black,
        align: 'center',
        boxW: grColW,
      });

      opts.periods.forEach((period, pIdx) => {
        const cx = colXs[pIdx];
        const cw = colWidths[pIdx];

        // Skip individual cells covered by merged CLUBS block
        if (clubSpan && pIdx >= clubSpan.startIdx && pIdx <= clubSpan.endIdx) {
          return;
        }

        const isBand = isNonTeachingPeriod(period);
        if (isBand) {
          // Subtle shaded band border; letter drawn once per day below
          c.line(cx, rBotY, cx, rTopY, C.borderLight, 0.45);
          c.line(cx + cw, rBotY, cx + cw, rTopY, C.borderLight, 0.45);
          return;
        }

        c.rect(cx, rBotY, cw, rowH, {
          stroke: C.borderLight,
          lineWidth: 0.45,
        });

        const slot = getSlot(opts.slotsMap, grade, day, period.id);
        if (slot) {
          const label = formatMatrixCellLabel(slot, opts.teacherLookup);
          const matchCode = label.match(/\s(\d+)$/);
          if (matchCode) usedTeacherCodes.add(Number(matchCode[1]));
          c.text(label, cx, rBotY + rowH / 2 - 2.4, {
            font: 'F2',
            size: cw < 38 ? 5.8 : 6.6,
            color: C.black,
            align: 'center',
            boxW: cw,
          });
        }
      });
    });

    // Draw merged CLUBS cell spanning all grades in the day
    if (clubSpan) {
      const spanX = colXs[clubSpan.startIdx];
      const spanEndX = colXs[clubSpan.endIdx] + colWidths[clubSpan.endIdx];
      const spanW = spanEndX - spanX;
      c.rect(spanX, dayBottomY, spanW, dayH, {
        fill: C.clubFill,
        stroke: C.border,
        lineWidth: 0.8,
      });
      const clubTitle = (opts.clubConfig.label || 'CLUBS').toUpperCase().split('').join(' ');
      c.text(clubTitle, spanX, dayBottomY + dayH / 2 - 4, {
        font: 'F2',
        size: 12,
        color: C.navy,
        align: 'center',
        boxW: spanW,
      });
    }

    // Crisp horizontal separator between days
    c.line(MARGIN_X, dayBottomY, MARGIN_X + CONTENT_W, dayBottomY, C.border, 1.0);
  });

  // Draw continuous whole-column school routine blocks (e.g. LUNCH BREAK, MORNING BREAK)
  opts.periods.forEach((period, pIdx) => {
    if (!isNonTeachingPeriod(period)) return;
    const cx = colXs[pIdx];
    const cw = colWidths[pIdx];
    const segments = computeRoutineColumnSegments(opts.periods, pIdx, opts.clubConfig, opts.level);
    const label = getWholeColumnRoutineLabel(period);
    for (const seg of segments) {
      const segTopY = hdrY - seg.startDayIdx * dayH;
      const segH = seg.daySpan * dayH;
      const segBotY = segTopY - segH;
      c.rect(cx, segBotY, cw, segH, {
        fill: C.bandFill,
        stroke: C.border,
        lineWidth: 0.7,
      });
      c.verticalText(label, cx, segBotY, cw, segH, {
        font: 'F2',
        size: 7.5,
        color: C.navy,
      });
    }
  });

  // Outer crisp frame around the entire grid
  const gridBotY = hdrY - DAYS.length * dayH;
  c.rect(MARGIN_X, gridBotY, CONTENT_W, gridTopY - gridBotY, {
    stroke: C.border,
    lineWidth: 1.1,
  });

  // Bottom TEACHERS Legend (4-column grid matching the template)
  const legendTopY = gridBotY - 12;
  c.text('TEACHERS', MARGIN_X, legendTopY, {
    font: 'F2',
    size: 8.2,
    color: C.navy,
    align: 'left',
  });

  const relevantTeachers = opts.teacherEntries.filter(
    (e) => usedTeacherCodes.has(e.code) || e.levels.includes(opts.level)
  );
  const legendList = relevantTeachers.length > 0 ? relevantTeachers : opts.teacherEntries;
  const cols = 4;
  const colW = CONTENT_W / cols;
  const maxRows = 3;
  const shown = legendList.slice(0, cols * maxRows);

  shown.forEach((entry, idx) => {
    const colIdx = idx % cols;
    const rowIdx = Math.floor(idx / cols);
    const lx = MARGIN_X + colIdx * colW;
    const ly = legendTopY - 13 - rowIdx * 20;
    const teacherName = entry.teacher.name || entry.teacher.username;
    c.text(`${entry.code}. ${teacherName}`, lx, ly, {
      font: 'F2',
      size: 6.9,
      color: C.black,
      maxW: colW - 10,
    });
    const subjs = entry.subjects.length > 0 ? entry.subjects.join(', ') : 'Assigned subjects';
    c.text(subjs, lx + 10, ly - 8.2, {
      font: 'F1',
      size: 6.0,
      color: C.muted,
      maxW: colW - 18,
    });
  });

  drawFooter(c, 'Timetable', opts.pageNum, opts.totalPages);
}

function drawClassOrStudentMatrixPage(
  c: PageCanvas,
  opts: {
    schoolName: string;
    grade: string;
    periods: ReadonlyArray<TimetablePeriod>;
    slotsMap: SlotsMap;
    clubConfig: ClubConfig;
    teacherLookup: Map<string, number>;
    studentPrivacy: boolean;
    termLabel?: string;
    pageNum: number;
    totalPages: number;
  }
) {
  c.watermarkMH();
  const level: TimetableLevel = (parseGradeNumber(opts.grade) ?? 4) >= 7 ? 'jss' : 'upper';
  const gradeLabel = formatGradeLabel(opts.grade);
  const title = opts.studentPrivacy
    ? `${gradeLabel.toUpperCase()} CLASS TIMETABLE`
    : `${gradeLabel.toUpperCase()} TIMETABLE`;
  const subtitle = [
    level === 'jss' ? 'Junior Secondary School' : 'Upper Primary',
    opts.termLabel || 'Monday to Friday',
  ].join('  |  ');
  const gridTopY = drawExecutiveHeader(c, {
    schoolName: opts.schoolName,
    title,
    subtitle,
    metaRight: opts.studentPrivacy ? 'Student Copy' : 'Class Copy',
  });

  const dayColW = 54;
  const periodsAreaW = CONTENT_W - dayColW;
  const weights = opts.periods.map((p) => (isNonTeachingPeriod(p) ? 0.65 : 1));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  const colWidths = weights.map((w) => (w / totalWeight) * periodsAreaW);
  const colXs: number[] = [];
  let cursorX = MARGIN_X + dayColW;
  for (const w of colWidths) {
    colXs.push(cursorX);
    cursorX += w;
  }

  const headerH = 28;
  const availableGridH = Math.max(260, gridTopY - 46 - headerH);
  const dayH = availableGridH / DAYS.length;

  const hdrY = gridTopY - headerH;
  c.rect(MARGIN_X, hdrY, dayColW, headerH, { fill: C.headerFill, stroke: C.border, lineWidth: 0.8 });
  c.text('DAY', MARGIN_X, hdrY + headerH / 2 - 2.6, {
    font: 'F2',
    size: 8.5,
    color: C.navy,
    align: 'center',
    boxW: dayColW,
  });

  opts.periods.forEach((p, idx) => {
    const cx = colXs[idx];
    const cw = colWidths[idx];
    c.rect(cx, hdrY, cw, headerH, {
      fill: isNonTeachingPeriod(p) ? C.bandFill : C.headerFill,
      stroke: C.border,
      lineWidth: 0.6,
    });
    c.text(formatTime12h(p.start) || p.label, cx, hdrY + 16, {
      font: 'F2',
      size: 5.7,
      color: C.navy,
      align: 'center',
      boxW: cw,
    });
    c.text(formatTime12h(p.end), cx, hdrY + 6.8, {
      font: 'F1',
      size: 5.4,
      color: C.muted,
      align: 'center',
      boxW: cw,
    });
  });

  DAYS.forEach((day, dayIdx) => {
    const dTopY = hdrY - dayIdx * dayH;
    const dBotY = dTopY - dayH;
    c.rect(MARGIN_X, dBotY, dayColW, dayH, { stroke: C.border, lineWidth: 0.9 });
    c.text(DAY_SHORT_UPPER[day], MARGIN_X, dBotY + dayH / 2 - 2.8, {
      font: 'F2',
      size: 9,
      color: C.navy,
      align: 'center',
      boxW: dayColW,
    });

    const clubSpan = getClubSpanRange(opts.periods, day, opts.clubConfig, level);

    opts.periods.forEach((period, pIdx) => {
      if (clubSpan && pIdx >= clubSpan.startIdx && pIdx <= clubSpan.endIdx) return;
      if (isNonTeachingPeriod(period)) return;
      const cx = colXs[pIdx];
      const cw = colWidths[pIdx];

      c.rect(cx, dBotY, cw, dayH, { stroke: C.borderLight, lineWidth: 0.55 });
      const slot = getSlot(opts.slotsMap, opts.grade, day, period.id);
      if (slot) {
        c.text(slot.subj.toUpperCase(), cx, dBotY + dayH / 2 + 4, {
          font: 'F2',
          size: 8.5,
          color: C.navy,
          align: 'center',
          boxW: cw,
        });
        const subText = opts.studentPrivacy
          ? formatSubjectRoleLabel(slot.subj).replace(/\s+Teacher$/i, ' Tr.')
          : slot.teacher
          ? formatMatrixCellLabel(slot, opts.teacherLookup).replace(/^[A-Z]+\s*/, 'Tr #')
          : '';
        if (subText) {
          c.text(subText, cx, dBotY + dayH / 2 - 8, {
            font: 'F1',
            size: 5.8,
            color: C.muted,
            align: 'center',
            boxW: cw,
          });
        }
        if (slot.room) {
          c.text(slot.room, cx, dBotY + dayH / 2 - 17, {
            font: 'F3',
            size: 5.4,
            color: C.muted,
            align: 'center',
            boxW: cw,
          });
        }
      }
    });

    if (clubSpan) {
      const spanX = colXs[clubSpan.startIdx];
      const spanW = colXs[clubSpan.endIdx] + colWidths[clubSpan.endIdx] - spanX;
      c.rect(spanX, dBotY, spanW, dayH, {
        fill: C.clubFill,
        stroke: C.border,
        lineWidth: 0.8,
      });
      c.text((opts.clubConfig.label || 'CLUBS').toUpperCase().split('').join(' '), spanX, dBotY + dayH / 2 - 4, {
        font: 'F2',
        size: 12,
        color: C.navy,
        align: 'center',
        boxW: spanW,
      });
    }
  });

  // Whole-column school routine blocks (e.g. LUNCH BREAK)
  opts.periods.forEach((period, pIdx) => {
    if (!isNonTeachingPeriod(period)) return;
    const cx = colXs[pIdx];
    const cw = colWidths[pIdx];
    const segments = computeRoutineColumnSegments(opts.periods, pIdx, opts.clubConfig, level);
    const label = getWholeColumnRoutineLabel(period);
    for (const seg of segments) {
      const segTopY = hdrY - seg.startDayIdx * dayH;
      const segH = seg.daySpan * dayH;
      const segBotY = segTopY - segH;
      c.rect(cx, segBotY, cw, segH, {
        fill: C.bandFill,
        stroke: C.border,
        lineWidth: 0.7,
      });
      c.verticalText(label, cx, segBotY, cw, segH, {
        font: 'F2',
        size: 8.2,
        color: C.navy,
      });
    }
  });

  const gridBotY = hdrY - DAYS.length * dayH;
  c.rect(MARGIN_X, gridBotY, CONTENT_W, gridTopY - gridBotY, {
    stroke: C.border,
    lineWidth: 1.1,
  });

  drawFooter(c, `${gradeLabel} Timetable`, opts.pageNum, opts.totalPages);
}

function drawTeacherLevelMatrixPage(
  c: PageCanvas,
  opts: {
    schoolName: string;
    teacher: UserProfile;
    level: TimetableLevel;
    periods: ReadonlyArray<TimetablePeriod>;
    slotsMap: SlotsMap;
    clubConfig: ClubConfig;
    termLabel?: string;
    pageNum: number;
    totalPages: number;
  }
) {
  c.watermarkMH();
  const teacherName = opts.teacher.name || opts.teacher.username;
  const tName = teacherName.trim().toLowerCase();
  const tUser = (opts.teacher.username || '').trim().toLowerCase();
  const grades = sortTimetableGrades(opts.level === 'jss' ? JSS_GRADES : UPPER_PRIMARY_GRADES);
  const title =
    opts.level === 'jss'
      ? `${teacherName.toUpperCase()} - JSS TIMETABLE`
      : `${teacherName.toUpperCase()} - UPPER PRIMARY TIMETABLE`;
  const gridTopY = drawExecutiveHeader(c, {
    schoolName: opts.schoolName,
    title,
    subtitle: [opts.level === 'jss' ? 'Grades 7 - 9' : 'Grades 4 - 6', opts.termLabel || 'Monday to Friday']
      .filter(Boolean)
      .join('  |  '),
    metaRight: opts.teacher.tsc ? `TSC: ${opts.teacher.tsc}` : 'Teacher Copy',
  });

  const dayColW = 54;
  const periodsAreaW = CONTENT_W - dayColW;
  const weights = opts.periods.map((p) => (isNonTeachingPeriod(p) ? 0.65 : 1));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  const colWidths = weights.map((w) => (w / totalWeight) * periodsAreaW);
  const colXs: number[] = [];
  let cursorX = MARGIN_X + dayColW;
  for (const w of colWidths) {
    colXs.push(cursorX);
    cursorX += w;
  }

  const headerH = 28;
  const availableGridH = Math.max(260, gridTopY - 46 - headerH);
  const dayH = availableGridH / DAYS.length;
  const hdrY = gridTopY - headerH;

  c.rect(MARGIN_X, hdrY, dayColW, headerH, { fill: C.headerFill, stroke: C.border, lineWidth: 0.8 });
  c.text('DAY', MARGIN_X, hdrY + headerH / 2 - 2.6, {
    font: 'F2',
    size: 8.5,
    color: C.navy,
    align: 'center',
    boxW: dayColW,
  });

  opts.periods.forEach((p, idx) => {
    const cx = colXs[idx];
    const cw = colWidths[idx];
    c.rect(cx, hdrY, cw, headerH, {
      fill: isNonTeachingPeriod(p) ? C.bandFill : C.headerFill,
      stroke: C.border,
      lineWidth: 0.6,
    });
    c.text(formatTime12h(p.start) || p.label, cx, hdrY + 16, {
      font: 'F2',
      size: 5.7,
      color: C.navy,
      align: 'center',
      boxW: cw,
    });
    c.text(formatTime12h(p.end), cx, hdrY + 6.8, {
      font: 'F1',
      size: 5.4,
      color: C.muted,
      align: 'center',
      boxW: cw,
    });
  });

  DAYS.forEach((day, dayIdx) => {
    const dTopY = hdrY - dayIdx * dayH;
    const dBotY = dTopY - dayH;
    c.rect(MARGIN_X, dBotY, dayColW, dayH, { stroke: C.border, lineWidth: 0.9 });
    c.text(DAY_SHORT_UPPER[day], MARGIN_X, dBotY + dayH / 2 - 2.8, {
      font: 'F2',
      size: 9,
      color: C.navy,
      align: 'center',
      boxW: dayColW,
    });

    const clubSpan = getClubSpanRange(opts.periods, day, opts.clubConfig, opts.level);
    opts.periods.forEach((period, pIdx) => {
      if (clubSpan && pIdx >= clubSpan.startIdx && pIdx <= clubSpan.endIdx) return;
      if (isNonTeachingPeriod(period)) return;
      const cx = colXs[pIdx];
      const cw = colWidths[pIdx];
      c.rect(cx, dBotY, cw, dayH, { stroke: C.borderLight, lineWidth: 0.55 });

      const hits: Array<{ grade: string; subj: string; room?: string }> = [];
      for (const g of grades) {
        const slot = getSlot(opts.slotsMap, g, day, period.id);
        if (!slot) continue;
        const cName = (slot.teacher || '').trim().toLowerCase();
        const isMine =
          Boolean(slot.teacherId && slot.teacherId === opts.teacher.id) ||
          Boolean(cName && ((tName && cName === tName) || (tUser && cName === tUser)));
        if (isMine) hits.push({ grade: g, subj: slot.subj, room: slot.room });
      }
      if (hits.length > 0) {
        const first = hits[0];
        c.text(first.subj.toUpperCase(), cx, dBotY + dayH / 2 + 4, {
          font: 'F2',
          size: 8.4,
          color: hits.length > 1 ? [0.7, 0.15, 0.14] : C.navy,
          align: 'center',
          boxW: cw,
        });
        c.text(formatGradeLabel(first.grade), cx, dBotY + dayH / 2 - 8, {
          font: 'F1',
          size: 5.9,
          color: C.muted,
          align: 'center',
          boxW: cw,
        });
        if (first.room) {
          c.text(first.room, cx, dBotY + dayH / 2 - 17, {
            font: 'F3',
            size: 5.4,
            color: C.muted,
            align: 'center',
            boxW: cw,
          });
        }
      }
    });

    if (clubSpan) {
      const spanX = colXs[clubSpan.startIdx];
      const spanW = colXs[clubSpan.endIdx] + colWidths[clubSpan.endIdx] - spanX;
      c.rect(spanX, dBotY, spanW, dayH, {
        fill: C.clubFill,
        stroke: C.border,
        lineWidth: 0.8,
      });
      c.text((opts.clubConfig.label || 'CLUBS').toUpperCase().split('').join(' '), spanX, dBotY + dayH / 2 - 4, {
        font: 'F2',
        size: 12,
        color: C.navy,
        align: 'center',
        boxW: spanW,
      });
    }
  });

  opts.periods.forEach((period, pIdx) => {
    if (!isNonTeachingPeriod(period)) return;
    const cx = colXs[pIdx];
    const cw = colWidths[pIdx];
    const segments = computeRoutineColumnSegments(opts.periods, pIdx, opts.clubConfig, opts.level);
    const label = getWholeColumnRoutineLabel(period);
    for (const seg of segments) {
      const segTopY = hdrY - seg.startDayIdx * dayH;
      const segH = seg.daySpan * dayH;
      const segBotY = segTopY - segH;
      c.rect(cx, segBotY, cw, segH, {
        fill: C.bandFill,
        stroke: C.border,
        lineWidth: 0.7,
      });
      c.verticalText(label, cx, segBotY, cw, segH, {
        font: 'F2',
        size: 8.2,
        color: C.navy,
      });
    }
  });

  const gridBotY = hdrY - DAYS.length * dayH;
  c.rect(MARGIN_X, gridBotY, CONTENT_W, gridTopY - gridBotY, {
    stroke: C.border,
    lineWidth: 1.1,
  });

  drawFooter(c, `Teacher Timetable - ${teacherName}`, opts.pageNum, opts.totalPages);
}

export interface UnifiedMasterPdfInput {
  schoolName: string;
  periodsByLevel: PeriodsByLevel;
  slotsMap: SlotsMap;
  clubConfig: ClubConfig;
  teachers: ReadonlyArray<UserProfile>;
  teacherCodes?: Record<string, number>;
  levels?: ReadonlyArray<TimetableLevel>;
  includeClassPages?: boolean;
  preparedBy?: string;
  termLabel?: string;
}

export function buildUnifiedMasterTimetablePdfBytes(
  input: UnifiedMasterPdfInput
): Uint8Array {
  const teacherEntries = buildTeacherCodeEntries(input.teachers, input.teacherCodes);
  const teacherLookup = buildTeacherCodeLookup(teacherEntries);
  const levels = input.levels && input.levels.length > 0 ? input.levels : (['jss', 'upper'] as const);
  const classGrades = input.includeClassPages
    ? sortTimetableGrades([...UPPER_PRIMARY_GRADES, ...JSS_GRADES])
    : [];

  const totalPages = levels.length + classGrades.length;
  const pages: PageCanvas[] = [];
  let pageNum = 1;

  for (const level of levels) {
    const canvas = new PageCanvas();
    drawMasterLevelPage(canvas, {
      schoolName: input.schoolName,
      level,
      periods: input.periodsByLevel[level],
      grades: sortTimetableGrades(level === 'jss' ? JSS_GRADES : UPPER_PRIMARY_GRADES),
      slotsMap: input.slotsMap,
      clubConfig: input.clubConfig,
      teacherEntries,
      teacherLookup,
      preparedBy: input.preparedBy,
      termLabel: input.termLabel,
      pageNum,
      totalPages,
    });
    pages.push(canvas);
    pageNum += 1;
  }

  for (const grade of classGrades) {
    const level: TimetableLevel = (parseGradeNumber(grade) ?? 4) >= 7 ? 'jss' : 'upper';
    const canvas = new PageCanvas();
    drawClassOrStudentMatrixPage(canvas, {
      schoolName: input.schoolName,
      grade,
      periods: input.periodsByLevel[level],
      slotsMap: input.slotsMap,
      clubConfig: input.clubConfig,
      teacherLookup,
      studentPrivacy: false,
      termLabel: input.termLabel,
      pageNum,
      totalPages,
    });
    pages.push(canvas);
    pageNum += 1;
  }

  return assemblePdf(pages);
}

export function exportUnifiedMasterTimetablePdf(
  input: UnifiedMasterPdfInput & { filename: string }
): void {
  const bytes = buildUnifiedMasterTimetablePdfBytes(input);
  triggerBlobDownload(new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), input.filename);
}

export function exportSingleClassTimetablePdf(input: {
  schoolName: string;
  grade: string;
  periods: ReadonlyArray<TimetablePeriod>;
  slotsMap: SlotsMap;
  clubConfig: ClubConfig;
  teachers: ReadonlyArray<UserProfile>;
  teacherCodes?: Record<string, number>;
  studentPrivacy?: boolean;
  termLabel?: string;
  filename: string;
}): void {
  const teacherEntries = buildTeacherCodeEntries(input.teachers, input.teacherCodes);
  const teacherLookup = buildTeacherCodeLookup(teacherEntries);
  const canvas = new PageCanvas();
  drawClassOrStudentMatrixPage(canvas, {
    schoolName: input.schoolName,
    grade: input.grade,
    periods: input.periods,
    slotsMap: input.slotsMap,
    clubConfig: input.clubConfig,
    teacherLookup,
    studentPrivacy: Boolean(input.studentPrivacy),
    termLabel: input.termLabel,
    pageNum: 1,
    totalPages: 1,
  });
  const bytes = assemblePdf([canvas]);
  triggerBlobDownload(new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), input.filename);
}

export function exportTeacherTimetablePdf(input: {
  schoolName: string;
  teacher: UserProfile;
  periodsByLevel: PeriodsByLevel;
  slotsMap: SlotsMap;
  clubConfig?: ClubConfig;
  termLabel?: string;
  filename: string;
}): void {
  const levelSet = new Set<TimetableLevel>();
  for (const day of DAYS) {
    const lessons = buildTeacherUnifiedDaySchedule(
      input.slotsMap,
      input.periodsByLevel,
      day,
      input.teacher
    );
    lessons.forEach((l) => levelSet.add(l.level));
  }
  const levelsToExport: TimetableLevel[] =
    levelSet.size > 0
      ? (['jss', 'upper'] as TimetableLevel[]).filter((l) => levelSet.has(l))
      : ['jss', 'upper'];
  const clubConfig = input.clubConfig ?? DEFAULT_CLUB_CONFIG;

  const pages = levelsToExport.map((lvl, idx) => {
    const canvas = new PageCanvas();
    drawTeacherLevelMatrixPage(canvas, {
      schoolName: input.schoolName,
      teacher: input.teacher,
      level: lvl,
      periods: input.periodsByLevel[lvl],
      slotsMap: input.slotsMap,
      clubConfig,
      termLabel: input.termLabel,
      pageNum: idx + 1,
      totalPages: levelsToExport.length,
    });
    return canvas;
  });

  const bytes = assemblePdf(pages);
  triggerBlobDownload(new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), input.filename);
}
