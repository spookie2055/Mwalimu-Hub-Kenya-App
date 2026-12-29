import {
  ArrowLeft,
  ArrowUp,
  Award,
  BookOpen,
  Bookmark,
  Check,
  Compass,
  Copy,
  Download,
  FileText,
  GraduationCap,
  HeartHandshake,
  Home,
  ImagePlus,
  MessageSquare,
  Mic,
  MicOff,
  PanelLeft,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Share,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { getSchoolBrand } from '../../lib/brand';
import {
  exportWafulaNotePdf,
  loadWafulaDraft,
  saveWafulaDraft,
  streamWafulaChat,
  wafulaApi,
  type WafulaAchievement,
  type WafulaCareerPathway,
  type WafulaChatMessage,
  type WafulaConversationSummary,
  type WafulaDocumentItem,
  type WafulaMode,
  type WafulaOverviewResponse,
  type WafulaSavedItem,
} from '../../lib/wafulaApi';
import { resolveWafulaMascotSpec, type WafulaMascotState } from '../../lib/wafulaMascot';
import { stripMarkdownForPlainText } from '../../lib/wafulaFormat';
import {
  isBrowserSpeechRecognitionSupported,
  speakWafulaText,
  stopWafulaSpeech,
} from '../../lib/wafulaVoice';
import { ConfirmSheet, EmptyState, GlassCard, WafulaAvatar } from '../ui';
import {
  WafulaImageCard,
  WafulaImageLoadingCard,
  WafulaImageNoticeCard,
} from './WafulaImageCard';
import { WafulaMessageBody } from './WafulaMessageBody';
import { WafulaSourceReader, type WafulaReadableSource } from './WafulaSourceReader';
import { WafulaTeacherGenerators } from './WafulaTeacherGenerators';

type WorkspaceTab = 'home' | 'chat' | 'tools' | 'library' | 'career';

interface TeacherTemplate {
  id: string;
  label: string;
  subtitle: string;
  category: string;
  prompt: string;
}

const TEACHER_TEMPLATES: TeacherTemplate[] = [
  {
    id: 'lesson_plan',
    label: 'Lesson Plan (KICD)',
    subtitle: '40-min CBC lesson flow',
    category: 'lesson_plan',
    prompt: 'Draft a 40-minute Kenyan CBC lesson plan including strand, sub-strand, specific learning outcomes, key inquiry question, learning experiences, core competencies, values, and assessment checklist. Label what I should verify against the KICD curriculum design.',
  },
  {
    id: 'lesson_notes',
    label: 'Lesson Notes',
    subtitle: 'Clear learner-friendly notes',
    category: 'notes',
    prompt: 'Write concise, well-structured CBC lesson notes suitable for learners to copy, with definitions, 2 everyday Kenyan examples, and a quick recap.',
  },
  {
    id: 'scheme',
    label: 'Scheme Outline',
    subtitle: 'Weekly CBC term outline',
    category: 'scheme',
    prompt: 'Prepare a 4-week Kenyan CBC scheme of work outline with Week, Strand/Sub-strand, Learning Outcomes, Key Inquiry Questions, Suggested Resources, and Assessment Methods.',
  },
  {
    id: 'assessment',
    label: 'Assessment & Exam',
    subtitle: 'Competency questions',
    category: 'assessment',
    prompt: 'Create a balanced CBC competency assessment with 4 short-answer questions and 2 application questions, plus a clearly separated marking scheme.',
  },
  {
    id: 'rubric',
    label: 'Marking Rubric',
    subtitle: 'EE / ME / AE / BE criteria',
    category: 'rubric',
    prompt: 'Generate a Kenyan CBC assessment rubric using Exceeding (EE), Meeting (ME), Approaching (AE), and Below Expectations (BE) descriptors.',
  },
  {
    id: 'differentiation',
    label: 'Differentiated Tasks',
    subtitle: 'Support, core & extension',
    category: 'general',
    prompt: 'Suggest 3 differentiated classroom activities for the same CBC lesson: Foundational Support, Core Practice, and Extension Challenge.',
  },
];

const LEARNER_STARTERS: Array<{ label: string; prompt: string; mode?: WafulaMode }> = [
  {
    label: 'Explain fractions using chapati',
    prompt: 'Explain fractions step by step using a chapati example, then ask me one quick practice question.',
    mode: 'learner',
  },
  {
    label: 'Draw a labelled diagram of a plant cell',
    prompt: 'Draw a labelled diagram of a plant cell and walk me through each main part.',
    mode: 'visual',
  },
  {
    label: 'Quiz me gently',
    prompt: 'Give me 3 short CBC revision questions on plant photosynthesis and wait for my answers before explaining.',
    mode: 'learner',
  },
  {
    label: 'Explore Senior School pathways',
    prompt: 'I enjoy Mathematics and helping people. Which Kenyan CBC Senior School pathways and careers could fit me?',
    mode: 'career',
  },
];

const MODE_DISPLAY_LABELS: Record<WafulaMode, string> = {
  conversation: 'Chat',
  learner: 'Tutor',
  teacher: 'Teacher',
  admin: 'Admin',
  research: 'Research',
  creative: 'Creative',
  visual: 'Visual',
  career: 'Career',
  wellbeing: 'Wellbeing',
};

export function WafulaWorkspace() {
  const { profile, activeSchool } = useAuth();
  const { docs: schoolDocs } = useDocs('school');
  const schoolBrand = useMemo(() => getSchoolBrand(schoolDocs, activeSchool), [schoolDocs, activeSchool]);
  const isStaff = profile?.role === 'teacher' || profile?.role === 'admin';
  const isAdmin = profile?.role === 'admin';
  const draftScope = profile?.id ?? 'guest';

  const [tab, setTab] = useState<WorkspaceTab>('home');
  const [mascotState, setMascotState] = useState<WafulaMascotState>('greeting');
  const [overview, setOverview] = useState<WafulaOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);

  // Chat state
  const [mode, setMode] = useState<WafulaMode>(isStaff ? 'teacher' : 'learner');
  const [language, setLanguage] = useState<'en' | 'sw'>('en');
  const [subject, setSubject] = useState('');
  const [gradeLevel, setGradeLevel] = useState(profile?.cgrade ? String(profile.cgrade) : '');
  const [composer, setComposer] = useState(() => loadWafulaDraft(draftScope));
  const [messages, setMessages] = useState<WafulaChatMessage[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<WafulaConversationSummary[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WafulaConversationSummary | null>(null);
  const [renameTarget, setRenameTarget] = useState<WafulaConversationSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [showChatContext, setShowChatContext] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [sharedMsgId, setSharedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<WafulaReadableSource | null>(null);
  const [autoModeBadge, setAutoModeBadge] = useState<WafulaMode | null>(null);
  const [isListening, setIsListening] = useState(false);

  // Library / Progress / Career state
  const [savedItems, setSavedItems] = useState<WafulaSavedItem[]>([]);
  const [documents, setDocuments] = useState<WafulaDocumentItem[]>([]);
  const [achievements, setAchievements] = useState<WafulaAchievement[]>([]);
  const [progressStats, setProgressStats] = useState({
    sessionsCompleted: 0,
    activeDays: 0,
    researchCompleted: 0,
    objectivesMastered: 0,
    readingSessions: 0,
    problemSetsSolved: 0,
    mathSessions: 0,
    savedTeacherResources: 0,
  });
  const [pathways, setPathways] = useState<WafulaCareerPathway[]>([]);
  const [reflectionSubject, setReflectionSubject] = useState('Mathematics');
  const [reflectionTopic, setReflectionTopic] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const submitLockRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const speechRecRef = useRef<{ stop?: () => void } | null>(null);
  const speechSupported = useMemo(() => isBrowserSpeechRecognitionSupported(), []);

  const groupedConversations = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86_400_000;
    const sevenDaysAgo = startOfToday - 6 * 86_400_000;

    const groups: Array<{ label: string; items: WafulaConversationSummary[] }> = [
      { label: 'Today', items: [] },
      { label: 'Yesterday', items: [] },
      { label: 'Previous 7 days', items: [] },
      { label: 'Older', items: [] },
    ];

    for (const conv of conversations) {
      const stamp = new Date(conv.last_message_at || 0).getTime();
      if (!Number.isFinite(stamp) || stamp >= startOfToday) {
        groups[0].items.push(conv);
      } else if (stamp >= startOfYesterday) {
        groups[1].items.push(conv);
      } else if (stamp >= sevenDaysAgo) {
        groups[2].items.push(conv);
      } else {
        groups[3].items.push(conv);
      }
    }
    return groups.filter((g) => g.items.length > 0);
  }, [conversations]);

  // Smooth auto-height composer like ChatGPT
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [composer, tab]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  // Online / offline listeners
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      stopWafulaSpeech();
      speechRecRef.current?.stop?.();
    };
  }, []);

  // Persist draft locally
  useEffect(() => {
    saveWafulaDraft(draftScope, composer);
  }, [draftScope, composer]);

  // Initial overview fetch
  const refreshOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await wafulaApi.getOverview();
      if (data && typeof data === 'object' && data.providerStatus) {
        setOverview(data);
        setBackendUnavailable(false);
        setConversations(Array.isArray(data.recentConversations) ? data.recentConversations : []);
        setAchievements(Array.isArray(data.achievements) ? data.achievements : []);
      } else {
        setOverview(null);
        setBackendUnavailable(true);
      }
    } catch {
      setOverview(null);
      setBackendUnavailable(true);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  // Load tab data lazily
  useEffect(() => {
    if (tab === 'chat') {
      wafulaApi
        .listConversations(historyQuery)
        .then((r) => {
          if (Array.isArray(r?.conversations)) setConversations(r.conversations);
        })
        .catch(() => {});
    } else if (tab === 'library') {
      wafulaApi
        .listSaved()
        .then((r) => {
          if (Array.isArray(r?.saved)) setSavedItems(r.saved);
        })
        .catch(() => {});
      wafulaApi
        .listDocuments()
        .then((r) => {
          if (Array.isArray(r?.documents)) setDocuments(r.documents);
        })
        .catch(() => {});
    } else if (tab === 'tools' && !isStaff) {
      wafulaApi
        .getProgress()
        .then((r) => {
          if (r?.summary && typeof r.summary === 'object') setProgressStats(r.summary);
        })
        .catch(() => {});
      wafulaApi
        .getAchievements()
        .then((r) => {
          if (Array.isArray(r?.achievements)) setAchievements(r.achievements);
        })
        .catch(() => {});
    } else if (tab === 'career') {
      wafulaApi
        .getCareerPathways()
        .then((r) => {
          if (Array.isArray(r?.pathways)) setPathways(r.pathways);
        })
        .catch(() => {});
    }
  }, [tab, historyQuery, isStaff]);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, tab]);

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    submitLockRef.current = false;
    setMascotState('idle');
  }, []);

  const requestVisualForMessage = useCallback(
    async (msgId: string, promptText: string) => {
      const cleanPrompt = promptText.trim();
      if (!cleanPrompt) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, imageLoading: true, imageError: null, imagePrompt: cleanPrompt }
            : m
        )
      );
      const res = await wafulaApi.generateImage({
        prompt: cleanPrompt,
        aspectRatio: '4:3',
        subject,
        gradeLevel,
      });
      if (!res.ok || !res.image) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  imageLoading: false,
                  imageError: res.error || 'Wafula could not generate that visual right now.',
                }
              : m
          )
        );
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                imageLoading: false,
                imageError: null,
                images: [res.image!],
              }
            : m
        )
      );
    },
    [subject, gradeLevel]
  );

  const toggleVoiceDictation = useCallback(() => {
    if (isListening) {
      speechRecRef.current?.stop?.();
      speechRecRef.current = null;
      setIsListening(false);
      return;
    }
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      showToast('Voice typing is not supported in this browser.');
      return;
    }
    try {
      const recognition = new Rec();
      recognition.lang = language === 'sw' ? 'sw-KE' : 'en-KE';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript?.trim();
        if (transcript) {
          setComposer((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => {
        setIsListening(false);
        speechRecRef.current = null;
        showToast('Could not hear your microphone clearly. Check mic permissions and try again.');
      };
      recognition.onend = () => {
        setIsListening(false);
        speechRecRef.current = null;
      };
      speechRecRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      speechRecRef.current = null;
      showToast('Could not start voice input right now.');
    }
  }, [isListening, language, showToast]);

  const handleSend = useCallback(
    async (promptOverride?: string, modeOverride?: WafulaMode) => {
      const text = (promptOverride ?? composer).trim();
      if (!text || submitLockRef.current) return;
      if (isOffline) {
        setErrorMsg('You are offline. Your draft is saved on this device—send again once connected.');
        setMascotState('error');
        return;
      }

      const activeMode = modeOverride ?? mode;
      setTab('chat');
      setErrorMsg('');
      setSending(true);
      submitLockRef.current = true;
      setAutoModeBadge(null);
      setMascotState(
        activeMode === 'research'
          ? 'researching'
          : activeMode === 'teacher' || activeMode === 'admin'
            ? 'teacher_assistance'
            : activeMode === 'visual'
              ? 'discovery'
              : 'thinking'
      );

      const userMsgId = `u_${Date.now()}`;
      const assistantMsgId = `a_${Date.now() + 1}`;
      const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
      let visualTriggered = false;

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', content: text, createdAt: new Date().toISOString() },
        { id: assistantMsgId, role: 'assistant', content: '', createdAt: new Date().toISOString() },
      ]);
      if (!promptOverride) setComposer('');

      if (activeMode === 'visual') {
        visualTriggered = true;
        void requestVisualForMessage(assistantMsgId, text);
      }

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamWafulaChat(
          {
            message: text,
            mode: activeMode,
            subject,
            gradeLevel,
            language,
            conversationId: activeConversationId,
            history: historyPayload,
            socraticHints: activeMode === 'learner' || activeMode === 'conversation',
            attachmentText: attachment?.text,
            attachmentName: attachment?.name,
          },
          {
            onMeta: (meta) => {
              if (meta.conversationId) setActiveConversationId(meta.conversationId);
              if (meta.inferredMode) setAutoModeBadge(meta.inferredMode);
              if (meta.safeguarding && meta.safeguarding.level >= 2) {
                setMascotState('encouraging');
              }
              if (meta.suggestImage && !visualTriggered) {
                visualTriggered = true;
                void requestVisualForMessage(assistantMsgId, text);
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        inferredMode: meta.inferredMode ?? m.inferredMode,
                        sourceMode: meta.sourceMode,
                        sourceNotice: meta.sourceNotice,
                        citations: meta.citations,
                        safeguarding: meta.safeguarding ?? null,
                      }
                    : m
                )
              );
            },
            onDelta: (chunk) => {
              setMascotState(
                activeMode === 'teacher' || activeMode === 'admin' ? 'teacher_assistance' : 'explaining'
              );
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m))
              );
            },
            onDone: (done) => {
              if (done.conversationId) setActiveConversationId(done.conversationId);
              if (done.inferredMode) setAutoModeBadge(done.inferredMode);
              setMascotState(done.mascotState ?? 'discovery');
              if (done.suggestImage && !visualTriggered) {
                visualTriggered = true;
                void requestVisualForMessage(assistantMsgId, text);
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: done.reply || m.content,
                        inferredMode: done.inferredMode ?? m.inferredMode,
                        providerKey: done.providerKey,
                        model: done.model,
                        sourceMode: done.sourceMode ?? m.sourceMode,
                        sourceNotice: done.sourceNotice ?? m.sourceNotice,
                        citations: done.citations ?? m.citations,
                        safeguarding: done.safeguarding ?? m.safeguarding,
                      }
                    : m
                )
              );
              setAttachment(null);
              wafulaApi
                .listConversations(historyQuery)
                .then((r) => {
                  if (Array.isArray(r?.conversations)) setConversations(r.conversations);
                })
                .catch(() => {});
            },
            onError: (err) => {
              setErrorMsg(err.error);
              setMascotState('error');
              setMessages((prev) => prev.filter((m) => !(m.id === assistantMsgId && !m.content && !m.images?.length)));
            },
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Something went wrong reaching Wafula.');
          setMascotState('error');
        }
      } finally {
        setSending(false);
        submitLockRef.current = false;
        abortRef.current = null;
      }
    },
    [
      composer,
      isOffline,
      mode,
      messages,
      subject,
      gradeLevel,
      language,
      activeConversationId,
      attachment,
      historyQuery,
      requestVisualForMessage,
    ]
  );

  const openConversation = async (conv: WafulaConversationSummary) => {
    setActiveConversationId(conv.id);
    setMode(conv.mode);
    setSubject(conv.subject || '');
    setGradeLevel(conv.grade_level || '');
    setTab('chat');
    try {
      const data = await wafulaApi.getConversation(conv.id);
      setMessages(
        (data.messages ?? []).map((row) => ({
          id: String(row.id ?? Math.random()),
          role: row.role === 'user' ? 'user' : 'assistant',
          content: String(row.content ?? ''),
          mascotState: (row.mascot_state as WafulaMascotState) || undefined,
          sourceMode: typeof row.source_mode === 'string' ? row.source_mode : undefined,
          citations: Array.isArray(row.citations) ? (row.citations as WafulaChatMessage['citations']) : undefined,
          createdAt: String(row.created_at ?? new Date().toISOString()),
        }))
      );
      setMascotState('explaining');
    } catch {
      showToast('Could not load conversation messages.');
    }
  };

  const handleAttachmentSelect = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File must be 10 MB or smaller.');
      return;
    }
    const isTextLike =
      file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(file.name);
    let extracted = '';
    if (isTextLike) {
      extracted = (await file.text()).slice(0, 3500);
    }
    setAttachment({ name: file.name, text: extracted });
    showToast(isTextLike ? `Attached ${file.name} for context.` : `Attached ${file.name} (metadata only — text extraction needs server parser).`);
  };

  const handleDocumentUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File exceeds the 10 MB limit.');
      return;
    }
    const isTextLike = file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(file.name);
    const extractedText = isTextLike ? (await file.text()).slice(0, 28_000) : '';
    try {
      const res = await wafulaApi.uploadDocument({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        extractedText,
        subject,
        gradeLevel,
        visibility: isStaff ? 'school' : 'private',
      });
      if (res.migrationRequired) {
        showToast('Run the Wafula SQL migration in Supabase to store documents.');
      } else if (res.ok) {
        showToast(`Uploaded ${file.name} (${res.chunkCount ?? 0} RAG chunks indexed).`);
        wafulaApi
          .listDocuments()
          .then((r) => {
            if (Array.isArray(r?.documents)) setDocuments(r.documents);
          })
          .catch(() => {});
      } else {
        showToast(res.error || 'Could not upload document.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleSaveMessage = async (msg: WafulaChatMessage) => {
    try {
      const cleanTitle = stripMarkdownForPlainText(msg.content).slice(0, 60).replace(/\n/g, ' ').trim();
      const res = await wafulaApi.saveResponse({
        conversationId: activeConversationId,
        title: cleanTitle || 'Wafula note',
        content: msg.content,
        category: mode === 'teacher' ? 'lesson_plan' : mode === 'research' ? 'research' : 'revision',
        subject,
        gradeLevel,
        citations: msg.citations,
      });
      if (res.migrationRequired) {
        showToast('Apply the Wafula SQL migration to save answers permanently.');
      } else {
        showToast('Saved to your Wafula library.');
      }
    } catch {
      showToast('Could not save answer right now.');
    }
  };

  const mascotSpec = resolveWafulaMascotSpec(mascotState);
  const firstName = String(profile?.name ?? '').trim().split(/\s+/)[0] || 'friend';
  const backHomePath = isStaff ? '/teach' : '/learn';

  return (
    <div className="space-y-4 px-3 py-3 sm:px-5 sm:py-4 pb-8 max-w-[1640px] mx-auto w-full">
      {/* Compact Hero Header */}
      <GlassCard padding="md" className="bg-gradient-to-br from-[#eef6ff] via-white to-[#fff8e7] border-[#cde3ff]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={backHomePath}
              aria-label="Back to workspace"
              title="Back to workspace"
              className="h-9 w-9 rounded-xl border border-[var(--mh-line)] bg-white/90 text-[var(--mh-navy)] inline-flex items-center justify-center hover:bg-sky-50 shrink-0 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <WafulaAvatar size={60} state={mascotState} showStateBadge animated={sending} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold text-[var(--mh-navy)]">
                  Wafula AI
                </h1>
                <span className="inline-flex items-center rounded-full bg-sky-100 text-sky-800 px-2 py-0.5 text-[10.5px] font-bold">
                  {mascotSpec.label}
                </span>
                {isAdmin && (
                  <Link
                    to="/teach/wafula-admin"
                    className="inline-flex items-center rounded-full bg-[#0d1b5e]/8 text-[#0d1b5e] px-2.5 py-0.5 text-[10.5px] font-bold hover:bg-[#0d1b5e]/15"
                  >
                    Admin Controls
                  </Link>
                )}
              </div>
              <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                A Smarter Way to Learn. A Better Way to Teach.
              </p>
              <p className="text-[11px] font-medium text-sky-800 mt-0.5">{mascotSpec.caption}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value === 'sw' ? 'sw' : 'en')}
              aria-label="Language"
              className="rounded-xl border border-[var(--mh-line)] bg-white px-2.5 py-1.5 text-xs font-bold text-[var(--mh-navy)]"
            >
              <option value="en">English</option>
              <option value="sw">Kiswahili</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setActiveConversationId(null);
                setMessages([]);
                setMascotState('greeting');
                setTab('chat');
              }}
              className="btn-primary !min-h-[36px] !px-3 !text-xs !rounded-xl inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Chat
            </button>
          </div>
        </div>

        {/* Honest Status Banners */}
        {isOffline && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
            <WifiOff className="h-4 w-4 shrink-0" />
            Offline mode — your draft is saved on this device and ready when you reconnect.
          </div>
        )}
        {backendUnavailable && !isOffline && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              Wafula live AI service could not be reached on this address. Please try again in a moment.
            </span>
            <button
              type="button"
              onClick={() => void refreshOverview()}
              className="rounded-lg bg-amber-100 hover:bg-amber-200 px-2.5 py-1 text-[11px] font-bold text-amber-950 transition-colors"
            >
              Retry
            </button>
          </div>
        )}
        {overview && overview.providerStatus && !overview.providerStatus.configured && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            No AI API key is configured on the server yet. Add GEMINI_API_KEY, GROQ_API_KEY, or OPENAI_API_KEY in Settings → Secrets.
          </div>
        )}
        {overview?.migrationRequired && (
          <div className="mt-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] font-semibold text-sky-900">
            Live chat works now. To persist history, saved notes, documents, and badges in Supabase, run{' '}
            <code className="font-mono font-bold">supabase/migrations/20261219_wafula_ai_platform.sql</code>.
          </div>
        )}
      </GlassCard>

      {/* Focused Workspace Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'tools', label: isStaff ? 'Teacher Tools' : 'Progress', icon: isStaff ? GraduationCap : Award },
            { id: 'library', label: 'Saved & Docs', icon: BookOpen },
            { id: 'career', label: 'Career', icon: Compass },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-extrabold font-[var(--font-head)] transition-all ${
                active
                  ? 'bg-[#0029b7] text-white shadow-[0_8px_20px_-10px_rgba(0,41,183,0.45)]'
                  : 'bg-white/90 text-[var(--mh-navy)] border border-[var(--mh-line)] hover:bg-sky-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Inline Toast */}
      {toastMsg && (
        <div className="rounded-xl bg-[#0d1b5e] text-white px-3.5 py-2 text-xs font-bold shadow-md">
          {toastMsg}
        </div>
      )}

      {/* TAB: HOME */}
      {tab === 'home' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <GlassCard padding="md" className="space-y-3">
              <p className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)]">
                Habari {firstName}! What shall we work on?
              </p>
              <div className="flex gap-2">
                <input
                  value={composer}
                  onChange={(e) => setComposer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={isStaff ? 'Ask Wafula to draft a CBC lesson plan, exam, or notes…' : 'Ask Wafula about a lesson, homework hint, or research topic…'}
                  className="flex-1 rounded-2xl border border-[var(--mh-line)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--mh-navy)] focus:outline-none focus:border-[#0029b7]"
                />
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!composer.trim() || sending}
                  className="btn-primary !rounded-2xl !px-4"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {(isStaff ? TEACHER_TEMPLATES.slice(0, 4) : LEARNER_STARTERS).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      void handleSend(
                        item.prompt,
                        'mode' in item && item.mode ? item.mode : isStaff ? 'teacher' : 'learner'
                      )
                    }
                    className="text-left rounded-2xl border border-[var(--mh-line)] bg-sky-50/60 dark:bg-slate-800/60 hover:bg-sky-100/70 dark:hover:bg-slate-800 p-3 transition-colors"
                  >
                    <p className="font-[var(--font-head)] text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#0029b7] dark:text-sky-300 shrink-0" />
                      {item.label}
                    </p>
                    <p className="text-[11px] font-medium text-[var(--mh-muted)] dark:text-slate-400 line-clamp-2 mt-1">
                      {'subtitle' in item ? String(item.subtitle) : String(item.prompt)}
                    </p>
                  </button>
                ))}
              </div>
            </GlassCard>

            <GlassCard padding="md" className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  Recent Conversations
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('chat')}
                  className="text-xs font-bold text-[#0029b7]"
                >
                  Open Chat
                </button>
              </div>
              {loadingOverview ? (
                <p className="text-xs text-[var(--mh-muted)]">Loading recent sessions…</p>
              ) : conversations.length === 0 ? (
                <p className="text-xs text-[var(--mh-muted)]">
                  Your recent Wafula chats will appear here once you start a conversation.
                </p>
              ) : (
                <div className="divide-y divide-[var(--mh-line)]">
                  {conversations.slice(0, 4).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void openConversation(c)}
                      className="w-full py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-50/60 rounded-xl px-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[var(--mh-navy)] truncate">{c.title}</p>
                        <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] capitalize">
                          {c.mode} {c.subject ? `· ${c.subject}` : ''}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold text-sky-700 shrink-0">Resume</span>
                    </button>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>

          <div className="space-y-4">
            <GlassCard padding="md" className="space-y-3">
              <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Quick Snapshot
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-sky-50 p-3">
                  <p className="text-[10.5px] font-bold text-sky-800">Saved Notes</p>
                  <p className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
                    {overview?.savedCount ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl bg-amber-50 p-3">
                  <p className="text-[10.5px] font-bold text-amber-800">Badges</p>
                  <p className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
                    {achievements.length}
                  </p>
                </div>
              </div>
              <div className="text-[11px] font-semibold text-[var(--mh-muted)] space-y-1">
                <p>
                  Research grounding:{' '}
                  <span className="text-[var(--mh-navy)] font-bold">
                    {overview?.providerStatus?.liveSearchConfigured ? 'Live web + School KB' : 'AI knowledge + School KB'}
                  </span>
                </p>
              </div>
              <Link
                to="/wafula"
                className="block text-center rounded-xl border border-[var(--mh-line)] bg-white py-2 text-xs font-extrabold text-[#0029b7] hover:bg-sky-50"
              >
                Open Public Library Mode
              </Link>
            </GlassCard>
          </div>
        </div>
      )}

      {/* TAB: CHAT — ChatGPT-style two-pane reading canvas */}
      {tab === 'chat' && (
        <div className="relative flex h-[calc(100dvh-225px)] min-h-[580px] rounded-[24px] border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-[0_14px_40px_-24px_rgba(15,23,42,0.18)] overflow-hidden">
          {/* Mobile History Drawer Backdrop */}
          {mobileHistoryOpen && (
            <div
              className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-xs lg:hidden"
              onClick={() => setMobileHistoryOpen(false)}
              aria-hidden="true"
            />
          )}

          {/* Collapsible Conversation Sidebar */}
          <aside
            className={`${
              mobileHistoryOpen
                ? 'fixed inset-y-0 left-0 z-50 flex w-[276px] shadow-2xl'
                : 'hidden'
            } ${
              sidebarOpen ? 'lg:relative lg:flex lg:w-[260px] lg:shadow-none' : 'lg:hidden'
            } flex-col shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 bg-[#f8f9fb] dark:bg-slate-900/95`}
          >
            <div className="p-3 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveConversationId(null);
                    setMessages([]);
                    setMascotState('greeting');
                    setMobileHistoryOpen(false);
                    composerRef.current?.focus();
                  }}
                  className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 border border-slate-200/90 dark:border-slate-700/80 inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100 transition-colors"
                >
                  <SquarePen className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                  <span>New chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileHistoryOpen(false)}
                  aria-label="Close chat history"
                  className="lg:hidden h-9 w-9 rounded-xl inline-flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-white/90 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-2.5 h-9">
                <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search chats…"
                  className="w-full text-xs bg-transparent border-0 p-0 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-0"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-4">
              {groupedConversations.length === 0 ? (
                <p className="text-[11.5px] text-slate-400 dark:text-slate-500 px-2.5 py-6 text-center leading-relaxed">
                  Your chats will appear here once you start a conversation.
                </p>
              ) : (
                groupedConversations.map((group) => (
                  <div key={group.label} className="space-y-0.5">
                    <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {group.label}
                    </p>
                    {group.items.map((c) => {
                      const active = activeConversationId === c.id;
                      return (
                        <div
                          key={c.id}
                          className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 transition-colors ${
                            active
                              ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-950 dark:text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              void openConversation(c);
                              setMobileHistoryOpen(false);
                            }}
                            className="flex-1 min-w-0 text-left py-0.5"
                          >
                            <p className="text-[12.5px] font-medium truncate">{c.title}</p>
                          </button>
                          <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                            <button
                              type="button"
                              aria-label="Rename conversation"
                              onClick={() => {
                                setRenameTarget(c);
                                setRenameValue(c.title);
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-white/80 dark:hover:bg-slate-700"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete conversation"
                              onClick={() => setDeleteTarget(c)}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Main Reading Canvas */}
          <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-950">
            {/* Quiet Slim Chat Header */}
            <div className="px-3 sm:px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setMobileHistoryOpen(true);
                    } else {
                      setSidebarOpen((v) => !v);
                    }
                  }}
                  aria-label="Toggle chat history"
                  title="Chat history"
                  className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
                >
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                </button>

                <div
                  className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 overflow-x-auto max-w-full no-scrollbar"
                  role="tablist"
                  aria-label="Wafula mode"
                >
                  {(
                    [
                      { id: 'conversation', label: 'Chat', show: true },
                      { id: 'learner', label: 'Tutor', show: true },
                      { id: 'visual', label: 'Visual', show: true },
                      { id: 'research', label: 'Research', show: true },
                      { id: 'creative', label: 'Creative', show: true },
                      { id: 'career', label: 'Career', show: true },
                      { id: 'teacher', label: 'Teacher', show: isStaff },
                      { id: 'admin', label: 'Admin', show: isAdmin },
                    ] as const
                  )
                    .filter((m) => m.show)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        role="tab"
                        aria-selected={mode === m.id}
                        onClick={() => setMode(m.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                          mode === m.id
                            ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                </div>
                {autoModeBadge && autoModeBadge !== mode && (
                  <span className="hidden xl:inline text-[11px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                    · Auto: {MODE_DISPLAY_LABELS[autoModeBadge] || autoModeBadge}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowChatContext((v) => !v)}
                  title="Subject & grade"
                  aria-label="Toggle subject and grade"
                  className={`h-9 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                    showChatContext || subject || gradeLevel
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline text-[11.5px]">
                    {subject || gradeLevel
                      ? [subject, gradeLevel].filter(Boolean).join(' · ').slice(0, 22)
                      : 'Context'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveConversationId(null);
                    setMessages([]);
                    setMascotState('greeting');
                    composerRef.current?.focus();
                  }}
                  title="New chat"
                  aria-label="Start new chat"
                  className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors lg:hidden"
                >
                  <SquarePen className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {showChatContext && (
              <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-900 bg-slate-50/70 dark:bg-slate-900/40 shrink-0">
                <div className="max-w-[760px] mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Subject or learning area (optional)"
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                  />
                  <input
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    placeholder="Grade / level (e.g. Grade 8)"
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                  />
                </div>
              </div>
            )}

            {/* Open Scrollable Messages Stream */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
              <div className="max-w-[760px] mx-auto space-y-6">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-10 sm:py-16 space-y-5">
                    <WafulaAvatar size={68} state={mascotState} showStateBadge animated={sending} />
                    <div className="space-y-1.5 max-w-md">
                      <h3 className="font-[var(--font-head)] text-xl sm:text-[24px] font-semibold tracking-[-0.02em] text-slate-950 dark:text-white">
                        What shall we work on, {firstName}?
                      </h3>
                      <p className="text-[13.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {mode === 'teacher'
                          ? 'Plan lessons, draft assessments, refine rubrics, or talk through a tough classroom idea.'
                          : 'Ask a quick question, unpack a tricky concept, revise for class, or explore CBC pathways.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl text-left pt-1">
                      {(isStaff ? TEACHER_TEMPLATES.slice(0, 4) : LEARNER_STARTERS).map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() =>
                            void handleSend(
                              item.prompt,
                              'mode' in item && item.mode ? item.mode : isStaff ? 'teacher' : 'learner'
                            )
                          }
                          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 p-3.5 text-left transition-colors"
                        >
                          <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                            {item.label}
                          </p>
                          <p className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                            {'subtitle' in item ? String(item.subtitle) : String(item.prompt)}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className="space-y-2.5">
                      {msg.safeguarding && msg.safeguarding.level >= 2 && (
                        <div className="rounded-2xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/90 dark:bg-teal-950/40 p-3.5 text-[13px] text-teal-950 dark:text-teal-100 space-y-1.5 leading-relaxed">
                          <p className="font-semibold flex items-center gap-1.5">
                            <HeartHandshake className="h-4 w-4 text-teal-700 dark:text-teal-300" aria-hidden="true" />
                            Support &amp; Safety Notice
                          </p>
                          <p>{msg.safeguarding.guidanceMessage}</p>
                          {Array.isArray(msg.safeguarding.suggestedSupportContacts) &&
                            msg.safeguarding.suggestedSupportContacts.length > 0 && (
                              <ul className="list-disc pl-5 space-y-0.5">
                                {msg.safeguarding.suggestedSupportContacts.map((c, idx) => (
                                  <li key={idx}>{c}</li>
                                ))}
                              </ul>
                            )}
                        </div>
                      )}

                      {msg.role === 'user' ? (
                        <div className="flex justify-end">
                          <div className="max-w-[82%] sm:max-w-[74%] rounded-[20px] bg-[#f1f3f5] dark:bg-slate-800 px-4 py-3 text-[15px] leading-[1.52] text-slate-900 dark:text-slate-50 whitespace-pre-wrap break-words font-normal">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5 min-w-0">
                          {msg.imageLoading && (
                            <WafulaImageLoadingCard prompt={msg.imagePrompt || ''} />
                          )}
                          {Array.isArray(msg.images) &&
                            msg.images.map((img) => (
                              <WafulaImageCard
                                key={img.id}
                                image={img}
                                onRetry={() =>
                                  msg.imagePrompt
                                    ? void requestVisualForMessage(msg.id, msg.imagePrompt)
                                    : undefined
                                }
                              />
                            ))}
                          {!msg.imageLoading && msg.imageError && (
                            <WafulaImageNoticeCard
                              message={msg.imageError}
                              onRetry={() =>
                                msg.imagePrompt
                                  ? void requestVisualForMessage(msg.id, msg.imagePrompt)
                                  : undefined
                              }
                            />
                          )}

                          {msg.content ? (
                            <WafulaMessageBody
                              content={msg.content}
                              restrictExternalLinks={!isStaff}
                              onOpenSource={(src) => setActiveSource(src)}
                            />
                          ) : (
                            !msg.imageLoading && (
                              <div className="flex items-center gap-1.5 pt-1 text-[13.5px] text-slate-500 dark:text-slate-400">
                                <span>Wafula is replying</span>
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot" />
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-2" />
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400 mh-loader-dot mh-loader-dot-3" />
                              </div>
                            )
                          )}

                          {msg.content && (
                            <div className="flex flex-wrap items-center gap-0.5 pt-0.5 text-slate-400 dark:text-slate-500">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(stripMarkdownForPlainText(msg.content)).then(() => {
                                    setCopiedMsgId(msg.id);
                                    setTimeout(() => setCopiedMsgId((p) => (p === msg.id ? null : p)), 1800);
                                  });
                                }}
                                className="h-8 w-8 min-h-[32px] inline-flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                                title={copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                                aria-label="Copy response"
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (speakingMsgId === msg.id) {
                                    stopWafulaSpeech();
                                    setSpeakingMsgId(null);
                                    return;
                                  }
                                  setSpeakingMsgId(msg.id);
                                  const started = speakWafulaText(msg.content, language, {
                                    onEnd: () => setSpeakingMsgId(null),
                                    onError: () => setSpeakingMsgId(null),
                                  });
                                  if (!started) {
                                    setSpeakingMsgId(null);
                                    showToast('Read aloud is not supported in this browser.');
                                  }
                                }}
                                className={`h-8 w-8 min-h-[32px] inline-flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
                                  speakingMsgId === msg.id
                                    ? 'text-[var(--mh-primary)]'
                                    : 'hover:text-slate-900 dark:hover:text-white'
                                }`}
                                title={speakingMsgId === msg.id ? 'Stop reading' : 'Read aloud'}
                                aria-label={speakingMsgId === msg.id ? 'Stop reading' : 'Read aloud'}
                              >
                                {speakingMsgId === msg.id ? (
                                  <VolumeX className="h-[15px] w-[15px]" aria-hidden="true" />
                                ) : (
                                  <Volume2 className="h-[15px] w-[15px]" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                                  if (lastUser) void handleSend(lastUser.content);
                                }}
                                className="h-8 w-8 min-h-[32px] inline-flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                                title="Regenerate"
                                aria-label="Regenerate response"
                              >
                                <RotateCcw className="h-[14px] w-[14px]" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const plain = stripMarkdownForPlainText(msg.content);
                                  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
                                    void navigator.share({ title: 'Wafula · Mwalimu Hub', text: plain }).catch(() => {});
                                    return;
                                  }
                                  void navigator.clipboard.writeText(plain).then(() => {
                                    setSharedMsgId(msg.id);
                                    setTimeout(() => setSharedMsgId((p) => (p === msg.id ? null : p)), 1800);
                                  });
                                }}
                                className="h-8 w-8 min-h-[32px] inline-flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                                title={sharedMsgId === msg.id ? 'Copied to share' : 'Share'}
                                aria-label="Share response"
                              >
                                {sharedMsgId === msg.id ? (
                                  <Check className="h-[15px] w-[15px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                ) : (
                                  <Share className="h-[14px] w-[14px]" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveMessage(msg)}
                                className="h-8 px-2 min-h-[32px] inline-flex items-center gap-1 rounded-full text-[11.5px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                                title="Save to library"
                              >
                                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Save</span>
                              </button>
                              {isStaff && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    exportWafulaNotePdf({
                                      schoolName: schoolBrand.name,
                                      title: stripMarkdownForPlainText(msg.content).slice(0, 48).replace(/\n/g, ' '),
                                      content: msg.content,
                                    })
                                  }
                                  className="h-8 px-2 min-h-[32px] inline-flex items-center gap-1 rounded-full text-[11.5px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                                  title="Export PDF"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>PDF</span>
                                </button>
                              )}

                              {msg.inferredMode && (
                                <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                  <span aria-hidden="true">· </span>
                                  {MODE_DISPLAY_LABELS[msg.inferredMode] || msg.inferredMode}
                                </span>
                              )}
                              {msg.sourceNotice && (
                                <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                  <span aria-hidden="true">· </span>
                                  {msg.sourceMode === 'live_web'
                                    ? 'Live Web'
                                    : msg.sourceMode === 'knowledge_base'
                                      ? 'School KB'
                                      : msg.sourceMode === 'hybrid'
                                        ? 'Web & KB'
                                        : 'General knowledge'}
                                </span>
                              )}
                            </div>
                          )}

                          {msg.citations && msg.citations.length > 0 && (
                            <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-500 dark:text-slate-400">
                              <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {msg.citations.map((c, idx) => (
                                <span key={idx}>
                                  {idx > 0 && <span aria-hidden="true"> · </span>}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveSource({
                                        title: c.title,
                                        authority: c.authority,
                                        url: c.url,
                                        snippet: c.snippet,
                                        sourceType: c.sourceType,
                                        verifiedDate: c.verifiedDate,
                                      })
                                    }
                                    className="underline decoration-slate-300 dark:decoration-slate-600 underline-offset-2 hover:text-[var(--mh-navy)] dark:hover:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mh-primary)]/40 rounded-sm transition-colors text-left"
                                  >
                                    {c.title} ({c.authority})
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            {/* Bottom Floating ChatGPT-style Composer */}
            <div className="px-3 sm:px-6 pb-3.5 pt-2 bg-white dark:bg-slate-950 shrink-0">
              <div className="max-w-[760px] mx-auto space-y-2">
                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-3.5 py-2 text-xs font-medium text-rose-800 dark:text-rose-200">
                    {errorMsg}
                  </div>
                )}

                {attachment && (
                  <div className="inline-flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="truncate max-w-[260px]">{attachment.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label="Remove attachment"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="flex items-end gap-1.5 rounded-[26px] border border-slate-300/85 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 shadow-[0_6px_24px_-12px_rgba(15,23,42,0.2)] focus-within:border-slate-400 dark:focus-within:border-slate-500 transition-colors">
                  <label
                    className="h-10 w-10 rounded-full inline-flex items-center justify-center cursor-pointer text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white shrink-0 transition-colors"
                    title="Attach TXT, MD, CSV, PDF, or image"
                  >
                    <Paperclip className="h-4 w-4" aria-hidden="true" />
                    <input
                      type="file"
                      className="hidden"
                      accept=".txt,.md,.csv,.pdf,.docx,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => void handleAttachmentSelect(e.target.files?.[0])}
                    />
                  </label>

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      const prompt = composer.trim();
                      if (prompt) {
                        void handleSend(prompt, 'visual');
                      } else {
                        setMode('visual');
                        setComposer('Draw a labelled diagram of ');
                        composerRef.current?.focus();
                      }
                    }}
                    aria-label="Draw educational diagram or illustration"
                    title="Draw a diagram or educational illustration"
                    className={`h-10 w-10 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                      mode === 'visual'
                        ? 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      mode === 'visual'
                        ? 'Describe a diagram or illustration for Wafula to draw…'
                        : mode === 'teacher'
                          ? 'Message Wafula about a lesson, exam, or note…'
                          : 'Ask Wafula anything…'
                    }
                    className="flex-1 min-h-[40px] max-h-[168px] py-2 px-1 bg-transparent border-0 text-[14.75px] leading-[1.5] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none focus:outline-none focus:ring-0"
                  />

                  {speechSupported && (
                    <button
                      type="button"
                      onClick={toggleVoiceDictation}
                      aria-label={isListening ? 'Stop voice input' : 'Speak your message'}
                      title={isListening ? 'Stop listening' : 'Speak your message'}
                      className={`h-10 w-10 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                        isListening
                          ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 animate-pulse'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {isListening ? (
                        <MicOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Mic className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}

                  {sending ? (
                    <button
                      type="button"
                      onClick={stopGeneration}
                      aria-label="Stop generating"
                      className="h-10 w-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 inline-flex items-center justify-center shrink-0 hover:opacity-90 active:scale-95 transition-all"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={!composer.trim()}
                      aria-label="Send message"
                      className={`h-10 w-10 rounded-full inline-flex items-center justify-center shrink-0 transition-all ${
                        !composer.trim()
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 active:scale-95'
                      }`}
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <p className="text-[10.5px] text-center text-slate-400 dark:text-slate-500">
                  Wafula can make mistakes. Verify curriculum references against current KICD designs.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: TEACHER TOOLS OR LEARNER PROGRESS */}
      {tab === 'tools' && (
        isStaff ? (
          <div className="space-y-6">
            <WafulaTeacherGenerators />
            <div className="space-y-2.5">
              <h3 className="font-[var(--font-head)] text-xs font-extrabold uppercase tracking-wide text-[var(--mh-muted)]">
                Quick-Chat Drafting Prompts
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {TEACHER_TEMPLATES.map((tpl) => (
                  <GlassCard key={tpl.id} padding="md" className="flex flex-col justify-between gap-3">
                    <div>
                      <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                        {tpl.label}
                      </p>
                      <p className="text-xs font-medium text-[var(--mh-muted)] mt-0.5">{tpl.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const context = [subject && `Subject: ${subject}`, gradeLevel && `Grade: ${gradeLevel}`].filter(Boolean).join(', ');
                        void handleSend(`${tpl.prompt}${context ? `\n\n${context}` : ''}`, 'teacher');
                      }}
                      className="btn-tonal !rounded-xl !text-xs w-full"
                    >
                      Generate in Chat
                    </button>
                  </GlassCard>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Active Days', value: progressStats.activeDays },
                { label: 'Research Done', value: progressStats.researchCompleted },
                { label: 'Objectives Mastered', value: progressStats.objectivesMastered },
                { label: 'Practice Sets', value: progressStats.problemSetsSolved },
              ].map((stat) => (
                <GlassCard key={stat.label} padding="md">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)]">{stat.label}</p>
                  <p className="font-[var(--font-head)] text-2xl font-extrabold text-[var(--mh-navy)] mt-1">
                    {stat.value}
                  </p>
                </GlassCard>
              ))}
            </div>

            <GlassCard padding="md" className="space-y-3">
              <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Log a Study Reflection
              </h2>
              <div className="flex flex-wrap gap-2">
                <input
                  value={reflectionSubject}
                  onChange={(e) => setReflectionSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold w-40"
                />
                <input
                  value={reflectionTopic}
                  onChange={(e) => setReflectionTopic(e.target.value)}
                  placeholder="What did you master or practice today?"
                  className="flex-1 min-w-[200px] rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-xs font-semibold"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!reflectionTopic.trim()) return;
                    await wafulaApi.logLearningSession({
                      subject: reflectionSubject,
                      topic: reflectionTopic,
                      gradeLevel,
                      sessionMode: 'revision',
                    });
                    setReflectionTopic('');
                    setMascotState('celebrating');
                    showToast('Great job! Study session logged.');
                    wafulaApi
                      .getProgress()
                      .then((r) => {
                        if (r?.summary && typeof r.summary === 'object') setProgressStats(r.summary);
                      })
                      .catch(() => {});
                    wafulaApi
                      .getAchievements()
                      .then((r) => {
                        if (Array.isArray(r?.achievements)) setAchievements(r.achievements);
                      })
                      .catch(() => {});
                  }}
                  className="btn-primary !rounded-xl !text-xs"
                >
                  Save Session
                </button>
              </div>
            </GlassCard>

            <GlassCard padding="md" className="space-y-3">
              <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Meaningful Milestones &amp; Badges
              </h2>
              {achievements.length === 0 ? (
                <EmptyState
                  icon={Award}
                  title="Your badges will appear here"
                  description="Badges reward research curiosity, reading, problem solving, and consistency—never message volume."
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {achievements.map((a) => (
                    <div key={a.badge_key} className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
                      <p className="font-[var(--font-head)] text-xs font-extrabold text-amber-900">
                        {a.badge_title}
                      </p>
                      <p className="text-[11px] font-medium text-amber-800 mt-0.5">{a.badge_reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        )
      )}

      {/* TAB: SAVED & DOCUMENTS */}
      {tab === 'library' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GlassCard padding="md" className="space-y-3">
            <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Saved Wafula Notes
            </h2>
            {savedItems.length === 0 ? (
              <EmptyState
                icon={Bookmark}
                title="No saved notes yet"
                description="Click the bookmark icon on any Wafula reply to save it here."
              />
            ) : (
              <div className="space-y-2.5">
                {savedItems.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-[var(--mh-line)] bg-white p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-[var(--mh-navy)]">{item.title}</p>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            exportWafulaNotePdf({
                              schoolName: schoolBrand.name,
                              title: item.title,
                              content: item.content,
                            })
                          }
                          className="p-1 text-sky-700 hover:bg-sky-50 rounded"
                          title="Download PDF"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await wafulaApi.deleteSaved(item.id);
                            setSavedItems((prev) => prev.filter((s) => s.id !== item.id));
                          }}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--mh-muted)] line-clamp-3 whitespace-pre-wrap">
                      {stripMarkdownForPlainText(item.content)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                Reference Documents (RAG)
              </h2>
              <label className="cursor-pointer btn-tonal !rounded-xl !text-xs inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" />
                Upload
                <input
                  type="file"
                  className="hidden"
                  accept=".txt,.md,.csv,.pdf,.docx"
                  onChange={(e) => void handleDocumentUpload(e.target.files?.[0])}
                />
              </label>
            </div>
            <p className="text-[11px] font-medium text-[var(--mh-muted)]">
              Upload TXT, MD, or CSV files for instant chunking and citation inside Wafula replies (PDF/DOCX store metadata until server parsing is enabled). Max 10 MB.
            </p>
            {documents.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No documents uploaded"
                description="Uploaded notes help Wafula cite your actual school materials."
              />
            ) : (
              <div className="space-y-2">
                {documents.map((doc) => (
                  <div key={doc.id} className="rounded-xl border border-[var(--mh-line)] bg-white p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[var(--mh-navy)] truncate">{doc.file_name}</p>
                      <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                        {doc.processing_status} · {doc.chunk_count} chunks · {doc.visibility}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await wafulaApi.deleteDocument(doc.id);
                        setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
                      }}
                      className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* TAB: CAREER EXPLORER */}
      {tab === 'career' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {pathways.map((p) => (
              <GlassCard key={p.id} padding="md" className="space-y-2.5">
                <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  {p.pathway}
                </h3>
                <p className="text-[11px] font-bold text-sky-800">{p.tracks.join(' · ')}</p>
                <p className="text-xs text-[var(--mh-muted)]">
                  <strong className="text-[var(--mh-navy)]">Subjects:</strong> {p.subjects.join(', ')}
                </p>
                <p className="text-xs text-[var(--mh-muted)]">
                  <strong className="text-[var(--mh-navy)]">Careers:</strong> {p.sampleCareers.join(', ')}
                </p>
                <p className="text-[10px] font-semibold text-amber-800 bg-amber-50 rounded-xl p-2">
                  {p.verifiedNote} (Reviewed: {p.lastReviewed})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void handleSend(
                      `Tell me more about the Kenyan CBC ${p.pathway}, subject combinations, and realistic career routes in Kenya.`,
                      'career'
                    )
                  }
                  className="btn-tonal !rounded-xl !text-xs w-full"
                >
                  Ask Wafula About This
                </button>
              </GlassCard>
            ))}
          </div>
          <div className="text-center">
            <Link
              to={isStaff ? '/teach/career' : '/learn/career'}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0029b7] hover:underline"
            >
              <Compass className="h-4 w-4" />
              Open Full Interactive Career Guidance Quiz
            </Link>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-[120] bg-slate-950/35 backdrop-blur-xs flex items-center justify-center p-4">
          <GlassCard padding="md" className="w-full max-w-sm space-y-3">
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Rename Conversation
            </h3>
            <input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full rounded-xl border border-[var(--mh-line)] bg-white px-3 py-2 text-sm text-[var(--mh-navy)]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="btn-tonal !text-xs !rounded-xl">
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!renameValue.trim()) return;
                  await wafulaApi.renameConversation(renameTarget.id, renameValue.trim());
                  setConversations((prev) =>
                    prev.map((c) => (c.id === renameTarget.id ? { ...c, title: renameValue.trim() } : c))
                  );
                  setRenameTarget(null);
                }}
                className="btn-primary !text-xs !rounded-xl"
              >
                Save
              </button>
            </div>
          </GlassCard>
        </div>
      )}

      {/* In-App Source Reader (keeps learners safely inside Mwalimu Hub) */}
      <WafulaSourceReader
        source={activeSource}
        allowExternalOpen={isStaff}
        onClose={() => setActiveSource(null)}
      />

      {/* Delete Confirmation */}
      <ConfirmSheet
        open={Boolean(deleteTarget)}
        title="Delete conversation?"
        description="This permanently removes the selected conversation and its messages."
        confirmLabel="Delete"
        destructive
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await wafulaApi.deleteConversation(deleteTarget.id);
          setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id));
          if (activeConversationId === deleteTarget.id) {
            setActiveConversationId(null);
            setMessages([]);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
