import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Gift,
  LifeBuoy,
  LogIn,
  Plus,
  Receipt,
  RefreshCw,
  Share2,
  ShieldAlert,
  Smartphone,
  Store,
  Ticket,
  Wallet,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  ConfirmSheet,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Skeleton,
  type PillTone,
} from '../../components/ui';
import { MpesaTopUpSheet, getWalletStatusUi } from '../../components/wallet/MpesaTopUpSheet';
import { SellerWalletPanel } from '../../components/wallet/SellerWalletPanel';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatShortDate } from '../../lib/learnHelpers';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { isHeadTeacher } from '../../lib/teachHelpers';
import {
  COUPON_DEFAULT_DAYS,
  COUPON_MAX_DAYS,
  COUPON_MAX_NOTE_LENGTH,
  COUPON_MIN_DAYS,
  POLL_TIMEOUT_PENDING_MESSAGE,
  WALLET_MAX_AMOUNT_KES,
  WALLET_MIN_AMOUNT_KES,
  fetchWalletStatusWithResult,
  formatCouponHint,
  formatKes,
  formatWalletFailureReason,
  formatWalletTxnKindLabel,
  issueWalletCoupon,
  normalizeCouponCodeInput,
  redeemWalletCoupon,
  revokeWalletCoupon,
  type FormattedWalletError,
  type WalletCouponRecord,
  type WalletStatusResponse,
  type WalletTxnRecord,
} from '../../lib/walletBackend';
import {
  buildWalletStatementCsv,
  generateWalletId,
  triggerCsvDownload,
} from '../../lib/walletStatements';
import { downloadInvoicePdf } from '../../lib/invoicePdf';
import {
  calculateServiceChargeBreakdown,
  formatKesDecimal,
  type MonetisationInvoice,
  type ServicePricingConfig,
} from '../../lib/monetisation';
import { fetchInvoices, fetchPricingCatalogue } from '../../lib/monetisationApi';
import type { UserProfile } from '../../types/app';

function getCouponStatusUi(status: string): { label: string; tone: PillTone } {
  switch (status.toLowerCase()) {
    case 'active':
      return { label: 'Active', tone: 'ee' };
    case 'redeemed':
      return { label: 'Redeemed', tone: 'me' };
    case 'expired':
      return { label: 'Expired', tone: 'ae' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'be' };
    default:
      return { label: status || 'Unknown', tone: 'neutral' };
  }
}

