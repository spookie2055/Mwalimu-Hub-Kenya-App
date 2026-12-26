import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, BookOpen, ClipboardList, Eye, EyeOff, FileCheck2, FileText, KeyRound, Lock, Mail, RefreshCw, ShieldCheck, User } from 'lucide-react';
import { Link } from 'react-router';
import { WafulaAvatar } from '../components/ui/WafulaAvatar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PRODUCT_POWERED_BY } from '../lib/brand';
import {
  EMAIL_OTP_ELIGIBLE_SUMMARY,
  detectAndSendForgotPasswordOtp,
  verifyOtpAndResetPassword,
} from '../lib/otpAuth';
import { initScrollMotion } from '../lib/scrollMotion';
import { isSupabaseConfigured } from '../lib/supabase';

/**
 * Transparent-background Mwalimu Hub monogram mark for dark surfaces.
 * Matches the official geometric MH emblem with zero white box or padding.
 */
function MwalimuTransparentLogo({ className = 'h-12 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Mwalimu Hub logo"
      className={className}
    >
      {/* Left vertical + diagonal (M left wing — crisp ice-white on dark teal) */}
      <path d="M4 4L50 42V60L18 33V92H4V4Z" fill="#FFFFFF" />
      {/* Center gold interlocking chevron */}
      <path d="M36 92V47L90 4V23L50 55V92H36Z" fill="#F0B429" />
      {/* Right cobalt/sky H leg */}
      <path d="M102 4H116V92H102V54H72V92H58V54L74 41H102V4Z" fill="#3B82F6" />
    </svg>
  );
}

