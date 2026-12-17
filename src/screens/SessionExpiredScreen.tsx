import { Clock, LogIn } from 'lucide-react';
import { ProductLogo } from '../components/brand/ProductLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { GlassCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { PRODUCT_POWERED_BY } from '../lib/brand';

export function SessionExpiredScreen() {
  const { acknowledgeSessionExpired } = useAuth();

  return (
    <div className="min-h-dvh text-[var(--mh-text)] flex flex-col p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <header className="flex items-center justify-between gap-4 max-w-md w-full mx-auto">
        <ProductLogo variant="wide" imgClassName="h-7 w-auto object-contain select-none" />
        <ThemeToggle />
      </header>

      <main className="flex-1 flex flex-col items-center justify-center gap-4 rise">
        <GlassCard padding="lg" className="w-full max-w-md space-y-5">
          <div className="h-12 w-12 rounded-[16px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] flex items-center justify-center">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Your session has expired
            </h1>
            <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
              For your security, you were signed out after your session ended. Sign in again to continue where you left off.
            </p>
          </div>

          <button
            type="button"
            onClick={acknowledgeSessionExpired}
            className="btn-primary w-full"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign in again</span>
          </button>
        </GlassCard>

        <p className="text-xs font-bold text-[var(--mh-muted)]">{PRODUCT_POWERED_BY}</p>
      </main>
    </div>
  );
}
