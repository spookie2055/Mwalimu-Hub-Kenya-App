import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import { GlassCard, SaveButton, Sheet, StatGrid, StatTile } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { canAccessFees, formatKes, toWholeKes } from '../../lib/fees';
import { resizeImageUnderLimit } from '../../lib/imageResize';
import {
  WITHDRAWAL_CHANNELS,
  buildParentProjectPayUrl,
  buildProjectSmsMessage,
  buildTempCollectionLedgerCsv,
  computeProjectTotals,
  computeTempCollectionBalance,
  getTempCollectionWalletId,
  isDosOrHeadApprover,
  isValidSafeAttachmentUrl,
  normalizeTxnCode,
  searchPaymentsByTxnId,
  validateWithdrawalAmount,
  type ProjectAttachment,
  type ProjectMoneyRequestDoc,
  type ProjectPaymentRecord,
  type TempFeeWithdrawalDoc,
  type WithdrawalChannel,
} from '../../lib/projectFees';
import { sendBulkSms } from '../../lib/smsWallet';
import { formatGradeLabel, gradesMatch, isHeadTeacher, isLearnerArchived, sortGrades } from '../../lib/teachHelpers';
import { triggerCsvDownload } from '../../lib/walletStatements';

type TabKey = 'requests' | 'approvals' | 'verify' | 'withdrawals';

