import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router';
import { ConfirmSheet, Pill, Sheet } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  buildParentPortalPath,
  buildParentPortalShareText,
  buildParentPortalUrl,
  syncExamToParentPortal,
} from '../../lib/portalSync';
import { getDocIdFromPath, isLearnerArchived } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

interface ShareParentPortalSheetProps {
  open: boolean;
  onClose: () => void;
  examDoc: DocRecord<Record<string, unknown>> | null;
  schoolDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  levelsOnlyOverride?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ShareParentPortalSheet({
  open,
  onClose,
  examDoc,
  schoolDocs,
  learnerDocs,
  markDocs,
  levelsOnlyOverride,
}: ShareParentPortalSheetProps) {
  const { activeSchool, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();

  const [syncing, setSyncing] = useState(false);
  const [syncedCount, setSyncedCount] = useState<number | null>(null);
  const [syncedSlug, setSyncedSlug] = useState<string>('');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'url' | 'labeled' | false>(false);
  const [confirmEmailOpen, setConfirmEmailOpen] = useState(false);
  const [emailBackendNotice, setEmailBackendNotice] = useState(false);

  const examId = examDoc ? String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path)) : '';
  const examTitle = examDoc ? String(examDoc.body?.title ?? examDoc.body?.name ?? examId) : '';
  const isExamPublished = Boolean(examDoc?.body?.closed === true);

  const parentEmailSummary = useMemo(() => {
    const examGrades = Array.isArray(examDoc?.body?.grades)
      ? new Set((examDoc?.body?.grades as unknown[]).map((g) => String(g).trim().toLowerCase()))
      : null;

    const uniqueEmails = new Set<string>();
    let activeLearners = 0;

    for (const doc of learnerDocs) {
      if (isLearnerArchived(doc.body)) continue;
      const grade = String(doc.body?.grade ?? '').trim().toLowerCase();
      if (examGrades && examGrades.size > 0 && grade && !examGrades.has(grade)) continue;
      activeLearners += 1;

      const body = doc.body ?? {};
      const candidate = String(
        body.parentEmail ??
          body.parent_email ??
          body.guardianEmail ??
          body.guardian_email ??
          body.email ??
          ''
      )
        .trim()
        .toLowerCase();

      if (EMAIL_RE.test(candidate)) {
        uniqueEmails.add(candidate);
      }
    }

    return {
      activeLearners,
      recipientCount: uniqueEmails.size,
    };
  }, [examDoc, learnerDocs]);

  const runSync = useCallback(async () => {
    if (!examDoc || !activeSchoolId) return;
    setSyncing(true);
    setSyncError(null);
    try {
      const res = await syncExamToParentPortal({
        schoolId: activeSchoolId,
        activeSchool,
        schoolDocs,
        examDoc,
        learnerDocs,
        markDocs,
        levelsOnlyOverride,
      });
      if (!res.ok) {
        const msg = res.error || 'Could not sync results to the parent portal.';
        setSyncError(msg);
        showError(msg);
        return;
      }
      setSyncError(null);
      setSyncedCount(res.count);
      if (res.slug) setSyncedSlug(res.slug);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sync results to the parent portal.';
      setSyncError(msg);
      showError(msg);
    } finally {
      setSyncing(false);
    }
  }, [
    examDoc,
    activeSchoolId,
    activeSchool,
    schoolDocs,
    learnerDocs,
    markDocs,
    levelsOnlyOverride,
    showError,
  ]);

  useEffect(() => {
    if (open && examDoc) {
      setSyncedCount(null);
      setSyncedSlug('');
      setSyncError(null);
      setCopied(false);
      setConfirmEmailOpen(false);
      setEmailBackendNotice(false);
      void runSync();
    }
  }, [open, examDoc, runSync]);

  const portalUrl = useMemo(
    () => buildParentPortalUrl(activeSchoolId, examId, examTitle, syncedSlug || undefined),
    [activeSchoolId, examId, examTitle, syncedSlug]
  );
  const portalPath = useMemo(
    () => buildParentPortalPath(activeSchoolId, examId, examTitle, syncedSlug || undefined),
    [activeSchoolId, examId, examTitle, syncedSlug]
  );

  const shareText = useMemo(
    () => buildParentPortalShareText(examTitle, portalUrl),
    [examTitle, portalUrl]
  );

  const smsPrefillText = useMemo(() => {
    return `Dear Parent, ${examTitle || 'Exam'} — Mwalimu Hub Results View Link: ${portalUrl} (Enter your child's Admission No. to view & download their PDF report card.)`;
  }, [examTitle, portalUrl]);

  const handleCopy = async (mode: 'url' | 'labeled') => {
    try {
      await navigator.clipboard.writeText(mode === 'labeled' ? shareText : portalUrl);
      setCopied(mode);
      showSuccess(
        mode === 'labeled'
          ? 'Labeled results link copied for parents.'
          : 'Results view link copied.'
      );
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      showError('Copy failed. Select and copy the link manually.');
    }
  };

