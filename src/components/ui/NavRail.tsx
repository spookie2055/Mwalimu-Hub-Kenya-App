import { NavLink } from 'react-router';
import { ProductLogo } from '../brand/ProductLogo';
import { SchoolBadge } from '../brand/SchoolBadge';
import type { NavItemConfig } from './BottomNav';
import { MaterialSymbol } from './MaterialSymbol';

interface NavRailProps {
  items: ReadonlyArray<NavItemConfig>;
  isItemActive: (item: NavItemConfig) => boolean;
  homePath: string;
  schoolName: string;
  schoolBadgeUrl?: string | null;
  schoolInitials: string;
}

/**
 * 88px wide friendly rounded white navigation rail for tablets and wide screens (>= 600px).
 * Keeps the official Mwalimu Hub platform logo at the bottom; Wafula the bird lives as the AI assistant.
 */
export function NavRail({
  items,
  isItemActive,
  homePath,
  schoolName,
  schoolBadgeUrl,
  schoolInitials,
}: NavRailProps) {
  return (
    <aside
      aria-label="Navigation rail"
      className="hidden min-[600px]:flex min-[600px]:flex-col min-[600px]:fixed min-[600px]:inset-y-0 min-[600px]:left-0 min-[600px]:w-[88px] bg-white/94 backdrop-blur-xl border-r border-[rgba(30,64,145,0.08)] shadow-[4px_0_24px_-12px_rgba(30,64,145,0.12)] rounded-r-[28px] z-30 pt-safe pb-safe print:hidden"
    >
      <div className="pt-4 pb-2 flex flex-col items-center">
        <NavLink
          to={homePath}
          aria-label={schoolName}
          className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-2xl mh-bounce-tap"
        >
          <SchoolBadge
            size={44}
            badge={schoolBadgeUrl}
            name={schoolName}
            initials={schoolInitials}
          />
        </NavLink>
      </div>

      <nav className="flex-1 flex flex-col items-center justify-center gap-2 px-1.5 overflow-y-auto">
        {items.map((item) => {
          const active = isItemActive(item);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="group w-full min-h-[56px] py-1 flex flex-col items-center justify-center gap-1 rounded-[18px] transition-all duration-200 mh-bounce-tap"
            >
              <span
                className={`h-[36px] w-[58px] rounded-[16px] flex items-center justify-center transition-all duration-200 ease-in-out ${
                  active
                    ? 'mh-nav-spring bg-[rgba(var(--mh-primary-rgb),0.13)] text-[var(--mh-primary)] shadow-[0_6px_16px_-8px_rgba(var(--mh-primary-rgb),0.38)]'
                    : 'text-[var(--mh-muted)] group-hover:bg-[#edf5ff] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                <MaterialSymbol name={item.icon} filled={active} size={23} />
              </span>
              <span
                className={`text-[11px] font-extrabold font-[var(--font-head)] leading-none truncate max-w-full px-1 transition-colors duration-200 ${
                  active ? 'text-[var(--mh-primary)]' : 'text-[var(--mh-muted)] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                {item.label}
              </span>
            </NavLink>
          );
        })}
      </nav>

      <div className="pb-4 pt-2 flex flex-col items-center gap-1.5">
        <ProductLogo
          variant="icon"
          className="!p-1.5 !rounded-[12px] shadow-xs"
          imgClassName="h-6 w-6 object-contain select-none"
        />
        <span className="text-[10px] font-extrabold font-[var(--font-head)] text-[var(--mh-muted)] text-center leading-tight px-1">
          Mwalimu Hub
        </span>
      </div>
    </aside>
  );
}