export function SignInScreen() {
  const { signIn, requestPasswordReset, returnToPath } = useAuth();
  const { showError, showSuccess, showToast } = useToast();

  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [contactHeadNotice, setContactHeadNotice] = useState<string | null>(null);
  const [contactHeadTarget, setContactHeadTarget] = useState<{ username: string; roleLabel: string } | null>(null);
  const [headRequestSent, setHeadRequestSent] = useState(false);
  const [sendingHeadRequest, setSendingHeadRequest] = useState(false);
  const [otpResetNotice, setOtpResetNotice] = useState<string | null>(null);

  // Email / Username OTP state (always validated server-side for eligible leadership roles)
  const [otpFlow, setOtpFlow] = useState<'username' | 'email'>('email');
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
    setContactHeadTarget(null);
    setHeadRequestSent(false);

    const ident = otpFlow === 'email' ? (otpEmail || username).trim() : username.trim();
    if (!ident) {
      setFormError(
        otpFlow === 'email'
          ? 'Enter your registered recovery email address first.'
          : 'Enter your username first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      // Always check eligibility on the server first so only Head Teacher, DOS,
      // Platform Admin, Manager, Director, and other leadership roles receive an Email OTP.
      const res = await detectAndSendForgotPasswordOtp(ident);
      if (res.username) {
        setUsername(res.username);
      }
      if (res.flow === 'otp') {
        setOtpChallengeId(res.challengeId);
        setOtpMaskedEmail(res.maskedEmail);
        setOtpSent(true);
        setResendCooldown(60);
        showSuccess(`6-digit OTP sent to ${res.maskedEmail}`);
      } else {
        setOtpChallengeId(null);
        setOtpSent(false);
        setContactHeadTarget({
          username: res.username || ident,
          roleLabel: res.roleLabel || 'User',
        });
        setContactHeadNotice(
          res.message ||
            'Please request a password reset through your Head Teacher account.'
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

  const handleRequestHeadTeacherReset = async () => {
    const targetUsername = (contactHeadTarget?.username || username).trim();
    if (!targetUsername) {
      setFormError('Enter your username first so your Head Teacher can identify your account.');
      return;
    }
    setFormError(null);
    setSendingHeadRequest(true);
    try {
      await requestPasswordReset(targetUsername);
      setHeadRequestSent(true);
      showSuccess('Password reset request sent to your Head Teacher.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not send request. Please contact your Head Teacher directly.';
      setFormError(msg);
      showError(err);
    } finally {
      setSendingHeadRequest(false);
    }
  };

  const handleVerifyOtpReset = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!otpChallengeId) {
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
      const res = await verifyOtpAndResetPassword({
        challengeId: otpChallengeId,
        otp: otpCode.trim(),
        newPassword: otpNewPassword,
      });
      if (res.username) setUsername(res.username);

      setPassword('');
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setOtpNewPassword('');
      setOtpConfirmPassword('');
      setContactHeadNotice(null);
      setContactHeadTarget(null);
      setHeadRequestSent(false);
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
    setContactHeadTarget(null);
    setHeadRequestSent(false);
    if (next === 'signin') {
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setResendCooldown(0);
    }
  };

  return (
    <div className="min-h-dvh w-full flex items-center justify-center px-4 py-6 bg-[#071117] text-white">
      <main className="w-full max-w-[390px] sm:max-w-[400px] rise">
        {/* Compact Dark-Teal Diagonal Split Login Card matching reference */}
        <section
          className="relative w-full rounded-[22px] px-6 py-7 sm:px-9 sm:py-9 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.65)] border border-white/10"
          style={{
            background: 'linear-gradient(135deg, #00312d 0%, #00312d 50%, #002133 50%, #002133 100%)',
          }}
        >
          {/* Transparent-background Mwalimu Hub logo */}
          <div className="flex flex-col items-center gap-2 mb-5">
            <MwalimuTransparentLogo className="h-11 sm:h-12 w-auto select-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.35)]" />
            {mode === 'signin' ? (
              <h1 className="font-[var(--font-head)] text-[22px] sm:text-[26px] font-extrabold tracking-wide text-white text-center leading-tight">
                USER LOGIN
              </h1>
            ) : (
              <h1 className="font-[var(--font-head)] text-[20px] sm:text-[22px] font-extrabold tracking-wide text-white text-center leading-tight">
                RESET PASSWORD
              </h1>
            )}
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 rounded-xl bg-amber-400/15 border border-amber-300/30 px-3 py-2 text-xs font-semibold text-amber-100 text-center">
              Set <code className="font-bold">VITE_SUPABASE_ANON_KEY</code> to connect to the live server.
            </div>
          )}

          {returnToPath && mode === 'signin' && (
            <div
              role="status"
              className="mb-4 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white/90 text-center"
            >
              Sign in again to return to your previous page.
            </div>
          )}

          {otpResetNotice && mode === 'signin' && (
            <div
              role="status"
              className="mb-4 rounded-xl bg-emerald-400/20 border border-emerald-300/35 px-3 py-2 text-xs font-bold text-emerald-100 text-center"
            >
              {otpResetNotice}
            </div>
          )}

          {mode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-4" noValidate>
              {/* Username pill input with overlapping white circle badge on the LEFT */}
              <div className="relative flex items-center h-[48px] sm:h-[52px]">
                <span
                  aria-hidden="true"
                  className="absolute left-0 z-10 h-[52px] w-[52px] sm:h-[56px] sm:w-[56px] rounded-full bg-white text-[#002831] flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.3)] pointer-events-none"
                >
                  <User className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2]" />
                </span>
                <input
                  id="signin-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full h-full !rounded-full !border-0 !bg-white/25 hover:!bg-white/30 focus:!bg-white/32 !text-white placeholder:!text-[#06181e]/75 !font-semibold !text-sm sm:!text-[15px] !pl-[64px] sm:!pl-[68px] !pr-5 !shadow-none focus:!ring-2 focus:!ring-white/55 transition-colors"
                />
              </div>

              {/* Password pill input with overlapping white circle badge on the RIGHT */}
              <div className="relative flex items-center h-[48px] sm:h-[52px]">
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full h-full !rounded-full !border-0 !bg-white/25 hover:!bg-white/30 focus:!bg-white/32 !text-white placeholder:!text-[#06181e]/75 !font-semibold !text-sm sm:!text-[15px] !pl-5 !pr-[92px] sm:!pr-[96px] !shadow-none focus:!ring-2 focus:!ring-white/55 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-[54px] sm:right-[58px] z-10 h-9 w-9 rounded-full inline-flex items-center justify-center text-white/80 hover:text-white transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <span
                  aria-hidden="true"
                  className="absolute right-0 z-10 h-[52px] w-[52px] sm:h-[56px] sm:w-[56px] rounded-full bg-white text-[#002831] flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.3)] pointer-events-none"
                >
                  <Lock className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2]" />
                </span>
              </div>

              {formError && (
                <p role="alert" className="text-xs sm:text-sm text-rose-200 font-bold text-center px-2">
                  {formError}
                </p>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-[48px] sm:h-[52px] rounded-full bg-white hover:bg-slate-100 active:scale-[0.98] disabled:opacity-70 text-[#002831] font-[var(--font-head)] font-extrabold text-sm sm:text-base tracking-wider shadow-[0_10px_28px_rgba(0,0,0,0.35)] transition-all"
                >
                  {submitting ? 'SIGNING IN...' : 'LOGIN'}
                </button>
              </div>

              <div className="flex items-center justify-center pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs font-semibold text-white/75 hover:text-white underline-offset-4 hover:underline min-h-[36px] px-3"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-white/80 hover:text-white min-h-[36px]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to login</span>
              </button>

              <p className="text-xs font-medium text-white/75 leading-relaxed">
                {otpSent || otpChallengeId
                  ? 'Enter the 6-digit OTP code sent to your recovery email.'
                  : EMAIL_OTP_ELIGIBLE_SUMMARY}
              </p>

              {contactHeadNotice ? (
                <div className="space-y-3">
                  <div
                    role="status"
                    className="rounded-xl bg-white/15 px-3.5 py-3 text-xs text-white font-semibold leading-relaxed space-y-1.5"
                  >
                    <p>{contactHeadNotice}</p>
                    {contactHeadTarget?.username && (
                      <p className="text-white/75 text-[11px]">
                        Account: @{contactHeadTarget.username} ({contactHeadTarget.roleLabel})
                      </p>
                    )}
                  </div>

                  {headRequestSent ? (
                    <div
                      role="status"
                      className="rounded-xl bg-emerald-400/20 border border-emerald-300/35 px-3.5 py-2.5 text-xs font-bold text-emerald-100 text-center"
                    >
                      Request sent! Your Head Teacher can approve it and share your temporary password.
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={sendingHeadRequest}
                      onClick={() => void handleRequestHeadTeacherReset()}
                      className="w-full h-11 rounded-full bg-white hover:bg-slate-100 disabled:opacity-70 text-[#002831] text-xs font-extrabold"
                    >
                      {sendingHeadRequest
                        ? 'Sending request...'
                        : 'Request reset from Head Teacher'}
                    </button>
                  )}

                  {formError && (
                    <p role="alert" className="text-xs text-rose-200 font-bold text-center">
                      {formError}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setContactHeadNotice(null);
                        setContactHeadTarget(null);
                        setHeadRequestSent(false);
                        setFormError(null);
                      }}
                      className="flex-1 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
                    >
                      Try another account
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="flex-1 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-extrabold"
                    >
                      Back to Login
                    </button>
                  </div>
                </div>
              ) : !otpSent && !otpChallengeId ? (
                <form onSubmit={handleUnifiedForgotDetect} className="space-y-3.5" noValidate>
                  <div className="grid grid-cols-2 gap-1 rounded-full bg-black/25 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpFlow('email');
                        setFormError(null);
                      }}
                      className={`h-9 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                        otpFlow === 'email' ? 'bg-white text-[#002831]' : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Email OTP</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpFlow('username');
                        setFormError(null);
                      }}
                      className={`h-9 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                        otpFlow === 'username' ? 'bg-white text-[#002831]' : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Username</span>
                    </button>
                  </div>

                  {otpFlow === 'email' ? (
                    <input
                      id="reset-email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={otpEmail}
                      onChange={(e) => setOtpEmail(e.target.value)}
                      placeholder="name@school.ac.ke"
                      className="w-full h-[46px] !rounded-full !border-0 !bg-white/20 !text-white placeholder:!text-white/60 !px-5 !text-sm !font-semibold !shadow-none focus:!ring-2 focus:!ring-white/50"
                    />
                  ) : (
                    <input
                      id="reset-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. wanjiku.m"
                      className="w-full h-[46px] !rounded-full !border-0 !bg-white/20 !text-white placeholder:!text-white/60 !px-5 !text-sm !font-semibold !shadow-none focus:!ring-2 focus:!ring-white/50"
                    />
                  )}

                  {formError && (
                    <p role="alert" className="text-xs text-rose-200 font-bold text-center">
                      {formError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-[46px] rounded-full bg-white hover:bg-slate-100 disabled:opacity-70 text-[#002831] font-extrabold text-xs tracking-wide uppercase"
                  >
                    {submitting
                      ? 'Checking account...'
                      : otpFlow === 'email'
                        ? 'Send 6-digit OTP'
                        : 'Continue'}
                  </button>

                  <p className="text-[11px] font-medium text-white/60 text-center leading-snug">
                    Learners, teachers, and regular staff: enter your username above to request a reset through your Head Teacher.
                  </p>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtpReset} className="space-y-3" noValidate>
                  <div className="rounded-xl bg-white/10 px-3 py-2 text-[11px] font-semibold text-white/90 flex items-center justify-between gap-2">
                    <span className="truncate">Code sent to {otpMaskedEmail}</span>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void handleUnifiedForgotDetect()}
                      className="underline font-bold shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>{resendCooldown > 0 ? `${resendCooldown}s` : 'Resend'}</span>
                    </button>
                  </div>

                  <input
                    id="signin-otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full h-[46px] !rounded-full !border-0 !bg-white/20 !text-white placeholder:!text-white/50 text-center tracking-[0.35em] !font-extrabold !shadow-none focus:!ring-2 focus:!ring-white/50"
                  />

                  <div className="relative flex items-center">
                    <input
                      id="signin-otp-pw"
                      type={showOtpPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={otpNewPassword}
                      onChange={(e) => setOtpNewPassword(e.target.value)}
                      placeholder="New password (min 6 chars)"
                      className="w-full h-[46px] !rounded-full !border-0 !bg-white/20 !text-white placeholder:!text-white/60 !pl-5 !pr-11 !text-sm !font-semibold !shadow-none focus:!ring-2 focus:!ring-white/50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOtpPassword((p) => !p)}
                      aria-label={showOtpPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 h-9 w-9 rounded-full inline-flex items-center justify-center text-white/75 hover:text-white"
                    >
                      {showOtpPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  <input
                    id="signin-otp-confirm"
                    type={showOtpPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={otpConfirmPassword}
                    onChange={(e) => setOtpConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full h-[46px] !rounded-full !border-0 !bg-white/20 !text-white placeholder:!text-white/60 !px-5 !text-sm !font-semibold !shadow-none focus:!ring-2 focus:!ring-white/50"
                  />

                  {formError && (
                    <p role="alert" className="text-xs text-rose-200 font-bold text-center">
                      {formError}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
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
                      className="h-[44px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
                    >
                      Change
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 h-[44px] rounded-full bg-white hover:bg-slate-100 disabled:opacity-70 text-[#002831] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{submitting ? 'Resetting...' : 'Verify & reset'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <p className="mt-6 text-center text-[11px] font-semibold text-white/50">
            {PRODUCT_POWERED_BY}
          </p>
        </section>

        {/* Organized Public Resources & Companion Links (clearly separate from School Login) */}
        <div className="mt-4 w-full space-y-2.5">
          {/* Public Library & Monetized Teacher Store */}
          <div className="w-full rounded-[22px] bg-white/10 border border-white/15 p-3.5 text-left backdrop-blur-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-sky-400/20 border border-sky-300/30 text-sky-200 flex items-center justify-center shrink-0">
                  <BookOpen className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    Public Library &amp; Teacher Store
                  </p>
                  <p className="text-[11px] font-medium text-white/70 truncate">
                    Not school login · Email sign-in · M-Pesa / SMS
                  </p>
                </div>
              </div>
              <Link
                to="/library"
                className="shrink-0 rounded-full bg-sky-400 hover:bg-sky-300 text-[#002831] px-3 py-1.5 text-[11px] font-extrabold transition-colors"
              >
                Browse
              </Link>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <Link
                to="/library/schemes-of-work"
                className="flex flex-col items-center justify-center gap-1 rounded-xl bg-white/10 hover:bg-white/18 border border-white/10 px-2 py-2 text-center transition-colors"
              >
                <ClipboardList className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                <span className="text-[10.5px] font-bold text-white leading-tight">Schemes</span>
              </Link>
              <Link
                to="/library/lesson-plans"
                className="flex flex-col items-center justify-center gap-1 rounded-xl bg-white/10 hover:bg-white/18 border border-white/10 px-2 py-2 text-center transition-colors"
              >
                <FileText className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                <span className="text-[10.5px] font-bold text-white leading-tight">Lesson Plans</span>
              </Link>
              <Link
                to="/library/past-papers"
                className="flex flex-col items-center justify-center gap-1 rounded-xl bg-white/10 hover:bg-white/18 border border-white/10 px-2 py-2 text-center transition-colors"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span className="text-[10.5px] font-bold text-white leading-tight">Past Papers</span>
              </Link>
            </div>
          </div>

          {/* Warm Companion Access to Wafula */}
          <Link
            to="/wafula"
            className="w-full rounded-[20px] bg-white/8 hover:bg-white/15 border border-white/12 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-all mh-bounce-tap"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <WafulaAvatar size={36} pose="wave" />
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white truncate">
                  Chat with Wafula
                </p>
                <p className="text-[11px] font-medium text-white/70 truncate">
                  Your warm study &amp; teaching buddy · Free, no login
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-white text-[#002831] px-3 py-1.5 text-[11px] font-extrabold">
              Say Hi
            </span>
          </Link>

          <footer
            aria-label="Mwalimu Hub information"
            className="pt-2 pb-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-semibold text-white/60"
          >
            <Link to="/results" className="hover:text-white transition-colors">
              Results Portal
            </Link>
            <span aria-hidden="true" className="text-white/30">·</span>
            <Link to="/support" className="hover:text-white transition-colors">
              Support
            </Link>
            <span aria-hidden="true" className="text-white/30">·</span>
            <Link to="/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <span aria-hidden="true" className="text-white/30">·</span>
            <Link to="/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
          </footer>
          <p className="text-center text-[10.5px] font-medium text-white/45">
            &copy; {new Date().getFullYear()} Hart Technologies
          </p>
        </div>
      </main>
    </div>
  );
}
