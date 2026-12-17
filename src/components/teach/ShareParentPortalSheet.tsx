import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router';
import { Pill, Sheet } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  buildParentPortalPath,
  buildParentPortalShareText,
  buildParentPortalUrl,
  syncExamToParentPortal,
} from '../../lib/portalSync';
import { getDocIdFromPath } from '../../lib/teachHelpers';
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
  const [copied, setCopied] = useState<'url' | 'labeled' | false>(false);

  const examId = examDoc ? String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path)) : '';
  const examTitle = examDoc ? String(examDoc.body?.title ?? examDoc.body?.name ?? examId) : '';

  const runSync = useCallback(async () => {
    if (!examDoc || !activeSchoolId) return;
    setSyncing(true);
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
        throw new Error('Could not sync results to the parent portal.');
      }
      setSyncedCount(res.count);
      if (res.slug) setSyncedSlug(res.slug);
    } catch (err) {
      showError(err);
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
      setCopied(false);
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

  return (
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
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--mh-primary)]" aria-hidden="true" />
                <span>Syncing marks...</span>
              </span>
            ) : (
              <span className="text-xs font-extrabold text-[var(--mh-ee)]">
                {syncedCount !== null ? `${syncedCount} learner records synced` : 'Ready'}
              </span>
            )}
          </div>

          <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
            Share this link with parents via SMS, WhatsApp, or email. Anyone opening it in an external browser simply enters their child&apos;s{' '}
            <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Admission Number</strong> to view and download the PDF report card without logging in.
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="portal-share-url" className="mh-label block">
            {examTitle ? `${examTitle} — Mwalimu Hub Results View Link` : 'Mwalimu Hub Results View Link'}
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
            <RefreshCw className={`h-4 w-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh sync</span>
          </button>
        </div>
      </div>
    </Sheet>
  );
}
