import { Download, ImageOff, Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface WafulaVisualAsset {
  id: string;
  dataUrl: string;
  mimeType: string;
  aspectRatio?: string;
  altText: string;
  caption?: string;
  promptSummary?: string;
  originType: 'ai_generated' | 'retrieved_web';
  attribution: string;
  sourceUrl?: string;
  provider?: string;
  model?: string;
  createdAt?: string;
}

interface WafulaImageCardProps {
  image: WafulaVisualAsset;
  allowDownload?: boolean;
  onRetry?: () => void;
}

/**
 * Renders AI-generated or retrieved educational visuals directly inside
 * the Wafula conversation with clear origin attribution, zero-broken-image
 * fallback, save/download support, and an in-app fullscreen viewer.
 */
export function WafulaImageCard({
  image,
  allowDownload = true,
  onRetry,
}: WafulaImageCardProps) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [image.dataUrl]);

  useEffect(() => {
    if (!viewerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewerOpen(false);
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewerOpen]);

  const handleDownload = () => {
    try {
      const ext = image.mimeType.includes('jpeg') ? 'jpg' : image.mimeType.includes('webp') ? 'webp' : 'png';
      const safeName = (image.promptSummary || 'wafula-visual')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 42);
      const link = document.createElement('a');
      link.href = image.dataUrl;
      link.download = `${safeName || 'wafula-visual'}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      /* ignore download error in restricted frames */
    }
  };

  if (loadFailed || !image.dataUrl) {
    return (
      <div className="my-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-slate-200/80 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-500">
            <ImageOff className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
              Visual could not be displayed
            </p>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
              {image.altText}
            </p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <figure className="my-3 max-w-[520px] overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="relative bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            aria-label={`Enlarge visual: ${image.altText}`}
            className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mh-primary)]"
          >
            <img
              src={image.dataUrl}
              alt={image.altText}
              referrerPolicy="no-referrer"
              onError={() => setLoadFailed(true)}
              className="w-full max-h-[380px] object-contain bg-white dark:bg-slate-950 cursor-zoom-in"
            />
          </button>
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-slate-800 dark:text-slate-100 truncate">
              {image.caption || image.altText}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {image.originType === 'ai_generated' ? 'AI-generated visual' : 'Retrieved web image'}
              <span aria-hidden="true"> · </span>
              <span>{image.attribution}</span>
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewerOpen(true)}
              aria-label="Enlarge image"
              title="Open in-app viewer"
              className="h-9 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Enlarge</span>
            </button>
            {allowDownload && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label="Save image"
                title="Save image"
                className="h-9 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save</span>
              </button>
            )}
          </div>
        </figcaption>
      </figure>

      {viewerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={image.altText}
          onClick={() => {
            setViewerOpen(false);
            setZoomed(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 text-white pb-3 max-w-5xl w-full mx-auto"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{image.caption || image.altText}</p>
              <p className="text-xs text-slate-300">
                {image.originType === 'ai_generated' ? 'AI-generated educational visual' : 'Retrieved web image'}
                <span aria-hidden="true"> · </span>
                <span>{image.attribution}</span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
                className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {zoomed ? <ZoomOut className="h-4 w-4" aria-hidden="true" /> : <ZoomIn className="h-4 w-4" aria-hidden="true" />}
                <span>{zoomed ? 'Fit' : 'Zoom'}</span>
              </button>
              {allowDownload && (
                <button
                  type="button"
                  onClick={handleDownload}
                  aria-label="Save image"
                  className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Save</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setViewerOpen(false);
                  setZoomed(false);
                }}
                aria-label="Close image viewer"
                className="h-10 w-10 rounded-xl bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center transition-colors"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 overflow-auto flex items-center justify-center max-w-5xl w-full mx-auto rounded-2xl bg-slate-900/60 border border-white/10 p-2 sm:p-4"
          >
            <img
              src={image.dataUrl}
              alt={image.altText}
              referrerPolicy="no-referrer"
              className={`rounded-xl bg-white transition-transform duration-200 ${
                zoomed ? 'max-w-none w-[150%] cursor-zoom-out' : 'max-h-[75vh] max-w-full object-contain cursor-zoom-in'
              }`}
              onClick={() => setZoomed((z) => !z)}
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Clean loading state shown inline while Wafula generates an educational visual.
 */
export function WafulaImageLoadingCard({ prompt }: { prompt: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="my-3 max-w-[520px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 overflow-hidden"
    >
      <div className="h-48 sm:h-56 bg-gradient-to-br from-sky-50 via-slate-100 to-amber-50/60 dark:from-slate-800 dark:via-slate-900 dark:to-slate-800 flex flex-col items-center justify-center gap-2 px-4 text-center">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--mh-primary)] mh-loader-dot" />
          <span className="h-2 w-2 rounded-full bg-[var(--mh-primary)] mh-loader-dot mh-loader-dot-2" />
          <span className="h-2 w-2 rounded-full bg-[var(--mh-primary)] mh-loader-dot mh-loader-dot-3" />
        </div>
        <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
          Drawing your educational visual…
        </p>
        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 line-clamp-2 max-w-xs">
          {prompt}
        </p>
      </div>
    </div>
  );
}

/**
 * Honest graceful fallback when image generation is unavailable or quota is reached.
 */
export function WafulaImageNoticeCard({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="my-3 max-w-[520px] rounded-2xl border border-amber-200/90 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <ImageOff className="h-4 w-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-amber-950 dark:text-amber-100">
            Visual could not be generated right now
          </p>
          <p className="text-[12px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed mt-0.5">
            {message}
          </p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 text-[11.5px] font-medium text-amber-900 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}
