import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { ProductLogo } from '../components/brand/ProductLogo';
import { GlassCard, SaveButton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PRODUCT_POWERED_BY } from '../lib/brand';
import {
  sendSupabaseEmailRecoveryOtp,
  verifySupabaseRecoveryOtpAndUpdatePassword,
} from '../lib/emailService';
import { detectAndSendForgotPasswordOtp, verifyOtpAndResetPassword } from '../lib/otpAuth';
import { initScrollMotion } from '../lib/scrollMotion';
import { isSupabaseConfigured } from '../lib/supabase';

function isRealEmailAddress(val: string): boolean {
  const trimmed = val.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && !trimmed.endsWith('@mwalimuhub.app');
}

export function SignInScreen() {
  const { signIn, returnToPath } = useAuth();
  const { showError, showSuccess, showToast } = useToast();

  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [contactHeadNotice, setContactHeadNotice] = useState<string | null>(null);
  const [otpResetNotice, setOtpResetNotice] = useState<string | null>(null);

  // Email / Username OTP state
  const [otpFlow, setOtpFlow] = useState<'username' | 'supabase_email'>('username');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpNewPassword, setOtpNewPassword] = useState('');
  const [otpConfirmPassword, setOtpConfirmPassword] = useState('');
  const [showOtpPassword, setShowOtpPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    return initScrollMotion();
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setOtpResetNotice(null);

    if (!username.trim() || !password) {
      setFormError('Enter both your username and password.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(username, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnifiedForgotDetect = async (e?: FormEvent) => {
    e?.preventDefault();
    setFormError(null);
    setContactHeadNotice(null);

    const ident = otpFlow === 'supabase_email' ? (otpEmail || username).trim() : username.trim();
    if (!ident) {
      setFormError(
        otpFlow === 'supabase_email'
          ? 'Enter your registered email address first.'
          : 'Enter your username or recovery email first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      // Direct Supabase Auth email OTP when email input or supabase_email mode is chosen
      if (otpFlow === 'supabase_email' || isRealEmailAddress(ident)) {
        const cleanEmail = ident.toLowerCase();
        await sendSupabaseEmailRecoveryOtp(cleanEmail);
        setOtpFlow('supabase_email');
        setOtpEmail(cleanEmail);
        setOtpChallengeId(null);
        setOtpMaskedEmail(cleanEmail);
        setOtpSent(true);
        setResendCooldown(60);
        showSuccess('If an account matches that email, a 6-digit OTP code has been sent.');
        return;
      }

      const res = await detectAndSendForgotPasswordOtp(ident);
      if (res.username) {
        setUsername(res.username);
      }
      if (res.flow === 'otp') {
        setOtpFlow('username');
        setOtpChallengeId(res.challengeId);
        setOtpMaskedEmail(res.maskedEmail);
        setOtpSent(true);
        setResendCooldown(60);
        showSuccess(`6-digit OTP sent to ${res.maskedEmail}`);
      } else {
        setOtpChallengeId(null);
        setOtpSent(false);
        setContactHeadNotice(
          res.message || 'Check with your Head Teacher to get your reset password.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send OTP verification code.';
      setFormError(msg);
      showError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpReset = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!otpSent && !otpChallengeId) {
      setFormError('Request an OTP code first.');
      return;
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setFormError('Enter the 6-digit OTP code from your email.');
      return;
    }
    if (otpNewPassword.length < 6) {
      setFormError('New password must be at least 6 characters.');
      return;
    }
    if (otpNewPassword !== otpConfirmPassword) {
      setFormError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (otpFlow === 'supabase_email') {
        await verifySupabaseRecoveryOtpAndUpdatePassword({
          email: otpEmail,
          otp: otpCode.trim(),
          newPassword: otpNewPassword,
        });
      } else {
        if (!otpChallengeId) {
          setFormError('Request an OTP code first.');
          return;
        }
        const res = await verifyOtpAndResetPassword({
          challengeId: otpChallengeId,
          otp: otpCode.trim(),
          newPassword: otpNewPassword,
        });
        if (res.username) setUsername(res.username);
      }

      setPassword('');
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setOtpNewPassword('');
      setOtpConfirmPassword('');
      setContactHeadNotice(null);
      setResendCooldown(0);
      setMode('signin');
      setOtpResetNotice('Password updated via email OTP. Sign in with your new password.');
      showSuccess('Password reset complete.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify OTP.';
      setFormError(msg);
      showError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (next: 'signin' | 'forgot') => {
    setMode(next);
    setFormError(null);
    setContactHeadNotice(null);
    if (next === 'signin') {
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setResendCooldown(0);
    }
  };

  return (
    <div className="min-h-dvh text-[var(--mh-text)] flex flex-col pb-[env(safe-area-inset-bottom,0px)]">
      {/* Blue Hero Top Section across phones, tablets & desktop */}
      <div className="hero !rounded-none min-[600px]:!rounded-b-[38px] !px-4 sm:!px-6 !pt-[max(14px,env(safe-area-inset-top))] min-[600px]:!pt-5 !pb-14 min-[600px]:!pb-20">
        <span aria-hidden="true" className="mh-hero-orb mh-hero-orb-1" />
        <span aria-hidden="true" className="mh-hero-orb mh-hero-orb-2" />
        <div className="mh-hero-content max-w-4xl mx-auto">
          <header className="flex items-center justify-end w-full">
            <ThemeToggle className="!bg-white/95 dark:!bg-[#141c2f]/95 !border-white/50 dark:!border-white/20 !shadow-[0_6px_20px_-4px_rgba(6,12,36,0.45)]" />
          </header>

          <div className="max-w-md mx-auto pt-1 min-[600px]:pt-2 flex flex-col items-center">
            <ProductLogo
              variant="stacked"
              imgClassName="h-24 min-[600px]:h-28 w-auto object-contain select-none"
              className="px-5 py-3 border-[1.5px] border-white/65 shadow-[0_16px_38px_-10px_rgba(6,12,36,0.55),0_0_24px_-6px_rgba(255,255,255,0.28)]"
            />
          </div>
        </div>
      </div>

      {/* Rising Bottom Sheet (phones) / Centred Overlapping Card (tablets & desktop) */}
      <main className="-mt-8 min-[600px]:-mt-12 flex-1 min-[600px]:flex-initial w-full max-w-md mx-auto min-[600px]:px-4 min-[600px]:pb-10 flex flex-col rise relative z-10">
        <GlassCard
          padding="lg"
          className="flex-1 min-[600px]:flex-initial !rounded-t-[28px] !rounded-b-none min-[600px]:!rounded-[24px] p-5 sm:p-7 pb-[max(24px,env(safe-area-inset-bottom))] border-[1.5px] border-[rgba(13,27,94,0.16)] dark:border-white/15 shadow-[0_20px_48px_-14px_rgba(13,27,94,0.26),0_4px_14px_-2px_rgba(13,27,94,0.12)] flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-[var(--mh-muted)]/30 mx-auto -mt-1 min-[600px]:hidden"
            />

            {!isSupabaseConfigured && (
              <div className="rounded-[16px] bg-[var(--mh-ae-bg)] px-4 py-3 text-sm font-semibold text-[var(--mh-ae)]">
                Set <code className="text-xs font-extrabold">VITE_SUPABASE_ANON_KEY</code> in your environment configuration to connect to the live school server.
              </div>
            )}

            {returnToPath && mode === 'signin' && (
              <div
                role="status"
                className="rounded-[16px] bg-[var(--mh-me-bg)] px-4 py-3 text-sm font-semibold text-[var(--mh-me)]"
              >
                Sign in again to return to your previous page.
              </div>
            )}

            {otpResetNotice && mode === 'signin' && (
              <div
                role="status"
                className="rounded-[16px] bg-[var(--mh-ee-bg)] px-4 py-3 text-sm font-bold text-[var(--mh-ee)]"
              >
                {otpResetNotice}
              </div>
            )}

            {mode === 'signin' ? (
              <div>
                <div className="space-y-1 mb-5">
                  <h1 className="text-2xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Sign in
                  </h1>
                  <p className="text-sm font-semibold text-[var(--mh-muted)]">
                    Use your school username and password to continue.
                  </p>
                </div>

                <form onSubmit={handleSignIn} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <label htmlFor="signin-username" className="mh-label block">
                      Username
                    </label>
                    <input
                      id="signin-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. wanjiku.m"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="signin-password" className="mh-label block">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="min-h-[44px] px-2 -my-2 text-xs font-extrabold text-[var(--mh-primary)] whitespace-nowrap"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="min-h-[52px] rounded-[14px] border-[1.5px] border-[var(--mh-line-strong)] bg-[#f5f8fd] dark:bg-[#0e1730]/78 pl-3.5 pr-1 flex items-center gap-1 shadow-[inset_0_1px_2px_rgba(13,27,94,0.06)] focus-within:bg-white dark:focus-within:bg-[#121d3a]/92 focus-within:border-[var(--mh-primary)] focus-within:shadow-[0_0_0_4px_rgba(var(--mh-primary-rgb),.18)]">
                      <input
                        id="signin-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="!min-h-[46px] flex-1 min-w-0 !border-0 !bg-transparent !px-0 !shadow-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-full text-[var(--mh-muted)] active:opacity-70"
                      >
                        {showPassword ? (
                          <EyeOff className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-5 w-5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <p role="alert" className="text-sm text-[var(--mh-be)] font-bold">
                      {formError}
                    </p>
                  )}

                  <SaveButton
                    type="submit"
                    saving={submitting}
                    idleLabel="Sign in"
                    savingLabel="Signing in..."
                    icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
                    className="w-full"
                  />
                </form>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="btn-tonal !min-h-[44px] mb-3 -ml-1"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back to sign in</span>
                </button>

                <div className="space-y-1 mb-4">
                  <h1 className="text-2xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Reset password
                  </h1>
                  <p className="text-sm font-semibold text-[var(--mh-muted)]">
                    {otpSent || otpChallengeId
                      ? 'Enter the 6-digit OTP code sent from noreply@mwalimuhubkenya.co.ke.'
                      : 'Enter your registered email address for a 6-digit OTP, or your school username.'}
                  </p>
                </div>

                {contactHeadNotice ? (
                  <div className="space-y-4">
                    <div
                      role="status"
                      className="rounded-[16px] bg-[var(--mh-me-bg)] px-4 py-3.5 text-sm text-[var(--mh-me)] font-bold leading-relaxed"
                    >
                      {contactHeadNotice}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setContactHeadNotice(null)}
                        className="btn-tonal !min-h-[46px] !px-4 text-xs"
                      >
                        Try another account
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="btn-primary flex-1 !min-h-[46px] text-xs"
                      >
                        Return to sign in
                      </button>
                    </div>
                  </div>
                ) : !otpSent && !otpChallengeId ? (
                  <form onSubmit={handleUnifiedForgotDetect} className="space-y-4" noValidate>
                    <div className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-[var(--mh-bg)] p-1 border border-[var(--mh-line)]">
                      <button
                        type="button"
                        onClick={() => {
                          setOtpFlow('supabase_email');
                          setFormError(null);
                        }}
                        className={`min-h-[40px] rounded-[10px] px-2.5 text-xs font-extrabold transition-colors inline-flex items-center justify-center gap-1.5 ${
                          otpFlow === 'supabase_email'
                            ? 'bg-[var(--mh-surface-solid)] text-[var(--mh-primary)] shadow-sm'
                            : 'text-[var(--mh-muted)]'
                        }`}
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Email OTP</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpFlow('username');
                          setFormError(null);
                        }}
                        className={`min-h-[40px] rounded-[10px] px-2.5 text-xs font-extrabold transition-colors inline-flex items-center justify-center gap-1.5 ${
                          otpFlow === 'username'
                            ? 'bg-[var(--mh-surface-solid)] text-[var(--mh-primary)] shadow-sm'
                            : 'text-[var(--mh-muted)]'
                        }`}
                      >
                        <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>School username</span>
                      </button>
                    </div>

                    {otpFlow === 'supabase_email' ? (
                      <div className="space-y-1.5">
                        <label htmlFor="reset-email" className="mh-label block">
                          Account email address
                        </label>
                        <input
                          id="reset-email"
                          type="email"
                          autoComplete="email"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={otpEmail}
                          onChange={(e) => setOtpEmail(e.target.value)}
                          placeholder="e.g. name@school.ac.ke"
                          className="w-full"
                        />
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          Verification codes are sent from noreply@mwalimuhubkenya.co.ke via Supabase Auth.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label htmlFor="reset-username" className="mh-label block">
                          Username or recovery email
                        </label>
                        <input
                          id="reset-username"
                          type="text"
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="e.g. wanjiku.m or headteacher"
                          className="w-full"
                        />
                      </div>
                    )}

                    {formError && (
                      <p role="alert" className="text-sm text-[var(--mh-be)] font-bold">
                        {formError}
                      </p>
                    )}

                    <SaveButton
                      type="submit"
                      saving={submitting}
                      idleLabel={otpFlow === 'supabase_email' ? 'Send 6-digit OTP' : 'Continue'}
                      savingLabel={otpFlow === 'supabase_email' ? 'Sending OTP...' : 'Checking account...'}
                      icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                      className="w-full"
                    />
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtpReset} className="space-y-3.5" noValidate>
                    <div className="rounded-[14px] bg-[var(--mh-me-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--mh-me)] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate">Code requested for {otpMaskedEmail}</p>
                        <p className="text-[10px] opacity-80">Sender: noreply@mwalimuhubkenya.co.ke</p>
                      </div>
                      <button
                        type="button"
                        disabled={submitting || resendCooldown > 0}
                        onClick={() => void handleUnifiedForgotDetect()}
                        className="underline font-extrabold shrink-0 inline-flex items-center gap-1 disabled:opacity-60"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>{resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend OTP'}</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="signin-otp-code" className="mh-label block">
                        6-digit email OTP
                      </label>
                      <input
                        id="signin-otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full num text-center tracking-[0.35em] font-extrabold"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="signin-otp-pw" className="mh-label block">
                        New password
                      </label>
                      <div className="min-h-[52px] rounded-[14px] border-[1.5px] border-[var(--mh-line-strong)] bg-[#f5f8fd] dark:bg-[#0e1730]/78 pl-3.5 pr-1 flex items-center gap-1 shadow-[inset_0_1px_2px_rgba(13,27,94,0.06)] focus-within:bg-white dark:focus-within:bg-[#121d3a]/92 focus-within:border-[var(--mh-primary)] focus-within:shadow-[0_0_0_4px_rgba(var(--mh-primary-rgb),.18)]">
                        <input
                          id="signin-otp-pw"
                          type={showOtpPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={otpNewPassword}
                          onChange={(e) => setOtpNewPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="!min-h-[46px] flex-1 min-w-0 !border-0 !bg-transparent !px-0 !shadow-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOtpPassword((p) => !p)}
                          aria-label={showOtpPassword ? 'Hide password' : 'Show password'}
                          className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-full text-[var(--mh-muted)]"
                        >
                          {showOtpPassword ? (
                            <EyeOff className="h-5 w-5" aria-hidden="true" />
                          ) : (
                            <Eye className="h-5 w-5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="signin-otp-confirm" className="mh-label block">
                        Confirm new password
                      </label>
                      <input
                        id="signin-otp-confirm"
                        type={showOtpPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={otpConfirmPassword}
                        onChange={(e) => setOtpConfirmPassword(e.target.value)}
                        placeholder="Repeat new password"
                        className="w-full"
                      />
                    </div>

                    {formError && (
                      <p role="alert" className="text-sm text-[var(--mh-be)] font-bold">
                        {formError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setOtpChallengeId(null);
                          setOtpSent(false);
                          setOtpCode('');
                          setFormError(null);
                          setResendCooldown(0);
                        }}
                        className="btn-tonal !min-h-[48px] !px-4 text-xs"
                      >
                        Change account
                      </button>
                      <SaveButton
                        type="submit"
                        saving={submitting}
                        idleLabel="Verify & reset"
                        savingLabel="Resetting..."
                        icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                        className="flex-1"
                      />
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col items-center gap-3 pt-2 border-t border-[var(--mh-line)]">
            <p className="text-center text-xs font-bold text-[var(--mh-muted)]">
              {PRODUCT_POWERED_BY}
            </p>
          </div>
        </GlassCard>
      </main>
    </div>
  );
}
