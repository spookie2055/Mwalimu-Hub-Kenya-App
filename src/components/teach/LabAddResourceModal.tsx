import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  Globe,
  GraduationCap,
  HelpCircle,
  Link2,
  ListChecks,
  Lock,
  NotebookPen,
  PlayCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router';
import { useToast } from '../../context/ToastContext';
import { wafulaApi } from '../../lib/wafulaApi';
import { getSafeExternalUrl } from '../../lib/learnHelpers';
import {
  COURSE_CHECKPOINT_QUESTION_COUNT,
  LAB_RESOURCE_TYPES,
  LAB_SUBJECT_OPTIONS,
  LITERATURE_SUGGESTIONS,
  MAX_LAB_PDF_BYTES,
  countPdfPagesFromDataUrl,
  createEmptyCourseCheckpoint,
  createEmptyQuizQuestion,
  extractBooksList,
  extractCourseCheckpoints,
  extractNavigationMode,
  extractNotesText,
  extractObjectivesList,
  extractPdfDataUrl,
  extractRevisionQuiz,
  extractTotalPages,
  getYouTubeVideoId,
  normalizeLabKind,
  type LabAddTab,
  type LabCourseCheckpoint,
  type LabNavigationMode,
  type LabQuizQuestion,
  type LabRevisionQuiz,
} from '../../lib/libraryHelpers';
import { getDefaultReferenceBooks, getSubjectDisplayName } from '../../lib/schemes';
import { supabase } from '../../lib/supabase';
import { formatGradeLabel } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard, SaveButton } from '../ui';

export type PublishDestination = 'staff' | 'school_learners' | 'public_library' | 'both';

export interface LabResourcePayload {
  title: string;
  kind: string;
  subj: string;
  grade: string;
  desc: string;
  notes?: string;
  url: string;
  file: string;
  fileName?: string;
  books: string[];
  learners: boolean;
  publishDestination: PublishDestination;
  publicPricingMode: 'free' | 'paid';
  publicPriceKes: number;
  mode: LabNavigationMode;
  totalPages?: number;
  objectives: string[];
  checkpoints: LabCourseCheckpoint[];
  revisionQuiz?: LabRevisionQuiz | null;
}

interface LabAddResourceModalProps {
  initialTab: LabAddTab;
  initialDoc?: DocRecord<Record<string, unknown>> | null;
  canApproveAsDos?: boolean;
  gradeChoices: ReadonlyArray<string>;
  defaultGrade: string;
  defaultSubj: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: LabResourcePayload) => Promise<void>;
}

