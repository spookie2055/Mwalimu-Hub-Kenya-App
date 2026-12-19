import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Copy, Search, Smartphone } from 'lucide-react';
import { useParams } from 'react-router';
import { GlassCard, SaveButton } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { formatKes } from '../lib/fees';
import {
  getTempCollectionWalletId,
  normalizeTxnCode,
  type ProjectMoneyRequestDoc,
  type ProjectPaymentRecord,
} from '../lib/projectFees';
import { supabase } from '../lib/supabase';
import { invokeWalletTopup, normalizeWalletPhone } from '../lib/walletBackend';

export function ParentProjectPayScreen() {
  const { requestId = '' } = useParams();
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [request, setRequest] = useState<ProjectMoneyRequestDoc | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Payment mode tabs
  const [payTab, setPayTab] = useState<'steps' | 'stk'>('steps');
  const [stkPhone, setStkPhone] = useState('');
  const [stkBusy, setStkBusy] = useState(false);
  const [stkNotice, setStkNotice] = useState<string | null>(null);

  // Confirm by Transaction ID
  const [txnCode, setTxnCode] = useState('');
  const [learnerName, setLearnerName] = useState('');
  const [adm, setAdm] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [checking, setChecking] = useState(false);
  const [foundPayment, setFoundPayment] = useState<ProjectPaymentRecord | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!requestId) {
        setErrorMsg('No project payment link ID provided.');
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('docs')
          .select('school, path, body')
          .eq('path', `project_requests/${requestId}`)
          .maybeSingle();

        if (!active) return;
        if (error || !data?.body) {
          setErrorMsg('This project payment link could not be loaded. It may require signing in or was removed by the school.');
          setRequest(null);
        } else {
          setRequest(data.body as unknown as ProjectMoneyRequestDoc);
          setErrorMsg(null);
        }
      } catch {
        if (active) setErrorMsg('Could not reach the school server. Please check your internet connection.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [requestId]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showSuccess(`${label} copied`);
    } catch {
      showError('Copy not supported on this device.');
    }
  };

  const handleStkPush = async (e: FormEvent) => {
    e.preventDefault();
    if (!request) return;
    setStkNotice(null);
    const check = normalizeWalletPhone(stkPhone);
    if (!check.ok) {
      showError(check.message);
      return;
    }
    setStkBusy(true);
    try {
      const res = await invokeWalletTopup({
        amount: request.amountPerLearnerKes,
        phone: check.phone,
        school: request.schoolId || undefined,
      });
      if (res.ok) {
        setStkNotice('STK Push sent! Enter your M-Pesa PIN on your phone, then confirm your Transaction ID below.');
        showSuccess('STK Push sent to your phone.');
      } else {
        setStkNotice(
          res.message || 'Direct STK Push is not active for this public link yet. Please follow the manual payment steps and enter your Transaction ID below.'
        );
      }
    } catch {
      setStkNotice('Direct STK Push is unavailable right now. Please use the manual payment steps above.');
    } finally {
      setStkBusy(false);
    }
  };

  const handleSearchOrSubmitTxn = async (e: FormEvent) => {
    e.preventDefault();
    if (!request) return;
    const code = normalizeTxnCode(txnCode);
    if (!code || code.length < 6) {
      showError('Enter the full Transaction ID sent by your provider (e.g. UBX12345AB).');
      return;
    }
    setChecking(true);
    setFoundPayment(null);
    setSubmittedNotice(null);
    try {
      const { data: rows } = await supabase
        .from('docs')
        .select('path, body')
        .eq('school', request.schoolId)
        .eq('coll', 'project_payments');

      const all = (rows ?? []).map((r) => r.body as unknown as ProjectPaymentRecord);
      const existing = all.find((p) => normalizeTxnCode(p.txnId) === code);
      if (existing) {
        setFoundPayment(existing);
        return;
      }

      // Not yet in ledger — record as pending verification for teacher / head teacher
      if (!learnerName.trim()) {
        setSubmittedNotice(
          `Transaction ${code} is not confirmed yet. Enter your child's name below and tap again to submit it for school verification.`
        );
        return;
      }

      const id = `ppay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const record: ProjectPaymentRecord = {
        id,
        requestId: request.id,
        requestTitle: request.title,
        schoolId: request.schoolId,
        learnerName: learnerName.trim(),
        adm: adm.trim(),
        parentPhone: parentPhone.trim(),
        amountKes: request.amountPerLearnerKes,
        txnId: code,
        channel: 'Manual M-Pesa',
        status: 'pending_verification',
        recordedBy: 'Parent self-submission',
        createdAt: new Date().toISOString(),
      };
      const { error } = await supabase.from('docs').upsert(
        {
          school: request.schoolId,
          path: `project_payments/${id}`,
          coll: 'project_payments',
          body: record as unknown as Record<string, unknown>,
        },
        { onConflict: 'school,path' }
      );
      if (error) {
        setSubmittedNotice(
          `Could not save automatically (${error.message}). Please share Transaction ID ${code} directly with the class teacher to confirm.`
        );
      } else {
        setFoundPayment(record);
        showSuccess(`Submitted ${code} for confirmation.`);
      }
    } finally {
      setChecking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4 bg-[var(--mh-bg)]">
        <p className="text-sm font-semibold text-[var(--mh-muted)]">Loading payment details...</p>
      </div>
    );
  }

  if (errorMsg || !request) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4 bg-[var(--mh-bg)]">
        <GlassCard padding="lg" className="max-w-md w-full text-center space-y-3">
          <h1 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Payment link unavailable
          </h1>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">{errorMsg}</p>
        </GlassCard>
      </div>
    );
  }

  const walletId = getTempCollectionWalletId(request.schoolId);

  return (
    <div className="min-h-dvh bg-[var(--mh-bg)] px-4 py-6">
      <main className="max-w-md mx-auto space-y-4">
        <GlassCard padding="md" className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--mh-muted)]">
            {request.schoolName} · Small-Amount Project Contribution
          </p>
          <h1 className="text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {request.title}
          </h1>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            {request.grade} · {request.learningArea}
            {request.dueDate ? ` · Due ${request.dueDate}` : ''}
          </p>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--mh-line)]">
            <span className="text-xs font-semibold text-[var(--mh-muted)]">Amount due</span>
            <span className="text-xl font-extrabold text-[var(--mh-primary)] tabular-nums">
              {formatKes(request.amountPerLearnerKes)}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[var(--mh-muted)]">
            Collection ID: {walletId}
          </p>
        </GlassCard>

        <GlassCard padding="md" className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--mh-bg)] p-1">
            <button
              type="button"
              onClick={() => setPayTab('steps')}
              className={`min-h-[38px] rounded-lg text-xs font-bold ${payTab === 'steps' ? 'bg-[#0d1b5e] text-white' : 'text-[var(--mh-muted)]'}`}
            >
              Payment steps
            </button>
            <button
              type="button"
              onClick={() => setPayTab('stk')}
              className={`min-h-[38px] rounded-lg text-xs font-bold ${payTab === 'stk' ? 'bg-[#0d1b5e] text-white' : 'text-[var(--mh-muted)]'}`}
            >
              M-Pesa STK Push
            </button>
          </div>

          {payTab === 'steps' ? (
            <div className="space-y-2.5 text-xs">
              <p className="font-semibold leading-relaxed">{request.paymentInstructions}</p>
              {request.paymentPhoneOrPaybill && (
                <div className="flex items-center justify-between rounded-xl border border-[var(--mh-line)] px-3 py-2">
                  <span className="font-mono font-extrabold text-sm">{request.paymentPhoneOrPaybill}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(request.paymentPhoneOrPaybill || '', 'Payment number')}
                    className="text-[var(--mh-primary)] font-bold inline-flex items-center gap-1"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                </div>
              )}
              <p className="text-[11px] text-[var(--mh-muted)]">
                After paying {formatKes(request.amountPerLearnerKes)}, enter your SMS Transaction ID below to confirm.
              </p>
            </div>
          ) : (
            <form onSubmit={handleStkPush} className="space-y-3">
              <div>
                <label className="mh-label block mb-1">M-Pesa phone number</label>
                <input
                  required
                  type="tel"
                  value={stkPhone}
                  onChange={(e) => setStkPhone(e.target.value)}
                  placeholder="0712345678"
                  className="mh-input w-full text-sm"
                />
              </div>
              <SaveButton
                type="submit"
                saving={stkBusy}
                idleLabel={`Pay ${formatKes(request.amountPerLearnerKes)} via STK Push`}
                savingLabel="Sending prompt..."
                icon={<Smartphone className="h-4 w-4" />}
                className="w-full"
              />
              {stkNotice && (
                <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">{stkNotice}</p>
              )}
            </form>
          )}
        </GlassCard>

        {/* Confirm payment by searching Transaction ID */}
        <GlassCard padding="md" className="space-y-3">
          <h2 className="text-sm font-extrabold">Confirm payment by Transaction ID</h2>
          <form onSubmit={handleSearchOrSubmitTxn} className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[var(--mh-muted)] shrink-0" />
              <input
                required
                value={txnCode}
                onChange={(e) => setTxnCode(e.target.value.toUpperCase())}
                placeholder="e.g. UBX12345AB"
                className="mh-input flex-1 text-xs font-mono uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={learnerName}
                onChange={(e) => setLearnerName(e.target.value)}
                placeholder="Learner name"
                className="mh-input text-xs"
              />
              <input
                value={adm}
                onChange={(e) => setAdm(e.target.value)}
                placeholder="Adm No (optional)"
                className="mh-input text-xs"
              />
            </div>
            <input
              value={parentPhone}
              onChange={(e) => setParentPhone(e.target.value)}
              placeholder="Your phone number (optional)"
              className="mh-input w-full text-xs"
            />
            <SaveButton
              type="submit"
              saving={checking}
              idleLabel="Check / confirm Transaction ID"
              savingLabel="Checking..."
              className="w-full"
            />
          </form>

          {foundPayment && (
            <div className="rounded-xl border border-[var(--mh-line)] p-3 text-xs space-y-1">
              {foundPayment.status === 'confirmed' ? (
                <p className="font-extrabold text-[var(--mh-ee)] inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" /> Verified &amp; Confirmed
                </p>
              ) : (
                <p className="font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4" /> Submitted — pending school confirmation
                </p>
              )}
              <p className="font-mono font-bold">{foundPayment.txnId} · {formatKes(foundPayment.amountKes)}</p>
              <p className="text-[var(--mh-muted)]">{foundPayment.learnerName}</p>
            </div>
          )}

          {submittedNotice && (
            <p className="text-xs font-semibold text-[var(--mh-ae)]">{submittedNotice}</p>
          )}
        </GlassCard>
      </main>
    </div>
  );
}