  const handleConfirmEmailCheck = () => {
    setConfirmEmailOpen(false);
    setEmailBackendNotice(true);
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title="Share Parent Assessment Portal Link"
        subtitle={
          examTitle
            ? `${examTitle} · Parents view with Admission No. in any browser`
            : undefined
        }
      >
        <div className="space-y-4">
          <div className="rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Pill tone="me">
                <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>KNEC-Style PDF Access</span>
              </Pill>

              {syncing ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--mh-muted)]">
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin text-[var(--mh-primary)]"
                    aria-hidden="true"
                  />
                  <span>Syncing marks...</span>
                </span>
              ) : syncError ? (
                <span className="text-xs font-extrabold text-[var(--mh-be)]">
                  Sync needed
                </span>
              ) : (
                <span className="text-xs font-extrabold text-[var(--mh-ee)]">
                  {syncedCount !== null ? `${syncedCount} learner records synced` : 'Ready'}
                </span>
              )}
            </div>

            {syncError && (
              <div
                role="alert"
                className="rounded-[12px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] p-2.5 flex items-start gap-2 text-[11px] font-bold text-[var(--mh-be)] leading-relaxed"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{syncError}</span>
              </div>
            )}

            <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
              Share this link with parents via SMS, WhatsApp, or email. Anyone opening it in an external browser simply enters their child&apos;s{' '}
              <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Admission Number
              </strong>{' '}
              to view and download the PDF report card without logging in. No learner marks are ever exposed inside URLs.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="portal-share-url" className="mh-label block">
              {examTitle
                ? `${examTitle} — Mwalimu Hub Results View Link`
                : 'Mwalimu Hub Results View Link'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="portal-share-url"
                type="text"
                readOnly
                value={portalUrl}
                onClick={(e) => (e.currentTarget as HTMLInputElement).select()}
                className="flex-1 min-w-[200px] !text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => void handleCopy('url')}
                className="btn-primary !min-h-[44px] !px-3.5 text-xs shrink-0"
              >
                {copied === 'url' ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{copied === 'url' ? 'Copied' : 'Copy URL'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('labeled')}
              className="btn-tonal w-full !min-h-[42px] !px-3.5 text-xs justify-center"
            >
              {copied === 'labeled' ? (
                <Check className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copied === 'labeled'
                  ? 'Copied titled message for WhatsApp / SMS'
                  : 'Copy titled link (e.g. End of Term 3 — Mwalimu Hub Results View Link)'}
              </span>
            </button>
          </div>

          {/* Parent Results Email Notification Section (schools@mwalimuhubkenya.co.ke) */}
          <div className="rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <Mail className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Parent Email Notification (schools@mwalimuhubkenya.co.ke)
                </span>
              </div>
              <Pill tone={parentEmailSummary.recipientCount > 0 ? 'me' : 'neutral'}>
                {parentEmailSummary.recipientCount} parent{' '}
                {parentEmailSummary.recipientCount === 1 ? 'email' : 'emails'} on record
              </Pill>
            </div>

            <p className="text-[11px] font-semibold text-[var(--mh-muted)] leading-relaxed">
              Intended recipients: {parentEmailSummary.recipientCount} verified email address(es) out of{' '}
              {parentEmailSummary.activeLearners} active learners in this exam scope. Automated emails include only the secure portal link and never learner marks.
            </p>

            {!isExamPublished && (
              <p className="text-[11px] font-bold text-[var(--mh-ae)]">
                Publish this exam first before sending parent availability notices.
              </p>
            )}

            {emailBackendNotice && (
              <div className="rounded-[14px] border border-[#d9a21b]/45 bg-[#d9a21b]/10 p-3 flex items-start gap-2 text-[11px] font-semibold text-[var(--mh-text)]">
                <AlertCircle className="h-4 w-4 text-[#9a6e04] dark:text-[#f6c445] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  The <code className="font-mono">results_notification</code> email template is installed on Supabase, and bulk dispatch awaits deploying the{' '}
                  <code className="font-mono">results-notify</code> Edge Function (with per-release duplicate-send protection). Use{' '}
                  <strong>Copy URL</strong> or <strong>Send Bulk SMS</strong> below to notify parents right away.
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={!isExamPublished}
              onClick={() => setConfirmEmailOpen(true)}
              className="btn-tonal w-full !min-h-[42px] !px-3.5 text-xs justify-center"
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              <span>Prepare parent email notice ({parentEmailSummary.recipientCount} recipients)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--mh-line)]">
            <Link
              to={portalPath}
              onClick={onClose}
              className="btn-tonal !min-h-[46px] !px-3 text-xs justify-center"
            >
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Preview Portal</span>
            </Link>

            <Link
              to={`/teach/communications?tab=sms&text=${encodeURIComponent(smsPrefillText)}`}
              onClick={onClose}
              className="btn-primary !min-h-[46px] !px-3 text-xs justify-center"
            >
              <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Send Bulk SMS</span>
            </Link>

            <button
              type="button"
              disabled={syncing}
              onClick={() => void runSync()}
              className="btn-tonal !min-h-[46px] !px-3 text-xs justify-center"
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh sync</span>
            </button>
          </div>
        </div>
      </Sheet>

      <ConfirmSheet
        open={confirmEmailOpen}
        onClose={() => setConfirmEmailOpen(false)}
        onConfirm={handleConfirmEmailCheck}
        title="Confirm Parent Email Notice"
        description={`This will check bulk results notification readiness for "${examTitle || 'Exam'}" (${parentEmailSummary.recipientCount} parent email recipients via schools@mwalimuhubkenya.co.ke) using link ${portalUrl} (no marks in URL).`}
        confirmLabel="Check dispatch readiness"
      />
    </>
  );
}
