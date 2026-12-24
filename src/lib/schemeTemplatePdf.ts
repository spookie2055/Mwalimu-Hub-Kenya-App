import { BRAND_ASSETS, PRODUCT_ATTRIBUTION } from './brand';

export type SchemeTemplateRowEntry =
  | {
      kind: 'lesson';
      week: number;
      lesson: string;
      strand: string;
      subStrand: string;
      outcomes: string;
      experience: string;
      kiq: string;
      resources: string;
      assessment: string;
      reflection: string;
      showWeek?: boolean;
    }
  | {
      kind: 'milestone';
      week: number;
      title: string;
      dateRange: string;
    };

export interface SchemeTemplateDocument {
  schoolName: string;
  schoolLogoUrl?: string | null;
  schoolInitials?: string;
  teacherName: string;
  teacherTsc?: string;
  learningArea: string;
  gradeLabel: string;
  term: string;
  year: string;
  rows: SchemeTemplateRowEntry[];
  preparedDate?: string;
  approverLabel?: string;
  approverName?: string;
  approvedDate?: string;
  approverSignatureUrl?: string | null;
}

export interface EmbeddedJpegImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface SchemeTemplateAssets {
  schoolLogo?: EmbeddedJpegImage | null;
  watermark?: EmbeddedJpegImage | null;
  approverSignature?: EmbeddedJpegImage | null;
  schoolLogoDataUrl?: string | null;
  watermarkDataUrl?: string | null;
  approverSignatureDataUrl?: string | null;
}

export const SCHEME_COLUMNS = [
  { key: 'week', header: 'Week', pct: 0.04, align: 'center' as const },
  { key: 'lesson', header: 'Lesson', pct: 0.045, align: 'center' as const },
  { key: 'strand', header: 'Strand', pct: 0.078, align: 'left' as const },
  { key: 'subStrand', header: 'Sub-strand', pct: 0.082, align: 'left' as const },
  { key: 'outcomes', header: 'Specific Learning Outcomes', pct: 0.195, align: 'left' as const },
  { key: 'experience', header: 'Learning Experience', pct: 0.175, align: 'left' as const },
  { key: 'kiq', header: 'Key Inquiry Question(s)', pct: 0.1, align: 'left' as const },
  { key: 'resources', header: 'Learning Resources', pct: 0.1, align: 'left' as const },
  { key: 'assessment', header: 'Assessment Methods', pct: 0.12, align: 'left' as const },
  { key: 'reflection', header: 'Ref(lection)', pct: 0.065, align: 'left' as const },
] as const;

