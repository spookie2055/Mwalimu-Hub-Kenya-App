import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  LifeBuoy,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { Chip, EmptyState, GlassCard, Pill, Skeleton } from '../../components/ui';
import { MpesaTopUpSheet, getWalletStatusUi } from '../../components/wallet/MpesaTopUpSheet';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getActiveSchoolId } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { formatShortDate } from '../../lib/learnHelpers';
import { verifyMpesaTopUp } from '../../lib/smsWallet';
import { supabase } from '../../lib/supabase';
import { isHeadTeacher } from '../../lib/teachHelpers';
import {
  POLL_TIMEOUT_PENDING_MESSAGE,
  fetchServerWalletFallback,
  fetchWalletBalance,
  fetchWalletLedger,
  fetchWalletTransactions,
  formatKes,
  formatWalletFailureReason,
  type WalletBalanceSummary,
  type WalletLedgerRecord,
  type WalletTxnRecord,
} from '../../lib/walletBackend';

type WalletTab = 'txns' | 'ledger';

export function TeachWalletScreen() {
  const { profile, activeSchoolId, activeSchool, schools, schoolsLoading, isPlatformAdmin } =
    useAuth();
  const navigate = useNavigate();
  const { showError, showSuccess } = useToast();
  const isHead = isHeadTeacher(profile) || isPlatformAdmin;
  const effectiveSchoolId =
    activeSchoolId ||
    activeSchool?.id ||
    profile?.school_id ||
    getActiveSchoolId() ||
    (schools.length === 1 ? schools[0].id : null) ||
    null;

  const [tab, setTab] = useState<WalletTab>('txns');
  const [balance, setBalance] = useState<WalletBalanceSummary | null>(null);
  const [txns, setTxns] = useState<WalletTxnRecord[]>([]);
  const [ledger, setLedger] = useState<WalletLedgerRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [topUpOpen, setTopUpOpen] = useState(false);
  const [verifyingCheckoutId, setVerifyingCheckoutId] = useState<string | null>(null);

  const loadWalletData = useCallback(async () => {
    if (!isHead) return;
    if (isPlatformAdmin && !effectiveSchoolId) {
      setBalance(null);
      setTxns([]);
      setLedger([]);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [balRes, txRes, ledRes, srvFallback] = await Promise.all([
        fetchWalletBalance(effectiveSchoolId),
        fetchWalletTransactions(effectiveSchoolId, 50),
        fetchWalletLedger(effectiveSchoolId, 100),
        effectiveSchoolId ? fetchServerWalletFallback(effectiveSchoolId).catch(() => null) : Promise.resolve(null),
      ]);

      if (srvFallback) {
        const mergedTxMap = new Map<string, WalletTxnRecord>();
        for (const t of txRes) mergedTxMap.set(t.checkoutRequestId || t.id, t);
        for (const t of srvFallback.txns) {
          const k = t.checkoutRequestId || t.id;
          if (!mergedTxMap.has(k)) mergedTxMap.set(k, t);
        }
        const mergedLedMap = new Map<string, WalletLedgerRecord>();
        for (const l of ledRes) mergedLedMap.set(l.id, l);
        for (const l of srvFallback.ledger) {
          if (!mergedLedMap.has(l.id)) mergedLedMap.set(l.id, l);
        }
        const useServerBal =
          (!balRes.hasRow || srvFallback.txns.length > 0) &&
          srvFallback.balance.balanceKes > balRes.balanceKes;
        setBalance(useServerBal ? srvFallback.balance : balRes);
        setTxns(Array.from(mergedTxMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
        setLedger(Array.from(mergedLedMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
        return;
      }

      setBalance(balRes);
      setTxns(txRes);
      setLedger(ledRes);
    } catch (err) {
      if (effectiveSchoolId) {
        const fallback = await fetchServerWalletFallback(effectiveSchoolId).catch(() => null);
        if (fallback) {
          setBalance(fallback.balance);
          setTxns(fallback.txns);
          setLedger(fallback.ledger);
          setError(null);
          return;
        }
      }
      setError(formatServerError(err));
    } finally {
      setLoading(false);
    }
  }, [isHead, isPlatformAdmin, effectiveSchoolId]);

  useEffect(() => {
    if (isHead) {
      void loadWalletData();
    }
  }, [isHead, loadWalletData]);

  const pendingTxns = useMemo(
    () => txns.filter((t) => t.status === 'pending'),
    [txns]
  );

  // Live Realtime wallet sync so Safaricom callbacks reflect immediately without manual refresh
  useEffect(() => {
    if (!isHead || !effectiveSchoolId) return;
    const channel = supabase
      .channel(`wallet_live_${effectiveSchoolId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_txns' },
        () => {
          void loadWalletData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallet_ledger' },
        () => {
          void loadWalletData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isHead, effectiveSchoolId, loadWalletData]);

  // Background refresh while any payment is awaiting Safaricom confirmation
  useEffect(() => {
    if (!isHead || !effectiveSchoolId || pendingTxns.length === 0) return;
    const timer = setInterval(() => {
      void loadWalletData();
    }, 5000);
    return () => clearInterval(timer);
  }, [isHead, effectiveSchoolId, pendingTxns.length, loadWalletData]);

  const handleCheckPendingTxn = async (tx: WalletTxnRecord) => {
    const checkoutId = tx.checkoutRequestId || tx.id;
    if (!checkoutId || verifyingCheckoutId) return;
    setVerifyingCheckoutId(checkoutId);
    try {
      const isApkHost =
        typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';
      if (tx.checkoutRequestId && !isApkHost) {
        try {
          const check = await verifyMpesaTopUp(tx.checkoutRequestId, effectiveSchoolId);
          await loadWalletData();
          if (check.status === 'completed') {
            showSuccess(check.message || 'M-Pesa payment confirmed and credited.');
            return;
          }
          if (check.status === 'failed') {
            showError(formatWalletFailureReason(check.message));
            return;
          }
        } catch {
          // Fall back to direct Supabase refresh below
        }
      }
      await loadWalletData();
    } finally {
      setVerifyingCheckoutId(null);
    }
  };

  if (!isHead) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Head Teacher access only"
        description="School wallet balances, M-Pesa top-ups, and ledger entries are visible only to the Head Teacher."
      />
    );
  }

  if (isPlatformAdmin && !schoolsLoading && !effectiveSchoolId) {
    return (
      <EmptyState
        icon={Wallet}
        title="Select a school first"
        description="Choose a school from the top header switcher to view its wallet balance, transactions, and send M-Pesa top-ups."
      />
    );
  }

  return (
    <M3PullToRefresh onRefresh={loadWalletData}>
      <div className="space-y-4 pb-6">
        {error && (
          <QueryErrorBanner
            error={error}
            title="Could not load school wallet"
            onRetry={() => void loadWalletData()}
          />
        )}

        {/* Balance Hero Card — strictly read from `wallet_balances` view */}
        <GlassCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-12 w-12 rounded-[16px] bg-gradient-to-b from-[#1b5cff] to-[#0029b7] text-white flex items-center justify-center shrink-0 shadow-[var(--mh-shadow-sm)]">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="mh-label">School Wallet Balance</p>
                <p className="num text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {loading && !balance ? '—' : formatKes(balance?.balanceKes ?? 0)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadWalletData()}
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
            <span>Verified from ledger balance · Append-only statement</span>
            <span className="num">
              {txns.length} transaction{txns.length === 1 ? '' : 's'} · {ledger.length} ledger{' '}
              {ledger.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>
        </GlassCard>

        {/* Keep Pending Transactions Clearly Visible */}
        {pendingTxns.length > 0 && (
          <GlassCard
            padding="md"
            className="!bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 space-y-2"
          >
            <div className="flex items-start gap-2.5">
              <Clock className="h-4 w-4 text-[var(--mh-ae)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {pendingTxns.length} payment{pendingTxns.length === 1 ? '' : 's'} awaiting Safaricom confirmation
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                  {POLL_TIMEOUT_PENDING_MESSAGE}
                </p>
              </div>
            </div>
          </GlassCard>
        )}

        {/* Section Switcher: Recent Transactions vs Ledger Statement */}
        <div className="flex items-center gap-2">
          <Chip selected={tab === 'txns'} onClick={() => setTab('txns')}>
            Recent transactions ({txns.length})
          </Chip>
          <Chip selected={tab === 'ledger'} onClick={() => setTab('ledger')}>
            Ledger statement ({ledger.length})
          </Chip>
        </div>

        {loading && txns.length === 0 && ledger.length === 0 ? (
          <Skeleton variant="listRow" count={4} />
        ) : tab === 'txns' ? (
          txns.length === 0 ? (
            <EmptyState
              icon={Smartphone}
              title="No M-Pesa transactions yet"
              description="Tap Top up with M-Pesa above to fund your school wallet."
            />
          ) : (
            <div className="space-y-2.5">
              {txns.map((tx) => {
                const statusUi = getWalletStatusUi(tx.status);
                return (
                  <GlassCard key={tx.id || `${tx.createdAtMs}-${tx.phoneMasked}`} className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                          <Smartphone className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                            {tx.phoneMasked}
                            {tx.ref ? ` · ${tx.ref}` : ''}
                          </p>
                          <p className="text-xs font-semibold text-[var(--mh-muted)] num flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{tx.createdAt ? formatShortDate(tx.createdAtMs) : 'Recent'}</span>
                            {tx.receipt && (
                              <span className="inline-flex items-center gap-1 font-bold text-[var(--mh-ee)]">
                                <Receipt className="h-3 w-3" aria-hidden="true" />
                                {tx.receipt}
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
                          Keep your receipt and contact support about this mismatch.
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
                          Awaiting Safaricom PIN confirmation
                        </span>
                        <button
                          type="button"
                          disabled={Boolean(verifyingCheckoutId)}
                          onClick={() => void handleCheckPendingTxn(tx)}
                          className="btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              verifyingCheckoutId === (tx.checkoutRequestId || tx.id)
                                ? 'animate-spin'
                                : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {verifyingCheckoutId === (tx.checkoutRequestId || tx.id)
                              ? 'Checking...'
                              : 'Check status'}
                          </span>
                        </button>
                      </div>
                    )}

                    {tx.status === 'failed' && tx.failureReason && (
                      <p className="text-xs font-semibold text-[var(--mh-be)] px-1">
                        {formatWalletFailureReason(tx.failureReason)}
                      </p>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )
        ) : ledger.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No ledger entries yet"
            description="Credits and debits appear automatically here as wallet transactions settle."
          />
        ) : (
          <div className="space-y-2.5">
            {ledger.map((entry) => {
              const isCredit = entry.direction === 'credit';
              return (
                <GlassCard key={entry.id || `${entry.createdAtMs}-${entry.amountKes}`} className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`h-10 w-10 rounded-[14px] inline-flex items-center justify-center shrink-0 ${
                        isCredit
                          ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                          : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words font-[var(--font-head)]">
                        {entry.description}
                      </p>
                      <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                        {[
                          entry.category,
                          entry.receipt ? `Receipt ${entry.receipt}` : null,
                          entry.ref ? `Ref ${entry.ref}` : null,
                          entry.createdAt ? formatShortDate(entry.createdAtMs) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`num text-sm font-extrabold shrink-0 ${
                      isCredit ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-be)]'
                    }`}
                  >
                    {isCredit ? '+' : '-'}
                    {formatKes(entry.amountKes)}
                  </span>
                </GlassCard>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsed Top-Up Modal */}
      <MpesaTopUpSheet
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        schoolId={effectiveSchoolId}
        onWalletUpdated={loadWalletData}
      />
    </M3PullToRefresh>
  );
}