export function TeachProjectRequestsScreen() {
  const { profile, activeSchoolId, activeSchool } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const { docs: rawRequestDocs } = useDocs<Record<string, unknown>>('project_requests');
  const { docs: rawPaymentDocs } = useDocs<Record<string, unknown>>('project_payments');
  const { docs: rawWithdrawalDocs } = useDocs<Record<string, unknown>>('temp_fee_withdrawals');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const schoolName = activeSchool?.name || String(settingsDoc?.body?.name || 'Mwalimu Hub School');
  const feesOpts = (settingsDoc?.body?.feesOpts ?? {}) as Record<string, unknown>;
  const defaultInstructions = String(feesOpts.paymentInstructions || '');
  const collectionWalletId = useMemo(
    () => getTempCollectionWalletId(activeSchoolId || profile?.school_id || 'school'),
    [activeSchoolId, profile?.school_id]
  );

  const isHead = isHeadTeacher(profile);
  const isApprover = isDosOrHeadApprover(profile, settingsDoc?.body);
  const canWithdraw = isHead || canAccessFees(profile, staffContactsDocs);

  const requests = useMemo(
    () =>
      rawRequestDocs
        .map((d) => d.body as unknown as ProjectMoneyRequestDoc)
        .filter((r) => Boolean(r?.id && r?.title))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)),
    [rawRequestDocs]
  );

  const payments = useMemo(
    () =>
      rawPaymentDocs
        .map((d) => d.body as unknown as ProjectPaymentRecord)
        .filter((p) => Boolean(p?.id && p?.requestId))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)),
    [rawPaymentDocs]
  );

  const withdrawals = useMemo(
    () =>
      rawWithdrawalDocs
        .map((d) => d.body as unknown as TempFeeWithdrawalDoc)
        .filter((w) => Boolean(w?.id))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)),
    [rawWithdrawalDocs]
  );

  const activeLearners = useMemo(
    () =>
      learnerDocs
        .filter((d) => !isLearnerArchived(d.body))
        .map((d) => ({
          name: String(d.body?.name ?? 'Learner'),
          adm: String(d.body?.adm ?? ''),
          grade: formatGradeLabel(String(d.body?.grade ?? '')),
          parentPhone: String(d.body?.pphone ?? d.body?.parentPhone ?? d.body?.phone ?? '').trim(),
        })),
    [learnerDocs]
  );

  const allGrades = useMemo(
    () => sortGrades(Array.from(new Set(activeLearners.map((l) => l.grade).filter(Boolean)))),
    [activeLearners]
  );

  const balance = useMemo(
    () => computeTempCollectionBalance(payments, withdrawals),
    [payments, withdrawals]
  );

  const pendingApprovals = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );
  const myRequests = useMemo(
    () =>
      isApprover
        ? requests
        : requests.filter((r) => r.requestedById === profile?.id),
    [requests, isApprover, profile?.id]
  );

  const [activeTab, setActiveTab] = useState<TabKey>(isApprover && pendingApprovals.length > 0 ? 'approvals' : 'requests');
  const [copiedId, setCopiedId] = useState(false);

  // Create request modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqGrade, setReqGrade] = useState(allGrades[0] || 'Grade 7');
  const [reqSubject, setReqSubject] = useState('');
  const [reqAmount, setReqAmount] = useState('20');
  const [reqDueDate, setReqDueDate] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqPaySteps, setReqPaySteps] = useState(defaultInstructions);
  const [reqPayNumber, setReqPayNumber] = useState('');
  const [reqAttachNote, setReqAttachNote] = useState('');
  const [reqAttachLink, setReqAttachLink] = useState('');
  const [reqAttachDataUrl, setReqAttachDataUrl] = useState('');
  const [reqAttachName, setReqAttachName] = useState('');
  const [savingReq, setSavingReq] = useState(false);

  // Review / Decline modal state
  const [declineTarget, setDeclineTarget] = useState<ProjectMoneyRequestDoc | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Bulk SMS modal state
  const [smsTarget, setSmsTarget] = useState<ProjectMoneyRequestDoc | null>(null);
  const [smsBody, setSmsBody] = useState('');
  const [sendingSms, setSendingSms] = useState(false);

  // Transaction ID search & manual confirm
  const [txnSearch, setTxnSearch] = useState('');
  const [recordPayOpen, setRecordPayOpen] = useState(false);
  const [payReqId, setPayReqId] = useState('');
  const [payLearnerName, setPayLearnerName] = useState('');
  const [payAdm, setPayAdm] = useState('');
  const [payPhone, setPayPhone] = useState('');
  const [payTxnId, setPayTxnId] = useState('');
  const [payAmount, setPayAmount] = useState('20');
  const [savingPay, setSavingPay] = useState(false);

  // Withdrawal form
  const [wdOpen, setWdOpen] = useState(false);
  const [wdAmount, setWdAmount] = useState('');
  const [wdChannel, setWdChannel] = useState<WithdrawalChannel>('M-Pesa Mobile');
  const [wdAccountName, setWdAccountName] = useState('');
  const [wdAccountNumber, setWdAccountNumber] = useState('');
  const [wdPurpose, setWdPurpose] = useState('');
  const [wdRef, setWdRef] = useState('');
  const [savingWd, setSavingWd] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const txnSearchResults = useMemo(
    () => (txnSearch.trim() ? searchPaymentsByTxnId(payments, txnSearch) : []),
    [payments, txnSearch]
  );

  const handleCopyCollectionId = async () => {
    try {
      await navigator.clipboard.writeText(collectionWalletId);
      setCopiedId(true);
      showSuccess(`Collection Wallet ID ${collectionWalletId} copied`);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      showError('Copy not supported here.');
    }
  };

  const handleDownloadLedger = () => {
    const csv = buildTempCollectionLedgerCsv({
      walletId: collectionWalletId,
      schoolName,
      payments,
      withdrawals,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`temp-collection-ledger-${collectionWalletId}-${stamp}.csv`, csv);
    showSuccess(`Ledger downloaded (${collectionWalletId})`);
  };

  const handleAttachmentFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('image/')) {
      try {
        const resized = await resizeImageUnderLimit(file, 900, 180_000, true);
        setReqAttachDataUrl(resized);
        setReqAttachName(file.name);
        showSuccess(`Attached ${file.name}`);
      } catch {
        showError('Could not process that image. Use a smaller image or paste a link.');
      }
      return;
    }
    if (file.size > 200_000) {
      showWarning('PDF/document is large. Upload to Google Drive/Docs and paste the link below instead.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReqAttachDataUrl(String(reader.result ?? ''));
      setReqAttachName(file.name);
      showSuccess(`Attached ${file.name}`);
    };
    reader.onerror = () => showError('Could not read file.');
    reader.readAsDataURL(file);
  };

  const handleCreateRequest = async (e: FormEvent) => {
    e.preventDefault();
    const amount = toWholeKes(reqAmount);
    if (!reqTitle.trim()) {
      showError('Enter a project title.');
      return;
    }
    if (amount <= 0) {
      showError('Enter a positive whole KES amount per learner.');
      return;
    }
    if (reqAttachLink.trim() && !isValidSafeAttachmentUrl(reqAttachLink.trim())) {
      showError('Attachment link must start with https:// or http://');
      return;
    }

    const gradeLabel = reqGrade || 'Grade 7';
    const gradeCount = activeLearners.filter((l) => gradesMatch(l.grade, gradeLabel)).length;
    const id = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const attachment: ProjectAttachment | null =
      reqAttachDataUrl || reqAttachLink.trim() || reqAttachNote.trim()
        ? {
            name: reqAttachName || 'Money request attachment',
            ...(reqAttachDataUrl ? { dataUrl: reqAttachDataUrl } : {}),
            ...(reqAttachLink.trim() ? { url: reqAttachLink.trim() } : {}),
            ...(reqAttachNote.trim() ? { note: reqAttachNote.trim() } : {}),
          }
        : null;

    const doc: ProjectMoneyRequestDoc = {
      id,
      schoolId: activeSchoolId || profile?.school_id || '',
      schoolName,
      title: reqTitle.trim(),
      grade: gradeLabel,
      learningArea: reqSubject.trim() || 'Class Project',
      amountPerLearnerKes: amount,
      targetLearners: gradeCount || undefined,
      dueDate: reqDueDate,
      description: reqDesc.trim(),
      paymentInstructions: reqPaySteps.trim() || defaultInstructions || 'Pay via school M-Pesa number provided below and enter the transaction ID to confirm.',
      paymentPhoneOrPaybill: reqPayNumber.trim() || undefined,
      attachment,
      status: 'pending',
      requestedById: profile?.id || '',
      requestedByName: profile?.name || profile?.username || 'Teacher',
      createdAt: new Date().toISOString(),
    };

    setSavingReq(true);
    try {
      await saveDoc(`project_requests/${id}`, doc as unknown as Record<string, unknown>);
      // Create notification doc for Head Teacher & DOS
      await saveDoc(`notices/proj_req_${id}`, {
        title: `Project Money Request Pending · ${doc.title}`,
        message: `${doc.requestedByName} requested ${formatKes(doc.amountPerLearnerKes)} per learner (${doc.grade}) for approval by Head Teacher / DOS.`,
        kind: 'project_request_pending',
        requestId: id,
        createdAt: doc.createdAt,
        createdBy: doc.requestedByName,
      });
      showSuccess('Project money request submitted as Pending. Head Teacher & DOS notified.');
      setReqTitle('');
      setReqDesc('');
      setReqAttachNote('');
      setReqAttachLink('');
      setReqAttachDataUrl('');
      setReqAttachName('');
      setCreateOpen(false);
    } catch (err) {
      showError(err);
    } finally {
      setSavingReq(false);
    }
  };

  const handleReviewDecision = async (
    req: ProjectMoneyRequestDoc,
    decision: 'approved' | 'declined',
    note = ''
  ) => {
    if (!isApprover) return;
    setReviewingId(req.id);
    try {
      const reviewerRole = isHead ? 'Head Teacher' : 'Director of Studies';
      const updated: ProjectMoneyRequestDoc = {
        ...req,
        status: decision,
        reviewedByName: profile?.name || profile?.username || reviewerRole,
        reviewedByRole: reviewerRole,
        reviewedAt: new Date().toISOString(),
        reviewNote: note.trim() || undefined,
      };
      await saveDoc(`project_requests/${req.id}`, updated as unknown as Record<string, unknown>);
      await saveDoc(`notices/proj_rev_${req.id}`, {
        title:
          decision === 'approved'
            ? `Greenlight! Project approved · ${req.title}`
            : `Project request declined · ${req.title}`,
        message:
          decision === 'approved'
            ? `${reviewerRole} approved your ${req.grade} project (${formatKes(req.amountPerLearnerKes)}). You can now send bulk SMS to parents.`
            : `${reviewerRole} declined "${req.title}".${note.trim() ? ` Reason: ${note.trim()}` : ''}`,
        kind: decision === 'approved' ? 'project_request_approved' : 'project_request_declined',
        targetUserId: req.requestedById,
        requestId: req.id,
        createdAt: new Date().toISOString(),
        createdBy: updated.reviewedByName,
      });
      showSuccess(
        decision === 'approved'
          ? `Approved "${req.title}". Teacher now has the greenlight to SMS parents.`
          : `Declined "${req.title}".`
      );
      setDeclineTarget(null);
      setDeclineNote('');
    } catch (err) {
      showError(err);
    } finally {
      setReviewingId(null);
    }
  };

  const openSmsModal = (req: ProjectMoneyRequestDoc) => {
    const payUrl = buildParentProjectPayUrl(origin, req.id);
    setSmsTarget(req);
    setSmsBody(
      buildProjectSmsMessage({
        schoolName,
        title: req.title,
        grade: req.grade,
        amountKes: req.amountPerLearnerKes,
        payUrl,
      })
    );
  };

  const handleSendBulkProjectSms = async () => {
    if (!smsTarget) return;
    const recipients = activeLearners
      .filter((l) => gradesMatch(l.grade, smsTarget.grade) && Boolean(l.parentPhone))
      .map((l) => ({ phone: l.parentPhone, name: l.name, group: 'parent' as const }));

    if (recipients.length === 0) {
      showWarning(`No parent phone numbers found for ${smsTarget.grade}. Share the payment link manually.`);
      return;
    }

    setSendingSms(true);
    try {
      const res = await sendBulkSms({
        audience: 'parents',
        gradeLabel: smsTarget.grade,
        recipients,
        message: smsBody.trim(),
        schoolId: activeSchoolId,
      });
      await saveDoc(`project_requests/${smsTarget.id}`, {
        smsSentAt: new Date().toISOString(),
        smsSentCount: (smsTarget.smsSentCount ?? 0) + res.sentCount,
      });
      showSuccess(`Bulk SMS sent to ${res.sentCount} parent contact${res.sentCount === 1 ? '' : 's'}.`);
      setSmsTarget(null);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'SMS could not be sent. Check your wallet balance.');
    } finally {
      setSendingSms(false);
    }
  };

  const handleConfirmPendingPayment = async (p: ProjectPaymentRecord) => {
    try {
      await saveDoc(`project_payments/${p.id}`, {
        status: 'confirmed',
        confirmedAt: new Date().toISOString(),
        recordedBy: profile?.name || profile?.username || 'Staff',
      });
      showSuccess(`Confirmed ${p.txnId} (${formatKes(p.amountKes)})`);
    } catch (err) {
      showError(err);
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    const chosenReq = requests.find((r) => r.id === payReqId);
    const code = normalizeTxnCode(payTxnId);
    const amt = toWholeKes(payAmount);
    if (!chosenReq) {
      showError('Select an approved project.');
      return;
    }
    if (!code) {
      showError('Enter the provider Transaction ID (e.g. UBX12345AB).');
      return;
    }
    if (amt <= 0) {
      showError('Enter a valid whole KES amount.');
      return;
    }
    if (payments.some((p) => normalizeTxnCode(p.txnId) === code && p.status === 'confirmed')) {
      showWarning(`Transaction ID ${code} is already confirmed in the ledger.`);
      return;
    }

    const id = `ppay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const record: ProjectPaymentRecord = {
      id,
      requestId: chosenReq.id,
      requestTitle: chosenReq.title,
      schoolId: activeSchoolId || profile?.school_id || '',
      learnerName: payLearnerName.trim() || 'Parent contribution',
      adm: payAdm.trim(),
      parentPhone: payPhone.trim(),
      amountKes: amt,
      txnId: code,
      channel: 'Manual M-Pesa',
      status: 'confirmed',
      recordedBy: profile?.name || profile?.username || 'Staff',
      createdAt: new Date().toISOString(),
      confirmedAt: new Date().toISOString(),
    };

    setSavingPay(true);
    try {
      await saveDoc(`project_payments/${id}`, record as unknown as Record<string, unknown>);
      showSuccess(`Recorded & confirmed ${code} (${formatKes(amt)}).`);
      setRecordPayOpen(false);
      setPayTxnId('');
      setPayLearnerName('');
      setPayAdm('');
      setPayPhone('');
    } catch (err) {
      showError(err);
    } finally {
      setSavingPay(false);
    }
  };

  const handleRecordWithdrawal = async (e: FormEvent) => {
    e.preventDefault();
    if (!canWithdraw) return;
    const check = validateWithdrawalAmount(wdAmount, balance.availableBalanceKes);
    if (!check.ok) {
      showError(check.error);
      return;
    }
    if (!wdAccountNumber.trim() || !wdAccountName.trim()) {
      showError('Enter both recipient name and mobile/account number.');
      return;
    }
    if (!wdPurpose.trim()) {
      showError('Enter the purpose of this withdrawal.');
      return;
    }

    const id = `wd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const doc: TempFeeWithdrawalDoc = {
      id,
      schoolId: activeSchoolId || profile?.school_id || '',
      walletId: collectionWalletId,
      amountKes: check.amountKes,
      channel: wdChannel,
      accountName: wdAccountName.trim(),
      accountNumber: wdAccountNumber.trim(),
      purpose: wdPurpose.trim(),
      reference: wdRef.trim() || `WD-${Date.now().toString().slice(-6)}`,
      withdrawnByName: profile?.name || profile?.username || 'Head Teacher',
      createdAt: new Date().toISOString(),
    };

    setSavingWd(true);
    try {
      await saveDoc(`temp_fee_withdrawals/${id}`, doc as unknown as Record<string, unknown>);
      showSuccess(`Withdrawal recorded: ${formatKes(doc.amountKes)} to ${doc.accountNumber}.`);
      setWdOpen(false);
      setWdAmount('');
      setWdAccountName('');
      setWdAccountNumber('');
      setWdPurpose('');
      setWdRef('');
    } catch (err) {
      showError(err);
    } finally {
      setSavingWd(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showSuccess(`${label} copied`);
    } catch {
      showError('Copy not supported here.');
    }
  };

  return (
    <div className="space-y-4 pb-16">
      {/* Temporary Collection Wallet Overview */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
              Supplementary Small-Amount Collection (Not Main Fees)
            </p>
            <h2 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Project Contributions &amp; Withdrawals
            </h2>
            <button
              type="button"
              onClick={() => void handleCopyCollectionId()}
              className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[var(--mh-primary)] hover:underline"
            >
              <span>Collection Wallet ID: {collectionWalletId}</span>
              {copiedId ? <Check className="h-3.5 w-3.5 text-[var(--mh-ee)]" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadLedger}
              className="btn-tonal !min-h-[40px] !px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ledger CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary !min-h-[40px] !px-3.5 text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New project request</span>
            </button>
          </div>
        </div>
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          For small class activities (e.g. KES 20 for a science or art project). Teachers attach a money request for Head Teacher / DOS approval before sending parent payment links by SMS.
        </p>
      </GlassCard>

      <StatGrid>
        <StatTile icon={Wallet} label="Available" value={formatKes(balance.availableBalanceKes)} />
        <StatTile icon={CheckCircle2} label="Collected" value={formatKes(balance.collectedKes)} />
        <StatTile icon={ArrowDownToLine} label="Withdrawn" value={formatKes(balance.withdrawnKes)} />
        <StatTile icon={Clock} label="Pending approvals" value={String(pendingApprovals.length)} />
      </StatGrid>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['requests', `Requests (${myRequests.length})`],
            ...(isApprover ? [['approvals', `Approvals (${pendingApprovals.length})`] as const] : []),
            ['verify', 'Confirm Txn ID'],
            ...(canWithdraw ? [['withdrawals', 'Withdrawals'] as const] : []),
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
              activeTab === id
                ? 'bg-[#0d1b5e] text-white'
                : 'bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-[var(--mh-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: Requests */}
      {activeTab === 'requests' && (
        <div className="space-y-3">
          {myRequests.length === 0 ? (
            <GlassCard padding="md" className="text-center space-y-2 py-8">
              <FileText className="h-8 w-8 mx-auto text-[var(--mh-muted)]" aria-hidden="true" />
              <p className="text-sm font-bold">No project money requests yet</p>
              <p className="text-xs text-[var(--mh-muted)]">
                Create a request with an attachment to submit to your Head Teacher and DOS for approval.
              </p>
            </GlassCard>
          ) : (
            myRequests.map((req) => {
              const totals = computeProjectTotals(req, payments);
              const payUrl = buildParentProjectPayUrl(origin, req.id);
              const statusText =
                req.status === 'approved'
                  ? 'Approved · Ready to send SMS'
                  : req.status === 'declined'
                    ? 'Declined'
                    : 'Pending Head / DOS approval';
              const statusColor =
                req.status === 'approved'
                  ? 'text-[var(--mh-ee)]'
                  : req.status === 'declined'
                    ? 'text-[var(--mh-be)]'
                    : 'text-[var(--mh-ae)]';

              return (
                <GlassCard key={req.id} padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`text-xs font-extrabold ${statusColor}`}>{statusText}</p>
                      <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {req.title}
                      </h3>
                      <p className="text-xs font-semibold text-[var(--mh-muted)]">
                        {req.grade} · {req.learningArea} · {formatKes(req.amountPerLearnerKes)} per learner
                        {req.dueDate ? ` · Due ${req.dueDate}` : ''}
                      </p>
                    </div>
                    <div className="text-right text-xs tabular-nums">
                      <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {formatKes(totals.confirmedTotalKes)}
                      </p>
                      <p className="text-[var(--mh-muted)]">
                        {totals.confirmedCount} paid{totals.pendingCount ? ` · ${totals.pendingCount} pending check` : ''}
                      </p>
                    </div>
                  </div>

                  {req.description && (
                    <p className="text-xs text-[var(--mh-text)] leading-relaxed">{req.description}</p>
                  )}

                  {req.attachment && (
                    <div className="rounded-xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold min-w-0 truncate">
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--mh-primary)]" />
                        <span className="truncate">{req.attachment.name}</span>
                        {req.attachment.note ? ` — ${req.attachment.note}` : ''}
                      </span>
                      {(req.attachment.url || req.attachment.dataUrl) && (
                        <a
                          href={req.attachment.url || req.attachment.dataUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold text-[var(--mh-primary)] inline-flex items-center gap-1 hover:underline"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {req.status === 'declined' && req.reviewNote && (
                    <p className="text-xs font-semibold text-[var(--mh-be)]">
                      Reason: {req.reviewNote}
                    </p>
                  )}

                  {req.status === 'approved' && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--mh-line)]">
                      <button
                        type="button"
                        onClick={() => openSmsModal(req)}
                        className="btn-primary !min-h-[38px] !px-3.5 text-xs"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Send bulk SMS to parents</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText(payUrl, 'Parent payment link')}
                        className="btn-tonal !min-h-[38px] !px-3 text-xs"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy pay link</span>
                      </button>
                      <a
                        href={payUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Preview link</span>
                      </a>
                      {req.smsSentCount ? (
                        <span className="text-[11px] font-semibold text-[var(--mh-muted)] ml-auto">
                          {req.smsSentCount} SMS sent
                        </span>
                      ) : null}
                    </div>
                  )}
                </GlassCard>
              );
            })
          )}
        </div>
      )}

      {/* TAB: Approvals (Head Teacher & DOS) */}
      {activeTab === 'approvals' && isApprover && (
        <div className="space-y-3">
          {pendingApprovals.length === 0 ? (
            <GlassCard padding="md" className="text-center py-8 space-y-2">
              <ShieldCheck className="h-8 w-8 mx-auto text-[var(--mh-ee)]" aria-hidden="true" />
              <p className="text-sm font-bold">All caught up — no pending money requests.</p>
            </GlassCard>
          ) : (
            pendingApprovals.map((req) => (
              <GlassCard key={req.id} padding="md" className="space-y-3">
                <div>
                  <p className="text-xs font-bold text-[var(--mh-ae)]">
                    Pending approval · Requested by {req.requestedByName}
                  </p>
                  <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {req.title}
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    {req.grade} · {req.learningArea} · {formatKes(req.amountPerLearnerKes)} per learner
                    {req.targetLearners ? ` · ~${req.targetLearners} learners (${formatKes(req.amountPerLearnerKes * req.targetLearners)})` : ''}
                  </p>
                </div>
                {req.description && <p className="text-xs">{req.description}</p>}
                {req.attachment && (
                  <div className="rounded-xl border border-[var(--mh-line)] p-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                      <Paperclip className="h-3.5 w-3.5 text-[var(--mh-primary)] shrink-0" />
                      {req.attachment.name} {req.attachment.note ? `— ${req.attachment.note}` : ''}
                    </span>
                    {(req.attachment.url || req.attachment.dataUrl) && (
                      <a
                        href={req.attachment.url || req.attachment.dataUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-[var(--mh-primary)] hover:underline shrink-0"
                      >
                        View attachment
                      </a>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--mh-line)]">
                  <button
                    type="button"
                    disabled={reviewingId === req.id}
                    onClick={() => void handleReviewDecision(req, 'approved')}
                    className="btn-primary !min-h-[40px] !px-4 text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Approve &amp; give greenlight</span>
                  </button>
                  <button
                    type="button"
                    disabled={reviewingId === req.id}
                    onClick={() => {
                      setDeclineTarget(req);
                      setDeclineNote('');
                    }}
                    className="btn-tonal !min-h-[40px] !px-4 text-xs text-[var(--mh-be)]"
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Decline</span>
                  </button>
                </div>
              </GlassCard>
            ))
          )}
        </div>
      )}

      {/* TAB: Confirm payment by Transaction ID */}
      {activeTab === 'verify' && (
        <div className="space-y-4">
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold">Search &amp; confirm provider Transaction ID</h3>
              <button
                type="button"
                onClick={() => {
                  const firstApproved = requests.find((r) => r.status === 'approved');
                  setPayReqId(firstApproved?.id || '');
                  setPayAmount(String(firstApproved?.amountPerLearnerKes || 20));
                  setRecordPayOpen(true);
                }}
                className="btn-tonal !min-h-[36px] !px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Log payment code</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[var(--mh-muted)] shrink-0" />
              <input
                type="text"
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                placeholder="Enter M-Pesa / provider code (e.g. UBX12345AB)"
                className="mh-input flex-1 text-xs font-mono uppercase"
              />
            </div>

            {txnSearch.trim() && (
              <div className="space-y-2 pt-1">
                {txnSearchResults.length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    No payment matching <strong>{normalizeTxnCode(txnSearch)}</strong> found yet.
                  </p>
                ) : (
                  txnSearchResults.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-[var(--mh-line)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-mono font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {p.txnId} · {formatKes(p.amountKes)}
                        </p>
                        <p className="text-[var(--mh-muted)]">
                          {p.learnerName} {p.adm ? `(${p.adm})` : ''} · {p.requestTitle} · {p.parentPhone}
                        </p>
                      </div>
                      {p.status === 'confirmed' ? (
                        <span className="font-extrabold text-[var(--mh-ee)] inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleConfirmPendingPayment(p)}
                          className="btn-primary !min-h-[34px] !px-3 text-xs"
                        >
                          Confirm payment
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </GlassCard>

          <GlassCard padding="md" className="space-y-2">
            <h3 className="text-sm font-extrabold">Recent submissions ({payments.length})</h3>
            {payments.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No project payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {payments.slice(0, 20).map((p) => (
                  <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold">
                        {p.txnId} · {p.learnerName}
                      </p>
                      <p className="text-[var(--mh-muted)]">
                        {p.requestTitle} · {p.channel} · {p.createdAt.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold tabular-nums">{formatKes(p.amountKes)}</span>
                      {p.status === 'confirmed' ? (
                        <span className="font-bold text-[var(--mh-ee)]">Confirmed</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleConfirmPendingPayment(p)}
                          className="btn-primary !min-h-[32px] !px-2.5 text-[11px]"
                        >
                          Verify
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* TAB: Withdrawals */}
      {activeTab === 'withdrawals' && canWithdraw && (
        <div className="space-y-3">
          <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[var(--mh-muted)]">
                Temporary Collection Wallet · <span className="font-mono">{collectionWalletId}</span>
              </p>
              <p className="text-xl font-extrabold tabular-nums">
                {formatKes(balance.availableBalanceKes)} available
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWdOpen(true)}
              className="btn-primary !min-h-[40px] !px-4 text-xs"
            >
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              <span>Withdraw to account / mobile</span>
            </button>
          </GlassCard>

          <GlassCard padding="md" className="space-y-2">
            <h3 className="text-sm font-extrabold">Withdrawal history ({withdrawals.length})</h3>
            {withdrawals.length === 0 ? (
              <p className="text-xs text-[var(--mh-muted)]">No withdrawals recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--mh-line)] text-xs">
                {withdrawals.map((w) => (
                  <div key={w.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold">
                        {w.channel} · {w.accountNumber} ({w.accountName})
                      </p>
                      <p className="text-[var(--mh-muted)]">
                        {w.purpose} · Ref: {w.reference} · {w.createdAt.slice(0, 10)} · By {w.withdrawnByName}
                      </p>
                    </div>
                    <span className="font-extrabold text-[var(--mh-be)] tabular-nums">
                      -{formatKes(w.amountKes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* Sheet: Create Project Money Request */}
      <Sheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New project money request"
        subtitle="Submitted as Pending for Head Teacher & DOS approval"
      >
        <form onSubmit={handleCreateRequest} className="space-y-3">
          <div>
            <label className="mh-label block mb-1">Project title</label>
            <input
              required
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder="e.g. Science Seed Germination Materials"
              className="mh-input w-full text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">Grade / Class</label>
              <select value={reqGrade} onChange={(e) => setReqGrade(e.target.value)} className="mh-input w-full text-xs">
                {(allGrades.length > 0 ? allGrades : ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9']).map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mh-label block mb-1">Amount per learner (KES)</label>
              <input
                type="number"
                min={1}
                step={1}
                required
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                className="mh-input w-full text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">Learning area</label>
              <input
                value={reqSubject}
                onChange={(e) => setReqSubject(e.target.value)}
                placeholder="e.g. Integrated Science"
                className="mh-input w-full text-xs"
              />
            </div>
            <div>
              <label className="mh-label block mb-1">Due date</label>
              <input
                type="date"
                value={reqDueDate}
                onChange={(e) => setReqDueDate(e.target.value)}
                className="mh-input w-full text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mh-label block mb-1">Description / items needed</label>
            <textarea
              rows={2}
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder="Explain what the small contribution covers..."
              className="mh-input w-full text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">M-Pesa number / Paybill / Till</label>
              <input
                value={reqPayNumber}
                onChange={(e) => setReqPayNumber(e.target.value)}
                placeholder="e.g. 0712345678 or Paybill 123456"
                className="mh-input w-full text-xs"
              />
            </div>
            <div>
              <label className="mh-label block mb-1">Attachment note</label>
              <input
                value={reqAttachNote}
                onChange={(e) => setReqAttachNote(e.target.value)}
                placeholder="e.g. Budget quotation sheet"
                className="mh-input w-full text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mh-label block mb-1">Payment steps shown to parents</label>
            <textarea
              rows={2}
              value={reqPaySteps}
              onChange={(e) => setReqPaySteps(e.target.value)}
              placeholder="Go to M-Pesa -> Send Money / Paybill..."
              className="mh-input w-full text-xs"
            />
          </div>
          <div className="space-y-2 rounded-xl border border-dashed border-[var(--mh-line)] p-3">
            <p className="text-xs font-bold">Money request attachment (file or link)</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-tonal !min-h-[36px] !px-3 text-xs cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" />
                Upload photo / PDF
                <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void handleAttachmentFile(e)} />
              </label>
              {reqAttachName && <span className="text-xs font-semibold text-[var(--mh-ee)]">{reqAttachName}</span>}
            </div>
            <input
              type="url"
              value={reqAttachLink}
              onChange={(e) => setReqAttachLink(e.target.value)}
              placeholder="Or paste https:// document link..."
              className="mh-input w-full text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-tonal !min-h-[42px] !px-4 text-xs">Cancel</button>
            <SaveButton type="submit" saving={savingReq} idleLabel="Submit for approval" savingLabel="Submitting..." />
          </div>
        </form>
      </Sheet>

      {/* Sheet: Decline reason */}
      <Sheet
        open={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        title="Decline project request"
        subtitle={declineTarget?.title}
      >
        <div className="space-y-3">
          <label className="mh-label block">Reason (optional)</label>
          <textarea
            rows={3}
            value={declineNote}
            onChange={(e) => setDeclineNote(e.target.value)}
            placeholder="Share why this request was declined..."
            className="mh-input w-full text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeclineTarget(null)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <button
              type="button"
              onClick={() => declineTarget && void handleReviewDecision(declineTarget, 'declined', declineNote)}
              className="btn-primary !bg-rose-600 !min-h-[40px] !px-4 text-xs"
            >
              Confirm decline
            </button>
          </div>
        </div>
      </Sheet>

      {/* Sheet: Send Bulk SMS */}
      <Sheet
        open={Boolean(smsTarget)}
        onClose={() => setSmsTarget(null)}
        title="Send bulk SMS to parents"
        subtitle={smsTarget ? `${smsTarget.grade} · ${smsTarget.title}` : ''}
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--mh-muted)] flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            <span>Parents receive the link below with payment steps, STK push option, and transaction ID confirmation.</span>
          </p>
          <textarea
            rows={4}
            value={smsBody}
            onChange={(e) => setSmsBody(e.target.value)}
            className="mh-input w-full text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSmsTarget(null)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <SaveButton
              saving={sendingSms}
              onClick={() => void handleSendBulkProjectSms()}
              idleLabel="Send bulk SMS"
              savingLabel="Sending..."
              icon={<Send className="h-3.5 w-3.5" />}
            />
          </div>
        </div>
      </Sheet>

      {/* Sheet: Record payment by Transaction ID */}
      <Sheet
        open={recordPayOpen}
        onClose={() => setRecordPayOpen(false)}
        title="Log & confirm payment"
        subtitle={`Collection Wallet ID: ${collectionWalletId}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div>
            <label className="mh-label block mb-1">Approved project</label>
            <select
              required
              value={payReqId}
              onChange={(e) => {
                setPayReqId(e.target.value);
                const r = requests.find((x) => x.id === e.target.value);
                if (r) setPayAmount(String(r.amountPerLearnerKes));
              }}
              className="mh-input w-full text-xs"
            >
              <option value="">Select project...</option>
              {requests.filter((r) => r.status === 'approved').map((r) => (
                <option key={r.id} value={r.id}>{r.title} ({r.grade} · {formatKes(r.amountPerLearnerKes)})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">Transaction ID</label>
              <input required value={payTxnId} onChange={(e) => setPayTxnId(e.target.value.toUpperCase())} placeholder="UBX12345AB" className="mh-input w-full text-xs font-mono uppercase" />
            </div>
            <div>
              <label className="mh-label block mb-1">Amount (KES)</label>
              <input required type="number" min={1} step={1} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="mh-input w-full text-xs tabular-nums" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">Learner name</label>
              <input value={payLearnerName} onChange={(e) => setPayLearnerName(e.target.value)} placeholder="e.g. Amani Otieno" className="mh-input w-full text-xs" />
            </div>
            <div>
              <label className="mh-label block mb-1">Admission No</label>
              <input value={payAdm} onChange={(e) => setPayAdm(e.target.value)} placeholder="Optional" className="mh-input w-full text-xs" />
            </div>
          </div>
          <div>
            <label className="mh-label block mb-1">Parent phone</label>
            <input value={payPhone} onChange={(e) => setPayPhone(e.target.value)} placeholder="0712345678" className="mh-input w-full text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRecordPayOpen(false)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <SaveButton type="submit" saving={savingPay} idleLabel="Save & confirm" savingLabel="Saving..." />
          </div>
        </form>
      </Sheet>

      {/* Sheet: Withdraw to account of choice */}
      <Sheet
        open={wdOpen}
        onClose={() => setWdOpen(false)}
        title="Withdraw collected funds"
        subtitle={`Available: ${formatKes(balance.availableBalanceKes)} · Wallet ${collectionWalletId}`}
      >
        <form onSubmit={handleRecordWithdrawal} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mh-label block mb-1">Channel</label>
              <select value={wdChannel} onChange={(e) => setWdChannel(e.target.value as WithdrawalChannel)} className="mh-input w-full text-xs">
                {WITHDRAWAL_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mh-label block mb-1">Amount (KES)</label>
              <input required type="number" min={1} max={Math.max(1, balance.availableBalanceKes)} step={1} value={wdAmount} onChange={(e) => setWdAmount(e.target.value)} className="mh-input w-full text-xs tabular-nums" />
            </div>
          </div>
          <div>
            <label className="mh-label block mb-1">Recipient / Account name</label>
            <input required value={wdAccountName} onChange={(e) => setWdAccountName(e.target.value)} placeholder="e.g. Mr. Kamau / School Account" className="mh-input w-full text-xs" />
          </div>
          <div>
            <label className="mh-label block mb-1">Mobile number / Till / Paybill / Bank account</label>
            <input required value={wdAccountNumber} onChange={(e) => setWdAccountNumber(e.target.value)} placeholder="e.g. 0712345678" className="mh-input w-full text-xs font-mono" />
          </div>
          <div>
            <label className="mh-label block mb-1">Purpose</label>
            <input required value={wdPurpose} onChange={(e) => setWdPurpose(e.target.value)} placeholder="e.g. Grade 7 science project supplies" className="mh-input w-full text-xs" />
          </div>
          <div>
            <label className="mh-label block mb-1">Transfer reference (optional)</label>
            <input value={wdRef} onChange={(e) => setWdRef(e.target.value)} placeholder="M-Pesa / Bank ref" className="mh-input w-full text-xs font-mono" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setWdOpen(false)} className="btn-tonal !min-h-[40px] !px-4 text-xs">Cancel</button>
            <SaveButton type="submit" saving={savingWd} idleLabel="Record withdrawal" savingLabel="Recording..." />
          </div>
        </form>
      </Sheet>
    </div>
  );
}