const A4_LANDSCAPE_W = 841.89;
const A4_LANDSCAPE_H = 595.28;
const MARGIN_X = 28;
const CONTENT_W = A4_LANDSCAPE_W - MARGIN_X * 2;
const FOOTER_RULE_Y = 30;
const FOOTER_TEXT_Y = 17.5;
const TABLE_MIN_Y = 44;

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function parseIsoParts(raw: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw ?? '').trim());
  if (m) {
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }
  const ms = Date.parse(String(raw ?? ''));
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function formatPrototypeDate(d: Date): string {
  return `${SHORT_DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatMilestoneDateRange(fromIso: string, toIso?: string, days?: number): string {
  const start = parseIsoParts(fromIso);
  if (!start) return fromIso ? fromIso.trim() : '';
  const end = parseIsoParts(toIso || fromIso) ?? start;
  const diffDays =
    typeof days === 'number' && days >= 1
      ? Math.round(days)
      : Math.max(1, Math.round(Math.abs(end.getTime() - start.getTime()) / 86_400_000) + 1);
  const dayUnit = diffDays === 1 ? 'day' : 'days';
  if (start.getTime() === end.getTime()) {
    return `On ${formatPrototypeDate(start)} (${diffDays} ${dayUnit})`;
  }
  return `From ${formatPrototypeDate(start)} to ${formatPrototypeDate(end)} (${diffDays} ${dayUnit})`;
}

export function formatApprovedDateDmy(raw: string | number | null | undefined): string {
  if (!raw) return '';
  const d = typeof raw === 'number' ? new Date(raw) : parseIsoParts(raw);
  if (!d || Number.isNaN(d.getTime())) return '';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getUTCFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function formatTermYearLabel(term: string, year: string): string {
  const cleanTerm = String(term ?? '').trim() || 'Term 1';
  const cleanYear = String(year ?? '').trim();
  if (!cleanYear) return cleanTerm;
  if (cleanTerm.includes(cleanYear)) return cleanTerm;
  return `${cleanTerm}, ${cleanYear}`;
}

export function getSchemeFooterTitle(doc: Pick<SchemeTemplateDocument, 'learningArea' | 'gradeLabel' | 'term'>): string {
  return `${doc.learningArea} ${doc.gradeLabel} ${doc.term} Scheme of Work`.replace(/\s+/g, ' ').trim();
}

export function getSchemeRunningHeader(
  doc: Pick<SchemeTemplateDocument, 'learningArea' | 'gradeLabel' | 'term' | 'year' | 'teacherName'>
): string {
  const parts = [
    'SCHEME OF WORK',
    doc.learningArea,
    doc.gradeLabel,
    formatTermYearLabel(doc.term, doc.year),
    doc.teacherName || 'Teacher',
  ].filter(Boolean);
  return parts.join(' - ');
}

export function getSchemeFilenameSlug(doc: Pick<SchemeTemplateDocument, 'learningArea' | 'gradeLabel' | 'term' | 'year' | 'teacherName'>): string {
  const parts = [
    'Scheme_of_work',
    doc.learningArea,
    doc.gradeLabel,
    doc.term,
    doc.year,
    doc.teacherName,
  ]
    .filter(Boolean)
    .join('_')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return parts || 'Scheme_of_work';
}

export function applyWeekGrouping(rows: SchemeTemplateRowEntry[]): SchemeTemplateRowEntry[] {
  let prevLessonWeek: number | null = null;
  return rows.map((row) => {
    if (row.kind === 'milestone') {
      prevLessonWeek = null;
      return row;
    }
    const showWeek = prevLessonWeek !== row.week;
    prevLessonWeek = row.week;
    return { ...row, showWeek };
  });
}

function sanitizePdfText(input: string): string {
  return String(input ?? '')
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '-')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2713|\u2714/g, 'OK')
    .replace(/\u2192/g, '->')
    .replace(/[\r\t]+/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, '')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
}

function sanitizeSingleLine(input: string): string {
  return sanitizePdfText(input).replace(/\n+/g, ' ').trim();
}

function pdfLiteral(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return `(${escaped})`;
}

/**
 * Character width table tuned for PDF Base14 Times-Roman / Times-Bold.
 */
function timesWidth(text: string, fontSize: number, bold = false): number {
  let em = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('iIl1.,:;|!\'`'.includes(ch)) em += 0.27;
    else if (ch === ' ') em += 0.25;
    else if ('ftjr()-/[]{}'.includes(ch)) em += 0.34;
    else if ('mwMW@%'.includes(ch)) em += 0.8;
    else if (ch >= 'A' && ch <= 'Z') em += 0.66;
    else if (ch >= '0' && ch <= '9') em += 0.5;
    else em += 0.45;
  }
  return em * fontSize * (bold ? 1.04 : 1.0);
}

function wrapTimesText(
  raw: string,
  maxWidth: number,
  fontSize: number,
  bold = false
): string[] {
  const cleaned = sanitizePdfText(raw);
  if (!cleaned) return [];
  const paragraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (timesWidth(candidate, fontSize, bold) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = '';
      }

      // Soft-break single very long words (matches prototype column wrapping cleanly)
      if (timesWidth(word, fontSize, bold) <= maxWidth) {
        current = word;
      } else {
        let slice = '';
        for (let i = 0; i < word.length; i += 1) {
          const next = slice + word[i];
          if (slice && timesWidth(next, fontSize, bold) > maxWidth) {
            lines.push(slice);
            slice = word[i];
          } else {
            slice = next;
          }
        }
        current = slice;
      }
    }
    if (current) lines.push(current);
  }

  return lines;
}

