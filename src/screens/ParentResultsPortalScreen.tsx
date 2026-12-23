import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { KnecPathwaysCard } from '../components/results/ResultsAnalysisPanel';
import { useToast } from '../context/ToastContext';
import { trackAnalyticsEvent } from '../lib/analyticsTracker';
import { PRODUCT_POWERED_BY } from '../lib/brand';
import { downloadReportPdf } from '../lib/download';
import {
  buildParentPortalReportSpec,
  fetchParentPortalMeta,
  lookupParentPortalResult,
  type PortalExamMeta,
  type PortalLookupResponse,
  type PortalScoreCell,
} from '../lib/portalSync';
import { computeKnecPathwayPercentages } from '../lib/resultsAnalysis';

interface PortalSchoolMetaItem {
  schoolId: string;
  schoolName: string;
  schoolMotto: string;
  schoolBadge: string | null;
}

const CBC_SUBJECT_NAMES: Record<string, string> = {
  IND: 'Indigenous Language Activities',
  KIS: 'Kiswahili',
  ENG: 'English',
  MAT: 'Mathematics',
  CRE: 'Christian Religious Education',
  IRE: 'Islamic Religious Education',
  HRE: 'Hindu Religious Education',
  ENV: 'Environmental Activities',
  CRA: 'Creative Activities',
  AGR: 'Agriculture & Nutrition',
  SST: 'Social Studies',
  CAR: 'Creative Arts',
  SCT: 'Science & Technology',
  SCI: 'Science & Technology',
  INT: 'Integrated Science',
  PRE: 'Pre-Technical Studies',
  CAS: 'Creative Arts & Sports',
  BUS: 'Business Studies',
  HEC: 'Home Science',
  CMP: 'Computer Science',
  SOC: 'Social Studies',
  LIT: 'Literature',
  BIO: 'Biology',
  PHY: 'Physics',
  CHE: 'Chemistry',
  GEO: 'Geography',
  HIS: 'History',
  HIST: 'History',
  KSL: 'Kenyan Sign Language',
  FRE: 'French',
  GER: 'German',
  ARA: 'Arabic',
  MUS: 'Music',
  ART: 'Art & Design',
  PHE: 'Physical & Health Education',
};

function resolveSubjectName(code: string): string {
  const key = code.trim().toUpperCase();
  return CBC_SUBJECT_NAMES[key] || code.trim();
}

function getLevelDescription(cell: PortalScoreCell): string {
  if (cell.absent) return 'Absent';
  const cat = (cell.category || cell.level?.slice(0, 2) || '').toUpperCase();
  if (cat === 'EE') return 'Exceeding Expectation';
  if (cat === 'ME') return 'Meeting Expectation';
  if (cat === 'AE') return 'Approaching Expectation';
  if (cat === 'BE') return 'Below Expectation';
  return '—';
}

function toFileSlug(val: string): string {
  return (
    val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'results'
  );
}

function formatGradeSummary(grades?: string[]): string {
  if (!grades || grades.length === 0) return '';
  const cleaned = Array.from(new Set(grades.map((g) => g.trim()).filter(Boolean)));
  if (cleaned.length === 0) return '';
  if (cleaned.length <= 4) return cleaned.join(', ');
  return `${cleaned.slice(0, 4).join(', ')} +${cleaned.length - 4} more`;
}

