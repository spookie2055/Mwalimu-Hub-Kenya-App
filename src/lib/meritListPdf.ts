import type { SchoolBrandSettings } from '../components/teach/SchoolPrintShell';
import { emitErrorToast, emitToast } from '../context/ToastContext';
import { PRODUCT_ATTRIBUTION, getSyncCachedDataUrl } from './brand';
import { triggerBlobDownload } from './download';
import {
  SUB_LEVEL_ORDER,
  computeMeritTemplateData,
  type MeritTemplateData,
  type MeritTemplateRow,
} from './meritTemplate';
import type { ExamApprovalInfo, MeritRow } from './resultsHelpers';
import { formatGradeLabel } from './teachHelpers';

const PAGE_W = 841.89; // A4 landscape pt
const PAGE_H = 595.28;
const MARGIN_X = 28;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_Y = 20;

type Rgb = readonly [number, number, number];

const C = {
  black: [0.06, 0.06, 0.08] as Rgb,
  navy: [0.051, 0.106, 0.369] as Rgb,
  gold: [0.851, 0.635, 0.106] as Rgb,
  muted: [0.28, 0.28, 0.31] as Rgb,
  border: [0.22, 0.22, 0.24] as Rgb,
  borderOuter: [0.12, 0.12, 0.14] as Rgb,
  headerFill: [0.863, 0.863, 0.863] as Rgb, // #dcdcdc
  zebraFill: [0.957, 0.957, 0.957] as Rgb, // #f4f4f4
  watermark: [0.935, 0.938, 0.945] as Rgb,
  white: [1, 1, 1] as Rgb,
} as const;

type PdfFont = 'F1' | 'F2' | 'F3' | 'F4'; // Times-Roman, Bold, Italic, BoldItalic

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
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('iIljt.,:;!|()[]\''.includes(ch)) units += 0.29;
    else if ('fr- '.includes(ch)) units += 0.34;
    else if ('mwMW@'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += bold ? 0.72 : 0.67;
    else if (ch >= '0' && ch <= '9') units += 0.51;
    else units += bold ? 0.52 : 0.48;
  }
  return units * size;
}

function truncateText(raw: string, size: number, maxW: number, bold = false): string {
  const clean = pdfEscape(raw);
  if (maxW <= 4 || approxTextWidth(clean, size, bold) <= maxW) return clean;
  let out = clean;
  while (out.length > 1 && approxTextWidth(`${out}...`, size, bold) > maxW) {
    out = out.slice(0, -1);
  }
  return out.length > 0 ? `${out}...` : clean.slice(0, 1);
}

function wrapText(raw: string, size: number, maxW: number, bold = false): string[] {
  const words = pdfEscape(raw).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (approxTextWidth(next, size, bold) <= maxW) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface ParsedJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
  colorSpace: '/DeviceRGB' | '/DeviceGray';
}

