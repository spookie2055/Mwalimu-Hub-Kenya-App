import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { SaveButton } from '../ui/SaveButton';

interface M3BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
}

export function M3BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidthClass = 'min-[600px]:max-w-xl',
}: M3BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end min-[600px]:items-center justify-center print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Sheet dialog'}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close sheet"
        className="m3-backdrop-enter absolute inset-0 bg-slate-950/55 backdrop-blur-md"
      />

      <div
        className={`m3-sheet-enter glass relative w-full ${maxWidthClass} max-h-[90dvh] flex flex-col !rounded-t-[28px] !rounded-b-none min-[600px]:!rounded-[28px] overflow-hidden pb-safe shadow-2xl`}
      >
        {/* Drag handle (40x4) */}
        <div className="pt-3 pb-1 flex justify-center shrink-0">
          <div className="h-[4px] w-[40px] rounded-full bg-[var(--mh-muted)]/35" aria-hidden="true" />
        </div>

        {(title || subtitle) && (
          <div className="px-4 pb-3 pt-1 flex items-start justify-between gap-3 border-b border-[var(--mh-line)] shrink-0">
            <div className="min-w-0 flex-1 pt-0.5">
              {title && (
                <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug break-words">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5 break-words">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] -mr-2 -my-1 inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] active:opacity-70 shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">{children}</div>

        {footer && (
          <div className="px-4 py-3 border-t border-[var(--mh-line)] bg-[var(--mh-bg)]/60 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

interface M3ConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
}

/**
 * Centered viewport-bound confirmation prompt with immediate backdrop blur,
 * spring animation, and always-visible sticky action buttons (zero scrolling required).
 */
export function M3ConfirmSheet({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
}: M3ConfirmSheetProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, busy, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 print:hidden"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="m3-confirm-title"
      aria-describedby="m3-confirm-desc"
    >
      <button
        type="button"
        onClick={() => {
          if (!busy) onClose();
        }}
        aria-label="Dismiss prompt"
        className="m3-backdrop-enter absolute inset-0 bg-slate-950/60 backdrop-blur-md"
      />

      <div className="m3-dialog-enter relative w-full max-w-sm rounded-[26px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 shrink-0">
          <h2
            id="m3-confirm-title"
            className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug break-words"
          >
            {title}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close prompt"
            className="min-h-[40px] min-w-[40px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] hover:bg-black/5 shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 pb-4 overflow-y-auto">
          <p
            id="m3-confirm-desc"
            className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed break-words"
          >
            {description}
          </p>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--mh-line)] bg-[var(--mh-bg)]/55 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn-tonal !min-h-[44px] !px-4 text-xs sm:text-sm"
          >
            {cancelLabel}
          </button>
          <SaveButton
            saving={busy}
            idleLabel={confirmLabel}
            savingLabel="Working..."
            variant={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
            className="!min-h-[44px] !px-4 text-xs sm:text-sm"
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
