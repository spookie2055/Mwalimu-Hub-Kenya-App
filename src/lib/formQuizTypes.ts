// [6] [10] Shared types and auto-grading helpers for Google Forms-style Assignments & Quizzes

export type FormQuestionType =
  | 'short_answer'
  | 'paragraph'
  | 'mcq'
  | 'checkboxes'
  | 'dropdown'
  | 'file_upload'
  | 'date'
  | 'linear_scale';

export interface FormSection {
  id: string;
  title: string;
  description?: string;
}

export interface FormQuestion {
  id: string;
  sectionId: string;
  type: FormQuestionType;
  prompt: string;
  required: boolean;
  marks: number;
  options?: string[];
  /** For mcq/dropdown/date/linear_scale/short_answer -> string; for checkboxes -> string[] */
  answerKey?: string | string[];
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
}

export type ResultReleaseMode = 'immediate' | 'manual';

export interface FormAssignmentConfig {
  isQuiz: boolean;
  sections: FormSection[];
  questions: FormQuestion[];
  openAt?: string | null;
  closeAt?: string | null;
  maxAttempts: number; // 0 = unlimited
  timerMinutes: number; // 0 = untimed
  releaseMode: ResultReleaseMode;
}

export interface SubmissionAnswerValue {
  value?: string;
  values?: string[];
  fileName?: string;
  fileDataUrl?: string;
}

export interface GradedSubmissionResult {
  autoScore: number;
  maxAutoScore: number;
  maxTotalScore: number;
  hasManualQuestions: boolean;
  perQuestionAuto: Record<string, number>;
}

export const QUESTION_TYPE_LABELS: Record<FormQuestionType, string> = {
  short_answer: 'Short answer',
  paragraph: 'Paragraph',
  mcq: 'Multiple choice',
  checkboxes: 'Checkboxes',
  dropdown: 'Dropdown',
  file_upload: 'File upload',
  date: 'Date',
  linear_scale: 'Linear scale',
};

export function createSectionId(): string {
  return `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createQuestionId(): string {
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createEmptyFormQuestion(sectionId: string): FormQuestion {
  return {
    id: createQuestionId(),
    sectionId,
    type: 'mcq',
    prompt: '',
    required: true,
    marks: 1,
    options: ['Option 1', 'Option 2'],
    answerKey: 'Option 1',
    scaleMin: 1,
    scaleMax: 5,
    scaleMinLabel: 'Low',
    scaleMaxLabel: 'High',
  };
}

export function normalizeFormConfig(raw: unknown): FormAssignmentConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  if (rawQuestions.length === 0) return null;

  const rawSections = Array.isArray(obj.sections) ? obj.sections : [];
  const sections: FormSection[] =
    rawSections.length > 0
      ? rawSections.map((s, idx) => {
          const sec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          return {
            id: String(sec.id ?? `sec_${idx}`),
            title: String(sec.title ?? `Section ${idx + 1}`),
            description: sec.description ? String(sec.description) : undefined,
          };
        })
      : [{ id: 'sec_default', title: 'Part 1' }];

  const defaultSectionId = sections[0].id;
  const questions: FormQuestion[] = rawQuestions.map((item, idx) => {
    const q = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawType = String(q.type ?? 'mcq') as FormQuestionType;
    const validType: FormQuestionType =
      rawType in QUESTION_TYPE_LABELS ? rawType : 'mcq';
    const opts = Array.isArray(q.options)
      ? (q.options as unknown[]).map((o) => String(o)).filter(Boolean)
      : undefined;

    return {
      id: String(q.id ?? `q_${idx}`),
      sectionId: String(q.sectionId ?? defaultSectionId),
      type: validType,
      prompt: String(q.prompt ?? q.q ?? `Question ${idx + 1}`),
      required: q.required !== false,
      marks: Number.isFinite(Number(q.marks)) ? Math.max(0, Number(q.marks)) : 1,
      options: opts,
      answerKey: Array.isArray(q.answerKey)
        ? (q.answerKey as unknown[]).map(String)
        : q.answerKey !== undefined && q.answerKey !== null
        ? String(q.answerKey)
        : undefined,
      scaleMin: Number.isFinite(Number(q.scaleMin)) ? Number(q.scaleMin) : 1,
      scaleMax: Number.isFinite(Number(q.scaleMax)) ? Number(q.scaleMax) : 5,
      scaleMinLabel: q.scaleMinLabel ? String(q.scaleMinLabel) : undefined,
      scaleMaxLabel: q.scaleMaxLabel ? String(q.scaleMaxLabel) : undefined,
    };
  });

  return {
    isQuiz: obj.isQuiz !== false,
    sections,
    questions,
    openAt: typeof obj.openAt === 'string' && obj.openAt ? obj.openAt : null,
    closeAt: typeof obj.closeAt === 'string' && obj.closeAt ? obj.closeAt : null,
    maxAttempts: Number.isFinite(Number(obj.maxAttempts))
      ? Math.max(0, Number(obj.maxAttempts))
      : 1,
    timerMinutes: Number.isFinite(Number(obj.timerMinutes))
      ? Math.max(0, Number(obj.timerMinutes))
      : 0,
    releaseMode: obj.releaseMode === 'manual' ? 'manual' : 'immediate',
  };
}

// [10] Auto-mark objective questions & detect manual open-ended questions
export function autoGradeSubmission(
  config: FormAssignmentConfig,
  answers: Record<string, SubmissionAnswerValue>
): GradedSubmissionResult {
  let autoScore = 0;
  let maxAutoScore = 0;
  let maxTotalScore = 0;
  let hasManualQuestions = false;
  const perQuestionAuto: Record<string, number> = {};

  for (const q of config.questions) {
    const pts = Math.max(0, Number(q.marks) || 0);
    maxTotalScore += pts;

    const ans = answers[q.id];
    const hasKey =
      Array.isArray(q.answerKey)
        ? q.answerKey.length > 0
        : typeof q.answerKey === 'string' && q.answerKey.trim().length > 0;

    if (q.type === 'paragraph' || q.type === 'file_upload' || (q.type === 'short_answer' && !hasKey)) {
      if (pts > 0) hasManualQuestions = true;
      perQuestionAuto[q.id] = 0;
      continue;
    }

    if (!hasKey || pts === 0) {
      perQuestionAuto[q.id] = 0;
      continue;
    }

    maxAutoScore += pts;

    if (q.type === 'checkboxes') {
      const expected = new Set(
        (Array.isArray(q.answerKey) ? q.answerKey : [String(q.answerKey)])
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );
      const actual = new Set(
        (ans?.values ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean)
      );
      const exactMatch =
        expected.size > 0 &&
        expected.size === actual.size &&
        Array.from(expected).every((item) => actual.has(item));
      const earned = exactMatch ? pts : 0;
      perQuestionAuto[q.id] = earned;
      autoScore += earned;
    } else {
      const expected = String(q.answerKey ?? '').trim().toLowerCase();
      const actual = String(ans?.value ?? '').trim().toLowerCase();
      const earned = expected && actual === expected ? pts : 0;
      perQuestionAuto[q.id] = earned;
      autoScore += earned;
    }
  }

  return {
    autoScore,
    maxAutoScore,
    maxTotalScore,
    hasManualQuestions,
    perQuestionAuto,
  };
}
