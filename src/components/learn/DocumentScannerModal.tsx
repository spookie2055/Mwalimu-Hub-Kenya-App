import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crop,
  ImagePlus,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard, Pill } from '../ui';

export type ScanFilterMode = 'bw' | 'contrast' | 'original';

interface CropInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface DocumentScannerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  initialPages?: string[];
  initialNotes?: string;
  submitting?: boolean;
  onSubmitScan: (payload: { pages: string[]; notes: string }) => Promise<void>;
}

const MAX_PAGES = 6;
const MAX_PREVIEW_EDGE = 1100;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the selected photo.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Estimates dark desk margins around bright white/cream paper and returns safe crop percentages (0-25%).
 */
function detectPaperMargins(canvas: HTMLCanvasElement): CropInsets {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { top: 0, right: 0, bottom: 0, left: 0 };
  const w = canvas.width;
  const h = canvas.height;
  if (w < 60 || h < 60) return { top: 0, right: 0, bottom: 0, left: 0 };

  const data = ctx.getImageData(0, 0, w, h).data;
  const lumAt = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };

  // Sample center 40% to get paper brightness baseline
  let centerSum = 0;
  let centerCount = 0;
  for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y += 8) {
    for (let x = Math.floor(w * 0.3); x < Math.floor(w * 0.7); x += 8) {
      centerSum += lumAt(x, y);
      centerCount += 1;
    }
  }
  const centerAvg = centerCount > 0 ? centerSum / centerCount : 200;
  const threshold = Math.max(45, centerAvg * 0.62);

  const rowAvg = (y: number) => {
    let s = 0;
    let c = 0;
    for (let x = Math.floor(w * 0.2); x < Math.floor(w * 0.8); x += 6) {
      s += lumAt(x, y);
      c += 1;
    }
    return c > 0 ? s / c : 255;
  };

  const colAvg = (x: number) => {
    let s = 0;
    let c = 0;
    for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y += 6) {
      s += lumAt(x, y);
      c += 1;
    }
    return c > 0 ? s / c : 255;
  };

  const maxTrimY = Math.floor(h * 0.22);
  const maxTrimX = Math.floor(w * 0.22);

  let topPx = 0;
  while (topPx < maxTrimY && rowAvg(topPx) < threshold) topPx += 4;
  let bottomPx = 0;
  while (bottomPx < maxTrimY && rowAvg(h - 1 - bottomPx) < threshold) bottomPx += 4;
  let leftPx = 0;
  while (leftPx < maxTrimX && colAvg(leftPx) < threshold) leftPx += 4;
  let rightPx = 0;
  while (rightPx < maxTrimX && colAvg(w - 1 - rightPx) < threshold) rightPx += 4;

  return {
    top: Math.min(25, Math.round((topPx / h) * 100)),
    bottom: Math.min(25, Math.round((bottomPx / h) * 100)),
    left: Math.min(25, Math.round((leftPx / w) * 100)),
    right: Math.min(25, Math.round((rightPx / w) * 100)),
  };
}

/**
 * Applies CamScanner-style adaptive illumination normalization + crisp B&W thresholding or contrast boost.
 */
