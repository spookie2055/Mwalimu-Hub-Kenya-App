import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  GripVertical,
  KeyRound,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { Chip, GlassCard } from '../ui';
import {
  QUESTION_TYPE_LABELS,
  createEmptyFormQuestion,
  createSectionId,
  type FormAssignmentConfig,
  type FormQuestion,
  type FormQuestionType,
  type FormSection,
  type ResultReleaseMode,
} from '../../lib/formQuizTypes';
import { formatGradeLabel, gradesMatch } from '../../lib/teachHelpers';

interface AllowedGradeEntry {
  grade: string;
  subjects: string[];
}

interface GoogleFormQuizBuilderProps {
  title: string;
  onTitleChange: (val: string) => void;
  description: string;
  onDescriptionChange: (val: string) => void;
  selectedClasses: string[];
  onSelectedClassesChange: (next: string[]) => void;
  allowedGrades: AllowedGradeEntry[];
  subj: string;
  onSubjChange: (val: string) => void;
  dueDate: string;
  onDueDateChange: (val: string) => void;
  dueTime: string;
  onDueTimeChange: (val: string) => void;
  resourceUrl: string;
  onResourceUrlChange: (val: string) => void;
  config: FormAssignmentConfig;
  onConfigChange: (next: FormAssignmentConfig) => void;
}

const QUESTION_TYPES: FormQuestionType[] = [
  'mcq',
  'checkboxes',
  'dropdown',
  'short_answer',
  'paragraph',
  'file_upload',
  'date',
  'linear_scale',
];

