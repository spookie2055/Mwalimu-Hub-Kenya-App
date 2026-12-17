import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Compass,
  FlaskConical,
  GraduationCap,
  Palette,
  Scale,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router';
import { CareerDetailModal } from '../components/CareerDetailModal';
import { M3PullToRefresh } from '../components/m3/M3PullToRefresh';
import { KnecPathwaysCard } from '../components/results/ResultsAnalysisPanel';
import { Chip, EmptyState, GlassCard, Pill, SectionHeader, Skeleton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useDocs } from '../hooks/useDocs';
import { lookupCareerProfile, type CareerDetailProfile } from '../lib/careerCatalog';
import { computeMean, isAbsentOrBlank, markToCbc, parseGradeNumber } from '../lib/cbc';
import { getDocIdFromPath } from '../lib/learnHelpers';
import {
  buildFullYearLearnerAnalysis,
  buildLearnerPersonalAnalysis,
  buildWafulaCareerGuidance,
  computeKnecPathwayPercentages,
  type KnecPathwayBreakdown,
  type WafulaCareerSuggestion,
} from '../lib/resultsAnalysis';
import {
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  isExamVisibleToLearner,
  resolveGradeSubjects,
} from '../lib/resultsHelpers';
import { formatGradeLabel, gradesMatch, normalizeGradeKey, sortGrades } from '../lib/teachHelpers';

interface PathwayCatalogItem {
  id: 'stem' | 'social' | 'arts';
  title: string;
  shortLabel: string;
  icon: typeof FlaskConical;
  accentClass: string;
  summary: string;
  tracks: string[];
  keySubjects: string[];
  careers: string[];
  studyTip: string;
}

const CBC_SENIOR_PATHWAYS: PathwayCatalogItem[] = [
  {
    id: 'stem',
    title: 'STEM & Applied Technology Pathway',
    shortLabel: 'STEM',
    icon: FlaskConical,
    accentClass: 'bg-[#0029b7]/12 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
    summary:
      'Focuses on scientific inquiry, mathematics, engineering design, agriculture, health sciences, and digital innovation.',
    tracks: ['Pure Sciences', 'Applied Sciences', 'Technical & Engineering', 'Career & Technology'],
    keySubjects: ['MAT', 'INT / SCI', 'AGR', 'PRE / TECH', 'COMP'],
    careers: [
      'Software & Data Engineering',
      'Medicine, Nursing & Pharmacy',
      'Civil, Electrical & Mechanical Engineering',
      'Agri-Business & Food Science',
      'Architecture & Quantity Surveying',
    ],
    studyTip:
      'Practice 20 minutes of worked examples daily and connect science lessons to hands-on school lab or farm projects.',
  },
  {
    id: 'social',
    title: 'Social Sciences, Languages & Leadership Pathway',
    shortLabel: 'Social Sciences',
    icon: Scale,
    accentClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
    summary:
      'Builds communication, critical reading, civic leadership, commerce, ethics, and legal reasoning skills.',
    tracks: ['Languages & Literature', 'Humanities & Social Studies', 'Business & Entrepreneurship'],
    keySubjects: ['ENG', 'KIS', 'SOC / SST', 'CRE / IRE / HRE', 'BUS'],
    careers: [
      'Law & Public Policy',
      'Journalism, Media & Communications',
      'Teaching & Education Leadership',
      'Accounting, Finance & Economics',
      'Hospitality, Tourism & Diplomacy',
    ],
    studyTip:
      'Summarize what you read in short structured paragraphs, join debate or journalism club, and practice public speaking.',
  },
  {
    id: 'arts',
    title: 'Arts, Sports Science & Creative Design Pathway',
    shortLabel: 'Arts & Sports',
    icon: Palette,
    accentClass: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
    summary:
      'Develops visual design, music, theatre, physical performance, coaching, and creative entrepreneurship.',
    tracks: ['Performing Arts', 'Visual & Applied Arts', 'Sports Science & Recreation'],
    keySubjects: ['CAS / ART', 'MUS', 'PHE / PE', 'HOME SCI', 'ENG / KIS'],
    careers: [
      'Product & Graphic Design',
      'Digital Media, Film & Sound Production',
      'Sports Science, Physiotherapy & Coaching',
      'Fashion, Interior Design & Culinary Arts',
      'Music Performance & Cultural Management',
    ],
    studyTip:
      'Keep a portfolio of drawings, compositions, or sports logs alongside strong effort in English and Kiswahili.',
  },
];

