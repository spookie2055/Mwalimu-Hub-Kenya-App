import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Lightbulb,
  ListChecks,
  Maximize2,
  Send,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import {
  askWafulaAssistant,
  clearWafulaHistory,
  fetchWafulaStatus,
  loadWafulaHistory,
  saveWafulaHistory,
  type WafulaChatMessage,
  type WafulaMode,
  type WafulaQuota,
} from '../lib/wafulaAssistantApi';
import { WafulaAvatar } from './ui/WafulaAvatar';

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
    placeholder: 'Ask Wafula to research any CBC topic, history event, or science concept…',
  },
  {
    id: 'explain',
    label: 'Explain simply',
    icon: Lightbulb,
    placeholder: 'What topic should Wafula break down step by step?',
  },
  {
    id: 'quiz',
    label: 'Practice quiz',
    icon: ListChecks,
    placeholder: 'Enter a topic to get 3 quick practice questions with answers…',
  },
  {
    id: 'career',
    label: 'Careers',
    icon: Compass,
    placeholder: 'Ask about Senior School CBC pathways or career ideas…',
  },
];

const STARTER_PROMPTS = [
  'Summarize photosynthesis and why it matters for Kenyan agriculture.',
  'Explain the causes and results of the Mau Mau movement simply.',
  'Give me 3 Grade 8 Integrated Science revision questions on acids and bases.',
  'Which CBC Senior School pathway fits someone who loves coding and math?',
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
  const [messages, setMessages] = useState<WafulaChatMessage[]>(() => loadWafulaHistory());
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<WafulaMode>('research');
  const [grade, setGrade] = useState('');
  const [subject, setSubject] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quota, setQuota] = useState<WafulaQuota | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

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

  useEffect(() => {
    saveWafulaHistory(messages);
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const activeModeMeta = MODES.find((m) => m.id === mode) ?? MODES[0];

  const handleSend = useCallback(
    async (presetQuestion?: string) => {
      const text = (presetQuestion ?? question).trim();
      if (!text || sending) return;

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
    [question, sending, mode, grade, subject, messages]
  );

  const handleClear = () => {
    clearWafulaHistory();
    setMessages([]);
    setErrorMsg(null);
  };

  return (
    <div
      className={`flex flex-col bg-[#f5faff] text-[var(--mh-text)] ${
        fullPage
          ? 'min-h-[calc(100dvh-100px)] rounded-[28px] border border-white shadow-[0_18px_48px_-16px_rgba(30,64,145,0.18)] overflow-hidden'
          : 'h-full w-full overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-white shadow-[0_24px_60px_-14px_rgba(15,45,110,0.32)]'
      }`}
    >
      {/* Header with Wafula the Bird */}
      <div className="bg-gradient-to-r from-[#dff0ff] via-[#eaf5ff] to-[#f4f8ff] border-b border-[rgba(30,64,145,0.08)] px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <WafulaAvatar size={46} pose="wave" animated={sending} />
          <div className="min-w-0">
            <h2 className="font-[var(--font-head)] text-[15px] sm:text-base font-extrabold text-[var(--mh-navy)] truncate">
              Wafula · AI Assistant
            </h2>
            <p className="text-[11.5px] font-bold text-[#415780] truncate">
              Free library research helper · No login needed
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {quota && (
            <span
              title={`${quota.remaining} of ${quota.limitPerDay} free questions remaining today on this device`}
              className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/90 border border-[#cfe3ff] px-2.5 py-1 text-[11px] font-extrabold text-[var(--mh-primary)] num shadow-xs"
            >
              <Ticket className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {quota.remaining}/{quota.limitPerDay} free
              </span>
            </span>
          )}
          {!fullPage && (
            <Link
              to="/wafula"
              onClick={onClose}
              aria-label="Open full library assistant page"
              title="Open full library screen"
              className="h-9 w-9 min-h-[36px] rounded-full bg-white/90 hover:bg-white border border-white inline-flex items-center justify-center text-[var(--mh-navy)] shadow-xs mh-bounce-tap"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear chat history"
              title="New research topic"
              className="h-9 w-9 min-h-[36px] rounded-full bg-white/90 hover:bg-white border border-white inline-flex items-center justify-center text-[var(--mh-muted)] hover:text-red-600 shadow-xs mh-bounce-tap"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Wafula AI Assistant"
              className="h-9 w-9 min-h-[36px] rounded-full bg-white/90 hover:bg-white border border-white inline-flex items-center justify-center text-[var(--mh-navy)] shadow-xs mh-bounce-tap"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Mode chips + compact mobile free-ticket readout + optional class/subject filters */}
      <div className="px-3.5 py-2.5 bg-white/85 border-b border-[rgba(30,64,145,0.07)] space-y-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`min-h-[34px] px-3 rounded-full text-[11.5px] font-extrabold font-[var(--font-head)] inline-flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
                  active
                    ? 'bg-[var(--mh-primary)] text-[var(--mh-primary-fg,#ffffff)] shadow-xs'
                    : 'bg-[#edf5ff] text-[#294375] hover:bg-[#dfeeff]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
          {quota && (
            <span className="sm:hidden inline-flex items-center gap-1 rounded-full bg-[#fef9e7] border border-[#f5d576] px-2.5 py-1 text-[11px] font-extrabold text-[#8f6200] whitespace-nowrap shrink-0 num">
              <Ticket className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {quota.remaining}/{quota.limitPerDay}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Grade level"
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            className="!min-h-[36px] !h-[36px] !rounded-xl !text-xs !px-2.5 !py-0 !bg-[#f3f8ff]"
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
            placeholder="Subject (optional)"
            className="!min-h-[36px] !h-[36px] !rounded-xl !text-xs !px-2.5 !py-0 !bg-[#f3f8ff]"
          />
        </div>
      </div>

      {/* Chat message area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
        {configured === false && (
          <div className="rounded-[18px] bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
            Wafula&apos;s live AI connection is not active on this server yet. Add{' '}
            <span className="font-extrabold">GEMINI_API_KEY</span> in Settings &gt; Secrets (or open
            from the live Mwalimu Hub server) to enable real-time answers.
          </div>
        )}

        {messages.length === 0 ? (
          <div className="py-4 text-center space-y-4 mh-pop-in">
            <div className="flex justify-center">
              <WafulaAvatar size={fullPage ? 84 : 72} pose="read" animated />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-[var(--font-head)] text-[16px] font-extrabold text-[var(--mh-navy)]">
                Hi! I&apos;m Wafula, your research assistant
              </h3>
              <p className="text-xs sm:text-[13px] font-semibold text-[var(--mh-muted)] leading-relaxed">
                Ask anything for class, homework, revision, or library research — no sign-in needed.
                Multiple learners in the library can use me at the same time using free daily
                tickets.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left max-w-xl mx-auto pt-1">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void handleSend(prompt)}
                  className="rounded-[16px] bg-white border border-[#dbeafe] hover:border-[var(--mh-primary)]/40 hover:bg-[#edf5ff] px-3.5 py-2.5 text-xs font-bold text-[#1e3562] text-left shadow-xs mh-card-lift"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-2.5 mh-pop-in ${
                msg.role === 'user' ? 'justify-end' : 'justify-start items-start'
              }`}
            >
              {msg.role === 'assistant' && <WafulaAvatar size={32} pose="wave" className="mt-0.5" />}
              <div
                className={`max-w-[85%] rounded-[20px] px-4 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                  msg.role === 'user'
                    ? 'bg-[var(--mh-primary)] text-[var(--mh-primary-fg,#ffffff)] font-semibold rounded-br-[6px]'
                    : 'bg-white border border-[#dceaff] text-[#172c54] font-semibold rounded-bl-[6px]'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2.5 mh-pop-in" role="status" aria-live="polite">
            <WafulaAvatar size={32} pose="wave" animated />
            <div className="rounded-[18px] bg-white border border-[#dceaff] px-4 py-2.5 inline-flex items-center gap-2 shadow-xs">
              <span className="text-xs font-bold text-[var(--mh-muted)]">Wafula is thinking</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--mh-primary)] mh-loader-dot" />
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400 mh-loader-dot mh-loader-dot-2" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--mh-gold)] mh-loader-dot mh-loader-dot-3" />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[16px] bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-800">
            {errorMsg}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Input composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-3 bg-white border-t border-[rgba(30,64,145,0.08)] flex items-end gap-2 shrink-0"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={question}
          onChange={(e) => setQuestion(e.target.value.slice(0, 1200))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder={activeModeMeta.placeholder}
          className="flex-1 !min-h-[46px] max-h-[120px] !py-2.5 !px-3.5 !rounded-[18px] !text-[13.5px] !bg-[#f3f8ff] resize-none"
        />
        <button
          type="submit"
          disabled={sending || !question.trim()}
          aria-label="Send question to Wafula"
          className="btn-primary !min-h-[46px] !h-[46px] !w-[46px] !p-0 !rounded-[16px] shrink-0 mh-bounce-tap"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
