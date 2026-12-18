import { NavLink } from 'react-router';
import { MaterialSymbol, type MaterialSymbolName } from './MaterialSymbol';

export interface NavItemConfig {
  to: string;
  label: string;
  icon: MaterialSymbolName;
  end?: boolean;
}

interface BottomNavProps {
  items: ReadonlyArray<NavItemConfig>;
  isItemActive: (item: NavItemConfig) => boolean;
}

/**
 * Floating glass pill BottomNav for phones (< 600px).
 */
export function BottomNav({ items, isItemActive }: BottomNavProps) {
  return (
    <nav
      aria-label="Bottom navigation"
      className="min-[600px]:hidden fixed left-[14px] right-[14px] bottom-[max(12px,env(safe-area-inset-bottom))] h-[68px] bg-white/95 dark:bg-[#141c2f]/95 backdrop-blur-md border-[1.5px] border-[rgba(13,27,94,0.15)] dark:border-white/14 shadow-[0_12px_32px_-8px_rgba(13,27,94,0.26)] rounded-[26px] z-30 print:hidden"
    >
      <div className="grid grid-cols-5 h-full px-1.5 items-center">
        {items.map((item) => {
          const active = isItemActive(item);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="group relative min-h-[48px] h-full min-w-0 flex flex-col items-center justify-center gap-1 px-0.5 transition-opacity duration-200 active:opacity-80"
            >
              <span
                className={`h-[30px] w-[48px] rounded-[14px] flex items-center justify-center transition-all duration-200 ease-in-out ${
                  active
                    ? 'mh-nav-spring mh-nav-glow bg-[rgba(var(--mh-primary-rgb),0.14)] dark:bg-[rgba(var(--mh-primary-rgb),0.22)] text-[var(--mh-primary)]'
                    : 'text-[var(--mh-muted)] group-hover:bg-[rgba(var(--mh-primary-rgb),0.08)] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                <MaterialSymbol name={item.icon} filled={active} size={23} />
              </span>
              <span
                className={`text-[11px] font-extrabold font-[var(--font-head)] leading-none truncate max-w-full transition-colors duration-200 ${
                  active ? 'text-[var(--mh-primary)]' : 'text-[var(--mh-muted)] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                {item.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-full bg-[var(--mh-primary)] shadow-[0_0_8px_rgba(var(--mh-primary-rgb),0.75)]"
                />
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
