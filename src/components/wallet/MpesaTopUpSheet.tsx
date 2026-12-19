import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  LogIn,
  Receipt,
  RefreshCw,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { isHeadTeacher } from '../../lib/teachHelpers';
import {
  MISMATCH_SUPPORT_MESSAGE,
  POLL_TIMEOUT_PENDING_MESSAGE,
  WAITING_FOR_PIN_MESSAGE,
  WALLET_MAX_AMOUNT_KES,
  WALLET_MIN_AMOUNT_KES,
  WALLET_POLL_TIMEOUT_MS,
  fetchWalletStatusWithResult,
  formatKes,
  formatWalletFailureReason,
  invokeWalletTopup,
  maskKenyanPhone,
  normalizeWalletPhone,
  pollWalletTxnUntilSettled,
  validateTopUpAmount,
  type FormattedWalletError,
  type WalletTxnRecord,
  type WalletTxnStatus,
} from '../../lib/walletBackend';
import { Pill, SaveButton, Sheet, type PillTone } from '../ui';

type ModalPhase =
  | 'form'
  | 'submitting'
  | 'waiting'
  | 'success'
  | 'cancelled'
  | 'timed_out'
  | 'failed'
  | 'mismatch'
  | 'poll_timeout_pending';

export function getWalletStatusUi(status: WalletTxnStatus): {
  label: string;
  tone: PillTone;
} {
  switch (status) {
    case 'success':
      return { label: 'Success', tone: 'ee' };
    case 'pending':
      return { label: 'Pending', tone: 'me' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'ae' };
    case 'timed_out':
      return { label: 'Timeout', tone: 'ae' };
    case 'mismatch':
      return { label: 'Mismatch', tone: 'be' };
    case 'failed':
      return { label: 'Failed', tone: 'be' };
  }
}

interface MpesaTopUpSheetProps {
  open: boolean;
  onClose: () => void;
  schoolId?: string | null;
  initialAmountKes?: number;
  targetLabel?: string;
  targetWalletId?: string;
  targetAccount?: 'school' | 'teacher';
  targetUserId?: string | null;
  onWalletUpdated?: () => Promise<void> | void;
  onPendingStarted?: (txn: WalletTxnRecord) => void;
}

const QUICK_AMOUNTS = [10, 100, 500, 1000, 5000] as const;