// [6] [10] Google Forms-style Assignment & Quiz Builder
export function GoogleFormQuizBuilder({
  title,
  onTitleChange,
  description,
  onDescriptionChange,
  selectedClasses,
  onSelectedClassesChange,
  allowedGrades,
  subj,
  onSubjChange,
  dueDate,
  onDueDateChange,
  dueTime,
  onDueTimeChange,
  resourceUrl,
  onResourceUrlChange,
  config,
  onConfigChange,
}: GoogleFormQuizBuilderProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const availableSubjects = Array.from(
    new Set(
      allowedGrades
        .filter((g) => selectedClasses.some((c) => gradesMatch(c, g.grade)))
        .flatMap((g) => g.subjects)
    )
  );

  const totalMarks = config.questions.reduce(
    (sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0),
    0
  );

  const toggleClass = (grade: string) => {
    const exists = selectedClasses.some((c) => gradesMatch(c, grade));
    const next = exists
      ? selectedClasses.filter((c) => !gradesMatch(c, grade))
      : [...selectedClasses, grade];
    onSelectedClassesChange(next);
  };

  const updateQuestion = (index: number, patch: Partial<FormQuestion>) => {
    const nextQuestions = config.questions.map((q, i) =>
      i === index ? { ...q, ...patch } : q
    );
    onConfigChange({ ...config, questions: nextQuestions });
  };

  const changeQuestionType = (index: number, nextType: FormQuestionType) => {
    const current = config.questions[index];
    const needsOpts =
      nextType === 'mcq' || nextType === 'checkboxes' || nextType === 'dropdown';
    const nextOpts =
      needsOpts && (!current.options || current.options.length === 0)
        ? ['Option 1', 'Option 2']
        : current.options;
    let nextKey = current.answerKey;
    if (nextType === 'checkboxes') {
      nextKey = Array.isArray(current.answerKey) ? current.answerKey : [];
    } else if (nextType === 'paragraph' || nextType === 'file_upload') {
      nextKey = '';
    } else if (Array.isArray(current.answerKey)) {
      nextKey = current.answerKey[0] ?? '';
    }

    updateQuestion(index, {
      type: nextType,
      options: nextOpts,
      answerKey: nextKey,
      scaleMin: current.scaleMin ?? 1,
      scaleMax: current.scaleMax ?? 5,
    });
  };

  const duplicateQuestion = (index: number) => {
    const src = config.questions[index];
    const copy: FormQuestion = {
      ...src,
      id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      options: src.options ? [...src.options] : undefined,
      answerKey: Array.isArray(src.answerKey) ? [...src.answerKey] : src.answerKey,
    };
    const next = [...config.questions];
    next.splice(index + 1, 0, copy);
    onConfigChange({ ...config, questions: next });
  };

  const deleteQuestion = (index: number) => {
    if (config.questions.length <= 1) return;
    onConfigChange({
      ...config,
      questions: config.questions.filter((_, i) => i !== index),
    });
  };

  const moveQuestion = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= config.questions.length || fromIdx === toIdx) return;
    const next = [...config.questions];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onConfigChange({ ...config, questions: next });
  };

  const addQuestion = () => {
    const lastSecId =
      config.sections[config.sections.length - 1]?.id ?? 'sec_default';
    onConfigChange({
      ...config,
      questions: [...config.questions, createEmptyFormQuestion(lastSecId)],
    });
  };

  const addSection = () => {
    const newSec: FormSection = {
      id: createSectionId(),
      title: `Section ${config.sections.length + 1}`,
      description: '',
    };
    onConfigChange({
      ...config,
      sections: [...config.sections, newSec],
    });
  };

  const updateSection = (secId: string, patch: Partial<FormSection>) => {
    onConfigChange({
      ...config,
      sections: config.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s)),
    });
  };

  const removeSection = (secId: string) => {
    if (config.sections.length <= 1) return;
    const remaining = config.sections.filter((s) => s.id !== secId);
    const fallbackId = remaining[0].id;
    onConfigChange({
      ...config,
      sections: remaining,
      questions: config.questions.map((q) =>
        q.sectionId === secId ? { ...q, sectionId: fallbackId } : q
      ),
    });
  };

  return (
    <div className="space-y-4 pb-24">
      {/* [6] Google Forms-style Title Card */}
      <GlassCard
        padding="md"
        className="space-y-4 border-t-[6px] border-t-[var(--mh-primary)]"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="mh-label text-[var(--mh-primary)]">
            Form builder · {config.questions.length}{' '}
            {config.questions.length === 1 ? 'question' : 'questions'} · {totalMarks} marks
          </span>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="Form / Assignment title (e.g. Grade 7 Fractions Quiz)"
          className="w-full !text-lg !font-extrabold"
        />

        <textarea
          rows={2}
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder="Form description & instructions for learners..."
          className="w-full !text-sm"
        />

        {/* [6] Allowed Class(es) multi-select + Subject + Due Date/Time */}
        <div className="space-y-3 pt-2 border-t border-[var(--mh-line)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="mh-label">Allowed class(es)</span>
            <button
              type="button"
              onClick={() =>
                onSelectedClassesChange(allowedGrades.map((g) => g.grade))
              }
              className="text-xs font-bold text-[var(--mh-primary)] min-h-[36px] px-2"
            >
              Select all my classes
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {allowedGrades.map((g) => {
              const selected = selectedClasses.some((c) => gradesMatch(c, g.grade));
              return (
                <Chip
                  key={g.grade}
                  selected={selected}
                  onClick={() => toggleClass(g.grade)}
                >
                  {formatGradeLabel(g.grade)}
                </Chip>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="space-y-1">
            <label className="mh-label block">Subject</label>
            {availableSubjects.length > 0 ? (
              <select
                value={subj}
                onChange={(e) => onSubjChange(e.target.value)}
                className="w-full !text-sm"
              >
                {availableSubjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                {subj && !availableSubjects.includes(subj) && (
                  <option value={subj}>{subj}</option>
                )}
              </select>
            ) : (
              <input
                type="text"
                value={subj}
                onChange={(e) => onSubjChange(e.target.value)}
                placeholder="e.g. Mathematics"
                className="w-full !text-sm"
              />
            )}
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Due date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => onDueDateChange(e.target.value)}
              className="w-full !text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Due time</label>
            <input
              type="time"
              value={dueTime}
              onChange={(e) => onDueTimeChange(e.target.value)}
              className="w-full !text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Attachment URL (optional)</label>
            <input
              type="url"
              value={resourceUrl}
              onChange={(e) => onResourceUrlChange(e.target.value)}
              placeholder="https://..."
              className="w-full !text-sm"
            />
          </div>
        </div>
      </GlassCard>

      {/* [10] Quiz Window, Attempts, Timer & Release Mode Settings */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
              Quiz & submission settings
            </h3>
            <p className="text-xs text-[var(--mh-muted)]">
              Configure schedule window, attempts, countdown timer, and result release
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 cursor-pointer min-h-[44px] px-3 rounded-[14px] bg-[var(--mh-bg)]/60 border border-[var(--mh-line)]">
            <input
              type="checkbox"
              checked={config.isQuiz}
              onChange={(e) =>
                onConfigChange({ ...config, isQuiz: e.target.checked })
              }
              className="h-4 w-4 accent-[#0029b7]"
            />
            <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Make this a graded quiz
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label className="mh-label block">Opens at</label>
            <input
              type="datetime-local"
              value={config.openAt ?? ''}
              onChange={(e) =>
                onConfigChange({ ...config, openAt: e.target.value || null })
              }
              className="w-full !text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Closes at</label>
            <input
              type="datetime-local"
              value={config.closeAt ?? ''}
              onChange={(e) =>
                onConfigChange({ ...config, closeAt: e.target.value || null })
              }
              className="w-full !text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Attempts limit</label>
            <select
              value={String(config.maxAttempts)}
              onChange={(e) =>
                onConfigChange({ ...config, maxAttempts: Number(e.target.value) })
              }
              className="w-full !text-xs"
            >
              <option value="1">1 attempt</option>
              <option value="2">2 attempts</option>
              <option value="3">3 attempts</option>
              <option value="5">5 attempts</option>
              <option value="0">Unlimited attempts</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Timer (mins, 0 = none)</label>
            <input
              type="number"
              min={0}
              max={240}
              value={config.timerMinutes}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  timerMinutes: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full !text-xs num"
            />
          </div>

          <div className="space-y-1">
            <label className="mh-label block">Release scores</label>
            <select
              value={config.releaseMode}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  releaseMode: e.target.value as ResultReleaseMode,
                })
              }
              className="w-full !text-xs"
            >
              <option value="immediate">Immediate (after submit)</option>
              <option value="manual">Manual review & release</option>
            </select>
          </div>
        </div>
      </GlassCard>

      {/* [6] Sections Header List */}
      {config.sections.length > 0 && (
        <div className="space-y-3">
          {config.sections.map((sec, sIdx) => (
            <GlassCard
              key={sec.id}
              padding="sm"
              className="space-y-2 border-l-4 border-l-[#178b5c]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="mh-label inline-flex items-center gap-1.5 text-[#0b6e47] dark:text-[#4ade80]">
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Section {sIdx + 1} of {config.sections.length}
                  </span>
                </span>
                {config.sections.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeSection(sec.id)}
                    className="min-h-[36px] px-2.5 text-xs font-bold text-[var(--mh-be)]"
                  >
                    Remove section
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={sec.title}
                  onChange={(e) => updateSection(sec.id, { title: e.target.value })}
                  placeholder={`Section ${sIdx + 1} title`}
                  className="w-full !text-sm font-bold"
                />
                <input
                  type="text"
                  value={sec.description ?? ''}
                  onChange={(e) =>
                    updateSection(sec.id, { description: e.target.value })
                  }
                  placeholder="Optional section description"
                  className="w-full !text-sm"
                />
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* [6] Question Cards (Draggable + Reorderable) */}
      <div className="space-y-3">
        {config.questions.map((qItem, qIdx) => {
          const needsOptions =
            qItem.type === 'mcq' ||
            qItem.type === 'checkboxes' ||
            qItem.type === 'dropdown';
          const opts = qItem.options ?? ['Option 1', 'Option 2'];

          return (
            <GlassCard
              key={qItem.id}
              padding="md"
              draggable
              onDragStart={() => setDragIndex(qIdx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null) moveQuestion(dragIndex, qIdx);
                setDragIndex(null);
              }}
              className={`space-y-3 transition-shadow ${
                dragIndex === qIdx ? 'ring-2 ring-[var(--mh-primary)] opacity-80' : ''
              }`}
            >
              {/* Top Bar: Drag Handle, Number, Type Dropdown, Section */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className="cursor-grab text-[var(--mh-muted)] p-1"
                    title="Drag to reorder"
                  >
                    <GripVertical className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="mh-label num">Question {qIdx + 1}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {config.sections.length > 1 && (
                    <select
                      aria-label="Question section"
                      value={qItem.sectionId}
                      onChange={(e) =>
                        updateQuestion(qIdx, { sectionId: e.target.value })
                      }
                      className="!min-h-[40px] !py-1 !text-xs w-auto"
                    >
                      {config.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label="Question type"
                    value={qItem.type}
                    onChange={(e) =>
                      changeQuestionType(qIdx, e.target.value as FormQuestionType)
                    }
                    className="!min-h-[40px] !py-1 !text-xs font-bold w-auto"
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Prompt */}
              <input
                type="text"
                value={qItem.prompt}
                onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                placeholder={`Enter ${QUESTION_TYPE_LABELS[qItem.type].toLowerCase()} prompt...`}
                className="w-full !text-sm font-semibold"
              />

              {/* Type-Specific Options & Answer Key */}
              {needsOptions && (
                <div className="space-y-2 rounded-[14px] bg-[var(--mh-bg)]/55 p-3 border border-[var(--mh-line)]">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)] flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                    <span>
                      Options {config.isQuiz ? '(tap check/radio to set answer key)' : ''}
                    </span>
                  </p>
                  {opts.map((optVal, optIdx) => {
                    const isChecked =
                      qItem.type === 'checkboxes'
                        ? Array.isArray(qItem.answerKey) &&
                          qItem.answerKey.includes(optVal)
                        : qItem.answerKey === optVal;

                    return (
                      <div key={optIdx} className="flex items-center gap-2">
                        {config.isQuiz && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!optVal.trim()) return;
                              if (qItem.type === 'checkboxes') {
                                const prev = Array.isArray(qItem.answerKey)
                                  ? qItem.answerKey
                                  : [];
                                const next = prev.includes(optVal)
                                  ? prev.filter((x) => x !== optVal)
                                  : [...prev, optVal];
                                updateQuestion(qIdx, { answerKey: next });
                              } else {
                                updateQuestion(qIdx, { answerKey: optVal });
                              }
                            }}
                            aria-label={`Mark ${optVal || `option ${optIdx + 1}`} as correct`}
                            className={`min-h-[40px] min-w-[40px] rounded-[10px] border flex items-center justify-center shrink-0 transition-colors ${
                              isChecked
                                ? 'bg-[#0b6e47] border-[#0b6e47] text-white'
                                : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-muted)]'
                            }`}
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}

                        <input
                          type="text"
                          value={optVal}
                          onChange={(e) => {
                            const newVal = e.target.value;
                            const nextOpts = opts.map((o, i) =>
                              i === optIdx ? newVal : o
                            );
                            let nextKey = qItem.answerKey;
                            if (qItem.type === 'checkboxes' && Array.isArray(qItem.answerKey)) {
                              nextKey = qItem.answerKey.map((k) =>
                                k === optVal ? newVal : k
                              );
                            } else if (qItem.answerKey === optVal) {
                              nextKey = newVal;
                            }
                            updateQuestion(qIdx, {
                              options: nextOpts,
                              answerKey: nextKey,
                            });
                          }}
                          placeholder={`Option ${optIdx + 1}`}
                          className="flex-1 !text-sm"
                        />

                        {opts.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextOpts = opts.filter((_, i) => i !== optIdx);
                              updateQuestion(qIdx, { options: nextOpts });
                            }}
                            aria-label="Remove option"
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--mh-be)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(qIdx, {
                        options: [...opts, `Option ${opts.length + 1}`],
                      })
                    }
                    className="btn-tonal !min-h-[40px] !px-3 !text-xs inline-flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add option</span>
                  </button>
                </div>
              )}

              {qItem.type === 'short_answer' && config.isQuiz && (
                <div className="space-y-1">
                  <label className="mh-label block">
                    Accepted answer key (optional — leave blank to mark manually)
                  </label>
                  <input
                    type="text"
                    value={typeof qItem.answerKey === 'string' ? qItem.answerKey : ''}
                    onChange={(e) =>
                      updateQuestion(qIdx, { answerKey: e.target.value })
                    }
                    placeholder="Exact short answer for auto-marking"
                    className="w-full !text-xs"
                  />
                </div>
              )}

              {qItem.type === 'date' && config.isQuiz && (
                <div className="space-y-1">
                  <label className="mh-label block">
                    Expected date answer key (optional)
                  </label>
                  <input
                    type="date"
                    value={typeof qItem.answerKey === 'string' ? qItem.answerKey : ''}
                    onChange={(e) =>
                      updateQuestion(qIdx, { answerKey: e.target.value })
                    }
                    className="w-full !text-xs sm:w-56"
                  />
                </div>
              )}

              {qItem.type === 'linear_scale' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-[14px] bg-[var(--mh-bg)]/55 p-3 border border-[var(--mh-line)]">
                  <div className="space-y-1">
                    <label className="mh-label block">Min value</label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      value={qItem.scaleMin ?? 1}
                      onChange={(e) =>
                        updateQuestion(qIdx, { scaleMin: Number(e.target.value) })
                      }
                      className="w-full !text-xs num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="mh-label block">Max value</label>
                    <input
                      type="number"
                      min={2}
                      max={10}
                      value={qItem.scaleMax ?? 5}
                      onChange={(e) =>
                        updateQuestion(qIdx, {
                          scaleMax: Math.max(2, Math.min(10, Number(e.target.value) || 5)),
                        })
                      }
                      className="w-full !text-xs num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="mh-label block">Min label</label>
                    <input
                      type="text"
                      value={qItem.scaleMinLabel ?? ''}
                      onChange={(e) =>
                        updateQuestion(qIdx, { scaleMinLabel: e.target.value })
                      }
                      placeholder="e.g. Strongly disagree"
                      className="w-full !text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="mh-label block">Max label</label>
                    <input
                      type="text"
                      value={qItem.scaleMaxLabel ?? ''}
                      onChange={(e) =>
                        updateQuestion(qIdx, { scaleMaxLabel: e.target.value })
                      }
                      placeholder="e.g. Strongly agree"
                      className="w-full !text-xs"
                    />
                  </div>
                </div>
              )}

              {qItem.type === 'file_upload' && (
                <p className="text-xs text-[var(--mh-muted)] rounded-[12px] bg-[var(--mh-bg)]/60 px-3 py-2 border border-dashed border-[var(--mh-line)]">
                  Learners will attach an image/photo of their work (auto-compressed to WebP) or document link; teachers mark manually.
                </p>
              )}

              {/* Card Footer: Marks, Required, Move Up/Down, Duplicate, Delete */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <label className="mh-label">Marks:</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={qItem.marks}
                      onChange={(e) =>
                        updateQuestion(qIdx, {
                          marks: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-16 !min-h-[38px] !py-1 !text-xs num text-center"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[var(--mh-text)] min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={qItem.required}
                      onChange={(e) =>
                        updateQuestion(qIdx, { required: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#0029b7]"
                    />
                    <span>Required</span>
                  </label>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={qIdx === 0}
                    onClick={() => moveQuestion(qIdx, qIdx - 1)}
                    aria-label="Move question up"
                    className="btn-tonal !min-h-[40px] !min-w-[40px] !px-0 disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={qIdx === config.questions.length - 1}
                    onClick={() => moveQuestion(qIdx, qIdx + 1)}
                    aria-label="Move question down"
                    className="btn-tonal !min-h-[40px] !min-w-[40px] !px-0 disabled:opacity-40"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateQuestion(qIdx)}
                    aria-label="Duplicate question"
                    className="btn-tonal !min-h-[40px] !min-w-[40px] !px-0"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {config.questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteQuestion(qIdx)}
                      aria-label="Delete question"
                      className="btn-tonal !min-h-[40px] !min-w-[40px] !px-0 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>

      {/* [6] Floating Add-Question & Add-Section Toolbar */}
      <div className="sticky bottom-3 z-20 flex justify-center pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-lg px-3 py-1.5">
          <button
            type="button"
            onClick={addQuestion}
            className="btn-primary !min-h-[42px] !px-4 !text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add question</span>
          </button>
          <button
            type="button"
            onClick={addSection}
            className="btn-tonal !min-h-[42px] !px-3.5 !text-xs inline-flex items-center gap-1.5"
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Add section</span>
          </button>
        </div>
      </div>
    </div>
  );
}
