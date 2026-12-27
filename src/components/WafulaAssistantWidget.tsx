import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minimize2 } from 'lucide-react';
import { useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { clearWafulaHistory } from '../lib/wafulaAssistantApi';
import { useWafulaMinimized } from '../lib/wafulaPrefs';
import { WafulaAssistantPanel } from './WafulaAssistantPanel';
import { useHasActiveFab } from './m3/M3Fab';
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
 * Hidden on the login screen (which already has a dedicated Wafula AI button)
 * and on dedicated full-page Wafula screens.
 * Minimizes to a compact circular frame showing just the Wafula bird.
 */
export function WafulaAssistantWidget() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  const { minimized, setMinimized } = useWafulaMinimized(Boolean(user));
  const hasFab = useHasActiveFab();

  const handleClose = () => {
    clearWafulaHistory();
    setOpen(false);
  };

  const handleMinimize = () => {
    setMinimized(true);
    setOpen(false);
  };

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, handler);
    return () => window.removeEventListener(OPEN_EVENT, handler);
  }, []);

  // Hide floating button on dedicated full-page Wafula screens and on the login card
  // (the Sign In screen already provides a Wafula AI button)
  const isFullPageWafula =
    location.pathname === '/wafula' ||
    location.pathname === '/library-assistant' ||
    location.pathname === '/teach/wafula' ||
    location.pathname === '/teach/wafula-admin' ||
    location.pathname === '/learn/wafula';
  const isLoginScreenWithButton =
    !user && (location.pathname === '/' || location.pathname === '/login');

  if (isFullPageWafula || isLoginScreenWithButton) return null;

  const launcherBottomClass = hasFab
    ? 'bottom-[calc(162px+env(safe-area-inset-bottom,0px))] min-[600px]:bottom-[100px]'
    : 'bottom-[calc(92px+env(safe-area-inset-bottom,0px))] min-[600px]:bottom-5';

  return (
    <>
      {!open && (
        <div
          className={`fixed right-3.5 min-[600px]:right-5 z-30 print:hidden transition-[bottom] duration-200 ${launcherBottomClass}`}
        >
          {minimized ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              title="Ask Wafula AI"
              aria-label="Open Wafula AI Assistant"
              className="h-12 w-12 min-h-[48px] min-w-[48px] rounded-full bg-white/96 dark:bg-slate-900/96 border border-[#cde3ff] dark:border-slate-700 shadow-[0_10px_24px_-8px_rgba(37,99,235,0.38)] p-0.5 inline-flex items-center justify-center hover:scale-105 active:scale-95 transition-transform mh-bounce-tap"
            >
              <WafulaAvatar size={40} state="idle" />
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="Ask Wafula AI Assistant"
                className="group relative flex items-center gap-2 rounded-full bg-white/96 backdrop-blur-md pl-1.5 pr-3.5 py-1.5 border border-[#cde3ff] shadow-[0_12px_30px_-10px_rgba(37,99,235,0.34)] mh-bounce-tap"
              >
                <WafulaAvatar size={40} state="greeting" />
                <div className="text-left leading-tight">
                  <span className="block font-[var(--font-head)] text-[12.5px] font-extrabold text-[var(--mh-navy)]">
                    Ask Wafula
                  </span>
                  <span className="block text-[10px] font-bold text-[var(--mh-primary)]">
                    AI assistant
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="Minimize Wafula"
                aria-label="Minimize Wafula to bird icon"
                className="h-8 w-8 min-h-0 rounded-full bg-white/92 dark:bg-slate-900/92 border border-[var(--mh-line-strong)] text-[var(--mh-muted)] hover:text-[var(--mh-navy)] shadow-sm inline-flex items-center justify-center transition-colors"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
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
              if (e.target === e.currentTarget) handleClose();
            }}
          >
            <div className="w-full h-[86dvh] sm:h-[640px] sm:max-h-[88dvh] sm:w-[440px] mh-modal-pop">
              <WafulaAssistantPanel onClose={handleClose} onMinimize={handleMinimize} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
