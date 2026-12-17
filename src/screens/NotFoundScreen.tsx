import { ArrowLeft, Compass, Home } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { GlassCard } from '../components/ui';

interface NotFoundScreenProps {
  homePath?: string;
  ctaLabel?: string;
  embedded?: boolean;
}

export function NotFoundScreen({
  homePath = '/',
  ctaLabel = 'Back to home',
  embedded = false,
}: NotFoundScreenProps) {
  const navigate = useNavigate();

  const containerClass = embedded
    ? 'py-8 flex items-center justify-center'
    : 'min-h-dvh text-[var(--mh-text)] flex items-center justify-center p-4';

  return (
    <div className={containerClass}>
      <GlassCard padding="lg" className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="h-12 w-12 rounded-[16px] bg-[var(--mh-me-bg)] text-[var(--mh-me)] flex items-center justify-center">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="num text-base text-[var(--mh-muted)]">404</span>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Page not found
          </h1>
          <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
            The link you opened does not exist or may have been moved. Use the button below to return to your workspace.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <Link to={homePath} className="btn-primary">
            <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{ctaLabel}</span>
          </Link>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="btn-tonal"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Go back</span>
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