function buildLearnerGuidanceForScores(params: {
  learnerId: string;
  learnerName: string;
  learnerAdm: string;
  learnerGrade: string;
  examDocs: ReturnType<typeof useDocs>['docs'];
  markDocs: ReturnType<typeof useDocs>['docs'];
  learnerDocs: ReturnType<typeof useDocs>['docs'];
}): {
  hasExamData: boolean;
  examTitle: string;
  meanMark: number | null;
  meanLevel: string | null;
  totalPoints: number;
  bestSubjects: Array<{ code: string; mark: number | null; level: string | null }>;
  pathways: KnecPathwayBreakdown;
  wafulaDropAlert: string | null;
  guidance: WafulaCareerSuggestion;
} {
  const { learnerId, learnerName, learnerAdm, learnerGrade, examDocs, markDocs, learnerDocs } =
    params;

  const sortedExams = [...examDocs].sort((a, b) => getExamTimestamp(a) - getExamTimestamp(b));

  const chronological = sortedExams
    .map((exam) => {
      const examId = String(exam.body?.id ?? getDocIdFromPath(exam.path));
      const pathId = getDocIdFromPath(exam.path);
      const title = String(exam.body?.title ?? 'Exam');
      const marksMap = getExamMarksMap(markDocs, examId, pathId);

      let mDoc = marksMap.get(learnerId);
      if (!mDoc && learnerAdm && learnerAdm !== '—') {
        for (const doc of marksMap.values()) {
          if (String(doc.body?.adm ?? '') === learnerAdm) {
            mDoc = doc;
            break;
          }
        }
      }
      if (!mDoc) return null;

      const gradeLearners = extractGradeLearners(learnerDocs, learnerGrade || String(mDoc.body?.g ?? 'Grade 6'));
      const subjects = resolveGradeSubjects(
        learnerGrade || String(mDoc.body?.g ?? 'Grade 6'),
        gradeLearners,
        marksMap
      );
      const rawMap = (mDoc.body?.v ?? {}) as Record<string, unknown>;
      const subjRows = subjects.map((code) => {
        const raw = rawMap[code];
        const absent = isAbsentOrBlank(raw);
        const cbc = absent ? null : markToCbc(raw);
        return {
          code,
          absent,
          mark: cbc ? cbc.mark : null,
          level: cbc ? cbc.level : null,
          points: cbc ? cbc.points : null,
          category: cbc ? cbc.category : null,
        };
      });

      const validMarks = subjRows
        .map((s) => s.mark)
        .filter((m): m is number => m !== null && Number.isFinite(m));
      const totalPoints = subjRows.reduce((sum, s) => sum + (s.points ?? 0), 0);
      const meanMark = computeMean(validMarks);
      const meanLevel =
        meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;

      return {
        examId,
        title,
        totalPoints,
        meanMark,
        meanLevel,
        subjects: subjRows,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const latest = chronological[chronological.length - 1] ?? null;
  if (!latest) {
    const emptyAnalysis = buildLearnerPersonalAnalysis(
      {
        examId: 'none',
        title: 'No exams yet',
        totalPoints: 0,
        meanMark: null,
        meanLevel: null,
        subjects: [],
      },
      []
    );
    return {
      hasExamData: false,
      examTitle: 'No published exams yet',
      meanMark: null,
      meanLevel: null,
      totalPoints: 0,
      bestSubjects: [],
      pathways: computeKnecPathwayPercentages([]),
      wafulaDropAlert: null,
      guidance: buildWafulaCareerGuidance(emptyAnalysis, learnerName),
    };
  }

  const analysis = buildLearnerPersonalAnalysis(latest, chronological);
  const fullYear = buildFullYearLearnerAnalysis(chronological, null, learnerName);
  const pathways =
    fullYear.examCount > 1
      ? fullYear.pathways
      : computeKnecPathwayPercentages(latest.subjects);
  const wafulaDropAlert =
    fullYear.droppingSubjects.length > 0 ? fullYear.wafulaStatements[0] ?? null : null;

  return {
    hasExamData: true,
    examTitle: latest.title,
    meanMark: analysis.currentMeanMark,
    meanLevel: analysis.currentMeanLevel,
    totalPoints: analysis.currentTotalPoints,
    bestSubjects: analysis.bestSubjects,
    pathways,
    wafulaDropAlert,
    guidance: buildWafulaCareerGuidance(analysis, learnerName),
  };
}

export function CareerGuidanceScreen() {
  const { profile } = useAuth();
  const isStudent = profile?.role === 'student';

  const { docs: examDocs, loading: loadingExams, refetch: refetchExams } = useDocs('exams');
  const { docs: markDocs, loading: loadingMarks, refetch: refetchMarks } = useDocs('marks');
  const { docs: learnerDocs, loading: loadingLearners, refetch: refetchLearners } = useDocs('learners');

  const [selectedPathwayTab, setSelectedPathwayTab] = useState<'stem' | 'social' | 'arts'>('stem');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [selectedLearnerId, setSelectedLearnerId] = useState<string>('');
  const [exploredCareer, setExploredCareer] = useState<CareerDetailProfile | null>(null);

  const availableExams = useMemo(() => {
    return (isStudent ? examDocs.filter((d) => isExamVisibleToLearner(d.body)) : examDocs).sort(
      (a, b) => getExamTimestamp(b) - getExamTimestamp(a)
    );
  }, [examDocs, isStudent]);

  // Learner-mode personalized report
  const learnerOwnResult = useMemo(() => {
    if (!isStudent || !profile) return null;
    const myId = profile.learner_id || profile.id || '';
    const myName = profile.name || profile.username || 'Learner';
    const myGrade = profile.cgrade || 'Grade 6';
    return buildLearnerGuidanceForScores({
      learnerId: myId,
      learnerName: myName,
      learnerAdm: profile.username || '',
      learnerGrade: myGrade,
      examDocs: availableExams,
      markDocs,
      learnerDocs,
    });
  }, [isStudent, profile, availableExams, markDocs, learnerDocs]);

  // Staff-mode grade & learner lookup
  const gradeOptions = useMemo(() => {
    if (isStudent) return [];
    const map = new Map<string, string>();
    const add = (g: string) => {
      const k = normalizeGradeKey(g);
      if (k && !map.has(k)) map.set(k, formatGradeLabel(g));
    };
    learnerDocs.forEach((d) => {
      if (d.body?.grade) add(String(d.body.grade));
    });
    availableExams.forEach((e) => {
      if (Array.isArray(e.body?.grades)) {
        (e.body.grades as unknown[]).forEach((g) => add(String(g)));
      }
    });
    if (profile?.cgrade) add(profile.cgrade);
    if (map.size === 0) {
      ['Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'].forEach(add);
    }
    return sortGrades(Array.from(map.values())).sort(
      (a, b) => (parseGradeNumber(a) ?? 99) - (parseGradeNumber(b) ?? 99)
    );
  }, [isStudent, learnerDocs, availableExams, profile?.cgrade]);

  useEffect(() => {
    if (isStudent || gradeOptions.length === 0) return;
    if (!selectedGrade || !gradeOptions.some((g) => gradesMatch(g, selectedGrade))) {
      const own = profile?.cgrade
        ? gradeOptions.find((g) => gradesMatch(g, profile.cgrade))
        : undefined;
      setSelectedGrade(own ?? gradeOptions[0]);
    }
  }, [isStudent, gradeOptions, selectedGrade, profile?.cgrade]);

  const gradeLearners = useMemo(() => {
    if (isStudent || !selectedGrade) return [];
    return extractGradeLearners(learnerDocs, selectedGrade);
  }, [isStudent, selectedGrade, learnerDocs]);

  useEffect(() => {
    if (isStudent) return;
    if (gradeLearners.length === 0) {
      setSelectedLearnerId('');
      return;
    }
    if (!selectedLearnerId || !gradeLearners.some((l) => l.id === selectedLearnerId)) {
      setSelectedLearnerId(gradeLearners[0].id);
    }
  }, [isStudent, gradeLearners, selectedLearnerId]);

  const staffSelectedLearnerResult = useMemo(() => {
    if (isStudent || gradeLearners.length === 0) return null;
    const learner =
      gradeLearners.find((l) => l.id === selectedLearnerId) ?? gradeLearners[0];
    if (!learner) return null;
    return {
      learner,
      ...buildLearnerGuidanceForScores({
        learnerId: learner.id,
        learnerName: learner.name,
        learnerAdm: learner.adm,
        learnerGrade: learner.grade || selectedGrade,
        examDocs: availableExams,
        markDocs,
        learnerDocs,
      }),
    };
  }, [isStudent, gradeLearners, selectedLearnerId, selectedGrade, availableExams, markDocs, learnerDocs]);

  // Pathway distribution across selected grade for teachers/DOS
  const gradePathwayDistribution = useMemo(() => {
    if (isStudent || gradeLearners.length === 0) return null;
    const counts = { stem: 0, social: 0, arts: 0, balanced: 0 };
    for (const learner of gradeLearners) {
      const res = buildLearnerGuidanceForScores({
        learnerId: learner.id,
        learnerName: learner.name,
        learnerAdm: learner.adm,
        learnerGrade: learner.grade || selectedGrade,
        examDocs: availableExams,
        markDocs,
        learnerDocs,
      });
      if (!res.hasExamData) continue;
      const p = res.guidance.pathway.toLowerCase();
      if (p.includes('stem')) counts.stem += 1;
      else if (p.includes('social')) counts.social += 1;
      else if (p.includes('arts')) counts.arts += 1;
      else counts.balanced += 1;
    }
    return counts;
  }, [isStudent, gradeLearners, selectedGrade, availableExams, markDocs, learnerDocs]);

  const activeResult = isStudent ? learnerOwnResult : staffSelectedLearnerResult;

  // Automatically select matching pathway explorer tab when personalized recommendation resolves
  useEffect(() => {
    const pathwayText = activeResult?.guidance.pathway.toLowerCase() ?? '';
    if (pathwayText.includes('stem')) setSelectedPathwayTab('stem');
    else if (pathwayText.includes('social')) setSelectedPathwayTab('social');
    else if (pathwayText.includes('arts')) setSelectedPathwayTab('arts');
  }, [activeResult?.guidance.pathway]);

  const selectedPathway =
    CBC_SENIOR_PATHWAYS.find((p) => p.id === selectedPathwayTab) ?? CBC_SENIOR_PATHWAYS[0];

  const isLoading = loadingExams || loadingMarks || loadingLearners;

  const handleRefresh = () =>
    Promise.all([refetchExams(), refetchMarks(), refetchLearners()]);

  return (
    <M3PullToRefresh onRefresh={handleRefresh}>
      <div className="space-y-5 pb-6">
        {/* Wafula Career Guidance Hero Banner */}
        <GlassCard as="section" padding="lg" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="h-14 w-14 rounded-full bg-gradient-to-br from-[#0029b7] to-[#e0a925] p-0.5 shrink-0 shadow-[var(--mh-shadow-sm)]">
                <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden">
                  <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
                    <circle cx="32" cy="32" r="30" fill="#eef3ff" />
                    <circle cx="32" cy="28" r="14" fill="#6b3e26" />
                    <path d="M16 56c2-11 10-16 16-16s14 5 16 16" fill="#0029b7" />
                    <circle cx="27" cy="27" r="2" fill="#fff" />
                    <circle cx="37" cy="27" r="2" fill="#fff" />
                    <path
                      d="M27 33c2.5 2.5 7.5 2.5 10 0"
                      stroke="#f7b733"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <circle cx="48" cy="18" r="5" fill="#e0a925" />
                  </svg>
                </div>
              </div>

              <div className="min-w-0 space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-primary)] flex items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Wafula Career Guidance</span>
                </p>
                <h1 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] text-balance">
                  {isStudent
                    ? 'Your Senior School CBC Pathway & Career Match'
                    : 'Learner Career Pathways & Subject Counseling'}
                </h1>
                <p className="text-xs sm:text-sm font-semibold text-[var(--mh-muted)] leading-relaxed max-w-2xl">
                  {isStudent
                    ? 'Wafula matches your strongest CBC subjects with Senior School pathways, real career options, and practical study habits.'
                    : 'Select any class and learner below to review their Wafula Senior School pathway recommendation from published exam scores.'}
                </p>
              </div>
            </div>

            <Link
              to={isStudent ? '/learn/results' : '/teach/results'}
              className="btn-tonal !min-h-[44px] !px-4 text-xs shrink-0 inline-flex items-center gap-1.5 self-start sm:self-center"
            >
              <span>{isStudent ? 'Open my results' : 'Open results'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </GlassCard>

        {/* Teacher / DOS Class & Learner Picker */}
        {!isStudent && (
          <GlassCard as="section" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="mh-label">Select class &amp; learner</p>
              {gradePathwayDistribution && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--mh-muted)] num">
                  <span>STEM: {gradePathwayDistribution.stem}</span>
                  <span aria-hidden="true">·</span>
                  <span>Social: {gradePathwayDistribution.social}</span>
                  <span aria-hidden="true">·</span>
                  <span>Arts &amp; Sports: {gradePathwayDistribution.arts}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {gradeOptions.map((g) => (
                <Chip
                  key={g}
                  selected={gradesMatch(g, selectedGrade)}
                  onClick={() => setSelectedGrade(g)}
                >
                  {g}
                </Chip>
              ))}
            </div>

            {gradeLearners.length > 0 ? (
              <div className="space-y-1.5">
                <label htmlFor="career-learner-select" className="mh-label block">
                  Learner
                </label>
                <select
                  id="career-learner-select"
                  value={selectedLearnerId}
                  onChange={(e) => setSelectedLearnerId(e.target.value)}
                  className="w-full"
                >
                  {gradeLearners.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.adm || 'No Adm'})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              !isLoading && (
                <EmptyState
                  icon={GraduationCap}
                  title={`No learners found in ${selectedGrade || 'this class'}`}
                  description="Add learners to this class or pick another grade above to inspect career guidance."
                />
              )
            )}
          </GlassCard>
        )}

        {/* Personalized Wafula Match Card */}
        {isLoading ? (
          <Skeleton variant="card" count={2} />
        ) : activeResult ? (
          <GlassCard as="section" padding="lg" className="space-y-4 border border-[var(--mh-primary)]/20">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                  {!isStudent && staffSelectedLearnerResult
                    ? `${staffSelectedLearnerResult.learner.name} · ${staffSelectedLearnerResult.examTitle}`
                    : activeResult.examTitle}
                  {activeResult.meanMark !== null
                    ? ` · Mean ${activeResult.meanMark.toFixed(1)}% (${activeResult.meanLevel ?? ''})`
                    : ''}
                </p>
                <h2 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {activeResult.guidance.pathway}
                </h2>
              </div>
              <Pill tone="me" className="shrink-0">
                Wafula match
              </Pill>
            </div>

            <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {activeResult.guidance.headline}
            </p>
            <p className="text-xs sm:text-sm text-[var(--mh-muted)] leading-relaxed">
              {activeResult.guidance.reason}
            </p>

            {activeResult.bestSubjects.length > 0 && (
              <div className="space-y-1.5">
                <p className="mh-label">Strongest subjects driving this match</p>
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
                  {activeResult.bestSubjects.map((s) => (
                    <span
                      key={s.code}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--mh-bg)] dark:bg-white/5 border border-[var(--mh-line)]"
                    >
                      <TrendingUp className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                      <span>{s.code}</span>
                      {s.mark !== null && (
                        <span className="text-[var(--mh-ee)]">{s.mark}%</span>
                      )}
                      {s.level && <span className="text-[var(--mh-muted)]">({s.level})</span>}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="mh-label">Recommended career areas</p>
                <span className="text-[11px] font-bold text-[var(--mh-primary)]">
                  Tap a career to explore
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeResult.guidance.careers.map((career) => (
                  <button
                    key={career}
                    type="button"
                    onClick={() =>
                      setExploredCareer(
                        lookupCareerProfile(career, activeResult.guidance.pathway)
                      )
                    }
                    className="min-h-[44px] px-3.5 py-2 rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] text-xs font-extrabold flex items-center justify-between gap-2 text-left hover:brightness-95 active:scale-[0.99] transition-all"
                  >
                    <span className="truncate">{career}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>

            {activeResult.wafulaDropAlert && (
              <div className="rounded-[14px] border border-[var(--mh-ae)]/35 bg-[#fff9ec] dark:bg-[#2a210f] px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-sm font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                <AlertTriangle className="h-4 w-4 text-[var(--mh-ae)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{activeResult.wafulaDropAlert}</span>
              </div>
            )}

            <div className="rounded-[14px] bg-[var(--mh-me-bg)] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[var(--mh-primary)]">
              Next step with Wafula: {activeResult.guidance.nextStep}
            </div>
          </GlassCard>
        ) : null}

        {activeResult && activeResult.hasExamData && (
          <KnecPathwaysCard
            pathways={activeResult.pathways}
            subtitle="KNEC KJSEA pathway percentages calculated from recorded exam subjects"
          />
        )}

        {/* Interactive CBC Senior School Pathway Explorer */}
        <section className="space-y-3">
          <SectionHeader
            title="CBC Senior School Pathways"
            className="!mt-0"
          />

          <div
            className="grid grid-cols-3 gap-2 p-1 rounded-[16px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)]"
            role="tablist"
            aria-label="Explore Senior School CBC Pathways"
          >
            {CBC_SENIOR_PATHWAYS.map((pathway) => {
              const selected = pathway.id === selectedPathwayTab;
              return (
                <button
                  key={pathway.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setSelectedPathwayTab(pathway.id)}
                  className={`min-h-[44px] px-2.5 py-2 rounded-[12px] text-xs font-extrabold transition-colors truncate ${
                    selected
                      ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                      : 'text-[var(--mh-muted)] hover:text-[var(--mh-navy)] dark:hover:text-[var(--mh-text)]'
                  }`}
                >
                  {pathway.shortLabel}
                </button>
              );
            })}
          </div>

          <GlassCard padding="lg" className="space-y-4">
            <div className="flex items-start gap-3">
              <span
                className={`h-11 w-11 rounded-[14px] inline-flex items-center justify-center shrink-0 ${selectedPathway.accentClass}`}
              >
                <selectedPathway.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {selectedPathway.title}
                </h3>
                <p className="text-xs sm:text-sm text-[var(--mh-muted)] leading-relaxed">
                  {selectedPathway.summary}
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="mh-label flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>Senior School Tracks &amp; Key Subjects</span>
                </p>
                <ul className="space-y-1 text-xs sm:text-sm font-semibold text-[var(--mh-text)]">
                  {selectedPathway.tracks.map((track) => (
                    <li key={track}>· {track}</li>
                  ))}
                </ul>
                <p className="text-xs font-semibold text-[var(--mh-muted)] pt-1">
                  Core subjects: {selectedPathway.keySubjects.join(' · ')}
                </p>
              </div>

              <div className="space-y-2">
                <p className="mh-label flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                  <span>Career Paths in Kenya &amp; Beyond</span>
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {selectedPathway.careers.map((career) => (
                    <button
                      key={career}
                      type="button"
                      onClick={() =>
                        setExploredCareer(lookupCareerProfile(career, selectedPathway.title))
                      }
                      className="min-h-[40px] px-3 py-1.5 rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/80 hover:border-[var(--mh-primary)]/40 text-xs sm:text-sm font-bold text-[var(--mh-text)] flex items-center justify-between gap-2 text-left transition-colors"
                    >
                      <span className="truncate">{career}</span>
                      <ChevronRight className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-[var(--mh-line)] pt-3 text-xs font-semibold text-[var(--mh-muted)]">
              Wafula habit tip: {selectedPathway.studyTip}
            </div>
          </GlassCard>
        </section>

        <CareerDetailModal
          career={exploredCareer}
          onClose={() => setExploredCareer(null)}
        />
      </div>
    </M3PullToRefresh>
  );
}
