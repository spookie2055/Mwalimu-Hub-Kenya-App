import { useState, type FormEvent } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { ProductLogo } from '../components/brand/ProductLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { GlassCard, SaveButton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PRODUCT_ATTRIBUTION } from '../lib/brand';

export function ChangePasswordScreen() {
  const { profile, updatePassword, signOut } = useAuth();
  const { showError, showSuccess } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!currentPassword || !newPassword) {
      setFormError('Fill in both your current password and a new password.');
      return;
    }

    if (newPassword.length < 6) {
      setFormError('New password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await updatePassword(currentPassword, newPassword);
      showSuccess('Password updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setFormError(msg);
      showError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh text-[var(--mh-text)] flex flex-col justify-between p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <header className="max-w-md w-full mx-auto flex items-center justify-between gap-4">
        <ProductLogo variant="wide" imgClassName="h-7 w-auto object-contain select-none" />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void signOut()}
            className="btn-tonal !min-h-[48px] !px-3.5 text-xs"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="max-w-md w-full mx-auto my-auto py-6 rise">
        <GlassCard padding="lg">
          <div className="h-12 w-12 rounded-[16px] bg-[var(--mh-me-bg)] text-[var(--mh-me)] flex items-center justify-center mb-4">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-1.5 mb-5">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Change your password
            </h1>
            <p className="text-sm font-semibold text-[var(--mh-muted)]">
              {profile?.name ? `Welcome, ${profile.name}. ` : ''}
              You must set a new personal password before entering your workspace.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="current-password" className="mh-label block">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter temporary or current password"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-password" className="mh-label block">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="mh-label block">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full"
              />
            </div>

            {formError && (
              <p role="alert" className="text-sm text-[var(--mh-be)] font-bold">
                {formError}
              </p>
            )}

            <SaveButton
              type="submit"
              saving={submitting}
              idleLabel="Save new password"
              savingLabel="Saving..."
              icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            />
          </form>
        </GlassCard>
      </main>

      <footer className="max-w-md w-full mx-auto text-center text-xs font-bold text-[var(--mh-muted)]">
        {PRODUCT_ATTRIBUTION}
      </footer>
    </div>
  );
}
