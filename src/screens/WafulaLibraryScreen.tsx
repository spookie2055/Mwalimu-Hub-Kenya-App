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
    <div className="min-h-dvh bg-gradient-to-b from-[#eaf4ff] via-[#f1f7ff] to-[#e4f0ff] px-3 sm:px-6 py-4 flex flex-col">
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 pb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={backPath}
            className="min-h-[42px] px-3 rounded-full bg-white/90 hover:bg-white border border-white shadow-xs inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)] mh-bounce-tap"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>

          <ProductLogo
            variant="wide"
            className="!border-0 !bg-transparent !shadow-none !p-0"
            imgClassName="h-7 w-auto object-contain select-none"
          />
        </div>

        <div className="flex items-center gap-2 text-[11.5px] font-bold text-[#38507d]">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/85 px-3 py-1 border border-white shadow-xs">
            <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
            <span>Library Research Mode</span>
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/85 px-3 py-1 border border-white shadow-xs">
            <Users className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Multi-user · No login</span>
          </span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto flex-1 flex flex-col min-h-0">
        <WafulaAssistantPanel fullPage />
      </main>
    </div>
  );
}
