import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  X,
} from 'lucide-react';
import type { PublicLibraryItem } from '../../lib/wafulaApi';

export const PUBLIC_LIB_SESSION_KEY = 'mh_public_lib_session';

export interface PublicReaderAccount {
  id: string;
  email: string;
  name: string;
}

export interface PublicReaderPurchase {
  id: string;
  resourceId: string;
  resourceTitle: string;
  amountKes: number;
  status: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
  paymentMethod: 'stk_push' | 'sms_code';
  mpesaReceipt: string;
  createdAt: string;
  verifiedAt: string | null;
}

interface PublicLibraryAuthModalProps {
  open: boolean;
  onClose: () => void;
  account: PublicReaderAccount | null;
  purchases: PublicReaderPurchase[];
  allItems?: PublicLibraryItem[];
  onAuthenticated: (payload: {
    sessionToken: string;
    account: PublicReaderAccount;
    purchases: PublicReaderPurchase[];
  }) => void;
  onLogout: () => Promise<void> | void;
  onOpenPurchasedItem?: (item: PublicLibraryItem) => void;
  onBrowseAllPurchases?: () => void;
  initialMode?: 'login' | 'register' | 'forgot';
}

type AuthMode = 'login' | 'register' | 'forgot';

export function PublicLibraryAuthModal({
  open,
  onClose,
  account,
  purchases,
  allItems = [],
  onAuthenticated,
  onLogout,
  onOpenPurchasedItem,
  onBrowseAllPurchases,
  initialMode = 'login',
}: PublicLibraryAuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email OTP reset state
  const [otpSent, setOtpSent] = useState(false);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
      setNotice('');
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
    if (next !== 'forgot') {
      setOtpSent(false);
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const endpoint =
        mode === 'register'
          ? '/api/public-library/auth/register'
          : '/api/public-library/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sessionToken?: string;
        token?: string;
        account?: PublicReaderAccount;
        purchases?: PublicReaderPurchase[];
        error?: string;
      };
      const sessionToken = data.sessionToken || data.token || '';
      if (!res.ok || !data.ok || !sessionToken || !data.account) {
        throw new Error(data.error || 'Could not sign in to Public Library.');
      }
      localStorage.setItem(PUBLIC_LIB_SESSION_KEY, sessionToken);
      onAuthenticated({
        sessionToken,
        account: data.account,
        purchases: data.purchases ?? [],
      });
      setPassword('');
      setError('');
      setNotice('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Enter the email address for your Public Library account.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/public-library/auth/forgot-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        maskedEmail?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not send OTP code.');
      }
      setOtpSent(true);
      setOtpMaskedEmail(data.maskedEmail || cleanEmail);
      setResendCooldown(45);
      setNotice(`We sent a 6-digit verification code to ${data.maskedEmail || cleanEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP code.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyResetOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!otpSent) {
      await handleSendOtp();
      return;
    }
    const cleanOtp = otpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit OTP code from your email.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/public-library/auth/reset-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          otp: cleanOtp,
          newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sessionToken?: string;
        account?: PublicReaderAccount;
        purchases?: PublicReaderPurchase[];
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.sessionToken || !data.account) {
        throw new Error(data.error || 'Could not verify OTP and reset password.');
      }
      localStorage.setItem(PUBLIC_LIB_SESSION_KEY, data.sessionToken);
      onAuthenticated({
        sessionToken: data.sessionToken,
        account: data.account,
        purchases: data.purchases ?? [],
      });
      setOtpSent(false);
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setMode('login');
      setNotice(data.message || 'Password updated and signed in.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mwalimu Hub Library Sign In"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[16px] font-extrabold text-[#0B1E5B] truncate">
              {account
                ? 'My Library Account'
                : mode === 'forgot'
                  ? 'Reset Library Password'
                  : mode === 'register'
                    ? 'Create Library Account'
                    : 'Sign In to Public Library'}
            </h2>
            <p className="text-[11.5px] font-medium text-slate-500">
              {account
                ? 'Your unlocked resources sync across devices.'
                : mode === 'forgot'
                  ? 'Verify your email with a 6-digit OTP code.'
                  : 'Keep your purchased schemes, notes & past papers.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="h-9 w-9 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78dvh] overflow-y-auto">
          {account ? (
            <>
              <div className="rounded-xl bg-[#F1F5F9] border border-slate-200/80 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#0B1E5B] truncate">{account.name}</p>
                  <p className="text-xs font-medium text-slate-600 truncate">{account.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  className="h-9 px-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-600">
                    My Purchases ({purchases.length})
                  </h3>
                  {onBrowseAllPurchases && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onBrowseAllPurchases();
                      }}
                      className="text-xs font-bold text-[#102A72] hover:underline cursor-pointer"
                    >
                      Browse Library
                    </button>
                  )}
                </div>

                {purchases.length === 0 ? (
                  <p className="text-xs font-medium text-slate-500 rounded-xl bg-slate-50 border border-slate-100 p-4 leading-relaxed">
                    No purchases yet. When you unlock any paid scheme, lesson plan, textbook, or past paper with M-Pesa, it will stay saved here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {purchases.map((p) => {
                      const target = allItems.find((r) => r.id === p.resourceId);
                      const statusLabel =
                        p.status === 'verified'
                          ? 'Unlocked'
                          : p.status === 'pending_verification' || p.status === 'pending'
                            ? 'Pending'
                            : 'Failed';
                      const statusColor =
                        p.status === 'verified'
                          ? 'text-emerald-700'
                          : p.status === 'pending_verification' || p.status === 'pending'
                            ? 'text-amber-700'
                            : 'text-rose-700';
                      return (
                        <div
                          key={p.id}
                          className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0F172A] truncate">
                              {p.resourceTitle}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                              KSh {p.amountKes.toLocaleString('en-KE')} ·{' '}
                              <span className={`font-bold ${statusColor}`}>{statusLabel}</span>
                              {p.mpesaReceipt ? ` · ${p.mpesaReceipt}` : ''}
                            </p>
                          </div>
                          {p.status === 'verified' && target && onOpenPurchasedItem && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenPurchasedItem(target);
                              }}
                              className="h-8 px-3 rounded-lg bg-[#102A72] hover:bg-[#0B1E5B] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : mode === 'forgot' ? (
            <form onSubmit={(e) => void handleVerifyResetOtp(e)} className="space-y-3.5">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#102A72] hover:underline cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to Sign In</span>
              </button>

              <div>
                <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                  Account Email
                </label>
                <div className="relative">
                  <Mail
                    className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (otpSent) setOtpSent(false);
                    }}
                    placeholder="you@example.com"
                    className="w-full h-11 !pl-9 pr-3 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                  />
                </div>
              </div>

              {otpSent && (
                <>
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-medium text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Enter the 6-digit OTP sent to <strong>{otpMaskedEmail}</strong> and choose a new password.
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                      6-Digit OTP Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full h-11 px-3 text-center text-base font-extrabold tracking-[0.35em] rounded-xl border border-slate-200 bg-white tabular-nums focus:border-[#102A72] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full h-11 pl-3 pr-10 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                        className="h-9 w-9 rounded-lg absolute right-1 top-1 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {notice && <p className="text-xs font-semibold text-emerald-700">{notice}</p>}
              {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-xl bg-[#102A72] hover:bg-[#0B1E5B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {busy
                      ? 'Please wait…'
                      : otpSent
                        ? 'Verify OTP & Reset Password'
                        : 'Send 6-Digit Reset OTP'}
                  </span>
                </button>

                {otpSent && (
                  <button
                    type="button"
                    disabled={busy || resendCooldown > 0}
                    onClick={() => void handleSendOtp()}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {resendCooldown > 0
                        ? `Resend OTP in ${resendCooldown}s`
                        : 'Resend OTP Code'}
                    </span>
                  </button>
                )}
              </div>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    mode === 'login' ? 'bg-white text-[#0B1E5B] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    mode === 'register' ? 'bg-white text-[#0B1E5B] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
                {mode === 'register' && (
                  <div>
                    <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Jane Wanjiku"
                      className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11.5px] font-bold text-slate-700">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-[11.5px] font-bold text-[#102A72] hover:underline cursor-pointer"
                      >
                        Forgot password? Reset with OTP
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                      className="w-full h-11 pl-3 pr-10 text-sm rounded-xl border border-slate-200 bg-white focus:border-[#102A72] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="h-9 w-9 rounded-lg absolute right-1 top-1 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {notice && <p className="text-xs font-semibold text-emerald-700">{notice}</p>}
                {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-xl bg-[#102A72] hover:bg-[#0B1E5B] text-white text-sm font-bold disabled:opacity-60 cursor-pointer transition-colors"
                >
                  {busy
                    ? 'Please wait…'
                    : mode === 'register'
                      ? 'Create Account'
                      : 'Sign In'}
                </button>
              </form>

              <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                Separate from school login. Use your email to keep purchased resources across all your devices.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