export function MpesaTopUpSheet({
  open,
  onClose,
  schoolId,
  initialAmountKes,
  targetLabel,
  targetWalletId,
  targetAccount,
  targetUserId,
  onWalletUpdated,
  onPendingStarted,
}: MpesaTopUpSheetProps) {
  const {
    activeSchoolId,
    activeSchool,
    schools,
    isPlatformAdmin,
    profile,
    setSelectedSchoolId,
    signOut,
  } = useAuth();
  const effectiveSchoolId =
    schoolId ||
    activeSchoolId ||
    activeSchool?.id ||
    profile?.school_id ||
    (schools.length === 1 ? schools[0].id : null) ||
    null;
  const isHead = isHeadTeacher(profile) || isPlatformAdmin;
  const platformSchoolArg = isPlatformAdmin ? effectiveSchoolId : null;
  const { showError, showSuccess } = useToast();
  const navigate = useNavigate();

  const [amountInput, setAmountInput] = useState('500');
  const [phoneInput, setPhoneInput] = useState('');
  const [formError, setFormError] = useState<FormattedWalletError | null>(null);
  const [statusError, setStatusError] = useState<FormattedWalletError | null>(null);

  const [phase, setPhase] = useState<ModalPhase>('form');
  const [activeTxn, setActiveTxn] = useState<WalletTxnRecord | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [freshBalanceKes, setFreshBalanceKes] = useState<number | null>(null);
  const [manualChecking, setManualChecking] = useState(false);

  const pollAbortRef = useRef<AbortController | null>(null);

  const stopPolling = () => {
    if (pollAbortRef.current) {
      pollAbortRef.current.abort();
      pollAbortRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      if (initialAmountKes && Number.isFinite(initialAmountKes) && initialAmountKes >= 1) {
        setAmountInput(String(Math.min(WALLET_MAX_AMOUNT_KES, Math.round(initialAmountKes))));
      }
      setFormError(null);
      setStatusError(null);
      setPhase('form');
      setActiveTxn(null);
      setElapsedMs(0);
      setFreshBalanceKes(null);
      setManualChecking(false);
    } else {
      stopPolling();
    }
    return () => {
      stopPolling();
    };
  }, [open, initialAmountKes]);

  const phonePreview = useMemo(() => {
    const trimmed = phoneInput.trim();
    if (!trimmed) return null;
    const check = normalizeWalletPhone(trimmed);
    return check.ok
      ? { valid: true as const, masked: maskKenyanPhone(check.phone) }
      : { valid: false as const, message: check.message };
  }, [phoneInput]);

  const remainingSeconds = Math.max(
    0,
    Math.ceil((WALLET_POLL_TIMEOUT_MS - elapsedMs) / 1000)
  );

  const handleSignInRedirect = async () => {
    stopPolling();
    await signOut().catch(() => {});
    onClose();
    navigate('/login');
  };

  const applyTerminalTxn = async (finalTxn: WalletTxnRecord, balanceFromSnapshot?: number | null) => {
    setActiveTxn(finalTxn);

    if (finalTxn.status === 'success') {
      if (typeof balanceFromSnapshot === 'number' && Number.isFinite(balanceFromSnapshot)) {
        setFreshBalanceKes(balanceFromSnapshot);
      } else {
        const statusRes = await fetchWalletStatusWithResult({
          ...(platformSchoolArg ? { school: platformSchoolArg } : {}),
          isPlatformAdmin,
        });
        if (statusRes.ok) {
          setFreshBalanceKes(statusRes.statusData.balance);
        }
      }
      setPhase('success');
      const addedText = `${formatKes(finalTxn.amountKes)} added`;
      showSuccess(
        finalTxn.receipt ? `${addedText} · Receipt ${finalTxn.receipt}` : addedText
      );
      await onWalletUpdated?.();
      return;
    }

    if (finalTxn.status === 'cancelled') {
      setPhase('cancelled');
    } else if (finalTxn.status === 'timed_out') {
      setPhase('timed_out');
    } else if (finalTxn.status === 'mismatch') {
      setPhase('mismatch');
    } else {
      setPhase('failed');
    }
    await onWalletUpdated?.();
  };

  const beginPolling = async (txn: WalletTxnRecord, schoolOverride?: string | null) => {
    stopPolling();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    setPhase('waiting');
    setActiveTxn(txn);
    setElapsedMs(0);
    setStatusError(null);

    const txnId = txn.id;
    if (!txnId) {
      setPhase('poll_timeout_pending');
      return;
    }

    const result = await pollWalletTxnUntilSettled({
      txnId,
      school: schoolOverride !== undefined ? schoolOverride : platformSchoolArg,
      isPlatformAdmin,
      signal: controller.signal,
      onTick: (latestTxn, elapsed) => {
        setElapsedMs(elapsed);
        if (latestTxn) {
          setActiveTxn(latestTxn);
        }
      },
    });

    if (controller.signal.aborted || result.outcome === 'aborted') {
      return;
    }

    if (result.outcome === 'auth_error') {
      setPhase('form');
      setFormError(result.formatted);
      return;
    }

    if (result.outcome === 'timed_out_pending') {
      if (result.txn) setActiveTxn(result.txn);
      setPhase('poll_timeout_pending');
      await onWalletUpdated?.();
      return;
    }

    await applyTerminalTxn(result.txn, result.snapshot?.balance ?? null);
  };

  const handleManualCheckStatus = async () => {
    const txnId = activeTxn?.id;
    if (!txnId || manualChecking) return;
    setManualChecking(true);
    setStatusError(null);
    try {
      const result = await fetchWalletStatusWithResult({
        txn: txnId,
        ...(platformSchoolArg ? { school: platformSchoolArg } : {}),
        isPlatformAdmin,
      });

      if (!result.ok) {
        setStatusError(result.formatted);
        showError(result.formatted.message);
        return;
      }

      const statusRes = result.statusData;
      setFreshBalanceKes(statusRes.balance);
      const matched =
        statusRes.transactions.find((t) => t.id === txnId) ||
        statusRes.recentTopups.find((t) => t.id === txnId) ||
        null;

      if (matched && matched.status !== 'pending') {
        await applyTerminalTxn(matched, statusRes.balance);
        return;
      }

      if (statusRes.checked === 'success') {
        const synthesized: WalletTxnRecord = {
          ...(matched ?? activeTxn),
          status: 'success',
          rawStatus: 'success',
        };
        await applyTerminalTxn(synthesized, statusRes.balance);
        return;
      }

      if (statusRes.checked === 'failed') {
        const synthesized: WalletTxnRecord = {
          ...(matched ?? activeTxn),
          status: 'failed',
          rawStatus: 'failed',
        };
        await applyTerminalTxn(synthesized, statusRes.balance);
        return;
      }

      if (matched) {
        setActiveTxn(matched);
      }
      await onWalletUpdated?.();
    } finally {
      setManualChecking(false);
    }
  };

  const submitTopup = async (schoolOverride?: string | null) => {
    setFormError(null);

    const amountCheck = validateTopUpAmount(amountInput);
    if (!amountCheck.ok) {
      setFormError({
        message: amountCheck.message,
        requiresSignIn: false,
        requiresSchoolPicker: false,
        isNetworkError: false,
        status: 400,
        code: 'bad_amount',
      });
      return;
    }

    const phoneCheck = normalizeWalletPhone(phoneInput);
    if (!phoneCheck.ok) {
      setFormError({
        message: phoneCheck.message,
        requiresSignIn: false,
        requiresSchoolPicker: false,
        isNetworkError: false,
        status: 400,
        code: 'bad_phone',
      });
      return;
    }

    const chosenSchool =
      schoolOverride !== undefined ? schoolOverride : platformSchoolArg;

    setPhase('submitting');
    const res = await invokeWalletTopup({
      amount: amountCheck.amount,
      phone: phoneCheck.phone,
      ...(isPlatformAdmin && chosenSchool ? { school: chosenSchool } : {}),
      ...(isPlatformAdmin && targetAccount ? { account: targetAccount } : {}),
      ...(isPlatformAdmin && targetUserId ? { targetUserId } : {}),
      isPlatformAdmin,
    });

    if (!res.ok) {
      setPhase('form');
      setFormError(res.formatted);
      showError(res.message);
      return;
    }

    onPendingStarted?.(res.txn);
    await onWalletUpdated?.();
    await beginPolling(res.txn, chosenSchool);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitTopup();
  };

  const handleSafeClose = () => {
    stopPolling();
    onClose();
  };

  const resetToForm = () => {
    stopPolling();
    setPhase('form');
    setFormError(null);
    setStatusError(null);
    setActiveTxn(null);
    setElapsedMs(0);
    setFreshBalanceKes(null);
    setManualChecking(false);
  };

  const sheetSubtitle = targetLabel
    ? `${targetLabel}${targetWalletId ? ` · ID: ${targetWalletId}` : ''} · M-Pesa STK Push`
    : isHead
      ? activeSchool?.name
        ? `M-Pesa STK Push · ${activeSchool.name} · KES 1 to KES 250,000`
        : 'School Wallet · M-Pesa STK Push · KES 1 to KES 250,000'
      : 'My Wallet · M-Pesa STK Push · KES 1 to KES 250,000';

  return (
    <Sheet
      open={open}
      onClose={handleSafeClose}
      title="Top up with M-Pesa"
      subtitle={sheetSubtitle}
    >
      {phase === 'form' || phase === 'submitting' ? (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formError && (
            <div
              role="alert"
              className="rounded-[16px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 px-3.5 py-3 space-y-2.5"
            >
              <div className="flex items-start gap-2 text-xs font-bold text-[var(--mh-be)]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p>{formError.message}</p>
                  {formError.supportCodeLine && (
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                      {formError.supportCodeLine}
                    </p>
                  )}
                </div>
              </div>

              {formError.requiresSignIn && (
                <button
                  type="button"
                  onClick={() => void handleSignInRedirect()}
                  className="btn-primary !min-h-[40px] !px-4 text-xs inline-flex items-center gap-1.5"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign in</span>
                </button>
              )}

              {formError.requiresSchoolPicker && isPlatformAdmin && (
                <div className="space-y-1.5">
                  <label htmlFor="topup-school-picker" className="mh-label block">
                    Choose school
                  </label>
                  <select
                    id="topup-school-picker"
                    value={effectiveSchoolId ?? ''}
                    onChange={(e) => {
                      const uuid = e.target.value;
                      if (!uuid) return;
                      setSelectedSchoolId(uuid);
                      void submitTopup(uuid);
                    }}
                    className="w-full !min-h-[42px] !text-xs"
                  >
                    <option value="">Select a school...</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name || s.id}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Amount Presets & Input */}
          <div className="space-y-2">
            <label htmlFor="wallet-topup-amount" className="mh-label block">
              Amount (Whole KES · 1 to 250,000)
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {QUICK_AMOUNTS.map((preset) => {
                const selected = Number(amountInput) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={phase === 'submitting'}
                    onClick={() => {
                      setAmountInput(String(preset));
                      setFormError(null);
                    }}
                    className={`min-h-[40px] px-1.5 rounded-[12px] num text-xs font-extrabold transition ${
                      selected
                        ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                        : 'bg-[var(--mh-bg)] dark:bg-white/5 border border-[var(--mh-line)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                    }`}
                  >
                    {preset.toLocaleString('en-KE')}
                  </button>
                );
              })}
            </div>
            <input
              id="wallet-topup-amount"
              type="number"
              inputMode="numeric"
              min={WALLET_MIN_AMOUNT_KES}
              max={WALLET_MAX_AMOUNT_KES}
              step={1}
              required
              disabled={phase === 'submitting'}
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g. 500"
              className="w-full num font-bold"
            />
          </div>

          {/* Kenyan Phone Input */}
          <div className="space-y-1.5">
            <label htmlFor="wallet-topup-phone" className="mh-label block">
              M-Pesa Mobile Number
            </label>
            <input
              id="wallet-topup-phone"
              type="tel"
              inputMode="tel"
              required
              disabled={phase === 'submitting'}
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="0712345678 or 254712345678"
              className="w-full num"
            />
            {phonePreview && (
              <p
                className={`text-[11px] font-bold px-1 ${
                  phonePreview.valid ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-muted)]'
                }`}
              >
                {phonePreview.valid
                  ? `Valid Kenyan number · Shown in lists as ${phonePreview.masked}`
                  : phonePreview.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-[auto_1fr] gap-2.5 pt-2">
            <button
              type="button"
              disabled={phase === 'submitting'}
              onClick={handleSafeClose}
              className="btn-tonal !min-h-[48px] !px-4"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={phase === 'submitting'}
              idleLabel="Send M-Pesa prompt"
              savingLabel="Sending prompt..."
              className="w-full"
            />
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {phase === 'waiting' && (
            <div className="rounded-[20px] bg-[var(--mh-me-bg)] border border-[var(--mh-primary)]/20 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <span className="h-11 w-11 rounded-[14px] bg-[var(--mh-primary)] text-white inline-flex items-center justify-center shrink-0">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Waiting for payment
                    </h3>
                    <Pill tone="me">Pending</Pill>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[var(--mh-primary)]">
                    {WAITING_FOR_PIN_MESSAGE}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-[14px] bg-[var(--mh-surface-solid)]/80 border border-[var(--mh-line)] p-3 text-xs">
                <div>
                  <span className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)] block">
                    Amount
                  </span>
                  <span className="font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {formatKes(activeTxn?.amountKes ?? Number(amountInput))}
                  </span>
                </div>
                <div>
                  <span className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)] block">
                    Phone
                  </span>
                  <span className="font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {activeTxn?.phoneMasked || maskKenyanPhone(phoneInput)}
                  </span>
                </div>
              </div>

              <p className="text-[11px] font-semibold text-[var(--mh-muted)] flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Checking confirmation every 3 seconds · {remainingSeconds}s remaining</span>
              </p>
            </div>
          )}

          {phase === 'poll_timeout_pending' && (
            <div className="rounded-[20px] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <span className="h-11 w-11 rounded-[14px] bg-[var(--mh-ae)] text-white inline-flex items-center justify-center shrink-0">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Waiting for M-Pesa confirmation
                    </h3>
                    <Pill tone="ae">Pending</Pill>
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-[var(--mh-text)] leading-relaxed">
                    {POLL_TIMEOUT_PENDING_MESSAGE}
                  </p>
                </div>
              </div>
              {activeTxn && (
                <p className="text-[11px] font-bold text-[var(--mh-muted)] num">
                  {formatKes(activeTxn.amountKes)} · {activeTxn.phoneMasked}
                </p>
              )}
              {statusError && (
                <div className="rounded-[12px] bg-[var(--mh-be-bg)] px-3 py-2 text-xs font-bold text-[var(--mh-be)] space-y-1.5">
                  <p>{statusError.message}</p>
                  {statusError.supportCodeLine && (
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                      {statusError.supportCodeLine}
                    </p>
                  )}
                  {statusError.requiresSignIn && (
                    <button
                      type="button"
                      onClick={() => void handleSignInRedirect()}
                      className="btn-primary !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign in</span>
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={manualChecking || !activeTxn?.id}
                onClick={() => void handleManualCheckStatus()}
                className="btn-tonal w-full !min-h-[44px] !text-xs inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw
                  className={`h-4 w-4 ${manualChecking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{manualChecking ? 'Checking status...' : 'Check status'}</span>
              </button>
            </div>
          )}

          {phase === 'success' && activeTxn && (
            <div className="rounded-[20px] bg-[var(--mh-ee-bg)] border border-[var(--mh-ee)]/25 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <span className="h-11 w-11 rounded-[14px] bg-[var(--mh-ee)] text-white inline-flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-ee)]">
                      {formatKes(activeTxn.amountKes)} added
                    </h3>
                    <Pill tone="ee">Success</Pill>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Confirmed in your {isHead ? 'school wallet' : 'personal wallet'}.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-[14px] bg-[var(--mh-surface-solid)]/85 border border-[var(--mh-line)] p-3 text-xs">
                <div>
                  <span className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)] flex items-center gap-1">
                    <Receipt className="h-3 w-3" aria-hidden="true" /> M-Pesa Receipt
                  </span>
                  <span className="font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {activeTxn.receipt || 'Confirmed'}
                  </span>
                </div>
                <div>
                  <span className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)] block">
                    Wallet Balance
                  </span>
                  <span className="font-extrabold num text-[var(--mh-ee)]">
                    {freshBalanceKes !== null ? formatKes(freshBalanceKes) : 'Updated'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {phase === 'cancelled' && (
            <div className="rounded-[20px] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 p-4 space-y-2">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-ae)] text-white inline-flex items-center justify-center shrink-0">
                  <XCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Payment cancelled
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                    {activeTxn?.resultDesc ||
                      'The M-Pesa prompt was cancelled on the phone. No money was added.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {phase === 'timed_out' && (
            <div className="rounded-[20px] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 p-4 space-y-2">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-ae)] text-white inline-flex items-center justify-center shrink-0">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    M-Pesa prompt timed out
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                    {activeTxn?.resultDesc ||
                      'Your PIN was not entered before the prompt timed out. You can try again below.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {phase === 'failed' && (
            <div className="rounded-[20px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 p-4 space-y-2">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-be)] text-white inline-flex items-center justify-center shrink-0">
                  <XCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-be)]">
                    Payment failed
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-text)] leading-relaxed">
                    {formatWalletFailureReason(activeTxn?.resultDesc ?? activeTxn?.failureReason)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {phase === 'mismatch' && (
            <div className="rounded-[20px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/30 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-be)] text-white inline-flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-be)]">
                      Payment mismatch
                    </h3>
                    <Pill tone="be">Action needed</Pill>
                  </div>
                  <p className="text-xs font-semibold text-[var(--mh-text)] leading-relaxed">
                    {activeTxn?.resultDesc || MISMATCH_SUPPORT_MESSAGE}
                  </p>
                  {activeTxn?.receipt && (
                    <p className="text-xs font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)] pt-1">
                      Receipt: {activeTxn.receipt}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleSafeClose();
                  navigate('/teach/support');
                }}
                className="btn-tonal w-full !min-h-[42px] !text-xs inline-flex items-center justify-center gap-1.5"
              >
                <LifeBuoy className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>Open Support Centre</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            {(phase === 'cancelled' ||
              phase === 'timed_out' ||
              phase === 'failed' ||
              phase === 'poll_timeout_pending') && (
              <button
                type="button"
                onClick={resetToForm}
                className="btn-tonal !min-h-[46px] !px-4 text-xs"
              >
                Try again
              </button>
            )}
            <button
              type="button"
              onClick={handleSafeClose}
              className="btn-primary !min-h-[46px] !px-5 text-xs"
            >
              {phase === 'waiting' ? 'Keep waiting in background' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