function parseJpegDataUrl(dataUrl: string | null | undefined): ParsedJpeg | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/jpe?g;base64,(.+)$/i);
  if (!match) return null;

  try {
    const b64 = match[1].replace(/\s+/g, '');
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    } else {
      return null;
    }

    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2 || i + 2 + segLen > bytes.length) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        const components = bytes[i + 9];
        if (width > 0 && height > 0) {
          return {
            bytes,
            width,
            height,
            colorSpace: components === 1 ? '/DeviceGray' : '/DeviceRGB',
          };
        }
        return null;
      }
      i += 2 + segLen;
    }
    return null;
  } catch {
    return null;
  }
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
      font?: PdfFont;
      size: number;
      color?: Rgb;
      align?: 'left' | 'center' | 'right';
      boxW?: number;
      maxW?: number;
      noTruncate?: boolean;
    }
  ) {
    const isBold = opts.font === 'F2' || opts.font === 'F4';
    const maxW = opts.maxW ?? opts.boxW;
    const textToDraw =
      !opts.noTruncate && maxW && maxW > 4
        ? truncateText(raw, opts.size, maxW, isBold)
        : pdfEscape(raw);
    if (!textToDraw.trim()) return;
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

  image(name: string, x: number, y: number, w: number, h: number) {
    this.ops.push('q');
    this.ops.push(`${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm`);
    this.ops.push(`/${name} Do`);
    this.ops.push('Q');
  }

  shieldMonogram(x: number, y: number, size: number, initials: string) {
    // Classic navy & gold school crest fallback when no JPEG badge data URL is cached
    const cx = x + size / 2;
    const top = y + size;
    const midY = y + size * 0.34;
    const left = x + size * 0.12;
    const right = x + size * 0.88;

    // Outer gold border shield
    this.ops.push(`${f(C.gold[0])} ${f(C.gold[1])} ${f(C.gold[2])} rg`);
    this.ops.push(`${f(C.navy[0])} ${f(C.navy[1])} ${f(C.navy[2])} RG 1.10 w`);
    this.ops.push(
      `${f(left)} ${f(top - 2)} m ${f(right)} ${f(top - 2)} l ${f(right)} ${f(midY)} l ${f(cx)} ${f(y + 2)} l ${f(left)} ${f(midY)} l h B`
    );

    // Inner navy shield
    const pad = size * 0.08;
    this.ops.push(`${f(C.navy[0])} ${f(C.navy[1])} ${f(C.navy[2])} rg`);
    this.ops.push(
      `${f(left + pad)} ${f(top - 2 - pad)} m ${f(right - pad)} ${f(top - 2 - pad)} l ${f(right - pad)} ${f(midY + pad * 0.3)} l ${f(cx)} ${f(y + 2 + pad * 1.1)} l ${f(left + pad)} ${f(midY + pad * 0.3)} l h f`
    );

    // Centered gold initials
    const label = (initials || 'MH').slice(0, 3).toUpperCase();
    const fontSize = label.length >= 3 ? size * 0.25 : size * 0.31;
    this.text(label, x, y + size * 0.44, {
      font: 'F2',
      size: fontSize,
      color: C.gold,
      align: 'center',
      boxW: size,
      noTruncate: true,
    });
  }

  watermarkMH(centerY = PAGE_H / 2 - 14) {
    const cx = PAGE_W / 2;
    const cy = centerY;
    this.rect(cx - 110, cy - 84, 24, 168, { fill: C.watermark });
    this.rect(cx + 86, cy - 84, 24, 168, { fill: C.watermark });
    this.rect(cx - 50, cy - 84, 21, 134, { fill: C.watermark });
    this.rect(cx + 29, cy - 84, 21, 134, { fill: C.watermark });
    this.rect(cx - 29, cy - 6, 58, 21, { fill: C.watermark });
    this.ops.push(`${f(C.watermark[0])} ${f(C.watermark[1])} ${f(C.watermark[2])} rg`);
    this.ops.push(
      `${f(cx - 110)} ${f(cy + 84)} m ${f(cx - 86)} ${f(cy + 84)} l ${f(cx - 39)} ${f(cy + 2)} l ${f(cx - 63)} ${f(cy + 2)} l f`
    );
    this.ops.push(
      `${f(cx + 110)} ${f(cy + 84)} m ${f(cx + 86)} ${f(cy + 84)} l ${f(cx + 39)} ${f(cy + 2)} l ${f(cx + 63)} ${f(cy + 2)} l f`
    );
  }
}