function applyDocumentFilter(canvas: HTMLCanvasElement, mode: ScanFilterMode): void {
  if (mode === 'original') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;

  // Step 1: Luminance array
  const total = w * h;
  const lum = new Float32Array(total);
  for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
    lum[p] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  }

  // Step 2: Coarse grid local background max/75th percentile estimate (handles shadows across page)
  const gridCols = 16;
  const gridRows = 16;
  const cellW = Math.max(1, Math.ceil(w / gridCols));
  const cellH = Math.max(1, Math.ceil(h / gridRows));
  const bgGrid = new Float32Array(gridCols * gridRows);

  for (let gy = 0; gy < gridRows; gy += 1) {
    for (let gx = 0; gx < gridCols; gx += 1) {
      const x0 = gx * cellW;
      const y0 = gy * cellH;
      const x1 = Math.min(w, x0 + cellW);
      const y1 = Math.min(h, y0 + cellH);
      let sum = 0;
      let maxVal = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const v = lum[y * w + x];
          sum += v;
          if (v > maxVal) maxVal = v;
          count += 1;
        }
      }
      const mean = count > 0 ? sum / count : 220;
      // Paper background lies near upper brightness of cell
      bgGrid[gy * gridCols + gx] = Math.max(80, mean * 0.45 + maxVal * 0.55);
    }
  }

  for (let y = 0; y < h; y += 1) {
    const gy = Math.min(gridRows - 1, Math.floor(y / cellH));
    for (let x = 0; x < w; x += 1) {
      const gx = Math.min(gridCols - 1, Math.floor(x / cellW));
      const idx = y * w + x;
      const p = idx * 4;
      const bg = bgGrid[gy * gridCols + gx];
      // Normalize against local paper brightness so shadows vanish
      const norm = Math.min(255, Math.max(0, (lum[idx] / bg) * 238));

      if (mode === 'bw') {
        // Crisp CamScanner B&W: push paper cleanly to white, preserve ink strokes cleanly dark
        let out: number;
        if (norm >= 174) {
          out = 255;
        } else if (norm <= 112) {
          out = 14;
        } else {
          // Smooth anti-aliased transition for readable handwriting
          const t = (norm - 112) / (174 - 112);
          out = Math.round(14 + t * t * (255 - 14));
        }
        px[p] = out;
        px[p + 1] = out;
        px[p + 2] = out;
      } else {
        // Crisp grayscale contrast
        const stretched = Math.min(255, Math.max(0, (norm - 48) * 1.28));
        px[p] = stretched;
        px[p + 1] = stretched;
        px[p + 2] = stretched;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function DocumentScannerModal({
  open,
  onClose,
  title,
  subtitle,
  initialPages = [],
  initialNotes = '',
  submitting = false,
  onSubmitScan,
}: DocumentScannerModalProps) {
  const { showError, showSuccess } = useToast();

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [pages, setPages] = useState<string[]>(initialPages);
  const [notes, setNotes] = useState(initialNotes);

  // Active scan draft state
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [filterMode, setFilterMode] = useState<ScanFilterMode>('bw');
  const [crop, setCrop] = useState<CropInsets>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [showTrimControls, setShowTrimControls] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (open) {
      setPages(initialPages);
      setNotes(initialNotes);
      setRawImageUrl(null);
      setRotation(0);
      setFilterMode('bw');
      setCrop({ top: 0, right: 0, bottom: 0, left: 0 });
      setShowTrimControls(false);
    }
  }, [open, initialPages, initialNotes]);

  const renderDraftToCanvas = useCallback(async (): Promise<string | null> => {
    if (!rawImageUrl) return null;
    const img = await loadImageElement(rawImageUrl);
    const rotSwap = rotation === 90 || rotation === 270;
    const baseW = rotSwap ? img.naturalHeight : img.naturalWidth;
    const baseH = rotSwap ? img.naturalWidth : img.naturalHeight;

    const scale = Math.min(1, MAX_PREVIEW_EDGE / Math.max(baseW, baseH));
    const fullW = Math.max(1, Math.round(baseW * scale));
    const fullH = Math.max(1, Math.round(baseH * scale));

    // Draw rotated image first
    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = fullW;
    rotCanvas.height = fullH;
    const rCtx = rotCanvas.getContext('2d');
    if (!rCtx) return null;

    rCtx.save();
    rCtx.translate(fullW / 2, fullH / 2);
    rCtx.rotate((rotation * Math.PI) / 180);
    const drawW = Math.round(img.naturalWidth * scale);
    const drawH = Math.round(img.naturalHeight * scale);
    rCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    rCtx.restore();

    // Crop fitted page bounds
    const sx = Math.round((crop.left / 100) * fullW);
    const sy = Math.round((crop.top / 100) * fullH);
    const sw = Math.max(40, fullW - sx - Math.round((crop.right / 100) * fullW));
    const sh = Math.max(40, fullH - sy - Math.round((crop.bottom / 100) * fullH));

    const outCanvas = previewCanvasRef.current ?? document.createElement('canvas');
    outCanvas.width = sw;
    outCanvas.height = sh;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) return null;
    oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

    applyDocumentFilter(outCanvas, filterMode);
    return outCanvas.toDataURL('image/jpeg', filterMode === 'bw' ? 0.72 : 0.78);
  }, [rawImageUrl, rotation, crop, filterMode]);

  useEffect(() => {
    if (!rawImageUrl) return;
    let active = true;
    setProcessing(true);
    void renderDraftToCanvas()
      .catch((err) => {
        if (active) showError(err);
      })
      .finally(() => {
        if (active) setProcessing(false);
      });
    return () => {
      active = false;
    };
  }, [rawImageUrl, renderDraftToCanvas, showError]);

  const handlePickFile = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showError('Please capture or choose an image file.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const img = await loadImageElement(dataUrl);
      // Downscale raw once if ultra huge to avoid memory lag on mobile
      const maxRaw = 1600;
      const scale = Math.min(1, maxRaw / Math.max(img.naturalWidth, img.naturalHeight));
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.round(img.naturalWidth * scale));
      tmp.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const tCtx = tmp.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(img, 0, 0, tmp.width, tmp.height);
        const autoCrop = detectPaperMargins(tmp);
        setRawImageUrl(tmp.toDataURL('image/jpeg', 0.9));
        setCrop(autoCrop);
      } else {
        setRawImageUrl(dataUrl);
        setCrop({ top: 0, right: 0, bottom: 0, left: 0 });
      }
      setRotation(0);
      setFilterMode('bw');
      setShowTrimControls(false);
    } catch (err) {
      showError(err);
    }
  };

  const handleAutoFit = async () => {
    if (!rawImageUrl) return;
    try {
      const img = await loadImageElement(rawImageUrl);
      const rotSwap = rotation === 90 || rotation === 270;
      const fullW = rotSwap ? img.naturalHeight : img.naturalWidth;
      const fullH = rotSwap ? img.naturalWidth : img.naturalHeight;
      const tmp = document.createElement('canvas');
      tmp.width = fullW;
      tmp.height = fullH;
      const ctx = tmp.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.translate(fullW / 2, fullH / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();
      const detected = detectPaperMargins(tmp);
      setCrop(detected);
      showSuccess('Page edges auto-fitted.');
    } catch (err) {
      showError(err);
    }
  };

  const commitCurrentDraftPage = async (): Promise<string[] | null> => {
    if (!rawImageUrl) return pages;
    if (pages.length >= MAX_PAGES) {
      showError(`Maximum of ${MAX_PAGES} scanned pages per submission.`);
      return null;
    }
    const output = await renderDraftToCanvas();
    if (!output) return null;
    const nextPages = [...pages, output];
    setPages(nextPages);
    setRawImageUrl(null);
    return nextPages;
  };

  const handleAddAnotherPage = async () => {
    const next = await commitCurrentDraftPage();
    if (next) {
      showSuccess(`Page ${next.length} added as crisp scan.`);
    }
  };

  const handleFinalSubmit = async () => {
    let finalPages = pages;
    if (rawImageUrl) {
      const committed = await commitCurrentDraftPage();
      if (!committed) return;
      finalPages = committed;
    }
    if (finalPages.length === 0) {
      showError('Take or upload at least one clear photo of your work first.');
      return;
    }
    await onSubmitScan({ pages: finalPages, notes: notes.trim() });
  };

  return (
    <M3FullScreenPage
      open={open}
      onClose={() => !submitting && onClose()}
      title="Scan & upload written work"
      subtitle={subtitle ? `${title} · ${subtitle}` : title}
      onSave={() => void handleFinalSubmit()}
      saveLabel="Upload & submit"
      saving={submitting}
      saveDisabled={submitting || (pages.length === 0 && !rawImageUrl)}
    >
      <div className="space-y-4 pb-20">
        {/* Hidden inputs for Camera & File pick */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            void handlePickFile(e.target.files?.[0] ?? null);
            e.target.value = '';
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            void handlePickFile(e.target.files?.[0] ?? null);
            e.target.value = '';
          }}
        />

        {/* Capture instructions & trigger card */}
        {!rawImageUrl && (
          <GlassCard padding="md" className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-[14px] bg-[#dce8fb] dark:bg-[#1d2e5c] text-[#0038c7] dark:text-[#8da2ff] flex items-center justify-center shrink-0">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Smart B&amp;W Document Scanner
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                  Take clear photos of your handwritten composition or exercise book. The scanner automatically turns paper crisp black &amp; white, fits edges cleanly, and lets you retake any unclear page before submitting.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={pages.length >= MAX_PAGES}
                onClick={() => cameraInputRef.current?.click()}
                className="btn-primary !min-h-[50px] text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Take photo with camera</span>
              </button>

              <button
                type="button"
                disabled={pages.length >= MAX_PAGES}
                onClick={() => galleryInputRef.current?.click()}
                className="btn-tonal !min-h-[50px] text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Choose photo from device</span>
              </button>
            </div>
          </GlassCard>
        )}

        {/* Active CamScanner Document Preview & Adjustment */}
        {rawImageUrl && (
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pill tone="primary">
                  {filterMode === 'bw'
                    ? 'B&W Document Scan'
                    : filterMode === 'contrast'
                    ? 'Crisp Grayscale'
                    : 'Original Photo'}
                </Pill>
                {processing && (
                  <span className="text-xs font-bold text-[var(--mh-muted)]">Enhancing...</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retake photo</span>
              </button>
            </div>

            {/* Canvas preview */}
            <div className="rounded-[16px] bg-slate-950/90 p-2 flex items-center justify-center overflow-hidden min-h-[260px]">
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-[55vh] rounded-[10px] shadow-md bg-white"
              />
            </div>

            {/* Filter & Orientation Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Scan filter">
                {(
                  [
                    ['bw', 'B&W Scan'],
                    ['contrast', 'Crisp Gray'],
                    ['original', 'Original'],
                  ] as const
                ).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() => setFilterMode(modeKey)}
                    className={`min-h-[38px] px-3 rounded-full text-xs font-bold transition-colors ${
                      filterMode === modeKey
                        ? 'bg-[var(--mh-primary)] text-white'
                        : 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))
                  }
                  className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Rotate</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleAutoFit()}
                  className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Auto-fit</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowTrimControls((v) => !v)}
                  className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Trim edges</span>
                </button>
              </div>
            </div>

            {/* Optional fine-tune crop margins */}
            {showTrimControls && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-[14px] bg-[var(--mh-bg)]/70 p-3 border border-[var(--mh-line)]">
                {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                  <label key={edge} className="space-y-1 text-xs font-bold text-[var(--mh-text)]">
                    <span className="flex justify-between capitalize">
                      <span>{edge} trim</span>
                      <span className="num text-[var(--mh-muted)]">{crop[edge]}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={crop[edge]}
                      onChange={(e) =>
                        setCrop((prev) => ({ ...prev, [edge]: Number(e.target.value) }))
                      }
                      className="w-full accent-[#0029b7]"
                    />
                  </label>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
              <button
                type="button"
                onClick={() => setRawImageUrl(null)}
                className="btn-tonal !min-h-[44px] !px-4 text-xs !text-[var(--mh-be)]"
              >
                Discard photo
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAddAnotherPage()}
                  className="btn-tonal !min-h-[44px] !px-4 text-xs inline-flex items-center gap-1.5"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Keep page &amp; scan next</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleFinalSubmit()}
                  className="btn-primary !min-h-[44px] !px-5 text-xs inline-flex items-center gap-1.5"
                >
                  <UploadCloud className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? 'Uploading...' : 'Upload & submit'}</span>
                </button>
              </div>
            </div>
          </GlassCard>
        )}

        {/* Queued Scanned Pages */}
        {pages.length > 0 && (
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Ready pages ({pages.length} / {MAX_PAGES})
              </h4>
              {!rawImageUrl && pages.length < MAX_PAGES && (
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add page</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {pages.map((pageUrl, idx) => (
                <div
                  key={`${idx}_${pageUrl.slice(0, 24)}`}
                  className="rounded-[14px] border border-[var(--mh-line)] bg-white overflow-hidden flex flex-col"
                >
                  <img
                    src={pageUrl}
                    alt={`Scanned page ${idx + 1}`}
                    className="w-full h-40 object-contain bg-slate-100"
                  />
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-1 bg-[var(--mh-surface-solid)] border-t border-[var(--mh-line)]">
                    <span className="text-[11px] font-extrabold text-[var(--mh-text)] num">
                      Page {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPages((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                      }
                      aria-label={`Remove page ${idx + 1}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[var(--mh-be)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        )}

        {/* Notes & Final Submit CTA */}
        <GlassCard padding="md" className="space-y-3">
          <label htmlFor="scan-notes" className="mh-label block">
            Additional notes or typed response (optional)
          </label>
          <textarea
            id="scan-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any note for your teacher about your handwritten pages..."
            className="w-full text-sm"
          />

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={submitting || (pages.length === 0 && !rawImageUrl)}
              onClick={() => void handleFinalSubmit()}
              className="btn-primary !min-h-[48px] !px-6 w-full sm:w-auto text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Uploading & submitting...'
                  : `Upload & submit (${pages.length + (rawImageUrl ? 1 : 0)} page${
                      pages.length + (rawImageUrl ? 1 : 0) === 1 ? '' : 's'
                    })`}
              </span>
            </button>
          </div>
        </GlassCard>
      </div>
    </M3FullScreenPage>
  );
}
