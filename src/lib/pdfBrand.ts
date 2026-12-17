import {
  BRAND_ASSETS,
  BRAND_COLORS,
  PRODUCT_ATTRIBUTION,
  getCachedImageDataUrl,
  getSyncCachedDataUrl,
  type SchoolBrand,
} from './brand';

export interface PdfDocLike {
  internal: {
    pageSize: {
      getWidth: () => number;
      getHeight: () => number;
    };
  };
  getNumberOfPages?: () => number;
  setPage?: (page: number) => void;
  setFont?: (fontName: string, fontStyle?: string) => void;
  setFontSize?: (size: number) => void;
  setTextColor?: (r: number | string, g?: number, b?: number) => void;
  setDrawColor?: (r: number | string, g?: number, b?: number) => void;
  setFillColor?: (r: number | string, g?: number, b?: number) => void;
  setLineWidth?: (width: number) => void;
  line?: (x1: number, y1: number, x2: number, y2: number) => void;
  circle?: (x: number, y: number, r: number, style?: string) => void;
  text: (
    text: string | string[],
    x: number,
    y: number,
    options?: { align?: 'left' | 'center' | 'right'; maxWidth?: number }
  ) => void;
  addImage?: (
    imageData: string,
    format: string,
    x: number,
    y: number,
    w: number,
    h: number
  ) => void;
  saveGraphicsState?: () => void;
  restoreGraphicsState?: () => void;
  setGState?: (gState: unknown) => void;
  GState?: new (options: { opacity: number }) => unknown;
}

export interface DrawLetterheadOptions {
  marginX?: number;
  startY?: number;
  reportTitle?: string;
  subtitle?: string;
  badgeDataUrl?: string | null;
}

export interface StampWatermarkAndFooterOptions {
  dateText?: string;
  marginX?: number;
  coverPages?: number[];
  watermarkDataUrl?: string | null;
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  return dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
}

/**
 * Caches school badge & B&W watermark data URLs in memory before PDF generation.
 */
export async function preparePdfBrandAssets(brand: SchoolBrand): Promise<{
  badgeDataUrl: string | null;
  watermarkDataUrl: string | null;
}> {
  const [badgeDataUrl, watermarkDataUrl] = await Promise.all([
    getCachedImageDataUrl(brand.badge),
    getCachedImageDataUrl(BRAND_ASSETS.watermarkBw),
  ]);
  return { badgeDataUrl, watermarkDataUrl };
}

/**
 * Draws the official School Letterhead at the top of a jsPDF-compatible document:
 * - School badge on the left (or crisp initials circle when badge is absent)
 * - School name large and centred
 * - Motto under school name in italics
 * - Contacts line small underneath
 * - Thin horizontal rule below
 */
