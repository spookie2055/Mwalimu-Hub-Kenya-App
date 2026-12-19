import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, FileSpreadsheet, ShieldAlert, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { deleteDoc, saveDoc } from '../../lib/docs';
import {
  curriculumDocPath,
  extractGradeNumber,
  parseCurriculumTableText,
  type CurriculumDesignDoc,
} from '../../lib/kicdCurriculum';
import { isHeadTeacher } from '../../lib/teachHelpers';
import { Sheet, SaveButton } from '../ui';

interface CurriculumLibraryModalProps {
  open: boolean;
  onClose: () => void;
  defaultGrade?: string;
  defaultLearningArea?: string;
}

const SAMPLE_TEMPLATE = `Strand\tSub-strand\tSuggested Lessons\tSpecific Learning Outcomes\tKey Inquiry Questions\tLearning Experiences\tLearning Resources\tAssessment Methods\tCore Competencies\tValues\tPCIs
Numbers\tIntegers\t4\tIdentify integers on a number line; Compare and order integers\tHow do we use positive and negative numbers daily?\tGroup discussion using number line cards; Practice ordering temperatures\tGrade 7 Maths textbook; Number line chart\tOral questions; Written exercise\tCritical thinking; Collaboration\tResponsibility; Unity\tFinancial literacy`;

