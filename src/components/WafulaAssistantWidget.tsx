import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { WafulaAssistantPanel } from './WafulaAssistantPanel';
import { WafulaAvatar } from './ui/WafulaAvatar';

const OPEN_EVENT = 'mh:open-wafula-assistant';

export function openWafulaAssistant(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT));
  }
}

/**
 * Floating "Ask Wafula" AI assistant button and popup drawer.
 * Accessible everywhere — signed in OR signed out (no login required).
 */
export function WafulaAssistantWidget() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, handler);
    return () => window.removeEventListener(OPEN_EVENT, handler);
  }, []);

  // Hide floating button on dedicated full-page Wafula screens so it never overlaps the composer
  const isFullPageWafula =
    location.pathname === '/wafula' ||
    location.pathname === '/library-assistant' ||
    location.pathname === '/teach/wafula' ||
    location.pathname === '/teach/wafula-admin' ||
    location.pathname === '/learn/wafula';

  if (isFullPageWafula) return null;

  return (
    <>
      {!open && (
        <div className="fixed right-3.5 bottom-[calc(92px+env(safe-area-inset-bottom,0px))] min-[600px]:bottom-5 min-[600px]:right-5 z-40 print:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Ask Wafula AI Assistant"
            className="group relative flex items-center gap-2 rounded-full bg-white/96 backdrop-blur-md pl-1.5 pr-3.5 py-1.5 border border-[#cde3ff] shadow-[0_12px_30px_-10px_rgba(37,99,235,0.34)] mh-bounce-tap"
          >
            <span
              aria-hidden="true"
              className="absolute -inset-1 rounded-full bg-gradient-to-tr from-sky-300/35 to-amber-200/35 blur-sm -z-10 mh-halo-pulse"
            />
            <WafulaAvatar size={40} pose="wave" />
            <div className="text-left leading-tight">
              <span className="block font-[var(--font-head)] text-[12.5px] font-extrabold text-[var(--mh-navy)]">
                Ask Wafula
              </span>
              <span className="block text-[10px] font-bold text-[var(--mh-primary)]">
                AI assistant
              </span>
            </div>
          </button>
        </div>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Wafula AI Research Assistant"
            className="fixed inset-0 z-[110] bg-slate-950/35 backdrop-blur-xs flex items-end sm:items-end sm:justify-end p-0 sm:p-5 m3-backdrop-enter"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div className="w-full h-[86dvh] sm:h-[640px] sm:max-h-[88dvh] sm:w-[440px] mh-modal-pop">
              <WafulaAssistantPanel onClose={() => setOpen(false)} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
