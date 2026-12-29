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
 * Floating soft-white pill BottomNav for phones (< 600px).
 */
export function BottomNav({ items, isItemActive }: BottomNavProps) {
  return (
    <nav
      aria-label="Bottom navigation"
      className="min-[600px]:hidden fixed left-2.5 right-2.5 bottom-[max(8px,env(safe-area-inset-bottom))] h-[58px] bg-white/95 backdrop-blur-xl border border-white shadow-[0_14px_34px_-10px_rgba(30,64,145,0.22),0_2px_6px_rgba(30,64,145,0.06)] rounded-[22px] z-30 print:hidden"
    >
      <div className="grid grid-cols-5 h-full px-1 items-center">
        {items.map((item) => {
          const active = isItemActive(item);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="group relative min-h-[42px] h-full min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 mh-bounce-tap"
            >
              <span
                className={`h-[26px] w-full max-w-[44px] rounded-[12px] flex items-center justify-center transition-all duration-200 ease-in-out ${
                  active
                    ? 'mh-nav-spring bg-[rgba(var(--mh-primary-rgb),0.13)] text-[var(--mh-primary)] shadow-[0_6px_14px_-8px_rgba(var(--mh-primary-rgb),0.36)]'
                    : 'text-[var(--mh-muted)] group-hover:bg-[#edf5ff] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                <MaterialSymbol name={item.icon} filled={active} size={20} />
              </span>
              <span
                className={`text-[10px] font-extrabold font-[var(--font-head)] leading-none truncate max-w-full transition-colors duration-200 ${
                  active ? 'text-[var(--mh-primary)]' : 'text-[var(--mh-muted)] group-hover:text-[var(--mh-primary)]'
                }`}
              >
                {item.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-6 h-[2.5px] rounded-full bg-[var(--mh-primary)]"
                />
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
