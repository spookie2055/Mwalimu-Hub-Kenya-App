import { Trash2, type LucideIcon } from 'lucide-react';
import { useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { useNavigate } from 'react-router';
import { MaterialSymbol } from './MaterialSymbol';
import { Pill, type PillTone } from './Pill';

interface ListRowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  leadingIcon?: LucideIcon;
  avatarText?: string;
  avatarPhoto?: string | null;
  leadingTone?: 'primary' | 'navy' | 'ee' | 'me' | 'ae' | 'be' | 'gold';
  trailing?: ReactNode;
  pill?: { label: string; tone?: PillTone };
  showChevron?: boolean;
  onClick?: () => void;
  to?: string;
  onDelete?: () => void;
  deleteLabel?: string;
  disabled?: boolean;
  className?: string;
}

const LEADING_TONE_CLASSES: Record<NonNullable<ListRowProps['leadingTone']>, string> = {
  primary: 'bg-gradient-to-b from-[var(--mh-primary-2)] to-[var(--mh-primary)] text-white',
  navy: 'bg-[#0d1b5e] text-white',
  ee: 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]',
  me: 'bg-[var(--mh-me-bg)] text-[var(--mh-me)]',
  ae: 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]',
  be: 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]',
  gold: 'bg-[#d9a21b]/20 text-[#855300] dark:text-[#fcd34d]',
};

const SWIPE_OPEN_WIDTH = 84;
const SWIPE_THRESHOLD = 44;

export function ListRow({
  title,
  subtitle,
  leading,
  leadingIcon: LeadingIcon,
  avatarText,
  avatarPhoto,
  leadingTone = 'primary',
  trailing,
  pill,
  showChevron = false,
  onClick,
  to,
  onDelete,
  deleteLabel = 'Delete',
  disabled = false,
  className = '',
}: ListRowProps) {
  const navigate = useNavigate();
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const startOffsetRef = useRef(0);
  const horizontalLockedRef = useRef<boolean | null>(null);

  const canSwipeDelete = Boolean(onDelete && !disabled);
  const interactive = Boolean((onClick || to) && !disabled);

  const handlePress = () => {
    if (offsetX < -10) {
      setOffsetX(0);
      return;
    }
    if (disabled) return;
    if (onClick) {
      onClick();
    } else if (to) {
      navigate(to);
    }
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!canSwipeDelete || e.touches.length !== 1) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    startOffsetRef.current = offsetX;
    horizontalLockedRef.current = null;
    setDragging(true);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!canSwipeDelete || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (horizontalLockedRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      horizontalLockedRef.current = Math.abs(dx) > Math.abs(dy);
    }
    if (!horizontalLockedRef.current) return;

    const next = Math.min(0, Math.max(-SWIPE_OPEN_WIDTH, startOffsetRef.current + dx));
    setOffsetX(next);
  };

  const handleTouchEnd = () => {
    if (!canSwipeDelete) return;
    setDragging(false);
    setOffsetX((prev) => (prev <= -SWIPE_THRESHOLD ? -SWIPE_OPEN_WIDTH : 0));
    horizontalLockedRef.current = null;
  };

  const leadingNode = (() => {
    if (leading) {
      return <div className="shrink-0">{leading}</div>;
    }
    if (avatarPhoto) {
      return (
        <img
          src={avatarPhoto}
          alt={typeof title === 'string' ? title : 'Avatar'}
          referrerPolicy="no-referrer"
          className="h-11 w-11 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
        />
      );
    }
    if (avatarText) {
      return (
        <span
          className={`h-11 w-11 rounded-full ${LEADING_TONE_CLASSES[leadingTone]} inline-flex items-center justify-center text-sm font-extrabold font-[var(--font-head)] shrink-0`}
        >
          {avatarText}
        </span>
      );
    }
    if (LeadingIcon) {
      return (
        <span
          className={`h-11 w-11 rounded-[14px] ${LEADING_TONE_CLASSES[leadingTone]} inline-flex items-center justify-center shrink-0`}
        >
          <LeadingIcon className="h-5 w-5" aria-hidden="true" />
        </span>
      );
    }
    return null;
  })();

  const trailingNode = (
    <div className="flex items-center gap-1.5 shrink-0 max-w-[46%]">
      {pill && (
        <Pill tone={pill.tone ?? 'neutral'} className="max-w-full truncate">
          {pill.label}
        </Pill>
      )}
      {trailing}
      {showChevron && (
        <MaterialSymbol
          name="chevron_right"
          size={20}
          className="text-[var(--mh-muted)] shrink-0"
        />
      )}
    </div>
  );

  const rowContent = (
    <>
      {leadingNode}
      <div className="flex-1 min-w-0">
        <p className="font-[var(--font-head)] text-[16px] leading-snug font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-2 break-words">
          {title}
        </p>
        {subtitle && (
          <p className="text-[13.5px] leading-snug font-semibold text-[var(--mh-muted)] line-clamp-2 break-words mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
      {(pill || trailing || showChevron) && trailingNode}
    </>
  );

  const rowClasses = `glass !rounded-[20px] min-h-[72px] w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${
    interactive ? 'active:scale-[0.985] transition-transform cursor-pointer' : ''
  } ${disabled ? 'opacity-60' : ''} ${className}`.trim();

  const cardElement = interactive ? (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={handlePress}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePress();
        }
      }}
      className={rowClasses}
    >
      {rowContent}
    </div>
  ) : (
    <div className={rowClasses}>{rowContent}</div>
  );

  if (!canSwipeDelete) {
    return cardElement;
  }

  const swipeVisible = offsetX < -2;

  return (
    <div className="relative overflow-hidden rounded-[20px]">
      <div
        aria-hidden={!swipeVisible}
        className={`absolute inset-y-0 right-0 flex items-center pr-1.5 transition-opacity duration-150 ${
          swipeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          tabIndex={swipeVisible ? 0 : -1}
          onClick={() => {
            setOffsetX(0);
            onDelete?.();
          }}
          aria-label={deleteLabel}
          className="min-h-[56px] w-[76px] rounded-[16px] bg-[#a82a22] text-white flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>{deleteLabel}</span>
        </button>
      </div>

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 200ms cubic-bezier(0.2, 0, 0, 1)',
        }}
        className="relative"
      >
        {cardElement}
      </div>
    </div>
  );
}

export function ListStack({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`flex flex-col gap-[10px] min-w-0 ${className}`.trim()}>{children}</div>;
}