function concatUint8Arrays(parts: ReadonlyArray<Uint8Array>): Uint8Array {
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

function assemblePdf(pages: PageCanvas[], jpegLogo: ParsedJpeg | null): Uint8Array {
  const encoder = new TextEncoder();
  const binaryParts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    binaryParts.push(b);
    byteLength += b.length;
  };

  const pushBytes = (b: Uint8Array) => {
    binaryParts.push(b);
    byteLength += b.length;
  };

  pushStr('%PDF-1.4\n');

  const pushTextObj = (id: number, body: string) => {
    offsets[id] = byteLength;
    pushStr(`${id} 0 obj\n${body}\nendobj\n`);
  };

  const logoObjId = jpegLogo ? 7 : null;
  let nextObjId = jpegLogo ? 8 : 7;

  const pageObjIds: number[] = [];
  const pagePairs = pages.map((canvas) => {
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    pageObjIds.push(pageId);
    return { pageId, contentId, stream: canvas.ops.join('\n') };
  });

  pushTextObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  pushTextObj(
    2,
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`
  );
  pushTextObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
  pushTextObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  pushTextObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
  pushTextObj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic /Encoding /WinAnsiEncoding >>');

  if (jpegLogo && logoObjId !== null) {
    offsets[logoObjId] = byteLength;
    pushStr(
      `${logoObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${jpegLogo.width} /Height ${jpegLogo.height} /ColorSpace ${jpegLogo.colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegLogo.bytes.length} >>\nstream\n`
    );
    pushBytes(jpegLogo.bytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xObjRes = logoObjId !== null ? ` /XObject << /Im1 ${logoObjId} 0 R >>` : '';

  for (const pair of pagePairs) {
    const streamBytes = encoder.encode(pair.stream);
    pushTextObj(
      pair.pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PAGE_W)} ${f(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xObjRes} >> /Contents ${pair.contentId} 0 R >>`
    );
    offsets[pair.contentId] = byteLength;
    pushStr(`${pair.contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('\nendstream\nendobj\n');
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
  pushStr(xrefLines.join(''));

  return concatUint8Arrays(binaryParts);
}

function drawFooter(c: PageCanvas, examTitle: string, pageNum: number, totalPages: number) {
  c.text(examTitle, MARGIN_X, FOOTER_Y, {
    font: 'F3',
    size: 8.5,
    color: C.black,
    align: 'left',
    maxW: 240,
  });
  c.text(PRODUCT_ATTRIBUTION, MARGIN_X, FOOTER_Y, {
    font: 'F2',
    size: 8.5,
    color: C.black,
    align: 'center',
    boxW: CONTENT_W,
    noTruncate: true,
  });
  c.text(`Page ${pageNum} of ${totalPages}`, MARGIN_X, FOOTER_Y, {
    font: 'F3',
    size: 8.5,
    color: C.black,
    align: 'right',
    boxW: CONTENT_W,
    noTruncate: true,
  });
}

function drawSchoolLetterhead(
  c: PageCanvas,
  brand: SchoolBrandSettings,
  data: MeritTemplateData,
  jpegLogo: ParsedJpeg | null,
  isContinuation: boolean
): number {
  const topY = PAGE_H - 26;

  if (isContinuation) {
    c.text(data.runningHeader, MARGIN_X, topY - 4, {
      font: 'F3',
      size: 8.8,
      color: C.black,
      maxW: CONTENT_W,
    });
    return topY - 20;
  }

  // Left crest / logo
  const logoSize = 54;
  const logoX = MARGIN_X + 14;
  const logoY = topY - logoSize + 4;
  if (jpegLogo) {
    const aspect = jpegLogo.width / Math.max(1, jpegLogo.height);
    let drawW = logoSize;
    let drawH = logoSize;
    if (aspect > 1) drawH = logoSize / aspect;
    else drawW = logoSize * aspect;
    c.image('Im1', logoX + (logoSize - drawW) / 2, logoY + (logoSize - drawH) / 2, drawW, drawH);
  } else {
    c.shieldMonogram(logoX, logoY, logoSize, brand.initials);
  }

  // Centered school identity
  const schoolName = (brand.schoolName || 'School').toUpperCase();
  c.text(schoolName, MARGIN_X, topY - 12, {
    font: 'F2',
    size: 18,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });

  let infoY = topY - 28;
  if (brand.motto) {
    c.text(brand.motto, MARGIN_X, infoY, {
      font: 'F3',
      size: 10.5,
      color: C.black,
      align: 'center',
      boxW: CONTENT_W,
    });
    infoY -= 13;
  }

  const addressLine =
    brand.address ||
    brand.contacts ||
    (brand.county ? `${brand.county} County` : '');
  if (addressLine) {
    c.text(addressLine.toUpperCase(), MARGIN_X, infoY, {
      font: 'F1',
      size: 8.6,
      color: C.muted,
      align: 'center',
      boxW: CONTENT_W,
    });
  }

  // Double horizontal navy rule beneath header
  const ruleY = topY - 64;
  c.rect(MARGIN_X, ruleY, CONTENT_W, 2.3, { fill: C.navy });
  c.line(MARGIN_X, ruleY - 2.4, MARGIN_X + CONTENT_W, ruleY - 2.4, C.navy, 0.7);

  // Centered exam title block
  let titleY = ruleY - 22;
  c.text(data.examTitle.toUpperCase(), MARGIN_X, titleY, {
    font: 'F2',
    size: 13.5,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });

  titleY -= 15;
  const subLabel = data.gradeLabel ? `${data.gradeLabel} Merit List` : 'Merit List';
  c.text(subLabel, MARGIN_X, titleY, {
    font: 'F1',
    size: 10.5,
    color: C.black,
    align: 'center',
    boxW: CONTENT_W,
  });

  if (data.classTeacherName) {
    titleY -= 13;
    c.text(`Class teacher: ${data.classTeacherName}`, MARGIN_X, titleY, {
      font: 'F3',
      size: 9.8,
      color: C.muted,
      align: 'center',
      boxW: CONTENT_W,
    });
  }

  return titleY - 11;
}

interface MeritColumnWidths {
  posW: number;
  idW: number;
  nameW: number;
  bandW: number;
  subjW: number;
  overallW: number;
}

function computeMeritColumnWidths(subjectCount: number, levelsOnly: boolean): MeritColumnWidths {
  const posW = 28;
  const idW = 38;
  const bandW = 27;
  const overallW = 66;
  const fixedW = posW + idW + bandW * 4 + overallW;
  const remaining = CONTENT_W - fixedW;

  // Favor wider subject columns when marks + level are both displayed
  const targetSubjMin = levelsOnly ? 44 : 52;
  const maxNameW = Math.min(185, Math.max(115, remaining - subjectCount * targetSubjMin));
  const nameW = subjectCount > 0 ? maxNameW : remaining;
  const subjW = subjectCount > 0 ? (remaining - nameW) / subjectCount : 0;

  return { posW, idW, nameW, bandW, subjW, overallW };
}

function drawMeritTableHeader(
  c: PageCanvas,
  topY: number,
  data: MeritTemplateData,
  w: MeritColumnWidths
): number {
  const groupH = 17;
  const colH = 17;
  const totalH = groupH + colH;
  const yGroup = topY - groupH;
  const yCol = yGroup - colH;

  // Fill entire header band light gray (#dcdcdc)
  c.rect(MARGIN_X, yCol, CONTENT_W, totalH, {
    fill: C.headerFill,
    stroke: C.borderOuter,
    lineWidth: 0.7,
  });

  const learnerW = w.posW + w.idW + w.nameW;
  const bandsW = w.bandW * 4;
  const subjectsW = w.subjW * data.subjects.length;

  // Group header dividers & labels
  let x = MARGIN_X;
  c.text('Learner', x, yGroup + 5, {
    font: 'F2',
    size: 8.8,
    align: 'center',
    boxW: learnerW,
  });
  x += learnerW;
  c.line(x, yCol, x, topY, C.borderOuter, 0.7);

  c.text('Band Counts', x, yGroup + 5, {
    font: 'F2',
    size: 8.8,
    align: 'center',
    boxW: bandsW,
  });
  x += bandsW;
  c.line(x, yCol, x, topY, C.borderOuter, 0.7);

  if (data.subjects.length > 0) {
    c.text(data.levelsOnly ? 'Subject Bands' : 'Subject Scores', x, yGroup + 5, {
      font: 'F2',
      size: 8.8,
      align: 'center',
      boxW: subjectsW,
    });
    x += subjectsW;
    c.line(x, yCol, x, topY, C.borderOuter, 0.7);
  }

  c.text('Overall', x, yGroup + 5, {
    font: 'F2',
    size: 8.8,
    align: 'center',
    boxW: w.overallW,
  });

  // Horizontal divider between group header and column labels
  c.line(MARGIN_X, yGroup, MARGIN_X + CONTENT_W, yGroup, C.border, 0.55);

  // Column labels row
  const colTextY = yCol + 5.2;
  const colSize = data.subjects.length > 10 ? 7.6 : 8.5;
  let cx = MARGIN_X;

  const drawCol = (label: string, colW: number, align: 'left' | 'center' = 'center', last = false) => {
    const padX = align === 'left' ? 5 : 0;
    c.text(label, cx + padX, colTextY, {
      font: 'F2',
      size: colSize,
      align,
      boxW: colW - padX * 2,
    });
    cx += colW;
    if (!last) {
      c.line(cx, yCol, cx, yGroup, C.border, 0.5);
    }
  };

  drawCol('Pos', w.posW);
  drawCol('ID', w.idW);
  drawCol('Full Name', w.nameW, 'left');
  drawCol('EE', w.bandW);
  drawCol('ME', w.bandW);
  drawCol('AE', w.bandW);
  drawCol('BE', w.bandW);
  for (const subj of data.subjects) {
    drawCol(subj.code, w.subjW);
  }
  drawCol('Points', w.overallW, 'center', true);

  return yCol;
}

function drawMeritDataRow(
  c: PageCanvas,
  topY: number,
  rowH: number,
  row: MeritTemplateRow,
  index: number,
  data: MeritTemplateData,
  w: MeritColumnWidths
) {
  const y = topY - rowH;
  if (index % 2 === 1) {
    c.rect(MARGIN_X, y, CONTENT_W, rowH, { fill: C.zebraFill });
  }
  // Row bottom border
  c.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y, C.border, 0.45);
  // Outer left/right borders
  c.line(MARGIN_X, y, MARGIN_X, topY, C.borderOuter, 0.65);
  c.line(MARGIN_X + CONTENT_W, y, MARGIN_X + CONTENT_W, topY, C.borderOuter, 0.65);

  const fontSize = data.subjects.length > 10 ? 7.6 : 8.6;
  const subjFontSize =
    !data.levelsOnly && data.subjects.length >= 9
      ? 6.9
      : data.subjects.length > 10
      ? 7.2
      : 8.3;
  const textY = y + (rowH - fontSize * 0.72) / 2 + 0.5;
  const subjTextY = y + (rowH - subjFontSize * 0.72) / 2 + 0.5;

  let cx = MARGIN_X;
  const cell = (
    text: string,
    colW: number,
    align: 'left' | 'center' = 'center',
    size = fontSize,
    textBaseline = textY,
    boldBorderRight = false,
    noRightBorder = false
  ) => {
    const padX = align === 'left' ? 5 : 2;
    c.text(text, cx + padX, textBaseline, {
      font: 'F1',
      size,
      color: C.black,
      align,
      boxW: colW - padX * 2,
    });
    cx += colW;
    if (!noRightBorder) {
      c.line(
        cx,
        y,
        cx,
        topY,
        boldBorderRight ? C.borderOuter : C.border,
        boldBorderRight ? 0.65 : 0.45
      );
    }
  };

  cell(row.position !== null ? String(row.position) : '-', w.posW);
  cell(row.idLabel, w.idW);
  cell(row.fullName, w.nameW, 'left', fontSize, textY, true);
  cell(String(row.bandCounts.EE), w.bandW);
  cell(String(row.bandCounts.ME), w.bandW);
  cell(String(row.bandCounts.AE), w.bandW);
  cell(String(row.bandCounts.BE), w.bandW, 'center', fontSize, textY, true);

  for (let i = 0; i < data.subjects.length; i += 1) {
    const subj = data.subjects[i];
    const subjCell = row.subjectCells[subj.key];
    cell(
      subjCell?.display ?? '-',
      w.subjW,
      'center',
      subjFontSize,
      subjTextY,
      i === data.subjects.length - 1
    );
  }

  cell(row.overallLabel, w.overallW, 'center', fontSize, textY, false, true);
}

function drawSummaryAndChampionsPage(
  c: PageCanvas,
  data: MeritTemplateData,
  approval?: ExamApprovalInfo | null
) {
  c.watermarkMH(PAGE_H / 2 - 18);

  const topY = PAGE_H - 26;
  c.text(data.runningHeader, MARGIN_X, topY - 4, {
    font: 'F3',
    size: 8.8,
    color: C.black,
    maxW: CONTENT_W,
  });

  // Section 1: Summary
  let cursorY = topY - 24;
  c.text('Summary', MARGIN_X, cursorY, {
    font: 'F2',
    size: 10.5,
    color: C.black,
  });
  cursorY -= 9;

  const sSubjectW = 160;
  const sLearnersW = 54;
  const sBandW = 36;
  const sMeanW = 52;
  const sLevelW = CONTENT_W - (sSubjectW + sLearnersW + sBandW * 8 + sMeanW);
  const sHeaderH = 26;

  // Summary header
  c.rect(MARGIN_X, cursorY - sHeaderH, CONTENT_W, sHeaderH, {
    fill: C.headerFill,
    stroke: C.borderOuter,
    lineWidth: 0.7,
  });

  let sx = MARGIN_X;
  const drawSumHead = (
    lines: string[],
    colW: number,
    align: 'left' | 'center' = 'center',
    last = false
  ) => {
    const lineH = 9.5;
    const totalTextH = lines.length * lineH;
    let ly = cursorY - (sHeaderH - totalTextH) / 2 - 7.5;
    const padX = align === 'left' ? 5 : 2;
    for (const line of lines) {
      c.text(line, sx + padX, ly, {
        font: 'F2',
        size: 8.6,
        align,
        boxW: colW - padX * 2,
      });
      ly -= lineH;
    }
    sx += colW;
    if (!last) {
      c.line(sx, cursorY - sHeaderH, sx, cursorY, C.border, 0.45);
    }
  };

  drawSumHead(['Subject'], sSubjectW, 'left');
  drawSumHead(['Learners'], sLearnersW);
  for (const lvl of SUB_LEVEL_ORDER) {
    drawSumHead([lvl], sBandW);
  }
  drawSumHead(['Mean', 'points'], sMeanW);
  drawSumHead(['Level'], sLevelW, 'left', true);

  cursorY -= sHeaderH;

  const allSummaryRows = [...data.summaryRows, data.allSubjectsSummary];
  const sRowH = Math.min(18.5, Math.max(14.5, 220 / Math.max(1, allSummaryRows.length)));

  for (let i = 0; i < allSummaryRows.length; i += 1) {
    const row = allSummaryRows[i];
    const isTotal = i === allSummaryRows.length - 1;
    const y = cursorY - sRowH;

    if (isTotal) {
      c.rect(MARGIN_X, y, CONTENT_W, sRowH, { fill: C.zebraFill });
    } else if (i % 2 === 1) {
      c.rect(MARGIN_X, y, CONTENT_W, sRowH, { fill: C.zebraFill });
    }

    c.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y, isTotal ? C.borderOuter : C.border, isTotal ? 0.7 : 0.45);
    if (isTotal) {
      c.line(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, C.borderOuter, 0.65);
    }
    c.line(MARGIN_X, y, MARGIN_X, cursorY, C.borderOuter, 0.65);
    c.line(MARGIN_X + CONTENT_W, y, MARGIN_X + CONTENT_W, cursorY, C.borderOuter, 0.65);

    const font: PdfFont = isTotal ? 'F2' : 'F1';
    const textY = y + (sRowH - 6.2) / 2 + 0.5;
    let cx = MARGIN_X;

    const sumCell = (text: string, colW: number, align: 'left' | 'center' = 'center', last = false) => {
      const padX = align === 'left' ? 5 : 2;
      c.text(text, cx + padX, textY, {
        font,
        size: 8.4,
        color: C.black,
        align,
        boxW: colW - padX * 2,
      });
      cx += colW;
      if (!last) {
        c.line(cx, y, cx, cursorY, C.border, 0.45);
      }
    };

    sumCell(row.subjectName, sSubjectW, 'left');
    sumCell(String(row.learners), sLearnersW);
    for (const lvl of SUB_LEVEL_ORDER) {
      sumCell(String(row.counts[lvl]), sBandW);
    }
    sumCell(row.meanPointsLabel, sMeanW);
    sumCell(row.levelLabel, sLevelW, 'left', true);

    cursorY = y;
  }

  // Section 2: Subject champions (top 3)
  cursorY -= 20;
  c.text('Subject champions (top 3)', MARGIN_X, cursorY, {
    font: 'F2',
    size: 10.5,
    color: C.black,
  });
  cursorY -= 9;

  const chSubjW = 160;
  const chSlotW = (CONTENT_W - chSubjW) / 3;
  const chHeadH = 19;

  c.rect(MARGIN_X, cursorY - chHeadH, CONTENT_W, chHeadH, {
    fill: C.headerFill,
    stroke: C.borderOuter,
    lineWidth: 0.7,
  });

  let hx = MARGIN_X;
  const drawChHead = (label: string, colW: number, last = false) => {
    c.text(label, hx + 5, cursorY - 12.5, {
      font: 'F2',
      size: 8.5,
      align: 'left',
      boxW: colW - 10,
    });
    hx += colW;
    if (!last) {
      c.line(hx, cursorY - chHeadH, hx, cursorY, C.border, 0.45);
    }
  };

  drawChHead('Subject', chSubjW);
  drawChHead('1st', chSlotW);
  drawChHead('2nd', chSlotW);
  drawChHead('3rd', chSlotW, true);
  cursorY -= chHeadH;

  const chFontSize = 7.9;
  const chLineH = 9.8;

  for (let i = 0; i < data.champions.length; i += 1) {
    const ch = data.champions[i];
    const firstLines = wrapText(ch.first, chFontSize, chSlotW - 10);
    const secondLines = wrapText(ch.second, chFontSize, chSlotW - 10);
    const thirdLines = wrapText(ch.third, chFontSize, chSlotW - 10);
    const maxLines = Math.max(1, firstLines.length, secondLines.length, thirdLines.length);
    const rowH = Math.max(17.5, maxLines * chLineH + 6);
    const y = cursorY - rowH;

    if (y < FOOTER_Y + 26) break;

    if (i % 2 === 1) {
      c.rect(MARGIN_X, y, CONTENT_W, rowH, { fill: C.zebraFill });
    }
    c.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y, C.border, 0.45);
    c.line(MARGIN_X, y, MARGIN_X, cursorY, C.borderOuter, 0.65);
    c.line(MARGIN_X + CONTENT_W, y, MARGIN_X + CONTENT_W, cursorY, C.borderOuter, 0.65);

    const drawLines = (lines: string[], startX: number, colW: number) => {
      const startY =
        lines.length === 1
          ? y + (rowH - chFontSize * 0.72) / 2 + 0.5
          : cursorY - 10.5;
      lines.forEach((line, idx) => {
        c.text(line, startX + 5, startY - idx * chLineH, {
          font: 'F1',
          size: chFontSize,
          color: C.black,
          align: 'left',
          maxW: colW - 10,
        });
      });
    };

    let cx = MARGIN_X;
    c.text(ch.subjectName, cx + 5, y + (rowH - chFontSize * 0.72) / 2 + 0.5, {
      font: 'F1',
      size: 8.2,
      color: C.black,
      maxW: chSubjW - 10,
    });
    cx += chSubjW;
    c.line(cx, y, cx, cursorY, C.border, 0.45);

    drawLines(firstLines, cx, chSlotW);
    cx += chSlotW;
    c.line(cx, y, cx, cursorY, C.border, 0.45);

    drawLines(secondLines, cx, chSlotW);
    cx += chSlotW;
    c.line(cx, y, cx, cursorY, C.border, 0.45);

    drawLines(thirdLines, cx, chSlotW);
    cursorY = y;
  }

  if (approval) {
    const noteY = Math.max(FOOTER_Y + 26, cursorY - 20);
    c.text(
      `Official approval: Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`,
      MARGIN_X,
      noteY,
      {
        font: 'F3',
        size: 8.2,
        color: C.muted,
        maxW: CONTENT_W,
      }
    );
  }
}

export function buildMeritListPdfBlob({
  brand,
  examTitle,
  gradeLabel,
  classTeacherName,
  rows,
  subjects,
  levelsOnly,
  approval,
  displayMode = 'names',
}: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  classTeacherName?: string;
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
  displayMode?: 'names' | 'adm';
}): Blob {
  const data = computeMeritTemplateData({
    rows,
    subjects,
    examTitle,
    gradeLabel,
    classTeacherName,
    levelsOnly,
    displayMode,
  });

  const cachedBadge = getSyncCachedDataUrl(brand.badgeUrl);
  const jpegLogo = parseJpegDataUrl(cachedBadge);
  const colWidths = computeMeritColumnWidths(data.subjects.length, data.levelsOnly);

  const footnoteLines = wrapText(data.footnoteText, 7.6, CONTENT_W - 2);
  const footnoteHeight = footnoteLines.length * 9.5 + 8;

  const meritPages: PageCanvas[] = [];
  let rowIndex = 0;

  if (data.rows.length === 0) {
    const page = new PageCanvas();
    page.watermarkMH(PAGE_H / 2 - 42);
    const tableTop = drawSchoolLetterhead(page, brand, data, jpegLogo, false);
    const afterHead = drawMeritTableHeader(page, tableTop, data, colWidths);
    page.rect(MARGIN_X, afterHead - 28, CONTENT_W, 28, {
      stroke: C.borderOuter,
      lineWidth: 0.65,
    });
    page.text('No learner marks recorded for this examination.', MARGIN_X, afterHead - 17, {
      font: 'F3',
      size: 9,
      color: C.muted,
      align: 'center',
      boxW: CONTENT_W,
    });
    meritPages.push(page);
  } else {
    while (rowIndex < data.rows.length) {
      const isFirst = meritPages.length === 0;
      const page = new PageCanvas();
      page.watermarkMH(PAGE_H / 2 - (isFirst ? 50 : 18));

      const tableTop = drawSchoolLetterhead(page, brand, data, jpegLogo, !isFirst);
      let cursorY = drawMeritTableHeader(page, tableTop, data, colWidths);

      const bottomReserve = FOOTER_Y + 20;
      const availableForRows = cursorY - bottomReserve;
      const remainingRows = data.rows.length - rowIndex;

      // Dynamically pick row height between 15.5pt and 19.5pt so up to ~20 learners fit comfortably on Page 1 with footnote
      const rowH = isFirst && remainingRows <= 20
        ? Math.min(19.5, Math.max(15.5, (availableForRows - footnoteHeight) / Math.max(1, remainingRows)))
        : 18;

      while (rowIndex < data.rows.length) {
        const isLastPossible = rowIndex === data.rows.length - 1;
        const needed = isLastPossible ? rowH + footnoteHeight : rowH;
        if (cursorY - needed < bottomReserve && rowIndex > 0) {
          // Ensure at least 1 row per page even on edge cases
          if (cursorY < tableTop - 40) break;
        }
        drawMeritDataRow(page, cursorY, rowH, data.rows[rowIndex], rowIndex, data, colWidths);
        cursorY -= rowH;
        rowIndex += 1;
        if (rowIndex < data.rows.length && cursorY - rowH < bottomReserve) break;
      }

      // If all rows finished, draw footnote immediately below the table
      if (rowIndex >= data.rows.length) {
        let fy = cursorY - 11;
        if (fy - footnoteLines.length * 9.5 < FOOTER_Y + 12) {
          fy = FOOTER_Y + 12 + footnoteLines.length * 9.5;
        }
        for (const line of footnoteLines) {
          page.text(line, MARGIN_X, fy, {
            font: 'F3',
            size: 7.6,
            color: C.black,
            align: 'left',
            noTruncate: true,
          });
          fy -= 9.5;
        }
      }

      meritPages.push(page);
    }
  }

  // Final Page: Summary & Subject champions (top 3)
  const summaryPage = new PageCanvas();
  drawSummaryAndChampionsPage(summaryPage, data, approval);
  const allPages = [...meritPages, summaryPage];

  for (let i = 0; i < allPages.length; i += 1) {
    drawFooter(allPages[i], data.examTitle, i + 1, allPages.length);
  }

  const pdfBytes = assemblePdf(allPages, jpegLogo);
  return new Blob([pdfBytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

function toSlug(text: string): string {
  return (
    (text || 'merit-list')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'merit-list'
  );
}

export function downloadMeritListPdf(opts: {
  brand: SchoolBrandSettings;
  examTitle: string;
  gradeLabel: string;
  classTeacherName?: string;
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  levelsOnly: boolean;
  approval?: ExamApprovalInfo | null;
  displayMode?: 'names' | 'adm';
}): void {
  emitToast('Preparing PDF...', { type: 'info', durationMs: 1800 });
  try {
    const blob = buildMeritListPdfBlob(opts);
    const gradeText = formatGradeLabel(opts.gradeLabel);
    const modeSuffix = opts.levelsOnly ? 'merit-list-levels' : 'merit-list';
    const filename = `${toSlug(opts.examTitle)}-${toSlug(gradeText)}-${modeSuffix}.pdf`;
    triggerBlobDownload(blob, filename);
    emitToast('PDF downloaded', { type: 'success', durationMs: 3000 });
  } catch (err) {
    emitErrorToast(err);
  }
}