export function drawLetterhead(
  doc: PdfDocLike,
  brand: SchoolBrand,
  options: DrawLetterheadOptions = {}
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = options.marginX ?? 14;
  const startY = options.startY ?? 12;
  const centerX = pageWidth / 2;

  const badgeSize = 16;
  const resolvedBadge =
    options.badgeDataUrl ?? getSyncCachedDataUrl(brand.badge);

  if (resolvedBadge && doc.addImage) {
    doc.addImage(
      resolvedBadge,
      detectImageFormat(resolvedBadge),
      marginX,
      startY,
      badgeSize,
      badgeSize
    );
  } else if (doc.circle) {
    const cx = marginX + badgeSize / 2;
    const cy = startY + badgeSize / 2;
    doc.setFillColor?.(BRAND_COLORS.navy);
    doc.setDrawColor?.(BRAND_COLORS.gold);
    doc.setLineWidth?.(0.6);
    doc.circle(cx, cy, badgeSize / 2, 'FD');
    doc.setFont?.('helvetica', 'bold');
    doc.setFontSize?.(10);
    doc.setTextColor?.('#ffffff');
    doc.text(brand.initials, cx, cy + 1.5, { align: 'center' });
  }

  let cursorY = startY + 5.5;
  doc.setTextColor?.(BRAND_COLORS.navy);
  doc.setFont?.('helvetica', 'bold');
  doc.setFontSize?.(14);
  doc.text(brand.name.toUpperCase(), centerX, cursorY, {
    align: 'center',
    maxWidth: pageWidth - marginX * 2 - badgeSize * 2 - 6,
  });

  if (brand.motto) {
    cursorY += 4.8;
    doc.setFont?.('helvetica', 'italic');
    doc.setFontSize?.(9);
    doc.setTextColor?.('#475569');
    doc.text(`"${brand.motto}"`, centerX, cursorY, {
      align: 'center',
      maxWidth: pageWidth - marginX * 2 - badgeSize * 2 - 6,
    });
  }

  if (brand.contacts) {
    cursorY += 4.2;
    doc.setFont?.('helvetica', 'normal');
    doc.setFontSize?.(8);
    doc.setTextColor?.('#475569');
    doc.text(brand.contacts, centerX, cursorY, {
      align: 'center',
      maxWidth: pageWidth - marginX * 2 - badgeSize * 2 - 6,
    });
  }

  const ruleY = Math.max(startY + badgeSize + 2, cursorY + 3);
  doc.setDrawColor?.('#cbd5e1');
  doc.setLineWidth?.(0.35);
  doc.line?.(marginX, ruleY, pageWidth - marginX, ruleY);

  let nextY = ruleY + 5;
  if (options.reportTitle) {
    doc.setFont?.('helvetica', 'bold');
    doc.setFontSize?.(10.5);
    doc.setTextColor?.(BRAND_COLORS.navy);
    doc.text(options.reportTitle.toUpperCase(), centerX, nextY, {
      align: 'center',
    });
    nextY += 4.5;
  }

  if (options.subtitle) {
    doc.setFont?.('helvetica', 'normal');
    doc.setFontSize?.(8.5);
    doc.setTextColor?.('#475569');
    doc.text(options.subtitle, centerX, nextY, { align: 'center' });
    nextY += 4.5;
  }

  return nextY;
}

/**
 * Stamps the centered 5% opacity B&W watermark (55% of shorter side, skipped on cover pages)
 * and the 7.5pt grey footer (date left, attribution centered, Page X of Y right, thin rule above)
 * across every page of a jsPDF-compatible document.
 */
export function stampWatermarkAndFooter(
  doc: PdfDocLike,
  options: StampWatermarkAndFooterOptions = {}
): void {
  const totalPages = doc.getNumberOfPages ? doc.getNumberOfPages() : 1;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = options.marginX ?? 14;
  const coverSet = new Set(options.coverPages ?? []);
  const dateLabel =
    options.dateText ??
    new Date().toLocaleDateString('en-KE', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const wmData =
    options.watermarkDataUrl ?? getSyncCachedDataUrl(BRAND_ASSETS.watermarkBw);
  const wmSize = Math.min(pageWidth, pageHeight) * 0.55;
  const wmX = (pageWidth - wmSize) / 2;
  const wmY = (pageHeight - wmSize) / 2;

  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage?.(page);

    if (wmData && doc.addImage && !coverSet.has(page)) {
      doc.saveGraphicsState?.();
      if (doc.GState && doc.setGState) {
        doc.setGState(new doc.GState({ opacity: 0.05 }));
      }
      doc.addImage(wmData, detectImageFormat(wmData), wmX, wmY, wmSize, wmSize);
      doc.restoreGraphicsState?.();
    }

    const footerRuleY = pageHeight - 12;
    const footerTextY = pageHeight - 7.5;
    doc.setDrawColor?.('#cbd5e1');
    doc.setLineWidth?.(0.3);
    doc.line?.(marginX, footerRuleY, pageWidth - marginX, footerRuleY);

    doc.setFont?.('helvetica', 'normal');
    doc.setFontSize?.(7.5);
    doc.setTextColor?.('#64748b');
    doc.text(dateLabel, marginX, footerTextY, { align: 'left' });
    doc.text(PRODUCT_ATTRIBUTION, pageWidth / 2, footerTextY, {
      align: 'center',
    });
    doc.text(`Page ${page} of ${totalPages}`, pageWidth - marginX, footerTextY, {
      align: 'right',
    });
  }
}
