import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ExternalLink, FileText, Loader2 } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { dataUrlToUint8Array } from '../../lib/libraryHelpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  pdfDataUrl?: string | null;
  externalPdfUrl?: string | null;
  page: number;
  maxUnlockedPage?: number;
  zoom: number;
  blurred?: boolean;
  topOverlay?: ReactNode;
  scrollTriggerKey?: number;
  onTotalPagesDetected?: (numPages: number) => void;
  onVisiblePageChange?: (page: number) => void;
  onScrollTopChange?: (scrollTop: number) => void;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  containerWidth: number;
  zoom: number;
  isNearViewport: boolean;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  zoom,
  isNearViewport,
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [rendering, setRendering] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [boxSize, setBoxSize] = useState<{ width: number; height: number }>(() => {
    const w = Math.max(240, containerWidth - (containerWidth >= 640 ? 40 : 16));
    return { width: Math.floor(w * zoom), height: Math.floor(w * zoom * 1.414) };
  });

  useEffect(() => {
    let cancelled = false;
    let sizeKnown = false;

    const measureAndRender = async () => {
      try {
        const pdfPage = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const horizontalPadding = containerWidth >= 640 ? 40 : 16;
        const targetCssWidth = Math.max(240, containerWidth - horizontalPadding);
        const fitScale = targetCssWidth / baseViewport.width;
        const effectiveScale = Math.max(0.45, fitScale * zoom);

        const cssViewport = pdfPage.getViewport({ scale: effectiveScale });
        const cssW = Math.max(1, Math.floor(cssViewport.width));
        const cssH = Math.max(1, Math.floor(cssViewport.height));
        sizeKnown = true;
        setBoxSize({ width: cssW, height: cssH });

        if (!isNearViewport) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        setRendering(true);
        setPageError(false);

        const dpr = Math.min(window.devicePixelRatio || 1, 2.2);
        const renderViewport = pdfPage.getViewport({ scale: effectiveScale * dpr });

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const task = pdfPage.render({
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          renderTaskRef.current = null;
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (!cancelled && name !== 'RenderingCancelledException') {
          setPageError(true);
        }
      } finally {
        if (!cancelled && sizeKnown) {
          setRendering(false);
        }
      }
    };

    void measureAndRender();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, containerWidth, zoom, isNearViewport]);

  return (
    <div
      data-pdf-page={pageNumber}
      style={{ width: `${boxSize.width}px`, height: `${boxSize.height}px` }}
      className="relative shrink-0 rounded-[12px] overflow-hidden shadow-[0_14px_34px_-14px_rgba(13,27,94,0.28)] border border-[var(--mh-line)] bg-white"
    >
      {isNearViewport ? (
        <canvas ref={canvasRef} className="block max-w-none" />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-white text-xs font-bold text-[var(--mh-muted)] num">
          Page {pageNumber}
        </div>
      )}

      {rendering && (
        <div className="absolute inset-0 bg-white/55 flex items-center justify-center pointer-events-none">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--mh-primary)]" aria-hidden="true" />
        </div>
      )}

      {pageError && (
        <div className="absolute inset-0 bg-white flex flex-col items-center justify-center p-4 text-center">
          <p className="text-xs font-bold text-[var(--mh-be)]">
            Could not render page {pageNumber}
          </p>
        </div>
      )}

      <span className="pointer-events-none absolute bottom-2 right-2.5 rounded-full bg-black/55 text-white px-2 py-0.5 text-[10px] font-extrabold num">
        {pageNumber}
      </span>
    </div>
  );
}

