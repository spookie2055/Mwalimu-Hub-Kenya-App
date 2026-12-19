import { useEffect, useState, type FormEvent } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { callRecoverSave, callRecoverStatus, maskEmail } from '../lib/api';
import { Sheet, SaveButton } from './ui';

const DISMISS_COUNT_KEY_PREFIX = 'mh_staff_email_dismiss_';
const SESSION_SHOWN_KEY_PREFIX = 'mh_staff_email_shown_';
const MAX_REMIND_LATER = 3;

function isStaffRole(role: string | undefined): boolean {
  return role === 'admin' || role === 'head' || role === 'teacher';
}

function getDismissCount(userId: string): number {
  try {
    return Math.max(0, Number.parseInt(window.localStorage.getItem(`${DISMISS_COUNT_KEY_PREFIX}${userId}`) || '0', 10) || 0);
  } catch {
    return 0;
  }
}

function setDismissCount(userId: string, count: number): void {
  try {
    window.localStorage.setItem(`${DISMISS_COUNT_KEY_PREFIX}${userId}`, String(Math.max(0, count)));
  } catch {
    // Ignore storage quota errors
  }
}

function wasShownThisLogin(userId: string): boolean {
  try {
    return window.sessionStorage.getItem(`${SESSION_SHOWN_KEY_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

function markShownThisLogin(userId: string): void {
  try {
    window.sessionStorage.setItem(`${SESSION_SHOWN_KEY_PREFIX}${userId}`, '1');
  } catch {
    // Ignore
  }
}

const listeners = new Set<() => void>();
let cachedMissingEmailUserId: string | null = null;

function notifyBannerListeners() {
  listeners.forEach((fn) => fn());
}

/**
 * Centered modal asking signed-in staff (admin, head, teacher) to save a recovery email
 * via the existing `recover` edge function. Shows once per login; allows "Remind me later"
 * up to 3 times before switching to a persistent top banner on Home.
 */
export function StaffEmailPrompt() {
  const { profile } = useAuth();
  const { showSuccess, showError } = useToast();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const staff = isStaffRole(profile?.role as string | undefined);
  const userId = profile?.id ?? '';

  useEffect(() => {
    if (!staff || !userId) {
      cachedMissingEmailUserId = null;
      notifyBannerListeners();
      return;
    }

    let cancelled = false;
    callRecoverStatus()
      .then((res) => {
        if (cancelled) return;
        if (res.set) {
          cachedMissingEmailUserId = null;
          setDismissCount(userId, 0);
          setOpen(false);
          notifyBannerListeners();
          return;
        }
        cachedMissingEmailUserId = userId;
        notifyBannerListeners();

        const dismissed = getDismissCount(userId);
        if (dismissed < MAX_REMIND_LATER && !wasShownThisLogin(userId)) {
          markShownThisLogin(userId);
          setOpen(true);
        }
      })
      .catch(() => {
        // Never block app if status check fails offline
      });

    return () => {
      cancelled = true;
    };
  }, [staff, userId]);

  useEffect(() => {
    const onOpenRequest = () => {
      if (staff && userId) setOpen(true);
    };
    window.addEventListener('mh:open-staff-email-prompt', onOpenRequest);
    return () => window.removeEventListener('mh:open-staff-email-prompt', onOpenRequest);
  }, [staff, userId]);

  if (!staff || !userId) return null;

  const dismissed = getDismissCount(userId);

  const handleRemindLater = () => {
    const next = Math.min(MAX_REMIND_LATER, dismissed + 1);
    setDismissCount(userId, next);
    setOpen(false);
    notifyBannerListeners();
  };

  const handleSave = async (e?: FormEvent) => {
    e?.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showError('Enter a valid email address.');
      return;
    }
    if (!currentPassword) {
      showError('Enter your current password to confirm.');
      return;
    }
    setSaving(true);
    try {
      const res = await callRecoverSave(cleanEmail, currentPassword);
      cachedMissingEmailUserId = null;
      setDismissCount(userId, 0);
      setOpen(false);
      setCurrentPassword('');
      notifyBannerListeners();
      showSuccess(
        res.message || `Email saved (${maskEmail(res.masked || res.email || cleanEmail)}).`
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not save email.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={handleRemindLater}
      title="Add your email"
      subtitle="Password reset codes & payment receipts"
      maxWidthClass="min-[600px]:max-w-md"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleRemindLater}
            className="btn-tonal !min-h-[42px] !px-4 text-xs"
          >
            {dismissed + 1 >= MAX_REMIND_LATER
              ? 'Remind me later (last time)'
              : `Remind me later (${dismissed}/${MAX_REMIND_LATER})`}
          </button>
          <SaveButton
            saving={saving}
            idleLabel="Save email"
            savingLabel="Saving..."
            onClick={() => void handleSave()}
            className="!min-h-[42px] !px-5 text-xs"
          />
        </div>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5" noValidate>
        <div className="rounded-[14px] bg-[#eef4ff] dark:bg-[#162752] p-3 flex items-start gap-2.5 text-xs font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          <Mail className="h-4 w-4 text-[var(--mh-primary)] shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Add your email. We use it to send password reset codes (OTP) and fee or payment receipts.
          </p>
        </div>

        <div>
          <label htmlFor="staff-email-input" className="mh-label block mb-1">
            Email address
          </label>
          <input
            id="staff-email-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="mh-input w-full text-sm"
            required
          />
        </div>

        <div>
          <label htmlFor="staff-email-password" className="mh-label block mb-1">
            Current password
          </label>
          <input
            id="staff-email-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Confirm your password"
            className="mh-input w-full text-sm"
            required
          />
        </div>
        <p className="text-[11px] font-semibold text-[var(--mh-muted)] flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
          Your email is stored securely and displayed masked in My Account.
        </p>
      </form>
    </Sheet>
  );
}

/**
 * Persistent top banner displayed on Home screen after 3 "Remind me later" dismissals
 * until the staff member saves their email. Never blocks access to the app.
 */
export function StaffEmailBanner() {
  const { profile } = useAuth();
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  if (!profile || !isStaffRole(profile.role as string | undefined)) return null;
  if (cachedMissingEmailUserId !== profile.id) return null;
  if (getDismissCount(profile.id) < MAX_REMIND_LATER) return null;

  return (
    <div
      role="alert"
      className="rounded-[16px] border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-950 dark:text-amber-100"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Mail className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <span>Add your email to receive password reset codes (OTP) and fee receipts.</span>
      </div>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event('mh:open-staff-email-prompt'))}
        className="rounded-full bg-amber-700 text-white px-3 py-1.5 text-xs font-extrabold hover:bg-amber-800 shrink-0"
      >
        Add email
      </button>
    </div>
  );
}
