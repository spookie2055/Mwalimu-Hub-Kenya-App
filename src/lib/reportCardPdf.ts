import type { SchoolBrandSettings } from '../components/teach/SchoolPrintShell';
import { emitErrorToast, emitToast } from '../context/ToastContext';
import { PRODUCT_ATTRIBUTION, getSyncCachedDataUrl } from './brand';
import { triggerBlobDownload } from './download';
import {
  buildReportCardTemplateData,
  type ReportCardSubjectInput,
} from './reportCardTemplate';
import type { ExamApprovalInfo } from './resultsHelpers';

const PAGE_W = 595.28; // A4 portrait pt
const PAGE_H = 841.89;
const MARGIN_X = 39;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_Y = 22;

type Rgb = readonly [number, number, number];
type PdfFont = 'F1' | 'F2' | 'F3' | 'F4'; // Times-Roman, Bold, Italic, BoldItalic

const C = {
  black: [0.06, 0.06, 0.08] as Rgb,
  navy: [0.051, 0.106, 0.369] as Rgb,
  gold: [0.851, 0.635, 0.106] as Rgb,
  muted: [0.28, 0.28, 0.32] as Rgb,
  border: [0.24, 0.24, 0.26] as Rgb,
  borderOuter: [0.12, 0.12, 0.14] as Rgb,
  headerFill: [0.863, 0.863, 0.863] as Rgb, // #dcdcdc
  zebraFill: [0.957, 0.957, 0.957] as Rgb, // #f4f4f4
  watermark: [0.94, 0.943, 0.95] as Rgb,
  photoBg: [0.985, 0.987, 0.99] as Rgb,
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
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ("iIljt.,:;!|()[]'".includes(ch)) units += 0.29;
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

class PortraitCanvas {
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
    const cx = x + size / 2;
    const top = y + size;
    const midY = y + size * 0.34;
    const left = x + size * 0.12;
    const right = x + size * 0.88;

    this.ops.push(`${f(C.gold[0])} ${f(C.gold[1])} ${f(C.gold[2])} rg`);
    this.ops.push(`${f(C.navy[0])} ${f(C.navy[1])} ${f(C.navy[2])} RG 1.10 w`);
    this.ops.push(
      `${f(left)} ${f(top - 2)} m ${f(right)} ${f(top - 2)} l ${f(right)} ${f(midY)} l ${f(cx)} ${f(y + 2)} l ${f(left)} ${f(midY)} l h B`
    );

    const pad = size * 0.08;
    this.ops.push(`${f(C.navy[0])} ${f(C.navy[1])} ${f(C.navy[2])} rg`);
    this.ops.push(
      `${f(left + pad)} ${f(top - 2 - pad)} m ${f(right - pad)} ${f(top - 2 - pad)} l ${f(right - pad)} ${f(midY + pad * 0.3)} l ${f(cx)} ${f(y + 2 + pad * 1.1)} l ${f(left + pad)} ${f(midY + pad * 0.3)} l h f`
    );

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

  watermarkMH(centerY = PAGE_H / 2 + 24) {
    const cx = PAGE_W / 2;
    const cy = centerY;
    this.rect(cx - 108, cy - 82, 24, 164, { fill: C.watermark });
    this.rect(cx + 84, cy - 82, 24, 164, { fill: C.watermark });
    this.rect(cx - 48, cy - 82, 21, 130, { fill: C.watermark });
    this.rect(cx + 27, cy - 82, 21, 130, { fill: C.watermark });
    this.rect(cx - 27, cy - 6, 54, 21, { fill: C.watermark });
    this.ops.push(`${f(C.watermark[0])} ${f(C.watermark[1])} ${f(C.watermark[2])} rg`);
    this.ops.push(
      `${f(cx - 108)} ${f(cy + 82)} m ${f(cx - 84)} ${f(cy + 82)} l ${f(cx - 37)} ${f(cy + 2)} l ${f(cx - 61)} ${f(cy + 2)} l f`
    );
    this.ops.push(
      `${f(cx + 108)} ${f(cy + 82)} m ${f(cx + 84)} ${f(cy + 82)} l ${f(cx + 37)} ${f(cy + 2)} l ${f(cx + 61)} ${f(cy + 2)} l f`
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

function assembleSinglePagePdf(
  canvas: PortraitCanvas,
  logoJpeg: ParsedJpeg | null,
  photoJpeg: ParsedJpeg | null
): Uint8Array {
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

  let nextObjId = 7;
  const logoObjId = logoJpeg ? nextObjId++ : null;
  const photoObjId = photoJpeg ? nextObjId++ : null;
  const pageId = nextObjId++;
  const contentId = nextObjId++;

  pushTextObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  pushTextObj(2, `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`);
  pushTextObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
  pushTextObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  pushTextObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
  pushTextObj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic /Encoding /WinAnsiEncoding >>');

  const pushJpegObj = (objId: number, img: ParsedJpeg) => {
    offsets[objId] = byteLength;
    pushStr(
      `${objId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace ${img.colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
    );
    pushBytes(img.bytes);
    pushStr('\nendstream\nendobj\n');
  };

  const xObjEntries: string[] = [];
  if (logoJpeg && logoObjId !== null) {
    pushJpegObj(logoObjId, logoJpeg);
    xObjEntries.push(`/ImLogo ${logoObjId} 0 R`);
  }
  if (photoJpeg && photoObjId !== null) {
    pushJpegObj(photoObjId, photoJpeg);
    xObjEntries.push(`/ImPhoto ${photoObjId} 0 R`);
  }

  const xObjRes = xObjEntries.length > 0 ? ` /XObject << ${xObjEntries.join(' ')} >>` : '';
  const stream = canvas.ops.join('\n');
  const streamBytes = encoder.encode(stream);

  pushTextObj(
    pageId,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PAGE_W)} ${f(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xObjRes} >> /Contents ${contentId} 0 R >>`
  );
  offsets[contentId] = byteLength;
  pushStr(`${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
  pushBytes(streamBytes);
  pushStr('\nendstream\nendobj\n');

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

export interface BuildReportCardPdfParams {
  brand: Pick<SchoolBrandSettings, 'schoolName' | 'motto' | 'address' | 'contacts' | 'initials' | 'badgeUrl' | 'county'> & {
    examOpts?: Partial<SchoolBrandSettings['examOpts']>;
  };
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
  approval?: ExamApprovalInfo | null;
  customComment?: string | null;
  minTotalPointsPct?: number;
  showPosition?: boolean;
  showRemarks?: boolean;
}

export function buildReportCardPdfBlob(params: BuildReportCardPdfParams): Blob {
  const data = buildReportCardTemplateData({
    learnerName: params.learnerName,
    adm: params.adm,
    gradeLabel: params.gradeLabel,
    examTitle: params.examTitle,
    classTeacherName: params.classTeacherName,
    photoUrl: params.photoUrl,
    datePrinted: params.datePrinted,
    totalPoints: params.totalPoints,
    position: params.position,
    cohortSize: params.cohortSize,
    allGradesPosition: params.allGradesPosition,
    allGradesCohortSize: params.allGradesCohortSize,
    subjects: params.subjects,
    levelsOnly: params.levelsOnly ?? params.brand.examOpts?.levelsOnly ?? true,
    showPosition: params.showPosition ?? params.brand.examOpts?.showPosition ?? true,
    showRemarks: params.showRemarks ?? params.brand.examOpts?.showRemarks ?? true,
    minTotalPointsPct:
      params.minTotalPointsPct ?? params.brand.examOpts?.minTotalPointsPct ?? 50,
    customComment: params.customComment,
  });

  const logoJpeg = parseJpegDataUrl(getSyncCachedDataUrl(params.brand.badgeUrl));
  const photoJpeg = parseJpegDataUrl(getSyncCachedDataUrl(data.photoUrl));

  const c = new PortraitCanvas();

  // Faint centered MH watermark behind the body tables
  c.watermarkMH(PAGE_H / 2 + 24);

  // 1. Header: left school crest + centered bold uppercase navy serif school name, italic motto, address
  const topY = PAGE_H - 38;
  const logoSize = 62;
  const logoX = MARGIN_X + 8;
  const logoY = topY - logoSize + 4;
  if (logoJpeg) {
    const aspect = logoJpeg.width / Math.max(1, logoJpeg.height);
    let drawW = logoSize;
    let drawH = logoSize;
    if (aspect > 1) drawH = logoSize / aspect;
    else drawW = logoSize * aspect;
    c.image('ImLogo', logoX + (logoSize - drawW) / 2, logoY + (logoSize - drawH) / 2, drawW, drawH);
  } else {
    c.shieldMonogram(logoX, logoY, logoSize, params.brand.initials || 'MH');
  }

  const schoolName = (params.brand.schoolName || 'School').toUpperCase();
  c.text(schoolName, MARGIN_X, topY - 14, {
    font: 'F2',
    size: 17.5,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });

  let infoY = topY - 31;
  if (params.brand.motto) {
    c.text(params.brand.motto, MARGIN_X, infoY, {
      font: 'F3',
      size: 10.5,
      color: C.black,
      align: 'center',
      boxW: CONTENT_W,
    });
    infoY -= 14;
  }

  const addressLine =
    params.brand.address ||
    params.brand.contacts ||
    (params.brand.county ? `${params.brand.county} County` : '');
  if (addressLine) {
    c.text(addressLine.toUpperCase(), MARGIN_X, infoY, {
      font: 'F1',
      size: 8.8,
      color: C.muted,
      align: 'center',
      boxW: CONTENT_W,
    });
  }

  // Double horizontal navy rule beneath header
  const ruleY = topY - 72;
  c.rect(MARGIN_X, ruleY, CONTENT_W, 2.5, { fill: C.navy });
  c.line(MARGIN_X, ruleY - 2.6, MARGIN_X + CONTENT_W, ruleY - 2.6, C.navy, 0.75);

  // 2. Centered title block
  let cursorY = ruleY - 25;
  c.text(data.examTitleUpper, MARGIN_X, cursorY, {
    font: 'F2',
    size: 13.5,
    color: C.navy,
    align: 'center',
    boxW: CONTENT_W,
  });

  cursorY -= 16;
  c.text(data.subtitle, MARGIN_X, cursorY, {
    font: 'F1',
    size: 10.5,
    color: C.black,
    align: 'center',
    boxW: CONTENT_W,
  });

  if (data.classTeacherName) {
    cursorY -= 14;
    c.text(`Class teacher: ${data.classTeacherName}`, MARGIN_X, cursorY, {
      font: 'F3',
      size: 9.8,
      color: C.muted,
      align: 'center',
      boxW: CONTENT_W,
    });
  }

  cursorY -= 13;

  // 3. Learner info grid (left) + framed portrait photo box (right)
  const photoBoxW = 72;
  const photoGap = 12;
  const infoGridW = CONTENT_W - photoBoxW - photoGap;
  const infoRowH = 19;
  const infoGridH = infoRowH * 3;
  const infoGridBottomY = cursorY - infoGridH;

  // Outer info table border
  c.rect(MARGIN_X, infoGridBottomY, infoGridW, infoGridH, {
    stroke: C.borderOuter,
    lineWidth: 0.65,
  });

  const c1W = 74;
  const c2W = 148;
  const c3W = 78;
  const c4W = infoGridW - (c1W + c2W + c3W);

  const xC2 = MARGIN_X + c1W;
  const xC3 = xC2 + c2W;
  const xC4 = xC3 + c3W;

  // Column dividers
  c.line(xC2, infoGridBottomY, xC2, cursorY, C.border, 0.45);
  c.line(xC3, infoGridBottomY, xC3, cursorY, C.border, 0.45);
  c.line(xC4, infoGridBottomY, xC4, cursorY, C.border, 0.45);

  const infoRows: Array<[string, string, string, string]> = [
    ['Learner', data.learnerName, 'Admission No', data.admLabel],
    ['Grade', data.gradeDisplay, 'Date printed', data.datePrinted],
    ['Class teacher', data.classTeacherName || '-', 'Assessment', data.assessmentLabel],
  ];

  for (let i = 0; i < infoRows.length; i += 1) {
    const rTop = cursorY - i * infoRowH;
    const rBot = rTop - infoRowH;
    if (i > 0) {
      c.line(MARGIN_X, rTop, MARGIN_X + infoGridW, rTop, C.border, 0.45);
    }
    const textY = rBot + 6.2;
    const [l1, v1, l2, v2] = infoRows[i];
    c.text(l1, MARGIN_X + 5, textY, { font: 'F2', size: 9.4, maxW: c1W - 8 });
    c.text(v1, xC2 + 5, textY, { font: 'F1', size: 9.4, maxW: c2W - 8 });
    c.text(l2, xC3 + 5, textY, { font: 'F2', size: 9.4, maxW: c3W - 8 });
    c.text(v2, xC4 + 5, textY, { font: 'F1', size: 9.4, maxW: c4W - 8 });
  }

  // Right-side portrait photo frame (subtle Polaroid-style white bottom border)
  const photoX = MARGIN_X + infoGridW + photoGap;
  const photoBoxH = infoGridH + 28;
  const photoBottomY = cursorY - photoBoxH;
  c.rect(photoX, photoBottomY, photoBoxW, photoBoxH, {
    fill: C.white,
    stroke: C.borderOuter,
    lineWidth: 0.65,
  });

  const innerPad = 3;
  const imgBoxW = photoBoxW - innerPad * 2;
  const imgBoxH = photoBoxH - innerPad - 17;
  const imgBoxY = photoBottomY + 17;
  c.rect(photoX + innerPad, imgBoxY, imgBoxW, imgBoxH, {
    fill: C.photoBg,
    stroke: C.border,
    lineWidth: 0.35,
  });

  if (photoJpeg) {
    const aspect = photoJpeg.width / Math.max(1, photoJpeg.height);
    let drawW = imgBoxW;
    let drawH = imgBoxH;
    if (aspect > imgBoxW / imgBoxH) {
      drawH = imgBoxW / aspect;
    } else {
      drawW = imgBoxH * aspect;
    }
    c.image(
      'ImPhoto',
      photoX + innerPad + (imgBoxW - drawW) / 2,
      imgBoxY + (imgBoxH - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    const initials = data.learnerName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
    c.text(initials || 'MH', photoX + innerPad, imgBoxY + imgBoxH * 0.43, {
      font: 'F2',
      size: 16,
      color: C.muted,
      align: 'center',
      boxW: imgBoxW,
      noTruncate: true,
    });
  }

  // 4. Main Subject Results Table
  cursorY = photoBottomY - 14;
  const subjTableHeaderH = 22;
  const subjectRowH = Math.min(20.5, Math.max(16, 210 / Math.max(1, data.subjects.length + 1)));

  const showMarks = !data.levelsOnly;
  const sColSubj = showMarks ? 158 : 178;
  const sColMark = showMarks ? 48 : 0;
  const sColLevel = showMarks ? 48 : 54;
  const sColPts = showMarks ? 54 : 58;
  const sColPerf = CONTENT_W - (sColSubj + sColMark + sColLevel + sColPts);

  // Header row
  c.rect(MARGIN_X, cursorY - subjTableHeaderH, CONTENT_W, subjTableHeaderH, {
    fill: C.headerFill,
    stroke: C.borderOuter,
    lineWidth: 0.7,
  });

  const drawSubjectHeaderCell = (
    x: number,
    w: number,
    label: string,
    align: 'left' | 'center' = 'left',
    last = false
  ) => {
    const padX = align === 'left' ? 6 : 2;
    c.text(label, x + padX, cursorY - 14.5, {
      font: 'F2',
      size: 9.8,
      align,
      boxW: w - padX * 2,
    });
    if (!last) {
      c.line(x + w, cursorY - subjTableHeaderH, x + w, cursorY, C.border, 0.45);
    }
  };

  let hx = MARGIN_X;
  drawSubjectHeaderCell(hx, sColSubj, 'Subject', 'left');
  hx += sColSubj;
  if (showMarks) {
    drawSubjectHeaderCell(hx, sColMark, 'Mark', 'center');
    hx += sColMark;
  }
  drawSubjectHeaderCell(hx, sColLevel, 'Level', 'center');
  hx += sColLevel;
  drawSubjectHeaderCell(hx, sColPts, 'Points', 'center');
  hx += sColPts;
  drawSubjectHeaderCell(hx, sColPerf, 'Performance', 'left', true);

  cursorY -= subjTableHeaderH;

  // Subject rows
  for (let i = 0; i < data.subjects.length; i += 1) {
    const subj = data.subjects[i];
    const rTop = cursorY;
    const rBot = rTop - subjectRowH;
    if (i % 2 === 1) {
      c.rect(MARGIN_X, rBot, CONTENT_W, subjectRowH, { fill: C.zebraFill });
    }
    c.line(MARGIN_X, rBot, MARGIN_X + CONTENT_W, rBot, C.border, 0.45);
    c.line(MARGIN_X, rBot, MARGIN_X, rTop, C.borderOuter, 0.65);
    c.line(MARGIN_X + CONTENT_W, rBot, MARGIN_X + CONTENT_W, rTop, C.borderOuter, 0.65);

    const ty = rBot + (subjectRowH - 6.8) / 2 + 0.5;
    let cx = MARGIN_X;
    c.text(subj.name, cx + 6, ty, { font: 'F1', size: 9.6, maxW: sColSubj - 10 });
    cx += sColSubj;
    c.line(cx, rBot, cx, rTop, C.border, 0.45);

    if (showMarks) {
      c.text(subj.markLabel, cx + 2, ty, {
        font: 'F1',
        size: 9.6,
        align: 'center',
        boxW: sColMark - 4,
      });
      cx += sColMark;
      c.line(cx, rBot, cx, rTop, C.border, 0.45);
    }

    c.text(subj.levelLabel, cx + 2, ty, {
      font: 'F1',
      size: 9.6,
      align: 'center',
      boxW: sColLevel - 4,
    });
    cx += sColLevel;
    c.line(cx, rBot, cx, rTop, C.border, 0.45);

    c.text(subj.pointsLabel, cx + 2, ty, {
      font: 'F1',
      size: 9.6,
      align: 'center',
      boxW: sColPts - 4,
    });
    cx += sColPts;
    c.line(cx, rBot, cx, rTop, C.border, 0.45);

    c.text(subj.performanceLabel, cx + 6, ty, {
      font: 'F1',
      size: 9.6,
      maxW: sColPerf - 10,
    });

    cursorY = rBot;
  }

  // Bold Total points row
  const totH = 22;
  const totBot = cursorY - totH;
  c.rect(MARGIN_X, totBot, CONTENT_W, totH, {
    fill: C.zebraFill,
    stroke: C.borderOuter,
    lineWidth: 0.7,
  });
  const totY = totBot + 7.5;
  let tx = MARGIN_X;
  c.text('Total points', tx + 6, totY, { font: 'F2', size: 9.8, maxW: sColSubj - 10 });
  tx += sColSubj;
  c.line(tx, totBot, tx, cursorY, C.border, 0.45);

  if (showMarks) {
    c.text('-', tx + 2, totY, {
      font: 'F2',
      size: 9.6,
      align: 'center',
      boxW: sColMark - 4,
    });
    tx += sColMark;
    c.line(tx, totBot, tx, cursorY, C.border, 0.45);
  }

  c.text(data.overallLevel ?? '-', tx + 2, totY, {
    font: 'F2',
    size: 9.6,
    align: 'center',
    boxW: sColLevel - 4,
  });
  tx += sColLevel;
  c.line(tx, totBot, tx, cursorY, C.border, 0.45);

  c.text(data.totalPointsLabel, tx + 2, totY, {
    font: 'F2',
    size: 9.6,
    align: 'center',
    boxW: sColPts - 4,
  });
  tx += sColPts;
  c.line(tx, totBot, tx, cursorY, C.border, 0.45);

  c.text(data.overallPerformanceLabel, tx + 6, totY, {
    font: 'F2',
    size: 9.6,
    maxW: sColPerf - 10,
  });
  cursorY = totBot;

  // 5. Summary Metrics Table
  cursorY -= 12;
  const metricRows: Array<[string, string]> = [['Number of EEs', String(data.eeCount)]];
  if (data.showPosition) {
    const posGradeTitle = data.gradeLabel
      ? `Position in ${data.gradeLabel} (by mean)`
      : 'Position in class (by mean)';
    metricRows.push([posGradeTitle, data.positionInGradeLabel]);
    if (data.positionAllGradesLabel) {
      metricRows.push(['Position, all grades (by mean)', data.positionAllGradesLabel]);
    }
  }

  const mRowH = 18.5;
  const mLabelW = 316;
  for (let i = 0; i < metricRows.length; i += 1) {
    const rTop = cursorY;
    const rBot = rTop - mRowH;
    c.rect(MARGIN_X, rBot, CONTENT_W, mRowH, {
      fill: i % 2 === 0 ? C.zebraFill : C.white,
    });
    c.line(MARGIN_X, rTop, MARGIN_X + CONTENT_W, rTop, i === 0 ? C.borderOuter : C.border, i === 0 ? 0.65 : 0.45);
    c.line(MARGIN_X, rBot, MARGIN_X + CONTENT_W, rBot, i === metricRows.length - 1 ? C.borderOuter : C.border, i === metricRows.length - 1 ? 0.65 : 0.45);
    c.line(MARGIN_X, rBot, MARGIN_X, rTop, C.borderOuter, 0.65);
    c.line(MARGIN_X + CONTENT_W, rBot, MARGIN_X + CONTENT_W, rTop, C.borderOuter, 0.65);
    c.line(MARGIN_X + mLabelW, rBot, MARGIN_X + mLabelW, rTop, C.border, 0.45);

    const my = rBot + 6;
    c.text(metricRows[i][0], MARGIN_X + 6, my, { font: 'F1', size: 9.6, maxW: mLabelW - 12 });
    c.text(metricRows[i][1], MARGIN_X + mLabelW + 6, my, {
      font: 'F2',
      size: 9.6,
      maxW: CONTENT_W - mLabelW - 12,
    });
    cursorY = rBot;
  }

  // 6. Footnote
  cursorY -= 11;
  const footLines = wrapText(data.footnoteText, 7.6, CONTENT_W - 2);
  for (const line of footLines) {
    c.text(line, MARGIN_X, cursorY, {
      font: 'F3',
      size: 7.6,
      color: C.muted,
      noTruncate: true,
    });
    cursorY -= 9.5;
  }

  // 7. Class teacher's comment box
  if (data.showRemarks) {
    cursorY -= 12;
    c.text("Class teacher's comment", MARGIN_X, cursorY, {
      font: 'F2',
      size: 10.2,
      color: C.black,
    });
    cursorY -= 6;
    const commentLines = wrapText(data.teacherComment, 9.5, CONTENT_W - 18);
    const commentBoxH = Math.max(40, commentLines.length * 13 + 16);
    c.rect(MARGIN_X, cursorY - commentBoxH, CONTENT_W, commentBoxH, {
      fill: C.white,
      stroke: C.border,
      lineWidth: 0.55,
    });
    let cy = cursorY - 14;
    for (const line of commentLines) {
      c.text(line, MARGIN_X + 9, cy, { font: 'F1', size: 9.5, color: C.black });
      cy -= 13;
    }
    cursorY -= commentBoxH;

    // 8. System remarks box
    cursorY -= 15;
    c.text('System remarks', MARGIN_X, cursorY, {
      font: 'F2',
      size: 10.2,
      color: C.black,
    });
    cursorY -= 6;
    const sysLines = wrapText(data.systemRemark, 9.6, CONTENT_W - 18, true);
    const sysBoxH = Math.max(27, sysLines.length * 13 + 13);
    c.rect(MARGIN_X, cursorY - sysBoxH, CONTENT_W, sysBoxH, {
      fill: C.white,
      stroke: C.border,
      lineWidth: 0.55,
    });
    let sy = cursorY - 15;
    for (const line of sysLines) {
      c.text(line, MARGIN_X + 9, sy, { font: 'F2', size: 9.6, color: C.black });
      sy -= 13;
    }
    cursorY -= sysBoxH;

    if (data.requirementNote) {
      cursorY -= 11;
      c.text(data.requirementNote, MARGIN_X, cursorY, {
        font: 'F3',
        size: 7.9,
        color: C.muted,
        maxW: CONTENT_W,
      });
    }
  }

  // 9. Signature lines (2 columns)
  cursorY = Math.max(FOOTER_Y + 60, cursorY - 32);
  const colRightX = MARGIN_X + CONTENT_W * 0.52;
  const lineEndL = MARGIN_X + CONTENT_W * 0.46;
  const lineEndR = MARGIN_X + CONTENT_W;

  c.text('Class teacher:', MARGIN_X, cursorY, { font: 'F1', size: 9.6 });
  c.line(MARGIN_X + 68, cursorY - 2, lineEndL, cursorY - 2, C.border, 0.55);

  c.text('Parent/Guardian:', colRightX, cursorY, { font: 'F1', size: 9.6 });
  c.line(colRightX + 78, cursorY - 2, lineEndR, cursorY - 2, C.border, 0.55);

  cursorY -= 25;
  c.text('Date:', MARGIN_X, cursorY, { font: 'F1', size: 9.6 });
  c.line(MARGIN_X + 34, cursorY - 2, lineEndL, cursorY - 2, C.border, 0.55);

  c.text('Date:', colRightX, cursorY, { font: 'F1', size: 9.6 });
  c.line(colRightX + 34, cursorY - 2, lineEndR, cursorY - 2, C.border, 0.55);

  // 10. Bottom footer
  c.text(PRODUCT_ATTRIBUTION, MARGIN_X, FOOTER_Y + 12, {
    font: 'F2',
    size: 8.6,
    color: C.black,
    align: 'center',
    boxW: CONTENT_W,
    noTruncate: true,
  });
  c.text(data.runningExamFooter, MARGIN_X, FOOTER_Y, {
    font: 'F3',
    size: 8.4,
    color: C.muted,
    align: 'left',
    maxW: 240,
  });
  c.text('Page 1 of 1', MARGIN_X, FOOTER_Y, {
    font: 'F3',
    size: 8.4,
    color: C.muted,
    align: 'right',
    boxW: CONTENT_W,
    noTruncate: true,
  });

  const pdfBytes = assembleSinglePagePdf(c, logoJpeg, photoJpeg);
  return new Blob([pdfBytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

function toSlug(text: string): string {
  return (
    (text || 'report-card')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'report-card'
  );
}

export function downloadReportCardPdf(params: BuildReportCardPdfParams): void {
  emitToast('Preparing PDF...', { type: 'info', durationMs: 1800 });
  try {
    const blob = buildReportCardPdfBlob(params);
    const filename = `Rubric-${toSlug(params.learnerName)}-${toSlug(params.examTitle)}.pdf`;
    triggerBlobDownload(blob, filename);
    emitToast('PDF downloaded', { type: 'success', durationMs: 3000 });
  } catch (err) {
    emitErrorToast(err);
  }
}
