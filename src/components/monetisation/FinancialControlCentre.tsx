import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  History,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Chip,
  EmptyState,
  GlassCard,
  SaveButton,
  Sheet,
  Skeleton,
} from '../ui';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  downloadInvoicePdf,
  printInvoiceDocument,
} from '../../lib/invoicePdf';
import {
  calculateServiceChargeBreakdown,
  formatKesDecimal,
  type MonetisationInvoice,
  type ServicePricingConfig,
  type SmsProviderConfig,
  type TexinLiveTestResult,
  type TexinTestSequenceResult,
} from '../../lib/monetisation';
import {
  addOperatingExpense,
  approveSmsProvider,
  fetchFinancialControlCentre,
  refreshBeepBalance,
  refreshTexinBalance,
  runBeepConnectionTest,
  runBeepLiveTest,
  runTexinConnectionTest,
  runTexinLiveTest,
  saveServicePricing,
  saveSmsProvider,
  type FinancialControlCentreSummary,
} from '../../lib/monetisationApi';

import { SmsBillingReportsPanel } from './SmsBillingReportsPanel';
import { ReferralAdminPanel } from './ReferralAdminPanel';

type ControlTab =
  | 'revenue'
  | 'liabilities'
  | 'pricing'
  | 'providers'
  | 'sms_reports'
  | 'invoices'
  | 'expenses'
  | 'referrals';

const PAGE_SIZE = 10;