export function ParentResultsPortalScreen() {
  const { showError, showSuccess } = useToast();
  const [searchParams] = useSearchParams();
  const params = useParams<{ slug?: string }>();
  const location = useLocation();

  const routeSlug = useMemo(() => {
    if (params.slug) return params.slug.trim().toLowerCase();
    if (location.pathname.startsWith('/results/')) {
      const seg = location.pathname.slice('/results/'.length).split('/')[0] || '';
      try {
        return decodeURIComponent(seg).trim().toLowerCase();
      } catch {
        return seg.trim().toLowerCase();
      }
    }
    return '';
  }, [params.slug, location.pathname]);

  const querySchoolId = (searchParams.get('school') || '').trim();
  const queryExamId = (searchParams.get('exam') || '').trim();

  const [schools, setSchools] = useState<PortalSchoolMetaItem[]>([]);
  const [exams, setExams] = useState<PortalExamMeta[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [selectedSchoolId, setSelectedSchoolId] = useState(querySchoolId);
  const [admInput, setAdmInput] = useState('');
  const [firstNameInput, setFirstNameInput] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);

  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<PortalLookupResponse | null>(null);

  const loadMeta = useCallback(async () => {
    setLoadingMeta(true);
    setMetaError(null);
    try {
      const { schools: schoolList, exams: examList } = await fetchParentPortalMeta({
        schoolId: querySchoolId || undefined,
        slug: routeSlug || undefined,
      });
      setSchools(schoolList);
      setExams(examList);

      if (querySchoolId) {
        setSelectedSchoolId(querySchoolId);
      } else if (routeSlug && examList.length > 0) {
        const matched = examList.find((e) => (e.slug || '').toLowerCase() === routeSlug);
        if (matched?.schoolId) setSelectedSchoolId(matched.schoolId);
      } else if (schoolList.length > 0 && !selectedSchoolId) {
        setSelectedSchoolId(schoolList[0].schoolId);
      }
    } catch (err) {
      setMetaError(
        err instanceof Error ? err.message : 'Unable to reach assessment portal.'
      );
    } finally {
      setLoadingMeta(false);
    }
  }, [querySchoolId, routeSlug, selectedSchoolId]);

  useEffect(() => {
    void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [querySchoolId, queryExamId, routeSlug]);

  const activeSchoolMeta = useMemo(() => {
    if (result?.school) {
      return {
        schoolId: result.school.schoolId,
        schoolName: result.school.schoolName,
        schoolMotto: result.school.schoolMotto,
        schoolBadge: result.school.schoolBadge,
      };
    }
    return (
      schools.find((s) => s.schoolId === (selectedSchoolId || querySchoolId)) ??
      schools[0] ??
      null
    );
  }, [result, schools, selectedSchoolId, querySchoolId]);

  const lockedExam = useMemo(() => {
    if (routeSlug) {
      const bySlug = exams.find((e) => (e.slug || '').toLowerCase() === routeSlug);
      if (bySlug) return bySlug;
    }
    const targetSchool = selectedSchoolId || querySchoolId;
    const pool = targetSchool
      ? exams.filter((e) => e.schoolId === targetSchool)
      : exams;
    if (queryExamId) {
      return (
        pool.find((e) => e.examId === queryExamId) ??
        exams.find((e) => e.examId === queryExamId) ??
        null
      );
    }
    return pool[0] ?? exams[0] ?? null;
  }, [exams, routeSlug, selectedSchoolId, querySchoolId, queryExamId]);

  const headerExamTitle = result?.exam.examTitle || lockedExam?.examTitle || '';
  const headerReleaseDate =
    result?.exam.publishedDateLabel ||
    result?.exam.dateLabel ||
    lockedExam?.publishedDateLabel ||
    lockedExam?.dateLabel ||
    '';
  const headerGradeLabel = result
    ? result.learner.grade
    : formatGradeSummary(lockedExam?.grades);

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const adm = admInput.trim();
    const firstName = firstNameInput.trim();

    if (!adm) {
      setLookupError('Enter your child’s Admission Number.');
      return;
    }
    if (!firstName || firstName.length < 2) {
      setLookupError('Enter your child’s First Name for verification.');
      return;
    }
    if (!consentChecked) {
      setLookupError('Please tick the Privacy & Access Notice box to continue.');
      return;
    }

    setChecking(true);
    setLookupError(null);
    try {
      const targetExamId = queryExamId || lockedExam?.examId || undefined;
      const verified = await lookupParentPortalResult({
        slug: routeSlug || undefined,
        schoolId: selectedSchoolId || querySchoolId || undefined,
        examId: targetExamId,
        adm,
        firstName,
      });
      setResult(verified);
      trackAnalyticsEvent({
        type: 'feature_action',
        feature: 'parent_portal_lookup',
        label: verified.exam.examTitle,
      });
      showSuccess(`Loaded report for ${verified.learner.name}.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not verify learner details right now.';
      setLookupError(msg);
      showError(msg);
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!result) return;
    const filename = `${toFileSlug(result.learner.name)}-${toFileSlug(
      result.exam.examTitle
    )}-report-card.pdf`;
    downloadReportPdf(filename, buildParentPortalReportSpec(result));
    trackAnalyticsEvent({
      type: 'feature_action',
      feature: 'parent_portal_pdf_download',
      label: result.exam.examTitle,
    });
  };

  const showScoresColumn = Boolean(result && !result.exam.levelsOnly);

  return (
    <div className="min-h-dvh bg-[#f3f4f6] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col px-3 sm:px-6 py-6 sm:py-10">
      <main className="flex-1 w-full max-w-[780px] mx-auto flex flex-col justify-start gap-5">
        {/* Clean Official Centered Result Sheet (matching KNEC KJSEA layout) */}
        <section className="w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-[0_2px_14px_rgba(15,23,42,0.05)] px-5 sm:px-10 py-7 sm:py-9 space-y-6">
          {/* Plain Official Centered Header */}
          <header className="flex flex-col items-center text-center gap-1.5">
            {activeSchoolMeta?.schoolBadge ? (
              <img
                src={activeSchoolMeta.schoolBadge}
                alt={activeSchoolMeta.schoolName}
                className="h-16 w-16 sm:h-[72px] sm:w-[72px] object-contain mb-1.5"
              />
            ) : (
              <ProductLogo
                variant="icon"
                className="!p-1.5 !rounded-xl mb-1.5 !border-0 !bg-transparent !shadow-none"
                imgClassName="h-12 w-12 object-contain"
              />
            )}

            <h1 className="text-[19px] sm:text-[23px] font-bold text-slate-900 dark:text-white tracking-[-0.015em] leading-snug font-[var(--font-head)]">
              {activeSchoolMeta?.schoolName || 'Assessment Results Portal'}
            </h1>

            {headerExamTitle && (
              <p className="text-[17px] sm:text-[20px] font-extrabold text-slate-800 dark:text-slate-100 tracking-[-0.01em] leading-snug font-[var(--font-head)]">
                {headerExamTitle}
              </p>
            )}

            {(headerReleaseDate || headerGradeLabel) && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 pt-0.5">
                {headerReleaseDate && <span>Released: {headerReleaseDate}</span>}
                {headerReleaseDate && headerGradeLabel && <span aria-hidden="true">·</span>}
                {headerGradeLabel && (
                  <span>
                    {result ? `Grade sat: ${headerGradeLabel}` : `Grade: ${headerGradeLabel}`}
                  </span>
                )}
              </p>
            )}
          </header>

          {/* Meta Loading / Error / Empty Notice */}
          {loadingMeta ? (
            <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 py-1">
              <Loader2 className="h-4 w-4 animate-spin text-[#2f7d3a]" aria-hidden="true" />
              <span>Loading released exam details...</span>
            </div>
          ) : metaError ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-rose-800 dark:text-rose-200">{metaError}</p>
              <button
                type="button"
                onClick={() => void loadMeta()}
                className="min-h-[34px] px-3 rounded-md bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-200 inline-flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          ) : !lockedExam ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 text-center leading-relaxed">
              No published assessment links have been synced to this portal yet. Ask the school Head Teacher to release the exam results or share a fresh assessment link.
            </div>
          ) : null}

          {/* Inline 2-Column Lookup Form + Privacy Box + Full-Width Green Button */}
          <form onSubmit={handleLookup} noValidate className="space-y-3.5">
            {!querySchoolId && schools.length > 1 && (
              <div>
                <label htmlFor="portal-school" className="sr-only">
                  School
                </label>
                <select
                  id="portal-school"
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(e.target.value)}
                  className="w-full !min-h-[44px] !h-[44px] !rounded-lg !border !border-slate-300 dark:!border-slate-700 !bg-white dark:!bg-slate-950 !shadow-none !px-3.5 !text-sm !font-medium text-slate-900 dark:text-slate-100"
                >
                  {schools.map((s) => (
                    <option key={s.schoolId} value={s.schoolId}>
                      {s.schoolName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="portal-adm" className="sr-only">
                  Admission Number
                </label>
                <input
                  id="portal-adm"
                  type="text"
                  value={admInput}
                  onChange={(e) => setAdmInput(e.target.value)}
                  placeholder="Admission Number (e.g. 1042)"
                  autoComplete="off"
                  className="w-full !min-h-[46px] !h-[46px] !rounded-lg !border !border-slate-300 dark:!border-slate-700 !bg-white dark:!bg-slate-950 !shadow-none !px-3.5 !text-sm !font-semibold text-slate-900 dark:text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:!border-[#2f7d3a] focus:!ring-2 focus:!ring-[#2f7d3a]/20"
                />
              </div>

              <div>
                <label htmlFor="portal-first-name" className="sr-only">
                  First Name
                </label>
                <input
                  id="portal-first-name"
                  type="text"
                  value={firstNameInput}
                  onChange={(e) => setFirstNameInput(e.target.value)}
                  placeholder="Learner's First Name"
                  autoComplete="off"
                  className="w-full !min-h-[46px] !h-[46px] !rounded-lg !border !border-slate-300 dark:!border-slate-700 !bg-white dark:!bg-slate-950 !shadow-none !px-3.5 !text-sm !font-semibold text-slate-900 dark:text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:!border-[#2f7d3a] focus:!ring-2 focus:!ring-[#2f7d3a]/20"
                />
              </div>
            </div>

            {/* Privacy & Access Notice Box */}
            <label
              htmlFor="portal-privacy-consent"
              className="flex items-start gap-2.5 rounded-lg bg-[#f8f9fa] dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 px-3.5 py-3 cursor-pointer select-none"
            >
              <input
                id="portal-privacy-consent"
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => {
                  setConsentChecked(e.target.checked);
                  if (e.target.checked && lookupError?.includes('Privacy')) {
                    setLookupError(null);
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2f7d3a] accent-[#2f7d3a] shrink-0 cursor-pointer"
              />
              <span className="text-[12px] sm:text-[12.5px] leading-[1.5] text-slate-700 dark:text-slate-300 font-normal">
                <strong className="font-semibold text-slate-900 dark:text-white">
                  Privacy &amp; Access Notice:
                </strong>{' '}
                By accessing this service, you confirm that you are the learner, a parent or guardian, or an authorized school representative, and that you will only use the results for legitimate and lawful purposes. You acknowledge that learner data is protected under the Data Protection Act, 2019, and that any unauthorized access, sharing, or misuse of personal data is prohibited.
              </span>
            </label>

            {lookupError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
              >
                {lookupError}
              </div>
            )}

            <button
              type="submit"
              disabled={checking}
              className="w-full min-h-[46px] rounded-md bg-[#2f7d3a] hover:bg-[#266930] active:bg-[#1f5727] disabled:opacity-65 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              {checking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Searching Results...</span>
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Search Results</span>
                </>
              )}
            </button>
          </form>

          {/* Official Results Slip directly below the form */}
          {result && (
            <div className="pt-2 space-y-5">
              {/* Learner Details Summary Box */}
              <div className="rounded-lg bg-[#f8f9fa] dark:bg-slate-800/45 border border-slate-200/80 dark:border-slate-700/80 px-4 sm:px-5 py-4 text-[13.5px] leading-relaxed">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                  <p className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Admission Number:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                      {result.learner.adm}
                    </span>
                  </p>
                  <p className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Full Name:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 uppercase">
                      {result.learner.name}
                    </span>
                  </p>
                  <p className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Grade Sat:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {result.learner.grade}
                    </span>
                  </p>
                  <p className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      School:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 uppercase">
                      {result.school.schoolName}
                    </span>
                  </p>
                  {result.learner.assessmentNo && (
                    <p className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Assessment Number:{' '}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                        {result.learner.assessmentNo}
                      </span>
                    </p>
                  )}
                  {result.learner.upi && (
                    <p className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white">
                        UPI:{' '}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                        {result.learner.upi}
                      </span>
                    </p>
                  )}
                  {result.exam.term && (
                    <p className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Term:{' '}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {result.exam.term}
                      </span>
                    </p>
                  )}
                  {result.exam.showPosition && result.learner.position && (
                    <p className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Position:{' '}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                        {result.learner.position} of {result.learner.cohortSize}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {/* Clean Subject Results Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200/90 dark:border-slate-700/80">
                <table className="w-full min-w-[460px] border-collapse text-left text-[13.5px]">
                  <thead>
                    <tr className="bg-[#f1f3f5] dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100">
                      <th className="py-3 px-3.5 font-bold whitespace-nowrap">Code</th>
                      <th className="py-3 px-3.5 font-bold whitespace-nowrap">Subject Name</th>
                      {showScoresColumn && (
                        <th className="py-3 px-3.5 font-bold whitespace-nowrap">Score</th>
                      )}
                      <th className="py-3 px-3.5 font-bold whitespace-nowrap">
                        Performance Level
                      </th>
                      <th className="py-3 px-3.5 font-bold whitespace-nowrap">Points</th>
                      <th className="py-3 px-3.5 font-bold whitespace-nowrap">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {result.learner.scores.map((cell) => (
                      <tr key={cell.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3.5 font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {cell.code}
                        </td>
                        <td className="py-3 px-3.5 font-medium text-slate-800 dark:text-slate-100">
                          {resolveSubjectName(cell.code)}
                        </td>
                        {showScoresColumn && (
                          <td className="py-3 px-3.5 font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {cell.absent
                              ? '—'
                              : cell.mark !== null
                              ? `${cell.mark}%`
                              : '—'}
                          </td>
                        )}
                        <td className="py-3 px-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {cell.absent ? 'ABS' : cell.level || '—'}
                        </td>
                        <td className="py-3 px-3.5 font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {cell.points !== null ? cell.points : '—'}
                        </td>
                        <td className="py-3 px-3.5 text-slate-700 dark:text-slate-300">
                          {getLevelDescription(cell)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Quiet Totals Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#f8f9fa] dark:bg-slate-800/45 border border-slate-200/80 dark:border-slate-700/80 px-4 py-3 text-xs sm:text-[13px]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-700 dark:text-slate-200">
                  <span>
                    <strong className="text-slate-900 dark:text-white">Total Points:</strong>{' '}
                    <span className="tabular-nums font-semibold">
                      {result.learner.maxPoints > 0
                        ? `${result.learner.totalPoints} / ${result.learner.maxPoints}`
                        : result.learner.totalPoints}
                    </span>
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">Mean Level:</strong>{' '}
                    <span className="font-semibold">
                      {result.learner.meanLevel
                        ? !result.exam.levelsOnly && result.learner.meanMark !== null
                          ? `${result.learner.meanLevel} (${Math.round(result.learner.meanMark)}%)`
                          : result.learner.meanLevel
                        : '—'}
                    </span>
                  </span>
                </div>

                {(result.exam.publishedBy || result.exam.publishedDateLabel) && (
                  <span className="text-slate-500 dark:text-slate-400">
                    {result.exam.publishedBy ? `Released by ${result.exam.publishedBy}` : ''}
                    {result.exam.publishedBy && result.exam.publishedDateLabel ? ' · ' : ''}
                    {result.exam.publishedDateLabel || ''}
                  </span>
                )}
              </div>

              {/* Pathway guidance kept neatly below the official slip */}
              <KnecPathwaysCard
                pathways={computeKnecPathwayPercentages(result.learner.scores)}
                subtitle="KJSEA Senior School pathway percentages"
              />

              {/* Bottom Official PDF Export (kept out of the top header space) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Verified by <strong className="text-slate-700 dark:text-slate-200">{result.school.schoolName}</strong>
                </p>

                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="min-h-[42px] px-4 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-opacity"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download Official PDF</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="pt-6 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
        {PRODUCT_POWERED_BY}
      </footer>
    </div>
  );
}
