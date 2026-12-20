import { useState, type FormEvent } from 'react';
import {
  Activity,
  Download,
  FileText,
  Filter,
  History,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { Chip, EmptyState, GlassCard, SaveButton, Sheet } from '../ui';
import { useToast } from '../../context/ToastContext';
import {
  formatKesDecimal,
  type SmsBillingRecord,
  type SmsExemptCategoryConfig,
  type SmsReportsSummary,
} from '../../lib/monetisation';
import {
  checkSmsDeliveryStatus,
  fetchSmsBillingReports,
  updateSmsExemptionRule,
} from '../../lib/monetisationApi';
import { buildReportPdfBlob } from '../../lib/pdfGenerator';

type SmsReportTab =
  | 'billable'
  | 'exempt'
  | 'provider'
  | 'revenue'
  | 'failed'
  | 'comparison'
  | 'transactions'
  | 'config';

interface SmsBillingReportsPanelProps {
  reports: SmsReportsSummary;
  onUpdated: (next: SmsReportsSummary) => void;
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SmsBillingReportsPanel({
  reports,
  onUpdated,
}: SmsBillingReportsPanelProps) {
  const { showError, showSuccess } = useToast();
  const [subTab, setSubTab] = useState<SmsReportTab>('billable');
  const [editing, setEditing] = useState<SmsExemptCategoryConfig | null>(null);
  const [inspecting, setInspecting] = useState<SmsBillingRecord | null>(null);
  const [checkingStatusId, setCheckingStatusId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [filtering, setFiltering] = useState(false);

  const [form, setForm] = useState({
    isExempt: true,
    maxPerRecipientPer15Min: '5',
    maxPerRecipientPerHour: '10',
    maxGlobalPerHour: '500',
    reason: '',
  });

  const applyFilters = async () => {
    setFiltering(true);
    try {
      const next = await fetchSmsBillingReports({
        from: fromDate || undefined,
        to: toDate || undefined,
        schoolId: schoolFilter.trim() || undefined,
        providerKey: providerFilter || undefined,
      });
      onUpdated(next);
      showSuccess('SMS reports filtered.');
    } catch (err) {
      showError(err);
    } finally {
      setFiltering(false);
    }
  };

  const resetFilters = async () => {
    setFromDate('');
    setToDate('');
    setSchoolFilter('');
    setProviderFilter('');
    setFiltering(true);
    try {
      const next = await fetchSmsBillingReports();
      onUpdated(next);
    } catch (err) {
      showError(err);
    } finally {
      setFiltering(false);
    }
  };

  const handleCheckStatus = async (record: SmsBillingRecord) => {
    if (!record.providerMessageId) return;
    setCheckingStatusId(record.providerMessageId);
    try {
      const res = await checkSmsDeliveryStatus(record.providerKey, record.providerMessageId);
      if (res.ok) {
        showSuccess(`Status: ${res.status} (${res.providerStatusText})`);
        const next = await fetchSmsBillingReports({
          from: fromDate || undefined,
          to: toDate || undefined,
          schoolId: schoolFilter.trim() || undefined,
          providerKey: providerFilter || undefined,
        });
        onUpdated(next);
        const refreshed = next.billableSms.records.find((r) => r.id === record.id);
        if (refreshed) setInspecting(refreshed);
      } else {
        showError(res.message);
      }
    } catch (err) {
      showError(err);
    } finally {
      setCheckingStatusId(null);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Reference',
      'Category',
      'Provider',
      'Recipient',
      'School',
      'Units',
      'Provider Units',
      'Customer Charged KES',
      'Provider Cost KES',
      'Platform Revenue KES',
      'Refunded KES',
      'Delivery Status',
      'Provider Message ID',
      'Simulation',
    ];
    const rows = reports.billableSms.records.map((r) => [
      new Date(r.createdAt).toISOString(),
      r.reference,
      r.categoryLabel,
      r.providerName,
      r.recipient,
      r.schoolId || '',
      r.segments,
      r.unitsReportedByProvider ?? '',
      r.customerChargedKes.toFixed(2),
      r.providerExpenditureKes.toFixed(2),
      r.grossPlatformRevenueKes.toFixed(2),
      r.refundedKes.toFixed(2),
      r.deliveryStatus || r.billingStatus,
      r.providerMessageId || '',
      r.simulationMode ? 'yes' : 'no',
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `mwalimu-hub-sms-report-${new Date().toISOString().slice(0, 10)}.csv`
    );
    showSuccess('CSV report downloaded.');
  };

  const handleExportPdf = () => {
    const m = reports.metrics;
    const blob = buildReportPdfBlob({
      brand: {
        schoolName: 'MWALIMU HUB',
        motto: 'SMS Financial & Provider Reconciliation Report · Hart Technologies',
        contacts: 'Standard customer rate: KSh 0.80 / billable SMS unit',
      },
      reportTitle: 'SMS BILLING & PROVIDER REPORT',
      subtitle: `Generated ${new Date().toLocaleString('en-KE')}`,
      orientation: 'landscape',
      sections: [
        {
          kind: 'stats',
          items: [
            { label: 'Total Sent', value: String(m?.totalSmsSent ?? reports.billableSms.messageCount) },
            { label: 'Billable Units', value: String(m?.billableUnits ?? reports.billableSms.totalSegments) },
            { label: 'Exempt Units', value: String(m?.exemptSystemUnits ?? reports.exemptSystemSms.totalSegments) },
            { label: 'Collected', value: formatKesDecimal(m?.totalCustomerCollectionsKes ?? reports.billableSms.customerChargedKes) },
            { label: 'Provider Cost', value: formatKesDecimal(m?.providerCostsKes ?? reports.providerExpenditure.totalProviderCostKes) },
            { label: 'Platform Margin', value: formatKesDecimal(m?.platformFeesEarnedKes ?? reports.platformRevenue.grossPlatformRevenueKes) },
          ],
        },
        {
          kind: 'table',
          title: 'Provider Comparison',
          columns: [
            { header: 'Provider', weight: 1.6 },
            { header: 'Billable Units', align: 'right', weight: 1.0 },
            { header: 'Exempt Units', align: 'right', weight: 1.0 },
            { header: 'Total Cost (KES)', align: 'right', weight: 1.1 },
            { header: 'Margin @ 0.80', align: 'right', weight: 1.1 },
            { header: 'Failed', align: 'right', weight: 0.7 },
          ],
          rows: (reports.providerComparison ?? []).map((p) => ({
            cells: [
              p.displayName,
              String(p.billableSegments),
              String(p.exemptSegments),
              formatKesDecimal(p.totalProviderCostKes),
              formatKesDecimal(p.platformMarginAtStandardRateKes),
              String(p.failedCount),
            ],
          })),
        },
        {
          kind: 'table',
          title: 'Recent Billable SMS Records',
          columns: [
            { header: 'Ref', weight: 1.2 },
            { header: 'Provider', weight: 1.1 },
            { header: 'Recipient', weight: 1.6 },
            { header: 'Units', align: 'right', weight: 0.6 },
            { header: 'Charged', align: 'right', weight: 0.9 },
            { header: 'Cost', align: 'right', weight: 0.9 },
            { header: 'Margin', align: 'right', weight: 0.9 },
            { header: 'Status', weight: 0.9 },
          ],
          rows: reports.billableSms.records.slice(0, 40).map((r) => ({
            cells: [
              r.reference,
              r.providerName,
              r.recipient,
              String(r.segments),
              formatKesDecimal(r.customerChargedKes),
              formatKesDecimal(r.providerExpenditureKes),
              formatKesDecimal(r.grossPlatformRevenueKes),
              r.deliveryStatus || r.billingStatus,
            ],
          })),
        },
      ],
    });
    downloadBlob(blob, `mwalimu-hub-sms-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    showSuccess('PDF report downloaded.');
  };

  const openEditor = (cat: SmsExemptCategoryConfig) => {
    setEditing(cat);
    setForm({
      isExempt: cat.isExempt,
      maxPerRecipientPer15Min: String(cat.maxPerRecipientPer15Min),
      maxPerRecipientPerHour: String(cat.maxPerRecipientPerHour),
      maxGlobalPerHour: String(cat.maxGlobalPerHour),
      reason: '',
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!form.reason.trim()) {
      showError('Enter an audit reason before saving exemption changes.');
      return;
    }
    setSaving(true);
    try {
      const res = await updateSmsExemptionRule(editing.categoryKey, {
        isExempt: form.isExempt,
        maxPerRecipientPer15Min: Number(form.maxPerRecipientPer15Min) || 1,
        maxPerRecipientPerHour: Number(form.maxPerRecipientPerHour) || 1,
        maxGlobalPerHour: Number(form.maxGlobalPerHour) || 1,
        reason: form.reason.trim(),
      });
      onUpdated(res.smsBilling);
      setEditing(null);
      showSuccess(`${editing.label} exemption updated and audited.`);
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const metrics = reports.metrics;

  return (
    <div className="space-y-4">
      {/* Filters & Exports */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)]">
            <Filter className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
            <span>Filter SMS Financial Reports</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="!min-h-[38px]"
            aria-label="From date"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="!min-h-[38px]"
            aria-label="To date"
          />
          <input
            type="text"
            value={schoolFilter}
            onChange={(e) => setSchoolFilter(e.target.value)}
            placeholder="School ID"
            className="!min-h-[38px]"
          />
          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="!min-h-[38px]"
          >
            <option value="">All providers</option>
            <option value="texin">Texin</option>
            <option value="africas_talking">Africa&apos;s Talking</option>
            <option value="beep_africa">Beep Africa</option>
          </select>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={filtering}
              onClick={() => void applyFilters()}
              className="btn-primary !min-h-[38px] !px-3 flex-1 text-xs"
            >
              {filtering ? 'Loading...' : 'Apply'}
            </button>
            <button
              type="button"
              disabled={filtering}
              onClick={() => void resetFilters()}
              className="btn-tonal !min-h-[38px] !px-3 text-xs"
            >
              Reset
            </button>
          </div>
        </div>
      </GlassCard>

      {/* Expanded KPI dashboard */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <GlassCard padding="md" className="space-y-1">
          <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Total Sent</p>
          <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-navy)]">
            {(metrics?.totalSmsSent ?? reports.billableSms.messageCount).toLocaleString()}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            Delivery rate: {metrics ? `${metrics.deliverySuccessRatePct.toFixed(1)}%` : '—'}
          </p>
        </GlassCard>
        <GlassCard padding="md" className="space-y-1">
          <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Billable SMS</p>
          <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-navy)]">
            {reports.billableSms.totalSegments.toLocaleString()} units
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            {formatKesDecimal(reports.billableSms.customerChargedKes)} (@ {formatKesDecimal(reports.standardCustomerRateKes)})
          </p>
        </GlassCard>
        <GlassCard padding="md" className="space-y-1">
          <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Exempt System</p>
          <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-navy)]">
            {reports.exemptSystemSms.totalSegments.toLocaleString()} units
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            Platform-funded {formatKesDecimal(reports.exemptSystemSms.platformFundedProviderCostKes)}
          </p>
        </GlassCard>
        <GlassCard padding="md" className="space-y-1">
          <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Platform Fees</p>
          <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-ee)]">
            {formatKesDecimal(reports.platformRevenue.grossPlatformRevenueKes)}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            Cost {formatKesDecimal(reports.providerExpenditure.totalProviderCostKes)}
          </p>
        </GlassCard>
        <GlassCard padding="md" className="space-y-1">
          <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)]">Failed / Pending</p>
          <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-be)]">
            {reports.failedAndRefunded.failedCount} / {reports.failedAndRefunded.pendingCount ?? 0}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
            {formatKesDecimal(reports.failedAndRefunded.totalRefundedKes)} refunded
          </p>
        </GlassCard>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        <Chip selected={subTab === 'billable'} onClick={() => setSubTab('billable')}>
          Billable SMS
        </Chip>
        <Chip selected={subTab === 'exempt'} onClick={() => setSubTab('exempt')}>
          Exempt System SMS
        </Chip>
        <Chip selected={subTab === 'provider'} onClick={() => setSubTab('provider')}>
          Provider Expenditure
        </Chip>
        <Chip selected={subTab === 'comparison'} onClick={() => setSubTab('comparison')}>
          Provider Comparison
        </Chip>
        <Chip selected={subTab === 'transactions'} onClick={() => setSubTab('transactions')}>
          Provider API Log
        </Chip>
        <Chip selected={subTab === 'revenue'} onClick={() => setSubTab('revenue')}>
          Platform Revenue
        </Chip>
        <Chip selected={subTab === 'failed'} onClick={() => setSubTab('failed')}>
          Failed &amp; Refunded
        </Chip>
        <Chip selected={subTab === 'config'} onClick={() => setSubTab('config')}>
          Exempt Categories ({reports.exemptCategories.filter((c) => c.isExempt).length}/{reports.exemptCategories.length})
        </Chip>
      </div>

      {/* 1. Billable SMS Report */}
      {subTab === 'billable' && (
        <GlassCard padding="md" className="space-y-3">
          <div>
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Billable SMS Report
            </h3>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Standard rate: {formatKesDecimal(reports.standardCustomerRateKes)} per billable SMS unit. Click any row to inspect full financial breakdown or check delivery status.
            </p>
          </div>
          {reports.billableSms.records.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No billable SMS dispatched yet"
              description="Paid school and teacher bulk SMS batches appear here with segment counts and exact KES splits."
            />
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {reports.billableSms.records.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setInspecting(r)}
                  className="w-full text-left py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 px-2 rounded-[10px] transition"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--mh-navy)] truncate">
                      {r.reference} · {r.recipient}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      {r.providerName} · {r.segments} unit(s) · {r.deliveryStatus || r.billingStatus} · Provider {formatKesDecimal(r.providerExpenditureKes)} · Margin {formatKesDecimal(r.grossPlatformRevenueKes)}
                    </p>
                  </div>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                    {formatKesDecimal(r.customerChargedKes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {/* 2. Exempt System SMS Report */}
      {subTab === 'exempt' && (
        <div className="space-y-3">
          <GlassCard padding="md" className="space-y-3">
            <div>
              <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Exempt System SMS (Platform-Funded Ledger)
              </h3>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Zero school or teacher wallet deductions and zero platform fees collected. Actual provider costs are funded separately by Mwalimu Hub.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {reports.exemptSystemSms.byCategory.map((c) => (
                <div key={c.categoryKey} className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3">
                  <p className="font-bold text-[var(--mh-navy)] truncate">{c.label}</p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums mt-0.5">
                    {c.messageCount} msgs · {c.segments} unit(s) · Provider {formatKesDecimal(c.providerCostKes)}
                  </p>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard padding="md" className="space-y-2">
            <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              System SMS Ledger Entries ({reports.exemptSystemSms.records.length})
            </h4>
            {reports.exemptSystemSms.records.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No exempt system SMS sent yet.</p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {reports.exemptSystemSms.records.map((entry) => (
                  <div key={entry.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-[var(--mh-navy)]">
                        {entry.categoryLabel} · {entry.recipient}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                        Ref {entry.reference} · {entry.providerName} · {entry.segments} unit(s) · {entry.status}
                        {entry.providerMessageId ? ` · ID ${entry.providerMessageId}` : ''}
                      </p>
                    </div>
                    <span className="font-extrabold tabular-nums text-[var(--mh-ae)]">
                      {formatKesDecimal(entry.providerCostKes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* 3. Provider Expenditure Report */}
      {subTab === 'provider' && (
        <GlassCard padding="md" className="space-y-3">
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
            SMS Provider Expenditure Report
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3">
              <p className="font-bold text-[var(--mh-muted)]">Billable SMS Provider Cost</p>
              <p className="text-base font-extrabold tabular-nums text-[var(--mh-navy)] mt-1">
                {formatKesDecimal(reports.providerExpenditure.billableProviderCostKes)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3">
              <p className="font-bold text-[var(--mh-muted)]">Exempt System SMS Cost</p>
              <p className="text-base font-extrabold tabular-nums text-[var(--mh-ae)] mt-1">
                {formatKesDecimal(reports.providerExpenditure.exemptSystemProviderCostKes)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3">
              <p className="font-bold text-[var(--mh-muted)]">Total Provider Expenditure</p>
              <p className="text-base font-extrabold tabular-nums text-[var(--mh-navy)] mt-1">
                {formatKesDecimal(reports.providerExpenditure.totalProviderCostKes)}
              </p>
            </div>
          </div>
          {reports.providerExpenditure.byProvider.length > 0 && (
            <div className="divide-y divide-[var(--mh-line)] text-xs pt-1">
              {reports.providerExpenditure.byProvider.map((p) => (
                <div key={p.providerKey} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[var(--mh-navy)]">{p.providerName}</p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      Billable {p.billableSegments} unit(s) ({formatKesDecimal(p.billableCostKes)}) · Exempt {p.exemptSegments} unit(s) ({formatKesDecimal(p.exemptCostKes)})
                    </p>
                  </div>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                    {formatKesDecimal(p.totalCostKes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {/* 4. Provider Comparison */}
      {subTab === 'comparison' && (
        <GlassCard padding="md" className="space-y-3">
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
            Provider Performance &amp; Margin Comparison
          </h3>
          {(reports.providerComparison ?? []).length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)]">No provider traffic recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-[var(--mh-line)] text-[11px] text-[var(--mh-muted)] uppercase">
                  <tr>
                    <th className="py-2 pr-3">Provider</th>
                    <th className="py-2 px-2 text-right">Billable</th>
                    <th className="py-2 px-2 text-right">Exempt</th>
                    <th className="py-2 px-2 text-right">Cost</th>
                    <th className="py-2 px-2 text-right">Margin</th>
                    <th className="py-2 px-2 text-right">Avg / Unit</th>
                    <th className="py-2 pl-2 text-right">Failed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mh-line)]">
                  {(reports.providerComparison ?? []).map((p) => (
                    <tr key={p.providerKey}>
                      <td className="py-2.5 pr-3 font-bold text-[var(--mh-navy)]">{p.displayName}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{p.billableSegments}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{p.exemptSegments}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{formatKesDecimal(p.totalProviderCostKes)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums font-bold text-[var(--mh-ee)]">{formatKesDecimal(p.platformMarginAtStandardRateKes)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{formatKesDecimal(p.defaultTariffKes)}</td>
                      <td className="py-2.5 pl-2 text-right tabular-nums">{p.failedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {/* 5. Provider API Log (sanitized, zero secrets) */}
      {subTab === 'transactions' && (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Provider API Activity Log ({(reports.providerTransactions ?? []).length})
            </h3>
          </div>
          {(reports.providerTransactions ?? []).length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)]">No provider API calls logged yet.</p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {(reports.providerTransactions ?? []).slice(0, 50).map((t) => (
                <div key={t.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[var(--mh-navy)]">
                      {t.providerName} · {t.operation} {t.simulationMode ? '(SIMULATION)' : ''}
                    </p>
                    <p className="text-[11px] text-[var(--mh-muted)]">
                      {t.summary}
                      {t.providerMessageId ? ` · ID ${t.providerMessageId}` : ''}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className={`text-[11px] font-extrabold ${t.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                      {t.ok ? 'OK' : t.errorClass || 'ERROR'}
                    </span>
                    <p className="text-[10px] text-[var(--mh-muted)]">
                      {new Date(t.createdAt).toLocaleString('en-KE')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {/* 6. Platform Revenue Report */}
      {subTab === 'revenue' && (
        <GlassCard padding="md" className="space-y-3">
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
            SMS Platform Revenue Report
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            {reports.platformRevenue.note}
          </p>
          <div className="divide-y divide-[var(--mh-line)] text-xs">
            <div className="py-2.5 flex justify-between gap-2">
              <span className="font-semibold text-[var(--mh-text)]">Gross customer charges (billable SMS)</span>
              <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                {formatKesDecimal(reports.platformRevenue.grossCustomerChargesKes)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="font-semibold text-[var(--mh-text)]">Actual provider expenditure (billable SMS)</span>
              <span className="font-extrabold tabular-nums text-[var(--mh-ae)]">
                − {formatKesDecimal(reports.platformRevenue.billableProviderCostKes)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="font-semibold text-[var(--mh-text)]">Exempt system SMS revenue</span>
              <span className="font-extrabold tabular-nums text-[var(--mh-muted)]">KSh 0</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="font-extrabold text-[var(--mh-navy)]">Gross platform revenue (before taxes &amp; ops)</span>
              <span className="font-extrabold tabular-nums text-[var(--mh-ee)]">
                {formatKesDecimal(reports.platformRevenue.grossPlatformRevenueKes)}
              </span>
            </div>
          </div>
        </GlassCard>
      )}

      {/* 7. Failed & Refunded SMS Report */}
      {subTab === 'failed' && (
        <GlassCard padding="md" className="space-y-3">
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
            Failed, Pending Reconciliation &amp; Refunded SMS Report
          </h3>
          {reports.failedAndRefunded.records.length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)]">No failed or refunded SMS records logged.</p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {reports.failedAndRefunded.records.map((r) => (
                <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[var(--mh-navy)]">
                      {r.categoryLabel} · {r.recipient} · {r.billingStatus}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      Ref {r.reference} · {r.providerName} · {r.failureReason || 'Unaccepted reservation released'}
                    </p>
                  </div>
                  <span className="font-extrabold tabular-nums text-[var(--mh-be)]">
                    Refunded {formatKesDecimal(r.refundedKes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {/* 8. Admin Exempt Categories Configuration + Mandatory Audit Log */}
      {subTab === 'config' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reports.exemptCategories.map((cat) => (
              <GlassCard key={cat.categoryKey} padding="md" className="space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                      {cat.label}
                    </h4>
                    <span
                      className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                        cat.isExempt
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {cat.isExempt ? 'Exempt' : 'Billable'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--mh-muted)]">{cat.description}</p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                    Limits: {cat.maxPerRecipientPer15Min}/15m · {cat.maxPerRecipientPerHour}/hr per recipient · {cat.maxGlobalPerHour}/hr global
                  </p>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => openEditor(cat)}
                    className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
                  >
                    <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Configure</span>
                  </button>
                </div>
              </GlassCard>
            ))}
          </div>

          <GlassCard padding="md" className="space-y-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
              <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Exemption Change Audit Log ({reports.exemptionAudit.length})
              </h3>
            </div>
            {reports.exemptionAudit.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No exemption rule changes recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {reports.exemptionAudit.slice(0, 12).map((a) => (
                  <div key={a.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[var(--mh-navy)]">{a.categoryKey}</span>
                      <span className="text-[var(--mh-muted)]"> · {a.changeReason} · by {a.changedByName}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--mh-muted)] tabular-nums">
                      {new Date(a.changedAt).toLocaleString('en-KE')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* Inspect Transaction Sheet */}
      <Sheet
        open={Boolean(inspecting)}
        onClose={() => setInspecting(null)}
        title={`SMS Transaction ${inspecting?.reference ?? ''}`}
        subtitle={inspecting ? `${inspecting.providerName} · ${new Date(inspecting.createdAt).toLocaleString('en-KE')}` : ''}
      >
        {inspecting && (
          <div className="space-y-3 text-xs">
            <div className="rounded-[12px] border border-[var(--mh-line)] bg-slate-50 p-3 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Recipient</span>
                <span className="font-bold text-[var(--mh-navy)]">{inspecting.recipient}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Units Billed / Provider Reported</span>
                <span className="font-bold text-[var(--mh-navy)]">
                  {inspecting.segments} / {inspecting.unitsReportedByProvider ?? '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Customer Charged</span>
                <span className="font-bold text-[var(--mh-navy)]">{formatKesDecimal(inspecting.customerChargedKes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Actual Provider Cost</span>
                <span className="font-bold text-[var(--mh-ae)]">{formatKesDecimal(inspecting.providerExpenditureKes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Gross Platform Revenue</span>
                <span className="font-bold text-[var(--mh-ee)]">{formatKesDecimal(inspecting.grossPlatformRevenueKes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Refunded Excess</span>
                <span className="font-bold text-[var(--mh-be)]">{formatKesDecimal(inspecting.refundedKes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Delivery Status</span>
                <span className="font-bold text-[var(--mh-navy)]">{inspecting.deliveryStatus || inspecting.billingStatus}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--mh-muted)]">Provider Message ID</span>
                <span className="font-bold text-[var(--mh-navy)]">{inspecting.providerMessageId || '—'}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {inspecting.providerKey === 'texin' && inspecting.providerMessageId && (
                <button
                  type="button"
                  disabled={checkingStatusId === inspecting.providerMessageId}
                  onClick={() => void handleCheckStatus(inspecting)}
                  className="btn-tonal !min-h-[40px] !px-4 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {checkingStatusId === inspecting.providerMessageId ? 'Checking...' : 'Check Texin Status'}
                  </span>
                </button>
              )}
              <button type="button" onClick={() => setInspecting(null)} className="btn-primary !min-h-[40px] !px-4">
                Close
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {/* Exemption Rule Edit Sheet */}
      <Sheet
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Configure ${editing?.label ?? 'Category'}`}
        subtitle="Changes are logged in the immutable exemption audit trail"
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-[var(--mh-navy)]">
            <input
              type="checkbox"
              checked={form.isExempt}
              onChange={(e) => setForm((f) => ({ ...f, isExempt: e.target.checked }))}
            />
            <span>Exempt from wallet deduction &amp; platform fees</span>
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="mh-label block">Per 15m</label>
              <input
                type="number"
                min={1}
                max={200}
                value={form.maxPerRecipientPer15Min}
                onChange={(e) => setForm((f) => ({ ...f, maxPerRecipientPer15Min: e.target.value }))}
                className="w-full !min-h-[40px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Per hr/rec</label>
              <input
                type="number"
                min={1}
                max={500}
                value={form.maxPerRecipientPerHour}
                onChange={(e) => setForm((f) => ({ ...f, maxPerRecipientPerHour: e.target.value }))}
                className="w-full !min-h-[40px] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Global/hr</label>
              <input
                type="number"
                min={1}
                max={50000}
                value={form.maxGlobalPerHour}
                onChange={(e) => setForm((f) => ({ ...f, maxGlobalPerHour: e.target.value }))}
                className="w-full !min-h-[40px] tabular-nums"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="mh-label block">Audit reason (required)</label>
            <input
              type="text"
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g. Tightened OTP rate limit after spike"
              className="w-full !min-h-[42px]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="btn-tonal !min-h-[40px] !px-4">
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={saving}
              idleLabel="Save & Audit"
              savingLabel="Saving..."
              className="!min-h-[40px] !px-4"
            />
          </div>
        </form>
      </Sheet>
    </div>
  );
}