export function FinancialControlCentre() {
  const { showError, showSuccess } = useToast();
  const [summary, setSummary] = useState<FinancialControlCentreSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ControlTab>('revenue');

  // Search & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebouncedValue(searchQuery, 220);
  const [invoicePage, setInvoicePage] = useState(1);

  // Invoice preview modal
  const [selectedInvoice, setSelectedInvoice] = useState<MonetisationInvoice | null>(null);

  // Pricing editor sheet
  const [editingService, setEditingService] = useState<ServicePricingConfig | null>(null);
  const [isNewService, setIsNewService] = useState(false);
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceForm, setPriceForm] = useState({
    serviceKey: '',
    label: '',
    category: 'school_service' as ServicePricingConfig['category'],
    chargingUnit: 'per transaction',
    customerPriceKes: '0',
    providerCostKes: '0',
    commissionPct: '0',
    taxPct: '0',
    promoPriceKes: '',
    promoActive: false,
    minWalletBalanceKes: '0',
    walletType: 'school' as ServicePricingConfig['walletType'],
    isActive: true,
    isPlatformOwned: true,
    description: '',
    reason: '',
  });

  // SMS provider editor & testing workflow
  const [editingProvider, setEditingProvider] = useState<SmsProviderConfig | null>(null);
  const [providerForm, setProviderForm] = useState({
    displayName: '',
    senderId: '',
    defaultTariffKes: '0.8',
    safaricom: '0.8',
    airtel: '0.8',
    telkom: '0.8',
    priority: '1',
    failoverEnabled: true,
    supportedNetworks: ['safaricom', 'airtel', 'telkom'] as Array<'safaricom' | 'airtel' | 'telkom'>,
    isActive: true,
  });
  const [savingProvider, setSavingProvider] = useState(false);

  const [testingTexin, setTestingTexin] = useState(false);
  const [refreshingTexinBalance, setRefreshingTexinBalance] = useState(false);
  const [testingBeep, setTestingBeep] = useState(false);
  const [refreshingBeepBalance, setRefreshingBeepBalance] = useState(false);
  const [approvingKey, setApprovingKey] = useState<string | null>(null);
  const [texinTestResult, setTexinTestResult] = useState<TexinTestSequenceResult | null>(null);
  const [beepTestResult, setBeepTestResult] = useState<TexinTestSequenceResult | null>(null);

  const [liveTestOpen, setLiveTestOpen] = useState(false);
  const [liveTestProviderKey, setLiveTestProviderKey] = useState<'texin' | 'beep_africa'>('texin');
  const [liveTestPhone, setLiveTestPhone] = useState('');
  const [liveTestMessage, setLiveTestMessage] = useState('Mwalimu Hub Texin live verification test.');
  const [liveTestSenderId, setLiveTestSenderId] = useState('');
  const [liveTestConfirmed, setLiveTestConfirmed] = useState(false);
  const [runningLiveTest, setRunningLiveTest] = useState(false);
  const [liveTestResult, setLiveTestResult] = useState<TexinLiveTestResult | null>(null);

  // Expense form
  const [expLabel, setExpLabel] = useState('');
  const [expCategory, setExpCategory] = useState('Infrastructure');
  const [expAmount, setExpAmount] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchFinancialControlCentre();
      setSummary(data);
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setInvoicePage(1);
  }, [debouncedQuery, tab]);

  const openEditService = (svc: ServicePricingConfig) => {
    setIsNewService(false);
    setEditingService(svc);
    setPriceForm({
      serviceKey: svc.serviceKey,
      label: svc.label,
      category: svc.category,
      chargingUnit: svc.chargingUnit,
      customerPriceKes: String(svc.customerPriceKes),
      providerCostKes: String(svc.providerCostKes),
      commissionPct: String(svc.commissionPct),
      taxPct: String(svc.taxPct),
      promoPriceKes: svc.promoPriceKes === null ? '' : String(svc.promoPriceKes),
      promoActive: svc.promoActive,
      minWalletBalanceKes: String(svc.minWalletBalanceKes),
      walletType: svc.walletType,
      isActive: svc.isActive,
      isPlatformOwned: svc.isPlatformOwned,
      description: svc.description,
      reason: '',
    });
  };

  const openNewService = () => {
    setIsNewService(true);
    setEditingService({} as ServicePricingConfig);
    setPriceForm({
      serviceKey: '',
      label: '',
      category: 'school_service',
      chargingUnit: 'per transaction',
      customerPriceKes: '50',
      providerCostKes: '0',
      commissionPct: '0',
      taxPct: '0',
      promoPriceKes: '',
      promoActive: false,
      minWalletBalanceKes: '0',
      walletType: 'school',
      isActive: true,
      isPlatformOwned: true,
      description: '',
      reason: 'Initial launch price',
    });
  };

  const handleSavePricing = async (e: FormEvent) => {
    e.preventDefault();
    const key = priceForm.serviceKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!key || !priceForm.label.trim()) {
      showError('Enter a service key and display name.');
      return;
    }
    setSavingPrice(true);
    try {
      const custPrice = Math.max(0, Number(priceForm.customerPriceKes) || 0);
      const provCost = Math.max(0, Number(priceForm.providerCostKes) || 0);
      const commPct = Math.min(100, Math.max(0, Number(priceForm.commissionPct) || 0));
      await saveServicePricing(
        key,
        {
          label: priceForm.label.trim(),
          category: priceForm.category,
          chargingUnit: priceForm.chargingUnit.trim() || 'per transaction',
          customerPriceKes: custPrice,
          providerCostKes: provCost,
          commissionPct: commPct,
          creatorSharePct: priceForm.isPlatformOwned ? 0 : Math.max(0, 100 - commPct),
          taxPct: Math.min(100, Math.max(0, Number(priceForm.taxPct) || 0)),
          promoPriceKes: priceForm.promoPriceKes.trim() === '' ? null : Math.max(0, Number(priceForm.promoPriceKes) || 0),
          promoActive: priceForm.promoActive,
          minWalletBalanceKes: Math.max(0, Number(priceForm.minWalletBalanceKes) || 0),
          walletType: priceForm.walletType,
          isActive: priceForm.isActive,
          isPlatformOwned: priceForm.isPlatformOwned,
          description: priceForm.description.trim(),
          reason: priceForm.reason.trim() || (isNewService ? 'Created service' : 'Updated service price'),
        },
        isNewService
      );
      showSuccess(`${priceForm.label.trim()} pricing saved.`);
      setEditingService(null);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setSavingPrice(false);
    }
  };

  const openProviderEditor = (provider: SmsProviderConfig) => {
    setEditingProvider(provider);
    setProviderForm({
      displayName: provider.displayName,
      senderId: provider.senderId,
      defaultTariffKes: String(provider.defaultTariffKes),
      safaricom: String(provider.networkRates?.safaricom ?? provider.defaultTariffKes),
      airtel: String(provider.networkRates?.airtel ?? provider.defaultTariffKes),
      telkom: String(provider.networkRates?.telkom ?? provider.defaultTariffKes),
      priority: String(provider.priority ?? 1),
      failoverEnabled: provider.failoverEnabled ?? true,
      supportedNetworks: (provider.supportedNetworks?.filter(
        (n): n is 'safaricom' | 'airtel' | 'telkom' =>
          n === 'safaricom' || n === 'airtel' || n === 'telkom'
      ) ?? ['safaricom', 'airtel', 'telkom']),
      isActive: provider.isActive,
    });
  };

  const handleSaveProvider = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProvider) return;
    const trimmedName = providerForm.displayName.trim() || editingProvider.displayName;
    const tariff = Number(providerForm.defaultTariffKes);
    const safaricom = Number(providerForm.safaricom);
    const airtel = Number(providerForm.airtel);
    const telkom = Number(providerForm.telkom);
    const priority = Math.round(Number(providerForm.priority));
    if (!Number.isFinite(tariff) || tariff < 0) {
      showError('Enter a valid non-negative default cost per SMS unit.');
      return;
    }
    if (!Number.isFinite(priority) || priority < 1 || priority > 99) {
      showError('Priority must be between 1 and 99.');
      return;
    }
    if (providerForm.isActive && providerForm.supportedNetworks.length === 0) {
      showError('Select at least one supported network before enabling this provider.');
      return;
    }
    setSavingProvider(true);
    try {
      await saveSmsProvider(editingProvider.providerKey, {
        displayName: trimmedName,
        senderId: providerForm.senderId.trim(),
        defaultTariffKes: Math.max(0, tariff),
        networkRates: {
          safaricom: Number.isFinite(safaricom) ? Math.max(0, safaricom) : Math.max(0, tariff),
          airtel: Number.isFinite(airtel) ? Math.max(0, airtel) : Math.max(0, tariff),
          telkom: Number.isFinite(telkom) ? Math.max(0, telkom) : Math.max(0, tariff),
          other: Math.max(0, tariff),
        },
        priority,
        failoverEnabled: providerForm.failoverEnabled,
        supportedNetworks:
          providerForm.supportedNetworks.length > 0
            ? providerForm.supportedNetworks
            : ['safaricom', 'airtel', 'telkom'],
        isActive: providerForm.isActive,
      });
      showSuccess(`${trimmedName} configuration updated.`);
      setEditingProvider(null);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleRunTexinTest = async () => {
    setTestingTexin(true);
    try {
      const res = await runTexinConnectionTest();
      setTexinTestResult(res);
      if (res.ok) {
        showSuccess('All Texin connection checks passed.');
      } else {
        showError(res.steps.find((s) => !s.ok)?.message || 'Texin connection check failed.');
      }
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setTestingTexin(false);
    }
  };

  const handleRefreshTexinBalance = async () => {
    setRefreshingTexinBalance(true);
    try {
      const res = await refreshTexinBalance();
      if (res.ok && res.balanceKes !== null) {
        showSuccess(`Texin balance updated: ${res.currency} ${res.balanceKes.toFixed(2)}`);
      } else {
        showError(res.message);
      }
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setRefreshingTexinBalance(false);
    }
  };

  const handleRunBeepTest = async () => {
    setTestingBeep(true);
    try {
      const res = await runBeepConnectionTest();
      setBeepTestResult(res);
      if (res.ok) {
        showSuccess('Beep Africa connection check passed.');
      } else {
        showError(res.steps.find((s) => !s.ok)?.message || 'Beep Africa connection check failed.');
      }
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setTestingBeep(false);
    }
  };

  const handleRefreshBeepBalance = async () => {
    setRefreshingBeepBalance(true);
    try {
      const res = await refreshBeepBalance();
      if (res.ok && res.balanceKes !== null) {
        showSuccess(`Beep Africa balance updated: ${res.currency} ${res.balanceKes.toFixed(2)}`);
      } else {
        showError(res.message);
      }
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setRefreshingBeepBalance(false);
    }
  };

  const handleApproveProvider = async (provider: SmsProviderConfig) => {
    setApprovingKey(provider.providerKey);
    try {
      await approveSmsProvider(provider.providerKey, true);
      showSuccess(`${provider.displayName} approved for production routing.`);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setApprovingKey(null);
    }
  };

  const handleRunLiveTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!liveTestConfirmed) {
      showError('Tick the confirmation box before sending a live SMS test.');
      return;
    }
    if (!liveTestPhone.trim()) {
      showError('Enter a valid Kenyan phone number to receive the test SMS.');
      return;
    }
    const providerLabel = liveTestProviderKey === 'beep_africa' ? 'Beep Africa' : 'Texin';
    setRunningLiveTest(true);
    setLiveTestResult(null);
    try {
      const payload = {
        confirmed: true,
        recipient: liveTestPhone.trim(),
        message: liveTestMessage.trim() || undefined,
        senderId: liveTestSenderId.trim() || undefined,
      };
      const res =
        liveTestProviderKey === 'beep_africa'
          ? await runBeepLiveTest(payload)
          : await runTexinLiveTest(payload);
      setLiveTestResult(res);
      if (res.ok) {
        showSuccess(`${providerLabel} live SMS test passed. You can now approve ${providerLabel} for production.`);
      } else if (res.simulationMode) {
        showError(`${providerLabel} returned simulation mode — this does NOT count as a live test pass.`);
      } else {
        showError(res.message);
      }
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setRunningLiveTest(false);
    }
  };

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(expAmount);
    if (!expLabel.trim() || !Number.isFinite(amount) || amount <= 0) {
      showError('Enter a valid expense label and positive KES amount.');
      return;
    }
    setSavingExpense(true);
    try {
      const res = await addOperatingExpense({
        label: expLabel.trim(),
        category: expCategory,
        amountKes: amount,
      });
      setSummary(res.summary);
      setExpLabel('');
      setExpAmount('');
      showSuccess('Operating expense recorded.');
    } catch (err) {
      showError(err);
    } finally {
      setSavingExpense(false);
    }
  };

  const filteredInvoices = useMemo(() => {
    const list = summary?.recentInvoices ?? [];
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.serviceDescription.toLowerCase().includes(q) ||
        inv.transactionId.toLowerCase().includes(q)
    );
  }, [summary?.recentInvoices, debouncedQuery]);

  const totalInvoicePages = Math.max(1, Math.ceil(filteredInvoices.length / PAGE_SIZE));
  const pagedInvoices = useMemo(() => {
    const start = (invoicePage - 1) * PAGE_SIZE;
    return filteredInvoices.slice(start, start + PAGE_SIZE);
  }, [filteredInvoices, invoicePage]);

  if (loading && !summary) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!summary) {
    return (
      <EmptyState
        icon={FileText}
        title="Financial Control Centre unavailable"
        description="Unable to load platform pricing and ledger metrics."
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
            Super Admin Financial Control Centre
          </h2>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Central pricing, external provider costs, customer liabilities &amp; PLATFORM FEES
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Tab strip */}
      <div className="flex flex-wrap gap-2">
        <Chip selected={tab === 'revenue'} onClick={() => setTab('revenue')}>
          Revenue &amp; Profit
        </Chip>
        <Chip selected={tab === 'liabilities'} onClick={() => setTab('liabilities')}>
          Wallet Liabilities
        </Chip>
        <Chip selected={tab === 'pricing'} onClick={() => setTab('pricing')}>
          Pricing Catalogue ({summary.pricing.length})
        </Chip>
        <Chip selected={tab === 'providers'} onClick={() => setTab('providers')}>
          SMS Providers
        </Chip>
        <Chip selected={tab === 'sms_reports'} onClick={() => setTab('sms_reports')}>
          SMS Billing &amp; Reports
        </Chip>
        <Chip selected={tab === 'invoices'} onClick={() => setTab('invoices')}>
          Invoices ({summary.recentInvoices.length})
        </Chip>
        <Chip selected={tab === 'expenses'} onClick={() => setTab('expenses')}>
          Operating Expenses
        </Chip>
        <Chip selected={tab === 'referrals'} onClick={() => setTab('referrals')}>
          Refer &amp; Earn
        </Chip>
      </div>

      {/* Revenue & Profit */}
      {tab === 'revenue' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard padding="md" className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Total PLATFORM FEES</p>
              <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-navy)]">
                {formatKesDecimal(summary.revenue.totalPlatformFeesKes)}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Today {formatKesDecimal(summary.revenue.dailyPlatformFeesKes)}
              </p>
            </GlassCard>
            <GlassCard padding="md" className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Monthly PLATFORM FEES</p>
              <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-ee)]">
                {formatKesDecimal(summary.revenue.monthlyPlatformFeesKes)}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Week {formatKesDecimal(summary.revenue.weeklyPlatformFeesKes)}
              </p>
            </GlassCard>
            <GlassCard padding="md" className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">External Provider Costs</p>
              <p className="font-[var(--font-head)] text-xl font-extrabold tabular-nums text-[var(--mh-ae)]">
                {formatKesDecimal(summary.providerExpenses.smsProviderCostKes)}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Gateway {formatKesDecimal(summary.providerExpenses.gatewayFeesKes)}
              </p>
            </GlassCard>
            <GlassCard padding="md" className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Net Operating Surplus</p>
              <p className={`font-[var(--font-head)] text-xl font-extrabold tabular-nums ${summary.profitability.netOperatingSurplusKes >= 0 ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-be)]'}`}>
                {formatKesDecimal(summary.profitability.netOperatingSurplusKes)}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                After {formatKesDecimal(summary.profitability.operatingExpensesKes)} expenses
              </p>
            </GlassCard>
          </div>

          <GlassCard padding="md" className="space-y-3">
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              PLATFORM FEES breakdown by service line
            </h3>
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {[
                { label: 'SMS Messaging (margin inside customer rate)', value: summary.revenue.smsRevenueKes },
                { label: 'Teacher Tools (schemes, lesson plans, timetables, records)', value: summary.revenue.teacherToolsRevenueKes },
                { label: 'Third-party Marketplace Commissions (20%)', value: summary.revenue.marketplaceCommissionKes },
                { label: 'Tuition Marketplace Commissions (15%)', value: summary.revenue.tuitionCommissionKes },
                { label: 'School Services & Branding', value: summary.revenue.otherServiceRevenueKes },
                { label: 'Creator / Tutor Payables Owed (not revenue)', value: summary.providerExpenses.outstandingCreatorPayablesKes },
              ].map((row) => (
                <div key={row.label} className="py-2.5 flex items-center justify-between gap-3">
                  <span className="font-semibold text-[var(--mh-text)]">{row.label}</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                    {formatKesDecimal(row.value)}
                  </span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* Wallet Liabilities */}
      {tab === 'liabilities' && (
        <GlassCard padding="md" className="space-y-4">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[var(--mh-primary-text,var(--mh-primary))] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)]">
                Customer Wallet Liabilities (Separated from Revenue)
              </h3>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                {summary.walletLiabilities.note}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-[14px] border border-[var(--mh-line)] bg-slate-50 p-3.5">
              <p className="font-bold text-[var(--mh-muted)]">Total Deposits Received</p>
              <p className="text-lg font-extrabold tabular-nums text-[var(--mh-navy)] mt-1">
                {formatKesDecimal(summary.walletLiabilities.depositsLiabilityKes)}
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--mh-line)] bg-slate-50 p-3.5">
              <p className="font-bold text-[var(--mh-muted)]">Consumed on Services</p>
              <p className="text-lg font-extrabold tabular-nums text-[var(--mh-navy)] mt-1">
                {formatKesDecimal(summary.walletLiabilities.consumedDebitsKes)}
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--mh-line)] bg-slate-50 p-3.5">
              <p className="font-bold text-[var(--mh-muted)]">Net Outstanding Liability</p>
              <p className="text-lg font-extrabold tabular-nums text-[var(--mh-ae)] mt-1">
                {formatKesDecimal(summary.walletLiabilities.netOutstandingLiabilityKes)}
              </p>
            </div>
          </div>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            Verified gateway callbacks logged (replay protection active): {summary.callbackCount}
          </p>
        </GlassCard>
      )}

      {/* Editable Central Pricing Catalogue */}
      {tab === 'pricing' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Changes apply immediately across wallets, SMS billing, and invoices. Every edit is logged in history.
            </p>
            <button
              type="button"
              onClick={openNewService}
              className="btn-primary !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add paid service</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {summary.pricing.map((svc) => {
              const preview = calculateServiceChargeBreakdown(svc, 1);
              return (
                <GlassCard key={svc.serviceKey} padding="md" className="space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] truncate">
                          {svc.label}
                        </h4>
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                          {svc.serviceKey} · {svc.walletType} wallet · {svc.isActive ? 'Active' : 'Paused'}
                        </p>
                      </div>
                      <p className="font-[var(--font-head)] text-sm font-extrabold tabular-nums text-[var(--mh-navy)] shrink-0">
                        {formatKesDecimal(preview.unitPriceKes)}
                      </p>
                    </div>
                    <p className="text-xs text-[var(--mh-muted)]">{svc.description || svc.chargingUnit}</p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      Unit: {svc.chargingUnit} · Provider: {formatKesDecimal(preview.externalProviderCostKes)} · PLATFORM FEES: {formatKesDecimal(preview.platformFeesKes)}
                      {preview.creatorPayableKes > 0 ? ` · Creator: ${formatKesDecimal(preview.creatorPayableKes)}` : ''}
                    </p>
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => openEditService(svc)}
                      className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
                    >
                      <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit pricing</span>
                    </button>
                  </div>
                </GlassCard>
              );
            })}
          </div>

          {summary.pricingHistory.length > 0 && (
            <GlassCard padding="md" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[var(--mh-primary-text,var(--mh-primary))]" aria-hidden="true" />
                <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Recent pricing change history
                </h3>
              </div>
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {summary.pricingHistory.slice(0, 8).map((entry) => (
                  <div key={entry.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[var(--mh-navy)]">{entry.serviceKey}</span>
                      <span className="text-[var(--mh-muted)]"> · {entry.changeReason} · by {entry.changedByName}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      {new Date(entry.changedAt).toLocaleString('en-KE')}
                    </span>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* SMS Provider Configuration & Routing */}
      {tab === 'providers' && (
        <div className="space-y-3">
          <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-2 bg-slate-50">
            <div className="space-y-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
                Active Routing Strategy
              </p>
              <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                CHEAPEST ELIGIBLE PROVIDER
              </p>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Selects the lowest-cost enabled, healthy, credentialed, and production-approved gateway per batch. Never fails over when acceptance is uncertain.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[var(--mh-line)] text-xs font-extrabold text-[var(--mh-navy)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Customer rate: KSh 0.80 / SMS unit
            </span>
          </GlassCard>

          {summary.providers.map((provider) => {
            const isTexin = provider.providerKey === 'texin';
            const isBeep = provider.providerKey === 'beep_africa';
            const healthTone =
              provider.apiHealth === 'healthy'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : provider.apiHealth === 'auth_error' || provider.apiHealth === 'down'
                ? 'bg-red-50 text-red-700 border-red-200'
                : provider.apiHealth === 'degraded'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-slate-100 text-slate-600 border-slate-200';
            const approvalReady = Boolean(provider.liveTestPassed) && !provider.simulationModeDetected;

            return (
              <GlassCard key={provider.providerKey} padding="md" className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)]">
                        {provider.displayName}
                      </h4>
                      <span
                        className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${
                          provider.isActive && provider.productionApproved !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {provider.isActive ? 'Enabled' : isBeep ? 'Disabled (Optional)' : 'Inactive (Testing)'}
                      </span>
                      {provider.isTestTarget && !provider.productionApproved && (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Under Testing
                        </span>
                      )}
                      <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${healthTone}`}>
                        Health: {provider.apiHealth ?? 'unknown'}
                      </span>
                      {provider.productionApproved ? (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          Production Approved
                        </span>
                      ) : isTexin || provider.isActive ? (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Approval Required
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Priority #{provider.priority ?? 1} · Failover: {provider.failoverEnabled ? 'On' : 'Off'} · Sender ID: {provider.senderId || 'Default'} · Connection: {provider.connectionStatus ?? 'untested'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openProviderEditor(provider)}
                      className="btn-tonal !min-h-[38px] !px-3.5 text-xs"
                    >
                      Configure
                    </button>
                    {(isTexin || (isBeep && provider.credentialsConfigured)) && (
                      <>
                        <button
                          type="button"
                          disabled={isTexin ? testingTexin : testingBeep}
                          onClick={() => void (isTexin ? handleRunTexinTest() : handleRunBeepTest())}
                          className="btn-tonal !min-h-[38px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {(isTexin ? testingTexin : testingBeep) ? 'Testing...' : 'Test Connection'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={(isTexin ? refreshingTexinBalance : refreshingBeepBalance) || !provider.credentialsConfigured}
                          onClick={() => void (isTexin ? handleRefreshTexinBalance() : handleRefreshBeepBalance())}
                          className="btn-tonal !min-h-[38px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {(isTexin ? refreshingTexinBalance : refreshingBeepBalance) ? 'Checking...' : 'Refresh Balance'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={!provider.credentialsConfigured}
                          onClick={() => {
                            setLiveTestProviderKey(isBeep ? 'beep_africa' : 'texin');
                            setLiveTestSenderId(provider.senderId || (isTexin ? 'Texin' : ''));
                            setLiveTestMessage(
                              isBeep
                                ? 'Mwalimu Hub Beep Africa live verification test.'
                                : 'Mwalimu Hub Texin live verification test.'
                            );
                            setLiveTestConfirmed(false);
                            setLiveTestResult(null);
                            setLiveTestOpen(true);
                          }}
                          className="btn-tonal !min-h-[38px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Live SMS Test</span>
                        </button>
                        {!provider.productionApproved && (
                          <button
                            type="button"
                            disabled={!approvalReady || approvingKey === provider.providerKey}
                            onClick={() => void handleApproveProvider(provider)}
                            className="btn-primary !min-h-[38px] !px-3.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                            title={
                              approvalReady
                                ? `Approve ${provider.displayName} for live production SMS routing`
                                : 'Run a real (non-simulated) live SMS test first'
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {approvingKey === provider.providerKey ? 'Approving...' : 'Approve for Production'}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!provider.credentialsConfigured && (
                  isBeep && !provider.isActive ? (
                    <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2 text-xs text-[var(--mh-muted)] font-semibold">
                      Optional standby provider (disabled). No Beep Africa User ID, Base URL, or API key is required for Texin or Africa&apos;s Talking.
                    </div>
                  ) : (
                    <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                      <p className="font-semibold">
                        {isTexin
                          ? 'Server secret missing: add your freshly rotated Texin API key in AI Studio → Settings → Secrets as TEXIN_API_KEY (endpoint: https://sms.texin.co.ke/api/). No Beep credentials are required.'
                          : 'Africa\'s Talking credentials are missing from server environment variables.'}
                      </p>
                    </div>
                  )
                )}

                {provider.simulationModeDetected && (
                  <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                    Simulation mode detected: responses are simulated and do NOT count as real SMS deliveries or qualify for production approval.
                  </div>
                )}

                {provider.lastError && (
                  <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-[10px] px-3 py-1.5">
                    Last error: {provider.lastError}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Cost / Unit</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {formatKesDecimal(provider.defaultTariffKes)}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Balance</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {typeof provider.lastBalanceKes === 'number'
                        ? formatKesDecimal(provider.lastBalanceKes)
                        : 'Not fetched'}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Safaricom</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {formatKesDecimal(provider.networkRates?.safaricom ?? provider.defaultTariffKes)}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Airtel</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {formatKesDecimal(provider.networkRates?.airtel ?? provider.defaultTariffKes)}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Telkom</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {formatKesDecimal(provider.networkRates?.telkom ?? provider.defaultTariffKes)}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-[var(--mh-muted)] block">Last Test</span>
                    <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                      {provider.lastTestAt
                        ? `${provider.lastTestOk ? 'Pass' : 'Fail'} · ${new Date(provider.lastTestAt).toLocaleDateString('en-KE')}`
                        : 'Untested'}
                    </span>
                  </div>
                </div>

                {provider.availableSenderIds && provider.availableSenderIds.length > 0 && (
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Discovered Sender IDs: <strong className="text-[var(--mh-navy)]">{provider.availableSenderIds.join(', ')}</strong>
                  </p>
                )}

                {((isTexin && texinTestResult) || (isBeep && beepTestResult)) && (() => {
                  const activeResult = isTexin ? texinTestResult! : beepTestResult!;
                  const label = isTexin ? 'Texin' : 'Beep Africa';
                  return (
                    <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3 space-y-1.5 text-xs">
                      <p className="font-extrabold text-[var(--mh-navy)]">
                        Latest {label} Diagnostic Sequence ({new Date(activeResult.testedAt).toLocaleTimeString('en-KE')})
                      </p>
                      {activeResult.steps.map((step) => (
                        <div key={step.step} className="flex items-start gap-2">
                          {step.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                          )}
                          <div>
                            <span className="font-bold text-[var(--mh-navy)]">{step.label}:</span>{' '}
                            <span className="text-[var(--mh-muted)]">{step.message}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </GlassCard>
            );
          })}

          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            All provider credentials are stored strictly in server environment secrets (never in the database, logs, or browser JavaScript). Manage them in <strong>AI Studio → Settings → Secrets</strong>.
          </p>
        </div>
      )}

      {/* SMS Billing Exemptions & 5 Separate Reports */}
      {tab === 'sms_reports' && summary.smsBilling && (
        <SmsBillingReportsPanel
          reports={summary.smsBilling}
          onUpdated={(next) =>
            setSummary((prev) => (prev ? { ...prev, smsBilling: next } : prev))
          }
        />
      )}

      {/* Refer & Earn Programme Administration */}
      {tab === 'referrals' && <ReferralAdminPanel />}

      {/* Invoices */}
      {tab === 'invoices' && (
        <GlassCard padding="md" className="space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, customer, or reference..."
              className="w-full !pl-9 !min-h-[42px] text-xs"
            />
          </div>

          {pagedInvoices.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No verified invoices yet"
              description="Completed SMS dispatches and paid service charges automatically generate downloadable PDF invoices here."
            />
          ) : (
            <>
              <div className="divide-y divide-[var(--mh-line)]">
                {pagedInvoices.map((inv) => (
                  <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-extrabold text-[var(--mh-navy)] truncate">
                        {inv.invoiceNumber} · {inv.serviceDescription}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                        {inv.customerName} · {inv.accountType} · PLATFORM FEES {formatKesDecimal(inv.platformFeesKes)} · {new Date(inv.issuedAt).toLocaleDateString('en-KE')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                        {formatKesDecimal(inv.totalDeductedKes)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="btn-tonal !min-h-[34px] !px-2.5 text-[11px] inline-flex items-center gap-1"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadInvoicePdf(inv)}
                        className="btn-tonal !min-h-[34px] !px-2.5 text-[11px] inline-flex items-center gap-1"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {totalInvoicePages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-[var(--mh-line)] text-xs font-semibold text-[var(--mh-muted)]">
                  <span>Page {invoicePage} of {totalInvoicePages}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={invoicePage <= 1}
                      onClick={() => setInvoicePage((p) => Math.max(1, p - 1))}
                      className="btn-tonal !min-h-[34px] !px-3 text-xs disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={invoicePage >= totalInvoicePages}
                      onClick={() => setInvoicePage((p) => Math.min(totalInvoicePages, p + 1))}
                      className="btn-tonal !min-h-[34px] !px-3 text-xs disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </GlassCard>
      )}

      {/* Operating Expenses */}
      {tab === 'expenses' && (
        <div className="space-y-4">
          <GlassCard padding="md">
            <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <div className="sm:col-span-2 space-y-1">
                <label className="mh-label block">Expense description</label>
                <input
                  type="text"
                  value={expLabel}
                  onChange={(e) => setExpLabel(e.target.value)}
                  placeholder="e.g. Cloud hosting & backups"
                  className="w-full !min-h-[42px] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="mh-label block">Category</label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="w-full !min-h-[42px] text-xs"
                >
                  <option value="Infrastructure">Infrastructure</option>
                  <option value="SMS Settlement">SMS Settlement</option>
                  <option value="Support">Support</option>
                  <option value="Compliance">Compliance</option>
                  <option value="Operations">Operations</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="mh-label block">Amount (KES)</label>
                <input
                  type="number"
                  min={1}
                  step={0.01}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="5000"
                  className="w-full !min-h-[42px] text-xs tabular-nums"
                />
              </div>
              <div className="sm:col-span-4 flex justify-end">
                <SaveButton
                  type="submit"
                  saving={savingExpense}
                  idleLabel="Record expense"
                  savingLabel="Recording..."
                  className="!min-h-[40px] !px-4 text-xs"
                />
              </div>
            </form>
          </GlassCard>

          <GlassCard padding="md" className="space-y-2">
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Recorded expenses ({summary.expenses.length})
            </h3>
            {summary.expenses.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No operating expenses recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {summary.expenses.map((exp) => (
                  <div key={exp.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-[var(--mh-navy)]">{exp.label}</p>
                      <p className="text-[11px] text-[var(--mh-muted)]">{exp.category} · {exp.recordedBy} · {new Date(exp.recordedAt).toLocaleDateString('en-KE')}</p>
                    </div>
                    <span className="font-extrabold tabular-nums text-[var(--mh-be)]">
                      {formatKesDecimal(exp.amountKes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* Pricing Editor Sheet */}
      <Sheet
        open={Boolean(editingService)}
        onClose={() => setEditingService(null)}
        title={isNewService ? 'Create paid service' : `Edit ${priceForm.label}`}
        subtitle="Central pricing configuration — saved with full audit history"
      >
        <form onSubmit={handleSavePricing} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Service Key</label>
              <input
                type="text"
                disabled={!isNewService}
                value={priceForm.serviceKey}
                onChange={(e) => setPriceForm((f) => ({ ...f, serviceKey: e.target.value }))}
                placeholder="e.g. exam_analytics_export"
                className="w-full !min-h-[42px]"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Display Name</label>
              <input
                type="text"
                value={priceForm.label}
                onChange={(e) => setPriceForm((f) => ({ ...f, label: e.target.value }))}
                placeholder="Service name"
                className="w-full !min-h-[42px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Customer Price (KES)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={priceForm.customerPriceKes}
                onChange={(e) => setPriceForm((f) => ({ ...f, customerPriceKes: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Provider Cost (KES)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={priceForm.providerCostKes}
                onChange={(e) => setPriceForm((f) => ({ ...f, providerCostKes: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Commission %</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={100}
                value={priceForm.commissionPct}
                onChange={(e) => setPriceForm((f) => ({ ...f, commissionPct: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Charging Unit</label>
              <input
                type="text"
                value={priceForm.chargingUnit}
                onChange={(e) => setPriceForm((f) => ({ ...f, chargingUnit: e.target.value }))}
                className="w-full !min-h-[42px]"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Wallet Type</label>
              <select
                value={priceForm.walletType}
                onChange={(e) => setPriceForm((f) => ({ ...f, walletType: e.target.value as ServicePricingConfig['walletType'] }))}
                className="w-full !min-h-[42px]"
              >
                <option value="school">School Wallet</option>
                <option value="teacher">Teacher Wallet</option>
                <option value="either">Either Wallet</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Promo Price (optional KES)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={priceForm.promoPriceKes}
                onChange={(e) => setPriceForm((f) => ({ ...f, promoPriceKes: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Tax %</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={100}
                value={priceForm.taxPct}
                onChange={(e) => setPriceForm((f) => ({ ...f, taxPct: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 py-1">
            <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={priceForm.isActive}
                onChange={(e) => setPriceForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              <span>Service active</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={priceForm.promoActive}
                onChange={(e) => setPriceForm((f) => ({ ...f, promoActive: e.target.checked }))}
              />
              <span>Promo active</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={priceForm.isPlatformOwned}
                onChange={(e) => setPriceForm((f) => ({ ...f, isPlatformOwned: e.target.checked }))}
              />
              <span>Platform-owned</span>
            </label>
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Change reason (audit log)</label>
            <input
              type="text"
              value={priceForm.reason}
              onChange={(e) => setPriceForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g. Updated provider tariff for Q1"
              className="w-full !min-h-[42px]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingService(null)} className="btn-tonal !min-h-[42px] !px-4">
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={savingPrice}
              idleLabel="Save pricing"
              savingLabel="Saving..."
              className="!min-h-[42px] !px-4"
            />
          </div>
        </form>
      </Sheet>

      {/* SMS Provider Config Sheet */}
      <Sheet
        open={Boolean(editingProvider)}
        onClose={() => setEditingProvider(null)}
        title={`Configure ${editingProvider?.displayName ?? 'SMS Provider'}`}
        subtitle="Credentials are read from server environment variables only"
      >
        <form onSubmit={handleSaveProvider} noValidate className="space-y-3 text-xs">
          {editingProvider?.providerKey === 'texin' && (
            <div className="rounded-[12px] border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900 font-semibold">
              Independent Texin setup (under testing): reads only <strong>TEXIN_API_KEY</strong> from server secrets and calls verified endpoint <strong>https://sms.texin.co.ke/api/</strong>. Beep Africa credentials are not required.
            </div>
          )}
          {editingProvider?.providerKey === 'beep_africa' && (
            <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2 text-xs text-[var(--mh-muted)] font-semibold">
              Optional standby provider: leave disabled if not in use. Beep User ID, Base URL, and API key are all optional and never block Texin or Africa&apos;s Talking.
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Display Name</label>
              <input
                type="text"
                value={providerForm.displayName}
                onChange={(e) => setProviderForm((f) => ({ ...f, displayName: e.target.value }))}
                className="w-full !min-h-[42px]"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Sender ID (optional)</label>
              <input
                type="text"
                value={providerForm.senderId}
                onChange={(e) => setProviderForm((f) => ({ ...f, senderId: e.target.value }))}
                placeholder={editingProvider?.providerKey === 'texin' ? 'Texin' : 'e.g. MWALIMUHUB'}
                className="w-full !min-h-[42px]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Default KES</label>
              <input
                type="number"
                step="0.01"
                value={providerForm.defaultTariffKes}
                onChange={(e) => setProviderForm((f) => ({ ...f, defaultTariffKes: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Safaricom</label>
              <input
                type="number"
                step="0.01"
                value={providerForm.safaricom}
                onChange={(e) => setProviderForm((f) => ({ ...f, safaricom: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Airtel</label>
              <input
                type="number"
                step="0.01"
                value={providerForm.airtel}
                onChange={(e) => setProviderForm((f) => ({ ...f, airtel: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Telkom</label>
              <input
                type="number"
                step="0.01"
                value={providerForm.telkom}
                onChange={(e) => setProviderForm((f) => ({ ...f, telkom: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Priority (1 = highest)</label>
              <input
                type="number"
                min={1}
                max={99}
                value={providerForm.priority}
                onChange={(e) => setProviderForm((f) => ({ ...f, priority: e.target.value }))}
                className="w-full !min-h-[42px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Supported Networks</label>
              <div className="flex flex-wrap gap-2 pt-2">
                {(['safaricom', 'airtel', 'telkom'] as const).map((net) => {
                  const checked = providerForm.supportedNetworks.includes(net);
                  return (
                    <label key={net} className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--mh-navy)] capitalize">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setProviderForm((f) => ({
                            ...f,
                            supportedNetworks: e.target.checked
                              ? Array.from(new Set([...f.supportedNetworks, net]))
                              : f.supportedNetworks.filter((n) => n !== net),
                          }))
                        }
                      />
                      <span>{net}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={providerForm.isActive}
                onChange={(e) => setProviderForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              <span>Active SMS provider</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
              <input
                type="checkbox"
                checked={providerForm.failoverEnabled}
                onChange={(e) => setProviderForm((f) => ({ ...f, failoverEnabled: e.target.checked }))}
              />
              <span>Allow safe pre-accept failover</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingProvider(null)} className="btn-tonal !min-h-[42px] !px-4">
              Cancel
            </button>
            <button type="submit" disabled={savingProvider} className="btn-primary !min-h-[42px] !px-4 inline-flex items-center gap-1.5">
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingProvider ? 'Saving...' : 'Save provider'}</span>
            </button>
          </div>
        </form>
      </Sheet>

      {/* Controlled Live SMS Test Confirmation Sheet (Texin / Beep Africa) */}
      <Sheet
        open={liveTestOpen}
        onClose={() => {
          if (!runningLiveTest) setLiveTestOpen(false);
        }}
        title={`Controlled ${liveTestProviderKey === 'beep_africa' ? 'Beep Africa' : 'Texin'} Live SMS Test`}
        subtitle="Sends ONE real verification SMS charged to Mwalimu Hub (KSh 0 school deduction)"
      >
        <form onSubmit={handleRunLiveTest} className="space-y-3 text-xs">
          <div className="rounded-[12px] border border-amber-200 bg-amber-50 p-3 text-amber-900 font-semibold">
            This sends a real SMS through {liveTestProviderKey === 'beep_africa' ? 'Beep Africa' : 'Texin'} and logs provider cost under exempt category <strong>system_verification</strong>. {liveTestProviderKey === 'texin' ? 'If Texin responds in simulation mode, it will NOT count as a live test pass.' : 'Only approve Beep Africa for production after you confirm delivery on the phone.'}
          </div>
          <div className="space-y-1">
            <label className="mh-label block">Test recipient phone number</label>
            <input
              type="tel"
              value={liveTestPhone}
              onChange={(e) => setLiveTestPhone(e.target.value)}
              placeholder="e.g. 0712345678"
              className="w-full !min-h-[42px]"
            />
          </div>
          <div className="space-y-1">
            <label className="mh-label block">Sender ID</label>
            <input
              type="text"
              value={liveTestSenderId}
              onChange={(e) => setLiveTestSenderId(e.target.value)}
              placeholder={liveTestProviderKey === 'beep_africa' ? 'Approved Sender ID (optional)' : 'Texin'}
              className="w-full !min-h-[42px]"
            />
          </div>
          <div className="space-y-1">
            <label className="mh-label block">Test message (max 160 chars)</label>
            <textarea
              rows={2}
              maxLength={160}
              value={liveTestMessage}
              onChange={(e) => setLiveTestMessage(e.target.value)}
              className="w-full"
            />
          </div>
          <label className="flex items-start gap-2 font-bold text-[var(--mh-navy)]">
            <input
              type="checkbox"
              checked={liveTestConfirmed}
              onChange={(e) => setLiveTestConfirmed(e.target.checked)}
              className="mt-0.5"
            />
            <span>I explicitly confirm sending 1 live verification SMS to this phone number via {liveTestProviderKey === 'beep_africa' ? 'Beep Africa' : 'Texin'}.</span>
          </label>
          {liveTestResult && (
            <div
              className={`rounded-[12px] border p-3 space-y-1 ${
                liveTestResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <p className="font-extrabold">
                {liveTestResult.ok
                  ? 'Live SMS Test Passed'
                  : liveTestResult.simulationMode
                  ? 'Simulation Mode Detected — Not Approved'
                  : 'Live SMS Test Failed / Pending'}
              </p>
              <p>{liveTestResult.message}</p>
              <p className="text-[11px] tabular-nums opacity-85">
                Message ID: {liveTestResult.messageId || '—'} · Units: {liveTestResult.unitsUsed ?? '—'} · Cost: {liveTestResult.providerCostKes !== null ? formatKesDecimal(liveTestResult.providerCostKes) : '—'} · Status: {liveTestResult.deliveryStatus}
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={runningLiveTest}
              onClick={() => setLiveTestOpen(false)}
              className="btn-tonal !min-h-[42px] !px-4"
            >
              Close
            </button>
            <SaveButton
              type="submit"
              saving={runningLiveTest}
              disabled={!liveTestConfirmed || !liveTestPhone.trim()}
              idleLabel="Send 1 Live Test SMS"
              savingLabel="Sending..."
              className="!min-h-[42px] !px-4"
            />
          </div>
        </form>
      </Sheet>

      {/* Invoice Detail Sheet */}
      <Sheet
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice?.invoiceNumber ?? 'Invoice'}
        subtitle={selectedInvoice ? `${selectedInvoice.accountType} · ${new Date(selectedInvoice.issuedAt).toLocaleString('en-KE')}` : ''}
      >
        {selectedInvoice && (
          <div className="space-y-4 text-xs">
            <div className="rounded-[14px] border border-[var(--mh-line)] bg-slate-50 p-3.5 space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mh-muted)]">Customer</span>
                <span className="font-bold text-[var(--mh-navy)]">{selectedInvoice.customerName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mh-muted)]">Service</span>
                <span className="font-bold text-[var(--mh-navy)] text-right">{selectedInvoice.serviceDescription}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mh-muted)]">Qty × Unit Price</span>
                <span className="font-bold tabular-nums text-[var(--mh-navy)]">
                  {selectedInvoice.quantity} × {formatKesDecimal(selectedInvoice.unitPriceKes)}
                </span>
              </div>
              {selectedInvoice.externalProviderCostKes > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--mh-muted)]">Included External Provider Cost</span>
                  <span className="tabular-nums text-[var(--mh-muted)]">{formatKesDecimal(selectedInvoice.externalProviderCostKes)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="font-bold text-[var(--mh-primary-text,var(--mh-primary))]">Included PLATFORM FEES</span>
                <span className="font-bold tabular-nums text-[var(--mh-primary-text,var(--mh-primary))]">{formatKesDecimal(selectedInvoice.platformFeesKes)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
                <span className="font-extrabold text-[var(--mh-navy)]">Total Deducted</span>
                <span className="text-sm font-extrabold tabular-nums text-[var(--mh-navy)]">{formatKesDecimal(selectedInvoice.totalDeductedKes)}</span>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => printInvoiceDocument(selectedInvoice)}
                className="btn-tonal !min-h-[40px] !px-4 inline-flex items-center gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={() => downloadInvoicePdf(selectedInvoice)}
                className="btn-primary !min-h-[40px] !px-4 inline-flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download PDF</span>
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
