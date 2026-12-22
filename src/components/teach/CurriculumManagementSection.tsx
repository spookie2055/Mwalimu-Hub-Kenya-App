import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  GitCompare,
  History,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  attachCurriculumOnlineSync,
  downloadCurriculumExport,
  duplicateCurriculumConfig,
  fetchCurriculumAuditLogs,
  fetchCurriculumChangeRequests,
  fetchCurriculumCompare,
  fetchCurriculumCoverage,
  fetchCurriculumOverview,
  importCurriculumCsvToSchool,
  restoreOfficialCurriculumDefaults,
  reviewCurriculumChangeRequest,
  saveCustomCurriculumItem,
  submitCurriculumChangeRequest,
  updateSchoolCurriculumSettings,
  type CurriculumOverviewResponse,
} from '../../lib/curriculumApi';
import type {
  CoverageSummary,
  CurriculumAuditLog,
  CurriculumChangeRequest,
  CurriculumDiffItem,
  OverrideBadge,
  VerificationStatus,
} from '../../lib/cbcCurriculumDefaults';
import { GlassCard, SaveButton } from '../ui';

type MgmtTab = 'overview' | 'builder' | 'requests' | 'compare' | 'coverage' | 'audit' | 'io';

function VerificationPill({ status }: { status: VerificationStatus }) {
  const styles: Record<VerificationStatus, string> = {
    officially_verified: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
    partially_verified: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
    pending_verification: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    custom_school: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200',
  };
  const labels: Record<VerificationStatus, string> = {
    officially_verified: 'Officially verified',
    partially_verified: 'Partially verified',
    pending_verification: 'Pending verification',
    custom_school: 'Custom school content',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function BadgeChip({ badge }: { badge: OverrideBadge }) {
  const map: Record<OverrideBadge, { label: string; cls: string }> = {
    official_default: { label: 'Official default', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    school_customisation: { label: 'School customisation', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    pending_approval: { label: 'Pending approval', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    deprecated: { label: 'Deprecated', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  };
  const info = map[badge];
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${info.cls}`}>
      {info.label}
    </span>
  );
}

export function CurriculumManagementSection() {
  const { activeSchoolId } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();

  const [tab, setTab] = useState<MgmtTab>('overview');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<CurriculumOverviewResponse | null>(null);
  const [diffs, setDiffs] = useState<CurriculumDiffItem[]>([]);
  const [requests, setRequests] = useState<CurriculumChangeRequest[]>([]);
  const [logs, setLogs] = useState<CurriculumAuditLog[]>([]);
  const [coverage, setCoverage] = useState<CoverageSummary | null>(null);
  const [busy, setBusy] = useState(false);

  // Builder form state
  const [builderMode, setBuilderMode] = useState<'sub_strand' | 'strand' | 'learning_area' | 'lesson_allocation'>('sub_strand');
  const [selectedGrade, setSelectedGrade] = useState('G7');
  const [selectedLaCode, setSelectedLaCode] = useState('MAT');
  const [customName, setCustomName] = useState('');
  const [customNumber, setCustomNumber] = useState('');
  const [customLessons, setCustomLessons] = useState(4);
  const [customOutcomes, setCustomOutcomes] = useState('');
  const [customExperiences, setCustomExperiences] = useState('');
  const [customKiqs, setCustomKiqs] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [submitForApproval, setSubmitForApproval] = useState(false);

  // Teacher suggestion form state
  const [reqType, setReqType] = useState<'teacher_suggestion' | 'error_report'>('teacher_suggestion');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');

  // CSV import form state
  const [csvGrade, setCsvGrade] = useState('Grade 7');
  const [csvLa, setCsvLa] = useState('Mathematics');
  const [csvText, setCsvText] = useState('');

  // Grade/learning-area toggle state
  const [selectedOverviewGrade, setSelectedOverviewGrade] = useState('G7');

  const refreshAll = useCallback(async () => {
    if (!activeSchoolId) return;
    setLoading(true);
    try {
      const ov = await fetchCurriculumOverview(activeSchoolId);
      setOverview(ov);
      const [cmp, reqRes, covRes] = await Promise.all([
        fetchCurriculumCompare(activeSchoolId).catch(() => ({ diffs: [] })),
        fetchCurriculumChangeRequests(activeSchoolId).catch(() => ({ requests: [] })),
        fetchCurriculumCoverage(activeSchoolId).catch(() => ({ coverage: null })),
      ]);
      setDiffs(cmp.diffs);
      setRequests(reqRes.requests);
      setCoverage(covRes.coverage);
      if (ov.permissions.canViewAuditLogs) {
        const logRes = await fetchCurriculumAuditLogs(activeSchoolId).catch(() => ({ logs: [] }));
        setLogs(logRes.logs);
      }
    } catch (err) {
      showError(err);
    } finally {
      setLoading(false);
    }
  }, [activeSchoolId, showError]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!activeSchoolId) return;
    return attachCurriculumOnlineSync(activeSchoolId, (count) => {
      showSuccess(`Synced ${count} offline teaching record${count === 1 ? '' : 's'}.`);
      void refreshAll();
    });
  }, [activeSchoolId, refreshAll, showSuccess]);

  const gradeLearningAreas = useMemo(() => {
    if (!overview) return [];
    return overview.effective.learningAreas.filter((la) => la.gradeCode === selectedGrade);
  }, [overview, selectedGrade]);

  const overviewGradeAreas = useMemo(() => {
    if (!overview) return [];
    return overview.effective.learningAreas.filter((la) => la.gradeCode === selectedOverviewGrade);
  }, [overview, selectedOverviewGrade]);

  const perms = overview?.permissions;

  const handleToggleGrade = async (gradeCode: string) => {
    if (!overview || !perms?.canEditSchoolConfig || !activeSchoolId) return;
    const current = new Set(overview.effective.schoolSettings.enabledGradeCodes);
    if (current.has(gradeCode)) current.delete(gradeCode);
    else current.add(gradeCode);
    setBusy(true);
    try {
      await updateSchoolCurriculumSettings({
        schoolId: activeSchoolId,
        enabledGradeCodes: Array.from(current),
        reason: `Toggled grade ${gradeCode} availability`,
      });
      showSuccess('Updated grade availability.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleAdoptLatestVersion = async () => {
    if (!perms?.canApproveChanges || !activeSchoolId) return;
    setBusy(true);
    try {
      await updateSchoolCurriculumSettings({
        schoolId: activeSchoolId,
        adoptLatestVersion: true,
        reason: 'Headteacher adopted latest official KICD version',
      });
      showSuccess('Adopted latest official Kenya CBC version.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCustom = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms?.canEditSchoolConfig || !activeSchoolId) return;
    setBusy(true);
    try {
      let payload: Record<string, unknown> = {};
      if (builderMode === 'lesson_allocation') {
        payload = { lessonsPerWeek: Math.max(0, Math.min(20, Number(customLessons) || 0)) };
      } else if (builderMode === 'learning_area') {
        if (!customName.trim()) {
          showError('Enter a learning area name.');
          setBusy(false);
          return;
        }
        payload = { name: customName.trim(), lessonsPerWeek: Number(customLessons) || 4 };
      } else if (builderMode === 'strand') {
        if (!customName.trim()) {
          showError('Enter a strand name.');
          setBusy(false);
          return;
        }
        payload = { name: customName.trim(), strandNumber: customNumber.trim() || 'C1' };
      } else {
        if (!customName.trim()) {
          showError('Enter a sub-strand name.');
          setBusy(false);
          return;
        }
        payload = {
          name: customName.trim(),
          subStrandNumber: customNumber.trim() || undefined,
          suggestedLessons: Math.max(1, Number(customLessons) || 4),
          outcomes: customOutcomes
            .split(/[;\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
          experiences: customExperiences
            .split(/[;\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
          keyInquiryQuestions: customKiqs
            .split(/[;\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
        };
      }

      const res = await saveCustomCurriculumItem({
        schoolId: activeSchoolId,
        entityType: builderMode,
        gradeCode: selectedGrade,
        learningAreaCode:
          builderMode === 'learning_area'
            ? (customNumber || customName).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'CUST'
            : selectedLaCode,
        operation: builderMode === 'lesson_allocation' ? 'update' : 'create',
        payload,
        reason: customReason.trim() || 'School curriculum customisation',
        submitForApproval: !perms.canApproveChanges && submitForApproval,
      });

      showSuccess(
        res.changeRequest
          ? 'Submitted major change to Headteacher for approval.'
          : 'Saved school curriculum customisation (official default preserved).'
      );
      setCustomName('');
      setCustomNumber('');
      setCustomOutcomes('');
      setCustomExperiences('');
      setCustomKiqs('');
      setCustomReason('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!perms?.canEditSchoolConfig || !activeSchoolId) return;
    setBusy(true);
    try {
      const label = `School Config Snapshot ${new Date().toISOString().slice(0, 10)}`;
      await duplicateCurriculumConfig(label, activeSchoolId);
      showSuccess(`Duplicated configuration as "${label}".`);
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreDefaults = async () => {
    if (!perms?.canRestoreDefaults || !activeSchoolId) {
      showWarning('Only the Headteacher can restore official defaults.');
      return;
    }
    setBusy(true);
    try {
      const res = await restoreOfficialCurriculumDefaults(
        'Headteacher restored official Kenya CBC defaults from Academic Configuration',
        activeSchoolId
      );
      showSuccess(
        `Restored official ${res.restoredToVersion} defaults (${res.archivedOverrides} custom override${
          res.archivedOverrides === 1 ? '' : 's'
        } archived; historical schemes preserved).`
      );
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitSuggestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSchoolId) return;
    if (!reqTitle.trim() || !reqDesc.trim()) {
      showError('Enter both a title and details.');
      return;
    }
    setBusy(true);
    try {
      await submitCurriculumChangeRequest({
        schoolId: activeSchoolId,
        requestType: reqType,
        entityType: 'general',
        gradeCode: selectedGrade,
        learningAreaCode: selectedLaCode,
        title: reqTitle.trim(),
        description: reqDesc.trim(),
      });
      showSuccess('Submitted for Headteacher review.');
      setReqTitle('');
      setReqDesc('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleReviewRequest = async (id: string, decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await reviewCurriculumChangeRequest(
        id,
        decision,
        decision === 'approved' ? 'Approved by Headteacher' : 'Rejected by Headteacher'
      );
      showSuccess(`Change request ${decision}.`);
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = async () => {
    if (!activeSchoolId || !csvText.trim()) return;
    setBusy(true);
    try {
      const res = await importCurriculumCsvToSchool({
        schoolId: activeSchoolId,
        grade: csvGrade,
        learningArea: csvLa,
        rawText: csvText,
      });
      showSuccess(
        res.approvedImmediately
          ? `Imported ${res.importedCount} sub-strands into active school curriculum.`
          : `Imported ${res.importedCount} sub-strands pending Headteacher approval.`
      );
      setCsvText('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          <BookOpen className="h-4 w-4 animate-pulse" aria-hidden="true" />
          Loading Academic Configuration → Curriculum Management…
        </div>
      </GlassCard>
    );
  }

  if (!overview) return null;

  const { counts } = overview.effective;

  const tabs: Array<{ id: MgmtTab; label: string; icon: typeof BookOpen; show: boolean }> = [
    { id: 'overview', label: 'Defaults & Active', icon: BookOpen, show: true },
    { id: 'builder', label: 'Custom Builder', icon: Plus, show: Boolean(perms?.canEditSchoolConfig) },
    {
      id: 'requests',
      label: `Approvals${counts.pendingRequests > 0 ? ` (${counts.pendingRequests})` : ''}`,
      icon: Send,
      show: true,
    },
    { id: 'compare', label: `Compare (${diffs.length})`, icon: GitCompare, show: true },
    { id: 'coverage', label: 'Coverage', icon: BarChart3, show: true },
    { id: 'audit', label: 'Audit Log', icon: History, show: Boolean(perms?.canViewAuditLogs) },
    { id: 'io', label: 'Import / Export', icon: Upload, show: true },
  ];

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-muted)]">
            Academic Configuration
          </p>
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-2">
            <Layers className="h-4 w-4" aria-hidden="true" />
            Curriculum Management — Kenya CBC
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
            Active: <strong>{overview.effective.activeSchoolVersionTag}</strong> · Last synced{' '}
            {new Date(overview.effective.lastSyncedAt).toLocaleString()}
            {overview.storageMode !== 'supabase' && (
              <span className="ml-2 text-amber-700 dark:text-amber-300">
                (Server fallback active — run migration 20261222 in Supabase SQL Editor)
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={busy}
            className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Sync
          </button>
          {perms?.canEditSchoolConfig && (
            <button
              type="button"
              onClick={() => void handleDuplicate()}
              disabled={busy}
              className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Duplicate config
            </button>
          )}
          {perms?.canRestoreDefaults && (
            <button
              type="button"
              onClick={() => void handleRestoreDefaults()}
              disabled={busy}
              className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-200"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restore defaults
            </button>
          )}
        </div>
      </div>

      {overview.effective.updateAvailable && (
        <div className="rounded-[14px] border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              New official KICD version available: <strong>{overview.effective.officialVersionTag}</strong>. Existing school customisations are preserved until the Headteacher adopts it.
            </span>
          </div>
          {perms?.canApproveChanges && (
            <button
              type="button"
              onClick={() => void handleAdoptLatestVersion()}
              disabled={busy}
              className="btn-primary !min-h-[34px] !px-3 text-xs"
            >
              Adopt {overview.effective.officialVersionTag}
            </button>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--mh-line)] pb-2.5">
        {tabs
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`${
                  active ? 'btn-primary' : 'btn-tonal'
                } !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1.5`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* TAB 1: OVERVIEW & DEFAULTS */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
              <p className="text-[11px] font-bold text-[var(--mh-muted)]">Learning Areas</p>
              <p className="text-xl font-black text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {counts.learningAreasCount}
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
              <p className="text-[11px] font-bold text-[var(--mh-muted)]">Strands / Sub-strands</p>
              <p className="text-xl font-black text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {counts.strandsCount} / {counts.subStrandsCount}
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">Officially Verified</p>
              <p className="text-xl font-black text-emerald-800 dark:text-emerald-200">
                {counts.officiallyVerified}
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
              <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300">School Overrides</p>
              <p className="text-xl font-black text-sky-800 dark:text-sky-200">
                {counts.schoolOverrides}
              </p>
            </div>
          </div>

          <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/40 p-3 space-y-2">
            <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Education Levels &amp; Grade Availability
            </p>
            <div className="flex flex-wrap gap-1.5">
              {overview.effective.grades.map((g) => {
                const enabled =
                  overview.effective.schoolSettings.enabledGradeCodes.length === 0
                    ? g.configured
                    : overview.effective.schoolSettings.enabledGradeCodes.includes(g.code);
                return (
                  <button
                    key={g.code}
                    type="button"
                    onClick={() => setSelectedOverviewGrade(g.code)}
                    onDoubleClick={() => perms?.canEditSchoolConfig && void handleToggleGrade(g.code)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                      selectedOverviewGrade === g.code
                        ? 'bg-[var(--mh-navy)] text-white border-[var(--mh-navy)]'
                        : enabled
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    {g.label}
                    {!g.configured && ' (Pending)'}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
              {perms?.canEditSchoolConfig
                ? 'Click a grade to inspect its learning areas. Double-click a grade to toggle availability for your school.'
                : 'Click a grade to inspect its active learning areas and verification statuses.'}
            </p>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {overviewGradeAreas.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-[var(--mh-line)] p-4 text-xs font-semibold text-[var(--mh-muted)]">
                No verified default learning areas configured yet for this grade (Senior School Grades 10–12 are intentionally left unconfigured until pathway allocations are set).
              </div>
            ) : (
              overviewGradeAreas.map((la) => (
                <div
                  key={la.key}
                  className="rounded-[14px] border border-[var(--mh-line)] p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {la.name}
                      </span>
                      <BadgeChip badge={la.badge} />
                      <VerificationPill status={la.verificationStatus} />
                    </div>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5">
                      {la.lessonsPerWeek !== null ? `${la.lessonsPerWeek} lessons/wk · ${la.lessonMinutes} min` : 'Allocation pending'} ·{' '}
                      {la.strands.length} strand{la.strands.length === 1 ? '' : 's'} ·{' '}
                      {la.strands.reduce((n, s) => n + s.subStrands.filter((ss) => !ss.disabled).length, 0)} sub-strands
                    </p>
                    <p className="text-[10px] font-medium text-[var(--mh-muted)]">
                      Source: {la.sourceDocument}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOM CURRICULUM BUILDER */}
      {tab === 'builder' && perms?.canEditSchoolConfig && (
        <form onSubmit={handleSaveCustom} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="mh-label block mb-1">Item type</label>
              <select
                value={builderMode}
                onChange={(e) => setBuilderMode(e.target.value as typeof builderMode)}
                className="mh-input w-full"
              >
                <option value="sub_strand">Add custom sub-strand</option>
                <option value="strand">Add custom strand</option>
                <option value="lesson_allocation">Override weekly lesson allocation</option>
                <option value="learning_area">Add custom learning area</option>
              </select>
            </div>
            <div>
              <label className="mh-label block mb-1">Grade</label>
              <select
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                className="mh-input w-full"
              >
                {overview.effective.grades.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
            {builderMode !== 'learning_area' && (
              <div>
                <label className="mh-label block mb-1">Learning area</label>
                <select
                  value={selectedLaCode}
                  onChange={(e) => setSelectedLaCode(e.target.value)}
                  className="mh-input w-full"
                >
                  {gradeLearningAreas.map((la) => (
                    <option key={la.code} value={la.code}>
                      {la.name}
                    </option>
                  ))}
                  {gradeLearningAreas.length === 0 && <option value="MAT">Mathematics</option>}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {builderMode !== 'lesson_allocation' && (
              <>
                <div className="sm:col-span-2">
                  <label className="mh-label block mb-1">
                    {builderMode === 'learning_area' ? 'Learning area name' : builderMode === 'strand' ? 'Strand name' : 'Sub-strand name'}
                  </label>
                  <input
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. Digital Citizenship & Coding"
                    className="mh-input w-full"
                  />
                </div>
                <div>
                  <label className="mh-label block mb-1">Code / number</label>
                  <input
                    value={customNumber}
                    onChange={(e) => setCustomNumber(e.target.value)}
                    placeholder="e.g. 2.3 or DIG"
                    className="mh-input w-full"
                  />
                </div>
              </>
            )}
            {(builderMode === 'sub_strand' || builderMode === 'lesson_allocation' || builderMode === 'learning_area') && (
              <div>
                <label className="mh-label block mb-1">
                  {builderMode === 'sub_strand' ? 'Suggested lessons' : 'Lessons per week'}
                </label>
                <input
                  type="number"
                  min={builderMode === 'lesson_allocation' ? 0 : 1}
                  max={20}
                  value={customLessons}
                  onChange={(e) => setCustomLessons(Number(e.target.value))}
                  className="mh-input w-full"
                />
              </div>
            )}
          </div>

          {builderMode === 'sub_strand' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mh-label block mb-1">Specific learning outcomes (one per line or ;)</label>
                <textarea
                  rows={3}
                  value={customOutcomes}
                  onChange={(e) => setCustomOutcomes(e.target.value)}
                  className="mh-input w-full text-xs"
                  placeholder="Describe safe online habits; Apply basic problem-solving..."
                />
              </div>
              <div>
                <label className="mh-label block mb-1">Suggested learning experiences (one per line or ;)</label>
                <textarea
                  rows={3}
                  value={customExperiences}
                  onChange={(e) => setCustomExperiences(e.target.value)}
                  className="mh-input w-full text-xs"
                  placeholder="Group discussion; Guided hands-on activity..."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mh-label block mb-1">Key inquiry questions</label>
                <input
                  value={customKiqs}
                  onChange={(e) => setCustomKiqs(e.target.value)}
                  className="mh-input w-full text-xs"
                  placeholder="How can we stay safe and responsible online?"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mh-label block mb-1">Reason for customisation (recorded in audit log)</label>
            <input
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              className="mh-input w-full text-xs"
              placeholder="e.g. Aligned to school timetable / local context"
            />
          </div>

          {!perms.canApproveChanges && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
              <input
                type="checkbox"
                checked={submitForApproval}
                onChange={(e) => setSubmitForApproval(e.target.checked)}
              />
              Mark as major change requiring Headteacher approval
            </label>
          )}

          <div className="flex justify-end">
            <SaveButton
              saving={busy}
              idleLabel={submitForApproval && !perms.canApproveChanges ? 'Submit for approval' : 'Save school override'}
              savingLabel="Saving..."
              className="!min-h-[40px] !px-4 text-xs"
            />
          </div>
        </form>
      )}

      {/* TAB 3: APPROVALS & TEACHER SUGGESTIONS */}
      {tab === 'requests' && (
        <div className="space-y-4">
          {perms?.canSubmitSuggestion && (
            <form onSubmit={handleSubmitSuggestion} className="rounded-[14px] border border-[var(--mh-line)] p-3 space-y-2.5">
              <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Suggest curriculum change or report an error
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={reqType}
                  onChange={(e) => setReqType(e.target.value as typeof reqType)}
                  className="mh-input text-xs"
                >
                  <option value="teacher_suggestion">Change suggestion</option>
                  <option value="error_report">Report error / typo</option>
                </select>
                <input
                  value={reqTitle}
                  onChange={(e) => setReqTitle(e.target.value)}
                  placeholder="Short title"
                  className="mh-input sm:col-span-2 text-xs"
                />
              </div>
              <textarea
                rows={2}
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
                placeholder="Describe what should be updated or corrected (include KICD document & page if known)..."
                className="mh-input w-full text-xs"
              />
              <div className="flex justify-end">
                <button type="submit" disabled={busy} className="btn-primary !min-h-[36px] !px-4 text-xs">
                  Submit request
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {requests.length === 0 ? (
              <p className="text-xs font-semibold text-[var(--mh-muted)] py-3">No change requests submitted yet.</p>
            ) : (
              requests.map((r) => (
                <div key={r.id} className="rounded-[14px] border border-[var(--mh-line)] p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {r.title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-900'
                          : r.status === 'rejected'
                          ? 'bg-rose-100 text-rose-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">{r.description}</p>
                  <p className="text-[10px] font-semibold text-[var(--mh-muted)]">
                    By {r.submittedByName} ({r.submittedByRole}) · {new Date(r.createdAt).toLocaleDateString()}
                  </p>
                  {r.status === 'pending' && perms?.canApproveChanges && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewRequest(r.id, 'approved')}
                        className="btn-primary !min-h-[32px] !px-3 text-xs"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewRequest(r.id, 'rejected')}
                        className="btn-tonal !min-h-[32px] !px-3 text-xs text-rose-700"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: COMPARE AGAINST OFFICIAL DEFAULTS */}
      {tab === 'compare' && (
        <div className="space-y-2">
          {diffs.length === 0 ? (
            <div className="rounded-[14px] border border-[var(--mh-line)] p-4 flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/30">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Your school is currently running the unmodified official Kenya CBC defaults ({overview.effective.activeSchoolVersionTag}).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--mh-line)] text-[11px] font-bold text-[var(--mh-muted)]">
                    <th className="py-2 pr-3">Change</th>
                    <th className="py-2 pr-3">Official Default</th>
                    <th className="py-2 pr-3">School Value</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">By / Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {diffs.map((d) => (
                    <tr key={`${d.entityType}-${d.targetKey}`} className="border-b border-[var(--mh-line)]/60">
                      <td className="py-2 pr-3 font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{d.summary}</td>
                      <td className="py-2 pr-3 text-[var(--mh-muted)]">{d.defaultValue || '—'}</td>
                      <td className="py-2 pr-3 font-semibold text-sky-800 dark:text-sky-300">{d.schoolValue || '—'}</td>
                      <td className="py-2 pr-3"><BadgeChip badge={d.badge} /></td>
                      <td className="py-2 text-[11px] text-[var(--mh-muted)]">
                        {d.modifiedBy} · {d.reason || 'Customised'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: COVERAGE DASHBOARD */}
      {tab === 'coverage' && (
        <div className="space-y-3">
          <div className="rounded-[14px] border border-sky-200 bg-sky-50/70 dark:bg-sky-950/30 p-3 text-xs font-semibold text-sky-900 dark:text-sky-200 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            Coverage strictly reflects <strong>actual completed teaching records</strong> logged from lessons. Generating schemes of work never counts as syllabus coverage.
          </div>
          {coverage && (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)]">Overall Coverage</p>
                  <p className="text-2xl font-black text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {coverage.coveragePercent}%
                  </p>
                </div>
                <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)]">Sub-strands Taught</p>
                  <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                    {coverage.taughtSubStrands}
                  </p>
                </div>
                <div className="rounded-[14px] border border-[var(--mh-line)] p-3">
                  <p className="text-[11px] font-bold text-[var(--mh-muted)]">Total Active</p>
                  <p className="text-2xl font-black text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {coverage.totalSubStrands}
                  </p>
                </div>
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {coverage.byGrade.map((g) => (
                  <div key={g.gradeCode} className="rounded-[12px] border border-[var(--mh-line)] px-3 py-2 flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{g.gradeLabel}</span>
                    <div className="flex-1 max-w-[200px] h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${g.percent}%` }} />
                    </div>
                    <span className="text-xs font-bold text-[var(--mh-muted)] w-20 text-right">
                      {g.taught}/{g.total} ({g.percent}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 6: AUDIT LOG */}
      {tab === 'audit' && perms?.canViewAuditLogs && (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {logs.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">No audit entries recorded yet.</p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="rounded-[12px] border border-[var(--mh-line)] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{l.action}</span>
                  <span className="text-[10px] font-semibold text-[var(--mh-muted)] flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {new Date(l.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  {l.actorName} ({l.actorRole}) · {l.entityType} {l.targetKey ? `· ${l.targetKey}` : ''}
                </p>
                {l.reason && <p className="text-[11px] text-[var(--mh-muted)] mt-0.5">{l.reason}</p>}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 7: IMPORT / EXPORT */}
      {tab === 'io' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadCurriculumExport('csv', activeSchoolId)}
              className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV (formula-safe)
            </button>
            <button
              type="button"
              onClick={() => void downloadCurriculumExport('json', activeSchoolId)}
              className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export JSON
            </button>
          </div>

          {perms?.canEditSchoolConfig && (
            <div className="rounded-[14px] border border-[var(--mh-line)] p-3 space-y-2.5">
              <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Import verified curriculum CSV / table (Secondary admin tool)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input value={csvGrade} onChange={(e) => setCsvGrade(e.target.value)} className="mh-input text-xs" placeholder="Grade 7" />
                <input value={csvLa} onChange={(e) => setCsvLa(e.target.value)} className="mh-input text-xs" placeholder="Mathematics" />
              </div>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="mh-input w-full text-xs font-mono"
                placeholder="Paste verified CSV/TSV rows (Strand, Sub-strand, Suggested Lessons, Outcomes, ...)"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || !csvText.trim()}
                  onClick={() => void handleCsvImport()}
                  className="btn-primary !min-h-[36px] !px-4 text-xs"
                >
                  Import to school config
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
}
