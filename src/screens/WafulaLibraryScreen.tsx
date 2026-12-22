import { ArrowLeft, BookOpen, Users } from 'lucide-react';
import { Link } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { WafulaAssistantPanel } from '../components/WafulaAssistantPanel';
import { useAuth } from '../context/AuthContext';

/**
 * Dedicated full-screen School Library Research Assistant powered by Wafula AI.
 * Requires NO login so multiple students and teachers can research concurrently.
 */
export function WafulaLibraryScreen() {
  const { session, profile } = useAuth();
  const backPath =
    session && profile ? (profile.role === 'student' ? '/learn' : '/teach') : '/login';
  const backLabel = session && profile ? 'Back to dashboard' : 'Back to login';

  return (
    <div className="min-h-dvh bg-[#f7f8fa] dark:bg-slate-950 px-3 sm:px-6 py-3 flex flex-col">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={backPath}
            className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-800 inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>

          <ProductLogo
            variant="wide"
            className="!border-0 !bg-transparent !shadow-none !p-0 shrink-0"
            imgClassName="h-6 w-auto object-contain select-none"
          />
        </div>

        <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <span>Library Research</span>
          <span aria-hidden="true">·</span>
          <Users className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>No login needed</span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto flex-1 flex flex-col min-h-0">
        <WafulaAssistantPanel fullPage />
      </main>
    </div>
  );
}
