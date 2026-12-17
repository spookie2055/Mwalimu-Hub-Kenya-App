import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  Receipt,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getActiveSchoolId } from '../../lib/docs';
import { verifyMpesaTopUp } from '../../lib/smsWallet';
import {
  MISMATCH_SUPPORT_MESSAGE,
  POLL_TIMEOUT_PENDING_MESSAGE,
  WAITING_FOR_PIN_MESSAGE,
  WALLET_MAX_AMOUNT_KES,
  WALLET_MIN_AMOUNT_KES,
  WALLET_POLL_TIMEOUT_MS,
  fetchServerWalletFallback,
  fetchWalletBalance,
  fetchWalletTxnById,
  formatKes,
  formatWalletFailureReason,
  invokeWalletTopup,
  maskKenyanPhone,
  normalizeWalletPhone,
  pollWalletTxnUntilSettled,
  validateTopUpAmount,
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
      return { label: 'Timed out', tone: 'ae' };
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
  onWalletUpdated?: () => Promise<void> | void;
  onPendingStarted?: (txn: WalletTxnRecord) => void;
}

const QUICK_AMOUNTS = [10, 100, 500, 1000, 5000] as const;

export function MpesaTopUpSheet({
  open,
  onClose,
  schoolId,
  initialAmountKes,
  onWalletUpdated,
  onPendingStarted,
}: MpesaTopUpSheetProps) {
  const { activeSchoolId, activeSchool, schools, isPlatformAdmin, profile } = useAuth();
  const effectiveSchoolId =
    schoolId ||
    activeSchoolId ||
    activeSchool?.id ||
    profile?.school_id ||
    getActiveSchoolId() ||
    (schools.length === 1 ? schools[0].id : null) ||
    null;
  const isAdmin = isPlatformAdmin || profile?.role === 'admin';
  const { showError, showSuccess } = useToast();
  const navigate = useNavigate();

  const [amountInput, setAmountInput] = useState('500');
  const [phoneInput, setPhoneInput] = useState('');
  const [refInput, setRefInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [phase, setPhase] = useState<ModalPhase>('form');
  const [activeTxn, setActiveTxn] = useState<WalletTxnRecord | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [freshBalanceKes, setFreshBalanceKes] = useState<number | null>(null);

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
      setPhase('form');
      setActiveTxn(null);
      setElapsedMs(0);
      setFreshBalanceKes(null);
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
    return check.ok ? { valid: true as const, masked: maskKenyanPhone(check.phone) } : { valid: false as const, message: check.message };
  }, [phoneInput]);

  const remainingSeconds = Math.max(
    0,
    Math.ceil((WALLET_POLL_TIMEOUT_MS - elapsedMs) / 1000)
  );

  const beginPolling = async (txn: WalletTxnRecord) => {
    stopPolling();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    setPhase('waiting');
    setActiveTxn(txn);
    setElapsedMs(0);

    const pollKey = txn.id || txn.checkoutRequestId || '';
    if (!pollKey) {
      setPhase('poll_timeout_pending');
      return;
    }

    const verifiedServerBalanceRef = { value: null as number | null };
    const pollFetchTxn = async (txnId: string): Promise<WalletTxnRecord | null> => {
      try {
        const sbRow = await fetchWalletTxnById(txnId, txn.checkoutRequestId);
        if (sbRow) return sbRow;
      } catch {
        // Fall through for Platform Admin cross-school verification
      }
      if (
        effectiveSchoolId &&
        !(typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub')
      ) {
        if (txn.checkoutRequestId) {
          try {
            const verified = await verifyMpesaTopUp(txn.checkoutRequestId, effectiveSchoolId);
            if (verified.status === 'completed') {
              verifiedServerBalanceRef.value = verified.balanceKes;
              setFreshBalanceKes(verified.balanceKes);
              return { ...txn, status: 'success', rawStatus: 'completed' };
            }
            if (verified.status === 'failed') {
              return {
                ...txn,
                status: 'failed',
                rawStatus: 'failed',
                failureReason: verified.message,
              };
            }
          } catch {
            // Continue polling
          }
        }
        if (isAdmin) {
          const srv = await fetchServerWalletFallback(effectiveSchoolId).catch(() => null);
          const match = srv?.txns.find((item) => item.id === txnId);
          if (match) return match;
        }
      }
      return null;
    };

    const result = await pollWalletTxnUntilSettled({
      txnId: pollKey,
      signal: controller.signal,
      fetchTxn: pollFetchTxn,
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

    if (result.outcome === 'timed_out_pending') {
      if (result.txn) setActiveTxn(result.txn);
      setPhase('poll_timeout_pending');
      await onWalletUpdated?.();
      return;
    }

    const finalTxn = result.txn;
    setActiveTxn(finalTxn);

    if (finalTxn.status === 'success') {
      if (verifiedServerBalanceRef.value !== null) {
        setFreshBalanceKes(verifiedServerBalanceRef.value);
      } else {
        // Read fresh balance directly from `wallet_balances` view (or server fallback)
        try {
          const balance = await fetchWalletBalance(effectiveSchoolId);
          if (balance.hasRow) {
            setFreshBalanceKes(balance.balanceKes);
          } else if (effectiveSchoolId) {
            const srv = await fetchServerWalletFallback(effectiveSchoolId).catch(() => null);
            setFreshBalanceKes(srv ? srv.balance.balanceKes : balance.balanceKes);
          } else {
            setFreshBalanceKes(balance.balanceKes);
          }
        } catch {
          if (effectiveSchoolId) {
            const srv = await fetchServerWalletFallback(effectiveSchoolId).catch(() => null);
            setFreshBalanceKes(srv ? srv.balance.balanceKes : null);
          } else {
            setFreshBalanceKes(null);
          }
        }
      }
      setPhase('success');
      showSuccess(
        finalTxn.receipt
          ? `Wallet topped up (${formatKes(finalTxn.amountKes)}) · Receipt ${finalTxn.receipt}`
          : `Wallet topped up (${formatKes(finalTxn.amountKes)})`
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const amountCheck = validateTopUpAmount(amountInput);
    if (!amountCheck.ok) {
      setFormError(amountCheck.message);
      return;
    }

    const phoneCheck = normalizeWalletPhone(phoneInput);
    if (!phoneCheck.ok) {
      setFormError(phoneCheck.message);
      return;
    }

    if (isAdmin && !effectiveSchoolId) {
      setFormError('Select a school first before topping up its wallet.');
      return;
    }

    setPhase('submitting');
    const res = await invokeWalletTopup({
      amount: amountCheck.amount,
      phone: phoneCheck.phone,
      ref: refInput.trim() || undefined,
      schoolId: effectiveSchoolId,
      isAdmin,
    });

    if (!res.ok) {
      setPhase('form');
      setFormError(res.message);
      showError(res.message);
      return;
    }

    onPendingStarted?.(res.txn);
    await onWalletUpdated?.();
    if (res.txn.status !== 'pending') {
      setActiveTxn(res.txn);
      if (res.txn.status === 'cancelled') setPhase('cancelled');
      else if (res.txn.status === 'timed_out') setPhase('timed_out');
      else if (res.txn.status === 'mismatch') setPhase('mismatch');
      else if (res.txn.status === 'failed') setPhase('failed');
      else await beginPolling(res.txn);
      return;
    }
    await beginPolling(res.txn);
  };

  const handleSafeClose = () => {
    stopPolling();
    onClose();
  };

  const resetToForm = () => {
    stopPolling();
    setPhase('form');
    setFormError(null);
    setActiveTxn(null);
    setElapsedMs(0);
    setFreshBalanceKes(null);
  };

  const sheetSubtitle = activeSchool?.name
    ? `Safaricom STK Push · ${activeSchool.name} · KSh 1 to KSh 250,000`
    : 'Safaricom STK Push · KSh 1 to KSh 250,000';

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
              className="rounded-[16px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 px-3.5 py-3 text-xs font-bold text-[var(--mh-be)] flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {/* Amount Presets & Input */}
          <div className="space-y-2">
            <label htmlFor="wallet-topup-amount" className="mh-label block">
              Amount (Whole KSh · 1 to 250,000)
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
              placeholder="0712 345 678, 0112 345 678, or +254712345678"
              className="w-full num"
            />
            {phonePreview && (
              <p
                className={`text-[11px] font-bold px-1 ${
                  phonePreview.valid ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-muted)]'
                }`}
              >
                {phonePreview.valid
                  ? `Valid Kenyan number · Displayed as ${phonePreview.masked}`
                  : phonePreview.message}
              </p>
            )}
          </div>

          {/* Optional Short Reference */}
          <div className="space-y-1.5">
            <label htmlFor="wallet-topup-ref" className="mh-label block">
              Reference (optional)
            </label>
            <input
              id="wallet-topup-ref"
              type="text"
              maxLength={32}
              disabled={phase === 'submitting'}
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              placeholder="e.g. Term3-SMS"
              className="w-full"
            />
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
              savingLabel="Sending STK push..."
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
                      Still pending confirmation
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
                  {formatKes(activeTxn.amountKes)} · {activeTxn.phoneMasked} · Kept in pending list
                </p>
              )}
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
                      Top-up confirmed
                    </h3>
                    <Pill tone="ee">Success</Pill>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {formatKes(activeTxn.amountKes)} credited to your school wallet.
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
                    New Balance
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
                    The M-Pesa prompt was cancelled on the phone. No money was added to the wallet.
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
                    Your PIN was not entered before Safaricom closed the prompt. You can send a new prompt below.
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
                    {formatWalletFailureReason(activeTxn?.failureReason)}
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
                    {MISMATCH_SUPPORT_MESSAGE}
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
