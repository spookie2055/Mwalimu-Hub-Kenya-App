import './teachPrint.css';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  ConfirmSheet,
  GlassCard,
  PaginationBar,
  Sheet,
  StatGrid,
  StatTile,
  useResponsivePageSize,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import {
  DEFAULT_REMINDER_TEMPLATE,
  FEE_ITEM_CATEGORIES,
  FEE_PAYMENT_METHODS,
  allocateNextReceiptNumber,
  buildInvoiceItemsForLearner,
  canAccessFees,
  canRemindLearner,
  computeLearnerFeeBalance,
  createPaymentTransaction,
  createReversalTransaction,
  formatKes,
  kesToWords,
  logFeesEvent,
  renderReminderMessage,
  toWholeKes,
  type FeeAppliesTo,
  type FeeItemCategory,
  type FeePaymentMethod,
  type FeeStructureDoc,
  type FeeStructureItem,
  type FeeTransaction,
  type LearnerFeeAccountDoc,
} from '../../lib/fees';
import { sendBulkSms } from '../../lib/smsWallet';
import {
  formatGradeLabel,
  getLearnerIdFromPath,
  isHeadTeacher,
  isLearnerArchived,
  sortGrades,
} from '../../lib/teachHelpers';

type FeesTab = 'home' | 'classes' | 'defaulters' | 'reports' | 'structure';
type ReportTab = 'by_day' | 'by_class' | 'outstanding_by_class' | 'by_method';

const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;

