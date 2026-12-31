import {
  AlertTriangle,
  Award,
  Check,
  Copy,
  Gift,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Chip,
  EmptyState,
  GlassCard,
  SaveButton,
  Sheet,
  Skeleton,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import {
  REFERRAL_TIERS,
  buildSmsShareUrl,
  buildWhatsAppShareUrl,
  calculateMpesaWithdrawalQuote,
  formatKesReferral,
  normalizeKenyanMpesaPhone,
} from '../lib/referrals';
import {
  claimReferralCode,
  clearPendingReferralCode,
  fetchMyReferrals,
  fetchReferralLeaderboard,
  readPendingReferralCode,
  submitReferralWithdrawal,
  updateReferralPreferences,
  type LeaderboardResponse,
  type UserReferralDashboardData,
} from '../lib/referralsApi';

type UserTab = 'overview' | 'history' | 'leaderboard';
type HistoryFilter = 'all' | 'referrals' | 'credits' | 'commissions' | 'withdrawals';

const STATUS_STYLES: Record<string, string> = {
  registered: 'bg-sky-500/12 text-sky-800',
  verified: 'bg-indigo-500/12 text-indigo-800',
  active: 'bg-emerald-500/12 text-emerald-800',
  converted: 'bg-emerald-600/15 text-emerald-800',
  flagged: 'bg-amber-500/15 text-amber-900',
  blocked: 'bg-rose-500/15 text-rose-800',
  pending: 'bg-amber-500/15 text-amber-900',
  available: 'bg-emerald-500/12 text-emerald-800',
  reversed: 'bg-rose-500/15 text-rose-800',
  flagged_reconciliation: 'bg-rose-500/15 text-rose-800',
  completed: 'bg-emerald-500/12 text-emerald-800',
  requested: 'bg-sky-500/12 text-sky-800',
  processing_b2c: 'bg-indigo-500/12 text-indigo-800',
  pending_manual_payout: 'bg-amber-500/15 text-amber-900',
  failed: 'bg-rose-500/15 text-rose-800',
  rejected: 'bg-rose-500/15 text-rose-800',
};

export function ReferAndEarnScreen() {
  const { showError, showSuccess } = useToast();
  const [data, setData] = useState<UserReferralDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<UserTab>('overview');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedWhat, setCopiedWhat] = useState<'code' | 'link' | null>(null);

  // Leaderboard state
  const [lbPeriod, setLbPeriod] = useState<'weekly' | 'monthly'>('monthly');
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [loadingLb, setLoadingLb] = useState(false);

  // Optional referral code claim (only when not locked)
  const [claimInput, setClaimInput] = useState('');
  const [claiming, setClaiming] = useState(false);

  // M-Pesa withdrawal sheet
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [wdPhone, setWdPhone] = useState('');
  const [wdAmount, setWdAmount] = useState('500');
  const [submittingWd, setSubmittingWd] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMyReferrals();
      setData(res);
      const pending = readPendingReferralCode(res.config.attributionWindowDays);
      if (pending && !res.attributionApplied && !claimInput) {
        setClaimInput(pending.code);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Refer & Earn dashboard.');
    } finally {
      setLoading(false);
    }
  }, [claimInput]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const loadLeaderboard = useCallback(async (period: 'weekly' | 'monthly') => {
    setLoadingLb(true);
    try {
      const res = await fetchReferralLeaderboard(period);
      setLeaderboard(res);
    } catch {
      // ignore silent leaderboard error
    } finally {
      setLoadingLb(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'leaderboard') {
      void loadLeaderboard(lbPeriod);
    }
  }, [tab, lbPeriod, loadLeaderboard]);

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhat(which);
      showSuccess(which === 'code' ? 'Referral code copied.' : 'Referral link copied.');
      window.setTimeout(() => setCopiedWhat(null), 2000);
    } catch {
      showError('Could not copy automatically. Long-press to copy.');
    }
  };

  const handleNativeShare = async () => {
    if (!data) return;
    const message = `Join me on Mwalimu Hub for Kenyan CBC schemes of work, lesson plans, exams & school tools: ${data.profile.referralUrl}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Join Mwalimu Hub',
          text: message,
          url: data.profile.referralUrl,
        });
        return;
      } catch {
        // User cancelled or unsupported — fall back to copy
      }
    }
    await copyText(data.profile.referralUrl, 'link');
  };

  const handleToggleLeaderboard = async () => {
    if (!data) return;
    try {
      const updated = await updateReferralPreferences(!data.profile.leaderboardOptIn);
      setData((prev) =>
        prev
          ? { ...prev, profile: { ...prev.profile, leaderboardOptIn: updated.leaderboardOptIn } }
          : prev
      );
      showSuccess(
        updated.leaderboardOptIn
          ? 'Your masked name will appear on the leaderboard.'
          : 'You are now hidden from the leaderboard.'
      );
      if (tab === 'leaderboard') void loadLeaderboard(lbPeriod);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not update preference.');
    }
  };

  const handleClaimCode = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = claimInput.trim();
    if (!trimmed) {
      showError('Enter a referral code.');
      return;
    }
    setClaiming(true);
    try {
      const pending = readPendingReferralCode(data?.config.attributionWindowDays ?? 30);
      await claimReferralCode({
        code: trimmed,
        source: pending?.code === trimmed.toUpperCase() ? pending.source : 'manual_code',
        capturedAtMs: pending?.code === trimmed.toUpperCase() ? pending.capturedAtMs : undefined,
      });
      clearPendingReferralCode();
      setClaimInput('');
      showSuccess('Referral code applied and locked to your account.');
      await loadDashboard();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not apply referral code.');
    } finally {
      setClaiming(false);
    }
  };

  const wdQuote = useMemo(() => {
    const amt = Number(wdAmount);
    return calculateMpesaWithdrawalQuote(Number.isFinite(amt) ? amt : 0);
  }, [wdAmount]);

  const handleWithdrawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const amt = Number(wdAmount);
    const normalizedPhone = normalizeKenyanMpesaPhone(wdPhone);
    if (!normalizedPhone) {
      showError('Enter a valid Kenyan M-Pesa phone number (e.g. 0712 345 678).');
      return;
    }
    if (!Number.isFinite(amt) || amt < data.config.minWithdrawalKes) {
      showError(`Minimum cash withdrawal is ${formatKesReferral(data.config.minWithdrawalKes)}.`);
      return;
    }
    if (amt > data.finances.cashAvailableKes) {
      showError('Amount exceeds your available cash commission balance.');
      return;
    }
    setSubmittingWd(true);
    try {
      const res = await submitReferralWithdrawal({
        mpesaPhone: normalizedPhone,
        amountKes: amt,
        idempotencyKey: `wd_ui_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      setWithdrawOpen(false);
      setWdPhone('');
      showSuccess(
        res.b2cConfigured
          ? 'M-Pesa withdrawal requested and funds reserved.'
          : 'Funds reserved for manual M-Pesa processing (live B2C awaiting Safaricom setup).'
      );
      await loadDashboard();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not request withdrawal.');
    } finally {
      setSubmittingWd(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredReferrals = useMemo(
    () =>
      (data?.referrals ?? []).filter(
        (r) =>
          !q ||
          r.referredNameMasked.toLowerCase().includes(q) ||
          (r.schoolNameMasked || '').toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q)
      ),
    [data?.referrals, q]
  );

  if (loading && !data) {
    return (
      <div className="space-y-4 pb-6">
        <Skeleton className="h-36 w-full rounded-[20px]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Skeleton className="h-24 w-full rounded-[16px]" />
          <Skeleton className="h-24 w-full rounded-[16px]" />
          <Skeleton className="h-24 w-full rounded-[16px]" />
          <Skeleton className="h-24 w-full rounded-[16px]" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <GlassCard padding="lg" className="space-y-3 text-center">
        <AlertTriangle className="h-7 w-7 text-[var(--mh-be)] mx-auto" aria-hidden="true" />
        <p className="text-sm font-bold text-[var(--mh-navy)]">
          {error || 'Could not load Refer & Earn right now.'}
        </p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="btn-primary !min-h-[42px] !px-4 text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </GlassCard>
    );
  }

  const canWithdraw =
    data.config.programmeEnabled &&
    !data.profile.isFrozen &&
    data.finances.cashAvailableKes >= data.config.minWithdrawalKes;

  return (
    <div className="space-y-4 pb-6">
      {/* Frozen / Paused notice */}
      {(data.profile.isFrozen || !data.config.programmeEnabled) && (
        <GlassCard
          padding="sm"
          className="!bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950"
        >
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-semibold">
            {data.profile.isFrozen
              ? `Your referral account is temporarily under review${data.profile.freezeReason ? `: ${data.profile.freezeReason}` : '.'}`
              : 'The Refer & Earn programme is temporarily paused by administration. Existing balances remain safely preserved.'}
          </p>
        </GlassCard>
      )}

      {/* Active Campaign Banner */}
      {data.activeCampaign && (
        <GlassCard
          padding="sm"
          className="!bg-[#0d1b5e] text-white flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Gift className="h-5 w-5 text-[#f2a93b] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-[var(--font-head)] text-sm font-extrabold truncate">
                {data.activeCampaign.name}
              </p>
              <p className="text-[11px] text-white/80 truncate">
                {data.activeCampaign.description}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold text-[#f2a93b] shrink-0">
            Ends {new Date(data.activeCampaign.endsAt).toLocaleDateString('en-KE')}
          </span>
        </GlassCard>
      )}

      {/* Hero Share Card */}
      <GlassCard
        padding="lg"
        className="!bg-gradient-to-br from-[#0B1E5B] via-[#0d1b5e] to-[#0038c7] text-white space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#f2a93b]">
              Mwalimu Hub Refer &amp; Earn
            </p>
            <h1 className="font-[var(--font-head)] text-xl sm:text-2xl font-extrabold leading-tight">
              Invite educators &amp; schools, earn credits and M-Pesa cash
            </h1>
            <p className="text-xs sm:text-sm text-white/80 font-medium">
              Earn wallet credits for verified registrations and activity, plus cash commissions on eligible first purchases and verified school activations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="min-h-[38px] px-3 rounded-[10px] bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-[auto_1fr] items-stretch">
          <div className="rounded-[12px] bg-white/12 border border-white/20 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase text-white/70">Your Code</p>
              <p className="font-mono text-base font-extrabold tracking-wider">
                {data.profile.referralCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyText(data.profile.referralCode, 'code')}
              className="h-8 w-8 rounded-[8px] bg-white/15 hover:bg-white/25 inline-flex items-center justify-center"
              aria-label="Copy referral code"
            >
              {copiedWhat === 'code' ? <Check className="h-4 w-4 text-[#f2a93b]" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>

          <div className="rounded-[12px] bg-white/12 border border-white/20 px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-white/70">Shareable Referral Link</p>
              <p className="text-xs sm:text-sm font-semibold truncate">
                {data.profile.referralUrl}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyText(data.profile.referralUrl, 'link')}
              className="shrink-0 min-h-[34px] px-3 rounded-[8px] bg-[#f2a93b] text-[#0d1b5e] text-xs font-extrabold inline-flex items-center gap-1"
            >
              {copiedWhat === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedWhat === 'link' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={buildWhatsAppShareUrl(data.profile.referralCode)}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3.5 rounded-[10px] bg-[#25D366] text-[#0b2e19] text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share on WhatsApp</span>
          </a>
          <a
            href={buildSmsShareUrl(data.profile.referralCode)}
            className="min-h-[38px] px-3.5 rounded-[10px] bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share via SMS</span>
          </a>
          <button
            type="button"
            onClick={() => void handleNativeShare()}
            className="min-h-[38px] px-3.5 rounded-[10px] bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>More options</span>
          </button>
        </div>
      </GlassCard>

      {/* Two-Wallet Financial Cards (Logically Separate!) */}
      <div className="grid gap-3 md:grid-cols-2">
        <GlassCard padding="md" className="space-y-2.5 border border-[var(--mh-line)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-9 w-9 rounded-[11px] bg-[#0038c7]/10 text-[#0038c7] inline-flex items-center justify-center">
                <Gift className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Reward Credits Wallet
                </h2>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Non-withdrawable · Eligible platform services
                </p>
              </div>
            </div>
          </div>
          <p className="font-[var(--font-head)] text-2xl font-extrabold tabular-nums text-[var(--mh-navy)]">
            {formatKesReferral(data.finances.rewardCreditsAvailableKes)}
          </p>
          <div className="flex flex-wrap gap-4 text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            <span>Total earned: {formatKesReferral(data.finances.rewardCreditsTotalKes)}</span>
            <span>Used: {formatKesReferral(data.finances.rewardCreditsSpentKes)}</span>
          </div>
        </GlassCard>

        <GlassCard padding="md" className="space-y-2.5 border border-[var(--mh-line)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-9 w-9 rounded-[11px] bg-emerald-500/12 text-emerald-700 inline-flex items-center justify-center">
                <Wallet className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Cash Commission Wallet
                </h2>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Withdrawable via M-Pesa (min {formatKesReferral(data.config.minWithdrawalKes)})
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!canWithdraw}
              onClick={() => {
                setWdAmount(String(Math.max(data.config.minWithdrawalKes, Math.floor(data.finances.cashAvailableKes))));
                setWithdrawOpen(true);
              }}
              className="btn-primary !min-h-[36px] !px-3.5 text-xs disabled:opacity-45"
            >
              Withdraw
            </button>
          </div>
          <p className="font-[var(--font-head)] text-2xl font-extrabold tabular-nums text-[var(--mh-ee)]">
            {formatKesReferral(data.finances.cashAvailableKes)}{' '}
            <span className="text-xs font-bold text-[var(--mh-muted)]">available</span>
          </p>
          <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            <span>Pending: {formatKesReferral(data.finances.cashPendingKes)}</span>
            <span>Reserved: {formatKesReferral(data.finances.cashReservedKes)}</span>
            <span>Withdrawn: {formatKesReferral(data.finances.cashWithdrawnKes)}</span>
          </div>
        </GlassCard>
      </div>

      {/* Navigation Chips */}
      <div className="flex flex-wrap gap-2">
        <Chip selected={tab === 'overview'} onClick={() => setTab('overview')}>
          Overview &amp; Rates
        </Chip>
        <Chip selected={tab === 'history'} onClick={() => setTab('history')}>
          History ({data.referrals.length})
        </Chip>
        <Chip selected={tab === 'leaderboard'} onClick={() => setTab('leaderboard')}>
          Leaderboard &amp; Tiers
        </Chip>
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          {/* Funnel KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Link visits', value: data.stats.linkVisits },
              { label: 'Registered', value: data.stats.registered },
              { label: 'Verified', value: data.stats.verified },
              { label: 'Active users', value: data.stats.active },
              { label: 'First purchases', value: data.stats.firstPurchases },
              { label: 'Schools activated', value: data.stats.schoolActivations },
            ].map((kpi) => (
              <GlassCard key={kpi.label} padding="sm" className="space-y-0.5">
                <p className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)]">
                  {kpi.label}
                </p>
                <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-navy)]">
                  {kpi.value}
                </p>
              </GlassCard>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {/* Reward Rates Breakdown */}
            <GlassCard padding="md" className="space-y-3">
              <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#0038c7]" aria-hidden="true" />
                <span>How you earn (first qualifying events)</span>
              </h3>
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--mh-text)]">Verified teacher registration</span>
                  <span className="font-extrabold tabular-nums text-[#0038c7]">
                    {formatKesReferral(data.config.teacherRegistrationCreditKes)} credit
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--mh-text)]">First meaningful platform activity</span>
                  <span className="font-extrabold tabular-nums text-[#0038c7]">
                    {formatKesReferral(data.config.teacherFirstActivityCreditKes)} credit
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--mh-text)]">Teacher&apos;s first qualifying purchase</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-ee)] text-right">
                    {formatKesReferral(data.config.teacherFirstPurchaseCreditKes)} + {data.config.teacherFirstPurchaseCommissionPct}% cash
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--mh-text)]">Verified school activation bonus</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-ee)]">
                    {formatKesReferral(data.config.schoolActivationBonusKes)} cash
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--mh-text)]">School&apos;s first qualifying paid service</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-ee)]">
                    {data.config.schoolFirstPurchaseCommissionPct}% cash (net revenue)
                  </span>
                </div>
              </div>
              <p className="text-[11px] font-medium text-[var(--mh-muted)] leading-relaxed">
                Cash commissions apply to first qualifying purchases only and are calculated on eligible net platform revenue (excluding SMS provider charges, taxes, pass-through costs, and refunds). Commissions clear after a {data.config.settlementHoldDays}-day settlement hold. Attribution window: {data.config.attributionWindowDays} days.
              </p>
            </GlassCard>

            {/* Optional Attribution Code Entry (when unlocked) OR Summary */}
            <GlassCard padding="md" className="space-y-3">
              {!data.attributionApplied ? (
                <form onSubmit={(e) => void handleClaimCode(e)} className="space-y-2.5">
                  <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    Have a referral code?
                  </h3>
                  <p className="text-xs font-medium text-[var(--mh-muted)]">
                    Apply the code from the colleague who invited you. Once saved, attribution is permanently locked to your account.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={claimInput}
                      onChange={(e) => setClaimInput(e.target.value.toUpperCase())}
                      placeholder="e.g. MK7X9P2A"
                      className="flex-1 !min-h-[42px] font-mono uppercase text-xs"
                      maxLength={14}
                    />
                    <SaveButton
                      type="submit"
                      saving={claiming}
                      idleLabel="Apply"
                      savingLabel="Saving…"
                      className="!min-h-[42px] !px-4 text-xs"
                    />
                  </div>
                </form>
              ) : (
                <div className="space-y-2">
                  <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    Performance snapshot
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-[12px] bg-[var(--mh-bg)] p-3">
                      <p className="text-[var(--mh-muted)] font-semibold">Conversion rate</p>
                      <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-navy)]">
                        {data.stats.conversionRatePct}%
                      </p>
                    </div>
                    <div className="rounded-[12px] bg-[var(--mh-bg)] p-3">
                      <p className="text-[var(--mh-muted)] font-semibold">Combined rewards</p>
                      <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-ee)]">
                        {formatKesReferral(data.finances.combinedTotalRewardsKes)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {data.notifications.length > 0 && (
                <div className="pt-2 border-t border-[var(--mh-line)] space-y-2">
                  <p className="text-[11px] font-extrabold uppercase text-[var(--mh-muted)]">
                    Recent updates
                  </p>
                  {data.notifications.slice(0, 3).map((n) => (
                    <div key={n.id} className="text-xs">
                      <p className="font-bold text-[var(--mh-navy)]">{n.title}</p>
                      <p className="text-[11px] text-[var(--mh-muted)]">{n.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'referrals', 'credits', 'commissions', 'withdrawals'] as const).map((f) => (
                <Chip key={f} selected={historyFilter === f} onClick={() => setHistoryFilter(f)}>
                  {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                </Chip>
              ))}
            </div>
            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
              <Search className="h-3.5 w-3.5 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search referrals…"
                className="w-full !pl-8 !min-h-[38px] text-xs"
              />
            </div>
          </div>

          {(historyFilter === 'all' || historyFilter === 'referrals') && (
            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase text-[var(--mh-muted)]">
                Referred Users &amp; Schools (Privacy-Masked)
              </h3>
              {filteredReferrals.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No referrals yet"
                  description="Share your referral link with colleagues or schools to track signups and activations here."
                />
              ) : (
                <div className="divide-y divide-[var(--mh-line)]">
                  {filteredReferrals.map((r) => (
                    <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-extrabold text-[var(--mh-navy)]">
                          {r.referredNameMasked}{' '}
                          {r.schoolNameMasked && <span className="text-[var(--mh-muted)] font-semibold">· {r.schoolNameMasked}</span>}
                        </p>
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          {r.referredRole} · {new Date(r.createdAt).toLocaleDateString('en-KE')}
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-[8px] text-[11px] font-extrabold capitalize ${STATUS_STYLES[r.status] || 'bg-slate-100 text-slate-700'}`}>
                        {r.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(historyFilter === 'all' || historyFilter === 'credits') && data.rewards.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--mh-line)]">
              <h3 className="text-xs font-extrabold uppercase text-[var(--mh-muted)]">
                Wallet Credit Ledger
              </h3>
              <div className="divide-y divide-[var(--mh-line)]">
                {data.rewards.map((rw) => (
                  <div key={rw.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--mh-navy)] truncate">{rw.description}</p>
                      <p className="text-[11px] text-[var(--mh-muted)]">{new Date(rw.createdAt).toLocaleDateString('en-KE')}</p>
                    </div>
                    <span className="font-extrabold tabular-nums text-[#0038c7] shrink-0">
                      +{formatKesReferral(rw.amountKes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(historyFilter === 'all' || historyFilter === 'commissions') && data.commissions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--mh-line)]">
              <h3 className="text-xs font-extrabold uppercase text-[var(--mh-muted)]">
                Cash Commission Ledger
              </h3>
              <div className="divide-y divide-[var(--mh-line)]">
                {data.commissions.map((c) => (
                  <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-[var(--mh-navy)]">{c.narrative}</p>
                      <p className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                        {new Date(c.createdAt).toLocaleDateString('en-KE')} · Clears {new Date(c.maturesAt).toLocaleDateString('en-KE')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-[8px] text-[10.5px] font-extrabold capitalize ${STATUS_STYLES[c.status] || 'bg-slate-100 text-slate-700'}`}>
                        {c.status.replace(/_/g, ' ')}
                      </span>
                      <span className={`font-extrabold tabular-nums ${c.direction === 'debit' ? 'text-[var(--mh-be)]' : 'text-[var(--mh-ee)]'}`}>
                        {c.direction === 'debit' ? '-' : '+'}{formatKesReferral(c.amountKes)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(historyFilter === 'all' || historyFilter === 'withdrawals') && data.withdrawals.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--mh-line)]">
              <h3 className="text-xs font-extrabold uppercase text-[var(--mh-muted)]">
                M-Pesa Withdrawals
              </h3>
              <div className="divide-y divide-[var(--mh-line)]">
                {data.withdrawals.map((w) => (
                  <div key={w.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--mh-navy)]">
                        {w.mpesaPhoneMasked} · Net {formatKesReferral(w.netPayoutKes)}
                      </p>
                      <p className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                        Gross {formatKesReferral(w.grossAmountKes)} · Fee {formatKesReferral(w.feeKes)} {w.mpesaReceipt ? `· Ref ${w.mpesaReceipt}` : ''}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-[8px] text-[10.5px] font-extrabold capitalize ${STATUS_STYLES[w.status] || 'bg-slate-100 text-slate-700'}`}>
                      {w.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {tab === 'leaderboard' && (
        <div className="space-y-4">
          {/* Recognition Tiers */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-[#d9a21b]" aria-hidden="true" />
                <div>
                  <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                    Recognition Level: {data.tier.current?.label ?? 'Participant'}
                  </h3>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    {data.tier.next
                      ? `${data.tier.progressPct}% towards ${data.tier.next.label} (${data.tier.next.minQualifiedReferrals} verified referrals)`
                      : 'Highest ambassador tier achieved!'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleLeaderboard()}
                className="btn-tonal !min-h-[36px] !px-3 text-xs"
              >
                {data.profile.leaderboardOptIn ? 'Visible on leaderboard' : 'Hidden from leaderboard'}
              </button>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[var(--mh-bg-2)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0038c7] transition-all"
                style={{ width: `${data.tier.progressPct}%` }}
              />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {REFERRAL_TIERS.map((t) => {
                const earned =
                  data.stats.verified + data.stats.schoolActivations >= t.minQualifiedReferrals;
                return (
                  <div
                    key={t.id}
                    className={`rounded-[12px] border p-2.5 text-xs ${
                      earned
                        ? 'border-[#0038c7]/30 bg-[#eef5ff]'
                        : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] opacity-75'
                    }`}
                  >
                    <p className="font-extrabold text-[var(--mh-navy)]">{t.label}</p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      {t.minQualifiedReferrals}+ referrals
                    </p>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--mh-muted)]">
              Recognition badges celebrate community impact and do not automatically raise commission percentages.
            </p>
          </GlassCard>

          {/* Leaderboard Table */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] flex items-center gap-1.5">
                <Trophy className="h-4 w-4 text-[#d9a21b]" aria-hidden="true" />
                <span>Top Referrers</span>
              </h3>
              <div className="flex gap-1.5">
                <Chip selected={lbPeriod === 'weekly'} onClick={() => setLbPeriod('weekly')}>
                  Weekly
                </Chip>
                <Chip selected={lbPeriod === 'monthly'} onClick={() => setLbPeriod('monthly')}>
                  Monthly
                </Chip>
              </div>
            </div>

            {loadingLb ? (
              <Skeleton className="h-24 w-full rounded-[12px]" />
            ) : !leaderboard || leaderboard.entries.length === 0 ? (
              <EmptyState
                icon={Trophy}
                title="No leaderboard entries yet"
                description="Refer educators or schools this period to appear on the community leaderboard."
              />
            ) : (
              <div className="divide-y divide-[var(--mh-line)]">
                {leaderboard.entries.map((entry) => (
                  <div key={`${entry.rank}-${entry.displayName}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-7 w-7 rounded-full bg-[var(--mh-bg)] text-[var(--mh-navy)] font-extrabold tabular-nums inline-flex items-center justify-center shrink-0">
                        #{entry.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="font-extrabold text-[var(--mh-navy)] truncate">
                          {entry.displayName}
                        </p>
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          {entry.badge}
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p className="font-extrabold text-[var(--mh-navy)]">
                        {entry.conversions} converted
                      </p>
                      <p className="text-[11px] text-[var(--mh-muted)]">
                        {entry.referralCount} verified · {entry.schoolActivations} schools
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* M-Pesa Withdrawal Sheet */}
      <Sheet
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="Withdraw cash commissions"
        subtitle={`M-Pesa only · Minimum ${formatKesReferral(data.config.minWithdrawalKes)}`}
      >
        <form onSubmit={(e) => void handleWithdrawSubmit(e)} className="space-y-3.5">
          {!data.b2cStatus.configured && (
            <div className="rounded-[12px] bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950 font-semibold">
              Live automated M-Pesa B2C payouts are awaiting Safaricom B2C configuration. Your funds will be safely reserved for finance processing once submitted.
            </div>
          )}

          <div className="rounded-[12px] bg-[var(--mh-bg)] p-3 flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--mh-muted)]">Available to withdraw</span>
            <span className="font-extrabold tabular-nums text-[var(--mh-ee)]">
              {formatKesReferral(data.finances.cashAvailableKes)}
            </span>
          </div>

          <div className="space-y-1">
            <label htmlFor="ref-wd-phone" className="mh-label block">
              M-Pesa phone number
            </label>
            <input
              id="ref-wd-phone"
              type="tel"
              value={wdPhone}
              onChange={(e) => setWdPhone(e.target.value)}
              placeholder="e.g. 0712 345 678"
              className="w-full"
              required
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ref-wd-amount" className="mh-label block">
              Amount (KES)
            </label>
            <input
              id="ref-wd-amount"
              type="number"
              min={data.config.minWithdrawalKes}
              max={data.finances.cashAvailableKes}
              step="1"
              value={wdAmount}
              onChange={(e) => setWdAmount(e.target.value)}
              className="w-full tabular-nums"
              required
            />
          </div>

          <div className="rounded-[12px] border border-[var(--mh-line)] p-3 space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-[var(--mh-muted)] font-semibold">Withdrawal amount</span>
              <span className="font-bold text-[var(--mh-navy)]">{formatKesReferral(wdQuote.grossAmountKes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--mh-muted)] font-semibold">Estimated M-Pesa B2C fee</span>
              <span className="font-bold text-[var(--mh-ae)]">-{formatKesReferral(wdQuote.mpesaFeeKes)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-[var(--mh-line)]">
              <span className="font-extrabold text-[var(--mh-navy)]">Expected net payout</span>
              <span className="font-extrabold text-[var(--mh-ee)]">{formatKesReferral(wdQuote.netPayoutKes)}</span>
            </div>
          </div>

          <SaveButton
            type="submit"
            saving={submittingWd}
            idleLabel="Confirm withdrawal"
            savingLabel="Reserving funds…"
            className="w-full !min-h-[46px]"
          />
        </form>
      </Sheet>
    </div>
  );
}
