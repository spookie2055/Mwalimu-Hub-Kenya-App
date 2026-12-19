import { useEffect, useRef, type ReactNode } from 'react';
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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';

    const rafId = window.requestAnimationFrame(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      const activeInside = panelRef.current?.contains(document.activeElement);
      if (!activeInside) {
        panelRef.current?.focus({ preventScroll: true });
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocused && document.contains(prevFocused)) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close dialog"
        className="m3-backdrop-enter absolute inset-0 bg-slate-950/60 backdrop-blur-md"
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        className={`m3-dialog-enter relative w-full ${maxWidthClass} max-h-[88dvh] flex flex-col rounded-[28px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] overflow-hidden shadow-2xl outline-none`}
      >
        {(title || subtitle) && (
          <div className="sticky top-0 z-10 px-4 py-3 flex items-start justify-between gap-3 border-b border-[var(--mh-line)] bg-[var(--mh-surface-solid)] shrink-0">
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
              className="min-h-[42px] min-w-[42px] -mr-1.5 -my-1 inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] hover:bg-black/5 active:opacity-70 shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div ref={bodyRef} className="flex-1 overflow-y-auto overscroll-contain p-4">
          {children}
        </div>

        {footer && (
          <div className="sticky bottom-0 z-10 px-4 py-3 border-t border-[var(--mh-line)] bg-[var(--mh-surface-solid)] shrink-0 pb-safe">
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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';

    const rafId = window.requestAnimationFrame(() => {
      const activeInside = panelRef.current?.contains(document.activeElement);
      if (!activeInside) {
        panelRef.current?.focus({ preventScroll: true });
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocused && document.contains(prevFocused)) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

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

      <div
        ref={panelRef}
        tabIndex={-1}
        className="m3-dialog-enter relative w-full max-w-sm rounded-[26px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] outline-none"
      >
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