const TAB_ITEMS: ReadonlyArray<{ id: LabAddTab; label: string }> = [
  { id: 'upload', label: 'PDF, Video or Link' },
  { id: 'teaching', label: 'Teaching notes' },
  { id: 'learner', label: 'Learner notes' },
  { id: 'literature', label: 'Literature & Fasihi' },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function inferInitialTab(
  initialTab: LabAddTab,
  initialDoc?: DocRecord<Record<string, unknown>> | null
): LabAddTab {
  if (!initialDoc?.body) return initialTab;
  const kind = normalizeLabKind(initialDoc.body.kind, initialDoc.body);
  if (kind === 'Teaching notes') return 'teaching';
  if (kind === 'Learner notes') return 'learner';
  if (kind === 'Literature') return 'literature';
  return 'upload';
}

export function LabAddResourceModal({
  initialTab,
  initialDoc = null,
  canApproveAsDos = false,
  gradeChoices,
  defaultGrade,
  defaultSubj,
  saving,
  onClose,
  onSubmit,
}: LabAddResourceModalProps) {
  const { showError } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initBody = initialDoc?.body ?? null;
  const isEditing = Boolean(initialDoc);

  const initialPdfDataUrl = useMemo(
    () => (initBody ? extractPdfDataUrl(initBody.file) ?? '' : ''),
    [initBody]
  );

  const [activeTab, setActiveTab] = useState<LabAddTab>(() =>
    inferInitialTab(initialTab, initialDoc)
  );
  const [title, setTitle] = useState(() => (initBody?.title ? String(initBody.title) : ''));
  const [kind, setKind] = useState<string>(() => {
    if (initBody) return normalizeLabKind(initBody.kind, initBody);
    return initialTab === 'teaching'
      ? 'Teaching notes'
      : initialTab === 'learner'
      ? 'Learner notes'
      : initialTab === 'literature'
      ? 'Literature'
      : 'Past paper';
  });
  const [grade, setGrade] = useState(() =>
    initBody?.grade ? String(initBody.grade) : defaultGrade || gradeChoices[0] || 'Grade 7'
  );
  const [subj, setSubj] = useState(() =>
    initBody?.subj
      ? String(initBody.subj)
      : initialTab === 'literature'
      ? 'ENG'
      : defaultSubj || 'MAT'
  );
  const [desc, setDesc] = useState(() =>
    typeof initBody?.desc === 'string' ? initBody.desc : ''
  );
  const [notes, setNotes] = useState(() => (initBody ? extractNotesText(initBody) : ''));
  const [url, setUrl] = useState(() =>
    typeof initBody?.url === 'string' ? initBody.url : ''
  );
  const [booksText, setBooksText] = useState(() =>
    initBody ? extractBooksList(initBody.books).join('\n') : ''
  );
  const [pdfDataUrl, setPdfDataUrl] = useState(initialPdfDataUrl);
  const [pdfFileName, setPdfFileName] = useState(() =>
    typeof initBody?.fileName === 'string' ? initBody.fileName : initialPdfDataUrl ? 'Attached PDF' : ''
  );
  const [pdfSizeKb, setPdfSizeKb] = useState<number | null>(() =>
    initialPdfDataUrl ? Math.max(1, Math.round((initialPdfDataUrl.length * 0.75) / 1024)) : null
  );
  const [totalPages, setTotalPages] = useState<number>(() =>
    initBody ? extractTotalPages(initBody, initialPdfDataUrl || null) : 1
  );
  const [readingPdf, setReadingPdf] = useState(false);
  const [publishDestination, setPublishDestination] = useState<PublishDestination>(() => {
    if (initBody?.publishDestination) {
      const d = String(initBody.publishDestination);
      if (d === 'staff' || d === 'school_learners' || d === 'public_library' || d === 'both') return d;
    }
    if (initBody) return initBody.learners === true ? 'school_learners' : 'staff';
    return initialTab === 'learner' || initialTab === 'literature' || initialTab === 'upload'
      ? 'school_learners'
      : 'staff';
  });
  const learners = publishDestination === 'school_learners' || publishDestination === 'both';
  const publishesToPublic = publishDestination === 'public_library' || publishDestination === 'both';
  const [publicPricingMode, setPublicPricingMode] = useState<'free' | 'paid'>(() =>
    initBody?.publicPricingMode === 'paid' ? 'paid' : 'free'
  );
  const [publicPriceKes, setPublicPriceKes] = useState<string>(() =>
    initBody?.publicPriceKes ? String(initBody.publicPriceKes) : '100'
  );
  const [sellerWalletStatus, setSellerWalletStatus] = useState<'loading' | 'none' | 'pending' | 'approved' | 'rejected'>('loading');
  const [taxPercent, setTaxPercent] = useState<number>(15);

  useEffect(() => {
    let alive = true;
    wafulaApi
      .getSellerWalletMe()
      .then((res) => {
        if (!alive) return;
        setTaxPercent(Number(res.taxPercent ?? 15));
        setSellerWalletStatus(res.wallet ? res.wallet.status : 'none');
      })
      .catch(() => {
        if (!alive) return;
        setSellerWalletStatus('none');
      });
    return () => {
      alive = false;
    };
  }, []);

  const setLearners = (enabled: boolean) => {
    setPublishDestination((prev) => {
      if (enabled) return prev === 'public_library' ? 'both' : 'school_learners';
      return prev === 'both' ? 'public_library' : 'staff';
    });
  };

  // Course vs Free navigation & Objectives / Quizzes
  const [mode, setMode] = useState<LabNavigationMode>(() =>
    initBody ? extractNavigationMode(initBody) : 'free'
  );
  const [objectives, setObjectives] = useState<string[]>(() => {
    const existing = initBody ? extractObjectivesList(initBody.objectives) : [];
    return existing.length > 0 ? existing : [''];
  });
  const [checkpoints, setCheckpoints] = useState<LabCourseCheckpoint[]>(() => {
    const existing = initBody ? extractCourseCheckpoints(initBody.checkpoints) : [];
    return existing;
  });
  const [expandedCheckpointId, setExpandedCheckpointId] = useState<string | null>(() => {
    const existing = initBody ? extractCourseCheckpoints(initBody.checkpoints) : [];
    return existing[0]?.id ?? null;
  });

  const initRevisionQuiz = useMemo(
    () => (initBody ? extractRevisionQuiz(initBody.revisionQuiz) : null),
    [initBody]
  );
  const [revisionQuizEnabled, setRevisionQuizEnabled] = useState(() =>
    Boolean(initRevisionQuiz?.enabled && initRevisionQuiz.questions.length > 0)
  );
  const [revisionQuizTitle, setRevisionQuizTitle] = useState(
    () => initRevisionQuiz?.title || 'Personal Revision Quiz'
  );
  const [revisionQuestions, setRevisionQuestions] = useState<LabQuizQuestion[]>(() =>
    initRevisionQuiz?.questions.length ? initRevisionQuiz.questions : []
  );

  // Gemini "Make notes" generator state
  const [genBook, setGenBook] = useState('');
  const [genStrand, setGenStrand] = useState('');
  const [genDetails, setGenDetails] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatedDraftKind, setGeneratedDraftKind] = useState<'teaching' | 'learner' | null>(null);

  const detectedYouTubeId = useMemo(() => getYouTubeVideoId(url), [url]);

  const defaultBookSuggestions = useMemo(() => {
    if (!grade || grade === 'All Grades' || !subj || subj === 'GEN') return [];
    return getDefaultReferenceBooks(grade, subj);
  }, [grade, subj]);

  const subjectChoiceList = useMemo(() => {
    const cleanDefault = defaultSubj.trim().toUpperCase();
    if (
      cleanDefault &&
      !LAB_SUBJECT_OPTIONS.some((opt) => opt.code.toUpperCase() === cleanDefault)
    ) {
      return [{ code: cleanDefault, label: cleanDefault }, ...LAB_SUBJECT_OPTIONS];
    }
    return LAB_SUBJECT_OPTIONS;
  }, [defaultSubj]);

  const hasQuizIncluded =
    (mode === 'course' && checkpoints.length > 0) ||
    (mode === 'free' && revisionQuizEnabled && revisionQuestions.length > 0);

  const handleTabSwitch = (nextTab: LabAddTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'teaching') {
      setKind('Teaching notes');
      if (!isEditing) setLearners(false);
    } else if (nextTab === 'learner') {
      setKind('Learner notes');
      if (!isEditing) setLearners(true);
    } else if (nextTab === 'literature') {
      setKind('Literature');
      if (!isEditing) setLearners(true);
      if (subj !== 'ENG' && subj !== 'KIS') {
        setSubj('ENG');
      }
    } else {
      if (kind === 'Teaching notes' || kind === 'Learner notes' || kind === 'Literature') {
        setKind('Past paper');
      }
    }
  };

  const handleModeSwitch = (nextMode: LabNavigationMode) => {
    setMode(nextMode);
    if (nextMode === 'course') {
      setLearners(true);
      if (checkpoints.length === 0) {
        const defaultAfterPage = Math.max(1, Math.min(totalPages, 2));
        const cp = createEmptyCourseCheckpoint(defaultAfterPage);
        setCheckpoints([cp]);
        setExpandedCheckpointId(cp.id);
      }
    }
  };

  const handlePdfChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      showError('Please choose a PDF (.pdf) file.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_LAB_PDF_BYTES) {
      showError(
        `PDF is ${(file.size / 1024).toFixed(0)} KB. Maximum allowed size is 900 KB.`
      );
      e.target.value = '';
      return;
    }

    setReadingPdf(true);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result.startsWith('data:')) {
        showError('Could not read the selected PDF file.');
        setReadingPdf(false);
        return;
      }
      const normalized = result.startsWith('data:application/pdf')
        ? result
        : result.replace(/^data:[^;]*;/i, 'data:application/pdf;');
      const pages = countPdfPagesFromDataUrl(normalized);
      setPdfDataUrl(normalized);
      setPdfFileName(file.name);
      setPdfSizeKb(Math.max(1, Math.round(file.size / 1024)));
      setTotalPages(pages);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
      }
      setReadingPdf(false);
    };
    reader.onerror = () => {
      showError('Failed to read PDF file.');
      setReadingPdf(false);
    };
    reader.readAsDataURL(file);
  };

  const clearPdf = () => {
    setPdfDataUrl('');
    setPdfFileName('');
    setPdfSizeKb(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const appendBookLine = (bookTitle: string) => {
    const existing = booksText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (existing.some((b) => b.toLowerCase() === bookTitle.toLowerCase())) return;
    setBooksText([...existing, bookTitle].join('\n'));
  };

  // Objectives handlers
  const handleObjectiveChange = (idx: number, value: string) => {
    setObjectives((prev) => prev.map((item, i) => (i === idx ? value : item)));
  };
  const handleAddObjective = () => {
    setObjectives((prev) => [...prev, '']);
  };
  const handleRemoveObjective = (idx: number) => {
    setObjectives((prev) => (prev.length <= 1 ? [''] : prev.filter((_, i) => i !== idx)));
  };

  // Course checkpoints handlers
  const handleAddCheckpoint = () => {
    const lastPage =
      checkpoints.length > 0 ? checkpoints[checkpoints.length - 1].afterPage : 0;
    const suggestedPage = Math.max(1, lastPage + 2);
    const cp = createEmptyCourseCheckpoint(suggestedPage);
    setCheckpoints((prev) => [...prev, cp]);
    setExpandedCheckpointId(cp.id);
    if (totalPages < suggestedPage + 1) {
      setTotalPages(suggestedPage + 1);
    }
  };

  const handleRemoveCheckpoint = (cpId: string) => {
    setCheckpoints((prev) => prev.filter((cp) => cp.id !== cpId));
  };

  const handleUpdateCheckpointMeta = (
    cpId: string,
    patch: Partial<Pick<LabCourseCheckpoint, 'afterPage' | 'title'>>
  ) => {
    setCheckpoints((prev) =>
      prev.map((cp) => (cp.id === cpId ? { ...cp, ...patch } : cp))
    );
  };

  const handleUpdateCheckpointQuestion = (
    cpId: string,
    qIndex: number,
    patch: Partial<LabQuizQuestion>
  ) => {
    setCheckpoints((prev) =>
      prev.map((cp) => {
        if (cp.id !== cpId) return cp;
        const nextQuestions = cp.questions.map((q, idx) =>
          idx === qIndex ? { ...q, ...patch } : q
        );
        return { ...cp, questions: nextQuestions };
      })
    );
  };

  // Optional Free-Navigation Revision Quiz handlers
  const handleToggleRevisionQuiz = (enabled: boolean) => {
    setRevisionQuizEnabled(enabled);
    if (enabled && revisionQuestions.length === 0) {
      setRevisionQuestions([
        createEmptyQuizQuestion(),
        createEmptyQuizQuestion(),
        createEmptyQuizQuestion(),
      ]);
    }
  };

  const handleAddRevisionQuestion = () => {
    setRevisionQuestions((prev) => [...prev, createEmptyQuizQuestion()]);
  };

  const handleRemoveRevisionQuestion = (qIndex: number) => {
    setRevisionQuestions((prev) => prev.filter((_, i) => i !== qIndex));
  };

  const handleUpdateRevisionQuestion = (
    qIndex: number,
    patch: Partial<LabQuizQuestion>
  ) => {
    setRevisionQuestions((prev) =>
      prev.map((q, idx) => (idx === qIndex ? { ...q, ...patch } : q))
    );
  };

  const handleGenerateNotes = async () => {
    const genMode: 'teaching' | 'learner' =
      activeTab === 'learner' ? 'learner' : 'teaching';

    if (!grade || grade === 'All Grades') {
      setGenError('Choose a specific grade before generating notes.');
      return;
    }
    if (!subj || subj === 'GEN') {
      setGenError('Choose a subject before generating notes.');
      return;
    }
    if (!genStrand.trim()) {
      setGenError('Enter a strand or topic to generate notes for.');
      return;
    }

    setGenerating(true);
    setGenError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error('Your session is not active. Please sign in again.');
      }

      const res = await fetch('/api/teachers-lab/generate-notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          mode: genMode,
          grade: formatGradeLabel(grade) || grade,
          subj,
          subjName: getSubjectDisplayName(subj),
          book: genBook.trim(),
          strand: genStrand.trim(),
          details: genDetails.trim(),
        }),
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      let data = (contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : {}) as {
        title?: string;
        desc?: string;
        notes?: string;
        error?: string;
      };

      if (res.status === 405 || res.status === 501 || (!contentType.includes('application/json') && res.status >= 400)) {
        const gradeText = formatGradeLabel(grade) || grade;
        const subjectText = getSubjectDisplayName(subj);
        const prompt =
          genMode === 'learner'
            ? `Write clear Kenyan CBC learner study notes for ${gradeText} ${subjectText}, strand "${genStrand.trim()}"${genBook.trim() ? `, reference book "${genBook.trim()}"` : ''}. ${genDetails.trim() ? `Details: ${genDetails.trim()}.` : ''} Use clean plain headings (no markdown asterisks): 1. Simple explanation, 2. Key idea, 3. Example, 4. Two tasks to try, 5. Homework, 6. KJSEA revision points, 7. References. Never invent page or chapter numbers.`
            : `Write concise Kenyan CBC teaching notes for a teacher teaching ${gradeText} ${subjectText}, strand "${genStrand.trim()}"${genBook.trim() ? `, reference book "${genBook.trim()}"` : ''}. ${genDetails.trim() ? `Details: ${genDetails.trim()}.` : ''} Use clean plain headings (no markdown asterisks): 1. Lesson focus, 2. Key points & common misconceptions, 3. Board example & delivery tip, 4. Quick check questions, 5. References. Never invent page or chapter numbers.`;

        const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('wafula-gemini', {
          body: {
            question: prompt,
            systemInstruction:
              'You are a Kenyan CBC curriculum specialist. Write accurate, classroom-ready notes in clean plain text without markdown asterisks.',
          },
        });
        const reply =
          edgeData && typeof (edgeData as { reply?: unknown }).reply === 'string'
            ? String((edgeData as { reply: string }).reply).trim()
            : '';
        if (edgeErr || !reply) {
          throw new Error(
            'Note generation could not reach the backend API (HTTP 405). You can write or paste notes manually below, or deploy the wafula-gemini Edge Function.'
          );
        }
        data = {
          title: `${gradeText} ${subjectText} — ${genStrand.trim()} (${genMode === 'learner' ? 'Learner Notes' : 'Teaching Notes'})`,
          desc: `${genMode === 'learner' ? 'Learner study notes' : 'Concise teaching notes'} for ${gradeText} ${subjectText}.`,
          notes: reply.replace(/\*\*/g, ''),
        };
      } else if (!res.ok) {
        throw new Error(data.error || `Generation failed (${res.status}).`);
      }

      if (data.title) setTitle(data.title);
      if (typeof data.desc === 'string') setDesc(data.desc);
      if (data.notes) setNotes(data.notes);
      if (genBook.trim()) {
        appendBookLine(genBook.trim());
      }
      setGeneratedDraftKind(genMode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not generate notes.';
      setGenError(msg);
      showError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const validateQuizQuestions = (
    questions: LabQuizQuestion[],
    label: string
  ): LabQuizQuestion[] | null => {
    const cleaned: LabQuizQuestion[] = [];
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      const prompt = q.prompt.trim();
      const options = q.options.map((o) => o.trim()) as [string, string, string, string];
      if (!prompt || options.some((o) => !o)) {
        showError(`${label}: complete Question ${i + 1} prompt and all 4 options.`);
        return null;
      }
      cleaned.push({
        id: q.id,
        prompt,
        options,
        correctIndex: q.correctIndex,
        explanation: q.explanation?.trim() || undefined,
      });
    }
    return cleaned;
  };

  const submitForm = async () => {
    if (!title.trim()) {
      showError('Enter a title for this resource.');
      return;
    }

    const trimmedUrl = url.trim();
    if (trimmedUrl && !getSafeExternalUrl(trimmedUrl)) {
      showError('Enter a valid http:// or https:// link.');
      return;
    }

    if (activeTab === 'upload' && !pdfDataUrl && !trimmedUrl && !notes.trim()) {
      showError('Upload a PDF file (up to 900 KB) or enter a YouTube / web link.');
      return;
    }

    if (
      (activeTab === 'teaching' || activeTab === 'learner') &&
      !notes.trim() &&
      !pdfDataUrl &&
      !trimmedUrl
    ) {
      showError('Write your notes or attach a PDF/link before saving.');
      return;
    }

    if (
      activeTab === 'literature' &&
      !notes.trim() &&
      !booksText.trim() &&
      !pdfDataUrl &&
      !trimmedUrl
    ) {
      showError('Add setbooks, literature notes, or attach a PDF/link.');
      return;
    }

    const cleanedObjectives = objectives.map((o) => o.trim()).filter(Boolean);

    // Validate Course Checkpoints (5 questions per checkpoint)
    let cleanedCheckpoints: LabCourseCheckpoint[] = [];
    if (mode === 'course') {
      if (checkpoints.length === 0) {
        showError('Add at least one bookmarked page checkpoint for a Course resource.');
        return;
      }
      const seenPages = new Set<number>();
      for (let i = 0; i < checkpoints.length; i += 1) {
        const cp = checkpoints[i];
        const pageNum = Math.max(1, Math.floor(Number(cp.afterPage) || 1));
        if (seenPages.has(pageNum)) {
          showError(`Checkpoint page ${pageNum} is duplicated. Choose distinct pages.`);
          return;
        }
        seenPages.add(pageNum);
        if (cp.questions.length !== COURSE_CHECKPOINT_QUESTION_COUNT) {
          showError(
            `${cp.title || `Checkpoint ${i + 1}`} must have exactly ${COURSE_CHECKPOINT_QUESTION_COUNT} questions.`
          );
          setExpandedCheckpointId(cp.id);
          return;
        }
        const validQs = validateQuizQuestions(
          cp.questions,
          cp.title || `Checkpoint (Page ${pageNum})`
        );
        if (!validQs) {
          setExpandedCheckpointId(cp.id);
          return;
        }
        cleanedCheckpoints.push({
          id: cp.id,
          afterPage: pageNum,
          title: cp.title.trim() || `Checkpoint after Page ${pageNum}`,
          questions: validQs,
        });
      }
      cleanedCheckpoints = cleanedCheckpoints.sort((a, b) => a.afterPage - b.afterPage);
      if (cleanedObjectives.length === 0) {
        showError('Add at least one Learning Objective because a quiz is included.');
        return;
      }
    }

    // Validate Optional Revision Quiz for Free Navigation
    let cleanedRevisionQuiz: LabRevisionQuiz | null = null;
    if (mode === 'free' && revisionQuizEnabled) {
      if (revisionQuestions.length === 0) {
        showError('Add at least one revision question or turn off the optional quiz.');
        return;
      }
      const validRevQs = validateQuizQuestions(revisionQuestions, 'Personal Revision Quiz');
      if (!validRevQs) return;
      if (cleanedObjectives.length === 0) {
        showError('Add at least one Learning Objective because a quiz is included.');
        return;
      }
      cleanedRevisionQuiz = {
        enabled: true,
        title: revisionQuizTitle.trim() || 'Personal Revision Quiz',
        questions: validRevQs,
      };
    }

    const resolvedKind =
      activeTab === 'teaching'
        ? 'Teaching notes'
        : activeTab === 'learner'
        ? 'Learner notes'
        : activeTab === 'literature'
        ? 'Literature'
        : kind;

    const books = booksText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const maxCheckpointPage =
      cleanedCheckpoints.length > 0
        ? cleanedCheckpoints[cleanedCheckpoints.length - 1].afterPage + 1
        : 1;

    const parsedPrice = publicPricingMode === 'paid' ? Math.max(0, Number(publicPriceKes) || 0) : 0;
    if (publishesToPublic && publicPricingMode === 'paid') {
      if (parsedPrice < 10) {
        showError('Enter a valid premium price (at least KSh 10) for Public Library access.');
        return;
      }
      if (sellerWalletStatus !== 'approved') {
        showError('Apply for and get an approved Seller Wallet in My Wallet before setting a paid price.');
        return;
      }
    }

    await onSubmit({
      title: title.trim(),
      kind: resolvedKind,
      subj: subj.trim() || 'GEN',
      grade: grade.trim() || 'All Grades',
      desc: desc.trim(),
      notes: notes.trim() || undefined,
      url: trimmedUrl,
      file: pdfDataUrl,
      fileName: pdfFileName || undefined,
      books,
      learners,
      publishDestination,
      publicPricingMode: publishesToPublic ? publicPricingMode : 'free',
      publicPriceKes: publishesToPublic ? parsedPrice : 0,
      mode,
      totalPages: Math.max(totalPages, maxCheckpointPage),
      objectives: cleanedObjectives,
      checkpoints: cleanedCheckpoints,
      revisionQuiz: cleanedRevisionQuiz,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitForm();
  };

  const inputClass = 'w-full !text-sm';

  const saveButtonLabel = isEditing
    ? 'Update resource'
    : activeTab === 'teaching'
    ? 'Save Teaching notes'
    : activeTab === 'learner'
    ? 'Save Learner notes'
    : 'Save';

  return (
    <M3FullScreenPage
      open
      onClose={onClose}
      title={isEditing ? 'Edit Teachers Lab Resource' : 'Add to Teachers Lab'}
      subtitle="Upload PDFs, YouTube lesson videos, objectives, and course checkpoints."
      onSave={() => void submitForm()}
      saveLabel={saveButtonLabel}
      saving={saving}
      saveDisabled={readingPdf || generating}
    >
      <div className="space-y-4">
        {/* Approval Policy Banner */}
        <div
          className={`rounded-[16px] border px-4 py-3 flex items-start gap-2.5 text-xs font-semibold ${
            canApproveAsDos
              ? 'border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
              : 'border-[var(--mh-ae)]/30 bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {canApproveAsDos
              ? 'DOS academic control: You can read your resource and publish it directly to Learners Library.'
              : 'Submitted to Teachers Lab: Only the DOS can read and publish resources for learner access.'}
          </span>
        </div>

        {/* 4 Tabs */}
        <GlassCard
          padding="none"
          className="!rounded-[18px] flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1.5"
        >
          <div role="tablist" aria-label="Resource creation mode" className="flex items-center gap-1.5">
            {TAB_ITEMS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabSwitch(tab.id)}
                  className={`min-h-[46px] px-3.5 rounded-[13px] text-xs font-extrabold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                      : 'text-[var(--mh-muted)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </GlassCard>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Gemini Notes Generator Panel (Teaching notes & Learner notes) */}
          {(activeTab === 'teaching' || activeTab === 'learner') && (
            <GlassCard padding="md" className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    <Sparkles className="h-4 w-4 text-[#d9a21b]" aria-hidden="true" />
                    <span>
                      Generate {activeTab === 'learner' ? 'Learner notes' : 'Teaching notes'} draft
                    </span>
                  </p>
                  <p className="text-[11px] text-[var(--mh-muted)]">
                    {activeTab === 'learner'
                      ? 'Includes simple explanation, key idea, example, two tasks to try, homework, KJSEA revision points, and references.'
                      : 'Concise teacher-facing notes with lesson focus, delivery tips, and quick checks.'}
                  </p>
                </div>

                <div className="max-w-full overflow-x-auto no-scrollbar inline-flex items-center gap-1 p-1 rounded-[14px] bg-[var(--mh-bg)] dark:bg-[#10182e] border border-[var(--mh-line)]">
                  <button
                    type="button"
                    onClick={() => handleTabSwitch('teaching')}
                    className={`min-h-[40px] px-3 rounded-[10px] text-xs font-extrabold whitespace-nowrap transition-colors ${
                      activeTab === 'teaching'
                        ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                        : 'text-[var(--mh-muted)]'
                    }`}
                  >
                    Teaching notes
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabSwitch('learner')}
                    className={`min-h-[40px] px-3 rounded-[10px] text-xs font-extrabold whitespace-nowrap transition-colors ${
                      activeTab === 'learner'
                        ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                        : 'text-[var(--mh-muted)]'
                    }`}
                  >
                    Learner notes
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="mh-label block">Grade</label>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className={inputClass}
                  >
                    <option value="All Grades">All grades</option>
                    {gradeChoices.map((g) => (
                      <option key={g} value={g}>
                        {formatGradeLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="mh-label block">Subject</label>
                  <select
                    value={subj}
                    onChange={(e) => setSubj(e.target.value)}
                    className={inputClass}
                  >
                    <option value="GEN">General / Cross-cutting</option>
                    {subjectChoiceList.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="mh-label block">Book</label>
                  <input
                    type="text"
                    value={genBook}
                    onChange={(e) => setGenBook(e.target.value)}
                    placeholder="e.g. KLB Top Scholar Grade 7"
                    className={inputClass}
                  />
                  {defaultBookSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {defaultBookSuggestions.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setGenBook(b)}
                          className="btn-tonal !min-h-[38px] !px-3 !text-xs"
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="mh-label block">Strand</label>
                  <input
                    type="text"
                    value={genStrand}
                    onChange={(e) => setGenStrand(e.target.value)}
                    placeholder="e.g. Whole numbers & place value"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="mh-label block">
                  Chapter or poem details provided (optional)
                </label>
                <textarea
                  rows={2}
                  value={genDetails}
                  onChange={(e) => setGenDetails(e.target.value)}
                  placeholder="Optional: paste exact chapter points, poem stanzas, or sub-topics to cover."
                  className="w-full !text-sm"
                />
              </div>

              {genError && (
                <div
                  role="alert"
                  className="rounded-[14px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-be)]"
                >
                  {genError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <SaveButton
                  saving={generating}
                  disabled={saving}
                  idleLabel={generatedDraftKind ? 'Regenerate draft' : 'Generate'}
                  savingLabel="Generating..."
                  icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleGenerateNotes()}
                  className="!min-h-[48px] !px-5 !text-sm"
                />
              </div>
            </GlassCard>
          )}

          {/* Draft notice */}
          {generatedDraftKind && (activeTab === 'teaching' || activeTab === 'learner') && (
            <div className="rounded-[16px] border border-[var(--mh-ae)]/30 bg-[var(--mh-ae-bg)] px-4 py-3 flex items-center gap-2 text-xs font-bold text-[var(--mh-ae)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Draft, check before sharing</span>
              <span className="font-semibold opacity-85">
                — review and edit the title, description, and notes below before saving.
              </span>
            </div>
          )}

          {/* Core Details Card */}
          <GlassCard padding="md" className="space-y-4">
            {activeTab === 'literature' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mh-label">Track:</span>
                <button
                  type="button"
                  onClick={() => setSubj('ENG')}
                  className={`min-h-[46px] px-4 rounded-[14px] text-xs font-extrabold whitespace-nowrap transition-colors ${
                    subj === 'ENG'
                      ? 'bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)]'
                      : 'border border-[var(--mh-line)] text-[var(--mh-text)]'
                  }`}
                >
                  English Literature (ENG)
                </button>
                <button
                  type="button"
                  onClick={() => setSubj('KIS')}
                  className={`min-h-[46px] px-4 rounded-[14px] text-xs font-extrabold whitespace-nowrap transition-colors ${
                    subj === 'KIS'
                      ? 'bg-[var(--mh-ee)] text-white shadow-[var(--mh-shadow-sm)]'
                      : 'border border-[var(--mh-line)] text-[var(--mh-text)]'
                  }`}
                >
                  Kiswahili Fasihi (KIS)
                </button>
              </div>
            )}

            {/* Title */}
            <div className="space-y-1.5">
              <label className="mh-label block">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  activeTab === 'literature'
                    ? 'e.g. Bembea ya Maisha — Uchambuzi wa Wahusika'
                    : activeTab === 'teaching'
                    ? 'e.g. Grade 7 Linear Equations Teaching Guide'
                    : activeTab === 'learner'
                    ? 'e.g. Grade 6 Soil Conservation Summary Notes'
                    : 'e.g. Grade 8 Fractions & Ratios Course Module'
                }
                className={inputClass}
              />
            </div>

            {/* Type, Grade, Subject */}
            {(activeTab === 'upload' || activeTab === 'literature') && (
              <div
                className={`grid gap-3 ${
                  activeTab === 'upload' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {activeTab === 'upload' && (
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Resource type</label>
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                      className={inputClass}
                    >
                      {LAB_RESOURCE_TYPES.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="mh-label block">Grade</label>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className={inputClass}
                  >
                    <option value="All Grades">All grades</option>
                    {gradeChoices.map((g) => (
                      <option key={g} value={g}>
                        {formatGradeLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="mh-label block">Subject</label>
                  <select
                    value={subj}
                    onChange={(e) => setSubj(e.target.value)}
                    className={inputClass}
                  >
                    <option value="GEN">General / Cross-cutting</option>
                    {subjectChoiceList.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Description */}
            <div className="space-y-1.5">
              <label className="mh-label block">Description</label>
              <textarea
                rows={2}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Describe what learners or teachers will learn from this resource..."
                className="w-full !text-sm"
              />
            </div>

            {/* Rich Notes Editor */}
            {activeTab !== 'upload' && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 mh-label">
                    <NotebookPen className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
                    <span>
                      {activeTab === 'teaching'
                        ? 'Teaching notes & lesson guide'
                        : activeTab === 'learner'
                        ? 'Learner study notes & key takeaways'
                        : 'Literature / Fasihi analysis & study guide'}
                    </span>
                  </label>

                  {activeTab === 'teaching' && !notes.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setNotes(
                          'Learning Outcomes:\n- \n\nKey Concepts:\n- \n\nClass Activities:\n- \n\nCheck for Understanding:\n- '
                        )
                      }
                      className="btn-tonal !min-h-[42px] !px-3 !text-xs"
                    >
                      Insert outline
                    </button>
                  )}
                  {activeTab === 'literature' && !notes.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setNotes(
                          'Plot Summary:\n\nMain Themes (Maudhui):\n- \n\nCharacters & Traits (Wahusika):\n- \n\nStylistic Devices (Mbinu za Lugha):\n- \n\nSample Essay Questions:\n1. '
                        )
                      }
                      className="btn-tonal !min-h-[42px] !px-3 !text-xs"
                    >
                      Insert analysis outline
                    </button>
                  )}
                </div>

                <textarea
                  rows={6}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    activeTab === 'literature'
                      ? 'Enter synopsis, themes, character traits, stylistic devices, and revision questions...'
                      : 'Write clear structured notes for reading and download...'
                  }
                  className="w-full !text-sm leading-relaxed"
                />
              </div>
            )}

            {/* Setbooks / Reference books */}
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-1.5 mh-label">
                <BookOpen className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
                <span>
                  {activeTab === 'literature'
                    ? 'Setbooks & Fasihi texts (one per line)'
                    : 'Reference books (optional, one per line)'}
                </span>
              </label>
              <textarea
                rows={2}
                value={booksText}
                onChange={(e) => setBooksText(e.target.value)}
                placeholder={
                  activeTab === 'literature'
                    ? 'e.g. Bembea ya Maisha — Timothy Arege'
                    : 'e.g. KLB Top Scholar Grade 7 p. 45'
                }
                className="w-full !text-sm"
              />
              {activeTab === 'literature' && (
                <div className="flex flex-wrap gap-1.5">
                  {LITERATURE_SUGGESTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => appendBookLine(item)}
                      className="btn-tonal !min-h-[38px] !px-3 !text-xs"
                    >
                      + {item}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* PDF Upload & YouTube / Resource Link Input */}
            <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e]/80 p-4 space-y-3.5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 mh-label">
                    <FileUp className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
                    <span>
                      {activeTab === 'upload'
                        ? 'PDF file (opens in-app, up to 900 KB)'
                        : 'Attach PDF (optional, up to 900 KB)'}
                    </span>
                  </span>
                  <span className="num text-[11px] text-[var(--mh-muted)]">
                    Max 900 KB
                  </span>
                </div>

                {pdfDataUrl ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] px-3 py-2 text-xs">
                      <span className="font-bold text-[var(--mh-ee)] truncate">
                        {pdfFileName || 'Attached PDF'}
                        {pdfSizeKb !== null ? ` (${pdfSizeKb} KB)` : ''}
                        {` · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`}
                      </span>
                      <button
                        type="button"
                        onClick={clearPdf}
                        className="min-h-[44px] px-3 rounded-[12px] inline-flex items-center gap-1 text-[var(--mh-be)] font-bold shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="text-xs font-bold text-[var(--mh-muted)]">
                        PDF page count:
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={totalPages}
                        onChange={(e) =>
                          setTotalPages(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                        }
                        className="!w-24 !min-h-[40px] !py-1.5 !text-xs num"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={handlePdfChange}
                      className="block w-full !border-0 !bg-transparent !px-0 !min-h-0 text-xs text-[var(--mh-muted)] file:mr-3 file:min-h-[46px] file:px-4 file:rounded-[14px] file:border file:border-[var(--mh-line)] file:bg-[var(--mh-surface-solid)] dark:file:bg-[#141c2f] file:text-xs file:font-extrabold file:text-[var(--mh-navy)] dark:file:text-[var(--mh-text)] cursor-pointer"
                    />
                    {readingPdf && (
                      <span className="text-xs font-semibold text-[var(--mh-muted)]">
                        Reading PDF...
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-1.5 mh-label">
                  <Link2 className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
                  <span>YouTube video link or web URL (plays in-app)</span>
                </label>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://..."
                  className={inputClass}
                />
                {detectedYouTubeId && (
                  <div className="rounded-[12px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] px-3 py-2 flex items-center gap-2 text-xs font-bold text-[var(--mh-ee)]">
                    <PlayCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      YouTube video detected — learners can play this video inside the app.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Publish Destination: School Lab, School Learners, Public Library, or Both */}
            <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] p-3.5">
              <div className="space-y-0.5">
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Where should this resource be published?
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Choose whether it stays inside your school or also appears in the Public Library (strictly view-only, non-downloadable).
                </p>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {([
                  {
                    id: 'staff' as const,
                    title: 'School Staff Lab only',
                    desc: 'Private to teachers in your school.',
                    icon: Lock,
                  },
                  {
                    id: 'school_learners' as const,
                    title: 'School Learners Library',
                    desc: canApproveAsDos
                      ? 'Published directly to your school learners.'
                      : 'Visible to learners once DOS approves.',
                    icon: GraduationCap,
                  },
                  {
                    id: 'public_library' as const,
                    title: 'Public Library only',
                    desc: 'View-only for everyone (no login to browse).',
                    icon: Globe,
                  },
                  {
                    id: 'both' as const,
                    title: 'Both (School + Public)',
                    desc: 'Your school learners and the Public Library.',
                    icon: ShieldCheck,
                  },
                ]).map((opt) => {
                  const Icon = opt.icon;
                  const active = publishDestination === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPublishDestination(opt.id)}
                      className={`text-left rounded-[14px] border p-3 transition-colors flex items-start gap-2.5 ${
                        active
                          ? 'border-[#1e40af] bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-[var(--mh-line)] hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span
                        className={`h-8 w-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                          active ? 'bg-[#1e40af] text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {opt.title}
                        </p>
                        <p className="text-[11px] font-medium text-[var(--mh-muted)]">{opt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {publishesToPublic && (
                <div className="rounded-[14px] border border-blue-200 bg-blue-50/60 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#1e40af]">
                      Public Library Pricing (View-Only, Money Stays In-App)
                    </span>
                    <div className="inline-flex rounded-lg bg-white border border-blue-200 p-0.5 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setPublicPricingMode('free')}
                        className={`px-3 py-1 rounded-md transition-colors ${
                          publicPricingMode === 'free' ? 'bg-[#1e40af] text-white' : 'text-slate-600'
                        }`}
                      >
                        Free
                      </button>
                      <button
                        type="button"
                        onClick={() => setPublicPricingMode('paid')}
                        className={`px-3 py-1 rounded-md transition-colors ${
                          publicPricingMode === 'paid' ? 'bg-[#1e40af] text-white' : 'text-slate-600'
                        }`}
                      >
                        Premium (Price Tag)
                      </button>
                    </div>
                  </div>

                  {publicPricingMode === 'paid' && (
                    <div className="space-y-2">
                      {sellerWalletStatus === 'approved' ? (
                        <>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="text-xs font-bold text-slate-700">
                              Price to view in Library (KES)
                            </label>
                            <input
                              type="number"
                              min={10}
                              step={1}
                              value={publicPriceKes}
                              onChange={(e) => setPublicPriceKes(e.target.value)}
                              className="w-32 !text-sm !py-1.5 !bg-white"
                              aria-label="Premium price in KES"
                            />
                          </div>
                          {(() => {
                            const gross = Math.max(0, Number(publicPriceKes) || 0);
                            const tax = Math.round(gross * (taxPercent / 100) * 100) / 100;
                            const net = Math.max(0, Math.round((gross - tax) * 100) / 100);
                            return (
                              <p className="text-[11px] font-semibold text-slate-700">
                                Breakdown per sale: Buyer pays <strong>KSh {gross.toFixed(0)}</strong> · Tax/fee ({taxPercent}%): <strong>KSh {tax.toFixed(2)}</strong> · Net to your Seller Wallet: <strong className="text-emerald-700">KSh {net.toFixed(2)}</strong>
                              </p>
                            );
                          })()}
                        </>
                      ) : (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-amber-900 inline-flex items-center gap-1.5">
                            <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {sellerWalletStatus === 'pending'
                              ? 'Your Seller Wallet application is pending approval. Publish as Free or wait for approval.'
                              : 'You need an approved Seller Wallet to set a paid price tag.'}
                          </span>
                          <Link
                            to="/teach/wallet"
                            className="px-3 py-1.5 rounded-lg bg-[#1e40af] text-white text-[11px] font-bold hover:bg-[#1e3a8a]"
                          >
                            Apply in Wallet
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </GlassCard>

          {/* Learning Objectives Card */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                  <ListChecks className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>
                    Learning Objectives{' '}
                    {hasQuizIncluded ? (
                      <span className="text-[var(--mh-be)]">*</span>
                    ) : (
                      <span className="text-xs font-semibold text-[var(--mh-muted)]">(optional)</span>
                    )}
                  </span>
                </p>
                <p className="text-xs text-[var(--mh-muted)]">
                  {hasQuizIncluded
                    ? 'Required whenever a course checkpoint or revision quiz is included.'
                    : 'Clear outcomes help learners focus while reading or watching.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddObjective}
                className="btn-tonal !min-h-[42px] !px-3 !text-xs inline-flex items-center gap-1"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add objective</span>
              </button>
            </div>

            <div className="space-y-2">
              {objectives.map((obj, idx) => (
                <div key={`obj-${idx}`} className="flex items-center gap-2">
                  <span className="num text-xs font-extrabold text-[var(--mh-muted)] w-6 text-right shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={obj}
                    onChange={(e) => handleObjectiveChange(idx, e.target.value)}
                    placeholder="e.g. Solve linear equations with one unknown"
                    className="flex-1 !text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveObjective(idx)}
                    aria-label={`Remove objective ${idx + 1}`}
                    className="min-h-[44px] min-w-[44px] rounded-[12px] text-[var(--mh-muted)] hover:text-[var(--mh-be)] inline-flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Navigation Mode & Assessments Card */}
          <GlassCard padding="md" className="space-y-4">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                <GraduationCap className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>Navigation & Quiz Mode</span>
              </p>
              <p className="text-xs text-[var(--mh-muted)]">
                Choose whether learners browse freely or complete a 5-question quiz at bookmarked PDF pages.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleModeSwitch('free')}
                className={`min-h-[64px] p-3.5 rounded-[16px] border text-left transition-all ${
                  mode === 'free'
                    ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)]/60 dark:bg-[#19284f]'
                    : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f]'
                }`}
              >
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                  Free navigation
                </p>
                <p className="text-xs text-[var(--mh-muted)] mt-0.5">
                  No quiz prompt blocks reading. Optional quiz available for personal revision.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleModeSwitch('course')}
                className={`min-h-[64px] p-3.5 rounded-[16px] border text-left transition-all ${
                  mode === 'course'
                    ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)]/60 dark:bg-[#19284f]'
                    : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f]'
                }`}
              >
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                  Course (bookmarked checkpoints)
                </p>
                <p className="text-xs text-[var(--mh-muted)] mt-0.5">
                  Place 5-question quizzes on PDF pages so learners unlock later pages as they pass.
                </p>
              </button>
            </div>

            {mode === 'course' ? (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Bookmarked PDF Checkpoints ({checkpoints.length})
                    </p>
                    <p className="text-[11px] text-[var(--mh-muted)]">
                      Each checkpoint pauses at the bookmarked page with a 5-question quiz covering content above it.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCheckpoint}
                    className="btn-primary !min-h-[44px] !px-3.5 !text-xs inline-flex items-center gap-1.5"
                  >
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                    <span>Add checkpoint</span>
                  </button>
                </div>

                {checkpoints.map((cp, cpIdx) => {
                  const isExpanded = expandedCheckpointId === cp.id;
                  const completedQs = cp.questions.filter(
                    (q) => q.prompt.trim() && q.options.every((o) => o.trim())
                  ).length;

                  return (
                    <div
                      key={cp.id}
                      className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e]/85 overflow-hidden"
                    >
                      <div className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCheckpointId(isExpanded ? null : cp.id)
                          }
                          className="flex-1 min-w-0 flex items-center gap-2.5 text-left min-h-[44px]"
                        >
                          <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-primary)] text-white inline-flex items-center justify-center shrink-0">
                            <Bookmark className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                              {cp.title || `Checkpoint ${cpIdx + 1}`}
                            </p>
                            <p className="text-xs text-[var(--mh-muted)] num">
                              Bookmarked after Page {cp.afterPage} · {completedQs}/
                              {COURSE_CHECKPOINT_QUESTION_COUNT} questions ready
                            </p>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-[var(--mh-muted)] shrink-0" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-[var(--mh-muted)] shrink-0" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveCheckpoint(cp.id)}
                          aria-label={`Remove checkpoint ${cpIdx + 1}`}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] inline-flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="px-3.5 pb-4 pt-2 border-t border-[var(--mh-line)] space-y-3.5">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <label className="mh-label block">
                                Bookmark after PDF page
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={Math.max(500, totalPages)}
                                value={cp.afterPage}
                                onChange={(e) =>
                                  handleUpdateCheckpointMeta(cp.id, {
                                    afterPage: Math.max(
                                      1,
                                      Math.floor(Number(e.target.value) || 1)
                                    ),
                                  })
                                }
                                className="w-full !text-sm num"
                              />
                            </div>

                            <div className="sm:col-span-2 space-y-1">
                              <label className="mh-label block">Checkpoint title</label>
                              <input
                                type="text"
                                value={cp.title}
                                onChange={(e) =>
                                  handleUpdateCheckpointMeta(cp.id, {
                                    title: e.target.value,
                                  })
                                }
                                placeholder={`Checkpoint after Page ${cp.afterPage}`}
                                className="w-full !text-sm"
                              />
                            </div>
                          </div>

                          <div className="space-y-3">
                            {cp.questions.map((q, qIdx) => (
                              <QuizQuestionEditor
                                key={q.id}
                                index={qIdx}
                                question={q}
                                onChange={(patch) =>
                                  handleUpdateCheckpointQuestion(cp.id, qIdx, patch)
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <label className="flex items-center gap-3 cursor-pointer min-h-[48px]">
                  <input
                    type="checkbox"
                    checked={revisionQuizEnabled}
                    onChange={(e) => handleToggleRevisionQuiz(e.target.checked)}
                    className="h-5 w-5 rounded border-[var(--mh-line)] accent-[#0029b7]"
                  />
                  <div>
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Include optional personal revision quiz
                    </p>
                    <p className="text-xs text-[var(--mh-muted)]">
                      No prompt interrupts reading — learners can open it anytime for self-revision.
                    </p>
                  </div>
                </label>

                {revisionQuizEnabled && (
                  <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e]/85 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex-1 min-w-[200px] space-y-1">
                        <label className="mh-label block">Revision quiz title</label>
                        <input
                          type="text"
                          value={revisionQuizTitle}
                          onChange={(e) => setRevisionQuizTitle(e.target.value)}
                          placeholder="Personal Revision Quiz"
                          className="w-full !text-sm"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddRevisionQuestion}
                        className="btn-tonal !min-h-[44px] !px-3.5 !text-xs inline-flex items-center gap-1 self-end"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Add question</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {revisionQuestions.map((q, qIdx) => (
                        <QuizQuestionEditor
                          key={q.id}
                          index={qIdx}
                          question={q}
                          onChange={(patch) => handleUpdateRevisionQuestion(qIdx, patch)}
                          onRemove={
                            revisionQuestions.length > 1
                              ? () => handleRemoveRevisionQuestion(qIdx)
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </GlassCard>
        </form>
      </div>
    </M3FullScreenPage>
  );
}

function QuizQuestionEditor({
  index,
  question,
  onChange,
  onRemove,
}: {
  index: number;
  question: LabQuizQuestion;
  onChange: (patch: Partial<LabQuizQuestion>) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
          <HelpCircle className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
          <span>Question {index + 1}</span>
        </span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Delete question ${index + 1}`}
            className="min-h-[36px] min-w-[36px] rounded-[10px] text-[var(--mh-be)] inline-flex items-center justify-center"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <input
        type="text"
        value={question.prompt}
        onChange={(e) => onChange({ prompt: e.target.value })}
        placeholder={`Enter question ${index + 1}...`}
        className="w-full !text-sm"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {OPTION_LETTERS.map((letter, optIdx) => {
          const isCorrect = question.correctIndex === optIdx;
          return (
            <div
              key={letter}
              className={`flex items-center gap-2 rounded-[12px] border px-2.5 py-1.5 ${
                isCorrect
                  ? 'border-[var(--mh-ee)]/40 bg-[var(--mh-ee-bg)]/50'
                  : 'border-[var(--mh-line)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onChange({ correctIndex: optIdx })}
                aria-label={`Mark option ${letter} as correct`}
                title={`Mark ${letter} as correct answer`}
                className={`min-h-[36px] min-w-[36px] rounded-[10px] text-xs font-extrabold inline-flex items-center justify-center shrink-0 transition-colors ${
                  isCorrect
                    ? 'bg-[var(--mh-ee)] text-white'
                    : 'bg-[var(--mh-bg)] dark:bg-[#10182e] text-[var(--mh-muted)]'
                }`}
              >
                {isCorrect ? <CheckCircle2 className="h-4 w-4" /> : letter}
              </button>
              <input
                type="text"
                value={question.options[optIdx]}
                onChange={(e) => {
                  const next = [...question.options] as [
                    string,
                    string,
                    string,
                    string
                  ];
                  next[optIdx] = e.target.value;
                  onChange({ options: next });
                }}
                placeholder={`Option ${letter}${isCorrect ? ' (Correct)' : ''}`}
                className="flex-1 !min-h-[36px] !py-1 !px-2 !border-0 !bg-transparent !text-xs"
              />
            </div>
          );
        })}
      </div>

      <input
        type="text"
        value={question.explanation ?? ''}
        onChange={(e) => onChange({ explanation: e.target.value })}
        placeholder="Brief explanation shown after answering (optional)"
        className="w-full !min-h-[38px] !py-1.5 !text-xs"
      />
    </div>
  );
}
