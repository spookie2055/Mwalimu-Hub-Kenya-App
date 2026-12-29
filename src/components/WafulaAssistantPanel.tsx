import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  Compass,
  Copy,
  Lightbulb,
  ListChecks,
  LogIn,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Share,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import {
  askWafulaAssistant,
  clearWafulaHistory,
  fetchWafulaStatus,
  type WafulaChatMessage,
  type WafulaMode,
  type WafulaQuota,
} from '../lib/wafulaAssistantApi';
import { stripMarkdownForPlainText } from '../lib/wafulaFormat';
import { speakWafulaText, stopWafulaSpeech } from '../lib/wafulaVoice';
import { WafulaAvatar } from './ui/WafulaAvatar';
import { WafulaMessageBody } from './wafula/WafulaMessageBody';
import { WafulaSourceReader, type WafulaReadableSource } from './wafula/WafulaSourceReader';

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
    placeholder: 'Ask anything',
  },
  {
    id: 'explain',
    label: 'Explain',
    icon: Lightbulb,
    placeholder: 'Ask anything to explain',
  },
  {
    id: 'quiz',
    label: 'Quiz',
    icon: ListChecks,
    placeholder: 'Pick a topic to quiz',
  },
  {
    id: 'career',
    label: 'Careers',
    icon: Compass,
    placeholder: 'Ask about CBC pathways',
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

interface SpeechRecognitionResultEventLike {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface WafulaAssistantPanelProps {
  /** Full-screen Wafula canvas vs compact floating drawer */
  fullPage?: boolean;
  onClose?: () => void;
  onMinimize?: () => void;
}

export function WafulaAssistantPanel({
  fullPage = false,
  onClose,
  onMinimize,
}: WafulaAssistantPanelProps) {
  const navigate = useNavigate();
  const { user, profile, activeSchool } = useAuth();
  const isSignedInSchool = Boolean(user && profile);
  const isStaff = profile?.role === 'teacher' || profile?.role === 'admin';
  const schoolHomePath = profile?.role === 'student' ? '/learn' : '/teach';
  const schoolLibraryPath = profile?.role === 'student' ? '/learn/library' : '/teach/library';
  const backPath = isSignedInSchool ? schoolHomePath : '/library';

  const [messages, setMessages] = useState<WafulaChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<WafulaMode>('research');
  const [grade, setGrade] = useState('');
  const [subject, setSubject] = useState('');
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quota, setQuota] = useState<WafulaQuota | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<WafulaReadableSource | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);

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

  // Keep public guest chats ephemeral when opened fresh or closed
  useEffect(() => {
    clearWafulaHistory();
    return () => {
      clearWafulaHistory();
      stopWafulaSpeech();
      recognitionRef.current?.stop();
    };
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (headerRef.current && target && !headerRef.current.contains(target)) {
        setShowModeMenu(false);
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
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
    async (presetQuestion?: string, historyOverride?: WafulaChatMessage[]) => {
      const text = (presetQuestion ?? question).trim();
      if (!text || sending || isResting) return;

      setErrorMsg(null);
      setVoiceHint(null);
      setShowPlusMenu(false);
      setShowModeMenu(false);
      const userMsg: WafulaChatMessage = {
        id: `u_${Date.now().toString(36)}`,
        role: 'user',
        content: text,
        mode,
        ts: Date.now(),
      };
      const priorHistory = historyOverride ?? messages;
      if (historyOverride) {
        setMessages([...historyOverride, userMsg]);
      } else {
        setMessages((prev) => [...prev, userMsg]);
      }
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

  const handleRegenerate = (assistantIdx: number) => {
    if (sending || isResting) return;
    let userIdx = -1;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;
    const promptText = messages[userIdx].content;
    const historyBeforePrompt = messages.slice(0, userIdx);
    void handleSend(promptText, historyBeforePrompt);
  };

  const handleClear = () => {
    clearWafulaHistory();
    setMessages([]);
    setErrorMsg(null);
    setShowMoreMenu(false);
    setShowModeMenu(false);
    stopWafulaSpeech();
    setSpeakingId(null);
    inputRef.current?.focus();
  };

  const handleBack = () => {
    if (onClose) {
      clearWafulaHistory();
      setMessages([]);
      setErrorMsg(null);
      onClose();
      return;
    }
    navigate(backPath);
  };

  const handleCopy = (msg: WafulaChatMessage) => {
    const plain = stripMarkdownForPlainText(msg.content);
    void navigator.clipboard.writeText(plain).then(() => {
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
    });
  };

  const handleSpeak = (msg: WafulaChatMessage) => {
    if (speakingId === msg.id) {
      stopWafulaSpeech();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(msg.id);
    const started = speakWafulaText(msg.content, 'en', {
      onEnd: () => setSpeakingId(null),
      onError: () => setSpeakingId(null),
    });
    if (!started) {
      setSpeakingId(null);
      setVoiceHint('Read aloud is not supported in this browser.');
    }
  };

  const handleShare = (msg: WafulaChatMessage) => {
    const plain = stripMarkdownForPlainText(msg.content);
    if (typeof navigator !== 'undefined' && 'share' in navigator && typeof navigator.share === 'function') {
      void navigator
        .share({ title: 'Wafula · Mwalimu Hub', text: plain })
        .catch(() => {});
      return;
    }
    void navigator.clipboard.writeText(plain).then(() => {
      setSharedId(msg.id);
      window.setTimeout(() => setSharedId((prev) => (prev === msg.id ? null : prev)), 1800);
    });
  };

  const handleMicToggle = () => {
    setVoiceHint(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setVoiceHint('Voice input is not supported in this browser.');
      return;
    }
    try {
      const recognition = new RecognitionCtor();
      recognition.lang = 'en-KE';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setQuestion((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => {
        setListening(false);
        setVoiceHint('Could not capture voice right now. Please type your question.');
      };
      recognition.onend = () => {
        setListening(false);
      };
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceHint('Could not start microphone.');
    }
  };

  const hasFilters = Boolean(grade || subject.trim());

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
        fullPage
          ? 'h-full w-full overflow-hidden'
          : 'h-full w-full overflow-hidden rounded-t-[24px] sm:rounded-[24px] border border-slate-200/90 dark:border-slate-800 shadow-[0_24px_64px_-18px_rgba(15,23,42,0.34)]'
      }`}
    >
      {/* Minimal Reference-Matched Top Bar */}
      <div
        ref={headerRef}
        className="relative px-3 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm z-20"
      >
        {/* Left circular back / close / minimize controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleBack}
            aria-label={onClose ? 'Close Wafula' : 'Back'}
            title={onClose ? 'Close' : isSignedInSchool ? 'Back to dashboard' : 'Back to library'}
            className="h-10 w-10 min-h-[40px] rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.06)] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 transition-colors"
          >
            {onClose ? (
              <X className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize Wafula to bird icon"
              title="Minimize"
              className="h-10 w-10 min-h-[40px] rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.06)] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 transition-colors"
            >
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Center slim companion selector pill (Mwalimu Hub / Wafula branding) */}
        <div className="relative min-w-0">
          <button
            type="button"
            onClick={() => {
              setShowModeMenu((v) => !v);
              setShowMoreMenu(false);
            }}
            aria-expanded={showModeMenu}
            aria-label="Choose Wafula mode and context"
            className="h-10 min-h-[40px] max-w-full px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.06)] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition-colors"
          >
            <WafulaAvatar
              size={22}
              pose="wave"
              state={isResting ? 'idle' : undefined}
              paused={isResting}
              animated={sending && !isResting}
            />
            <span className="font-[var(--font-head)] text-[13.5px] font-bold text-slate-900 dark:text-white whitespace-nowrap truncate">
              Wafula
            </span>
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                isResting ? 'bg-amber-400' : 'bg-emerald-500'
              }`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline text-[12px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {activeModeMeta.label}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {showModeMenu && (
            <div className="absolute left-1/2 -translate-x-1/2 mt-2 w-[280px] sm:w-[300px] max-w-[calc(100vw-24px)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-[0_18px_48px_-12px_rgba(15,23,42,0.22)] p-3 space-y-3 z-30">
              <div className="grid grid-cols-2 gap-1.5" role="tablist" aria-label="Conversation mode">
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
                      className={`min-h-[38px] px-2.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[var(--mh-primary)] text-white'
                          : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                  Grade &amp; subject focus
                </p>
                <select
                  aria-label="Grade level"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="w-full !min-h-[36px] !h-[36px] !rounded-xl !text-xs !px-2.5 !py-0 !bg-slate-50 dark:!bg-slate-800 !border-slate-200 dark:!border-slate-700 !text-slate-800 dark:!text-slate-100"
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
                  className="w-full !min-h-[36px] !h-[36px] !rounded-xl !text-xs !px-2.5 !py-0 !bg-slate-50 dark:!bg-slate-800 !border-slate-200 dark:!border-slate-700 !text-slate-800 dark:!text-slate-100"
                />
              </div>

              {quota && lifePct !== null && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {isResting ? 'The bird is resting' : 'Wafula Life'}
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {isResting ? '0' : `${quota.remaining}/${quota.limitPerDay}`}
                    </span>
                  </div>
                  <div
                    className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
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
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right grouped pill: overflow (...) + new chat compose */}
        <div className="relative flex items-center shrink-0">
          <div className="h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.06)] flex items-center px-1 gap-0.5">
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowModeMenu(false);
              }}
              aria-expanded={showMoreMenu}
              aria-label="More options"
              title="More options"
              className="h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleClear}
              aria-label="New chat"
              title="New chat"
              className="h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center text-[var(--mh-primary)] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <SquarePen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {showMoreMenu && (
            <div className="absolute right-0 top-12 w-60 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-[0_18px_48px_-12px_rgba(15,23,42,0.22)] p-2 space-y-1 z-30">
              {/* Account / Login State */}
              <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 mb-1">
                {isSignedInSchool ? (
                  <div className="flex items-start gap-2 min-w-0">
                    <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {profile?.name || user?.email?.split('@')[0]}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {activeSchool?.name || 'School account signed in'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Guest mode — chats clear when closed.
                    </p>
                    <Link
                      to="/login"
                      onClick={() => setShowMoreMenu(false)}
                      className="min-h-[34px] w-full px-2.5 rounded-lg bg-[var(--mh-primary)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign in with school account</span>
                    </Link>
                  </div>
                )}
              </div>

              {isSignedInSchool && (
                <Link
                  to={schoolLibraryPath}
                  onClick={() => setShowMoreMenu(false)}
                  className="min-h-[36px] w-full px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2"
                >
                  <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span>{profile?.role === 'student' ? 'My School Library' : 'Teachers Lab'}</span>
                </Link>
              )}

              <Link
                to="/library"
                onClick={() => setShowMoreMenu(false)}
                className="min-h-[36px] w-full px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2"
              >
                <BookOpen className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <span>Public Library</span>
              </Link>

              {!fullPage && (
                <Link
                  to="/wafula"
                  onClick={handleBack}
                  className="min-h-[36px] w-full px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>Full screen</span>
                </Link>
              )}

              <button
                type="button"
                onClick={handleClear}
                className="min-h-[36px] w-full px-2.5 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-2"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear conversation</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Slim optional Life bar when running low or resting */}
      {quota && lifePct !== null && (isResting || lifePct <= 30) && (
        <div className="px-4 sm:px-6 pb-1 shrink-0">
          <div className="max-w-3xl mx-auto flex items-center gap-2.5 text-[11.5px] text-slate-500 dark:text-slate-400">
            <span className="font-semibold shrink-0">
              {isResting ? 'The bird is resting' : `Life ${quota.remaining}/${quota.limitPerDay}`}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${lifeBarClass}`}
                style={{ width: `${lifePct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Calm Airy Conversation Canvas */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6">
        <div className={`${fullPage ? 'max-w-3xl' : 'w-full'} mx-auto space-y-7`}>
          {configured === false && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              Live AI is not configured on this server yet. Add{' '}
              <span className="font-semibold">GEMINI_API_KEY</span> in Settings &gt; Secrets to enable replies.
            </div>
          )}

          {messages.length === 0 ? (
            <div className={`flex flex-col items-center justify-center text-center ${fullPage ? 'py-12 sm:py-20' : 'py-8'} space-y-5`}>
              <WafulaAvatar size={fullPage ? 64 : 52} pose="read" animated />
              <div className="space-y-1.5 max-w-md">
                <h1 className="font-[var(--font-head)] text-[22px] sm:text-[26px] font-bold tracking-[-0.02em] text-slate-950 dark:text-white">
                  {isSignedInSchool
                    ? `Ready when you are, ${profile?.name?.split(' ')[0] || 'friend'}`
                    : 'Ready for anything.'}
                </h1>
                <p className="text-[13.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isSignedInSchool
                    ? `Signed in${activeSchool?.name ? ` · ${activeSchool.name}` : ''}. Ask about lessons, revision, or CBC pathways.`
                    : 'Ask anything about schoolwork, revision, or CBC pathways. No sign-in needed.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl text-left pt-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="min-h-[44px] rounded-2xl bg-[#f4f5f7] dark:bg-slate-900 hover:bg-[#e9ecf0] dark:hover:bg-slate-800 px-4 py-3 text-[13px] font-medium text-slate-700 dark:text-slate-200 text-left leading-snug transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[82%] sm:max-w-[74%] rounded-[20px] bg-[#f1f3f5] dark:bg-slate-800 px-4 py-3 text-[15px] leading-[1.52] text-slate-900 dark:text-slate-50 whitespace-pre-wrap break-words font-normal">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="space-y-2.5 min-w-0">
                  <WafulaMessageBody
                    content={msg.content}
                    compact={!fullPage}
                    restrictExternalLinks={!isStaff}
                    onOpenSource={(src) => setActiveSource(src)}
                  />

                  {/* Reference-matched muted icon action row */}
                  <div className="flex items-center gap-0.5 pt-0.5 text-slate-400 dark:text-slate-500">
                    <button
                      type="button"
                      onClick={() => handleCopy(msg)}
                      aria-label={copiedId === msg.id ? 'Copied' : 'Copy response'}
                      title={copiedId === msg.id ? 'Copied' : 'Copy'}
                      className="h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors"
                    >
                      {copiedId === msg.id ? (
                        <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSpeak(msg)}
                      aria-label={speakingId === msg.id ? 'Stop reading aloud' : 'Read aloud'}
                      title={speakingId === msg.id ? 'Stop' : 'Read aloud'}
                      className={`h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
                        speakingId === msg.id
                          ? 'text-[var(--mh-primary)]'
                          : 'hover:text-slate-800 dark:hover:text-slate-100'
                      }`}
                    >
                      {speakingId === msg.id ? (
                        <VolumeX className="h-[15px] w-[15px]" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-[15px] w-[15px]" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRegenerate(idx)}
                      disabled={sending || isResting}
                      aria-label="Regenerate response"
                      title="Regenerate"
                      className="h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-40"
                    >
                      <RotateCcw className="h-[14px] w-[14px]" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleShare(msg)}
                      aria-label={sharedId === msg.id ? 'Copied to share' : 'Share response'}
                      title={sharedId === msg.id ? 'Copied!' : 'Share'}
                      className="h-8 w-8 min-h-[32px] rounded-full inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors"
                    >
                      {sharedId === msg.id ? (
                        <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Share className="h-[14px] w-[14px]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )
            )
          )}

          {sending && (
            <div className="flex items-center gap-2 text-[13.5px] text-slate-500 dark:text-slate-400" role="status" aria-live="polite">
              <span>Wafula is replying</span>
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot" />
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-2" />
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-3" />
            </div>
          )}

          {isResting && (
            <div className="rounded-2xl bg-[#f4f5f7] dark:bg-slate-900 px-4 py-3.5 flex items-center gap-3">
              <WafulaAvatar size={36} state="idle" paused />
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                  The bird is resting
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Wafula has used up his life energy for today and will be back fresh tomorrow.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          {voiceHint && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{voiceHint}</p>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Reference-Matched Bottom Composer Bar */}
      <div className="px-3 sm:px-6 pb-3 sm:pb-5 pt-2 bg-white dark:bg-slate-950 shrink-0 relative">
        {showPlusMenu && (
          <div className={`${fullPage ? 'max-w-3xl' : 'w-full'} mx-auto mb-2`}>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-[0_14px_36px_-12px_rgba(15,23,42,0.18)] p-2.5 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Quick prompts{hasFilters ? ` · ${[grade, subject].filter(Boolean).join(' · ')}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPlusMenu(false)}
                  aria-label="Close quick prompts"
                  className="h-6 w-6 min-h-[24px] rounded-full inline-flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => void handleSend(p)}
                    className="min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 text-left transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className={`${fullPage ? 'max-w-3xl' : 'w-full'} mx-auto flex items-end gap-2`}
        >
          {/* Left circular + button */}
          <button
            type="button"
            onClick={() => setShowPlusMenu((v) => !v)}
            aria-label="Quick prompts and tools"
            title="Quick prompts"
            className="h-11 w-11 min-h-[44px] rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.05)] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 transition-colors"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>

          {/* Centered soft pill input */}
          <div className="flex-1 min-w-0 flex items-center rounded-[24px] bg-[#f1f3f5] dark:bg-slate-900 px-4 py-1 border border-transparent focus-within:border-slate-300 dark:focus-within:border-slate-700 transition-colors">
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
              placeholder={isResting ? 'The bird is resting…' : activeModeMeta.placeholder}
              className="w-full !min-h-[34px] max-h-[132px] py-1.5 !px-0 !bg-transparent !border-0 !shadow-none text-[15px] font-normal leading-[1.45] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none focus:!outline-none focus:!ring-0 focus:!shadow-none focus:!bg-transparent disabled:opacity-60"
            />
          </div>

          {/* Right circular Mic button */}
          <button
            type="button"
            onClick={handleMicToggle}
            disabled={isResting}
            aria-label={listening ? 'Stop voice input' : 'Voice input'}
            title={listening ? 'Listening… tap to stop' : 'Speak your question'}
            className={`h-11 w-11 min-h-[44px] rounded-full border shadow-[0_2px_8px_rgba(15,23,42,0.05)] inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 ${
              listening
                ? 'bg-rose-500 border-rose-500 text-white'
                : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? (
              <MicOff className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>

          {/* Right circular Send (↑) button */}
          <button
            type="submit"
            disabled={sending || isResting || !question.trim()}
            aria-label={isResting ? 'The bird is resting' : 'Send message'}
            className={`h-11 w-11 min-h-[44px] rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
              sending || isResting || !question.trim()
                ? 'bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                : 'bg-[var(--mh-primary)] text-white shadow-[0_4px_12px_rgba(0,56,199,0.28)] hover:opacity-92'
            }`}
          >
            <ArrowUp className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </form>
      </div>
      <WafulaSourceReader
        source={activeSource}
        allowExternalOpen={isStaff}
        onClose={() => setActiveSource(null)}
      />
    </div>
  );
}
