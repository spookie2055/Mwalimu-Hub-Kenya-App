import { PRODUCT_ATTRIBUTION } from './brand';

export interface PdfBrandInfo {
  schoolName: string;
  motto?: string;
  contacts?: string;
}

export interface PdfColumn {
  header: string;
  align?: 'left' | 'center' | 'right';
  /** Relative weight (default 1). Fixed width hint if needed. */
  weight?: number;
  minWidthPt?: number;
}

export type PdfTone = 'navy' | 'muted' | 'ee' | 'me' | 'ae' | 'be' | 'primary';

export interface PdfCell {
  text: string;
  bold?: boolean;
  tone?: PdfTone;
}

export interface PdfRow {
  cells: Array<string | PdfCell>;
  highlight?: 'gold' | 'silver' | 'bronze' | 'primary' | 'tint';
}

export type PdfSection =
  | {
      kind: 'stats';
      items: Array<{ label: string; value: string }>;
    }
  | {
      kind: 'table';
      title?: string;
      columns: PdfColumn[];
      rows: PdfRow[];
    }
  | {
      kind: 'note';
      title?: string;
      lines: string[];
    };

export interface PdfReportSpec {
  brand: PdfBrandInfo;
  reportTitle: string;
  subtitle?: string;
  footerNote?: string;
  orientation?: 'portrait' | 'landscape' | 'auto';
  sections: PdfSection[];
}

type Rgb = readonly [number, number, number];

const COLORS = {
  navy: [0.051, 0.106, 0.369] as Rgb, // #0d1b5e
  primary: [0.0, 0.22, 0.78] as Rgb, // #0038c7
  gold: [0.851, 0.635, 0.106] as Rgb, // #d9a21b
  text: [0.06, 0.106, 0.239] as Rgb, // #0f1b3d
  muted: [0.357, 0.404, 0.529] as Rgb, // #5b6787
  line: [0.83, 0.86, 0.93] as Rgb,
  headerBg: [0.051, 0.106, 0.369] as Rgb,
  zebraBg: [0.957, 0.973, 0.996] as Rgb,
  statBg: [0.941, 0.961, 0.992] as Rgb,
  goldBg: [0.996, 0.969, 0.878] as Rgb,
  silverBg: [0.933, 0.957, 0.988] as Rgb,
  bronzeBg: [0.992, 0.949, 0.871] as Rgb,
  primaryBg: [0.878, 0.922, 0.992] as Rgb,
  ee: [0.043, 0.478, 0.294] as Rgb,
  me: [0.078, 0.337, 0.816] as Rgb,
  ae: [0.58, 0.349, 0.0] as Rgb,
  be: [0.725, 0.169, 0.133] as Rgb,
  white: [1, 1, 1] as Rgb,
} as const;

function toneColor(tone?: PdfTone): Rgb {
  switch (tone) {
    case 'ee':
      return COLORS.ee;
    case 'me':
      return COLORS.me;
    case 'ae':
      return COLORS.ae;
    case 'be':
      return COLORS.be;
    case 'primary':
      return COLORS.primary;
    case 'muted':
      return COLORS.muted;
    case 'navy':
      return COLORS.navy;
    default:
      return COLORS.text;
  }
}

function rowBgColor(highlight?: PdfRow['highlight'], zebra?: boolean): Rgb | null {
  switch (highlight) {
    case 'gold':
      return COLORS.goldBg;
    case 'silver':
      return COLORS.silverBg;
    case 'bronze':
      return COLORS.bronzeBg;
    case 'primary':
      return COLORS.primaryBg;
    case 'tint':
      return COLORS.statBg;
    default:
      return zebra ? COLORS.zebraBg : null;
  }
}

/**
 * Converts arbitrary text into PDF literal string safe WinAnsi/ASCII characters.
 */
function sanitizePdfText(input: string): string {
  return String(input ?? '')
    .replace(/\u2014/g, '-') // em dash
    .replace(/\u2013/g, '-') // en dash
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2713|\u2714/g, 'OK')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfStringLiteral(text: string): string {
  const safe = sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return `(${safe})`;
}

/** Approximate width of Helvetica text in points (clean & reliable for column fitting). */
function approxTextWidth(text: string, fontSize: number, bold = false): number {
  const safe = sanitizePdfText(text);
  let factor = 0;
  for (let i = 0; i < safe.length; i += 1) {
    const ch = safe[i];
    if ('iIl1.,:;|!\'" '.includes(ch)) factor += 0.28;
    else if ('ftjr()-/'.includes(ch)) factor += 0.36;
    else if ('MWm@%'.includes(ch)) factor += 0.78;
    else if (ch >= 'A' && ch <= 'Z') factor += 0.64;
    else factor += 0.52;
  }
  return factor * fontSize * (bold ? 1.05 : 1.0);
}

