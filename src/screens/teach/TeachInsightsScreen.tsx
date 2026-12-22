import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Filter,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  ShieldAlert,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
} from '../../components/ui';
import { FinancialControlCentre } from '../../components/monetisation/FinancialControlCentre';
import { MpesaTopUpSheet } from '../../components/wallet/MpesaTopUpSheet';
import { SellerWalletPanel } from '../../components/wallet/SellerWalletPanel';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { isHeadTeacher } from '../../lib/teachHelpers';
import {
  fetchWalletLedger,
  fetchWalletStatusEdge,
  type WalletBalanceSummary,
  type WalletLedgerRecord,
} from '../../lib/walletBackend';
import {
  wafulaApi,
  type SellerSalesLedgerEntry,
} from '../../lib/wafulaApi';

// [9] Admin Finance Insights: Supabase wallet_balances + wallet_ledger income vs spending,
// Weekly/Monthly charts, Top spending categories, Filterable ledger transactions, and CSV export.

interface UnifiedTransaction {
  id: string;
  ts: number;
  kind: 'income' | 'spending';
  wallet: string;
  category: string;
  description: string;
  amountKes: number;
  channel: string;
  byName?: string;
}

const SPENDING_CATEGORIES = [
  'Bulk SMS & Comms',
  'Learning Materials',
  'Utilities & Internet',
  'Repairs & Maintenance',
  'Boarding & Kitchen',
  'Staff Allowances',
  'Co-curricular',
  'Other',
];

const INCOME_CATEGORIES = [
  'Fee Collection',
  'Capitation / Grant',
  'Wallet Top-Up',
  'Boarding Fees',
  'Exam Fees',
  'Donations / Other',
];

function formatKes(value: number): string {
  return `KES ${Math.round(value).toLocaleString('en-KE')}`;
}

