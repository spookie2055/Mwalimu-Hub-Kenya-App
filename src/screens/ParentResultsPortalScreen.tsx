import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  Download,
  FileSearch,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { KnecPathwaysCard } from '../components/results/ResultsAnalysisPanel';
import { GlassCard, Pill, SaveButton, StatGrid, StatTile, levelToPillTone } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { trackAnalyticsEvent } from '../lib/analyticsTracker';
import { PRODUCT_POWERED_BY } from '../lib/brand';
import { downloadReportPdf } from '../lib/download';
import {
  buildParentPortalReportSpec,
  type PortalLookupResponse,
} from '../lib/portalSync';
import { computeKnecPathwayPercentages } from '../lib/resultsAnalysis';

interface PortalSchoolMetaItem {
  schoolId: string;
  schoolName: string;
  schoolMotto: string;
  schoolBadge: string | null;
}

interface PortalExamMetaItem {
  schoolId: string;
  schoolName: string;
  examId: string;
  slug?: string;
  examTitle: string;
  term: string;
  dateLabel: string;
}

function toFileSlug(val: string): string {
  return (
    val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'results'
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function ParentResultsPortalScreen() {
  const { session } = useAuth();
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
  const [exams, setExams] = useState<PortalExamMetaItem[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [selectedSchoolId, setSelectedSchoolId] = useState(querySchoolId);
  const [admInput, setAdmInput] = useState('');

  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<PortalLookupResponse | null>(null);

  const loadMeta = useCallback(async () => {
    setLoadingMeta(true);
    setMetaError(null);
    try {
      const metaParams = new URLSearchParams();
      if (querySchoolId) metaParams.set('school', querySchoolId);
      if (routeSlug) metaParams.set('slug', routeSlug);
      const qs = metaParams.toString() ? `?${metaParams.toString()}` : '';
      const res = await fetch(`/api/portal/school-meta${qs}`, {
        headers: { Accept: 'application/json' },
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('Could not load published exam portal details.');
      }
      const json = (await res.json()) as {
        schools?: PortalSchoolMetaItem[];
        exams?: PortalExamMetaItem[];
      };
      const schoolList = Array.isArray(json.schools) ? json.schools : [];
      const examList = Array.isArray(json.exams) ? json.exams : [];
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

  // Fixed single exam locked to this link (?exam=... or /results/<slug>) or most recent published exam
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

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const adm = admInput.trim();

    if (!adm) {
      setLookupError('Enter your child’s Admission Number.');
      return;
    }

    setChecking(true);
    setLookupError(null);
    try {
      const targetExamId = queryExamId || lockedExam?.examId || undefined;
      const res = await fetch('/api/portal/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: routeSlug || undefined,
          schoolId: selectedSchoolId || querySchoolId || undefined,
          examId: targetExamId,
          adm,
        }),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        throw new Error('Published exam lookup service is unavailable on this host.');
      }
      const data = (await res.json().catch(() => ({}))) as Partial<PortalLookupResponse> & {
        error?: string;
      };
      if (!res.ok || !data.ok || !data.learner || !data.exam || !data.school) {
        throw new Error(
          data.error || 'No matching result found for that Admission Number.'
        );
      }

      const verified = data as PortalLookupResponse;
      setResult(verified);
      trackAnalyticsEvent({
        type: 'feature_action',
        feature: 'parent_portal_lookup',
        label: verified.exam.examTitle,
      });
      showSuccess(`Loaded report for ${verified.learner.name}.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not verify Admission Number right now.';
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

  const handleResetLookup = () => {
    setResult(null);
    setLookupError(null);
  };

  return (
    <div className="min-h-dvh bg-[var(--mh-bg)] text-[var(--mh-text)] flex flex-col">
      {/* Top School Assessment Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {activeSchoolMeta?.schoolBadge ? (
              <img
                src={activeSchoolMeta.schoolBadge}
                alt={activeSchoolMeta.schoolName}
                className="h-10 w-10 rounded-[12px] object-contain bg-white border border-[var(--mh-line)] p-0.5 shrink-0"
              />
            ) : (
              <ProductLogo
                variant="icon"
                className="!p-1.5 !rounded-[12px] shrink-0"
                imgClassName="h-7 w-7 object-contain"
              />
            )}
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                {activeSchoolMeta?.schoolName || 'CBC Assessment Results Portal'}
              </p>
              <p className="text-[11px] font-bold text-[var(--mh-muted)] truncate">
                {activeSchoolMeta?.schoolMotto || 'Parent & Guardian Official Report Access'}
              </p>
            </div>
          </div>

          {session && (
            <Link
              to="/"
              className="btn-tonal !min-h-[40px] !px-3.5 text-xs shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to app</span>
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
        {!result ? (
          <div className="max-w-lg w-full mx-auto space-y-4 my-auto py-4">
            <GlassCard padding="lg" className="space-y-5">
              <div className="flex items-start gap-3">
                <span className="h-12 w-12 rounded-[16px] bg-gradient-to-br from-[#1b5cff] to-[#0029b7] text-white inline-flex items-center justify-center shrink-0 shadow-[0_8px_18px_-8px_rgba(0,41,183,0.55)]">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <Pill tone="me" className="mb-1.5">
                    Parent Results Access
                  </Pill>
                  <h1 className="text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] leading-tight">
                    Check Learner Assessment Results
                  </h1>
                  <p className="text-xs font-semibold text-[var(--mh-muted)] mt-1 leading-relaxed">
                    Enter your child&apos;s Admission Number to view their subject scores and download the official PDF report card.
                  </p>
                </div>
              </div>

              {loadingMeta ? (
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--mh-muted)] py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>Loading released exam details...</span>
                </div>
              ) : metaError ? (
                <div className="rounded-[14px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] p-3 flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--mh-be)]">{metaError}</p>
                  <button
                    type="button"
                    onClick={() => void loadMeta()}
                    className="btn-tonal !min-h-[36px] !px-2.5 text-xs shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : lockedExam ? (
                <div className="rounded-[16px] border border-[var(--mh-primary)]/20 bg-[#dce8fb]/45 dark:bg-[#1d2e5c]/45 p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="primary">Assessment</Pill>
                    {lockedExam.term && <Pill tone="neutral">{lockedExam.term}</Pill>}
                    {lockedExam.dateLabel && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--mh-muted)]">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        <span>{lockedExam.dateLabel}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {lockedExam.examTitle}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] leading-relaxed">
                    This link only displays {lockedExam.examTitle}. Request a new link from the school to view a different exam.
                  </p>
                </div>
              ) : (
                <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-4 text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
                  No published assessment links have been synced to this portal yet. Ask the school Head Teacher to release the exam results or share a fresh assessment link.
                </div>
              )}

              <form onSubmit={handleLookup} noValidate className="space-y-4">
                {!querySchoolId && schools.length > 1 && (
                  <div className="space-y-1.5">
                    <label htmlFor="portal-school" className="mh-label block">
                      School
                    </label>
                    <select
                      id="portal-school"
                      value={selectedSchoolId}
                      onChange={(e) => setSelectedSchoolId(e.target.value)}
                      className="w-full"
                    >
                      {schools.map((s) => (
                        <option key={s.schoolId} value={s.schoolId}>
                          {s.schoolName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="portal-adm" className="mh-label block">
                    Admission Number
                  </label>
                  <input
                    id="portal-adm"
                    type="text"
                    value={admInput}
                    onChange={(e) => setAdmInput(e.target.value)}
                    placeholder="e.g. ADM-2026-0014 or 1042"
                    autoComplete="off"
                    className="w-full"
                  />
                </div>

                {lookupError && (
                  <div
                    role="alert"
                    className="rounded-[14px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--mh-be)]"
                  >
                    {lookupError}
                  </div>
                )}

                <SaveButton
                  type="submit"
                  saving={checking}
                  idleLabel="View Results"
                  savingLabel="Looking up results..."
                  icon={<FileSearch className="h-4 w-4" aria-hidden="true" />}
                  className="w-full !min-h-[48px] text-sm"
                />
              </form>
            </GlassCard>

            <p className="text-center text-[11px] font-semibold text-[var(--mh-muted)]">
              Protected learner lookup · Admission Number must match the school register.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Tile 1: Learner Identity Card with Photo, Name, Adm, Grade, Assessment No / UPI + Actions */}
            <GlassCard padding="md" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {result.learner.photoUrl ? (
                    <img
                      src={result.learner.photoUrl}
                      alt={result.learner.name}
                      className="h-16 w-16 rounded-[18px] object-cover border border-[var(--mh-line)] bg-white shrink-0"
                    />
                  ) : (
                    <div className="h-16 w-16 rounded-[18px] bg-gradient-to-br from-[#1b5cff] to-[#0029b7] text-white flex items-center justify-center text-lg font-extrabold shrink-0 font-[var(--font-head)]">
                      {getInitials(result.learner.name)}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Pill tone="ee">
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Verified Result</span>
                      </Pill>
                      <Pill tone="me">{result.learner.grade}</Pill>
                      <Pill tone="ae">{result.exam.examTitle}</Pill>
                    </div>
                    <h1 className="text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] truncate">
                      {result.learner.name}
                    </h1>
                    <p className="text-xs font-semibold text-[var(--mh-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        Adm: <strong className="text-[var(--mh-text)] num">{result.learner.adm}</strong>
                      </span>
                      {result.learner.assessmentNo && (
                        <span>
                          · Assessment No:{' '}
                          <strong className="text-[var(--mh-text)] num">
                            {result.learner.assessmentNo}
                          </strong>
                        </span>
                      )}
                      {result.learner.upi && (
                        <span>
                          · UPI:{' '}
                          <strong className="text-[var(--mh-text)] num">
                            {result.learner.upi}
                          </strong>
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetLookup}
                    className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
                  >
                    Check another child
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="btn-primary !min-h-[44px] !px-4 text-xs sm:text-sm"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>

              {/* Tile 2: Summary Stat Tiles */}
              <StatGrid columns={3}>
                <StatTile
                  variant="centered"
                  icon={GraduationCap}
                  label="Total Points"
                  value={
                    result.learner.maxPoints > 0
                      ? `${result.learner.totalPoints}/${result.learner.maxPoints}`
                      : result.learner.totalPoints
                  }
                  iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
                  iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
                />
                <StatTile
                  variant="centered"
                  icon={Award}
                  label="Mean Level"
                  value={
                    result.learner.meanLevel
                      ? !result.exam.levelsOnly && result.learner.meanMark !== null
                        ? `${result.learner.meanLevel} (${Math.round(result.learner.meanMark)}%)`
                        : result.learner.meanLevel
                      : '—'
                  }
                  iconBgClass="bg-[#12874b]"
                  iconTextClass="text-white"
                />
                <StatTile
                  variant="centered"
                  icon={ShieldCheck}
                  label="Position"
                  value={
                    result.exam.showPosition && result.learner.position
                      ? `#${result.learner.position}/${result.learner.cohortSize}`
                      : 'Verified'
                  }
                  iconBgClass="bg-[#d9a21b]/20"
                  iconTextClass="text-[#9a6e04] dark:text-[#f6c445]"
                />
              </StatGrid>
            </GlassCard>

            {/* Tile 3: Subject Score Tiles Grid */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="mh-label">Learning Area Scores ({result.learner.scores.length})</h2>
                {result.exam.term && (
                  <span className="text-xs font-bold text-[var(--mh-muted)]">{result.exam.term}</span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {result.learner.scores.map((cell) => {
                  const tone = levelToPillTone(cell.level);
                  return (
                    <GlassCard
                      key={cell.code}
                      padding="md"
                      className="flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                          {cell.code}
                        </p>
                        <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                          {cell.absent
                            ? 'Absent'
                            : !result.exam.levelsOnly && cell.mark !== null
                            ? `Score: ${cell.mark}%`
                            : 'CBC Competency'}
                          {cell.points !== null ? ` · ${cell.points} / 8 pts` : ''}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {cell.level ? (
                          <Pill tone={tone} className="num font-extrabold">
                            {cell.level}
                          </Pill>
                        ) : cell.absent ? (
                          <Pill tone="ae">Absent</Pill>
                        ) : (
                          <Pill tone="neutral">—</Pill>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            </section>

            <KnecPathwaysCard
              pathways={computeKnecPathwayPercentages(result.learner.scores)}
              subtitle="KJSEA Senior School pathway percentages"
            />

            {/* Tile 4: Official Approval Stamp & Remarks Footer */}
            {(result.exam.publishedBy || result.exam.showRemarks) && (
              <GlassCard padding="md" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="mh-label">Official Release Verification</p>
                  <p className="text-xs font-bold text-[var(--mh-text)]">
                    {result.exam.publishedBy
                      ? `Published by ${result.exam.publishedBy}${
                          result.exam.publishedDateLabel ? ` · ${result.exam.publishedDateLabel}` : ''
                        }`
                      : `Verified by ${result.school.schoolName}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download Official PDF</span>
                </button>
              </GlassCard>
            )}
          </div>
        )}
      </main>

      <footer className="py-4 text-center text-xs font-bold text-[var(--mh-muted)]">
        {PRODUCT_POWERED_BY}
      </footer>
    </div>
  );
}