export function TeachFeesScreen() {
  const { profile } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: rawStructureDocs } = useDocs<Record<string, unknown>>('fees_structures');
  const { docs: rawAccountDocs } = useDocs<Record<string, unknown>>('fees_accounts');
  const { docs: counterDocs } = useDocs<{ lastReceiptSeq?: number }>('fees_meta');
  const brand = useSchoolBrandSettings(schoolDocs);
  const pageSize = useResponsivePageSize(10, 20);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const feesOpts = useMemo(
    () => ((settingsDoc?.body?.feesOpts ?? {}) as Record<string, unknown>),
    [settingsDoc]
  );

  const isHead = isHeadTeacher(profile);
  const allowed = canAccessFees(profile, staffContactsDocs);

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [term, setTerm] = useState<string>(String(settingsDoc?.body?.curTerm || 'Term 1'));
  const [activeTab, setActiveTab] = useState<FeesTab>('home');
  const [reportTab, setReportTab] = useState<ReportTab>('by_class');

  // Class list state
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [classPage, setClassPage] = useState(1);
  const [defaulterPage, setDefaulterPage] = useState(1);

  // Selected learner ledger modal
  const [ledgerLearnerId, setLedgerLearnerId] = useState<string | null>(null);

  // Record payment modal
  const [payOpen, setPayOpen] = useState(false);
  const [paySearch, setPaySearch] = useState('');
  const [payLearnerId, setPayLearnerId] = useState<string>('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<FeePaymentMethod>('M-Pesa');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Reversal modal (head approval)
  const [reverseTarget, setReverseTarget] = useState<{
    learnerId: string;
    tx: FeeTransaction;
  } | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [savingReverse, setSavingReverse] = useState(false);

  // Discount/waiver modal (head only)
  const [waiverOpen, setWaiverOpen] = useState(false);
  const [waiverKind, setWaiverKind] = useState<'discount' | 'bursary' | 'waiver'>('waiver');
  const [waiverAmount, setWaiverAmount] = useState('');
  const [waiverReason, setWaiverReason] = useState('');
  const [savingWaiver, setSavingWaiver] = useState(false);

  // Defaulters & reminders
  const [selectedDefaulters, setSelectedDefaulters] = useState<string[]>([]);
  const [reminderConfirmOpen, setReminderConfirmOpen] = useState(false);
  const [reminderTemplate, setReminderTemplate] = useState(
    String(feesOpts.reminderTemplate || DEFAULT_REMINDER_TEMPLATE)
  );
  const [sendAgainRecent, setSendAgainRecent] = useState(false);
  const [sendingReminders, setSendingReminders] = useState(false);

  // 3-step Fee Structure wizard
  const [structStep, setStructStep] = useState<1 | 2 | 3>(1);
  const [structDueDate, setStructDueDate] = useState('');
  const [structGrade, setStructGrade] = useState('Grade 7');
  const [structDraft, setStructDraft] = useState<Record<string, FeeStructureItem[]>>({});
  const [newItemCat, setNewItemCat] = useState<FeeItemCategory>('Tuition');
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemAmount, setNewItemAmount] = useState('');
  const [newItemApplies, setNewItemApplies] = useState<FeeAppliesTo>('all');
  const [savingStruct, setSavingStruct] = useState(false);

  // Printable view state
  const [printReceipt, setPrintReceipt] = useState<{
    learnerName: string;
    adm: string;
    grade: string;
    tx: FeeTransaction;
    balanceAfterKes: number;
  } | null>(null);
  const [printStatementLearnerId, setPrintStatementLearnerId] = useState<string | null>(null);

  const activeLearners = useMemo(
    () =>
      learnerDocs
        .filter((d) => !isLearnerArchived(d.body))
        .map((d) => ({
          id: getLearnerIdFromPath(d.path, d.body),
          adm: String(d.body?.adm ?? ''),
          name: String(d.body?.name ?? 'Unnamed learner'),
          grade: formatGradeLabel(String(d.body?.grade ?? '')),
          boarding: Boolean(d.body?.boarding || d.body?.isBoarder || d.body?.residence === 'boarding'),
          parentPhone: String(d.body?.pphone ?? d.body?.parentPhone ?? d.body?.phone ?? ''),
          parentEmail: String(d.body?.pemail ?? d.body?.parentEmail ?? ''),
        })),
    [learnerDocs]
  );

  const allGrades = useMemo(
    () => sortGrades(Array.from(new Set(activeLearners.map((l) => l.grade).filter(Boolean)))),
    [activeLearners]
  );

  const structurePath = `fees_structures/${year}_${term.replace(/\s+/g, '_').toLowerCase()}`;
  const structureDocs = useMemo(
    () => rawStructureDocs.map((d) => ({ ...d, body: d.body as unknown as FeeStructureDoc })),
    [rawStructureDocs]
  );
  const currentStructure = useMemo(
    () => structureDocs.find((d) => d.path === structurePath)?.body ?? null,
    [structureDocs, structurePath]
  );

  const lastReceiptSeq = useMemo(() => {
    const meta = counterDocs.find((d) => d.path === 'fees_meta/counters');
    return Number(meta?.body?.lastReceiptSeq ?? 0) || 0;
  }, [counterDocs]);

  const accountByLearnerId = useMemo(() => {
    const map = new Map<string, { path: string; body: LearnerFeeAccountDoc }>();
    rawAccountDocs.forEach((d) => {
      const body = d.body as unknown as LearnerFeeAccountDoc;
      if (body?.year === year && body?.term === term) {
        map.set(body.learnerId, { path: d.path, body });
      }
    });
    return map;
  }, [rawAccountDocs, year, term]);

  const mergedAccounts = useMemo(() => {
    return activeLearners.map((l) => {
      const existing = accountByLearnerId.get(l.id)?.body;
      const invoiceItems =
        existing?.invoiceItems ?? buildInvoiceItemsForLearner(currentStructure, l.grade, l.boarding);
      const doc: LearnerFeeAccountDoc = existing ?? {
        learnerId: l.id,
        adm: l.adm,
        name: l.name,
        grade: l.grade,
        boarding: l.boarding,
        year,
        term,
        invoiceItems,
        arrearsKes: 0,
        adjustments: [],
        transactions: [],
        reminders: [],
        updatedAt: '',
      };
      const summary = computeLearnerFeeBalance(doc);
      return { learner: l, doc, summary, path: `fees_accounts/${year}_${term.replace(/\s+/g, '_').toLowerCase()}_${l.id}` };
    });
  }, [activeLearners, accountByLearnerId, currentStructure, year, term]);

  const totals = useMemo(() => {
    let expected = 0;
    let collected = 0;
    let balance = 0;
    mergedAccounts.forEach(({ summary }) => {
      expected += Math.max(0, summary.invoiceTotalKes + summary.arrearsKes - summary.discountsKes);
      collected += summary.paymentsKes;
      balance += Math.max(0, summary.balanceKes);
    });
    const pct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0;
    return { expected, collected, balance, pct };
  }, [mergedAccounts]);

  // Weekly collection trend (last 6 weeks)
  const weeklyTrend = useMemo(() => {
    const now = Date.now();
    const weeks: Array<{ label: string; amount: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = now - (i + 1) * 7 * 24 * 60 * 60 * 1000;
      const end = now - i * 7 * 24 * 60 * 60 * 1000;
      let sum = 0;
      mergedAccounts.forEach(({ doc }) => {
        (doc.transactions ?? []).forEach((tx) => {
          const ms = new Date(tx.date || tx.createdAt).getTime();
          if (ms >= start && ms < end) sum += tx.amountKes;
        });
      });
      weeks.push({ label: i === 0 ? 'This wk' : `-${i}w`, amount: Math.max(0, sum) });
    }
    const max = Math.max(1, ...weeks.map((w) => w.amount));
    return weeks.map((w) => ({ ...w, pct: Math.round((w.amount / max) * 100) }));
  }, [mergedAccounts]);

  const filteredClassAccounts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return mergedAccounts.filter(({ learner }) => {
      if (selectedClass !== 'all' && learner.grade !== selectedClass) return false;
      if (q && !learner.name.toLowerCase().includes(q) && !learner.adm.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [mergedAccounts, selectedClass, searchTerm]);

  const defaulters = useMemo(
    () =>
      mergedAccounts
        .filter(({ summary }) => summary.balanceKes > 0)
        .sort((a, b) => b.summary.balanceKes - a.summary.balanceKes),
    [mergedAccounts]
  );

  const reportData = useMemo(() => {
    const byDay = new Map<string, number>();
    const byMethod = new Map<string, number>();
    const byClass = new Map<string, { expected: number; collected: number; outstanding: number }>();

    mergedAccounts.forEach(({ learner, doc, summary }) => {
      const c = byClass.get(learner.grade || 'Unassigned') ?? { expected: 0, collected: 0, outstanding: 0 };
      c.expected += Math.max(0, summary.invoiceTotalKes + summary.arrearsKes - summary.discountsKes);
      c.collected += summary.paymentsKes;
      c.outstanding += Math.max(0, summary.balanceKes);
      byClass.set(learner.grade || 'Unassigned', c);

      (doc.transactions ?? []).forEach((tx) => {
        const dKey = tx.date || tx.createdAt.slice(0, 10);
        byDay.set(dKey, (byDay.get(dKey) ?? 0) + tx.amountKes);
        byMethod.set(tx.method, (byMethod.get(tx.method) ?? 0) + tx.amountKes);
      });
    });

    return {
      byDay: Array.from(byDay.entries()).sort((a, b) => b[0].localeCompare(a[0])),
      byMethod: Array.from(byMethod.entries()).sort((a, b) => b[1] - a[1]),
      byClass: Array.from(byClass.entries()).sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [mergedAccounts]);

  const activeLedger = useMemo(
    () => mergedAccounts.find((a) => a.learner.id === ledgerLearnerId) ?? null,
    [mergedAccounts, ledgerLearnerId]
  );

  const printStatementEntry = useMemo(
    () => mergedAccounts.find((a) => a.learner.id === printStatementLearnerId) ?? null,
    [mergedAccounts, printStatementLearnerId]
  );

  const payTargetEntry = useMemo(
    () => mergedAccounts.find((a) => a.learner.id === payLearnerId) ?? null,
    [mergedAccounts, payLearnerId]
  );

  const paySearchMatches = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return mergedAccounts
      .filter(({ learner }) => !q || learner.name.toLowerCase().includes(q) || learner.adm.toLowerCase().includes(q))
      .slice(0, 8);
  }, [mergedAccounts, paySearch]);

  if (!allowed) {
    return (
      <GlassCard padding="md" className="text-center space-y-2 max-w-md mx-auto mt-8">
        <ShieldAlert className="h-8 w-8 text-amber-600 mx-auto" aria-hidden="true" />
        <h2 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Fees access restricted
        </h2>
        <p className="text-sm font-semibold text-[var(--mh-muted)]">
          Only the head teacher or a staff member marked as a Fees officer can open Fees &amp; Invoicing.
        </p>
      </GlassCard>
    );
  }

  const handleRecordPayment = async () => {
    if (!payTargetEntry) {
      showError('Select a learner first.');
      return;
    }
    const whole = toWholeKes(payAmount);
    if (whole <= 0) {
      showError('Enter a valid whole KES amount greater than 0.');
      return;
    }
    setSavingPay(true);
    try {
      const { receiptNo } = await allocateNextReceiptNumber(lastReceiptSeq);
      const tx = createPaymentTransaction({
        receiptNo,
        amountKes: whole,
        date: payDate,
        method: payMethod,
        reference: payReference,
        note: payNote,
        receivedBy: profile?.name || profile?.username || 'Fees officer',
      });
      const updatedDoc: LearnerFeeAccountDoc = {
        ...payTargetEntry.doc,
        transactions: [...(payTargetEntry.doc.transactions ?? []), tx],
        updatedAt: new Date().toISOString(),
      };
      await saveDoc(payTargetEntry.path, updatedDoc as unknown as Record<string, unknown>);
      await logFeesEvent('fee_payment_recorded', {
        receiptNo,
        learnerId: payTargetEntry.learner.id,
        amountKes: whole,
        method: payMethod,
        by: profile?.name || profile?.username,
      });

      const after = computeLearnerFeeBalance(updatedDoc);
      setPayOpen(false);
      setPayAmount('');
      setPayReference('');
      setPayNote('');
      setPrintReceipt({
        learnerName: payTargetEntry.learner.name,
        adm: payTargetEntry.learner.adm,
        grade: payTargetEntry.learner.grade,
        tx,
        balanceAfterKes: after.balanceKes,
      });
      showSuccess(`Payment recorded · Receipt ${receiptNo} (${formatKes(whole)}).`);
    } catch (err) {
      showError(err);
    } finally {
      setSavingPay(false);
    }
  };

  const handleConfirmReversal = async () => {
    if (!isHead) {
      showError('Only the head teacher can approve payment reversals.');
      return;
    }
    if (!reverseTarget) return;
    if (!reverseReason.trim()) {
      showError('Enter a reason for the reversal.');
      return;
    }
    const entry = mergedAccounts.find((a) => a.learner.id === reverseTarget.learnerId);
    if (!entry) return;
    setSavingReverse(true);
    try {
      const { receiptNo } = await allocateNextReceiptNumber(lastReceiptSeq);
      const revTx = createReversalTransaction({
        originalTx: reverseTarget.tx,
        receiptNo,
        reason: reverseReason,
        approvedBy: profile?.name || profile?.username || 'Head Teacher',
      });
      const updatedDoc: LearnerFeeAccountDoc = {
        ...entry.doc,
        transactions: [...(entry.doc.transactions ?? []), revTx],
        updatedAt: new Date().toISOString(),
      };
      await saveDoc(entry.path, updatedDoc as unknown as Record<string, unknown>);
      await logFeesEvent('fee_payment_reversed', {
        receiptNo,
        reverses: reverseTarget.tx.receiptNo,
        learnerId: entry.learner.id,
        amountKes: revTx.amountKes,
        reason: reverseReason.trim(),
        approvedBy: profile?.name || profile?.username,
      });
      setReverseTarget(null);
      setReverseReason('');
      showSuccess(`Reversal ${receiptNo} appended for ${reverseTarget.tx.receiptNo}.`);
    } catch (err) {
      showError(err);
    } finally {
      setSavingReverse(false);
    }
  };

  const handleSaveWaiver = async () => {
    if (!isHead || !activeLedger) return;
    const whole = toWholeKes(waiverAmount);
    if (whole <= 0 || !waiverReason.trim()) {
      showError('Enter a positive whole KES amount and a reason.');
      return;
    }
    setSavingWaiver(true);
    try {
      const adj = {
        id: `adj-${Date.now()}`,
        kind: waiverKind,
        amountKes: whole,
        reason: waiverReason.trim(),
        approvedBy: profile?.name || profile?.username || 'Head Teacher',
        createdAt: new Date().toISOString(),
      };
      const updatedDoc: LearnerFeeAccountDoc = {
        ...activeLedger.doc,
        adjustments: [...(activeLedger.doc.adjustments ?? []), adj],
        updatedAt: new Date().toISOString(),
      };
      await saveDoc(activeLedger.path, updatedDoc as unknown as Record<string, unknown>);
      await logFeesEvent('fee_adjustment_added', {
        learnerId: activeLedger.learner.id,
        kind: waiverKind,
        amountKes: whole,
        reason: waiverReason.trim(),
      });
      setWaiverOpen(false);
      setWaiverAmount('');
      setWaiverReason('');
      showSuccess(`${waiverKind} of ${formatKes(whole)} applied.`);
    } catch (err) {
      showError(err);
    } finally {
      setSavingWaiver(false);
    }
  };

  const handleCopyLastTermStructure = () => {
    const others = structureDocs.filter((d) => d.path !== structurePath);
    const prev = others[others.length - 1]?.body;
    if (!prev?.grades) {
      showWarning('No previous term fee structure found to copy.');
      return;
    }
    setStructDraft(JSON.parse(JSON.stringify(prev.grades)));
    setStructDueDate(prev.dueDate || '');
    showSuccess(`Copied fee structure from ${prev.term} ${prev.year}.`);
  };

  const handleAddStructureItem = () => {
    const amount = toWholeKes(newItemAmount);
    if (amount <= 0) {
      showError('Enter a whole KES amount greater than 0.');
      return;
    }
    const item: FeeStructureItem = {
      id: `fi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      category: newItemCat,
      label: newItemLabel.trim() || newItemCat,
      amountKes: amount,
      appliesTo: newItemApplies,
    };
    setStructDraft((prev) => ({
      ...prev,
      [structGrade]: [...(prev[structGrade] ?? []), item],
    }));
    setNewItemLabel('');
    setNewItemAmount('');
  };

  const handleSaveStructure = async () => {
    if (!isHead) {
      showError('Only the head teacher can save fee structures.');
      return;
    }
    setSavingStruct(true);
    try {
      const body: FeeStructureDoc = {
        year,
        term,
        dueDate: structDueDate,
        grades: structDraft,
        updatedAt: new Date().toISOString(),
        updatedBy: profile?.name || profile?.username || 'Head Teacher',
      };
      await saveDoc(structurePath, body as unknown as Record<string, unknown>);
      await logFeesEvent('fee_structure_saved', { year, term, path: structurePath });
      showSuccess(`Fee structure saved for ${term} ${year}.`);
      setActiveTab('home');
      setStructStep(1);
    } catch (err) {
      showError(err);
    } finally {
      setSavingStruct(false);
    }
  };

  const handleSendBulkReminders = async () => {
    const targets = defaulters.filter((d) => selectedDefaulters.includes(d.learner.id));
    if (targets.length === 0) {
      showWarning('Select at least one owing learner.');
      return;
    }
    const eligible = targets.filter((t) => canRemindLearner(t.doc.reminders ?? [], Date.now(), sendAgainRecent).allowed);
    if (eligible.length === 0) {
      showWarning('All selected learners were reminded within the last 7 days. Tick "Send again" to override.');
      return;
    }

    setSendingReminders(true);
    try {
      const dueDate = currentStructure?.dueDate || '';
      const paymentInstructions = String(feesOpts.paymentInstructions || '');
      const headTeacher = String(settingsDoc?.body?.headName || profile?.name || 'Head Teacher');
      let sentCount = 0;

      for (const entry of eligible) {
        const msg = renderReminderMessage(reminderTemplate, {
          name: entry.learner.name,
          adm: entry.learner.adm,
          term,
          year,
          balance: entry.summary.balanceKes,
          date: dueDate,
          payment_instructions: paymentInstructions,
          head_teacher: headTeacher,
          school: brand.schoolName,
        });

        // In-app notice (always logged safely)
        await saveDoc(`notices/fee_rem_${Date.now()}_${entry.learner.id}`, {
          title: `Fee Balance Reminder — ${term} ${year}`,
          message: msg,
          learnerId: entry.learner.id,
          kind: 'fee_reminder',
          createdAt: new Date().toISOString(),
          createdBy: profile?.name || profile?.username,
        });

        // SMS via existing wallet helper if phone exists
        if (entry.learner.parentPhone) {
          try {
            await sendBulkSms({
              audience: 'parents',
              recipients: [
                {
                  phone: entry.learner.parentPhone,
                  name: entry.learner.name,
                  group: 'parent',
                },
              ],
              message: msg,
            });
          } catch {
            // Keep logging in-app reminder even if SMS balance is empty
          }
        }

        const updatedDoc: LearnerFeeAccountDoc = {
          ...entry.doc,
          reminders: [
            ...(entry.doc.reminders ?? []),
            {
              id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              channel: entry.learner.parentPhone ? 'sms' : 'in_app',
              sentAt: new Date().toISOString(),
              sentBy: profile?.name || profile?.username || 'Fees officer',
              balanceKes: entry.summary.balanceKes,
              message: msg,
            },
          ],
          updatedAt: new Date().toISOString(),
        };
        await saveDoc(entry.path, updatedDoc as unknown as Record<string, unknown>);
        sentCount += 1;
      }

      const skipped = targets.length - eligible.length;
      setReminderConfirmOpen(false);
      setSelectedDefaulters([]);
      showSuccess(
        `Sent ${sentCount} fee reminder${sentCount === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} skipped — reminded within 7 days)` : ''}.`
      );
      await logFeesEvent('fee_reminders_sent', { sentCount, skipped, year, term });
    } catch (err) {
      showError(err);
    } finally {
      setSendingReminders(false);
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ['Admission No', 'Learner Name', 'Grade', 'Invoice Total (KES)', 'Arrears (KES)', 'Discounts (KES)', 'Paid (KES)', 'Balance (KES)', 'Status'],
      ...mergedAccounts.map(({ learner, summary }) => [
        learner.adm,
        learner.name,
        learner.grade,
        String(summary.invoiceTotalKes),
        String(summary.arrearsKes),
        String(summary.discountsKes),
        String(summary.paymentsKes),
        String(summary.balanceKes),
        summary.status,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fees-report-${year}-${term.replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showSuccess('CSV report exported.');
  };

  const sampleReminderPreview = (() => {
    const sample = defaulters.find((d) => selectedDefaulters.includes(d.learner.id)) ?? defaulters[0];
    if (!sample) return '';
    return renderReminderMessage(reminderTemplate, {
      name: sample.learner.name,
      adm: sample.learner.adm,
      term,
      year,
      balance: sample.summary.balanceKes,
      date: currentStructure?.dueDate || 'end of week',
      payment_instructions: String(feesOpts.paymentInstructions || ''),
      head_teacher: String(settingsDoc?.body?.headName || profile?.name || 'Head Teacher'),
      school: brand.schoolName,
    });
  })();

  const classTotalPages = Math.max(1, Math.ceil(filteredClassAccounts.length / pageSize));
  const safeClassPage = Math.min(classPage, classTotalPages);
  const pagedClassRows = filteredClassAccounts.slice((safeClassPage - 1) * pageSize, safeClassPage * pageSize);

  const defaulterTotalPages = Math.max(1, Math.ceil(defaulters.length / pageSize));
  const safeDefaulterPage = Math.min(defaulterPage, defaulterTotalPages);
  const pagedDefaulters = defaulters.slice((safeDefaulterPage - 1) * pageSize, safeDefaulterPage * pageSize);

  return (
    <div className="space-y-4 pb-16">
      {/* PRINT SHELL for Receipt / Statement */}
      {(printReceipt || printStatementEntry) && (
        <>
          <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />
          <div className="hidden print-only print-page-body fees-print-doc space-y-4">
            <SchoolPrintLetterhead
              brand={brand}
              reportTitle={printReceipt ? `OFFICIAL FEE RECEIPT · ${printReceipt.tx.receiptNo}` : `FEE STATEMENT · ${term.toUpperCase()} ${year}`}
              subtitle={
                printReceipt
                  ? `${printReceipt.learnerName} (${printReceipt.adm}) · ${printReceipt.grade}`
                  : `${printStatementEntry?.learner.name} (${printStatementEntry?.learner.adm}) · ${printStatementEntry?.learner.grade}`
              }
              rightMeta={`Date: ${printReceipt ? printReceipt.tx.date : new Date().toISOString().slice(0, 10)}`}
            />

            {printReceipt && (
              <div className="space-y-3 text-[11pt]">
                <table>
                  <tbody>
                    <tr><td><strong>Receipt Number</strong></td><td>{printReceipt.tx.receiptNo}</td></tr>
                    <tr><td><strong>Received From</strong></td><td>{printReceipt.learnerName} (Adm: {printReceipt.adm})</td></tr>
                    <tr><td><strong>Class / Grade</strong></td><td>{printReceipt.grade}</td></tr>
                    <tr><td><strong>Amount (Figures)</strong></td><td><strong>{formatKes(printReceipt.tx.amountKes)}</strong></td></tr>
                    <tr><td><strong>Amount (Words)</strong></td><td>{kesToWords(printReceipt.tx.amountKes)}</td></tr>
                    <tr><td><strong>Method &amp; Ref</strong></td><td>{printReceipt.tx.method} {printReceipt.tx.reference ? `· ${printReceipt.tx.reference}` : ''}</td></tr>
                    <tr><td><strong>Balance After Payment</strong></td><td>{formatKes(printReceipt.balanceAfterKes)}</td></tr>
                    <tr><td><strong>Received By</strong></td><td>{printReceipt.tx.receivedBy}</td></tr>
                  </tbody>
                </table>
                <div className="kicd-print-sign-block pt-6">
                  <p>Signature &amp; School Stamp: __________________________ &nbsp;&nbsp; Date: _____________</p>
                </div>
              </div>
            )}

            {!printReceipt && printStatementEntry && (
              <div className="space-y-3 text-[11pt]">
                <table>
                  <thead>
                    <tr><th>Item</th><th style={{ textAlign: 'right' }}>Amount (KES)</th></tr>
                  </thead>
                  <tbody>
                    {printStatementEntry.doc.invoiceItems.map((it, idx) => (
                      <tr key={idx}><td>{it.label}</td><td style={{ textAlign: 'right' }}>{formatKes(it.amountKes)}</td></tr>
                    ))}
                    <tr><td>Arrears carried forward</td><td style={{ textAlign: 'right' }}>{formatKes(printStatementEntry.summary.arrearsKes)}</td></tr>
                    <tr><td>Discounts / Bursaries / Waivers</td><td style={{ textAlign: 'right' }}>-{formatKes(printStatementEntry.summary.discountsKes)}</td></tr>
                    <tr><td>Total Paid</td><td style={{ textAlign: 'right' }}>-{formatKes(printStatementEntry.summary.paymentsKes)}</td></tr>
                    <tr><td><strong>Current Balance</strong></td><td style={{ textAlign: 'right' }}><strong>{formatKes(printStatementEntry.summary.balanceKes)}</strong></td></tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <SchoolPrintFooter brand={brand} />
        </>
      )}

      {/* Top Controls: Term / Year & Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="mh-input !min-h-[38px] text-xs font-bold">
            {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select value={term} onChange={(e) => setTerm(e.target.value)} className="mh-input !min-h-[38px] text-xs font-bold">
            {TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setPayLearnerId('');
            setPaySearch('');
            setPayOpen(true);
          }}
          className="btn-primary !min-h-[40px] !px-4 text-xs"
        >
          <Banknote className="h-4 w-4" aria-hidden="true" />
          Record payment
        </button>
      </div>

      <div className="no-print rounded-xl border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[var(--mh-muted)]">
          Need to collect small project amounts (e.g. KES 20), approve requests, or withdraw temporary funds?
        </span>
        <Link to="/teach/projects" className="font-extrabold text-[var(--mh-primary)] hover:underline whitespace-nowrap">
          Open Project Requests &amp; Withdrawals →
        </Link>
      </div>

      <div className="no-print flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['home', 'Overview'],
            ['classes', 'Class list'],
            ['defaulters', `Defaulters (${defaulters.length})`],
            ['reports', 'Reports'],
            ...(isHead ? [['structure', 'Fee structure'] as const] : []),
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              if (id === 'structure' && Object.keys(structDraft).length === 0 && currentStructure?.grades) {
                setStructDraft(JSON.parse(JSON.stringify(currentStructure.grades)));
                setStructDueDate(currentStructure.dueDate || '');
              }
              setActiveTab(id);
            }}
            className={`px-3.5 py-2 rounded-full text-xs font-extrabold whitespace-nowrap transition-colors ${
              activeTab === id
                ? 'bg-[#0d1b5e] text-white'
                : 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: HOME */}
      {activeTab === 'home' && (
        <div className="no-print space-y-4">
          <StatGrid>
            <StatTile icon={Banknote} label="Expected" value={formatKes(totals.expected)} />
            <StatTile icon={CheckCircle2} label="Collected" value={formatKes(totals.collected)} />
            <StatTile icon={AlertTriangle} label="Balance" value={formatKes(totals.balance)} />
            <StatTile icon={FileSpreadsheet} label="% collected" value={`${totals.pct}%`} />
          </StatGrid>

          <GlassCard padding="md" className="space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Weekly collection trend (last 6 weeks)
            </h3>
            <div className="grid grid-cols-6 gap-2 items-end h-28 pt-2">
              {weeklyTrend.map((wk) => (
                <div key={wk.label} className="flex flex-col items-center gap-1 h-full justify-end">
                  <div
                    className="w-full max-w-[36px] rounded-t-lg bg-[#0d1b5e]/85 transition-all"
                    style={{ height: `${Math.max(6, wk.pct)}%` }}
                    title={`${wk.label}: ${formatKes(wk.amount)}`}
                  />
                  <span className="text-[10px] font-bold text-[var(--mh-muted)]">{wk.label}</span>
                </div>
              ))}
            </div>
          </GlassCard>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button type="button" onClick={() => setPayOpen(true)} className="btn-primary !min-h-[46px] text-xs">Record payment</button>
            <button type="button" onClick={() => setActiveTab('defaulters')} className="btn-tonal !min-h-[46px] text-xs">Defaulters</button>
            <button type="button" onClick={() => setActiveTab('reports')} className="btn-tonal !min-h-[46px] text-xs">Reports</button>
            {isHead && (
              <button type="button" onClick={() => setActiveTab('structure')} className="btn-tonal !min-h-[46px] text-xs">
                Fee structure
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB: CLASS LIST */}
      {activeTab === 'classes' && (
        <GlassCard padding="md" className="no-print space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--mh-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setClassPage(1);
                }}
                placeholder="Search learner name or adm no..."
                className="mh-input w-full !pl-9 !min-h-[40px] text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => {
                  setSelectedClass('all');
                  setClassPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  selectedClass === 'all' ? 'bg-[#0d1b5e] text-white' : 'bg-[var(--mh-bg)] text-[var(--mh-muted)]'
                }`}
              >
                All
              </button>
              {allGrades.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setSelectedClass(g);
                    setClassPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
                    selectedClass === g ? 'bg-[#0d1b5e] text-white' : 'bg-[var(--mh-bg)] text-[var(--mh-muted)]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[var(--mh-line)] text-[var(--mh-muted)]">
                  <th className="py-2 pr-2">Adm</th>
                  <th className="py-2 pr-2">Learner</th>
                  <th className="py-2 pr-2">Class</th>
                  <th className="py-2 pr-2 text-right">Billed</th>
                  <th className="py-2 pr-2 text-right">Paid</th>
                  <th className="py-2 pr-2 text-right">Balance</th>
                  <th className="py-2 pr-2">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--mh-line)]">
                {pagedClassRows.map(({ learner, summary }) => (
                  <tr key={learner.id}>
                    <td className="py-2.5 pr-2 font-mono">{learner.adm}</td>
                    <td className="py-2.5 pr-2 font-bold">{learner.name}</td>
                    <td className="py-2.5 pr-2">{learner.grade}</td>
                    <td className="py-2.5 pr-2 text-right font-mono">{formatKes(summary.invoiceTotalKes + summary.arrearsKes - summary.discountsKes)}</td>
                    <td className="py-2.5 pr-2 text-right font-mono">{formatKes(summary.paymentsKes)}</td>
                    <td className="py-2.5 pr-2 text-right font-mono font-bold">{formatKes(summary.balanceKes)}</td>
                    <td className="py-2.5 pr-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        summary.status === 'Paid' ? 'bg-emerald-100 text-emerald-900' : summary.status === 'Part paid' ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-900'
                      }`}>
                        {summary.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button type="button" onClick={() => setLedgerLearnerId(learner.id)} className="text-[var(--mh-primary)] font-extrabold hover:underline">
                        Ledger
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-2">
            {pagedClassRows.map(({ learner, summary }) => (
              <button
                key={learner.id}
                type="button"
                onClick={() => setLedgerLearnerId(learner.id)}
                className="w-full text-left rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/40 p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold truncate">{learner.name}</p>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">{learner.adm} · {learner.grade}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-extrabold font-mono">{formatKes(summary.balanceKes)}</p>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    summary.status === 'Paid' ? 'bg-emerald-100 text-emerald-900' : summary.status === 'Part paid' ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-900'
                  }`}>
                    {summary.status}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <PaginationBar
            page={safeClassPage}
            totalPages={classTotalPages}
            totalItems={filteredClassAccounts.length}
            pageSize={pageSize}
            onPageChange={setClassPage}
            itemLabel="learners"
          />
        </GlassCard>
      )}

      {/* TAB: DEFAULTERS */}
      {activeTab === 'defaulters' && (
        <GlassCard padding="md" className="no-print space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={pagedDefaulters.length > 0 && pagedDefaulters.every((d) => selectedDefaulters.includes(d.learner.id))}
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedDefaulters(Array.from(new Set([...selectedDefaulters, ...pagedDefaulters.map((d) => d.learner.id)])));
                  } else {
                    setSelectedDefaulters(selectedDefaulters.filter((id) => !pagedDefaulters.some((d) => d.learner.id === id)));
                  }
                }}
              />
              Select page ({selectedDefaulters.length} selected)
            </label>
            <button
              type="button"
              disabled={selectedDefaulters.length === 0}
              onClick={() => setReminderConfirmOpen(true)}
              className="btn-primary !min-h-[38px] !px-4 text-xs disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Send reminders ({selectedDefaulters.length})
            </button>
          </div>

          <div className="space-y-2">
            {pagedDefaulters.map(({ learner, doc, summary }) => {
              const check = canRemindLearner(doc.reminders ?? []);
              const checked = selectedDefaulters.includes(learner.id);
              return (
                <div key={learner.id} className="rounded-[14px] border border-[var(--mh-line)] p-3 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedDefaulters((prev) =>
                          e.target.checked ? [...prev, learner.id] : prev.filter((id) => id !== learner.id)
                        )
                      }
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold truncate">{learner.name}</p>
                      <p className="text-xs font-semibold text-[var(--mh-muted)]">
                        {learner.adm} · {learner.grade}
                        {!check.allowed && check.daysSinceLast !== null
                          ? ` · Reminded ${check.daysSinceLast}d ago`
                          : ''}
                      </p>
                    </div>
                  </label>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-extrabold font-mono text-red-700">{formatKes(summary.balanceKes)}</p>
                    <button type="button" onClick={() => setLedgerLearnerId(learner.id)} className="text-[11px] font-bold text-[var(--mh-primary)]">
                      View ledger
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <PaginationBar
            page={safeDefaulterPage}
            totalPages={defaulterTotalPages}
            totalItems={defaulters.length}
            pageSize={pageSize}
            onPageChange={setDefaulterPage}
            itemLabel="defaulters"
          />
        </GlassCard>
      )}

      {/* TAB: REPORTS */}
      {activeTab === 'reports' && (
        <GlassCard padding="md" className="no-print space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['by_day', 'By day'],
                  ['by_class', 'By class'],
                  ['outstanding_by_class', 'Outstanding by class'],
                  ['by_method', 'By method'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setReportTab(id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                    reportTab === id ? 'bg-[#0d1b5e] text-white' : 'bg-[var(--mh-bg)] text-[var(--mh-muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" onClick={handleExportCsv} className="btn-tonal !min-h-[38px] !px-3 text-xs">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>

          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[var(--mh-line)] text-[var(--mh-muted)]">
                <th className="py-2">{reportTab === 'by_day' ? 'Date' : reportTab === 'by_method' ? 'Payment method' : 'Class'}</th>
                <th className="py-2 text-right">Amount (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mh-line)]">
              {reportTab === 'by_day' &&
                reportData.byDay.map(([d, amt]) => (
                  <tr key={d}><td className="py-2 font-mono">{d}</td><td className="py-2 text-right font-mono font-bold">{formatKes(amt)}</td></tr>
                ))}
              {reportTab === 'by_method' &&
                reportData.byMethod.map(([m, amt]) => (
                  <tr key={m}><td className="py-2 font-bold">{m}</td><td className="py-2 text-right font-mono font-bold">{formatKes(amt)}</td></tr>
                ))}
              {reportTab === 'by_class' &&
                reportData.byClass.map(([c, val]) => (
                  <tr key={c}><td className="py-2 font-bold">{c}</td><td className="py-2 text-right font-mono font-bold">{formatKes(val.collected)} / {formatKes(val.expected)}</td></tr>
                ))}
              {reportTab === 'outstanding_by_class' &&
                reportData.byClass.map(([c, val]) => (
                  <tr key={c}><td className="py-2 font-bold">{c}</td><td className="py-2 text-right font-mono font-bold text-red-700">{formatKes(val.outstanding)}</td></tr>
                ))}
            </tbody>
          </table>
        </GlassCard>
      )}

      {/* TAB: 3-STEP FEE STRUCTURE WIZARD */}
      {activeTab === 'structure' && isHead && (
        <GlassCard padding="md" className="no-print space-y-4">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span>Step {structStep} of 3: {structStep === 1 ? 'Year & Term' : structStep === 2 ? 'Fee Items by Grade' : 'Review & Save'}</span>
            <span className="text-[var(--mh-muted)]">{term} {year}</span>
          </div>
          <div className="h-2 rounded-full bg-[var(--mh-bg)] overflow-hidden">
            <div className="h-full bg-[#0d1b5e] transition-all" style={{ width: `${(structStep / 3) * 100}%` }} />
          </div>

          {structStep === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mh-label block mb-1">Due date</label>
                  <input type="date" value={structDueDate} onChange={(e) => setStructDueDate(e.target.value)} className="mh-input w-full" />
                </div>
                <div className="flex items-end">
                  <button type="button" onClick={handleCopyLastTermStructure} className="btn-tonal w-full !min-h-[42px] text-xs">
                    Copy last term&apos;s structure
                  </button>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setStructStep(2)} className="btn-primary !min-h-[42px] !px-5 text-xs">Next</button>
              </div>
            </div>
          )}

          {structStep === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <select value={structGrade} onChange={(e) => setStructGrade(e.target.value)} className="mh-input !min-h-[38px] text-xs font-bold">
                  {Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`).map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select value={newItemCat} onChange={(e) => setNewItemCat(e.target.value as FeeItemCategory)} className="mh-input !min-h-[38px] text-xs">
                  {FEE_ITEM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input value={newItemLabel} onChange={(e) => setNewItemLabel(e.target.value)} placeholder="Label (optional)" className="mh-input !min-h-[38px] text-xs flex-1 min-w-[110px]" />
                <input type="number" step={1} value={newItemAmount} onChange={(e) => setNewItemAmount(e.target.value)} placeholder="KES" className="mh-input !min-h-[38px] text-xs w-24" />
                <select value={newItemApplies} onChange={(e) => setNewItemApplies(e.target.value as FeeAppliesTo)} className="mh-input !min-h-[38px] text-xs">
                  <option value="all">All</option>
                  <option value="day">Day only</option>
                  <option value="boarding">Boarding only</option>
                </select>
                <button type="button" onClick={handleAddStructureItem} className="btn-primary !min-h-[38px] !px-3 text-xs">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add
                </button>
              </div>

              <div className="space-y-1.5">
                {(structDraft[structGrade] ?? []).map((it) => (
                  <div key={it.id} className="flex items-center justify-between rounded-[12px] border border-[var(--mh-line)] px-3 py-2 text-xs">
                    <span><strong>{it.label}</strong> ({it.appliesTo})</span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold">{formatKes(it.amountKes)}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${it.label}`}
                        onClick={() =>
                          setStructDraft((prev) => ({
                            ...prev,
                            [structGrade]: (prev[structGrade] ?? []).filter((x) => x.id !== it.id),
                          }))
                        }
                        className="text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setStructStep(1)} className="btn-tonal !min-h-[42px] !px-4 text-xs">Back</button>
                <button type="button" onClick={() => setStructStep(3)} className="btn-primary !min-h-[42px] !px-5 text-xs">Next</button>
              </div>
            </div>
          )}

          {structStep === 3 && (
            <div className="space-y-3">
              {Object.entries(structDraft).map(([g, items]) => {
                const total = items.reduce((s, it) => s + it.amountKes, 0);
                return (
                  <div key={g} className="flex items-center justify-between rounded-[12px] border border-[var(--mh-line)] px-3 py-2 text-xs">
                    <span className="font-bold">{g} ({items.length} items)</span>
                    <span className="font-mono font-extrabold">{formatKes(total)}</span>
                  </div>
                );
              })}
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setStructStep(2)} className="btn-tonal !min-h-[42px] !px-4 text-xs">Back</button>
                <button type="button" disabled={savingStruct} onClick={() => void handleSaveStructure()} className="btn-primary !min-h-[42px] !px-5 text-xs">
                  {savingStruct ? 'Saving...' : 'Save fee structure'}
                </button>
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {/* MODAL: RECORD PAYMENT */}
      <Sheet
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record fee payment"
        subtitle="Whole KES integers only · Append-only receipt"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setPayOpen(false)} className="btn-tonal !min-h-[42px] !px-4 text-xs">Cancel</button>
            <button type="button" disabled={savingPay || !payTargetEntry} onClick={() => void handleRecordPayment()} className="btn-primary !min-h-[42px] !px-5 text-xs disabled:opacity-50">
              {savingPay ? 'Recording...' : 'Save & print receipt'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mh-label block mb-1">Search learner (name or adm no.)</label>
            <input value={paySearch} onChange={(e) => setPaySearch(e.target.value)} placeholder="Type name or adm..." className="mh-input w-full text-xs" />
            {!payTargetEntry && (
              <div className="mt-1.5 space-y-1 max-h-36 overflow-y-auto">
                {paySearchMatches.map(({ learner, summary }) => (
                  <button
                    key={learner.id}
                    type="button"
                    onClick={() => {
                      setPayLearnerId(learner.id);
                      setPaySearch(`${learner.name} (${learner.adm})`);
                    }}
                    className="w-full text-left px-3 py-2 rounded-[10px] border border-[var(--mh-line)] text-xs flex justify-between hover:bg-[var(--mh-bg)]"
                  >
                    <span><strong>{learner.name}</strong> ({learner.adm}) · {learner.grade}</span>
                    <span className="font-mono font-bold">{formatKes(summary.balanceKes)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {payTargetEntry && (
            <div className="rounded-[12px] bg-[var(--mh-bg)] p-3 text-xs flex justify-between items-center">
              <div>
                <p className="font-extrabold">{payTargetEntry.learner.name} ({payTargetEntry.learner.adm})</p>
                <p className="text-[var(--mh-muted)]">Current balance: <strong>{formatKes(payTargetEntry.summary.balanceKes)}</strong></p>
              </div>
              <button type="button" onClick={() => setPayLearnerId('')} className="text-[var(--mh-primary)] font-bold">Change</button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mh-label block mb-1">Amount (KES)</label>
              <input type="number" step={1} min={1} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="5000" className="mh-input w-full text-xs font-mono" />
            </div>
            <div>
              <label className="mh-label block mb-1">Date</label>
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="mh-input w-full text-xs" />
            </div>
            <div>
              <label className="mh-label block mb-1">Method</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as FeePaymentMethod)} className="mh-input w-full text-xs">
                {FEE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className="mh-label block mb-1">Reference</label>
              <input value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="M-Pesa / Bank ref" className="mh-input w-full text-xs" />
            </div>
          </div>

          <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Note (optional)" className="mh-input w-full text-xs" />

          {payTargetEntry && toWholeKes(payAmount) > 0 && (
            <div className="rounded-[12px] border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              New balance preview: <strong>{formatKes(payTargetEntry.summary.balanceKes - toWholeKes(payAmount))}</strong>
              {payTargetEntry.summary.balanceKes - toWholeKes(payAmount) < 0 && ' (credit carried forward)'}
            </div>
          )}
        </div>
      </Sheet>

      {/* MODAL: LEARNER LEDGER */}
      <Sheet
        open={Boolean(activeLedger)}
        onClose={() => setLedgerLearnerId(null)}
        title={activeLedger ? `${activeLedger.learner.name} — Fee Ledger` : 'Ledger'}
        subtitle={activeLedger ? `${activeLedger.learner.adm} · ${activeLedger.learner.grade} · ${term} ${year}` : ''}
        maxWidthClass="min-[600px]:max-w-2xl"
        footer={
          activeLedger ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrintReceipt(null);
                    setPrintStatementLearnerId(activeLedger.learner.id);
                    window.setTimeout(() => window.print(), 100);
                  }}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Print statement
                </button>
                {isHead && (
                  <button type="button" onClick={() => setWaiverOpen(true)} className="btn-tonal !min-h-[40px] !px-3 text-xs">
                    Discount / Waiver
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayLearnerId(activeLedger.learner.id);
                  setPaySearch(`${activeLedger.learner.name} (${activeLedger.learner.adm})`);
                  setLedgerLearnerId(null);
                  setPayOpen(true);
                }}
                className="btn-primary !min-h-[40px] !px-4 text-xs"
              >
                Record payment
              </button>
            </div>
          ) : null
        }
      >
        {activeLedger && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-[12px] bg-[var(--mh-bg)] p-2.5">
                <p className="text-[var(--mh-muted)] font-semibold">Billed</p>
                <p className="font-mono font-extrabold text-sm">{formatKes(activeLedger.summary.invoiceTotalKes + activeLedger.summary.arrearsKes - activeLedger.summary.discountsKes)}</p>
              </div>
              <div className="rounded-[12px] bg-[var(--mh-bg)] p-2.5">
                <p className="text-[var(--mh-muted)] font-semibold">Paid</p>
                <p className="font-mono font-extrabold text-sm text-emerald-700">{formatKes(activeLedger.summary.paymentsKes)}</p>
              </div>
              <div className="rounded-[12px] bg-[var(--mh-bg)] p-2.5">
                <p className="text-[var(--mh-muted)] font-semibold">Balance</p>
                <p className="font-mono font-extrabold text-sm">{formatKes(activeLedger.summary.balanceKes)}</p>
              </div>
            </div>

            <div>
              <h4 className="font-extrabold mb-1.5">Payments &amp; Reversals (Append-only)</h4>
              {(activeLedger.doc.transactions ?? []).length === 0 ? (
                <p className="text-[var(--mh-muted)]">No payments recorded yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {activeLedger.doc.transactions.map((tx) => (
                    <div key={tx.id} className="rounded-[12px] border border-[var(--mh-line)] p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">
                          {tx.receiptNo} · {tx.method} {tx.kind === 'reversal' ? '(Reversal)' : ''}
                        </p>
                        <p className="text-[11px] text-[var(--mh-muted)]">{tx.date} · {tx.receivedBy}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono font-extrabold ${tx.amountKes < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {formatKes(tx.amountKes)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintStatementLearnerId(null);
                            setPrintReceipt({
                              learnerName: activeLedger.learner.name,
                              adm: activeLedger.learner.adm,
                              grade: activeLedger.learner.grade,
                              tx,
                              balanceAfterKes: activeLedger.summary.balanceKes,
                            });
                            window.setTimeout(() => window.print(), 100);
                          }}
                          aria-label={`Print ${tx.receiptNo}`}
                          className="p-1 rounded-full hover:bg-[var(--mh-bg)]"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isHead && tx.kind === 'payment' && (
                          <button
                            type="button"
                            onClick={() => setReverseTarget({ learnerId: activeLedger.learner.id, tx })}
                            aria-label={`Reverse ${tx.receiptNo}`}
                            className="p-1 rounded-full text-red-600 hover:bg-red-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* MODAL: REVERSAL (HEAD APPROVAL) */}
      <ConfirmSheet
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        onConfirm={() => void handleConfirmReversal()}
        title="Reverse payment?"
        description={
          reverseTarget
            ? `Creates a negative reversal entry for ${reverseTarget.tx.receiptNo} (${formatKes(reverseTarget.tx.amountKes)}). Both entries remain visible.`
            : ''
        }
        confirmLabel="Append reversal"
        destructive
        busy={savingReverse}
      />

      {/* MODAL: WAIVER / DISCOUNT (HEAD ONLY) */}
      <Sheet
        open={waiverOpen}
        onClose={() => setWaiverOpen(false)}
        title="Apply discount / bursary / waiver"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setWaiverOpen(false)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <button type="button" disabled={savingWaiver} onClick={() => void handleSaveWaiver()} className="btn-primary !min-h-[40px] !px-4 text-xs">
              {savingWaiver ? 'Saving...' : 'Approve & apply'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <select value={waiverKind} onChange={(e) => setWaiverKind(e.target.value as 'discount' | 'bursary' | 'waiver')} className="mh-input w-full">
            <option value="discount">Discount</option>
            <option value="bursary">Bursary</option>
            <option value="waiver">Waiver</option>
          </select>
          <input type="number" step={1} value={waiverAmount} onChange={(e) => setWaiverAmount(e.target.value)} placeholder="Amount (whole KES)" className="mh-input w-full font-mono" />
          <input value={waiverReason} onChange={(e) => setWaiverReason(e.target.value)} placeholder="Reason (required)" className="mh-input w-full" />
        </div>
      </Sheet>

      {/* MODAL: BULK REMINDER CONFIRM */}
      <Sheet
        open={reminderConfirmOpen}
        onClose={() => setReminderConfirmOpen(false)}
        title={`Send to ${selectedDefaulters.length} guardian${selectedDefaulters.length === 1 ? '' : 's'}?`}
        subtitle="Only learners with balance > 0 are included"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReminderConfirmOpen(false)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <button type="button" disabled={sendingReminders} onClick={() => void handleSendBulkReminders()} className="btn-primary !min-h-[40px] !px-4 text-xs">
              {sendingReminders ? 'Sending...' : 'Send reminders'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mh-label block mb-1">Editable template</label>
            <textarea rows={3} value={reminderTemplate} onChange={(e) => setReminderTemplate(e.target.value)} className="mh-input w-full text-xs" />
          </div>
          <div className="rounded-[12px] bg-[var(--mh-bg)] p-3">
            <p className="font-extrabold mb-1">Preview (1 message):</p>
            <p className="text-[var(--mh-muted)]">{sampleReminderPreview}</p>
          </div>
          <label className="inline-flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={sendAgainRecent} onChange={(e) => setSendAgainRecent(e.target.checked)} />
            Send again to learners reminded within the last 7 days
          </label>
        </div>
      </Sheet>
    </div>
  );
}
