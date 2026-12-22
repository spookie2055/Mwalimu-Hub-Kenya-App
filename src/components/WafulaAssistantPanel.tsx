import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  Compass,
  Copy,
  Lightbulb,
  ListChecks,
  Maximize2,
  SlidersHorizontal,
  SquarePen,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import {
  askWafulaAssistant,
  clearWafulaHistory,
  fetchWafulaStatus,
  type WafulaChatMessage,
  type WafulaMode,
  type WafulaQuota,
} from '../lib/wafulaAssistantApi';
import { stripMarkdownForPlainText } from '../lib/wafulaFormat';
import { WafulaAvatar } from './ui/WafulaAvatar';
import { WafulaMessageBody } from './wafula/WafulaMessageBody';

const MODES: ReadonlyArray<{
  id: WafulaMode;
  label: string;
  icon: typeof BookOpen;
  placeholder: string;
}> = [
  {
    id: 'research',
    label: 'Research',
    icon: BookOpen,
    placeholder: 'Ask Wafula anything…',
  },
  {
    id: 'explain',
    label: 'Explain',
    icon: Lightbulb,
    placeholder: 'What should I break down for you?',
  },
  {
    id: 'quiz',
    label: 'Quiz',
    icon: ListChecks,
    placeholder: 'Pick a topic for 3 quick questions…',
  },
  {
    id: 'career',
    label: 'Careers',
    icon: Compass,
    placeholder: 'Ask about CBC pathways or careers…',
  },
];

const STARTER_PROMPTS = [
  'How does photosynthesis help Kenyan farmers grow better crops?',
  'Walk me through the Mau Mau movement in plain language.',
  'Quiz me on Grade 8 Integrated Science: acids and bases.',
  'Which Senior School pathway suits someone who enjoys coding and math?',
];

const GRADE_OPTIONS = [
  '',
  'Grade 1–3 (Lower Primary)',
  'Grade 4–6 (Upper Primary)',
  'Grade 7–9 (Junior School)',
  'Grade 10–12 (Senior School)',
  'Teacher / Staff',
];

interface WafulaAssistantPanelProps {
  /** Full-screen school library mode vs compact floating drawer */
  fullPage?: boolean;
  onClose?: () => void;
}