function f(n: number): string {
  return n.toFixed(2);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadImageAsPdfJpeg(
  src: string | null | undefined,
  maxDim = 560,
  quality = 0.86
): Promise<{ jpeg: EmbeddedJpegImage; dataUrl: string } | null> {
  if (typeof window === 'undefined' || !src || !src.trim()) return null;
  const trimmed = src.trim();
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 200;
        const natH = img.naturalHeight || img.height || 200;
        const scale = Math.min(1, maxDim / Math.max(natW, natH));
        const width = Math.max(1, Math.round(natW * scale));
        const height = Math.max(1, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1];
        if (!base64) {
          resolve(null);
          return;
        }
        resolve({
          jpeg: { bytes: base64ToUint8Array(base64), width, height },
          dataUrl,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = trimmed;
  });
}

export async function prepareSchemeTemplateAssets(
  doc: Pick<SchemeTemplateDocument, 'schoolLogoUrl' | 'approverSignatureUrl'>
): Promise<SchemeTemplateAssets> {
  const [logoRes, wmRes, sigRes] = await Promise.all([
    loadImageAsPdfJpeg(doc.schoolLogoUrl, 420, 0.9),
    loadImageAsPdfJpeg(BRAND_ASSETS.watermarkBw, 520, 0.8),
    loadImageAsPdfJpeg(doc.approverSignatureUrl, 360, 0.88),
  ]);
  return {
    schoolLogo: logoRes?.jpeg ?? null,
    watermark: wmRes?.jpeg ?? null,
    approverSignature: sigRes?.jpeg ?? null,
    schoolLogoDataUrl: logoRes?.dataUrl ?? doc.schoolLogoUrl ?? null,
    watermarkDataUrl: wmRes?.dataUrl ?? BRAND_ASSETS.watermarkBw,
    approverSignatureDataUrl: sigRes?.dataUrl ?? doc.approverSignatureUrl ?? null,
  };
}

class SchemePdfCanvas {
  readonly ops: string[] = [];

  setFillGray(g: number) {
    this.ops.push(`${g.toFixed(3)} g`);
  }

  setFillRgb(r: number, g: number, b: number) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  setStrokeGray(g: number, width = 0.6) {
    this.ops.push(`${width.toFixed(2)} w ${g.toFixed(3)} G`);
  }

  setStrokeRgb(r: number, g: number, b: number, width = 0.6) {
    this.ops.push(`${width.toFixed(2)} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  fillRectGray(x: number, y: number, w: number, h: number, gray: number) {
    this.setFillGray(gray);
    this.ops.push(`${f(x)} ${f(y)} ${f(w)} ${f(h)} re f`);
  }

  strokeRectGray(x: number, y: number, w: number, h: number, gray = 0, width = 0.6) {
    this.setStrokeGray(gray, width);
    this.ops.push(`${f(x)} ${f(y)} ${f(w)} ${f(h)} re S`);
  }

  lineGray(x1: number, y1: number, x2: number, y2: number, gray = 0, width = 0.55) {
    this.setStrokeGray(gray, width);
    this.ops.push(`${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`);
  }

  drawText(
    raw: string,
    x: number,
    yBaseline: number,
    opts: {
      font?: 'F1' | 'F2' | 'F3' | 'F4'; // F1=Times, F2=Times-Bold, F3=Times-Italic, F4=Times-BoldItalic
      size?: number;
      gray?: number;
      rgb?: readonly [number, number, number];
      align?: 'left' | 'center' | 'right';
      boxWidth?: number;
    } = {}
  ) {
    const clean = sanitizeSingleLine(raw);
    if (!clean) return;
    const font = opts.font ?? 'F1';
    const size = opts.size ?? 8.2;
    const isBold = font === 'F2' || font === 'F4';
    let drawX = x;
    if (opts.align === 'center' && opts.boxWidth !== undefined) {
      drawX = x + Math.max(0, (opts.boxWidth - timesWidth(clean, size, isBold)) / 2);
    } else if (opts.align === 'right' && opts.boxWidth !== undefined) {
      drawX = x + Math.max(0, opts.boxWidth - timesWidth(clean, size, isBold));
    }
    if (opts.rgb) {
      this.setFillRgb(opts.rgb[0], opts.rgb[1], opts.rgb[2]);
    } else {
      this.setFillGray(opts.gray ?? 0);
    }
    this.ops.push(
      `BT /${font} ${f(size)} Tf 1 0 0 1 ${f(drawX)} ${f(yBaseline)} Tm ${pdfLiteral(clean)} Tj ET`
    );
  }

  drawImage(name: string, x: number, y: number, w: number, h: number, opacity?: number) {
    this.ops.push('q');
    if (opacity !== undefined) {
      this.ops.push('/GSWM gs');
    }
    this.ops.push(`${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /${name} Do`);
    this.ops.push('Q');
  }

  /**
   * Subtle fallback geometric MH monogram if image bytes are unavailable (e.g. headless Node tests).
   */
  drawFallbackWatermarkMonogram(cx: number, cy: number, size: number) {
    const left = cx - size / 2;
    const bottom = cy - size / 2;
    const u = size / 100;
    this.ops.push('q');
    this.setFillGray(0.94);
    // Left vertical bar of M
    this.ops.push(`${f(left + 8 * u)} ${f(bottom + 14 * u)} ${f(15 * u)} ${f(72 * u)} re f`);
    // Diagonal left stroke
    this.ops.push(
      `${f(left + 8 * u)} ${f(bottom + 86 * u)} m ${f(left + 23 * u)} ${f(bottom + 86 * u)} l ${f(left + 50 * u)} ${f(bottom + 42 * u)} l ${f(left + 38 * u)} ${f(bottom + 36 * u)} l h f`
    );
    // Center/right vertical bar of M / left bar of H
    this.ops.push(`${f(left + 44 * u)} ${f(bottom + 14 * u)} ${f(14 * u)} ${f(52 * u)} re f`);
    // Right diagonal / crossbar of H
    this.ops.push(`${f(left + 58 * u)} ${f(bottom + 42 * u)} ${f(22 * u)} ${f(14 * u)} re f`);
    // Right vertical bar of H
    this.ops.push(`${f(left + 77 * u)} ${f(bottom + 14 * u)} ${f(15 * u)} ${f(72 * u)} re f`);
    this.ops.push('Q');
  }

  /**
   * Crisp vector crest fallback when a school has no uploaded logo image.
   */
  drawFallbackSchoolCrest(cx: number, cy: number, size: number, initials: string) {
    const halfW = size * 0.44;
    const topY = cy + size * 0.48;
    const midY = cy - size * 0.08;
    const botY = cy - size * 0.48;
    this.ops.push('q');
    this.setFillRgb(0.051, 0.106, 0.369); // navy
    this.setStrokeRgb(0.851, 0.635, 0.106, 3.2); // gold border
    this.ops.push(
      `${f(cx - halfW)} ${f(topY)} m ${f(cx + halfW)} ${f(topY)} l ${f(cx + halfW)} ${f(midY)} l ${f(cx)} ${f(botY)} l ${f(cx - halfW)} ${f(midY)} l h B`
    );
    this.ops.push('Q');
    this.drawText((initials || 'MH').slice(0, 3).toUpperCase(), cx - halfW, cy - 10, {
      font: 'F2',
      size: Math.round(size * 0.28),
      rgb: [0.99, 0.99, 0.99],
      align: 'center',
      boxWidth: halfW * 2,
    });
  }
}

function concatUint8Arrays(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/**
 * Generates an exact-match A4 Landscape Scheme of Work PDF binary Blob:
 * - Page 1: Double-framed cover page with school logo, uppercase school name, teacher, learning area, term/year (NO watermark)
 * - Pages 2..N: Centered MH watermark behind table, italic running header, 10-column solid-black-header grid,
 *   week-number grouping, merged light-gray milestone bands (exams, half-term, revision), signature block
 * - Universal footer on every page: left italic title | center bold "Mwalimu Hub powered by Hart Technologies" | right italic "Page X of Y"
 */
export function buildSchemeTemplatePdfBytes(
  doc: SchemeTemplateDocument,
  assets: SchemeTemplateAssets = {}
): Uint8Array {
  const colWidths = SCHEME_COLUMNS.map((c) => c.pct * CONTENT_W);
  const colXs: number[] = [];
  let accX = MARGIN_X;
  for (const cw of colWidths) {
    colXs.push(accX);
    accX += cw;
  }

  const pages: SchemePdfCanvas[] = [];

  // ---------------------------------------------------------------------------
  // PAGE 1 — OFFICIAL SINGLE-FRAME COVER PAGE (interconnects with footer rule)
  // ---------------------------------------------------------------------------
  const cover = new SchemePdfCanvas();
  const outerBottom = FOOTER_RULE_Y;
  const outerTop = A4_LANDSCAPE_H - 26;
  const outerH = outerTop - outerBottom;
  // Single clean hairline frame whose bottom sits directly on FOOTER_RULE_Y
  cover.strokeRectGray(MARGIN_X, outerBottom, CONTENT_W, outerH, 0, 0.75);

  cover.drawText('SCHEME OF WORK', MARGIN_X, outerTop - 42, {
    font: 'F2',
    size: 14,
    gray: 0.2,
    align: 'center',
    boxWidth: CONTENT_W,
  });

  const crestCenterX = A4_LANDSCAPE_W / 2;
  const crestCenterY = outerBottom + outerH * 0.6;
  if (assets.schoolLogo) {
    const maxW = 190;
    const maxH = 165;
    const scale = Math.min(maxW / assets.schoolLogo.width, maxH / assets.schoolLogo.height);
    const drawW = assets.schoolLogo.width * scale;
    const drawH = assets.schoolLogo.height * scale;
    cover.drawImage('ImLogo', crestCenterX - drawW / 2, crestCenterY - drawH / 2, drawW, drawH);
  } else {
    cover.drawFallbackSchoolCrest(
      crestCenterX,
      crestCenterY,
      118,
      doc.schoolInitials || doc.schoolName.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2) || 'SC'
    );
  }

  const schoolUpper = (doc.schoolName || 'MWALIMU HUB SCHOOL').toUpperCase();
  const schoolTitleSize =
    timesWidth(schoolUpper, 23, true) > CONTENT_W - 80 ? 18 : 23;
  cover.drawText(schoolUpper, MARGIN_X + 24, outerBottom + outerH * 0.365, {
    font: 'F2',
    size: schoolTitleSize,
    gray: 0,
    align: 'center',
    boxWidth: CONTENT_W - 48,
  });

  const coverTeacherLabel = doc.teacherTsc
    ? `Teacher: ${doc.teacherName || '-'} (TSC: ${doc.teacherTsc})`
    : `Teacher: ${doc.teacherName || '-'}`;
  cover.drawText(coverTeacherLabel, MARGIN_X + 24, outerBottom + outerH * 0.285, {
    font: 'F1',
    size: 12.8,
    gray: 0.08,
    align: 'center',
    boxWidth: CONTENT_W - 48,
  });

  cover.drawText(
    `Learning area: ${doc.learningArea} - ${doc.gradeLabel}`,
    MARGIN_X + 24,
    outerBottom + outerH * 0.22,
    {
      font: 'F1',
      size: 12.8,
      gray: 0.08,
      align: 'center',
      boxWidth: CONTENT_W - 48,
    }
  );

  cover.drawText(
    formatTermYearLabel(doc.term, doc.year),
    MARGIN_X + 24,
    outerBottom + outerH * 0.155,
    {
      font: 'F1',
      size: 12.8,
      gray: 0.08,
      align: 'center',
      boxWidth: CONTENT_W - 48,
    }
  );

  pages.push(cover);

  // ---------------------------------------------------------------------------
  // PAGES 2..N — WATERMARKED 10-COLUMN SCHEME TABLE
  // ---------------------------------------------------------------------------
  const runningHeader = getSchemeRunningHeader(doc);
  const bodyFontSize = 8.1;
  const bodyLineH = 10.3;
  const padX = 4.2;
  const padTop = 5.0;
  const padBottom = 5.0;
  const headerFontSize = 8.4;
  const headerLineH = 10.2;

  const headerWrapped = SCHEME_COLUMNS.map((c, idx) =>
    wrapTimesText(c.header, colWidths[idx] - padX * 1.4, headerFontSize, true)
  );
  const maxHeaderLines = Math.max(1, ...headerWrapped.map((l) => l.length));
  const tableHeaderH = Math.max(25, maxHeaderLines * headerLineH + 9);

  let cursorY = 0;

  const startTablePage = (): SchemePdfCanvas => {
    const page = new SchemePdfCanvas();
    pages.push(page);

    // Draw centered faint MH watermark behind all content
    if (assets.watermark) {
      const wmMax = 300;
      const scale = Math.min(wmMax / assets.watermark.width, wmMax / assets.watermark.height);
      const wmW = assets.watermark.width * scale;
      const wmH = assets.watermark.height * scale;
      page.drawImage(
        'ImWm',
        (A4_LANDSCAPE_W - wmW) / 2,
        TABLE_MIN_Y + (A4_LANDSCAPE_H - 96 - wmH) / 2,
        wmW,
        wmH,
        0.06
      );
    } else {
      page.drawFallbackWatermarkMonogram(A4_LANDSCAPE_W / 2, A4_LANDSCAPE_H / 2 - 6, 250);
    }

    // Running italic header top-left
    page.drawText(runningHeader, MARGIN_X, A4_LANDSCAPE_H - 34, {
      font: 'F3',
      size: 8.8,
      gray: 0.08,
    });

    // Solid pure black table header row
    const headerTop = A4_LANDSCAPE_H - 54;
    const headerBottom = headerTop - tableHeaderH;
    page.fillRectGray(MARGIN_X, headerBottom, CONTENT_W, tableHeaderH, 0);
    page.strokeRectGray(MARGIN_X, headerBottom, CONTENT_W, tableHeaderH, 0, 0.7);

    for (let i = 0; i < SCHEME_COLUMNS.length; i += 1) {
      const lines = headerWrapped[i];
      const totalTextH = lines.length * headerLineH;
      let ty = headerTop - (tableHeaderH - totalTextH) / 2 - headerFontSize + 0.8;
      for (const line of lines) {
        page.drawText(line, colXs[i] + 2, ty, {
          font: 'F2',
          size: headerFontSize,
          gray: 1,
          align: 'center',
          boxWidth: colWidths[i] - 4,
        });
        ty -= headerLineH;
      }
    }

    cursorY = headerBottom;
    return page;
  };

  let currentPage: SchemePdfCanvas = startTablePage();

  const groupedRows = applyWeekGrouping(doc.rows);
  const drawRowBorders = (yTop: number, yBot: number, mergedFromCol4 = false) => {
    currentPage.lineGray(MARGIN_X, yBot, MARGIN_X + CONTENT_W, yBot, 0, 0.55);
    currentPage.lineGray(MARGIN_X, yTop, MARGIN_X, yBot, 0, 0.55);
    currentPage.lineGray(MARGIN_X + CONTENT_W, yTop, MARGIN_X + CONTENT_W, yBot, 0, 0.55);
    const maxDivider = mergedFromCol4 ? 4 : SCHEME_COLUMNS.length - 1;
    for (let i = 1; i <= maxDivider; i += 1) {
      currentPage.lineGray(colXs[i], yTop, colXs[i], yBot, 0, 0.55);
    }
  };

  for (const row of groupedRows) {
    if (row.kind === 'milestone') {
      const wkLines = ['Week', String(row.week)];
      const titleLines = wrapTimesText(row.title.toUpperCase(), colWidths[3] - padX * 2, bodyFontSize, true);
      const mergedWidth = MARGIN_X + CONTENT_W - colXs[4] - padX * 2;
      const dateLines = wrapTimesText(row.dateRange, mergedWidth, bodyFontSize, true);
      const maxLines = Math.max(wkLines.length, titleLines.length, dateLines.length, 2);
      const rowH = Math.max(28, maxLines * bodyLineH + padTop + padBottom);

      if (cursorY - rowH < TABLE_MIN_Y) {
        currentPage = startTablePage();
      }

      const yTop = cursorY;
      const yBot = yTop - rowH;
      // Soft gray fill matching pages 14, 15, 20 of the prototype PDF
      currentPage.fillRectGray(MARGIN_X, yBot, CONTENT_W, rowH, 0.94);
      drawRowBorders(yTop, yBot, true);

      let wy = yTop - padTop - bodyFontSize + 0.8;
      for (const ln of wkLines) {
        currentPage.drawText(ln, colXs[0], wy, {
          font: 'F2',
          size: bodyFontSize,
          gray: 0,
          align: 'center',
          boxWidth: colWidths[0],
        });
        wy -= bodyLineH;
      }

      let ty = yTop - padTop - bodyFontSize + 0.8;
      for (const ln of titleLines) {
        currentPage.drawText(ln, colXs[3] + padX, ty, {
          font: 'F2',
          size: bodyFontSize,
          gray: 0,
        });
        ty -= bodyLineH;
      }

      let dy = yTop - padTop - bodyFontSize + 0.8;
      for (const ln of dateLines) {
        currentPage.drawText(ln, colXs[4] + padX, dy, {
          font: 'F2',
          size: bodyFontSize,
          gray: 0,
        });
        dy -= bodyLineH;
      }

      cursorY = yBot;
      continue;
    }

    const cellValues = [
      row.showWeek === false ? '' : String(row.week),
      row.lesson,
      row.strand,
      row.subStrand,
      row.outcomes,
      row.experience,
      row.kiq,
      row.resources,
      row.assessment,
      row.reflection,
    ];

    const wrappedCols = cellValues.map((val, idx) =>
      wrapTimesText(val, colWidths[idx] - padX * 1.8, bodyFontSize, false)
    );
    const maxLines = Math.max(2, ...wrappedCols.map((l) => l.length));
    const maxRowH = A4_LANDSCAPE_H - 54 - tableHeaderH - TABLE_MIN_Y - 4;
    const rowH = Math.min(maxRowH, maxLines * bodyLineH + padTop + padBottom);

    if (cursorY - rowH < TABLE_MIN_Y) {
      currentPage = startTablePage();
    }

    const yTop = cursorY;
    const yBot = yTop - rowH;
    drawRowBorders(yTop, yBot, false);

    for (let i = 0; i < SCHEME_COLUMNS.length; i += 1) {
      const col = SCHEME_COLUMNS[i];
      const lines = wrappedCols[i];
      let ly = yTop - padTop - bodyFontSize + 0.8;
      for (const line of lines) {
        if (ly < yBot + 2.5) break;
        currentPage.drawText(
          line,
          col.align === 'center' ? colXs[i] : colXs[i] + padX,
          ly,
          {
            font: 'F1',
            size: bodyFontSize,
            gray: 0,
            align: col.align,
            boxWidth: col.align === 'center' ? colWidths[i] : undefined,
          }
        );
        ly -= bodyLineH;
      }
    }

    cursorY = yBot;
  }

  // ---------------------------------------------------------------------------
  // FINAL PAGE — SIGNATURE / APPROVAL BLOCK (exact match to Page 21)
  // ---------------------------------------------------------------------------
  const signBlockH = 74;
  if (cursorY - signBlockH < TABLE_MIN_Y) {
    currentPage = startTablePage();
  }

  const row1Y = cursorY - 22;
  const row2Y = cursorY - 48;
  const sigX = MARGIN_X + 248;
  const dateX = MARGIN_X + 585;

  const preparedByLabel = doc.teacherTsc
    ? `Prepared by: ${doc.teacherName || ''} (TSC: ${doc.teacherTsc})`
    : `Prepared by: ${doc.teacherName || ''}`;
  currentPage.drawText(preparedByLabel, MARGIN_X, row1Y, {
    font: 'F1',
    size: 9.2,
    gray: 0,
  });
  currentPage.drawText('Signature:', sigX, row1Y, { font: 'F1', size: 9.2, gray: 0 });
  currentPage.lineGray(sigX + 44, row1Y - 2, sigX + 160, row1Y - 2, 0, 0.6);
  currentPage.drawText('Date:', dateX, row1Y, { font: 'F1', size: 9.2, gray: 0 });
  if (doc.preparedDate) {
    currentPage.drawText(doc.preparedDate, dateX + 26, row1Y, { font: 'F1', size: 9.2, gray: 0 });
  } else {
    currentPage.lineGray(dateX + 26, row1Y - 2, dateX + 94, row1Y - 2, 0, 0.6);
  }

  const approverLabel = doc.approverLabel || 'DOS';
  currentPage.drawText(
    `Approved by (${approverLabel}): ${doc.approverName || ''}`,
    MARGIN_X,
    row2Y,
    { font: 'F1', size: 9.2, gray: 0 }
  );
  currentPage.drawText('Signature:', sigX, row2Y, { font: 'F1', size: 9.2, gray: 0 });
  currentPage.lineGray(sigX + 44, row2Y - 2, sigX + 160, row2Y - 2, 0, 0.6);
  if (assets.approverSignature) {
    const maxW = 100;
    const maxH = 24;
    const s = Math.min(maxW / assets.approverSignature.width, maxH / assets.approverSignature.height);
    currentPage.drawImage(
      'ImSig',
      sigX + 48,
      row2Y - 1,
      assets.approverSignature.width * s,
      assets.approverSignature.height * s
    );
  }
  currentPage.drawText('Date:', dateX, row2Y, { font: 'F1', size: 9.2, gray: 0 });
  if (doc.approvedDate) {
    currentPage.drawText(doc.approvedDate, dateX + 26, row2Y, { font: 'F1', size: 9.2, gray: 0 });
  } else {
    currentPage.lineGray(dateX + 26, row2Y - 2, dateX + 94, row2Y - 2, 0, 0.6);
  }

  // ---------------------------------------------------------------------------
  // UNIVERSAL FOOTER ON EVERY PAGE (PAGES 1 TO N) — aligned non-overlapping row
  // ---------------------------------------------------------------------------
  const leftFooter = sanitizeSingleLine(getSchemeFooterTitle(doc));
  const leftBoxW = CONTENT_W * 0.36;
  const centerBoxX = MARGIN_X + CONTENT_W * 0.36;
  const centerBoxW = CONTENT_W * 0.34;
  const rightBoxX = MARGIN_X + CONTENT_W * 0.72;
  const rightBoxW = CONTENT_W * 0.28;

  const fitSingleLine = (text: string, maxW: number, size: number, bold = false): string => {
    if (timesWidth(text, size, bold) <= maxW) return text;
    let out = text;
    while (out.length > 4 && timesWidth(`${out}...`, size, bold) > maxW) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}...`;
  };

  pages.forEach((canvas, idx) => {
    canvas.lineGray(MARGIN_X, FOOTER_RULE_Y, MARGIN_X + CONTENT_W, FOOTER_RULE_Y, 0, 0.75);
    canvas.drawText(fitSingleLine(leftFooter, leftBoxW - 6, 7.6, false), MARGIN_X, FOOTER_TEXT_Y, {
      font: 'F3',
      size: 7.6,
      gray: 0.15,
      align: 'left',
      boxWidth: leftBoxW,
    });
    canvas.drawText(
      fitSingleLine(PRODUCT_ATTRIBUTION, centerBoxW - 4, 7.6, true),
      centerBoxX,
      FOOTER_TEXT_Y,
      {
        font: 'F2',
        size: 7.6,
        gray: 0,
        align: 'center',
        boxWidth: centerBoxW,
      }
    );
    canvas.drawText(`Page ${idx + 1} of ${pages.length}`, rightBoxX, FOOTER_TEXT_Y, {
      font: 'F3',
      size: 7.6,
      gray: 0.15,
      align: 'right',
      boxWidth: rightBoxW,
    });
  });

  // ---------------------------------------------------------------------------
  // ASSEMBLE BINARY-SAFE PDF 1.4
  // ---------------------------------------------------------------------------
  const encoder = new TextEncoder();
  const binaryChunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const pushBytes = (chunk: Uint8Array) => {
    binaryChunks.push(chunk);
    byteOffset += chunk.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  const pushObj = (id: number, body: string | Uint8Array[]) => {
    offsets[id] = byteOffset;
    pushStr(`${id} 0 obj\n`);
    if (typeof body === 'string') {
      pushStr(body);
    } else {
      for (const b of body) pushBytes(b);
    }
    pushStr('\nendobj\n');
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Reserved static objects:
  // 1=Catalog, 2=Pages, 3=Times-Roman, 4=Times-Bold, 5=Times-Italic, 6=Times-BoldItalic, 7=ExtGState(watermark)
  let nextObjId = 8;
  const xObjEntries: string[] = [];

  const registerJpeg = (name: string, img: EmbeddedJpegImage | null | undefined) => {
    if (!img) return null;
    const objId = nextObjId++;
    xObjEntries.push(`/${name} ${objId} 0 R`);
    return { objId, img };
  };

  const logoObj = registerJpeg('ImLogo', assets.schoolLogo);
  const wmObj = registerJpeg('ImWm', assets.watermark);
  const sigObj = registerJpeg('ImSig', assets.approverSignature);

  const pagePairs = pages.map((canvas) => {
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    return { pageId, contentId, stream: canvas.ops.join('\n') };
  });
  const kids = pagePairs.map((p) => `${p.pageId} 0 R`).join(' ');

  pushObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  pushObj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pagePairs.length} >>`);
  pushObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
  pushObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  pushObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
  pushObj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic /Encoding /WinAnsiEncoding >>');
  pushObj(7, '<< /Type /ExtGState /ca 0.06 /CA 0.06 >>');

  const emitJpegObj = (entry: { objId: number; img: EmbeddedJpegImage } | null) => {
    if (!entry) return;
    const header = encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${entry.img.width} /Height ${entry.img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${entry.img.bytes.length} >>\nstream\n`
    );
    const footer = encoder.encode('\nendstream');
    pushObj(entry.objId, [header, entry.img.bytes, footer]);
  };
  emitJpegObj(logoObj);
  emitJpegObj(wmObj);
  emitJpegObj(sigObj);

  const xObjectDict = xObjEntries.length > 0 ? `/XObject << ${xObjEntries.join(' ')} >>` : '';
  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> /ExtGState << /GSWM 7 0 R >> ${xObjectDict} >>`;

  for (const pair of pagePairs) {
    const streamBytes = encoder.encode(pair.stream);
    pushObj(
      pair.pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(A4_LANDSCAPE_W)} ${f(A4_LANDSCAPE_H)}] /Resources ${resources} /Contents ${pair.contentId} 0 R >>`
    );
    pushObj(pair.contentId, [
      encoder.encode(`<< /Length ${streamBytes.length} >>\nstream\n`),
      streamBytes,
      encoder.encode('\nendstream'),
    ]);
  }

  const xrefOffset = byteOffset;
  const totalObjs = nextObjId;
  pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
  for (let i = 1; i < totalObjs; i += 1) {
    pushStr(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return concatUint8Arrays(binaryChunks);
}

export function buildSchemeTemplatePdfBlob(
  doc: SchemeTemplateDocument,
  assets: SchemeTemplateAssets = {}
): Blob {
  const bytes = buildSchemeTemplatePdfBytes(doc, assets);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
}