export function TeachWalletScreen() {
  const {
    profile,
    activeSchoolId,
    activeSchool,
    schools,
    isPlatformAdmin,
    setSelectedSchoolId,
    signOut,
  } = useAuth();
  const navigate = useNavigate();
  const { showError, showSuccess } = useToast();

  const isStudent = !profile || profile.role === 'student';
  const defaultIsHead = isHeadTeacher(profile) || isPlatformAdmin;
  const effectiveSchoolId =
    activeSchoolId ||
    activeSchool?.id ||
    profile?.school_id ||
    (schools.length === 1 ? schools[0].id : null) ||
    null;
  const platformSchoolArg = isPlatformAdmin ? effectiveSchoolId : null;

  const [statusData, setStatusData] = useState<WalletStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState<FormattedWalletError | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [checkingTxnId, setCheckingTxnId] = useState<string | null>(null);
  const [walletSection, setWalletSection] = useState<'main' | 'seller'>('main');

  // Staff list for head teacher coupon recipient picker & admin wallet selector
  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  // Admin target wallet selector: 'school' or teacher profile ID
  const [adminSelectedTarget, setAdminSelectedTarget] = useState<string>('school');
  const [copiedWalletId, setCopiedWalletId] = useState(false);
  const [servicePricing, setServicePricing] = useState<ServicePricingConfig[]>([]);
  const [walletInvoices, setWalletInvoices] = useState<MonetisationInvoice[]>([]);

  // Head Teacher: Create Coupon form + one-time code reveal (ephemeral memory only)
  const [createCouponOpen, setCreateCouponOpen] = useState(false);
  const [couponAmount, setCouponAmount] = useState('');
  const [couponRecipientId, setCouponRecipientId] = useState('');
  const [couponNote, setCouponNote] = useState('');
  const [couponDays, setCouponDays] = useState(String(COUPON_DEFAULT_DAYS));
  const [creatingCoupon, setCreatingCoupon] = useState(false);
  const [couponFormError, setCouponFormError] = useState<FormattedWalletError | null>(null);
  const [issuedCodeOnce, setIssuedCodeOnce] = useState<{
    code: string;
    amount: number;
    expiresAt: string | null;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Head Teacher: Cancel (revoke) coupon confirmation state
  const [revokeTarget, setRevokeTarget] = useState<WalletCouponRecord | null>(null);
  const [revokingCoupon, setRevokingCoupon] = useState(false);

  // Teacher: Redeem coupon state
  const [redeemCodeInput, setRedeemCodeInput] = useState('');
  const [redeemingCoupon, setRedeemingCoupon] = useState(false);
  const [redeemError, setRedeemError] = useState<FormattedWalletError | null>(null);
  const [redeemSuccessText, setRedeemSuccessText] = useState<string | null>(null);

  const isHead = statusData ? statusData.account === 'school' : defaultIsHead;
  const adminTargetTeacher = useMemo(
    () =>
      isPlatformAdmin && adminSelectedTarget !== 'school'
        ? staffList.find((m) => m.id === adminSelectedTarget) ?? null
        : null,
    [isPlatformAdmin, adminSelectedTarget, staffList]
  );
  const activeWalletId = useMemo(() => {
    if (adminTargetTeacher) return generateWalletId('teacher', adminTargetTeacher.id);
    if (isHead) return generateWalletId('school', effectiveSchoolId || 'school');
    return generateWalletId('teacher', profile?.id || 'me');
  }, [adminTargetTeacher, isHead, effectiveSchoolId, profile?.id]);
  const activeWalletLabel = adminTargetTeacher
    ? `${adminTargetTeacher.name || adminTargetTeacher.username} (Teacher Wallet)`
    : isHead
      ? `${activeSchool?.name || 'School'} Wallet`
      : 'My Personal Wallet';

  const handleCopyWalletId = async () => {
    try {
      await navigator.clipboard.writeText(activeWalletId);
      setCopiedWalletId(true);
      showSuccess(`Wallet ID ${activeWalletId} copied`);
      window.setTimeout(() => setCopiedWalletId(false), 1800);
    } catch {
      showError('Could not copy automatically. Select the Wallet ID manually.');
    }
  };

  useEffect(() => {
    if (isStudent) return;
    let active = true;
    Promise.all([
      fetchPricingCatalogue().catch(() => null),
      fetchInvoices({ schoolId: effectiveSchoolId }).catch(() => null),
    ]).then(([pricingRes, invRes]) => {
      if (!active) return;
      if (pricingRes?.pricing) {
        setServicePricing(pricingRes.pricing.filter((p) => p.isActive));
      }
      if (invRes?.invoices) {
        setWalletInvoices(invRes.invoices);
      }
    });
    return () => {
      active = false;
    };
  }, [isStudent, effectiveSchoolId, statusData?.balance]);

  const handleDownloadStatement = () => {
    const csv = buildWalletStatementCsv({
      walletId: activeWalletId,
      walletLabel: activeWalletLabel,
      schoolName: activeSchool?.name || 'Mwalimu Hub School',
      balanceKes: statusData?.balance ?? 0,
      transactions,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`statement-${activeWalletId}-${stamp}.csv`, csv);
    showSuccess(`Statement downloaded (${activeWalletId})`);
  };

  const handleSignInClick = async () => {
    await signOut().catch(() => {});
    navigate('/login');
  };

  const loadWalletStatus = useCallback(
    async (schoolOverride?: string | null) => {
      if (isStudent) {
        setLoading(false);
        return;
      }
      const chosenSchool =
        schoolOverride !== undefined ? schoolOverride : platformSchoolArg;

      setLoading(true);
      setErrorInfo(null);
      const res = await fetchWalletStatusWithResult({
        ...(chosenSchool ? { school: chosenSchool } : {}),
        ...(adminTargetTeacher
          ? { account: 'teacher' as const, targetUserId: adminTargetTeacher.id }
          : isPlatformAdmin
            ? { account: 'school' as const }
            : {}),
        isPlatformAdmin,
      });
      setLoading(false);

      if (!res.ok) {
        setErrorInfo(res.formatted);
        return;
      }

      setErrorInfo(null);
      setStatusData(res.statusData);

      // Automatically reconcile pending M-Pesa top-ups once per load in case Daraja confirmed
      // after the sheet closed or callback was delayed.
      const pendingToCheck = (res.statusData.transactions ?? [])
        .filter((tx) => tx.status === 'pending' && tx.kind === 'topup' && tx.id)
        .slice(0, 3);
      if (pendingToCheck.length > 0) {
        void Promise.all(
          pendingToCheck.map((tx) =>
            fetchWalletStatusWithResult({
              txn: tx.id,
              ...(chosenSchool ? { school: chosenSchool } : {}),
              ...(adminTargetTeacher
                ? { account: 'teacher' as const, targetUserId: adminTargetTeacher.id }
                : isPlatformAdmin
                  ? { account: 'school' as const }
                  : {}),
              isPlatformAdmin,
            }).catch(() => null)
          )
        ).then((results) => {
          const latestOk = results.reverse().find((r) => r && r.ok);
          if (latestOk && latestOk.ok) {
            setStatusData(latestOk.statusData);
          }
        });
      }
    },
    [isStudent, platformSchoolArg, isPlatformAdmin, adminTargetTeacher]
  );

  useEffect(() => {
    void loadWalletStatus();
  }, [loadWalletStatus]);

  useEffect(() => {
    if (!defaultIsHead || !effectiveSchoolId) {
      setStaffList([]);
      return;
    }
    let active = true;
    fetchAllRows<UserProfile>((from, to) =>
      supabase
        .from('profiles')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .eq('role', 'teacher')
        .range(from, to)
    )
      .then((rows) => {
        if (!active) return;
        const sorted = [...rows].sort((a, b) =>
          (a.name || a.username).localeCompare(b.name || b.username)
        );
        setStaffList(sorted);
      })
      .catch(() => {
        if (active) setStaffList([]);
      });
    return () => {
      active = false;
    };
  }, [defaultIsHead, effectiveSchoolId]);

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of staffList) {
      map.set(member.id, member.name || member.username);
    }
    return map;
  }, [staffList]);

  const transactions = statusData?.transactions ?? [];
  const coupons = statusData?.coupons ?? [];
  const pendingTxns = useMemo(
    () => transactions.filter((t) => t.status === 'pending'),
    [transactions]
  );

  const handleCheckPendingTxn = async (tx: WalletTxnRecord) => {
    if (!tx.id || checkingTxnId) return;
    setCheckingTxnId(tx.id);
    try {
      const res = await fetchWalletStatusWithResult({
        txn: tx.id,
        ...(platformSchoolArg ? { school: platformSchoolArg } : {}),
        isPlatformAdmin,
      });

      if (!res.ok) {
        if (res.formatted.requiresSignIn) {
          setErrorInfo(res.formatted);
          setStatusData(null);
        } else {
          showError(res.formatted.message);
        }
        return;
      }

      const fresh = res.statusData;
      setErrorInfo(null);
      setStatusData(fresh);
      const updated =
        fresh.transactions.find((item) => item.id === tx.id) ||
        fresh.recentTopups.find((item) => item.id === tx.id) ||
        null;

      if (fresh.checked === 'success' || updated?.status === 'success') {
        showSuccess(`${formatKes(updated?.amountKes ?? tx.amountKes)} added`);
      } else if (
        fresh.checked === 'failed' ||
        (updated && updated.status !== 'pending')
      ) {
        showError(
          formatWalletFailureReason(updated?.resultDesc ?? updated?.failureReason)
        );
      }
    } finally {
      setCheckingTxnId(null);
    }
  };

  const handleCreateCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setCouponFormError(null);

    const parsedAmount = Number(couponAmount.trim());
    if (
      !couponAmount.trim() ||
      !Number.isFinite(parsedAmount) ||
      !Number.isInteger(parsedAmount) ||
      parsedAmount < WALLET_MIN_AMOUNT_KES ||
      parsedAmount > WALLET_MAX_AMOUNT_KES
    ) {
      setCouponFormError({
        message: 'Enter a whole shilling amount between KES 1 and KES 250,000.',
        requiresSignIn: false,
        requiresSchoolPicker: false,
        isNetworkError: false,
        status: 400,
        code: 'bad_amount',
      });
      return;
    }

    const parsedDays = Number(couponDays.trim() || COUPON_DEFAULT_DAYS);
    if (
      !Number.isFinite(parsedDays) ||
      !Number.isInteger(parsedDays) ||
      parsedDays < COUPON_MIN_DAYS ||
      parsedDays > COUPON_MAX_DAYS
    ) {
      setCouponFormError({
        message: `Expiry must be between ${COUPON_MIN_DAYS} and ${COUPON_MAX_DAYS} days.`,
        requiresSignIn: false,
        requiresSchoolPicker: false,
        isNetworkError: false,
        status: 400,
        code: 'bad_days',
      });
      return;
    }

    setCreatingCoupon(true);
    try {
      const res = await issueWalletCoupon({
        amount: parsedAmount,
        assignedTo: couponRecipientId || undefined,
        note: couponNote.trim() || undefined,
        days: parsedDays,
        ...(platformSchoolArg ? { school: platformSchoolArg } : {}),
        isPlatformAdmin,
      });

      if (!res.ok) {
        setCouponFormError(res.formatted);
        showError(res.message);
        return;
      }

      setIssuedCodeOnce({
        code: res.code,
        amount: res.amount,
        expiresAt: res.expiresAt,
      });
      setCopiedCode(false);
      setCouponAmount('');
      setCouponRecipientId('');
      setCouponNote('');
      setCouponDays(String(COUPON_DEFAULT_DAYS));
      setCreateCouponOpen(false);
      showSuccess(`Coupon created (${formatKes(res.amount)})`);
      await loadWalletStatus();
    } finally {
      setCreatingCoupon(false);
    }
  };

  const handleCopyIssuedCode = async () => {
    if (!issuedCodeOnce?.code) return;
    try {
      await navigator.clipboard.writeText(issuedCodeOnce.code);
      setCopiedCode(true);
      showSuccess('Coupon code copied');
    } catch {
      showError('Copy not supported here. Select and copy the code manually.');
    }
  };

  const handleConfirmRevokeCoupon = async () => {
    if (!revokeTarget || revokingCoupon) return;
    setRevokingCoupon(true);
    try {
      const res = await revokeWalletCoupon(
        revokeTarget.id,
        platformSchoolArg ?? undefined,
        isPlatformAdmin
      );
      if (!res.ok) {
        showError(res.message);
        if (res.formatted.requiresSignIn) {
          setRevokeTarget(null);
          setErrorInfo(res.formatted);
          setStatusData(null);
        }
        return;
      }
      showSuccess(`${formatKes(res.amount)} refunded to School Wallet`);
      setRevokeTarget(null);
      await loadWalletStatus();
    } finally {
      setRevokingCoupon(false);
    }
  };

  const handleRedeemCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setRedeemError(null);
    setRedeemSuccessText(null);

    const cleaned = normalizeCouponCodeInput(redeemCodeInput);
    if (!cleaned) {
      setRedeemError({
        message: 'Enter a coupon code to redeem.',
        requiresSignIn: false,
        requiresSchoolPicker: false,
        isNetworkError: false,
        status: 400,
        code: 'invalid_code',
      });
      return;
    }

    setRedeemingCoupon(true);
    try {
      const res = await redeemWalletCoupon(cleaned);
      if (!res.ok) {
        setRedeemError(res.formatted);
        showError(res.message);
        return;
      }
      const msg = `${formatKes(res.amount)} added`;
      setRedeemCodeInput('');
      setRedeemSuccessText(`${msg} to your personal wallet.`);
      showSuccess(msg);
      await loadWalletStatus();
    } finally {
      setRedeemingCoupon(false);
    }
  };

  if (isStudent) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Staff access only"
        description="Wallet features are only available to teachers and school heads."
      />
    );
  }

  // While loading initial data, show skeleton only — never a red error
  if (loading && !statusData) {
    return (
      <div className="space-y-4 pb-6" aria-busy="true" aria-label="Loading wallet">
        <Skeleton variant="card" count={1} />
        <Skeleton variant="listRow" count={3} />
      </div>
    );
  }

  // Platform Owner `400 school_required` school picker screen
  if (errorInfo?.requiresSchoolPicker && isPlatformAdmin) {
    return (
      <GlassCard className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="h-11 w-11 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Select a school
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-[var(--mh-muted)]">
              {errorInfo.message}
            </p>
          </div>
        </div>

        <select
          aria-label="Select school"
          value={effectiveSchoolId ?? ''}
          onChange={(e) => {
            const uuid = e.target.value;
            if (!uuid) return;
            setSelectedSchoolId(uuid);
            void loadWalletStatus(uuid);
          }}
          className="w-full"
        >
          <option value="">Choose a school...</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name || s.id}
            </option>
          ))}
        </select>
      </GlassCard>
    );
  }

  // Error card when initial load failed (session expired, role block, setup issue, network error, etc.)
  if (errorInfo && !statusData) {
    const ErrorIcon = errorInfo.requiresSignIn
      ? LogIn
      : errorInfo.isNetworkError
        ? WifiOff
        : AlertTriangle;

    return (
      <GlassCard className="space-y-4 border border-[var(--mh-be)]/25">
        <div className="flex items-start gap-3">
          <span
            className={`h-11 w-11 rounded-[14px] inline-flex items-center justify-center shrink-0 ${
              errorInfo.requiresSignIn
                ? 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
                : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
            }`}
          >
            <ErrorIcon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
              {errorInfo.message}
            </p>
            {errorInfo.supportCodeLine && (
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                {errorInfo.supportCodeLine}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {errorInfo.requiresSignIn ? (
            <button
              type="button"
              onClick={() => void handleSignInClick()}
              className="btn-primary !min-h-[44px] !px-5 text-xs inline-flex items-center gap-1.5"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void loadWalletStatus()}
              className="btn-primary !min-h-[44px] !px-5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </GlassCard>
    );
  }

  const whatsappShareHref = issuedCodeOnce
    ? `https://wa.me/?text=${encodeURIComponent(
        `Mwalimu Hub Wallet Coupon (${formatKes(issuedCodeOnce.amount)}): ${issuedCodeOnce.code}`
      )}`
    : '';

  return (
    <M3PullToRefresh onRefresh={loadWalletStatus}>
      <div className="space-y-4 pb-6">
        {/* Wallet Section Switcher: Main/School Wallet vs Public Library Seller Wallet */}
        <div
          role="tablist"
          aria-label="Wallet sections"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-[16px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] p-1.5 shadow-[var(--mh-shadow-xs)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={walletSection === 'main'}
            onClick={() => setWalletSection('main')}
            className={`min-h-[40px] rounded-[12px] px-3.5 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              walletSection === 'main'
                ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-xs)]'
                : 'text-[var(--mh-muted)] hover:bg-[var(--mh-me-bg)] hover:text-[var(--mh-navy)]'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isHead ? 'School Wallet & Coupons' : 'My Wallet & Coupons'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={walletSection === 'seller'}
            onClick={() => setWalletSection('seller')}
            className={`min-h-[40px] rounded-[12px] px-3.5 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              walletSection === 'seller'
                ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-xs)]'
                : 'text-[var(--mh-muted)] hover:bg-[var(--mh-me-bg)] hover:text-[var(--mh-navy)]'
            }`}
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Seller Wallet &amp; Library Sales</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/teach/referrals')}
            className="min-h-[40px] rounded-[12px] px-3.5 text-xs font-extrabold inline-flex items-center gap-1.5 text-[var(--mh-muted)] hover:bg-[var(--mh-me-bg)] hover:text-[var(--mh-navy)] transition-colors"
          >
            <Gift className="h-3.5 w-3.5 text-[#d9a21b]" aria-hidden="true" />
            <span>Refer &amp; Earn</span>
          </button>
        </div>

        {walletSection === 'seller' ? (
          <SellerWalletPanel adminMode={isHead || isPlatformAdmin} />
        ) : (
          <>
        {/* Inline Refresh Error (if wallet was already loaded earlier and a refresh failed) */}
        {errorInfo && (
          <GlassCard
            padding="md"
            className="!bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[var(--mh-be)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs sm:text-sm font-bold text-[var(--mh-be)]">
                  {errorInfo.message}
                </p>
                {errorInfo.supportCodeLine && (
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                    {errorInfo.supportCodeLine}
                  </p>
                )}
              </div>
              {errorInfo.requiresSignIn ? (
                <button
                  type="button"
                  onClick={() => void handleSignInClick()}
                  className="btn-primary !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1 shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign in</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadWalletStatus()}
                  className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1 shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </GlassCard>
        )}

        {/* Admin Target Wallet Selector: choose School Wallet or an individual teacher */}
        {isPlatformAdmin && (
          <GlassCard padding="md" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="admin-wallet-target" className="mh-label">
                Select wallet to view / top up
              </label>
              <span className="text-[11px] font-mono font-bold text-[var(--mh-muted)]">
                ID: {activeWalletId}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                id="admin-wallet-target"
                value={adminSelectedTarget}
                onChange={(e) => setAdminSelectedTarget(e.target.value)}
                className="flex-1 !min-h-[44px] text-xs font-bold"
              >
                <option value="school">
                  School Wallet ({generateWalletId('school', effectiveSchoolId || 'school')})
                </option>
                {staffList.map((t) => (
                  <option key={t.id} value={t.id}>
                    Teacher: {t.name || t.username} ({generateWalletId('teacher', t.id)})
                  </option>
                ))}
              </select>
              {adminTargetTeacher && (
                <button
                  type="button"
                  onClick={() => {
                    setCouponRecipientId(adminTargetTeacher.id);
                    setCreateCouponOpen(true);
                  }}
                  className="btn-tonal !min-h-[44px] !px-3.5 text-xs whitespace-nowrap"
                >
                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Issue coupon</span>
                </button>
              )}
            </div>
          </GlassCard>
        )}

        {/* Balance Hero Card — strictly from `data.balance` */}
        <GlassCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-12 w-12 rounded-[16px] bg-gradient-to-b from-[#1b5cff] to-[#0029b7] text-white flex items-center justify-center shrink-0 shadow-[var(--mh-shadow-sm)]">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="mh-label">{adminTargetTeacher ? `${adminTargetTeacher.name || adminTargetTeacher.username} · Wallet` : isHead ? 'School Wallet' : 'My Wallet'}</p>
                <p className="num text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {formatKes(statusData?.balance ?? 0)}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyWalletId()}
                  className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-[var(--mh-primary)] hover:underline"
                >
                  <span>ID: {activeWalletId}</span>
                  {copiedWalletId ? (
                    <Check className="h-3 w-3 text-[var(--mh-ee)]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadStatement}
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Statement CSV</span>
              </button>

              <button
                type="button"
                onClick={() => void loadWalletStatus()}
                aria-label="Refresh wallet"
                className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => setTopUpOpen(true)}
                className="btn-primary !min-h-[44px] !px-4 text-xs inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Top up with M-Pesa</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--mh-muted)] border-t border-[var(--mh-line)] pt-3">
            <span>
              {adminTargetTeacher
                ? `Selected teacher wallet · ${adminTargetTeacher.name || adminTargetTeacher.username}`
                : isHead
                  ? 'Prepaid school balance'
                  : 'Personal prepaid balance'}
            </span>
            <span className="num">
              {transactions.length} transaction{transactions.length === 1 ? '' : 's'}
              {isHead
                ? ` · ${coupons.length} coupon${coupons.length === 1 ? '' : 's'}`
                : ''}
            </span>
          </div>
        </GlassCard>

        {/* Pending Payments Reminder */}
        {pendingTxns.length > 0 && (
          <GlassCard
            padding="md"
            className="!bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 space-y-2"
          >
            <div className="flex items-start gap-2.5">
              <Clock className="h-4 w-4 text-[var(--mh-ae)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {pendingTxns.length} payment{pendingTxns.length === 1 ? '' : 's'} waiting for M-Pesa confirmation
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                  {POLL_TIMEOUT_PENDING_MESSAGE}
                </p>
              </div>
            </div>
          </GlassCard>
        )}

        {/* HEAD TEACHER ONLY: Coupons Section */}
        {isHead && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <h2 className="mh-label">Coupons</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreateCouponOpen((prev) => !prev);
                  setCouponFormError(null);
                }}
                className="btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{createCouponOpen ? 'Close form' : 'Create coupon'}</span>
              </button>
            </div>

            {/* One-Time Issued Coupon Code Box — never saved to storage */}
            {issuedCodeOnce && (
              <GlassCard
                padding="md"
                className="border-2 border-[var(--mh-ee)]/40 !bg-[var(--mh-ee-bg)] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mh-ee)]">
                      Coupon created · {formatKes(issuedCodeOnce.amount)}
                    </p>
                    <p className="text-xs font-extrabold text-[var(--mh-be)] flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>This code will not be shown again</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIssuedCodeOnce(null)}
                    className="text-xs font-bold text-[var(--mh-muted)] px-2 py-1"
                  >
                    Dismiss
                  </button>
                </div>

                <div className="rounded-[16px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] px-4 py-4 text-center select-all">
                  <p className="num text-xl sm:text-2xl font-extrabold tracking-widest text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-all">
                    {issuedCodeOnce.code}
                  </p>
                  {issuedCodeOnce.expiresAt && (
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-1">
                      Expires {formatShortDate(issuedCodeOnce.expiresAt)}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyIssuedCode()}
                    className="btn-primary !min-h-[44px] text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    {copiedCode ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href={whatsappShareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-tonal !min-h-[44px] text-xs inline-flex items-center justify-center gap-1.5 no-underline"
                  >
                    <Share2 className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                    <span>Share on WhatsApp</span>
                  </a>
                </div>
              </GlassCard>
            )}

            {/* Create Coupon Form */}
            {createCouponOpen && (
              <GlassCard className="space-y-4">
                <form onSubmit={handleCreateCoupon} className="space-y-3.5" noValidate>
                  {couponFormError && (
                    <div
                      role="alert"
                      className="rounded-[14px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 px-3 py-2.5 space-y-2"
                    >
                      <div className="flex items-start gap-2 text-xs font-bold text-[var(--mh-be)]">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5">
                          <p>{couponFormError.message}</p>
                          {couponFormError.supportCodeLine && (
                            <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                              {couponFormError.supportCodeLine}
                            </p>
                          )}
                        </div>
                      </div>
                      {couponFormError.requiresSignIn && (
                        <button
                          type="button"
                          onClick={() => void handleSignInClick()}
                          className="btn-primary !min-h-[36px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Sign in</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="coupon-amount" className="mh-label block">
                        Amount (KES)
                      </label>
                      <input
                        id="coupon-amount"
                        type="number"
                        inputMode="numeric"
                        min={WALLET_MIN_AMOUNT_KES}
                        max={WALLET_MAX_AMOUNT_KES}
                        step={1}
                        required
                        disabled={creatingCoupon}
                        value={couponAmount}
                        onChange={(e) => {
                          setCouponAmount(e.target.value);
                          if (couponFormError) setCouponFormError(null);
                        }}
                        placeholder="e.g. 200"
                        className="w-full num font-bold"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="coupon-days" className="mh-label block">
                        Expiry (Days · 1 to 90)
                      </label>
                      <input
                        id="coupon-days"
                        type="number"
                        inputMode="numeric"
                        min={COUPON_MIN_DAYS}
                        max={COUPON_MAX_DAYS}
                        step={1}
                        disabled={creatingCoupon}
                        value={couponDays}
                        onChange={(e) => {
                          setCouponDays(e.target.value);
                          if (couponFormError) setCouponFormError(null);
                        }}
                        className="w-full num"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="coupon-teacher" className="mh-label block">
                      Assign to Teacher (Optional)
                    </label>
                    <select
                      id="coupon-teacher"
                      disabled={creatingCoupon}
                      value={couponRecipientId}
                      onChange={(e) => setCouponRecipientId(e.target.value)}
                      className="w-full"
                    >
                      <option value="">Any teacher in this school</option>
                      {staffList.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name || member.username}
                          {member.trole ? ` (${member.trole})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label htmlFor="coupon-note" className="mh-label">
                        Note (Optional)
                      </label>
                      <span className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                        {couponNote.length}/{COUPON_MAX_NOTE_LENGTH}
                      </span>
                    </div>
                    <input
                      id="coupon-note"
                      type="text"
                      maxLength={COUPON_MAX_NOTE_LENGTH}
                      disabled={creatingCoupon}
                      value={couponNote}
                      onChange={(e) => setCouponNote(e.target.value)}
                      placeholder="e.g. Science lab materials"
                      className="w-full"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={creatingCoupon}
                      onClick={() => setCreateCouponOpen(false)}
                      className="btn-tonal !min-h-[44px] !px-4 text-xs"
                    >
                      Cancel
                    </button>
                    <SaveButton
                      type="submit"
                      saving={creatingCoupon}
                      idleLabel="Issue coupon"
                      savingLabel="Issuing..."
                    />
                  </div>
                </form>
              </GlassCard>
            )}

            {/* Issued Coupons List */}
            {coupons.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="No coupons issued yet"
                description="Create a coupon above to allocate funds to a teacher from the School Wallet."
              />
            ) : (
              <div className="space-y-2.5">
                {coupons.map((coupon) => {
                  const statusUi = getCouponStatusUi(coupon.status);
                  const isActive = coupon.status.toLowerCase() === 'active';
                  const assignedName = coupon.assignedTo
                    ? staffNameMap.get(coupon.assignedTo) ?? 'Assigned teacher'
                    : null;
                  const redeemedName = coupon.redeemedBy
                    ? staffNameMap.get(coupon.redeemedBy) ?? 'Teacher'
                    : null;

                  return (
                    <GlassCard key={coupon.id} className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                            <Ticket className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num font-[var(--font-head)]">
                              Code {formatCouponHint(coupon.codeHint)}
                            </p>
                            <p className="text-xs font-semibold text-[var(--mh-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {assignedName && <span>For {assignedName}</span>}
                              {redeemedName && <span>Redeemed by {redeemedName}</span>}
                              {coupon.expiresAt && (
                                <span className="num">
                                  Expires {formatShortDate(coupon.expiresAt)}
                                </span>
                              )}
                            </p>
                            {coupon.note && (
                              <p className="text-xs text-[var(--mh-text)] break-words">
                                {coupon.note}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <p className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {formatKes(coupon.amountKes)}
                          </p>
                          <Pill tone={statusUi.tone}>{statusUi.label}</Pill>
                        </div>
                      </div>

                      {isActive && (
                        <div className="flex justify-end pt-1 border-t border-[var(--mh-line)]">
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(coupon)}
                            className="btn-tonal !min-h-[38px] !px-3.5 text-xs text-[var(--mh-be)] inline-flex items-center gap-1.5"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      )}
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TEACHER ONLY: Redeem Coupon Card */}
        {!isHead && (
          <GlassCard className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                <Gift className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Redeem coupon
                </h2>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Enter a coupon code from your Head Teacher to credit your wallet.
                </p>
              </div>
            </div>

            {redeemError && (
              <div
                role="alert"
                className="rounded-[14px] bg-[var(--mh-be-bg)] border border-[var(--mh-be)]/25 px-3 py-2.5 space-y-2"
              >
                <div className="flex items-start gap-2 text-xs font-bold text-[var(--mh-be)]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p>{redeemError.message}</p>
                    {redeemError.supportCodeLine && (
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                        {redeemError.supportCodeLine}
                      </p>
                    )}
                  </div>
                </div>
                {redeemError.requiresSignIn && (
                  <button
                    type="button"
                    onClick={() => void handleSignInClick()}
                    className="btn-primary !min-h-[36px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign in</span>
                  </button>
                )}
              </div>
            )}

            {redeemSuccessText && (
              <div
                role="status"
                className="rounded-[14px] bg-[var(--mh-ee-bg)] border border-[var(--mh-ee)]/25 px-3 py-2.5 text-xs font-bold text-[var(--mh-ee)] flex items-start gap-2"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{redeemSuccessText}</span>
              </div>
            )}

            <form onSubmit={handleRedeemCoupon} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                aria-label="Coupon code"
                disabled={redeemingCoupon}
                value={redeemCodeInput}
                onChange={(e) => {
                  setRedeemCodeInput(e.target.value.toUpperCase());
                  if (redeemError) setRedeemError(null);
                  if (redeemSuccessText) setRedeemSuccessText(null);
                }}
                placeholder="MH-XXXXX-XXXXX"
                autoCapitalize="characters"
                spellCheck={false}
                className="flex-1 num font-extrabold tracking-wider uppercase"
              />
              <SaveButton
                type="submit"
                saving={redeemingCoupon}
                disabled={!redeemCodeInput.trim()}
                idleLabel="Redeem coupon"
                savingLabel="Redeeming..."
                className="sm:w-auto"
              />
            </form>
          </GlassCard>
        )}

        {/* Transactions Section — directly from `wallet-status.transactions` */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="mh-label">Transactions ({transactions.length})</h2>
          </div>

          {transactions.length === 0 ? (
            <EmptyState
              icon={Smartphone}
              title="No transactions yet"
              description={
                isHead
                  ? 'Tap Top up with M-Pesa above to fund your School Wallet.'
                  : 'Top up with M-Pesa or redeem a coupon above to get started.'
              }
            />
          ) : (
            <div className="space-y-2.5">
              {transactions.map((tx) => {
                const statusUi = getWalletStatusUi(tx.status);
                const kindLabel = formatWalletTxnKindLabel(tx.kind);
                const displayFailure =
                  tx.status !== 'success' && tx.status !== 'pending' && tx.resultDesc;

                return (
                  <GlassCard
                    key={tx.id || `${tx.createdAtMs}-${tx.kind}-${tx.amountKes}`}
                    className="space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                          {tx.kind.startsWith('coupon') ? (
                            <Ticket className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Smartphone className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                            {kindLabel}
                            {tx.phoneMasked && tx.phoneMasked !== '—'
                              ? ` · ${tx.phoneMasked}`
                              : ''}
                          </p>
                          <p className="text-xs font-semibold text-[var(--mh-muted)] num flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{tx.createdAt ? formatShortDate(tx.createdAtMs) : 'Recent'}</span>
                            {tx.mpesaReceipt && (
                              <span className="inline-flex items-center gap-1 font-bold text-[var(--mh-ee)]">
                                <Receipt className="h-3 w-3" aria-hidden="true" />
                                {tx.mpesaReceipt}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <p className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {formatKes(tx.amountKes)}
                        </p>
                        <Pill tone={statusUi.tone}>{statusUi.label}</Pill>
                      </div>
                    </div>

                    {tx.status === 'mismatch' && (
                      <div className="rounded-[12px] bg-[var(--mh-be-bg)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mh-be)] font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {tx.resultDesc || 'Keep your receipt and contact support about this mismatch.'}
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate('/teach/support')}
                          className="inline-flex items-center gap-1 font-extrabold underline"
                        >
                          <LifeBuoy className="h-3 w-3" aria-hidden="true" />
                          Support
                        </button>
                      </div>
                    )}

                    {tx.status === 'pending' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--mh-line)]">
                        <span className="text-xs font-semibold text-[var(--mh-muted)]">
                          Waiting for M-Pesa confirmation
                        </span>
                        <button
                          type="button"
                          disabled={Boolean(checkingTxnId)}
                          onClick={() => void handleCheckPendingTxn(tx)}
                          className="btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              checkingTxnId === tx.id ? 'animate-spin' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {checkingTxnId === tx.id ? 'Checking...' : 'Check status'}
                          </span>
                        </button>
                      </div>
                    )}

                    {displayFailure && tx.status !== 'mismatch' && (
                      <p className="text-xs font-semibold text-[var(--mh-be)] px-1">
                        {formatWalletFailureReason(tx.resultDesc)}
                      </p>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )}
        </section>

        {/* Transparent Service Pricing & Verified PDF Invoices */}
        {(servicePricing.length > 0 || walletInvoices.length > 0) && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {servicePricing.length > 0 && (
              <GlassCard padding="md" className="space-y-2.5">
                <div>
                  <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    Current Service Rates
                  </h2>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Live central pricing — provider costs &amp; PLATFORM FEES are included inside each rate
                  </p>
                </div>
                <div className="divide-y divide-[var(--mh-line)] text-xs">
                  {servicePricing.slice(0, 8).map((svc) => {
                    const brk = calculateServiceChargeBreakdown(svc, 1);
                    return (
                      <div key={svc.serviceKey} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-[var(--mh-navy)] truncate">{svc.label}</p>
                          <p className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                            {svc.chargingUnit} · PLATFORM FEES {formatKesDecimal(brk.platformFeesKes)}
                            {brk.externalProviderCostKes > 0 ? ` · Provider ${formatKesDecimal(brk.externalProviderCostKes)}` : ''}
                          </p>
                        </div>
                        <span className="font-extrabold tabular-nums text-[var(--mh-navy)] shrink-0">
                          {formatKesDecimal(brk.unitPriceKes)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            )}

            {walletInvoices.length > 0 && (
              <GlassCard padding="md" className="space-y-2.5">
                <div>
                  <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    Verified Invoices ({walletInvoices.length})
                  </h2>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Download official PDF receipts for completed charges
                  </p>
                </div>
                <div className="divide-y divide-[var(--mh-line)] text-xs">
                  {walletInvoices.slice(0, 6).map((inv) => (
                    <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--mh-navy)] truncate">{inv.invoiceNumber}</p>
                        <p className="text-[11px] text-[var(--mh-muted)] truncate tabular-nums">
                          {inv.serviceDescription} · {formatKesDecimal(inv.totalDeductedKes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadInvoicePdf(inv)}
                        className="btn-tonal !min-h-[34px] !px-3 text-[11px] shrink-0 inline-flex items-center gap-1"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>PDF</span>
                      </button>
                    </div>
                  ))}
                </div>
              </GlassCard>
            )}
          </section>
        )}
          </>
        )}
      </div>

      {/* Collapsed Top-Up Modal */}
      <MpesaTopUpSheet
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        schoolId={effectiveSchoolId}
        targetLabel={activeWalletLabel}
        targetWalletId={activeWalletId}
        targetAccount={isPlatformAdmin ? (adminTargetTeacher ? 'teacher' : 'school') : undefined}
        targetUserId={adminTargetTeacher?.id ?? null}
        onWalletUpdated={loadWalletStatus}
      />

      {/* Cancel Coupon Confirmation */}
      <ConfirmSheet
        open={Boolean(revokeTarget)}
        onClose={() => {
          if (!revokingCoupon) setRevokeTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmRevokeCoupon();
        }}
        title="Cancel coupon?"
        description={
          revokeTarget
            ? `Cancel coupon ${formatCouponHint(revokeTarget.codeHint)} and return ${formatKes(
                revokeTarget.amountKes
              )} to the School Wallet?`
            : ''
        }
        confirmLabel="Cancel coupon"
        cancelLabel="Keep coupon"
        destructive
        busy={revokingCoupon}
      />
    </M3PullToRefresh>
  );
}
