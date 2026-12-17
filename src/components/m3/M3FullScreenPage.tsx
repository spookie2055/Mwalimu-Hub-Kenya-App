import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { SaveButton } from '../ui/SaveButton';

interface M3FullScreenPageProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  onSave?: () => void;
  saveLabel?: string;
  saving?: boolean;
  saveDisabled?: boolean;
  rightAction?: ReactNode;
  children: ReactNode;
}

export function M3FullScreenPage({
  open,
  onClose,
  title,
  subtitle,
  onSave,
  saveLabel = 'Save',
  saving = false,
  saveDisabled = false,
  rightAction,
  children,
}: M3FullScreenPageProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] bg-[var(--mh-bg)] text-[var(--mh-text)] flex flex-col rise print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <header className="sticky top-0 z-10 pt-safe glass !rounded-none border-x-0 border-t-0 shrink-0">
        <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-2 max-w-4xl w-full mx-auto">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Back"
              className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-full text-[var(--mh-navy)] dark:text-[var(--mh-text)] active:opacity-70 shrink-0"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="font-[var(--font-head)] text-[18px] sm:text-[20px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate leading-tight">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 pr-1">
            {rightAction}
            {onSave && (
              <SaveButton
                saving={saving}
                idleLabel={saveLabel}
                savingLabel="Saving..."
                disabled={saveDisabled}
                onClick={onSave}
                className="!min-h-[44px] !px-4 !rounded-full !text-sm"
              />
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-3xl mx-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
}
