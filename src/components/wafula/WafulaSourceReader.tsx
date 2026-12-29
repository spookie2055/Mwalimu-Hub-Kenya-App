import { BookOpen, Check, Copy, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface WafulaReadableSource {
  title: string;
  authority?: string;
  url?: string;
  snippet?: string;
  sourceType?: string;
  verifiedDate?: string;
}

interface WafulaSourceReaderProps {
  source: WafulaReadableSource | null;
  /** Learners remain safely inside Mwalimu Hub with no external browser redirect */
  allowExternalOpen: boolean;
  onClose: () => void;
}

function safeDisplayUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Controlled in-app research source & resource reader.
 * Keeps learners inside Mwalimu Hub — never automatically redirects students
 * to an external browser, and clearly explains when a site restricts embedding.
 */
export function WafulaSourceReader({
  source,
  allowExternalOpen,
  onClose,
}: WafulaSourceReaderProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!source) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [source, onClose]);

  if (!source) return null;
  const safeUrl = safeDisplayUrl(source.url);
  const isPdf = /\.pdf(\?|#|$)/i.test(safeUrl);
  const isLiveWeb = source.sourceType === 'live_web';

  const citationLine = [
    source.title,
    source.authority ? `(${source.authority})` : '',
    safeUrl ? `— ${safeUrl}` : '',
    source.verifiedDate ? `[checked ${source.verifiedDate}]` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Source details: ${source.title}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-[var(--mh-primary)] flex items-center justify-center shrink-0">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="font-[var(--font-head)] text-[15.5px] font-semibold text-slate-950 dark:text-white leading-snug">
                {source.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                <span>{source.authority || (isLiveWeb ? 'Web reference' : 'School Knowledge Base')}</span>
                <span aria-hidden="true"> · </span>
                <span>{isLiveWeb ? 'Live web source' : 'Approved school source'}</span>
                {source.verifiedDate && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{source.verifiedDate}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source reader"
            className="h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {source.snippet ? (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3.5 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-200">
            {source.snippet}
          </div>
        ) : (
          <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
            No excerpt was attached to this reference. Ask Wafula to summarise or explain this topic directly inside the chat.
          </p>
        )}

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3 flex items-start gap-2.5 text-[12px] text-slate-600 dark:text-slate-300 leading-relaxed">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            {isPdf
              ? 'This document is hosted outside Mwalimu Hub. Many educational portals block embedded previews, so Wafula keeps you safely inside the app instead of redirecting your browser.'
              : allowExternalOpen
                ? 'Many external websites restrict in-app framing for security. You can review the summary here or choose to open the original source separately.'
                : 'To keep learning safe and distraction-free, learner accounts stay inside Mwalimu Hub. Ask your teacher if you need to view the full external page.'}
          </p>
        </div>

        {safeUrl && (
          <p className="text-[11.5px] font-mono text-slate-500 dark:text-slate-400 break-all">
            {safeUrl}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(citationLine).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              });
            }}
            className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Reference copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy reference</span>
              </>
            )}
          </button>

          {allowExternalOpen && safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-3.5 rounded-xl bg-[var(--mh-primary)] text-white text-xs font-medium hover:opacity-95 inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap"
            >
              <span>Open original page</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            Back to Wafula
          </button>
        </div>
      </div>
    </div>
  );
}
