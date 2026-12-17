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
 * 88px wide left glass navigation rail for tablets and wide screens (>= 600px).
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
      className="hidden min-[600px]:flex min-[600px]:flex-col min-[600px]:fixed min-[600px]:inset-y-0 min-[600px]:left-0 min-[600px]:w-[88px] glass !rounded-none !rounded-r-[26px] border-y-0 border-l-0 z-30 pt-safe pb-safe print:hidden"
    >
      <div className="pt-3.5 pb-2 flex flex-col items-center">
        <NavLink
          to={homePath}
          aria-label={schoolName}
          className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-2xl"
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
              className="group w-full min-h-[56px] py-1 flex flex-col items-center justify-center gap-1 rounded-[16px] transition-opacity duration-200 active:opacity-80"
            >
              <span
                className={`h-[32px] w-[56px] rounded-[16px] flex items-center justify-center transition-all duration-200 ease-in-out ${
                  active
                    ? 'mh-nav-spring mh-nav-glow bg-[rgba(var(--mh-primary-rgb),0.15)] dark:bg-[rgba(var(--mh-primary-rgb),0.24)] text-[var(--mh-primary)]'
                    : 'text-[var(--mh-muted)] group-hover:bg-[rgba(var(--mh-primary-rgb),0.08)] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                <MaterialSymbol name={item.icon} filled={active} size={24} />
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

      <div className="pb-3.5 pt-2 flex flex-col items-center gap-1">
        <ProductLogo
          variant="icon"
          className="!p-1 !rounded-[10px]"
          imgClassName="h-5 w-5 object-contain select-none"
        />
        <span className="text-[10px] font-bold text-[var(--mh-muted)] text-center leading-tight px-1">
          Mwalimu Hub
        </span>
      </div>
    </aside>
  );
}
