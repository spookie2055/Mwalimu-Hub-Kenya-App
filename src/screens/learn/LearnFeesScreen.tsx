import { useMemo } from 'react';
import { Printer, Wallet } from 'lucide-react';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import { GlassCard, StatGrid, StatTile } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import {
  canLearnersSeeFees,
  computeLearnerFeeBalance,
  formatKes,
  type LearnerFeeAccountDoc,
} from '../../lib/fees';

export function LearnFeesScreen() {
  const { profile } = useAuth();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: rawAccountDocs } = useDocs<Record<string, unknown>>('fees_accounts');
  const brand = useSchoolBrandSettings(schoolDocs);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const enabled = canLearnersSeeFees(settingsDoc?.body);

  const myAccounts = useMemo(() => {
    const lid = profile?.learner_id;
    if (!lid) return [];
    return rawAccountDocs
      .map((d) => ({ ...d, body: d.body as unknown as LearnerFeeAccountDoc }))
      .filter((d) => d.body?.learnerId === lid)
      .sort((a, b) => (b.body.year ?? 0) - (a.body.year ?? 0));
  }, [rawAccountDocs, profile?.learner_id]);

  if (!enabled) {
    return (
      <GlassCard padding="md" className="text-center space-y-2 max-w-md mx-auto mt-8">
        <Wallet className="h-8 w-8 text-[var(--mh-muted)] mx-auto" aria-hidden="true" />
        <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Fee balance viewing is turned off
        </h2>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Your head teacher can turn on &ldquo;Learners can see their fee balance&rdquo; in Settings.
        </p>
      </GlassCard>
    );
  }

  const latest = myAccounts[0]?.body ?? null;
  const summary = latest ? computeLearnerFeeBalance(latest) : null;

  return (
    <div className="space-y-4">
      {latest && summary && (
        <>
          <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />
          <div className="hidden print-only print-page-body fees-print-doc space-y-4">
            <SchoolPrintLetterhead
              brand={brand}
              reportTitle={`FEE STATEMENT - ${latest.term.toUpperCase()} ${latest.year}`}
              subtitle={`${latest.name} (${latest.adm}) · ${latest.grade}`}
            />
            <table>
              <thead>
                <tr><th>Item</th><th style={{ textAlign: 'right' }}>Amount (KES)</th></tr>
              </thead>
              <tbody>
                {latest.invoiceItems.map((it, idx) => (
                  <tr key={idx}><td>{it.label}</td><td style={{ textAlign: 'right' }}>{formatKes(it.amountKes)}</td></tr>
                ))}
                <tr><td>Arrears</td><td style={{ textAlign: 'right' }}>{formatKes(summary.arrearsKes)}</td></tr>
                <tr><td>Discounts / Waivers</td><td style={{ textAlign: 'right' }}>-{formatKes(summary.discountsKes)}</td></tr>
                <tr><td>Paid</td><td style={{ textAlign: 'right' }}>-{formatKes(summary.paymentsKes)}</td></tr>
                <tr><td><strong>Balance</strong></td><td style={{ textAlign: 'right' }}><strong>{formatKes(summary.balanceKes)}</strong></td></tr>
              </tbody>
            </table>
          </div>
          <SchoolPrintFooter brand={brand} />
        </>
      )}

      {!latest || !summary ? (
        <GlassCard padding="md" className="text-center space-y-2">
          <Wallet className="h-7 w-7 mx-auto text-[var(--mh-muted)]" aria-hidden="true" />
          <p className="text-sm font-bold">No fee statement posted yet.</p>
        </GlassCard>
      ) : (
        <div className="no-print space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {latest.term} {latest.year} Statement
              </h2>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Read-only view · {latest.name} ({latest.adm})
              </p>
            </div>
            <button type="button" onClick={() => window.print()} className="btn-tonal !min-h-[38px] !px-3 text-xs">
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print statement
            </button>
          </div>

          <StatGrid>
            <StatTile icon={Wallet} label="Billed" value={formatKes(summary.invoiceTotalKes + summary.arrearsKes - summary.discountsKes)} />
            <StatTile icon={Wallet} label="Paid" value={formatKes(summary.paymentsKes)} />
            <StatTile icon={Wallet} label="Balance" value={formatKes(summary.balanceKes)} />
          </StatGrid>

          <GlassCard padding="md" className="space-y-2 text-xs">
            <h3 className="font-extrabold text-sm">Payment history</h3>
            {latest.transactions.length === 0 ? (
              <p className="text-[var(--mh-muted)]">No payments recorded yet.</p>
            ) : (
              latest.transactions.map((tx) => (
                <div key={tx.id} className="flex justify-between py-2 border-b border-[var(--mh-line)] last:border-0">
                  <span>{tx.receiptNo} · {tx.date} ({tx.method})</span>
                  <span className="font-mono font-bold">{formatKes(tx.amountKes)}</span>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