export function PdfCanvasViewer({
  pdfDataUrl,
  externalPdfUrl,
  page,
  maxUnlockedPage,
  zoom,
  blurred = false,
  topOverlay,
  scrollTriggerKey = 0,
  onTotalPagesDetected,
  onVisiblePageChange,
  onScrollTopChange,
}: PdfCanvasViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const onTotalPagesRef = useRef(onTotalPagesDetected);
  onTotalPagesRef.current = onTotalPagesDetected;
  const onVisiblePageRef = useRef(onVisiblePageChange);
  onVisiblePageRef.current = onVisiblePageChange;
  const onScrollTopRef = useRef(onScrollTopChange);
  onScrollTopRef.current = onScrollTopChange;

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(360);
  const [visibleCenterPage, setVisibleCenterPage] = useState<number>(page);
  const isProgrammaticScrollRef = useRef(false);

  // Measure scroll viewport width cleanly
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };

    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateWidth());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Load PDF document from data URL bytes or external URL
  useEffect(() => {
    let cancelled = false;
    let activeDoc: PDFDocumentProxy | null = null;

    setLoadingDoc(true);
    setLoadError(null);
    setPdfDoc(null);

    const load = async () => {
      try {
        let task: pdfjsLib.PDFDocumentLoadingTask;
        if (pdfDataUrl) {
          const bytes = dataUrlToUint8Array(pdfDataUrl);
          if (!bytes) {
            throw new Error('Could not decode attached PDF file.');
          }
          task = pdfjsLib.getDocument({ data: bytes });
        } else if (externalPdfUrl) {
          task = pdfjsLib.getDocument({ url: externalPdfUrl });
        } else {
          throw new Error('No PDF source provided.');
        }

        const loaded = await task.promise;
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        activeDoc = loaded;
        setPdfDoc(loaded);
        onTotalPagesRef.current?.(loaded.numPages);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Could not open this PDF in-app.';
          setLoadError(msg);
        }
      } finally {
        if (!cancelled) {
          setLoadingDoc(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (activeDoc) {
        void activeDoc.destroy();
      }
    };
  }, [pdfDataUrl, externalPdfUrl]);

  const unlockedLimit = useMemo(() => {
    if (!pdfDoc) return 1;
    const cap = maxUnlockedPage ?? pdfDoc.numPages;
    return Math.max(1, Math.min(pdfDoc.numPages, cap));
  }, [pdfDoc, maxUnlockedPage]);

  const unlockedPageNumbers = useMemo(
    () => Array.from({ length: unlockedLimit }, (_, i) => i + 1),
    [unlockedLimit]
  );

  // Scroll cleanly to target page when triggered by Prev / Next / Checkpoint jump
  useEffect(() => {
    if (!pdfDoc || scrollTriggerKey === 0) return;
    const container = scrollRef.current;
    if (!container) return;
    const targetEl = container.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
    if (!targetEl) return;

    isProgrammaticScrollRef.current = true;
    setVisibleCenterPage(page);
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
    const timer = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 450);
    return () => window.clearTimeout(timer);
  }, [pdfDoc, page, scrollTriggerKey]);

  // Report scrollTop for fading Title Tile & update current page on vertical scroll
  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;

    onScrollTopRef.current?.(container.scrollTop);

    if (isProgrammaticScrollRef.current) return;

    const containerRect = container.getBoundingClientRect();
    const centerY = containerRect.top + containerRect.height * 0.4;
    const pageEls = container.querySelectorAll<HTMLElement>('[data-pdf-page]');
    let bestPage = visibleCenterPage;
    let bestDist = Number.POSITIVE_INFINITY;

    pageEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const pageCenter = rect.top + rect.height / 2;
      const dist = Math.abs(pageCenter - centerY);
      if (dist < bestDist) {
        bestDist = dist;
        const pNum = Number(el.dataset.pdfPage);
        if (Number.isFinite(pNum) && pNum > 0) {
          bestPage = pNum;
        }
      }
    });

    if (bestPage !== visibleCenterPage) {
      setVisibleCenterPage(bestPage);
      onVisiblePageRef.current?.(bestPage);
    }
  }, [visibleCenterPage]);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      style={{
        touchAction: 'pan-x pan-y pinch-zoom',
        WebkitOverflowScrolling: 'touch',
      }}
      className={`flex-1 min-h-0 w-full overflow-auto overscroll-contain bg-[var(--mh-bg-2)] dark:bg-[#0b1224] transition-opacity ${
        blurred ? 'blur-md pointer-events-none select-none opacity-40' : ''
      }`}
    >
      {/* Optional scrollable/fading Title Tile inside PDF stage */}
      {topOverlay}

      {loadingDoc ? (
        <div className="min-h-[70dvh] w-full flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[20px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-sm p-8 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[var(--mh-primary)]" aria-hidden="true" />
            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
              Opening PDF document...
            </p>
            <p className="text-xs text-[var(--mh-muted)]">
              Rendering pages directly in Mwalimu Hub
            </p>
          </div>
        </div>
      ) : loadError ? (
        <div className="min-h-[70dvh] w-full flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[20px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-sm p-6 flex flex-col items-center text-center gap-3">
            <span className="h-12 w-12 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center">
              <FileText className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {loadError}
            </p>
            {externalPdfUrl && (
              <a
                href={externalPdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary !min-h-[46px] !px-4 !text-xs inline-flex items-center gap-1.5"
              >
                <span>Open PDF link</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      ) : pdfDoc ? (
        /* Inner wrapper with min-w-full w-fit prevents left clipping when zoomed while enabling full H+V scrolling together */
        <div className="min-w-full w-fit mx-auto flex flex-col items-center gap-3 sm:gap-5 px-2 sm:px-5 pt-2 pb-24">
          {unlockedPageNumbers.map((pageNum) => {
            const isNear = Math.abs(pageNum - visibleCenterPage) <= 2;
            return (
              <PdfPageCanvas
                key={`pdf-page-${pageNum}`}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                containerWidth={containerWidth}
                zoom={zoom}
                isNearViewport={isNear}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