function truncateToWidth(text: string, maxWidthPt: number, fontSize: number, bold = false): string {
  const safe = sanitizePdfText(text);
  if (maxWidthPt <= 4 || !safe) return '';
  if (approxTextWidth(safe, fontSize, bold) <= maxWidthPt) return safe;

  let lo = 0;
  let hi = safe.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${safe.slice(0, mid)}..`;
    if (approxTextWidth(candidate, fontSize, bold) <= maxWidthPt) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo <= 0 ? safe.slice(0, 1) : `${safe.slice(0, lo)}..`;
}

function f(n: number): string {
  return n.toFixed(2);
}

class PdfPageCanvas {
  readonly ops: string[] = [];

  setFill(rgb: Rgb) {
    this.ops.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`);
  }

  setStroke(rgb: Rgb, width = 0.6) {
    this.ops.push(`${width.toFixed(2)} w`);
    this.ops.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG`);
  }

  fillRect(x: number, yBottom: number, w: number, h: number, rgb: Rgb) {
    this.setFill(rgb);
    this.ops.push(`${f(x)} ${f(yBottom)} ${f(w)} ${f(h)} re f`);
  }

  strokeRect(x: number, yBottom: number, w: number, h: number, rgb: Rgb, width = 0.6) {
    this.setStroke(rgb, width);
    this.ops.push(`${f(x)} ${f(yBottom)} ${f(w)} ${f(h)} re S`);
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, rgb: Rgb, width = 0.7) {
    this.setStroke(rgb, width);
    this.ops.push(`${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`);
  }

  drawText(
    text: string,
    x: number,
    yBaseline: number,
    opts: {
      font?: 'F1' | 'F2' | 'F3';
      size?: number;
      color?: Rgb;
      align?: 'left' | 'center' | 'right';
      boxWidth?: number;
      bold?: boolean;
    } = {}
  ) {
    const size = opts.size ?? 9;
    const font = opts.font ?? (opts.bold ? 'F2' : 'F1');
    const color = opts.color ?? COLORS.text;
    const clean = sanitizePdfText(text);
    if (!clean) return;

    let drawX = x;
    const w = approxTextWidth(clean, size, font === 'F2');
    if (opts.align === 'center' && opts.boxWidth !== undefined) {
      drawX = x + Math.max(0, (opts.boxWidth - w) / 2);
    } else if (opts.align === 'right' && opts.boxWidth !== undefined) {
      drawX = x + Math.max(0, opts.boxWidth - w);
    }

    this.setFill(color);
    this.ops.push(`BT /${font} ${f(size)} Tf 1 0 0 1 ${f(drawX)} ${f(yBaseline)} Tm ${pdfStringLiteral(clean)} Tj ET`);
  }
}

function resolveOrientation(spec: PdfReportSpec): 'portrait' | 'landscape' {
  if (spec.orientation === 'portrait' || spec.orientation === 'landscape') {
    return spec.orientation;
  }
  const maxCols = spec.sections.reduce((max, sec) => {
    if (sec.kind !== 'table') return max;
    return Math.max(max, sec.columns.length);
  }, 0);
  return maxCols >= 7 ? 'landscape' : 'portrait';
}

function computeColumnWidths(columns: PdfColumn[], totalWidth: number): number[] {
  const weights = columns.map((c) => Math.max(0.4, c.weight ?? 1));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = columns.map((c, idx) =>
    Math.max(c.minWidthPt ?? 26, (weights[idx] / sum) * totalWidth)
  );
  const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
  const scale = totalWidth / rawSum;
  return raw.map((w) => w * scale);
}

/**
 * Generates a real downloadable multi-page A4 PDF binary Blob synchronously with zero dependencies.
 */
export function buildReportPdfBlob(spec: PdfReportSpec): Blob {
  const orientation = resolveOrientation(spec);
  const pageWidth = orientation === 'landscape' ? 841.89 : 595.28;
  const pageHeight = orientation === 'landscape' ? 595.28 : 841.89;
  const marginX = 36;
  const topMargin = 34;
  const bottomMargin = 42;
  const contentWidth = pageWidth - marginX * 2;

  const pages: PdfPageCanvas[] = [];

  const drawLetterhead = (canvas: PdfPageCanvas, compact: boolean): number => {
    let yTop = pageHeight - topMargin;

    if (!compact) {
      const schoolTitle = (spec.brand.schoolName || 'School Workspace').toUpperCase();
      canvas.drawText(
        truncateToWidth(schoolTitle, contentWidth, 14, true),
        marginX,
        yTop - 13,
        { font: 'F2', size: 14, color: COLORS.navy, align: 'center', boxWidth: contentWidth }
      );
      yTop -= 20;

      if (spec.brand.motto) {
        canvas.drawText(
          truncateToWidth(`"${spec.brand.motto}"`, contentWidth, 8.5),
          marginX,
          yTop - 8,
          { font: 'F3', size: 8.5, color: COLORS.muted, align: 'center', boxWidth: contentWidth }
        );
        yTop -= 13;
      }

      if (spec.brand.contacts) {
        canvas.drawText(
          truncateToWidth(spec.brand.contacts, contentWidth, 8),
          marginX,
          yTop - 7,
          { font: 'F1', size: 8, color: COLORS.muted, align: 'center', boxWidth: contentWidth }
        );
        yTop -= 12;
      }

      // Gold + Navy accent rule
      canvas.drawLine(marginX, yTop - 3, marginX + contentWidth, yTop - 3, COLORS.gold, 1.4);
      canvas.drawLine(marginX, yTop - 5.5, marginX + contentWidth, yTop - 5.5, COLORS.navy, 0.7);
      yTop -= 16;
    }

    // Report title & subtitle
    canvas.drawText(
      truncateToWidth(spec.reportTitle, contentWidth, 12, true),
      marginX,
      yTop - 10,
      { font: 'F2', size: 12, color: COLORS.navy }
    );
    yTop -= 15;

    if (spec.subtitle) {
      canvas.drawText(
        truncateToWidth(spec.subtitle, contentWidth, 9),
        marginX,
        yTop - 8,
        { font: 'F1', size: 9, color: COLORS.muted }
      );
      yTop -= 14;
    }

    canvas.drawLine(marginX, yTop, marginX + contentWidth, yTop, COLORS.line, 0.6);
    return yTop - 10;
  };

  let currentPage = new PdfPageCanvas();
  pages.push(currentPage);
  let cursorY = drawLetterhead(currentPage, false);

  const startNewPage = () => {
    currentPage = new PdfPageCanvas();
    pages.push(currentPage);
    cursorY = drawLetterhead(currentPage, true);
  };

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < bottomMargin) {
      startNewPage();
    }
  };

  const drawTableHeader = (
    columns: PdfColumn[],
    colWidths: number[],
    fontSize: number
  ): number => {
    const headerH = 22;
    currentPage.fillRect(marginX, cursorY - headerH, contentWidth, headerH, COLORS.headerBg);
    let colX = marginX;
    for (let i = 0; i < columns.length; i += 1) {
      const col = columns[i];
      const cw = colWidths[i];
      const pad = 4;
      const text = truncateToWidth(col.header, cw - pad * 2, fontSize, true);
      currentPage.drawText(text, colX + pad, cursorY - 14.5, {
        font: 'F2',
        size: fontSize,
        color: COLORS.white,
        align: col.align ?? 'left',
        boxWidth: cw - pad * 2,
      });
      colX += cw;
    }
    cursorY -= headerH;
    return headerH;
  };

  for (const section of spec.sections) {
    if (section.kind === 'stats' && section.items.length > 0) {
      const boxH = 38;
      ensureSpace(boxH + 10);
      const count = section.items.length;
      const gap = 8;
      const itemW = (contentWidth - gap * (count - 1)) / count;

      section.items.forEach((item, idx) => {
        const bx = marginX + idx * (itemW + gap);
        const by = cursorY - boxH;
        currentPage.fillRect(bx, by, itemW, boxH, COLORS.statBg);
        currentPage.strokeRect(bx, by, itemW, boxH, COLORS.line, 0.6);
        currentPage.drawText(
          truncateToWidth(item.label.toUpperCase(), itemW - 12, 7, true),
          bx + 6,
          by + boxH - 13,
          { font: 'F2', size: 7, color: COLORS.muted, align: 'center', boxWidth: itemW - 12 }
        );
        currentPage.drawText(
          truncateToWidth(item.value, itemW - 12, 11.5, true),
          bx + 6,
          by + 10,
          { font: 'F2', size: 11.5, color: COLORS.navy, align: 'center', boxWidth: itemW - 12 }
        );
      });
      cursorY -= boxH + 12;
    } else if (section.kind === 'table' && section.columns.length > 0) {
      if (section.title) {
        ensureSpace(44);
        currentPage.drawText(
          truncateToWidth(section.title, contentWidth, 10, true),
          marginX,
          cursorY - 9,
          { font: 'F2', size: 10, color: COLORS.navy }
        );
        cursorY -= 15;
      }

      const colCount = section.columns.length;
      const cellFontSize = colCount >= 11 ? 7.2 : colCount >= 8 ? 8 : 8.5;
      const headerFontSize = colCount >= 11 ? 7.2 : 8;
      const rowH = colCount >= 11 ? 18 : 20;
      const colWidths = computeColumnWidths(section.columns, contentWidth);

      ensureSpace(22 + rowH);
      drawTableHeader(section.columns, colWidths, headerFontSize);

      section.rows.forEach((row, rowIdx) => {
        if (cursorY - rowH < bottomMargin) {
          startNewPage();
          drawTableHeader(section.columns, colWidths, headerFontSize);
        }

        const bg = rowBgColor(row.highlight, rowIdx % 2 === 1);
        const yBottom = cursorY - rowH;
        if (bg) {
          currentPage.fillRect(marginX, yBottom, contentWidth, rowH, bg);
        }

        let colX = marginX;
        for (let c = 0; c < section.columns.length; c += 1) {
          const col = section.columns[c];
          const cw = colWidths[c];
          const rawCell = row.cells[c];
          const cell: PdfCell =
            typeof rawCell === 'string' ? { text: rawCell } : rawCell ?? { text: '' };
          const pad = 4;
          const fitted = truncateToWidth(
            cell.text,
            cw - pad * 2,
            cellFontSize,
            Boolean(cell.bold)
          );

          currentPage.drawText(fitted, colX + pad, yBottom + (rowH - cellFontSize) / 2 + 1.5, {
            font: cell.bold ? 'F2' : 'F1',
            size: cellFontSize,
            color: toneColor(cell.tone),
            align: col.align ?? 'left',
            boxWidth: cw - pad * 2,
          });
          colX += cw;
        }

        currentPage.drawLine(marginX, yBottom, marginX + contentWidth, yBottom, COLORS.line, 0.4);
        cursorY = yBottom;
      });

      cursorY -= 12;
    } else if (section.kind === 'note' && section.lines.length > 0) {
      const boxH = 16 + section.lines.length * 13 + (section.title ? 12 : 0);
      ensureSpace(boxH + 8);
      const yBottom = cursorY - boxH;
      currentPage.fillRect(marginX, yBottom, contentWidth, boxH, COLORS.statBg);
      currentPage.strokeRect(marginX, yBottom, contentWidth, boxH, COLORS.line, 0.6);

      let textY = cursorY - 14;
      if (section.title) {
        currentPage.drawText(
          truncateToWidth(section.title.toUpperCase(), contentWidth - 16, 7.5, true),
          marginX + 8,
          textY,
          { font: 'F2', size: 7.5, color: COLORS.muted }
        );
        textY -= 13;
      }
      for (const line of section.lines) {
        currentPage.drawText(
          truncateToWidth(line, contentWidth - 16, 8.8, true),
          marginX + 8,
          textY,
          { font: 'F2', size: 8.8, color: COLORS.navy }
        );
        textY -= 13;
      }
      cursorY = yBottom - 10;
    }
  }

  // Draw footers with exact total page counts
  const dateText = new Date().toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const leftFooter = spec.footerNote ? `${dateText} | ${spec.footerNote}` : dateText;

  pages.forEach((canvas, idx) => {
    const footerRuleY = 31;
    const footerY = 18;
    const leftW = contentWidth * 0.34;
    const centerX = marginX + contentWidth * 0.35;
    const centerW = contentWidth * 0.36;
    const rightX = marginX + contentWidth * 0.72;
    const rightW = contentWidth * 0.28;

    canvas.drawLine(marginX, footerRuleY, marginX + contentWidth, footerRuleY, COLORS.line, 0.6);
    canvas.drawText(
      truncateToWidth(leftFooter, leftW - 6, 7.5),
      marginX,
      footerY,
      { font: 'F1', size: 7.5, color: COLORS.muted, align: 'left', boxWidth: leftW }
    );
    canvas.drawText(
      truncateToWidth(PRODUCT_ATTRIBUTION, centerW - 4, 7.5),
      centerX,
      footerY,
      { font: 'F1', size: 7.5, color: COLORS.muted, align: 'center', boxWidth: centerW }
    );
    canvas.drawText(
      `Page ${idx + 1} of ${pages.length}`,
      rightX,
      footerY,
      { font: 'F2', size: 7.5, color: COLORS.navy, align: 'right', boxWidth: rightW }
    );
  });

  // Assemble valid PDF 1.4 document with clean byte offsets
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

  // Fixed font objects: 3, 4, 5
  const pageObjIds: number[] = [];
  let nextObjId = 6;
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

  for (const pair of pagePairs) {
    const streamBytes = encoder.encode(pair.stream).length;
    pushObj(
      pair.pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pageWidth)} ${f(pageHeight)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${pair.contentId} 0 R >>`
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
    const off = String(offsets[i] ?? 0).padStart(10, '0');
    xrefLines.push(`${off} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const fullText = chunks.join('') + xrefLines.join('');
  return new Blob([encoder.encode(fullText)], { type: 'application/pdf' });
}
