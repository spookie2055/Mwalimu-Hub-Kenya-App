import { Check, Copy } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import {
  parseInlineRuns,
  parseWafulaBlocks,
  type WafulaInlineRun,
} from '../../lib/wafulaFormat';

export interface WafulaMessageLinkSource {
  title: string;
  url: string;
  authority?: string;
  sourceType?: string;
}

function renderInlineRuns(
  runs: WafulaInlineRun[],
  keyPrefix: string,
  linkOpts?: { restrictExternalLinks?: boolean; onOpenSource?: (src: WafulaMessageLinkSource) => void }
): ReactNode[] {
  return runs.map((run, idx) => {
    const key = `${keyPrefix}_${idx}`;
    switch (run.kind) {
      case 'text':
        return <Fragment key={key}>{run.text}</Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-slate-950 dark:text-slate-50">
            {renderInlineRuns(run.children, key, linkOpts)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineRuns(run.children, key, linkOpts)}
          </em>
        );
      case 'boldItalic':
        return (
          <strong key={key} className="font-semibold italic text-slate-950 dark:text-slate-50">
            {renderInlineRuns(run.children, key, linkOpts)}
          </strong>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[0.86em] text-slate-800 dark:text-sky-200 border border-slate-200/80 dark:border-slate-700/80"
          >
            {run.text}
          </code>
        );
      case 'link': {
        const shouldIntercept = Boolean(linkOpts?.onOpenSource || linkOpts?.restrictExternalLinks);
        if (shouldIntercept) {
          let host = '';
          try {
            host = new URL(run.href).hostname.replace(/^www\./, '');
          } catch {
            host = '';
          }
          return (
            <button
              key={key}
              type="button"
              onClick={() =>
                linkOpts?.onOpenSource?.({
                  title: run.text || host || 'Referenced source',
                  url: run.href,
                  authority: host || undefined,
                  sourceType: 'live_web',
                })
              }
              className="inline font-medium text-[var(--mh-primary)] underline decoration-[var(--mh-primary)]/40 underline-offset-2 hover:decoration-[var(--mh-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mh-primary)]/40 rounded-sm transition-colors text-left"
            >
              {run.text}
            </button>
          );
        }
        return (
          <a
            key={key}
            href={run.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--mh-primary)] underline decoration-[var(--mh-primary)]/40 underline-offset-2 hover:decoration-[var(--mh-primary)] transition-colors"
          >
            {run.text}
          </a>
        );
      }
    }
  });
}

