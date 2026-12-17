import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { CheckCircle2, Eraser, PenTool, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { resizeImageUnderLimit } from '../../lib/imageResize';
import { formatGradeLabel } from '../../lib/teachHelpers';
import { GlassCard, Pill, SaveButton } from '../ui';

// [7] SIGNATORIES AND APPROVALS: Teacher/DOS/Admin draws or uploads their signature once; saved & reused automatically.
export function SignatoryPadSection({ compact = false }: { compact?: boolean }) {
  const { profile } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: sigDocs, refetch } = useDocs('signatories');
  const { docs: schoolDocs } = useDocs('school');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);

  const [savedUrl, setSavedUrl] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const existingDoc = useMemo(() => {
    if (!profile) return null;
    return sigDocs.find((d) => d.path === `signatories/sig_${profile.id}`) ?? null;
  }, [sigDocs, profile]);

  const roleTitle = useMemo(() => {
    if (!profile) return 'Staff';
    if (profile.role === 'admin') return 'Head Teacher';
    const settingsBody = schoolDocs.find((d) => d.path === 'school/settings')?.body ?? {};
    const dosIds = Array.isArray(settingsBody.dosIds)
      ? settingsBody.dosIds.map(String)
      : settingsBody.dos
      ? [String(settingsBody.dos)]
      : [];
    if (dosIds.includes(profile.id) || String(profile.trole ?? '').toLowerCase() === 'dos') {
      return 'Director of Studies (DOS)';
    }
    if (profile.trole === 'class' && profile.cgrade) {
      return `Class Teacher · ${formatGradeLabel(profile.cgrade)}`;
    }
    return 'Facilitator';
  }, [profile, schoolDocs]);

  useEffect(() => {
    const url = typeof existingDoc?.body?.dataUrl === 'string' ? existingDoc.body.dataUrl : '';
    setSavedUrl(url);
    if (!url && !compact) {
      setEditorOpen(false);
    }
  }, [existingDoc, compact]);

  if (!profile || profile.role === 'student') return null;

  const getCtxPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    hasStrokeRef.current = true;
    const pt = getCtxPoint(e);
    ctx.strokeStyle = '#0d1b5e';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCtxPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && hasStrokeRef.current) {
      setPreviewUrl(canvas.toDataURL('image/png'));
    }
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasStrokeRef.current = false;
    setPreviewUrl('');
  };

  const handleUploadFile = async (file: File | null) => {
    if (!file) return;
    try {
      const resized = await resizeImageUnderLimit(file, 360, 80 * 1024);
      setPreviewUrl(resized);
      hasStrokeRef.current = true;
    } catch (err) {
      showError(err);
    }
  };

  const handleSaveSignature = async () => {
    const toSave = previewUrl || savedUrl;
    if (!toSave) {
      showError('Draw or upload a signature first.');
      return;
    }
    setSaving(true);
    try {
      await saveDoc(`signatories/sig_${profile.id}`, {
        userId: profile.id,
        name: profile.name || profile.username,
        roleLabel: roleTitle,
        dataUrl: toSave,
        updatedAt: Date.now(),
      });
      setSavedUrl(toSave);
      setPreviewUrl('');
      setEditorOpen(false);
      showSuccess('Signatory signature saved securely and ready for automatic stamping.');
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <PenTool className="h-4 w-4 text-[var(--mh-primary)] shrink-0 mt-1" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
              Digital signatory
            </h3>
            <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed break-words">
              Draw or upload your signature once — stamped automatically on approvals.
            </p>
          </div>
        </div>
        <Pill tone={savedUrl ? 'ee' : 'ae'} className="self-start shrink-0">
          {savedUrl ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Saved</span>
            </>
          ) : (
            <span>Not set</span>
          )}
        </Pill>
      </div>

      {/* Saved Signature Stamp Preview */}
      {savedUrl && !editorOpen && (
        <div className="rounded-[16px] border border-[var(--mh-line)] bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <img
              src={savedUrl}
              alt={`${profile.name || profile.username} signature`}
              className="h-14 w-auto max-w-full sm:max-w-[220px] object-contain"
            />
            <p className="text-[11px] font-bold text-slate-700 break-words">
              {profile.name || profile.username} · {roleTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditorOpen(true)}
            className="btn-tonal !min-h-[44px] !px-4 text-xs w-full sm:w-auto shrink-0"
          >
            Update signature
          </button>
        </div>
      )}

      {!savedUrl && !editorOpen && (
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          className="btn-primary !min-h-[46px] !px-4 text-xs inline-flex items-center gap-1.5 w-full sm:w-auto"
        >
          <PenTool className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Draw or upload signature</span>
        </button>
      )}

      {/* Collapsed Editor Canvas / Uploader */}
      {editorOpen && (
        <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5">
          <p className="mh-label">Sign inside the box below</p>
          <div className="rounded-[14px] border border-dashed border-[var(--mh-primary)]/40 bg-white overflow-hidden">
            <canvas
              ref={canvasRef}
              width={480}
              height={160}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-36 touch-none cursor-crosshair block"
            />
          </div>

          {previewUrl && (
            <div className="rounded-[12px] bg-white border border-[var(--mh-line)] p-2 flex items-center gap-3">
              <img src={previewUrl} alt="New signature preview" className="h-10 w-auto object-contain" />
              <span className="text-[11px] font-bold text-[var(--mh-ee)]">Ready to save</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleClearCanvas}
                className="btn-tonal !min-h-[44px] !px-3 text-xs inline-flex items-center gap-1.5"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>

              <label className="btn-tonal !min-h-[44px] !px-3 text-xs cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Upload PNG/WebP</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    void handleUploadFile(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl('');
                  setEditorOpen(false);
                }}
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
              >
                Cancel
              </button>
              <SaveButton
                type="button"
                saving={saving}
                onClick={() => void handleSaveSignature()}
                idleLabel="Save signature"
                savingLabel="Saving..."
                className="!min-h-[44px] !px-4 text-xs"
              />
            </div>
          </div>
        </div>
      )}
    </GlassCard>
  );
}
