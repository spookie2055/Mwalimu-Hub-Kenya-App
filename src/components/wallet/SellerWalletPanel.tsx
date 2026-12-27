import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Percent,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  wafulaApi,
  type AdminLibraryPurchaseRecord,
  type PlatformProfitPayout,
  type PublicLibraryItem,
  type PublicLibraryTaxConfig,
  type SellerPayoutRequest,
  type SellerSalesLedgerEntry,
  type SellerWalletRecord,
} from '../../lib/wafulaApi';
import { GlassCard, Pill } from '../ui';

function fmtKes(amount: number): string {
  return `KSh ${Number(amount || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface SellerWalletPanelProps {
  /** When true, also loads admin Seller Wallet applications, tax settings, and combined sales ledger */
  adminMode?: boolean;
}

export function SellerWalletPanel({ adminMode = false }: SellerWalletPanelProps) {
  const { profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<SellerWalletRecord | null>(null);
  const [taxPercent, setTaxPercent] = useState(15);
  const [myResources, setMyResources] = useState<PublicLibraryItem[]>([]);
  const [mySales, setMySales] = useState<SellerSalesLedgerEntry[]>([]);
  const [myPayouts, setMyPayouts] = useState<SellerPayoutRequest[]>([]);

  // Application form
  const [displayName, setDisplayName] = useState(profile?.name || profile?.username || '');
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [applying, setApplying] = useState(false);

  // Payout form
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [requestingPayout, setRequestingPayout] = useState(false);

  // Admin state
  const [adminTaxConfig, setAdminTaxConfig] = useState<PublicLibraryTaxConfig | null>(null);
  const [taxInput, setTaxInput] = useState('15');
  const [savingTax, setSavingTax] = useState(false);
  const [adminTotals, setAdminTotals] = useState({
    totalSellers: 0,
    approvedSellers: 0,
    pendingApplications: 0,
    totalSellerBalanceKes: 0,
    grossSalesKes: 0,
    totalTaxWithheldKes: 0,
    netCreditedSellersKes: 0,
    totalSalesCount: 0,
    pendingPayoutsKes: 0,
    platformWithdrawnKes: 0,
    platformAvailableProfitKes: 0,
  });
  const [serverIsPlatformAdmin, setServerIsPlatformAdmin] = useState(false);
  const [platformMigrationRequired, setPlatformMigrationRequired] = useState(false);
  const [platformPayouts, setPlatformPayouts] = useState<PlatformProfitPayout[]>([]);
  const [platformWithdrawAmount, setPlatformWithdrawAmount] = useState('');
  const [platformWithdrawPhone, setPlatformWithdrawPhone] = useState('');
  const [platformWithdrawNote, setPlatformWithdrawNote] = useState('');
  const [withdrawingPlatformProfit, setWithdrawingPlatformProfit] = useState(false);

  // Delayed payment search by M-Pesa transaction code / ref
  const [purchaseSearchQuery, setPurchaseSearchQuery] = useState('');
  const [purchaseResults, setPurchaseResults] = useState<AdminLibraryPurchaseRecord[]>([]);
  const [searchingPurchases, setSearchingPurchases] = useState(false);
  const [purchaseSearchDone, setPurchaseSearchDone] = useState(false);
  const [reviewingPurchaseId, setReviewingPurchaseId] = useState<string | null>(null);

  const [allWallets, setAllWallets] = useState<SellerWalletRecord[]>([]);
  const [allSales, setAllSales] = useState<SellerSalesLedgerEntry[]>([]);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const me = await wafulaApi.getSellerWalletMe();
      setWallet(me.wallet);
      setTaxPercent(me.taxPercent);
      setMyResources(me.resources ?? []);
      setMySales(me.sales ?? []);
      setMyPayouts(me.payouts ?? []);
      if (me.wallet?.displayName) {
        setDisplayName((prev) => prev || me.wallet!.displayName);
      }

      if (adminMode) {
        const adm = await wafulaApi.getAdminSellerWalletOverview();
        setAdminTaxConfig(adm.taxConfig);
        setTaxInput(String(adm.taxConfig.taxPercent));
        setAdminTotals({
          ...adm.totals,
          platformWithdrawnKes: adm.totals.platformWithdrawnKes ?? 0,
          platformAvailableProfitKes: adm.totals.platformAvailableProfitKes ?? 0,
        });
        setServerIsPlatformAdmin(Boolean(adm.isPlatformAdmin));
        setPlatformMigrationRequired(Boolean(adm.platformPayoutsMigrationRequired));
        setPlatformPayouts(adm.platformPayouts ?? []);
        setAllWallets(adm.wallets ?? []);
        setAllSales(adm.salesLedger ?? []);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load Seller Wallet right now.';
      setLoadError(msg);
      showError(msg);
    } finally {
      setLoading(false);
    }
  }, [adminMode, showError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    setApplying(true);
    try {
      const res = await wafulaApi.applySellerWallet({
        displayName: displayName.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
      });
      setWallet(res.wallet);
      showSuccess(
        res.wallet.status === 'approved'
          ? 'Seller Wallet is approved and ready!'
          : 'Seller Wallet application submitted for review.'
      );
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setApplying(false);
    }
  };

  const handleWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    const amountKes = Number(payoutAmount);
    if (!Number.isFinite(amountKes) || amountKes < 50) {
      showError('Minimum payout request is KSh 50.');
      return;
    }
    setRequestingPayout(true);
    try {
      const res = await wafulaApi.requestSellerPayout({
        amountKes,
        phone: payoutPhone.trim(),
      });
      setWallet(res.wallet);
      setPayoutAmount('');
      showSuccess(`Payout request of ${fmtKes(amountKes)} submitted.`);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setRequestingPayout(false);
    }
  };

  const handleReview = async (userId: string, status: 'approved' | 'rejected') => {
    setReviewingId(userId);
    try {
      await wafulaApi.reviewSellerApplication(
        userId,
        status,
        status === 'approved' ? 'Approved to sell view-only resources in Public Library.' : 'Please verify details and reapply.'
      );
      showSuccess(status === 'approved' ? 'Seller Wallet approved.' : 'Application rejected.');
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setReviewingId(null);
    }
  };

  const handleSaveTax = async (e: FormEvent) => {
    e.preventDefault();
    const nextPct = Number(taxInput);
    if (!Number.isFinite(nextPct) || nextPct < 0 || nextPct > 50) {
      showError('Tax percentage must be between 0% and 50%.');
      return;
    }
    setSavingTax(true);
    try {
      const res = await wafulaApi.updatePublicLibraryTaxConfig(nextPct);
      setAdminTaxConfig(res.taxConfig);
      setTaxPercent(res.taxConfig.taxPercent);
      showSuccess(`Public Library tax rate updated to ${res.taxConfig.taxPercent}%.`);
    } catch (err) {
      showError(err);
    } finally {
      setSavingTax(false);
    }
  };

  const handlePlatformWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    const amountKes = Number(platformWithdrawAmount);
    if (!Number.isFinite(amountKes) || amountKes < 50) {
      showError('Minimum platform profit withdrawal is KSh 50.');
      return;
    }
    setWithdrawingPlatformProfit(true);
    try {
      const res = await wafulaApi.withdrawPlatformProfit({
        amountKes,
        phone: platformWithdrawPhone.trim(),
        note: platformWithdrawNote.trim() || undefined,
      });
      setPlatformWithdrawAmount('');
      setPlatformWithdrawNote('');
      showSuccess(res.message || `Withdrawal of ${fmtKes(amountKes)} recorded.`);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setWithdrawingPlatformProfit(false);
    }
  };

  const handleSearchPurchases = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setSearchingPurchases(true);
    try {
      const res = await wafulaApi.searchAdminLibraryPurchases(purchaseSearchQuery.trim());
      setPurchaseResults(res.purchases ?? []);
      setPurchaseSearchDone(true);
    } catch (err) {
      showError(err);
    } finally {
      setSearchingPurchases(false);
    }
  };

  const handleReviewPurchase = async (purchaseId: string, decision: 'approve' | 'reject') => {
    setReviewingPurchaseId(purchaseId);
    try {
      await wafulaApi.reviewLibraryPurchaseVerification(
        purchaseId,
        decision,
        decision === 'approve'
          ? 'Verified against Till 4374216 M-Pesa statement.'
          : 'Could not confirm this M-Pesa transaction code.'
      );
      showSuccess(
        decision === 'approve'
          ? 'Payment verified, access unlocked, and teacher Seller Wallet credited.'
          : 'Payment marked rejected.'
      );
      await Promise.all([handleSearchPurchases(), loadData()]);
    } catch (err) {
      showError(err);
    } finally {
      setReviewingPurchaseId(null);
    }
  };

  const exportSalesCsv = (rows: SellerSalesLedgerEntry[], fileName: string) => {
    const headers = [
      'Date',
      'Resource',
      'Seller',
      'Buyer',
      'Gross (KES)',
      'Tax %',
      'Tax Withheld (KES)',
      'Net Seller (KES)',
    ];
    const body = rows.map((r) => [
      r.createdAt,
      r.resourceTitle.replace(/"/g, '""'),
      r.sellerName.replace(/"/g, '""'),
      r.buyerPhoneMasked,
      String(r.grossAmountKes),
      String(r.taxPercent),
      String(r.taxAmountKes),
      String(r.netSellerAmountKes),
    ]);
    const csv = [headers, ...body]
      .map((line) => line.map((c) => `"${c}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] inline-flex items-center gap-2">
            <Store className="h-4.5 w-4.5 text-[#1e40af]" aria-hidden="true" />
            Seller Wallet &amp; Public Library Earnings
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Earn in-app from view-only Public Library resources. Current tax deduction: <strong>{taxPercent}%</strong> per paid sale.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="underline font-extrabold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* TEACHER PERSONAL SELLER WALLET */}
      {!wallet || wallet.status === 'rejected' ? (
        <GlassCard padding="md" className="space-y-3 border border-blue-200/70">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-[var(--mh-navy)]">
                {wallet?.status === 'rejected' ? 'Reapply for a Seller Wallet' : 'Apply for a Seller Wallet'}
              </p>
              <p className="text-xs text-[var(--mh-muted)]">
                Only verified teachers inside Mwalimu Hub can publish premium resources to the Public Library and earn money in-app.
              </p>
            </div>
            {wallet?.status === 'rejected' && <Pill tone="be">Rejected</Pill>}
          </div>
          {wallet?.reviewNote && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 rounded-xl p-2.5">
              Note: {wallet.reviewNote}
            </p>
          )}
          <form onSubmit={handleApply} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-bold text-[var(--mh-muted)]">Display / Publisher Name</label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Tr. Grace Wanjiku"
                className="w-full !text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-[var(--mh-muted)]">M-Pesa Payout Number</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0712 345 678"
                className="w-full !text-sm"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-bold text-[var(--mh-muted)]">Subjects &amp; Resources You Teach (optional)</label>
              <input
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Grade 7–9 Mathematics & Integrated Science revision notes"
                className="w-full !text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                Platform tax rate: <strong>{taxPercent}%</strong> deducted per sale before crediting your Seller Wallet.
              </span>
              <button
                type="submit"
                disabled={applying}
                className="btn-primary !min-h-[42px] !px-5 text-xs"
              >
                {applying ? 'Submitting…' : 'Submit Seller Wallet Application'}
              </button>
            </div>
          </form>
        </GlassCard>
      ) : (
        <GlassCard padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-9 w-9 rounded-xl bg-blue-50 text-[#1e40af] inline-flex items-center justify-center">
                <Wallet className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-[var(--mh-navy)]">{wallet.displayName}</p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Payout phone: {wallet.phoneMasked} · {myResources.length} published resource{myResources.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <Pill tone={wallet.status === 'approved' ? 'ee' : 'ae'}>
              {wallet.status === 'approved' ? 'Approved Seller' : 'Pending Approval'}
            </Pill>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[var(--mh-bg-2)] p-3">
              <p className="text-[10.5px] font-bold text-[var(--mh-muted)]">Available Balance</p>
              <p className="text-base font-extrabold text-[#1e40af] num">{fmtKes(wallet.balanceKes)}</p>
            </div>
            <div className="rounded-xl bg-[var(--mh-bg-2)] p-3">
              <p className="text-[10.5px] font-bold text-[var(--mh-muted)]">Gross Sales</p>
              <p className="text-base font-extrabold text-[var(--mh-navy)] num">{fmtKes(wallet.grossEarningsKes)}</p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="text-[10.5px] font-bold text-amber-800">Tax Withheld ({taxPercent}%)</p>
              <p className="text-base font-extrabold text-amber-900 num">{fmtKes(wallet.taxWithheldKes)}</p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="text-[10.5px] font-bold text-emerald-800">Net Credited</p>
              <p className="text-base font-extrabold text-emerald-900 num">{fmtKes(wallet.netEarningsKes)}</p>
            </div>
          </div>

          {wallet.status === 'approved' && (
            <form onSubmit={handleWithdraw} className="rounded-xl border border-[var(--mh-line)] p-3 flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1 space-y-1">
                <label className="text-[11px] font-bold text-[var(--mh-muted)]">Request Payout Amount (KES)</label>
                <input
                  type="number"
                  min={50}
                  max={Math.max(50, wallet.balanceKes)}
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  placeholder="Min KSh 50"
                  className="w-full !text-sm !py-2"
                />
              </div>
              <div className="flex-1 space-y-1">
                <label className="text-[11px] font-bold text-[var(--mh-muted)]">M-Pesa Number</label>
                <input
                  required
                  value={payoutPhone}
                  onChange={(e) => setPayoutPhone(e.target.value)}
                  placeholder="0712 345 678"
                  className="w-full !text-sm !py-2"
                />
              </div>
              <button
                type="submit"
                disabled={requestingPayout || wallet.balanceKes < 50}
                className="btn-primary !min-h-[42px] !px-4 text-xs shrink-0 disabled:opacity-50"
              >
                {requestingPayout ? 'Requesting…' : 'Request Payout'}
              </button>
            </form>
          )}

          {mySales.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-[var(--mh-navy)]">My Library Sales ({mySales.length})</p>
                <button
                  type="button"
                  onClick={() => exportSalesCsv(mySales, 'my-library-sales.csv')}
                  className="text-xs font-bold text-[#1e40af] inline-flex items-center gap-1 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[10.5px] uppercase text-[var(--mh-muted)] border-b border-[var(--mh-line)]">
                    <tr>
                      <th className="py-2 pr-3">Resource</th>
                      <th className="py-2 pr-3">Gross</th>
                      <th className="py-2 pr-3">Tax</th>
                      <th className="py-2">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mh-line)]">
                    {mySales.slice(0, 15).map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 pr-3 font-semibold">{s.resourceTitle}</td>
                        <td className="py-2 pr-3 num">{fmtKes(s.grossAmountKes)}</td>
                        <td className="py-2 pr-3 num text-amber-700">{fmtKes(s.taxAmountKes)} ({s.taxPercent}%)</td>
                        <td className="py-2 num font-bold text-emerald-700">{fmtKes(s.netSellerAmountKes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {myPayouts.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-extrabold text-[var(--mh-navy)]">Recent Payout Requests</p>
              <div className="space-y-1">
                {myPayouts.slice(0, 5).map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs bg-[var(--mh-bg-2)] rounded-lg px-3 py-2">
                    <span className="font-semibold">{fmtKes(p.amountKes)} → {p.phoneMasked}</span>
                    <Pill tone={p.status === 'paid' ? 'ee' : p.status === 'rejected' ? 'be' : 'ae'}>
                      {p.status}
                    </Pill>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {/* ADMIN SECTION: ALL SELLER WALLETS, APPROVALS, TAX RATE & COMBINED SALES */}
      {adminMode && (
        <div className="space-y-4 pt-2 border-t border-[var(--mh-line)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#1e40af]" aria-hidden="true" />
              Seller Wallets &amp; Tax Administration
            </h4>
            <button
              type="button"
              onClick={() => exportSalesCsv(allSales, 'public-library-sales-ledger.csv')}
              className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export All Sales CSV
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard padding="sm">
              <p className="text-[11px] font-bold text-[var(--mh-muted)]">Gross Library Sales</p>
              <p className="text-lg font-extrabold num text-[var(--mh-navy)]">{fmtKes(adminTotals.grossSalesKes)}</p>
              <p className="text-[10.5px] text-[var(--mh-muted)]">{adminTotals.totalSalesCount} verified sales</p>
            </GlassCard>
            <GlassCard padding="sm">
              <p className="text-[11px] font-bold text-amber-800">Total Tax Withheld</p>
              <p className="text-lg font-extrabold num text-amber-900">{fmtKes(adminTotals.totalTaxWithheldKes)}</p>
              <p className="text-[10.5px] text-amber-700">Rate: {adminTaxConfig?.taxPercent ?? taxPercent}%</p>
            </GlassCard>
            <GlassCard padding="sm">
              <p className="text-[11px] font-bold text-emerald-800">Seller Balances Held</p>
              <p className="text-lg font-extrabold num text-emerald-900">{fmtKes(adminTotals.totalSellerBalanceKes)}</p>
              <p className="text-[10.5px] text-emerald-700">{adminTotals.approvedSellers} approved sellers</p>
            </GlassCard>
            <GlassCard padding="sm">
              <p className="text-[11px] font-bold text-[var(--mh-muted)]">Pending Reviews</p>
              <p className="text-lg font-extrabold num text-[#1e40af]">{adminTotals.pendingApplications}</p>
              <p className="text-[10.5px] text-[var(--mh-muted)]">Pending payouts: {fmtKes(adminTotals.pendingPayoutsKes)}</p>
            </GlassCard>
          </div>

          {/* Tax Percentage Control */}
          <GlassCard padding="sm">
            <form onSubmit={handleSaveTax} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1">
                  <Percent className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
                  Public Library Tax / Commission (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={taxInput}
                  onChange={(e) => setTaxInput(e.target.value)}
                  className="w-32 !text-sm !py-2"
                />
              </div>
              <button
                type="submit"
                disabled={savingTax}
                className="btn-primary !min-h-[40px] !px-4 text-xs"
              >
                {savingTax ? 'Saving…' : 'Update Tax Rate'}
              </button>
              <p className="text-[11px] font-medium text-[var(--mh-muted)]">
                Applies automatically to every future paid Public Library unlock (Buy Goods Till <strong>4374216</strong>).
              </p>
            </form>
          </GlassCard>

          {/* Platform Profit & Withdraw to M-Pesa (Platform Admin only) */}
          {serverIsPlatformAdmin && (
            <GlassCard padding="md" className="space-y-3 border border-emerald-200/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-[var(--mh-navy)]">
                    Platform Profit &amp; Withdraw to M-Pesa
                  </p>
                  <p className="text-[11px] text-[var(--mh-muted)]">
                    Withdraw platform commission/tax earned from verified Public Library sales to your M-Pesa number.
                  </p>
                </div>
                <Pill tone="ee">Available: {fmtKes(adminTotals.platformAvailableProfitKes)}</Pill>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-[var(--mh-bg-2)] p-2.5">
                  <p className="text-[10.5px] font-bold text-[var(--mh-muted)]">Profit Earned</p>
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] num">
                    {fmtKes(adminTotals.totalTaxWithheldKes)}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 p-2.5">
                  <p className="text-[10.5px] font-bold text-amber-800">Withdrawn / Pending</p>
                  <p className="text-sm font-extrabold text-amber-900 num">
                    {fmtKes(adminTotals.platformWithdrawnKes)}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 p-2.5">
                  <p className="text-[10.5px] font-bold text-emerald-800">Available Profit</p>
                  <p className="text-sm font-extrabold text-emerald-900 num">
                    {fmtKes(adminTotals.platformAvailableProfitKes)}
                  </p>
                </div>
              </div>

              {platformMigrationRequired && (
                <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  Run the new Supabase migration (<code>20261227_platform_profit_withdrawals.sql</code>) to enable persistent platform profit withdrawals.
                </p>
              )}

              <form onSubmit={handlePlatformWithdraw} className="grid gap-2 sm:grid-cols-4 sm:items-end">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[var(--mh-muted)]">Amount (KES)</label>
                  <input
                    type="number"
                    min={50}
                    max={Math.max(50, adminTotals.platformAvailableProfitKes)}
                    required
                    value={platformWithdrawAmount}
                    onChange={(e) => setPlatformWithdrawAmount(e.target.value)}
                    placeholder="Min KSh 50"
                    className="w-full !text-sm !py-2"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[var(--mh-muted)]">M-Pesa Number</label>
                  <input
                    required
                    value={platformWithdrawPhone}
                    onChange={(e) => setPlatformWithdrawPhone(e.target.value)}
                    placeholder="0712 345 678"
                    className="w-full !text-sm !py-2"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[var(--mh-muted)]">Note (optional)</label>
                  <input
                    value={platformWithdrawNote}
                    onChange={(e) => setPlatformWithdrawNote(e.target.value)}
                    placeholder="e.g. Monthly profit"
                    className="w-full !text-sm !py-2"
                  />
                </div>
                <button
                  type="submit"
                  disabled={withdrawingPlatformProfit || adminTotals.platformAvailableProfitKes < 50}
                  className="btn-primary !min-h-[42px] !px-4 text-xs disabled:opacity-50"
                >
                  {withdrawingPlatformProfit ? 'Submitting…' : 'Withdraw Profit'}
                </button>
              </form>

              {platformPayouts.length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="text-[11px] font-extrabold text-[var(--mh-navy)]">Recent Profit Withdrawals</p>
                  {platformPayouts.slice(0, 6).map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[var(--mh-bg-2)] rounded-lg px-3 py-2">
                      <span className="font-semibold">
                        {fmtKes(p.amountKes)} → {p.phoneMasked}
                        {p.note ? ` · ${p.note}` : ''}
                      </span>
                      <Pill tone={p.status === 'paid' ? 'ee' : p.status === 'rejected' ? 'be' : 'ae'}>
                        {p.status}
                      </Pill>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          )}

          {/* Delayed Payment Lookup (Search by M-Pesa Transaction Code / Phone / Ref) */}
          <GlassCard padding="md" className="space-y-3">
            <div>
              <p className="text-xs font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
                Delayed Payment Search (M-Pesa Code / Till 4374216)
              </p>
              <p className="text-[11px] text-[var(--mh-muted)]">
                Search any M-Pesa transaction code (e.g. TJG8X2K9LM), checkout reference, phone, or buyer email to verify and unlock a delayed payment.
              </p>
            </div>
            <form onSubmit={(e) => void handleSearchPurchases(e)} className="flex flex-wrap gap-2">
              <input
                value={purchaseSearchQuery}
                onChange={(e) => setPurchaseSearchQuery(e.target.value)}
                placeholder="Enter M-Pesa code, phone, email, or leave blank for latest…"
                className="flex-1 min-w-[200px] !text-sm !py-2"
                aria-label="Search library payments by M-Pesa transaction code"
              />
              <button
                type="submit"
                disabled={searchingPurchases}
                className="btn-primary !min-h-[40px] !px-4 text-xs inline-flex items-center gap-1.5"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                {searchingPurchases ? 'Searching…' : 'Search Payments'}
              </button>
            </form>

            {purchaseSearchDone && (
              purchaseResults.length === 0 ? (
                <p className="text-xs text-[var(--mh-muted)]">No matching library payments found.</p>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {purchaseResults.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-[var(--mh-line)] p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-extrabold text-[var(--mh-navy)] truncate">
                          {p.resourceTitle} · {fmtKes(p.amountKes)}
                        </p>
                        <p className="text-[11px] text-[var(--mh-muted)]">
                          Code: <strong className="select-all text-[var(--mh-navy)]">{p.mpesaReceipt || 'Pending'}</strong>
                          {' · '}Phone: {p.buyerPhoneMasked || '—'}
                          {p.buyerEmail ? ` · ${p.buyerEmail}` : ''}
                        </p>
                        {p.reviewNote && (
                          <p className="text-[10.5px] text-[var(--mh-muted)]">{p.reviewNote}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Pill
                          tone={
                            p.status === 'verified'
                              ? 'ee'
                              : p.status === 'failed' || p.status === 'rejected'
                                ? 'be'
                                : 'ae'
                          }
                        >
                          {p.status}
                        </Pill>
                        {p.status !== 'verified' && p.status !== 'rejected' && (
                          <>
                            <button
                              type="button"
                              disabled={reviewingPurchaseId === p.id}
                              onClick={() => void handleReviewPurchase(p.id, 'approve')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Verify &amp; Unlock
                            </button>
                            <button
                              type="button"
                              disabled={reviewingPurchaseId === p.id}
                              onClick={() => void handleReviewPurchase(p.id, 'reject')}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </GlassCard>

          {/* Applications & Sellers Table */}
          <GlassCard padding="md" className="space-y-2.5">
            <p className="text-xs font-extrabold text-[var(--mh-navy)]">
              Teacher Seller Wallets ({allWallets.length})
            </p>
            {allWallets.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No Seller Wallet applications yet.</p>
            ) : (
              <div className="space-y-2">
                {allWallets.map((w) => (
                  <div
                    key={w.userId}
                    className="rounded-xl border border-[var(--mh-line)] p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-[var(--mh-navy)]">{w.displayName}</p>
                      <p className="text-[11px] text-[var(--mh-muted)]">
                        {w.phoneMasked} · Balance: <strong>{fmtKes(w.balanceKes)}</strong> · Gross: {fmtKes(w.grossEarningsKes)} · Tax: {fmtKes(w.taxWithheldKes)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {w.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={reviewingId === w.userId}
                            onClick={() => void handleReview(w.userId, 'approved')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === w.userId}
                            onClick={() => void handleReview(w.userId, 'rejected')}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Reject
                          </button>
                        </>
                      ) : w.status === 'approved' ? (
                        <Pill tone="ee">Approved</Pill>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Rejected
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
