import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { GlassCard } from './ui';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  inline?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Render-time errors are caught cleanly and replaced with a recovery screen.
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const wrapperClass = this.props.inline
      ? 'py-10 px-4 flex items-center justify-center'
      : 'min-h-dvh text-[var(--mh-text)] flex items-center justify-center p-5';

    return (
      <div className={wrapperClass} role="alert">
        <GlassCard padding="lg" className="w-full max-w-md sm:p-7 space-y-4">
          <div className="h-12 w-12 rounded-[16px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] flex items-center justify-center">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Something went wrong
            </h1>
            <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
              This view ran into an unexpected problem. Your saved records remain safely stored on the server.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="btn-primary"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-tonal"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reload page</span>
            </button>
          </div>
        </GlassCard>
      </div>
    );
  }
}
