import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import {
  fetchCurriculumOverview,
  restoreOfficialCurriculumDefaults,
  type CurriculumOverviewResponse,
} from '../../lib/curriculumApi';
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
  const navigate = useNavigate();
  const { profile, activeSchoolId } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();
  const { docs: rawCurriculumDocs } = useDocs<Record<string, unknown>>('curriculum');
  const curriculumDocs = useMemo(
    () => rawCurriculumDocs.map((d) => ({ ...d, body: d.body as unknown as CurriculumDesignDoc })),
    [rawCurriculumDocs]
  );
  const isHead = isHeadTeacher(profile);

  const [tab, setTab] = useState<'defaults' | 'import'>('defaults');
  const [overview, setOverview] = useState<CurriculumOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [selectedGradeCode, setSelectedGradeCode] = useState(() => {
    const num = extractGradeNumber(defaultGrade);
    return num ? `G${num}` : 'G7';
  });

  // Secondary CSV import state (kept for admin uploads)
  const [grade, setGrade] = useState(defaultGrade);
  const [learningArea, setLearningArea] = useState(defaultLearningArea);
  const [source, setSource] = useState<'paste' | 'csv' | 'ai_draft'>('paste');
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!open) return;
    setLoadingOverview(true);
    try {
      const data = await fetchCurriculumOverview(activeSchoolId);
      setOverview(data);
    } catch {
      // Offline fallback handled inside client API; ignore silently
    } finally {
      setLoadingOverview(false);
    }
  }, [open, activeSchoolId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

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

  const areasForGrade = useMemo(() => {
    if (!overview) return [];
    return overview.effective.learningAreas.filter((la) => la.gradeCode === selectedGradeCode);
  }, [overview, selectedGradeCode]);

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
          ? `Saved ${parsedRows.length} sub-strands as draft (awaiting Headteacher approval).`
          : `Saved & approved ${parsedRows.length} sub-strands for Grade ${gradeNum} ${learningArea.trim()}.`
      );
      setRawText('');
      setTab('defaults');
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefaults = async () => {
    if (!isHead || !activeSchoolId) {
      showWarning('Only the Headteacher can restore official defaults.');
      return;
    }
    try {
      const res = await restoreOfficialCurriculumDefaults(
        'Restored from Curriculum Library modal',
        activeSchoolId
      );
      showSuccess(`Restored official ${res.restoredToVersion} defaults.`);
      await loadOverview();
    } catch (err) {
      showError(err);
    }
  };

  const handleDeleteLegacy = async (docPath: string, label: string) => {
    if (!isHead) return;
    try {
      await deleteDoc(docPath);
      showSuccess(`Removed legacy import ${label}.`);
    } catch (err) {
      showError(err);
    }
  };

  const counts = overview?.effective.counts;
  const canEdit = Boolean(overview?.permissions.canEditSchoolConfig);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kenya CBC Curriculum Library"
      subtitle="Preconfigured national defaults · School customisations · Verification status"
      maxWidthClass="min-[600px]:max-w-2xl"
      footer={
        tab === 'import' ? (
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setTab('defaults')} className="btn-tonal !min-h-[42px] !px-4 text-xs">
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
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/teach/settings');
                  }}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  Custom curriculum
                </button>
              )}
              {isHead && counts && counts.schoolOverrides > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRestoreDefaults()}
                  className="btn-tonal !min-h-[40px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Restore defaults
                </button>
              )}
            </div>
            <button type="button" onClick={onClose} className="btn-primary !min-h-[40px] !px-4 text-xs">
              Close
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTab('defaults')}
            className={tab === 'defaults' ? 'btn-primary !min-h-[40px] text-xs' : 'btn-tonal !min-h-[40px] text-xs'}
          >
            Official &amp; School Curriculum
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={tab === 'import' ? 'btn-primary !min-h-[40px] text-xs' : 'btn-tonal !min-h-[40px] text-xs'}
          >
            CSV Import (Admin)
          </button>
        </div>

        {tab === 'defaults' ? (
          <div className="space-y-3">
            {/* Status header */}
            <div className="rounded-[16px] border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-900/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Official Kenya CBC defaults active — Version{' '}
                    {overview?.effective.activeSchoolVersionTag || 'KE-CBC-2025.1'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  disabled={loadingOverview}
                  className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1 hover:underline"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingOverview ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
              <p className="text-[11px] font-semibold text-emerald-800/90 dark:text-emerald-200/80">
                Schemes of work and lesson plans generate automatically from your school&apos;s inherited curriculum — no CSV import required.
              </p>
              {overview && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-emerald-900/80 dark:text-emerald-200/80">
                  <span>{counts?.learningAreasCount ?? 0} learning areas</span>
                  <span>{counts?.strandsCount ?? 0} strands</span>
                  <span>{counts?.subStrandsCount ?? 0} sub-strands</span>
                  <span>{counts?.schoolOverrides ?? 0} school customisations</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    Synced {new Date(overview.effective.lastSyncedAt).toLocaleDateString()}
                  </span>
                </div>
              )}
            </div>

            {overview?.effective.counts.pendingRequests ? (
              <div className="rounded-[12px] border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {overview.effective.counts.pendingRequests} pending change request(s) awaiting Headteacher approval in Settings → Academic Configuration.
              </div>
            ) : null}

            {/* Verification breakdown */}
            {counts && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-[12px] border border-[var(--mh-line)] p-2">
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                    {counts.officiallyVerified}
                  </div>
                  <div className="text-[10px] font-bold text-[var(--mh-muted)]">Officially verified</div>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] p-2">
                  <div className="text-sm font-black text-amber-700 dark:text-amber-300">
                    {counts.partiallyVerified}
                  </div>
                  <div className="text-[10px] font-bold text-[var(--mh-muted)]">Partially verified</div>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] p-2">
                  <div className="text-sm font-black text-slate-600 dark:text-slate-300">
                    {counts.pendingVerification}
                  </div>
                  <div className="text-[10px] font-bold text-[var(--mh-muted)]">Pending PDF check</div>
                </div>
                <div className="rounded-[12px] border border-[var(--mh-line)] p-2">
                  <div className="text-sm font-black text-sky-700 dark:text-sky-300">
                    {counts.customSchool}
                  </div>
                  <div className="text-[10px] font-bold text-[var(--mh-muted)]">School custom</div>
                </div>
              </div>
            )}

            {/* Grade filter pills */}
            <div className="flex flex-wrap gap-1.5">
              {(overview?.effective.grades ?? []).map((g) => (
                <button
                  key={g.code}
                  type="button"
                  onClick={() => setSelectedGradeCode(g.code)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold border ${
                    selectedGradeCode === g.code
                      ? 'bg-[var(--mh-navy)] text-white border-[var(--mh-navy)]'
                      : 'border-[var(--mh-line)] text-[var(--mh-muted)] hover:bg-[var(--mh-bg)]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            {/* Learning area list for selected grade */}
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {areasForGrade.length === 0 ? (
                <div className="rounded-[14px] border border-dashed border-[var(--mh-line)] p-4 text-center space-y-1">
                  <BookOpen className="h-5 w-5 mx-auto text-[var(--mh-muted)]" aria-hidden="true" />
                  <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    No verified default learning areas configured for this grade yet
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Senior School (Grades 10–12) allocations are intentionally left unset until configured by your Headteacher or DOS.
                  </p>
                </div>
              ) : (
                areasForGrade.map((la) => {
                  const isCustom = la.badge === 'school_customisation';
                  return (
                    <div
                      key={la.key}
                      className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/50 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {la.gradeLabel} · {la.name}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isCustom
                                ? 'bg-sky-100 text-sky-900'
                                : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            {isCustom ? 'School customisation' : 'Official default'}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5">
                          {la.lessonsPerWeek !== null ? `${la.lessonsPerWeek} lessons/wk · ${la.lessonMinutes} min` : 'Allocation pending'} ·{' '}
                          {la.strands.length} strands ·{' '}
                          {la.strands.reduce((n, s) => n + s.subStrands.filter((ss) => !ss.disabled).length, 0)} sub-strands
                        </p>
                      </div>
                      <span className="text-[10px] font-bold text-[var(--mh-muted)]">
                        {la.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {sortedDesigns.length > 0 && (
              <div className="pt-2 border-t border-[var(--mh-line)] space-y-1.5">
                <p className="text-[11px] font-extrabold text-[var(--mh-muted)] uppercase tracking-wide">
                  Legacy school-imported CSV designs ({sortedDesigns.length})
                </p>
                {sortedDesigns.map((d) => (
                  <div
                    key={d.path}
                    className="rounded-[12px] border border-[var(--mh-line)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold">
                      {d.body.gradeLabel || `Grade ${d.body.grade}`} · {d.body.learningArea} ({d.body.subStrands?.length ?? 0} sub-strands)
                    </span>
                    {isHead && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLegacy(d.path, `${d.body.gradeLabel} ${d.body.learningArea}`)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded-full"
                        aria-label={`Remove ${d.body.gradeLabel} ${d.body.learningArea}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {!canEdit && (
              <div className="rounded-[12px] border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                Only the Headteacher or Director of Studies can approve imported designs. Drafts submitted by teachers require approval.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mh-label block mb-1">Grade</label>
                <select value={grade} onChange={(e) => setGrade(e.target.value)} className="mh-input w-full">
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
            </div>

            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste verified rows from Excel / Google Sheets / CSV..."
              className="mh-input w-full text-xs font-mono"
            />
            <div className="rounded-[12px] border border-[var(--mh-line)] px-3 py-2 text-xs font-semibold text-[var(--mh-muted)]">
              Parsed preview: <strong>{parsedRows.length} sub-strand{parsedRows.length === 1 ? '' : 's'}</strong>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
