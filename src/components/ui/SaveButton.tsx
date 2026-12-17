import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function ButtonSpinner({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`h-4 w-4 animate-spin shrink-0 ${className}`.trim()}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeOpacity="0.3"
        strokeWidth="3"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface SaveButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  saving?: boolean;
  idleLabel?: string;
  savingLabel?: string;
  variant?: 'primary' | 'tonal' | 'danger';
  icon?: ReactNode;
}

export function SaveButton({
  saving = false,
  idleLabel = 'Save',
  savingLabel = 'Saving...',
  variant = 'primary',
  icon,
  disabled,
  className = '',
  type = 'button',
  ...rest
}: SaveButtonProps) {
  const baseClass =
    variant === 'tonal'
      ? 'btn-tonal'
      : variant === 'danger'
      ? 'min-h-[52px] px-5 rounded-[16px] bg-[#a82a22] text-white font-extrabold font-[var(--font-head)] text-sm inline-flex items-center justify-center gap-2 shadow-[var(--mh-shadow-sm)] active:scale-[0.97] transition-transform disabled:opacity-55'
      : 'btn-primary';

  return (
    <button
      type={type}
      disabled={disabled || saving}
      className={`${baseClass} ${className}`.trim()}
      {...rest}
    >
      {saving ? <ButtonSpinner /> : icon}
      <span>{saving ? savingLabel : idleLabel}</span>
    </button>
  );
}