export function WafulaAssistantPanel({ fullPage = false, onClose }: WafulaAssistantPanelProps) {
  const [messages, setMessages] = useState<WafulaChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<WafulaMode>('research');
  const [grade, setGrade] = useState('');
  const [subject, setSubject] = useState('');
  const [showContext, setShowContext] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quota, setQuota] = useState<WafulaQuota | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchWafulaStatus()
      .then((res) => {
        if (!active) return;
        setQuota(res.quota);
        setConfigured(res.configured);
      })
      .catch(() => {
        if (!active) return;
        setConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Public conversations stay ephemeral and wipe cleanly when opened fresh or closed
  useEffect(() => {
    clearWafulaHistory();
    return () => {
      clearWafulaHistory();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  // Auto-resize textarea smoothly like ChatGPT
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [question]);

  const activeModeMeta = MODES.find((m) => m.id === mode) ?? MODES[0];

  const lifePct =
    quota && quota.limitPerDay > 0
      ? Math.max(0, Math.min(100, Math.round((quota.remaining / quota.limitPerDay) * 100)))
      : null;
  const isResting = quota !== null && quota.remaining <= 0;
  const lifeBarClass =
    lifePct === null
      ? 'bg-emerald-500'
      : lifePct <= 0
        ? 'bg-slate-300 dark:bg-slate-700'
        : lifePct <= 25
          ? 'bg-amber-500'
          : 'bg-emerald-500';

  const handleSend = useCallback(
    async (presetQuestion?: string) => {
      const text = (presetQuestion ?? question).trim();
      if (!text || sending || isResting) return;

      setErrorMsg(null);
      const userMsg: WafulaChatMessage = {
        id: `u_${Date.now().toString(36)}`,
        role: 'user',
        content: text,
        mode,
        ts: Date.now(),
      };
      const priorHistory = messages;
      setMessages((prev) => [...prev, userMsg]);
      if (!presetQuestion) setQuestion('');
      setSending(true);

      try {
        const res = await askWafulaAssistant({
          question: text,
          mode,
          grade,
          subject,
          history: priorHistory,
        });
        setQuota(res.quota);
        setConfigured(true);
        const botMsg: WafulaChatMessage = {
          id: `w_${Date.now().toString(36)}`,
          role: 'assistant',
          content: res.reply,
          mode,
          ts: Date.now(),
        };
        setMessages((prev) => [...prev, botMsg]);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Wafula could not reply right now. Please try again.';
        setErrorMsg(msg);
        const maybeQuota = (err as Error & { quota?: WafulaQuota }).quota;
        if (maybeQuota) setQuota(maybeQuota);
      } finally {
        setSending(false);
        inputRef.current?.focus();
      }
    },
    [question, sending, isResting, mode, grade, subject, messages]
  );

  const handleClear = () => {
    clearWafulaHistory();
    setMessages([]);
    setErrorMsg(null);
    inputRef.current?.focus();
  };

  const handleClosePanel = () => {
    clearWafulaHistory();
    setMessages([]);
    setErrorMsg(null);
    onClose?.();
  };

  const handleCopy = (msg: WafulaChatMessage) => {
    void navigator.clipboard.writeText(stripMarkdownForPlainText(msg.content)).then(() => {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
    });
  };

  const hasFilters = Boolean(grade || subject.trim());

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
        fullPage
          ? 'h-[calc(100dvh-96px)] min-h-[540px] rounded-[24px] border border-slate-200/90 dark:border-slate-800 shadow-[0_18px_50px_-24px_rgba(15,23,42,0.18)] overflow-hidden'
          : 'h-full w-full overflow-hidden rounded-t-[24px] sm:rounded-[24px] border border-slate-200/90 dark:border-slate-800 shadow-[0_24px_64px_-18px_rgba(15,23,42,0.34)]'
      }`}
    >
      {/* Minimal ChatGPT-style top bar with Life energy bar */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3 shrink-0 bg-white/95 dark:bg-slate-950/95">
        <div className="flex items-center gap-2.5 min-w-0">
          <WafulaAvatar
            size={34}
            pose="wave"
            state={isResting ? 'idle' : undefined}
            paused={isResting}
            animated={sending && !isResting}
          />
          <div className="min-w-0">
            <h2 className="font-[var(--font-head)] text-[14.5px] font-semibold text-slate-950 dark:text-white leading-tight truncate">
              Wafula
            </h2>
            {quota && lifePct !== null ? (
              <div
                className="flex items-center gap-2 mt-0.5"
                title={isResting ? 'The bird is resting' : `${quota.remaining} of ${quota.limitPerDay} life remaining today`}
              >
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {isResting ? 'Resting' : 'Life'}
                </span>
                <div
                  className="w-20 sm:w-24 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                  role="progressbar"
                  aria-label="Wafula life"
                  aria-valuemin={0}
                  aria-valuemax={quota.limitPerDay}
                  aria-valuenow={quota.remaining}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${lifeBarClass}`}
                    style={{ width: `${lifePct}%` }}
                  />
                </div>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {isResting ? '0' : `${quota.remaining}/${quota.limitPerDay}`}
                </span>
              </div>
            ) : (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                Library assistant
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowContext((v) => !v)}
            aria-label="Filter by grade or subject"
            title="Grade & subject context"
            className={`h-9 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
              showContext || hasFilters
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {hasFilters && <span className="hidden sm:inline text-[11px]">Context</span>}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Start a new chat"
              title="New chat"
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <SquarePen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {!fullPage && (
            <Link
              to="/wafula"
              onClick={handleClosePanel}
              aria-label="Open full screen"
              title="Open full screen"
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          {onClose && (
            <button
              type="button"
              onClick={handleClosePanel}
              aria-label="Close Wafula"
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible segmented mode & grade/subject context */}
      <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-900 bg-slate-50/60 dark:bg-slate-900/35 shrink-0 space-y-2">
        <div
          className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800/80 overflow-x-auto max-w-full no-scrollbar"
          role="tablist"
          aria-label="Conversation style"
        >
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {showContext && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
            <select
              aria-label="Grade level"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              className="!min-h-[36px] !h-[36px] !rounded-lg !text-xs !px-2.5 !py-0 !bg-white dark:!bg-slate-900 !border-slate-200 dark:!border-slate-700 !text-slate-800 dark:!text-slate-100"
            >
              <option value="">All grades</option>
              {GRADE_OPTIONS.filter(Boolean).map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="Subject focus"
              value={subject}
              onChange={(e) => setSubject(e.target.value.slice(0, 60))}
              placeholder="Subject focus (optional)"
              className="!min-h-[36px] !h-[36px] !rounded-lg !text-xs !px-2.5 !py-0 !bg-white dark:!bg-slate-900 !border-slate-200 dark:!border-slate-700 !text-slate-800 dark:!text-slate-100"
            />
          </div>
        )}
      </div>

      {/* Calm open reading canvas */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className={`${fullPage ? 'max-w-3xl' : 'w-full'} mx-auto space-y-6`}>
          {configured === false && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Live AI is not configured on this server yet. Add{' '}
              <span className="font-semibold">GEMINI_API_KEY</span> in Settings &gt; Secrets to enable replies.
            </div>
          )}

          {messages.length === 0 ? (
            <div className={`flex flex-col items-center justify-center text-center ${fullPage ? 'py-14' : 'py-8'} space-y-5`}>
              <WafulaAvatar size={fullPage ? 68 : 56} pose="read" animated />
              <div className="space-y-1.5 max-w-md">
                <h3 className="font-[var(--font-head)] text-lg sm:text-[22px] font-semibold tracking-[-0.02em] text-slate-950 dark:text-white">
                  What are you curious about today?
                </h3>
                <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Ask anything about schoolwork, revision, or CBC pathways. No sign-in needed.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl text-left pt-1">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 px-3.5 py-3 text-[12.5px] font-medium text-slate-700 dark:text-slate-200 text-left leading-snug transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[82%] rounded-[20px] rounded-br-[6px] bg-slate-100 dark:bg-slate-800 px-4 py-2.5 text-[14.25px] leading-[1.6] text-slate-900 dark:text-slate-50 whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    <WafulaAvatar size={28} pose="wave" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <WafulaMessageBody content={msg.content} compact={!fullPage} />
                    <div className="flex items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                        title="Copy response"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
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
                  </div>
                </div>
              )
            )
          )}

          {sending && (
            <div className="flex items-start gap-3" role="status" aria-live="polite">
              <div className="mt-0.5 shrink-0">
                <WafulaAvatar size={28} pose="wave" animated />
              </div>
              <div className="flex items-center gap-1.5 pt-2 text-[13px] text-slate-500 dark:text-slate-400">
                <span>Thinking</span>
                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-2" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-3" />
              </div>
            </div>
          )}

          {isResting && (
            <div className="rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-4 py-3.5 flex items-center gap-3">
              <WafulaAvatar size={38} state="idle" paused />
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                  The bird is resting
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Wafula has used up his energy for today and will be back fresh tomorrow.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* ChatGPT-style floating rounded composer */}
      <div className="px-3.5 sm:px-6 pb-3.5 pt-2 bg-white dark:bg-slate-950 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className={`${fullPage ? 'max-w-3xl' : 'w-full'} mx-auto`}
        >
          <div className="flex items-end gap-2 rounded-[24px] border border-slate-300/85 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 shadow-[0_6px_22px_-12px_rgba(15,23,42,0.2)] focus-within:border-slate-400 dark:focus-within:border-slate-500 transition-colors">
            <textarea
              ref={inputRef}
              rows={1}
              disabled={isResting}
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, 1200))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={isResting ? 'The bird is resting right now…' : activeModeMeta.placeholder}
              className="flex-1 min-h-[36px] max-h-[148px] py-1.5 bg-transparent border-0 text-[14.25px] leading-[1.5] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none focus:outline-none focus:ring-0 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || isResting || !question.trim()}
              aria-label={isResting ? 'The bird is resting' : 'Send message'}
              className={`h-9 w-9 rounded-full inline-flex items-center justify-center shrink-0 transition-all ${
                sending || isResting || !question.trim()
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 active:scale-95'
              }`}
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-[10.5px] text-center text-slate-400 dark:text-slate-500 mt-1.5">
            {isResting
              ? 'The bird is resting — life refills automatically tomorrow.'
              : 'Chats clear when you close this window. Double-check schoolwork with your teacher.'}
          </p>
        </form>
      </div>
    </div>
  );
}