function getIsoWeekKey(ts: number): { key: string; label: string } {
  const d = new Date(ts);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.getFullYear(), d.getMonth(), diff);
  const key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(
    monday.getDate()
  ).padStart(2, '0')}`;
  const label = monday.toLocaleDateString('en-KE', { month: 'short', day: 'numeric' });
  return { key, label };
}

function getMonthKey(ts: number): { key: string; label: string } {
  const d = new Date(ts);
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const label = d.toLocaleDateString('en-KE', { month: 'short', year: '2-digit' });
  return { key, label };
}

export function TeachInsightsScreen() {
  const { profile, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();
  const isAdmin = isHeadTeacher(profile) || isPlatformAdmin;

  const {
    docs: financeDocs,
    loading: loadingDocs,
    error: docsError,
    refetch: refetchDocs,
  } = useDocs('finance_tx');

  const [walletBalance, setWalletBalance] = useState<WalletBalanceSummary | null>(null);
  const [walletLedger, setWalletLedger] = useState<WalletLedgerRecord[]>([]);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);

  // Unified Public Library Seller Wallets & Tax Summary
  const [sellerOverviewTotals, setSellerOverviewTotals] = useState({
    totalSellers: 0,
    approvedSellers: 0,
    pendingApplications: 0,
    totalSellerBalanceKes: 0,
    grossSalesKes: 0,
    totalTaxWithheldKes: 0,
    netCreditedSellersKes: 0,
    totalSalesCount: 0,
    pendingPayoutsKes: 0,
  });
  const [sellerTaxPercent, setSellerTaxPercent] = useState<number>(15);
  const [sellerSalesLedger, setSellerSalesLedger] = useState<SellerSalesLedgerEntry[]>([]);

  // Filters & Period View
  const [insightsTab, setInsightsTab] = useState<'school' | 'seller_library' | 'control_centre'>('school');
  const [chartPeriod, setChartPeriod] = useState<'week' | 'month'>('week');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'spending'>('all');
  const [walletFilter, setWalletFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 200);
  const [visibleLimit, setVisibleLimit] = useState(25);

  // [UX] Collapsed Add Transaction Modal/Sheet
  const [addOpen, setAddOpen] = useState(false);
  const [txKind, setTxKind] = useState<'income' | 'spending'>('spending');
  const [txWallet, setTxWallet] = useState('Operations Wallet');
  const [txCategory, setTxCategory] = useState(SPENDING_CATEGORIES[0]);
  const [txAmount, setTxAmount] = useState('');
  const [txChannel, setTxChannel] = useState('M-Pesa');
  const [txDescription, setTxDescription] = useState('');
  const [savingTx, setSavingTx] = useState(false);

  const loadSupabaseWallet = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingWallet(true);
    setWalletError(null);
    try {
      const [statusRes, ledgerRes, sellerRes] = await Promise.all([
        fetchWalletStatusEdge(
          isPlatformAdmin && activeSchoolId ? { school: activeSchoolId } : undefined
        ),
        fetchWalletLedger(activeSchoolId, 250).catch(() => []),
        wafulaApi.getAdminSellerWalletOverview().catch(() => null),
      ]);
      setWalletBalance({
        schoolId: activeSchoolId ?? null,
        balanceKes: statusRes.balance,
        currency: statusRes.currency,
        updatedAt: null,
        hasRow: true,
      });
      setWalletLedger(ledgerRes);
      if (sellerRes?.ok) {
        setSellerOverviewTotals(sellerRes.totals);
        setSellerTaxPercent(sellerRes.taxConfig?.taxPercent ?? 15);
        setSellerSalesLedger(sellerRes.salesLedger ?? []);
      }
    } catch (err) {
      setWalletError(formatServerError(err));
    } finally {
      setLoadingWallet(false);
    }
  }, [isAdmin, isPlatformAdmin, activeSchoolId]);

  useEffect(() => {
    if (isAdmin) {
      void loadSupabaseWallet();
    }
  }, [isAdmin, loadSupabaseWallet]);

  // Combine Supabase append-only `wallet_ledger` + school Finance Ledger docs
  const allTransactions = useMemo<UnifiedTransaction[]>(() => {
    const list: UnifiedTransaction[] = [];

    for (const entry of walletLedger) {
      if (!Number.isFinite(entry.amountKes) || entry.amountKes <= 0) continue;
      list.push({
        id: `ledger_${entry.id || entry.createdAtMs}`,
        ts: entry.createdAtMs,
        kind: entry.direction === 'credit' ? 'income' : 'spending',
        wallet: 'School Wallet',
        category:
          entry.category ||
          (entry.direction === 'credit' ? 'Wallet Top-Up' : 'Bulk SMS & Comms'),
        description:
          entry.description ||
          (entry.receipt ? `M-Pesa (${entry.receipt})` : 'School Wallet ledger entry'),
        amountKes: entry.amountKes,
        channel: entry.channel || 'M-Pesa',
        byName: entry.receipt ? `Receipt ${entry.receipt}` : entry.ref ?? undefined,
      });
    }

    for (const d of financeDocs) {
      const b = d.body ?? {};
      const amount = Number(b.amountKes ?? b.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      list.push({
        id: d.path,
        ts: Number(b.ts ?? Date.now()),
        kind: b.kind === 'income' ? 'income' : 'spending',
        wallet: String(b.wallet || 'Operations Wallet'),
        category: String(b.category || 'Other'),
        description: String(b.description || b.category || 'School transaction'),
        amountKes: amount,
        channel: String(b.channel || 'Cash'),
        byName: typeof b.byName === 'string' ? b.byName : undefined,
      });
    }

    for (const s of sellerSalesLedger) {
      if (!Number.isFinite(s.grossAmountKes) || s.grossAmountKes <= 0) continue;
      list.push({
        id: `pubsale_${s.id}`,
        ts: new Date(s.createdAt).getTime() || Date.now(),
        kind: 'income',
        wallet: 'Public Library Sales',
        category: `Library Sale (Tax ${s.taxPercent}%)`,
        description: `${s.resourceTitle} · Net seller KES ${Math.round(s.netSellerAmountKes).toLocaleString('en-KE')} · Tax KES ${Math.round(s.taxAmountKes).toLocaleString('en-KE')}`,
        amountKes: s.grossAmountKes,
        channel: 'In-App M-Pesa',
        byName: s.sellerName || undefined,
      });
    }

    return list.sort((a, b) => b.ts - a.ts);
  }, [financeDocs, walletLedger, sellerSalesLedger]);

  // Wallet Balances Summary — School Wallet strictly read from `wallet_balances` view
  const walletSummaries = useMemo(() => {
    const map = new Map<string, { income: number; spending: number }>();
    map.set('Operations Wallet', { income: 0, spending: 0 });
    map.set('Tuition & Fees', { income: 0, spending: 0 });

    let schoolIncome = 0;
    let schoolSpending = 0;

    for (const tx of allTransactions) {
      if (tx.wallet === 'School Wallet') {
        if (tx.kind === 'income') schoolIncome += tx.amountKes;
        else schoolSpending += tx.amountKes;
        continue;
      }
      const cur = map.get(tx.wallet) ?? { income: 0, spending: 0 };
      if (tx.kind === 'income') cur.income += tx.amountKes;
      else cur.spending += tx.amountKes;
      map.set(tx.wallet, cur);
    }

    const cards = [
      {
        name: 'School Wallet',
        balance: walletBalance?.balanceKes ?? 0,
        subtitle: `+${Math.round(schoolIncome).toLocaleString('en-KE')} / -${Math.round(schoolSpending).toLocaleString('en-KE')}`,
      },
    ];

    for (const [walletName, totals] of map.entries()) {
      cards.push({
        name: walletName,
        balance: totals.income - totals.spending,
        subtitle: `+${Math.round(totals.income).toLocaleString()} / -${Math.round(totals.spending).toLocaleString()}`,
      });
    }

    return cards;
  }, [allTransactions, walletBalance]);

  const totals = useMemo(() => {
    let income = 0;
    let spending = 0;
    for (const tx of allTransactions) {
      if (tx.kind === 'income') income += tx.amountKes;
      else spending += tx.amountKes;
    }
    return { income, spending, net: income - spending };
  }, [allTransactions]);

  // Weekly / Monthly Chart Buckets (last 6 buckets)
  const chartBuckets = useMemo(() => {
    const grouped = new Map<string, { label: string; income: number; spending: number }>();
    for (const tx of allTransactions) {
      const { key, label } =
        chartPeriod === 'week' ? getIsoWeekKey(tx.ts) : getMonthKey(tx.ts);
      const entry = grouped.get(key) ?? { label, income: 0, spending: 0 };
      if (tx.kind === 'income') entry.income += tx.amountKes;
      else entry.spending += tx.amountKes;
      grouped.set(key, entry);
    }
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([, val]) => val);
  }, [allTransactions, chartPeriod]);

  const maxChartValue = useMemo(
    () =>
      Math.max(
        100,
        ...chartBuckets.flatMap((b) => [b.income, b.spending])
      ),
    [chartBuckets]
  );

  // Top Spending Categories
  const topCategories = useMemo(() => {
    const map = new Map<string, number>();
    let totalSpend = 0;
    for (const tx of allTransactions) {
      if (tx.kind !== 'spending') continue;
      map.set(tx.category, (map.get(tx.category) ?? 0) + tx.amountKes);
      totalSpend += tx.amountKes;
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([category, amount]) => ({
        category,
        amount,
        pct: totalSpend > 0 ? Math.round((amount / totalSpend) * 100) : 0,
      }));
  }, [allTransactions]);

  // Filtered Transactions
  const filteredTransactions = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return allTransactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.kind !== typeFilter) return false;
      if (walletFilter !== 'all' && tx.wallet !== walletFilter) return false;
      if (q) {
        const hay = `${tx.description} ${tx.category} ${tx.wallet} ${tx.channel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allTransactions, typeFilter, walletFilter, debouncedSearchQuery]);

  const availableWallets = useMemo(
    () => ['all', ...Array.from(new Set(allTransactions.map((t) => t.wallet)))],
    [allTransactions]
  );

  if (!isAdmin) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Admin access only"
        description="Finance Insights, wallet balances, and expenditure logs are restricted to school administrators."
      />
    );
  }

  const handleSaveTransaction = async (e: FormEvent) => {
    e.preventDefault();
    const amountNum = Number(txAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      showError('Enter a valid amount greater than zero.');
      return;
    }
    const cleanDesc = txDescription.trim() || txCategory;

    setSavingTx(true);
    try {
      const id = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveDoc(`finance_tx/${id}`, {
        id,
        kind: txKind,
        wallet: txWallet,
        category: txCategory,
        amountKes: Math.round(amountNum),
        channel: txChannel.trim() || 'M-Pesa',
        description: cleanDesc,
        byName: profile?.name || profile?.username || 'Admin',
        ts: Date.now(),
      });
      showSuccess('Transaction recorded.');
      setTxAmount('');
      setTxDescription('');
      setAddOpen(false);
      await refetchDocs();
    } catch (err) {
      showError(err);
    } finally {
      setSavingTx(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Date', 'Type', 'Wallet', 'Category', 'Channel', 'Description', 'Amount (KES)', 'Recorded By'];
    const rows = filteredTransactions.map((tx) => [
      new Date(tx.ts).toISOString(),
      tx.kind,
      tx.wallet,
      tx.category,
      tx.channel,
      tx.description.replace(/"/g, '""'),
      String(Math.round(tx.amountKes)),
      (tx.byName || '').replace(/"/g, '""'),
    ]);
    const csv = [headers, ...rows]
      .map((cols) => cols.map((c) => `"${c}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mwalimu-hub-finance-insights-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showSuccess(`Exported ${filteredTransactions.length} transactions.`);
  };

  return (
    <M3PullToRefresh
      onRefresh={async () => {
        await Promise.all([refetchDocs(), loadSupabaseWallet()]);
      }}
    >
      <div className="space-y-4 pb-6">
        <div className="flex flex-wrap gap-2 print:hidden">
          <Chip selected={insightsTab === 'school'} onClick={() => setInsightsTab('school')}>
            All Balances &amp; Analytics
          </Chip>
          <Chip selected={insightsTab === 'seller_library'} onClick={() => setInsightsTab('seller_library')}>
            Seller Wallets &amp; Library Tax
            {sellerOverviewTotals.pendingApplications > 0
              ? ` (${sellerOverviewTotals.pendingApplications} pending)`
              : ''}
          </Chip>
          {isPlatformAdmin && (
            <Chip selected={insightsTab === 'control_centre'} onClick={() => setInsightsTab('control_centre')}>
              Financial Control Centre
            </Chip>
          )}
        </div>

        {isPlatformAdmin && insightsTab === 'control_centre' ? (
          <FinancialControlCentre />
        ) : insightsTab === 'seller_library' ? (
          <SellerWalletPanel adminMode />
        ) : (
          <>
        {/* Top Action Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)]">
              Finance Dashboard
            </h2>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              All balances, school ledger, public library seller wallets, tax withholding, reports &amp; analytics in one place
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Print Report</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setTopUpOpen(true)}
              className="btn-primary !min-h-[44px] !px-4 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Top up with M-Pesa</span>
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Record entry</span>
            </button>
          </div>
        </div>

        {docsError && (
          <QueryErrorBanner error={docsError} title="Could not load finance records" onRetry={() => void refetchDocs()} />
        )}
        {walletError && (
          <QueryErrorBanner error={walletError} title="Could not load school wallet ledger" onRetry={() => void loadSupabaseWallet()} />
        )}

        {/* Wallet Balances Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {walletSummaries.map((w) => (
            <GlassCard key={w.name} padding="md" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                </span>
                <Pill tone={w.balance >= 0 ? 'ee' : 'be'} className="num">
                  {w.subtitle}
                </Pill>
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--mh-muted)]">{w.name}</p>
                <p className="font-[var(--font-head)] text-xl font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {formatKes(w.balance)}
                </p>
              </div>
            </GlassCard>
          ))}
        </div>

        {/* Unified Public Library Sales, Tax & Seller Wallets Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <GlassCard padding="md" className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-[12px] bg-emerald-500/12 text-emerald-700 inline-flex items-center justify-center shrink-0">
                <Store className="h-4 w-4" aria-hidden="true" />
              </span>
              <Pill tone="ee" className="num">
                {sellerOverviewTotals.totalSalesCount} sale{sellerOverviewTotals.totalSalesCount === 1 ? '' : 's'}
              </Pill>
            </div>
            <p className="text-xs font-bold text-[var(--mh-muted)]">Public Library Gross Sales</p>
            <p className="font-[var(--font-head)] text-xl font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {formatKes(sellerOverviewTotals.grossSalesKes)}
            </p>
          </GlassCard>

          <GlassCard padding="md" className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-[12px] bg-amber-500/15 text-amber-700 inline-flex items-center justify-center shrink-0">
                <Percent className="h-4 w-4" aria-hidden="true" />
              </span>
              <Pill tone="ae" className="num">
                {sellerTaxPercent}% rate
              </Pill>
            </div>
            <p className="text-xs font-bold text-[var(--mh-muted)]">Library Tax Withheld</p>
            <p className="font-[var(--font-head)] text-xl font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {formatKes(sellerOverviewTotals.totalTaxWithheldKes)}
            </p>
          </GlassCard>

          <GlassCard padding="md" className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-[12px] bg-sky-500/12 text-sky-700 inline-flex items-center justify-center shrink-0">
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </span>
              <button
                type="button"
                onClick={() => setInsightsTab('seller_library')}
                className="text-[11px] font-extrabold text-[var(--mh-primary)] hover:underline print:hidden"
              >
                Manage →
              </button>
            </div>
            <p className="text-xs font-bold text-[var(--mh-muted)]">
              Seller Balances Held ({sellerOverviewTotals.approvedSellers} approved)
            </p>
            <p className="font-[var(--font-head)] text-xl font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {formatKes(sellerOverviewTotals.totalSellerBalanceKes)}
            </p>
          </GlassCard>
        </div>

        {/* Period Income vs Spending Summary & SVG Bar Chart */}
        <GlassCard as="section" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Income vs spending
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <Chip selected={chartPeriod === 'week'} onClick={() => setChartPeriod('week')}>
                Weekly
              </Chip>
              <Chip selected={chartPeriod === 'month'} onClick={() => setChartPeriod('month')}>
                Monthly
              </Chip>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-[14px] bg-[var(--mh-ee-bg)] p-3">
              <span className="text-[var(--mh-ee)] font-bold block">Total Income</span>
              <span className="text-sm sm:text-base font-extrabold num text-[var(--mh-ee)]">
                {formatKes(totals.income)}
              </span>
            </div>
            <div className="rounded-[14px] bg-[var(--mh-be-bg)] p-3">
              <span className="text-[var(--mh-be)] font-bold block">Total Spending</span>
              <span className="text-sm sm:text-base font-extrabold num text-[var(--mh-be)]">
                {formatKes(totals.spending)}
              </span>
            </div>
            <div className="rounded-[14px] bg-[var(--mh-me-bg)] p-3">
              <span className="text-[var(--mh-primary)] font-bold block">Net Position</span>
              <span className="text-sm sm:text-base font-extrabold num text-[var(--mh-primary)]">
                {formatKes(totals.net)}
              </span>
            </div>
          </div>

          {chartBuckets.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)] py-4 text-center">
              Record transactions or top up SMS wallet to visualize weekly and monthly cash flow.
            </p>
          ) : (
            <div className="space-y-2">
              <svg
                viewBox={`0 0 ${Math.max(300, chartBuckets.length * 76)} 150`}
                className="w-full h-40 overflow-visible"
                role="img"
                aria-label="Income versus spending chart"
              >
                {chartBuckets.map((b, i) => {
                  const xBase = i * 76 + 14;
                  const incH = Math.max(4, Math.round((b.income / maxChartValue) * 105));
                  const spdH = Math.max(4, Math.round((b.spending / maxChartValue) * 105));
                  return (
                    <g key={b.label}>
                      <rect
                        x={xBase}
                        y={120 - incH}
                        width={20}
                        height={incH}
                        rx={5}
                        fill="var(--mh-ee)"
                        opacity={0.9}
                      />
                      <rect
                        x={xBase + 24}
                        y={120 - spdH}
                        width={20}
                        height={spdH}
                        rx={5}
                        fill="var(--mh-be)"
                        opacity={0.85}
                      />
                      <text
                        x={xBase + 22}
                        y={138}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="currentColor"
                        opacity={0.7}
                      >
                        {b.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="flex items-center justify-center gap-5 text-[11px] font-bold text-[var(--mh-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--mh-ee)]" /> Income
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--mh-be)]" /> Spending
                </span>
              </div>
            </div>
          )}
        </GlassCard>

        {/* Top Spending Categories */}
        <GlassCard as="section" padding="md" className="space-y-3">
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Top spending categories
          </h3>
          {topCategories.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              No expenditure entries recorded yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {topCategories.map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{c.category}</span>
                    <span className="num text-[var(--mh-muted)]">
                      {formatKes(c.amount)} ({c.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--mh-bg-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--mh-primary)]"
                      style={{ width: `${Math.max(4, c.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        {/* Recent Transactions + Filters */}
        <GlassCard as="section" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Recent transactions ({filteredTransactions.length})
              </h3>
            </div>

            <button
              type="button"
              onClick={() => {
                void refetchDocs();
                void loadSupabaseWallet();
              }}
              className="btn-tonal !min-h-[38px] !px-3 !text-xs inline-flex items-center gap-1"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingWallet ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search category or description..."
              className="w-full !text-xs"
            />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'income' | 'spending')}
              className="w-full !text-xs"
            >
              <option value="all">All types</option>
              <option value="income">Income only</option>
              <option value="spending">Spending only</option>
            </select>
            <select
              value={walletFilter}
              onChange={(e) => setWalletFilter(e.target.value)}
              className="w-full !text-xs"
            >
              {availableWallets.map((w) => (
                <option key={w} value={w}>
                  {w === 'all' ? 'All wallets' : w}
                </option>
              ))}
            </select>
          </div>

          {loadingDocs && allTransactions.length === 0 ? (
            <Skeleton variant="listRow" count={4} />
          ) : filteredTransactions.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)] py-4 text-center">
              No transactions match your current filter.
            </p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)]">
              {filteredTransactions.slice(0, visibleLimit).map((tx) => (
                <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`h-9 w-9 rounded-[12px] inline-flex items-center justify-center shrink-0 ${
                        tx.kind === 'income'
                          ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                          : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                      }`}
                    >
                      {tx.kind === 'income' ? (
                        <ArrowDownRight className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {tx.description}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                        {tx.wallet} · {tx.category} · {tx.channel} ·{' '}
                        {new Date(tx.ts).toLocaleDateString('en-KE', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`num text-xs sm:text-sm font-extrabold shrink-0 ${
                      tx.kind === 'income' ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-be)]'
                    }`}
                  >
                    {tx.kind === 'income' ? '+' : '-'}
                    {formatKes(tx.amountKes)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {filteredTransactions.length > visibleLimit && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + 25)}
                className="btn-tonal !min-h-[42px] !px-4 text-xs"
              >
                Load more ({filteredTransactions.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </GlassCard>
          </>
        )}
      </div>

      {/* [UX] Record Income / Expense Sheet (collapsed by default) */}
      <Sheet
        open={addOpen}
        onClose={() => {
          if (!savingTx) setAddOpen(false);
        }}
        title="Record finance transaction"
        subtitle="Logs income or expenditure under your school finance wallets"
      >
        <form onSubmit={handleSaveTransaction} className="space-y-4" noValidate>
          <div className="flex gap-2">
            <Chip
              selected={txKind === 'spending'}
              onClick={() => {
                setTxKind('spending');
                setTxCategory(SPENDING_CATEGORIES[0]);
              }}
            >
              Spending
            </Chip>
            <Chip
              selected={txKind === 'income'}
              onClick={() => {
                setTxKind('income');
                setTxCategory(INCOME_CATEGORIES[0]);
              }}
            >
              Income
            </Chip>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="mh-label block">Wallet</label>
              <select
                value={txWallet}
                onChange={(e) => setTxWallet(e.target.value)}
                className="w-full"
              >
                <option value="Operations Wallet">Operations Wallet</option>
                <option value="Tuition & Fees">Tuition &amp; Fees</option>
                <option value="Boarding Wallet">Boarding Wallet</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">Category</label>
              <select
                value={txCategory}
                onChange={(e) => setTxCategory(e.target.value)}
                className="w-full"
              >
                {(txKind === 'spending' ? SPENDING_CATEGORIES : INCOME_CATEGORIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">Amount (KES)</label>
              <input
                type="number"
                min={1}
                required
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="e.g. 4500"
                className="w-full num"
              />
            </div>

            <div className="space-y-1.5">
              <label className="mh-label block">Payment channel</label>
              <input
                type="text"
                value={txChannel}
                onChange={(e) => setTxChannel(e.target.value)}
                placeholder="M-Pesa / Bank / Cash"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label className="mh-label block">Description / reference</label>
              <input
                type="text"
                value={txDescription}
                onChange={(e) => setTxDescription(e.target.value)}
                placeholder="e.g. Term 2 science lab reagents"
                className="w-full"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="btn-tonal !min-h-[46px] !px-4 text-xs"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={savingTx}
              idleLabel="Save transaction"
              savingLabel="Saving..."
            />
          </div>
        </form>
      </Sheet>

      <MpesaTopUpSheet
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        schoolId={activeSchoolId}
        onWalletUpdated={loadSupabaseWallet}
      />
    </M3PullToRefresh>
  );
}
