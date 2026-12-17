// [12] [3] Browser-side PPTX & PDF slide converter (lazy loaded, outputs WebP hi + low-bandwidth lo slides)

export interface ConvertedSlidesDeck {
  slidesHi: string[];
  slidesLo: string[];
}

function encodeCanvasWebp(
  sourceCanvas: HTMLCanvasElement,
  targetWidth: number,
  quality: number
): string {
  const ratio = sourceCanvas.height / Math.max(1, sourceCanvas.width);
  const targetHeight = Math.max(1, Math.round(targetWidth * ratio));
  const c = document.createElement('canvas');
  c.width = targetWidth;
  c.height = targetHeight;
  const ctx = c.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/webp', quality);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);
  const webp = c.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', quality);
}

async function convertPdfToSlides(file: File): Promise<ConvertedSlidesDeck> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pageCount = Math.min(pdf.numPages, 30);

  const slidesHi: string[] = [];
  const slidesLo: string[] = [];

  for (let p = 1; p <= pageCount; p += 1) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const scale = 960 / Math.max(1, viewport.width);
    const scaledViewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(scaledViewport.width);
    canvas.height = Math.round(scaledViewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;
    slidesHi.push(encodeCanvasWebp(canvas, 960, 0.78));
    slidesLo.push(encodeCanvasWebp(canvas, 480, 0.52));
  }

  return { slidesHi, slidesLo };
}

function drawTextSlideCanvas(
  slideNumber: number,
  totalSlides: number,
  title: string,
  bullets: string[]
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Clean classroom slide theme
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 960, 540);

  // Header accent bar
  ctx.fillStyle = '#0029b7';
  ctx.fillRect(0, 0, 960, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(title.slice(0, 56) || `Slide ${slideNumber}`, 40, 48);

  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#dbeafe';
  ctx.textAlign = 'right';
  ctx.fillText(`${slideNumber} / ${totalSlides}`, 920, 46);
  ctx.textAlign = 'left';

  // Body lines wrapped cleanly
  ctx.fillStyle = '#0f172a';
  ctx.font = '22px system-ui, -apple-system, sans-serif';
  let y = 132;
  const maxWidth = 860;

  for (const rawLine of bullets) {
    if (y > 495) break;
    const words = rawLine.trim().split(/\s+/);
    let line = '• ';
    for (const word of words) {
      const testLine = line + word + ' ';
      if (ctx.measureText(testLine).width > maxWidth) {
        ctx.fillText(line.trim(), 48, y);
        y += 32;
        line = '  ' + word + ' ';
        if (y > 495) break;
      } else {
        line = testLine;
      }
    }
    if (y <= 495 && line.trim()) {
      ctx.fillText(line.trim(), 48, y);
      y += 40;
    }
  }

  if (bullets.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = 'italic 20px system-ui, -apple-system, sans-serif';
    ctx.fillText('(Visual / empty slide)', 48, 160);
  }

  return canvas;
}

async function convertPptxToSlides(file: File): Promise<ConvertedSlidesDeck> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)/i)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)/i)?.[1] ?? 0);
      return na - nb;
    })
    .slice(0, 30);

  if (slideNames.length === 0) {
    throw new Error(
      'Could not read slides inside this presentation. Save as .pptx or .pdf and upload again.'
    );
  }

  const parser = new DOMParser();
  const slidesHi: string[] = [];
  const slidesLo: string[] = [];

  for (let i = 0; i < slideNames.length; i += 1) {
    const xmlStr = await zip.files[slideNames[i]].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagName('a:p'));
    const lines: string[] = [];

    for (const p of paragraphs) {
      const texts = Array.from(p.getElementsByTagName('a:t')).map(
        (n) => n.textContent ?? ''
      );
      const joined = texts.join('').trim();
      if (joined) lines.push(joined);
    }

    const slideTitle = lines[0] || `Slide ${i + 1}`;
    const bodyLines = lines.slice(1);
    const canvas = drawTextSlideCanvas(i + 1, slideNames.length, slideTitle, bodyLines);

    slidesHi.push(encodeCanvasWebp(canvas, 960, 0.8));
    slidesLo.push(encodeCanvasWebp(canvas, 480, 0.55));
  }

  return { slidesHi, slidesLo };
}

export async function convertPresentationToSlides(file: File): Promise<ConvertedSlidesDeck> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return convertPdfToSlides(file);
  }
  if (lower.endsWith('.pptx')) {
    return convertPptxToSlides(file);
  }
  if (lower.endsWith('.ppt')) {
    throw new Error(
      'Legacy binary .ppt files cannot be parsed directly in-browser. Export as .pptx or .pdf and upload.'
    );
  }
  throw new Error('Upload a .pdf or .pptx slide deck.');
}