function renderTextWithLineBreaks(
  text: string,
  keyPrefix: string,
  linkOpts?: { restrictExternalLinks?: boolean; onOpenSource?: (src: WafulaMessageLinkSource) => void }
): ReactNode[] {
  const lines = text.split('\n');
  return lines.map((line, idx) => (
    <Fragment key={`${keyPrefix}_ln_${idx}`}>
      {idx > 0 && <br />}
      {renderInlineRuns(parseInlineRuns(line), `${keyPrefix}_ln_${idx}`, linkOpts)}
    </Fragment>
  ));
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-800 bg-slate-900/90 text-[11.5px] font-medium text-slate-400">
        <span className="font-mono lowercase">{language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-[1.6] font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface WafulaMessageBodyProps {
  content: string;
  compact?: boolean;
  className?: string;
  restrictExternalLinks?: boolean;
  onOpenSource?: (src: WafulaMessageLinkSource) => void;
}

/**
 * Renders Wafula AI responses as clean, editorial typography using pure React JSX
 * (zero dangerouslySetInnerHTML, zero leaked markdown asterisks).
 */
export function WafulaMessageBody({
  content,
  compact = false,
  className = '',
  restrictExternalLinks = false,
  onOpenSource,
}: WafulaMessageBodyProps) {
  const blocks = useMemo(() => parseWafulaBlocks(content), [content]);
  const linkOpts = useMemo(
    () => ({ restrictExternalLinks, onOpenSource }),
    [restrictExternalLinks, onOpenSource]
  );

  if (blocks.length === 0) return null;

  const baseText = compact
    ? 'text-[13.75px] leading-[1.62]'
    : 'text-[14.75px] sm:text-[15px] leading-[1.7]';

  return (
    <div
      className={`wafula-prose min-w-0 max-w-none space-y-3 text-slate-800 dark:text-slate-100 break-words ${baseText} ${className}`.trim()}
    >
      {blocks.map((block, idx) => {
        const key = `blk_${idx}`;
        switch (block.kind) {
          case 'heading': {
            const sizes: Record<1 | 2 | 3 | 4, string> = {
              1: compact
                ? 'text-[15.5px] font-semibold mt-4 first:mt-0'
                : 'text-[18px] font-semibold mt-5 first:mt-0 tracking-[-0.015em]',
              2: compact
                ? 'text-[14.75px] font-semibold mt-3.5 first:mt-0'
                : 'text-[16.5px] font-semibold mt-4 first:mt-0 tracking-[-0.01em]',
              3: compact
                ? 'text-[14px] font-semibold mt-3 first:mt-0'
                : 'text-[15px] font-semibold mt-3.5 first:mt-0',
              4: 'text-[14px] font-semibold mt-2.5 first:mt-0',
            };
            return (
              <h4
                key={key}
                className={`${sizes[block.level]} font-[var(--font-head)] text-slate-950 dark:text-white leading-snug`}
              >
                {renderInlineRuns(parseInlineRuns(block.text), key, linkOpts)}
              </h4>
            );
          }

          case 'paragraph':
            return (
              <p key={key} className="m-0">
                {renderTextWithLineBreaks(block.text, key, linkOpts)}
              </p>
            );

          case 'ul':
            return (
              <ul key={key} className="my-2 space-y-1.5 pl-5 list-disc marker:text-slate-400 dark:marker:text-slate-500">
                {block.items.map((item, itemIdx) => (
                  <li
                    key={`${key}_li_${itemIdx}`}
                    className={`pl-1 ${item.indent === 1 ? 'ml-4 list-[circle]' : item.indent >= 2 ? 'ml-8 list-[square]' : ''}`}
                  >
                    {renderInlineRuns(parseInlineRuns(item.text), `${key}_li_${itemIdx}`, linkOpts)}
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol
                key={key}
                start={block.start}
                className="my-2 space-y-1.5 pl-5 list-decimal marker:font-semibold marker:text-slate-500 dark:marker:text-slate-400"
              >
                {block.items.map((item, itemIdx) => (
                  <li
                    key={`${key}_ol_${itemIdx}`}
                    className={`pl-1 ${item.indent === 1 ? 'ml-4' : item.indent >= 2 ? 'ml-8' : ''}`}
                  >
                    {renderInlineRuns(parseInlineRuns(item.text), `${key}_ol_${itemIdx}`, linkOpts)}
                  </li>
                ))}
              </ol>
            );

          case 'code':
            return <CodeBlock key={key} language={block.language} code={block.code} />;

          case 'blockquote':
            return (
              <blockquote
                key={key}
                className="my-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 px-4 py-2.5 text-slate-700 dark:text-slate-200 italic"
              >
                {renderTextWithLineBreaks(block.text, key, linkOpts)}
              </blockquote>
            );

          case 'table':
            return (
              <div
                key={key}
                className="my-3 overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              >
                <table className="w-full min-w-[360px] border-collapse text-left text-[13px] leading-snug">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={`${key}_h_${hIdx}`}
                          className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                        >
                          {renderInlineRuns(parseInlineRuns(header), `${key}_h_${hIdx}`, linkOpts)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {block.rows.map((row, rIdx) => (
                      <tr key={`${key}_r_${rIdx}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        {row.map((cell, cIdx) => (
                          <td
                            key={`${key}_r_${rIdx}_c_${cIdx}`}
                            className="px-3 py-2 text-slate-700 dark:text-slate-200 align-top"
                          >
                            {renderInlineRuns(parseInlineRuns(cell), `${key}_r_${rIdx}_c_${cIdx}`, linkOpts)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'hr':
            return <hr key={key} className="my-4 border-t border-slate-200/80 dark:border-slate-800" />;
        }
      })}
    </div>
  );
}
