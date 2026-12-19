import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Download,
  FileText,
  History,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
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
} from '../../lib/monetisation';
import {
  addOperatingExpense,
  fetchFinancialControlCentre,
  saveServicePricing,
  saveSmsProvider,
  type FinancialControlCentreSummary,
} from '../../lib/monetisationApi';

type ControlTab =
  | 'revenue'
  | 'liabilities'
  | 'pricing'
  | 'providers'
  | 'invoices'
  | 'expenses';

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

  // SMS provider editor
  const [editingProvider, setEditingProvider] = useState<SmsProviderConfig | null>(null);
  const [providerForm, setProviderForm] = useState({
    displayName: '',
    senderId: '',
    defaultTariffKes: '0.8',
    safaricom: '0.8',
    airtel: '0.8',
    telkom: '0.8',
    isActive: true,
  });
  const [savingProvider, setSavingProvider] = useState(false);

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
      isActive: provider.isActive,
    });
  };

  const handleSaveProvider = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProvider) return;
    setSavingProvider(true);
    try {
      await saveSmsProvider(editingProvider.providerKey, {
        displayName: providerForm.displayName.trim() || editingProvider.displayName,
        senderId: providerForm.senderId.trim(),
        defaultTariffKes: Math.max(0, Number(providerForm.defaultTariffKes) || 0),
        networkRates: {
          safaricom: Math.max(0, Number(providerForm.safaricom) || 0),
          airtel: Math.max(0, Number(providerForm.airtel) || 0),
          telkom: Math.max(0, Number(providerForm.telkom) || 0),
          other: Math.max(0, Number(providerForm.defaultTariffKes) || 0),
        },
        isActive: providerForm.isActive,
      });
      showSuccess(`${providerForm.displayName} configuration updated.`);
      setEditingProvider(null);
      await loadData();
    } catch (err) {
      showError(err);
    } finally {
      setSavingProvider(false);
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
        <Chip selected={tab === 'invoices'} onClick={() => setTab('invoices')}>
          Invoices ({summary.recentInvoices.length})
        </Chip>
        <Chip selected={tab === 'expenses'} onClick={() => setTab('expenses')}>
          Operating Expenses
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

      {/* SMS Provider Configuration */}
      {tab === 'providers' && (
        <div className="space-y-3">
          {summary.providers.map((provider) => (
            <GlassCard key={provider.providerKey} padding="md" className="space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)]">
                    {provider.displayName}
                  </h4>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    {provider.isActive ? 'Active gateway' : 'Standby'} · Sender ID: {provider.senderId || 'Default'} · Server secrets: {provider.credentialsConfigured ? 'Configured' : 'Missing env keys'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openProviderEditor(provider)}
                  className="btn-tonal !min-h-[38px] !px-3.5 text-xs"
                >
                  Configure rates
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                  <span className="text-[11px] text-[var(--mh-muted)] block">Default Tariff</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">{formatKesDecimal(provider.defaultTariffKes)}</span>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                  <span className="text-[11px] text-[var(--mh-muted)] block">Safaricom</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">{formatKesDecimal(provider.networkRates?.safaricom ?? provider.defaultTariffKes)}</span>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                  <span className="text-[11px] text-[var(--mh-muted)] block">Airtel</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">{formatKesDecimal(provider.networkRates?.airtel ?? provider.defaultTariffKes)}</span>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2">
                  <span className="text-[11px] text-[var(--mh-muted)] block">Telkom</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">{formatKesDecimal(provider.networkRates?.telkom ?? provider.defaultTariffKes)}</span>
                </div>
              </div>
            </GlassCard>
          ))}
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            API credentials remain strictly in server environment variables ({`AT_USERNAME, AT_API_KEY, AT_SENDER_ID`}) and are never sent to the browser.
          </p>
        </div>
      )}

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
        <form onSubmit={handleSaveProvider} className="space-y-3 text-xs">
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
              <label className="mh-label block">Sender ID</label>
              <input
                type="text"
                value={providerForm.senderId}
                onChange={(e) => setProviderForm((f) => ({ ...f, senderId: e.target.value }))}
                placeholder="e.g. MWALIMUHUB"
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
          <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
            <input
              type="checkbox"
              checked={providerForm.isActive}
              onChange={(e) => setProviderForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            <span>Active SMS provider</span>
          </label>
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
