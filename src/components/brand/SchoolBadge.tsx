import { useEffect, useState } from 'react';
import { getSchoolInitials } from '../../lib/brand';

interface SchoolBadgeProps {
  badge?: string | null;
  name?: string;
  initials?: string;
  size?: number;
  className?: string;
}

/**
 * Renders the tenant school's own badge in a round frame, or a neat initials
 * circle when no school badge is configured. Never displays the Mwalimu Hub logo.
 */
export function SchoolBadge({
  badge,
  name = 'School',
  initials,
  size = 40,
  className = '',
}: SchoolBadgeProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [badge]);

  const resolvedInitials = initials?.trim() || getSchoolInitials(name);
  const fontSize = Math.max(10, Math.round(size * 0.36));

  if (badge && !failed) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center rounded-full bg-white border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] overflow-hidden shrink-0 ${className}`.trim()}
      >
        <img
          src={badge}
          alt={name ? `${name} badge` : 'School badge'}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain p-0.5 bg-white"
        />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={name ? `${name} initials` : 'School initials'}
      style={{ width: size, height: size, fontSize }}
      className={`inline-flex items-center justify-center rounded-full bg-[#0d1b5e] text-white border-2 border-[#d9a21b] font-[var(--font-head)] font-extrabold tracking-tight shrink-0 select-none ${className}`.trim()}
    >
      {resolvedInitials}
    </span>
  );
}
