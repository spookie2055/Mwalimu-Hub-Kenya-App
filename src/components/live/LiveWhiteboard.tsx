import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Eraser, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import type { StrokePoint, WhiteboardStroke } from '../../lib/liveClassHelpers';
import { GlassCard } from '../ui';

const PALETTE = [
  { color: '#0f172a', label: 'Black' },
  { color: '#2563eb', label: 'Blue' },
  { color: '#dc2626', label: 'Red' },
  { color: '#059669', label: 'Green' },
  { color: '#d97706', label: 'Amber' },
  { color: '#7c3aed', label: 'Purple' },
  { color: '#0d9488', label: 'Teal' },
] as const;

const BRUSH_SIZES = [
  { size: 3, label: 'Fine' },
  { size: 6, label: 'Medium' },
  { size: 11, label: 'Bold' },
] as const;

interface LiveWhiteboardProps {
  strokes: WhiteboardStroke[];
  readOnly?: boolean;
  onSaveStrokes?: (strokes: WhiteboardStroke[]) => Promise<void> | void;
  onManualRefresh?: () => void;
  refreshing?: boolean;
  lastSyncedAt?: number | null;
}

function drawStrokeOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: WhiteboardStroke,
  width: number,
  height: number
) {
  if (stroke.points.length === 0) return;

  // Support both normalized 0..1 coordinates and legacy pixel coordinates
  const toCanvasPoint = (pt: StrokePoint): { x: number; y: number } => {
    const isNormalized = pt.x <= 1.2 && pt.y <= 1.2 && pt.x >= -0.2 && pt.y >= -0.2;
    if (isNormalized) {
      return { x: pt.x * width, y: pt.y * height };
    }
    return {
      x: (pt.x / 1200) * width,
      y: (pt.y / 675) * height,
    };
  };

  const scaleFactor = Math.max(0.6, width / 960);
  const effectiveWidth = (stroke.eraser ? Math.max(20, stroke.width * 3) : stroke.width) * scaleFactor;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = effectiveWidth;
  ctx.strokeStyle = stroke.eraser ? '#ffffff' : stroke.color;
  ctx.fillStyle = stroke.eraser ? '#ffffff' : stroke.color;

  const first = toCanvasPoint(stroke.points[0]);
  if (stroke.points.length === 1) {
    ctx.beginPath();
    ctx.arc(first.x, first.y, effectiveWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(first.x, first.y);

  for (let i = 1; i < stroke.points.length - 1; i += 1) {
    const p1 = toCanvasPoint(stroke.points[i]);
    const p2 = toCanvasPoint(stroke.points[i + 1]);
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
  }

  const last = toCanvasPoint(stroke.points[stroke.points.length - 1]);
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export function LiveWhiteboard({
  strokes: externalStrokes,
  readOnly = false,
  onSaveStrokes,
  onManualRefresh,
  refreshing = false,
  lastSyncedAt = null,
}: LiveWhiteboardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [localStrokes, setLocalStrokes] = useState<WhiteboardStroke[]>(externalStrokes);
  const [selectedColor, setSelectedColor] = useState<string>(PALETTE[0].color);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1].size);
  const [eraserActive, setEraserActive] = useState<boolean>(false);
  const [savingStrokes, setSavingStrokes] = useState<boolean>(false);
  const [savedLabel, setSavedLabel] = useState<string>('Autosaves every 2s');

  const strokesRef = useRef<WhiteboardStroke[]>(externalStrokes);
  const activeStrokeRef = useRef<WhiteboardStroke | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const dirtyRef = useRef<boolean>(false);
  const savingInFlightRef = useRef<boolean>(false);
  const onSaveRef = useRef(onSaveStrokes);

  useEffect(() => {
    onSaveRef.current = onSaveStrokes;
  }, [onSaveStrokes]);

  // Sync external strokes when read-only OR when teacher has no unsaved local strokes
  useEffect(() => {
    if (readOnly || (!dirtyRef.current && !isDrawingRef.current)) {
      strokesRef.current = externalStrokes;
      setLocalStrokes(externalStrokes);
    }
  }, [externalStrokes, readOnly]);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.width, rect.height);

    for (const s of strokesRef.current) {
      drawStrokeOnContext(ctx, s, rect.width, rect.height);
    }
    if (activeStrokeRef.current) {
      drawStrokeOnContext(ctx, activeStrokeRef.current, rect.width, rect.height);
    }
  }, []);

  useEffect(() => {
    redrawCanvas();
  }, [localStrokes, redrawCanvas]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      redrawCanvas();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [redrawCanvas]);

  const flushStrokes = useCallback(async () => {
    if (readOnly || !dirtyRef.current || savingInFlightRef.current || !onSaveRef.current) {
      return;
    }
    savingInFlightRef.current = true;
    setSavingStrokes(true);
    const snapshot = strokesRef.current;
    dirtyRef.current = false;

    try {
      await onSaveRef.current(snapshot);
      const timeText = new Date().toLocaleTimeString('en-KE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setSavedLabel(`Saved ${timeText}`);
    } catch {
      dirtyRef.current = true;
      setSavedLabel('Retry pending...');
    } finally {
      savingInFlightRef.current = false;
      setSavingStrokes(false);
    }
  }, [readOnly]);

  // Save teacher strokes every 2 seconds while dirty
  useEffect(() => {
    if (readOnly) return;
    const timer = window.setInterval(() => {
      void flushStrokes();
    }, 2000);
    return () => {
      window.clearInterval(timer);
      if (dirtyRef.current && onSaveRef.current) {
        void onSaveRef.current(strokesRef.current);
      }
    };
  }, [readOnly, flushStrokes]);

  const getNormalizedPoint = (e: ReactPointerEvent<HTMLCanvasElement>): StrokePoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return {
      x: Math.round(x * 10000) / 10000,
      y: Math.round(y * 10000) / 10000,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    activeStrokeRef.current = {
      id: `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      points: [pt],
      color: eraserActive ? '#ffffff' : selectedColor,
      width: brushSize,
      eraser: eraserActive,
    };
    redrawCanvas();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (readOnly || !isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (last) {
      const dx = pt.x - last.x;
      const dy = pt.y - last.y;
      if (dx * dx + dy * dy < 0.000004) return;
    }

    pts.push(pt);
    redrawCanvas();
  };

  const commitActiveStroke = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    isDrawingRef.current = false;

    const next = [...strokesRef.current, finished];
    strokesRef.current = next;
    dirtyRef.current = true;
    setLocalStrokes(next);
  };

  const handleUndo = () => {
    if (readOnly || strokesRef.current.length === 0) return;
    const next = strokesRef.current.slice(0, -1);
    strokesRef.current = next;
    dirtyRef.current = true;
    setLocalStrokes(next);
  };

  const handleClear = () => {
    if (readOnly) return;
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    strokesRef.current = [];
    dirtyRef.current = true;
    setLocalStrokes([]);
    void flushStrokes();
  };

  const lastSyncedLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('en-KE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      {!readOnly ? (
        <GlassCard padding="none" className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Colour Palette */}
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Ink colour palette">
              {PALETTE.map((item) => {
                const isSelected = !eraserActive && selectedColor === item.color;
                return (
                  <button
                    key={item.color}
                    type="button"
                    aria-label={`Select ${item.label}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedColor(item.color);
                      setEraserActive(false);
                    }}
                    className="min-h-[48px] min-w-[48px] rounded-full inline-flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <span
                      className={`h-8 w-8 rounded-full border-2 block ${
                        isSelected
                          ? 'scale-110 border-[var(--mh-navy)] dark:border-white ring-2 ring-[var(--mh-primary)]/50'
                          : 'border-white dark:border-slate-800'
                      }`}
                      style={{ backgroundColor: item.color }}
                    />
                  </button>
                );
              })}
            </div>

            <span className="h-6 w-px bg-[var(--mh-line)] mx-0.5 hidden sm:inline-block" />

            {/* Brush thickness */}
            <div className="inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1 p-1 rounded-[16px] bg-[var(--mh-bg)]/70 border border-[var(--mh-line)]">
              {BRUSH_SIZES.map((b) => (
                <button
                  key={b.size}
                  type="button"
                  onClick={() => {
                    setBrushSize(b.size);
                    setEraserActive(false);
                  }}
                  className={`min-h-[44px] px-3 rounded-[12px] text-xs font-bold transition-colors shrink-0 ${
                    !eraserActive && brushSize === b.size
                      ? 'btn-primary !min-h-[44px] !px-3 !rounded-[12px] !text-xs'
                      : 'text-[var(--mh-muted)]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {/* Eraser */}
            <button
              type="button"
              aria-pressed={eraserActive}
              onClick={() => setEraserActive((v) => !v)}
              className={`min-h-[48px] px-3.5 rounded-[14px] border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                eraserActive
                  ? 'border-[rgba(133,83,0,.35)] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
                  : 'btn-tonal !min-h-[48px] !px-3.5 !text-xs'
              }`}
            >
              <Eraser className="h-4 w-4" aria-hidden="true" />
              <span>Eraser</span>
            </button>

            {/* Undo */}
            <button
              type="button"
              disabled={localStrokes.length === 0}
              onClick={handleUndo}
              className="btn-tonal !min-h-[48px] !px-3.5 !text-xs disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              <span>Undo</span>
            </button>

            {/* Clear */}
            <button
              type="button"
              disabled={localStrokes.length === 0}
              onClick={handleClear}
              className="min-h-[48px] px-3.5 rounded-[14px] border border-[rgba(168,42,34,.24)] bg-[var(--mh-be-bg)] text-xs font-bold text-[var(--mh-be)] disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
            <span className="num">{savingStrokes ? 'Saving strokes...' : savedLabel}</span>
          </div>
        </GlassCard>
      ) : (
        <GlassCard padding="none" className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-muted)]">
          <span>
            Read-only whiteboard · refreshes automatically every 3 seconds
            {lastSyncedLabel ? ` (Updated ${lastSyncedLabel})` : ''}
          </span>
          {onManualRefresh && (
            <button
              type="button"
              onClick={onManualRefresh}
              disabled={refreshing}
              className="btn-tonal !min-h-[44px] !px-3.5 !text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          )}
        </GlassCard>
      )}

      {/* Whiteboard Canvas Stage */}
      <div
        ref={containerRef}
        className="w-full rounded-[22px] border border-[var(--mh-line)] bg-white overflow-hidden"
        style={{ boxShadow: 'var(--mh-shadow-sm)' }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={commitActiveStroke}
          onPointerCancel={commitActiveStroke}
          aria-label={readOnly ? 'Read-only live whiteboard' : 'Interactive lesson whiteboard'}
          className={`block w-full aspect-[16/9] touch-none select-none ${
            readOnly
              ? 'cursor-default'
              : eraserActive
              ? 'cursor-cell'
              : 'cursor-crosshair'
          }`}
        />
      </div>
    </div>
  );
}