export function CurriculumLibraryModal({
  open,
  onClose,
  defaultGrade = 'Grade 7',
  defaultLearningArea = '',
}: CurriculumLibraryModalProps) {
  const { profile } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();
  const { docs: rawCurriculumDocs } = useDocs<Record<string, unknown>>('curriculum');
  const curriculumDocs = useMemo(
    () => rawCurriculumDocs.map((d) => ({ ...d, body: d.body as unknown as CurriculumDesignDoc })),
    [rawCurriculumDocs]
  );
  const isHead = isHeadTeacher(profile);

  const [tab, setTab] = useState<'library' | 'import'>('library');
  const [grade, setGrade] = useState(defaultGrade);
  const [learningArea, setLearningArea] = useState(defaultLearningArea);
  const [source, setSource] = useState<'paste' | 'csv' | 'ai_draft'>('paste');
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);

  const parsedRows = useMemo(() => parseCurriculumTableText(rawText), [rawText]);

  const sortedDesigns = useMemo(
    () =>
      [...curriculumDocs].sort((a, b) => {
        const gDiff = (a.body.grade ?? 0) - (b.body.grade ?? 0);
        if (gDiff !== 0) return gDiff;
        return String(a.body.learningArea ?? '').localeCompare(String(b.body.learningArea ?? ''));
      }),
    [curriculumDocs]
  );

  const handleCsvUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSource('csv');
      setRawText(String(reader.result ?? ''));
      showSuccess(`Loaded ${file.name}. Review parsed rows before saving.`);
    };
    reader.onerror = () => showError('Could not read the CSV file.');
    reader.readAsText(file);
  };

  const handleSaveImport = async () => {
    const gradeNum = extractGradeNumber(grade);
    if (!gradeNum) {
      showError('Select a valid grade (Grade 1–12).');
      return;
    }
    if (!learningArea.trim()) {
      showError('Enter the learning area name.');
      return;
    }
    if (parsedRows.length === 0) {
      showError('Paste table rows or upload a CSV with at least one strand and sub-strand.');
      return;
    }
    setSaving(true);
    try {
      const path = curriculumDocPath(gradeNum, learningArea);
      const isPending = source === 'ai_draft' || !isHead;
      const body: CurriculumDesignDoc = {
        grade: gradeNum,
        gradeLabel: `Grade ${gradeNum}`,
        learningArea: learningArea.trim(),
        source,
        status: isPending ? 'pending_review' : 'approved',
        reviewLabel: isPending ? 'Teacher to review' : undefined,
        approvedBy: isPending ? undefined : profile?.name || profile?.username,
        approvedAt: isPending ? undefined : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: profile?.name || profile?.username,
        subStrands: parsedRows,
      };
      await saveDoc(path, body as unknown as Record<string, unknown>);
      showSuccess(
        isPending
          ? `Saved ${parsedRows.length} sub-strands as draft (Teacher to review — awaiting head teacher approval).`
          : `Saved & approved ${parsedRows.length} sub-strands for Grade ${gradeNum} ${learningArea.trim()}.`
      );
      setRawText('');
      setTab('library');
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (docPath: string, body: CurriculumDesignDoc) => {
    if (!isHead) {
      showWarning('Only the head teacher can approve curriculum designs.');
      return;
    }
    try {
      await saveDoc(docPath, {
        ...body,
        status: 'approved',
        reviewLabel: undefined,
        approvedBy: profile?.name || profile?.username,
        approvedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as Record<string, unknown>);
      showSuccess(`Approved ${body.gradeLabel} ${body.learningArea}.`);
    } catch (err) {
      showError(err);
    }
  };

  const handleDelete = async (docPath: string, label: string) => {
    if (!isHead) return;
    try {
      await deleteDoc(docPath);
      showSuccess(`Removed ${label} from curriculum library.`);
    } catch (err) {
      showError(err);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="KICD Curriculum Library"
      subtitle="Import official strands, sub-strands & suggested lessons per grade"
      maxWidthClass="min-[600px]:max-w-2xl"
      footer={
        tab === 'import' ? (
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setTab('library')} className="btn-tonal !min-h-[42px] !px-4 text-xs">
              Back
            </button>
            <SaveButton
              saving={saving}
              idleLabel={source === 'ai_draft' || !isHead ? 'Save draft for review' : 'Save & approve'}
              savingLabel="Saving..."
              onClick={handleSaveImport}
              className="!min-h-[42px] !px-4 text-xs"
            />
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-tonal !min-h-[42px] !px-4 text-xs">
              Close
            </button>
            <button type="button" onClick={() => setTab('import')} className="btn-primary !min-h-[42px] !px-4 text-xs">
              Import design
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={tab === 'library' ? 'btn-primary !min-h-[40px] text-xs' : 'btn-tonal !min-h-[40px] text-xs'}
          >
            Loaded ({sortedDesigns.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={tab === 'import' ? 'btn-primary !min-h-[40px] text-xs' : 'btn-tonal !min-h-[40px] text-xs'}
          >
            Paste / CSV import
          </button>
        </div>

        {tab === 'library' ? (
          sortedDesigns.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-[var(--mh-line)] p-6 text-center space-y-2">
              <BookOpen className="h-7 w-7 mx-auto text-[var(--mh-muted)]" aria-hidden="true" />
              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                No curriculum designs imported yet
              </p>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Schemes of work only generate from official curriculum designs loaded for your school.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedDesigns.map((d) => {
                const body = d.body;
                const pending = body.status === 'pending_review';
                return (
                  <div
                    key={d.path}
                    className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {body.gradeLabel || `Grade ${body.grade}`} · {body.learningArea}
                        </span>
                        {pending ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            Teacher to review
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5 text-[10px] font-bold">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                        {body.subStrands?.length ?? 0} sub-strands · Source: {body.source}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {pending && isHead && (
                        <button
                          type="button"
                          onClick={() => void handleApprove(d.path, body)}
                          className="btn-primary !min-h-[34px] !px-3 text-xs"
                        >
                          Approve
                        </button>
                      )}
                      {isHead && (
                        <button
                          type="button"
                          aria-label={`Remove ${body.gradeLabel} ${body.learningArea}`}
                          onClick={() => void handleDelete(d.path, `${body.gradeLabel} ${body.learningArea}`)}
                          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-full text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mh-label block mb-1">Grade</label>
                <select
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="mh-input w-full"
                >
                  {Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`).map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mh-label block mb-1">Learning area</label>
                <input
                  value={learningArea}
                  onChange={(e) => setLearningArea(e.target.value)}
                  placeholder="e.g. Integrated Science"
                  className="mh-input w-full"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-tonal !min-h-[38px] !px-3 text-xs cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload CSV
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => handleCsvUpload(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setSource('paste');
                  setRawText(SAMPLE_TEMPLATE);
                }}
                className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Load sample format
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--mh-muted)] ml-auto">
                <input
                  type="checkbox"
                  checked={source === 'ai_draft'}
                  onChange={(e) => setSource(e.target.checked ? 'ai_draft' : 'paste')}
                />
                Mark as AI-assisted draft (Teacher to review)
              </label>
            </div>

            <div>
              <label className="mh-label block mb-1">
                Paste table (tab or comma separated: Strand, Sub-strand, Suggested Lessons, Outcomes, Key Inquiry Questions, Experiences, Resources, Assessment, Competencies, Values, PCIs)
              </label>
              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste rows directly from Excel / Google Sheets / CSV..."
                className="mh-input w-full text-xs font-mono"
              />
            </div>

            <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 px-3 py-2 text-xs font-semibold text-[var(--mh-muted)]">
              Parsed preview:{' '}
              <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {parsedRows.length} sub-strand{parsedRows.length === 1 ? '' : 's'}
              </strong>
              {parsedRows.length > 0 && (
                <ul className="mt-1.5 space-y-1 text-[11px] max-h-28 overflow-y-auto">
                  {parsedRows.slice(0, 6).map((row) => (
                    <li key={row.id}>
                      • <strong>{row.strand}</strong> — {row.subStrand} ({row.suggestedLessons} lesson
                      {row.suggestedLessons === 1 ? '' : 's'})
                    </li>
                  ))}
                  {parsedRows.length > 6 && <li>…and {parsedRows.length - 6} more</li>}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
