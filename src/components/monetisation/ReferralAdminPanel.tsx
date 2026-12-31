import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Chip, EmptyState, GlassCard, SaveButton, Skeleton } from '../ui';
import { useToast } from '../../context/ToastContext';
import { formatKesReferral } from '../../lib/referrals';
import {
  createReferralCampaign,
  downloadReferralsCsv,
  fetchReferralAdminOverview,
  performWithdrawalAdminAction,
  reverseCommissionAdmin,
  toggleReferralAccountFreeze,
  updateReferralConfig,
  type ReferralAdminOverviewData,
} from '../../lib/referralsApi';

type AdminSubTab = 'overview' | 'controls' | 'withdrawals' | 'referrers' | 'commissions' | 'audit';

export function ReferralAdminPanel() {
  const { showError, showSuccess } = useToast();
  const [data, setData] = useState<ReferralAdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<AdminSubTab>('overview');
  const [savingCfg, setSavingCfg] = useState(false);

  // Config draft
  const [cfg, setCfg] = useState({
    programmeEnabled: true,
    teacherRegistrationCreditKes: '10',
    teacherFirstActivityCreditKes: '10',
    teacherFirstPurchaseCreditKes: '30',
    teacherFirstPurchaseCommissionPct: '10',
    schoolActivationBonusKes: '300',
    schoolFirstPurchaseCommissionPct: '10',
    attributionWindowDays: '30',
    settlementHoldDays: '7',
    minWithdrawalKes: '500',
  });

  // New campaign draft
  const [campName, setCampName] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [campBonus, setCampBonus] = useState('0');
  const [campPct, setCampPct] = useState('');
  const [campEnd, setCampEnd] = useState('');
  const [creatingCamp, setCreatingCamp] = useState(false);

  // Withdrawal receipt prompt inline
  const [receiptInputs, setReceiptInputs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchReferralAdminOverview();
      setData(res);
      setCfg({
        programmeEnabled: res.config.programmeEnabled,
        teacherRegistrationCreditKes: String(res.config.teacherRegistrationCreditKes),
        teacherFirstActivityCreditKes: String(res.config.teacherFirstActivityCreditKes),
        teacherFirstPurchaseCreditKes: String(res.config.teacherFirstPurchaseCreditKes),
        teacherFirstPurchaseCommissionPct: String(res.config.teacherFirstPurchaseCommissionPct),
        schoolActivationBonusKes: String(res.config.schoolActivationBonusKes),
        schoolFirstPurchaseCommissionPct: String(res.config.schoolFirstPurchaseCommissionPct),
        attributionWindowDays: String(res.config.attributionWindowDays),
        settlementHoldDays: String(res.config.settlementHoldDays),
        minWithdrawalKes: String(res.config.minWithdrawalKes),
      });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not load Refer & Earn admin data.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      await updateReferralConfig({
        programmeEnabled: cfg.programmeEnabled,
        teacherRegistrationCreditKes: Number(cfg.teacherRegistrationCreditKes),
        teacherFirstActivityCreditKes: Number(cfg.teacherFirstActivityCreditKes),
        teacherFirstPurchaseCreditKes: Number(cfg.teacherFirstPurchaseCreditKes),
        teacherFirstPurchaseCommissionPct: Number(cfg.teacherFirstPurchaseCommissionPct),
        schoolActivationBonusKes: Number(cfg.schoolActivationBonusKes),
        schoolFirstPurchaseCommissionPct: Number(cfg.schoolFirstPurchaseCommissionPct),
        attributionWindowDays: Number(cfg.attributionWindowDays),
        settlementHoldDays: Number(cfg.settlementHoldDays),
        minWithdrawalKes: Number(cfg.minWithdrawalKes),
      });
      showSuccess('Refer & Earn programme settings saved.');
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleCreateCampaign = async (e: FormEvent) => {
    e.preventDefault();
    if (!campName.trim() || !campEnd) {
      showError('Provide a campaign name and end date.');
      return;
    }
    setCreatingCamp(true);
    try {
      await createReferralCampaign({
        name: campName.trim(),
        description: campDesc.trim(),
        bonusCreditKes: Number(campBonus || 0),
        commissionPctOverride: campPct.trim() ? Number(campPct) : null,
        startsAt: new Date().toISOString(),
        endsAt: new Date(campEnd).toISOString(),
      });
      setCampName('');
      setCampDesc('');
      setCampBonus('0');
      setCampPct('');
      setCampEnd('');
      showSuccess('Promotional campaign launched.');
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not create campaign.');
    } finally {
      setCreatingCamp(false);
    }
  };

  const handleWithdrawalAction = async (
    id: string,
    action: 'mark_paid' | 'reject'
  ) => {
    try {
      const receipt = (receiptInputs[id] || '').trim();
      if (action === 'mark_paid' && !receipt) {
        showError('Enter the M-Pesa confirmation receipt code first.');
        return;
      }
      await performWithdrawalAdminAction(id, {
        action,
        mpesaReceipt: action === 'mark_paid' ? receipt : undefined,
        note: action === 'reject' ? 'Rejected by admin; reserved funds restored.' : 'Verified manual M-Pesa payout.',
      });
      showSuccess(action === 'mark_paid' ? 'Withdrawal marked paid.' : 'Withdrawal rejected and funds restored.');
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleFreezeToggle = async (userId: string, currentlyFrozen: boolean) => {
    try {
      await toggleReferralAccountFreeze(
        userId,
        !currentlyFrozen,
        currentlyFrozen ? '' : 'Flagged for administrative review'
      );
      showSuccess(currentlyFrozen ? 'Account unfrozen.' : 'Account frozen.');
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not update account status.');
    }
  };

  const handleReverseCommission = async (id: string) => {
    try {
      const res = await reverseCommissionAdmin(id, 'Reversed via admin Monetisation dashboard');
      showSuccess(
        res.status === 'flagged_reconciliation'
          ? 'Already withdrawn — flagged for finance reconciliation.'
          : 'Commission reversed cleanly.'
      );
      await load();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not reverse commission.');
    }
  };

  const handleExport = async (kind: 'commissions' | 'withdrawals' | 'referrers') => {
    try {
      await downloadReferralsCsv(kind);
      showSuccess(`Exported ${kind} CSV.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not export CSV.');
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-[16px]" />
        <Skeleton className="h-48 w-full rounded-[16px]" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Refer & Earn admin view unavailable"
        description="Only Platform Admin accounts can inspect programme-wide referral finances and controls."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + CSV Exports */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)]">
            Refer &amp; Earn Control Centre
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            {data.config.programmeEnabled ? 'Programme Active' : 'Programme Paused'} ·{' '}
            {data.b2cStatus.configured
              ? `Daraja B2C Ready (${data.b2cStatus.environment})`
              : `Daraja B2C Awaiting Setup (${data.b2cStatus.missing.length} env vars)`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void handleExport('commissions')}
            className="btn-tonal !min-h-[34px] !px-2.5 text-[11px] inline-flex items-center gap-1"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Commissions CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('withdrawals')}
            className="btn-tonal !min-h-[34px] !px-2.5 text-[11px] inline-flex items-center gap-1"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Withdrawals CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="btn-tonal !min-h-[34px] !px-2.5 text-[11px] inline-flex items-center gap-1"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {!data.b2cStatus.configured && (
        <div className="rounded-[12px] bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950 font-semibold">
          Automated Safaricom M-Pesa B2C payouts require: {data.b2cStatus.missing.join(', ')}. Until configured, withdrawals remain safely reserved as <span className="font-extrabold">pending manual payout</span>.
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5">
        <Chip selected={subTab === 'overview'} onClick={() => setSubTab('overview')}>
          Financial Overview
        </Chip>
        <Chip selected={subTab === 'controls'} onClick={() => setSubTab('controls')}>
          Programme Controls
        </Chip>
        <Chip selected={subTab === 'withdrawals'} onClick={() => setSubTab('withdrawals')}>
          Withdrawals ({data.counts.pendingWithdrawalsCount})
        </Chip>
        <Chip selected={subTab === 'referrers'} onClick={() => setSubTab('referrers')}>
          Referrers ({data.counts.participants})
        </Chip>
        <Chip selected={subTab === 'commissions'} onClick={() => setSubTab('commissions')}>
          Commissions ({data.commissions.length})
        </Chip>
        <Chip selected={subTab === 'audit'} onClick={() => setSubTab('audit')}>
          Audit Log ({data.auditLogs.length})
        </Chip>
      </div>

      {subTab === 'overview' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <GlassCard padding="sm" className="space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)]">Credits Issued</p>
              <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[#0038c7]">
                {formatKesReferral(data.finances.totalCreditsIssuedKes)}
              </p>
              <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Available: {formatKesReferral(data.finances.totalCreditsAvailableKes)}
              </p>
            </GlassCard>
            <GlassCard padding="sm" className="space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)]">Cash Commissions</p>
              <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-ee)]">
                {formatKesReferral(data.finances.totalCommissionsKes)}
              </p>
              <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Pending: {formatKesReferral(data.finances.totalCashPendingKes)}
              </p>
            </GlassCard>
            <GlassCard padding="sm" className="space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)]">Outstanding Liability</p>
              <p className="font-[var(--font-head)] text-lg font-extrabold tabular-nums text-[var(--mh-ae)]">
                {formatKesReferral(data.finances.outstandingLiabilityKes)}
              </p>
              <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Withdrawn: {formatKesReferral(data.finances.totalCashWithdrawnKes)}
              </p>
            </GlassCard>
            <GlassCard padding="sm" className="space-y-0.5">
              <p className="text-[10.5px] font-bold uppercase text-[var(--mh-muted)]">30d Net Contribution</p>
              <p className={`font-[var(--font-head)] text-lg font-extrabold tabular-nums ${data.finances.monthlyNetContributionKes >= 0 ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-be)]'}`}>
                {formatKesReferral(data.finances.monthlyNetContributionKes)}
              </p>
              <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] tabular-nums">
                Rev {formatKesReferral(data.finances.monthlyReferralRevenueKes)} · Cost {formatKesReferral(data.finances.monthlyAcquisitionCostKes)}
              </p>
            </GlassCard>
          </div>

          {data.suspiciousAttributions.length > 0 && (
            <GlassCard padding="md" className="space-y-2 border border-amber-200 bg-amber-50/50">
              <h4 className="text-xs font-extrabold uppercase text-amber-900 flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <span>Suspicious Referrals ({data.suspiciousAttributions.length})</span>
              </h4>
              <div className="divide-y divide-amber-200/70 text-xs">
                {data.suspiciousAttributions.slice(0, 10).map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-amber-950">
                        {s.referredNameMasked} (code {s.referralCode})
                      </p>
                      <p className="text-[11px] text-amber-900">{s.suspiciousReason || 'Flagged for review'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleFreezeToggle(s.referrerUserId, false)}
                      className="btn-tonal !min-h-[30px] !px-2.5 text-[11px]"
                    >
                      Freeze referrer
                    </button>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {subTab === 'controls' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <GlassCard padding="md">
            <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Reward &amp; Threshold Rules
                </h4>
                <label className="inline-flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={cfg.programmeEnabled}
                    onChange={(e) => setCfg((c) => ({ ...c, programmeEnabled: e.target.checked }))}
                  />
                  <span>Enabled</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { key: 'teacherRegistrationCreditKes', label: 'Teacher Reg Credit (KES)' },
                  { key: 'teacherFirstActivityCreditKes', label: 'First Activity Credit (KES)' },
                  { key: 'teacherFirstPurchaseCreditKes', label: 'Teacher Purchase Credit (KES)' },
                  { key: 'teacherFirstPurchaseCommissionPct', label: 'Teacher Commission (%)' },
                  { key: 'schoolActivationBonusKes', label: 'School Activation Bonus (KES)' },
                  { key: 'schoolFirstPurchaseCommissionPct', label: 'School Commission (%)' },
                  { key: 'attributionWindowDays', label: 'Attribution Window (Days)' },
                  { key: 'settlementHoldDays', label: 'Settlement Hold (Days)' },
                  { key: 'minWithdrawalKes', label: 'Min Withdrawal (KES)' },
                ].map((field) => (
                  <label key={field.key} className="space-y-1 block">
                    <span className="font-bold text-[var(--mh-muted)]">{field.label}</span>
                    <input
                      type="number"
                      step="0.01"
                      value={cfg[field.key as keyof typeof cfg] as string}
                      onChange={(e) => setCfg((c) => ({ ...c, [field.key]: e.target.value }))}
                      className="w-full !min-h-[38px] tabular-nums"
                    />
                  </label>
                ))}
              </div>
              <SaveButton
                type="submit"
                saving={savingCfg}
                idleLabel="Save programme rules"
                savingLabel="Saving…"
                className="w-full !min-h-[42px]"
              />
            </form>
          </GlassCard>

          <GlassCard padding="md" className="space-y-3 text-xs">
            <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-[#0038c7]" aria-hidden="true" />
              <span>Promotional Campaigns</span>
            </h4>
            <form onSubmit={(e) => void handleCreateCampaign(e)} className="space-y-2.5">
              <input
                type="text"
                placeholder="Campaign name (e.g. Back to Term Bonus)"
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
                className="w-full !min-h-[38px]"
                required
              />
              <input
                type="text"
                placeholder="Short description"
                value={campDesc}
                onChange={(e) => setCampDesc(e.target.value)}
                className="w-full !min-h-[38px]"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  placeholder="Bonus KES"
                  value={campBonus}
                  onChange={(e) => setCampBonus(e.target.value)}
                  className="w-full !min-h-[38px] tabular-nums"
                />
                <input
                  type="number"
                  placeholder="Comm % (opt)"
                  value={campPct}
                  onChange={(e) => setCampPct(e.target.value)}
                  className="w-full !min-h-[38px] tabular-nums"
                />
                <input
                  type="date"
                  value={campEnd}
                  onChange={(e) => setCampEnd(e.target.value)}
                  className="w-full !min-h-[38px]"
                  required
                />
              </div>
              <SaveButton
                type="submit"
                saving={creatingCamp}
                idleLabel="Launch campaign"
                savingLabel="Creating…"
                className="w-full !min-h-[40px]"
              />
            </form>
            {data.campaigns.length > 0 && (
              <div className="divide-y divide-[var(--mh-line)] pt-2">
                {data.campaigns.map((c) => (
                  <div key={c.id} className="py-2">
                    <p className="font-bold text-[var(--mh-navy)]">{c.name}</p>
                    <p className="text-[11px] text-[var(--mh-muted)]">
                      +{formatKesReferral(c.bonusCreditKes)} bonus · ends {new Date(c.endsAt).toLocaleDateString('en-KE')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {subTab === 'withdrawals' && (
        <GlassCard padding="md" className="space-y-2">
          {data.withdrawals.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No withdrawal requests yet"
              description="Cash commission M-Pesa payout requests appear here for verification and settlement."
            />
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {data.withdrawals.map((w) => {
                const actionable =
                  w.status === 'requested' ||
                  w.status === 'approved' ||
                  w.status === 'pending_manual_payout' ||
                  w.status === 'processing_b2c';
                return (
                  <div key={w.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-[var(--mh-navy)]">
                          {w.mpesaPhoneMasked} · Net {formatKesReferral(w.netPayoutKes)}{' '}
                          <span className="text-[var(--mh-muted)] font-semibold">
                            (Gross {formatKesReferral(w.grossAmountKes)}, fee {formatKesReferral(w.feeKes)})
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--mh-muted)]">
                          Status: <span className="font-bold capitalize">{w.status.replace(/_/g, ' ')}</span>
                          {w.mpesaReceipt ? ` · Receipt: ${w.mpesaReceipt}` : ''}
                        </p>
                      </div>
                      {actionable && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="M-Pesa receipt"
                            value={receiptInputs[w.id] || ''}
                            onChange={(e) =>
                              setReceiptInputs((prev) => ({ ...prev, [w.id]: e.target.value.toUpperCase() }))
                            }
                            className="!min-h-[34px] !px-2.5 text-[11px] w-32 font-mono uppercase"
                          />
                          <button
                            type="button"
                            onClick={() => void handleWithdrawalAction(w.id, 'mark_paid')}
                            className="btn-primary !min-h-[34px] !px-3 text-[11px]"
                          >
                            Mark Paid
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleWithdrawalAction(w.id, 'reject')}
                            className="btn-tonal !min-h-[34px] !px-3 text-[11px] !text-[var(--mh-be)]"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      )}

      {subTab === 'referrers' && (
        <GlassCard padding="md">
          {data.topReferrers.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No referral participants yet"
              description="Users automatically receive a referral code when they visit Refer & Earn."
            />
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {data.topReferrers.map((p) => (
                <div key={p.userId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-extrabold text-[var(--mh-navy)]">
                      {p.displayNameMasked} · <span className="font-mono text-[#0038c7]">{p.referralCode}</span>
                    </p>
                    <p className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                      {p.verifiedCount} verified · {p.schoolActivationsCount} schools · Credits {formatKesReferral(p.rewardCreditsAvailableKes)} · Cash avail {formatKesReferral(p.cashAvailableKes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFreezeToggle(p.userId, p.isFrozen)}
                    className="btn-tonal !min-h-[32px] !px-2.5 text-[11px] inline-flex items-center gap-1"
                  >
                    {p.isFrozen ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                    <span>{p.isFrozen ? 'Unfreeze' : 'Freeze'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {subTab === 'commissions' && (
        <GlassCard padding="md">
          {data.commissions.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No commissions recorded yet"
              description="Qualifying first purchases and school activations appear here with exact net eligible revenue."
            />
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {data.commissions.map((c) => (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[var(--mh-navy)]">{c.narrative}</p>
                    <p className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                      {c.commissionType} · Net rev {formatKesReferral(c.eligibleNetRevenueKes)} · Status: {c.status}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-extrabold tabular-nums ${c.direction === 'debit' ? 'text-[var(--mh-be)]' : 'text-[var(--mh-ee)]'}`}>
                      {c.direction === 'debit' ? '-' : '+'}{formatKesReferral(c.amountKes)}
                    </span>
                    {c.direction === 'credit' && (c.status === 'pending' || c.status === 'available') && (
                      <button
                        type="button"
                        onClick={() => void handleReverseCommission(c.id)}
                        className="btn-tonal !min-h-[30px] !px-2.5 text-[11px] !text-[var(--mh-be)]"
                      >
                        Reverse
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {subTab === 'audit' && (
        <GlassCard padding="md">
          {data.auditLogs.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No audit events yet"
              description="Every rate change, freeze, reversal, and withdrawal decision is permanently logged here."
            />
          ) : (
            <div className="divide-y divide-[var(--mh-line)] text-xs">
              {data.auditLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[var(--mh-navy)]">{log.action}</p>
                    <p className="text-[11px] text-[var(--mh-muted)]">
                      {log.actorLabel} · {log.targetType}
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--mh-muted)] tabular-nums">
                    {new Date(log.createdAt).toLocaleString('en-KE')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}
    </div>
  );
}
