import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Compass,
  HeartHandshake,
  Lightbulb,
  Minus,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { CareerDetailModal } from '../CareerDetailModal';
import { lookupCareerProfile, type CareerDetailProfile } from '../../lib/careerCatalog';
import {
  buildFullYearLearnerAnalysis,
  buildWafulaCareerGuidance,
  computeKnecPathwayPercentages,
  type CohortAnalysisResult,
  type KnecPathwayBreakdown,
  type LearnerHighlight,
  type LearnerPersonalAnalysisResult,
  type PracticalRecommendation,
  type SchoolAnalysisResult,
  type SubjectInsightItem,
} from '../../lib/resultsAnalysis';
import { GlassCard, Pill, levelToPillTone } from '../ui';

function DeltaBadge({
  value,
  suffix = '%',
}: {
  value: number | null;
  suffix?: string;
}) {
  if (value === null) return null;
  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-extrabold text-[var(--mh-ee)] num">
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>+{rounded.toFixed(1)}{suffix}</span>
      </span>
    );
  }
  if (rounded < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-extrabold text-[var(--mh-be)] num">
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{rounded.toFixed(1)}{suffix}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-xs font-bold text-[var(--mh-muted)] num">
      <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>0.0{suffix}</span>
    </span>
  );
}

function SubjectHighlightsGrid({
  bestSubjects,
  attentionSubjects,
  levelsOnly,
}: {
  bestSubjects: ReadonlyArray<SubjectInsightItem>;
  attentionSubjects: ReadonlyArray<SubjectInsightItem>;
  levelsOnly: boolean;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* Best Subjects */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] inline-flex items-center justify-center shrink-0">
              <Award className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Best subjects
              </h4>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                Highest mastery and points
              </p>
            </div>
          </div>
        </div>

        {bestSubjects.length === 0 ? (
          <p className="text-xs text-[var(--mh-muted)]">No assessed subject scores yet.</p>
        ) : (
          <div className="divide-y divide-[var(--mh-line)]">
            {bestSubjects.map((s) => (
              <div
                key={`best-${s.subject}`}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {s.subject}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                    {s.eeCount} EE · {s.meCount} ME
                    {s.passRatePct !== null ? ` · ${s.passRatePct.toFixed(0)}% EE/ME` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <DeltaBadge value={s.markDelta} />
                  {!levelsOnly && s.meanMark !== null && (
                    <span className="num text-sm font-extrabold text-[var(--mh-ee)]">
                      {s.meanMark.toFixed(1)}%
                    </span>
                  )}
                  {s.meanLevel && (
                    <Pill tone={levelToPillTone(s.meanLevel)}>{s.meanLevel}</Pill>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Subjects to Pay Attention To */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] inline-flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Subjects to pay attention to
              </h4>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                Lowest means or rising AE/BE counts
              </p>
            </div>
          </div>
        </div>

        {attentionSubjects.length === 0 ? (
          <p className="text-xs text-[var(--mh-muted)]">All assessed subjects are above benchmark.</p>
        ) : (
          <div className="divide-y divide-[var(--mh-line)]">
            {attentionSubjects.map((s) => (
              <div
                key={`attn-${s.subject}`}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {s.subject}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                    {s.aeBeCount} learners in AE/BE · {s.satCount} assessed
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <DeltaBadge value={s.markDelta} />
                  {!levelsOnly && s.meanMark !== null && (
                    <span className="num text-sm font-extrabold text-[var(--mh-ae)]">
                      {s.meanMark.toFixed(1)}%
                    </span>
                  )}
                  {s.meanLevel && (
                    <Pill tone={levelToPillTone(s.meanLevel)}>{s.meanLevel}</Pill>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}

function LearnerGroupCard({
  title,
  subtitle,
  learners,
  variant,
  levelsOnly,
  emptyText,
}: {
  title: string;
  subtitle: string;
  learners: ReadonlyArray<LearnerHighlight>;
  variant: 'gifted' | 'help';
  levelsOnly: boolean;
  emptyText: string;
}) {
  const isGifted = variant === 'gifted';
  return (
    <GlassCard padding="md" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-9 w-9 rounded-[12px] inline-flex items-center justify-center shrink-0 ${
              isGifted
                ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
            }`}
          >
            {isGifted ? (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            ) : (
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
              {title}
            </h4>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
              {subtitle}
            </p>
          </div>
        </div>
        <Pill tone={isGifted ? 'ee' : 'be'} className="num shrink-0">
          {learners.length}
        </Pill>
      </div>

      {learners.length === 0 ? (
        <p className="text-xs font-semibold text-[var(--mh-muted)]">{emptyText}</p>
      ) : (
        <div className="divide-y divide-[var(--mh-line)]">
          {learners.map((l) => (
            <div
              key={`${variant}-${l.gradeLabel}-${l.learnerId}`}
              className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {l.name}
                  </span>
                  <span className="text-[11px] font-bold text-[var(--mh-muted)] num">
                    {l.gradeLabel} · Adm {l.adm}
                  </span>
                </div>
                <p className="text-xs text-[var(--mh-muted)] leading-snug">{l.reason}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!levelsOnly && l.meanMark !== null && (
                  <span
                    className={`num text-xs font-extrabold ${
                      isGifted ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-be)]'
                    }`}
                  >
                    {l.meanMark.toFixed(0)}%
                  </span>
                )}
                {l.meanLevel && (
                  <Pill tone={levelToPillTone(l.meanLevel)}>{l.meanLevel}</Pill>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

function MeaningAndRecommendations({
  meaningSummary,
  recommendations,
  meaningHeading = 'What these results mean',
  recHeading = 'Realistic next steps (no costly resources needed)',
}: {
  meaningSummary: ReadonlyArray<string>;
  recommendations: ReadonlyArray<PracticalRecommendation>;
  meaningHeading?: string;
  recHeading?: string;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </span>
          <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {meaningHeading}
          </h4>
        </div>

        <ul className="space-y-2">
          {meaningSummary.map((line, i) => (
            <li
              key={`mean-${i}`}
              className="flex items-start gap-2 text-xs sm:text-sm text-[var(--mh-text)] leading-relaxed"
            >
              <CheckCircle2
                className="h-4 w-4 text-[var(--mh-primary)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </GlassCard>

      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="h-9 w-9 rounded-[12px] bg-[#fcecd0] dark:bg-[#3d2d0d] text-[#945900] dark:text-[#fcd34d] inline-flex items-center justify-center shrink-0">
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
          </span>
          <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {recHeading}
          </h4>
        </div>

        <div className="space-y-2.5">
          {recommendations.map((rec, idx) => (
            <div
              key={`rec-${idx}`}
              className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 dark:bg-[#10182e]/70 p-3 space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {rec.title}
                </p>
                <span className="text-[11px] font-bold text-[var(--mh-ee)]">
                  {rec.effort} · {rec.target}
                </span>
              </div>
              <p className="text-xs text-[var(--mh-muted)] leading-relaxed">{rec.action}</p>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}

function TrendCard({
  title,
  subtitle,
  trends,
  levelsOnly,
}: {
  title: string;
  subtitle: string;
  trends: ReadonlyArray<{
    examId: string;
    title: string;
    meanMark: number | null;
    meanPoints: number | null;
    assessedCount: number;
    eeMeRate: number | null;
  }>;
  levelsOnly: boolean;
}) {
  if (trends.length === 0) return null;
  return (
    <GlassCard padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {title}
            </h4>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">{subtitle}</p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {trends.map((item) => {
          const pct = item.meanMark !== null ? Math.max(4, Math.min(100, item.meanMark)) : 0;
          const barClass =
            item.meanMark !== null && item.meanMark >= 75
              ? 'lvl-bar-ee'
              : item.meanMark !== null && item.meanMark >= 50
              ? 'lvl-bar-me'
              : item.meanMark !== null && item.meanMark >= 25
              ? 'lvl-bar-ae'
              : 'lvl-bar-be';
          return (
            <div key={item.examId} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {item.title}
                </span>
                <span className="num font-bold text-[var(--mh-muted)] shrink-0">
                  {!levelsOnly && item.meanMark !== null ? `${item.meanMark.toFixed(1)}% · ` : ''}
                  {item.meanPoints !== null ? `${item.meanPoints.toFixed(2)} pts/subj` : '—'}
                  {item.eeMeRate !== null ? ` · ${item.eeMeRate.toFixed(0)}% EE/ME` : ''}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[var(--mh-bg-2)] dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    item.meanMark !== null ? barClass : 'bg-[var(--mh-line)]'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );
}

export function TeacherOrGradeAnalysisPanel({
  analysis,
  levelsOnly,
}: {
  analysis: CohortAnalysisResult;
  levelsOnly: boolean;
}) {
  return (
    <div className="space-y-4">
      {/* Scope Summary Banner */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="mh-label">{analysis.scopeLabel}</p>
            <h3 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Performance Insights & Teaching Guide
            </h3>
          </div>
          <DeltaBadge value={analysis.markDeltaVsPrev} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Mean performance</p>
            <p className="num text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
              {!levelsOnly && analysis.cohortMeanMark !== null
                ? `${analysis.cohortMeanMark.toFixed(1)}%`
                : analysis.cohortMeanPoints !== null
                ? `${analysis.cohortMeanPoints.toFixed(2)} pts`
                : '—'}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">EE + ME rate</p>
            <p className="num text-lg font-extrabold text-[var(--mh-ee)] mt-0.5">
              {analysis.eeMeRatePct !== null ? `${analysis.eeMeRatePct.toFixed(0)}%` : '—'}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Gifted learners</p>
            <p className="num text-lg font-extrabold text-[var(--mh-primary)] mt-0.5">
              {analysis.giftedLearners.length}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Learners to help</p>
            <p className="num text-lg font-extrabold text-[var(--mh-be)] mt-0.5">
              {analysis.learnersToHelp.length}
            </p>
          </div>
        </div>
      </GlassCard>

      <TrendCard
        title="Exam-to-exam trend"
        subtitle="Chronological trajectory across visible exams"
        trends={analysis.trends}
        levelsOnly={levelsOnly}
      />

      <SubjectHighlightsGrid
        bestSubjects={analysis.bestSubjects}
        attentionSubjects={analysis.attentionSubjects}
        levelsOnly={levelsOnly}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <LearnerGroupCard
          title="Gifted & high-performing learners"
          subtitle="Exceeding Expectations — ready for extension challenges"
          learners={analysis.giftedLearners}
          variant="gifted"
          levelsOnly={levelsOnly}
          emptyText="No learners have reached the EE (75%+) threshold yet in this scope."
        />
        <LearnerGroupCard
          title="Learners to help"
          subtitle="Below 50% benchmark or dropped sharply vs previous exam"
          learners={analysis.learnersToHelp}
          variant="help"
          levelsOnly={levelsOnly}
          emptyText="All assessed learners in this scope are meeting expectations cleanly."
        />
      </div>

      <MeaningAndRecommendations
        meaningSummary={analysis.meaningSummary}
        recommendations={analysis.recommendations}
        recHeading="Adaptable teaching methods (low resource)"
      />
    </div>
  );
}

export function SchoolManagementAnalysisPanel({
  schoolAnalysis,
  levelsOnly,
}: {
  schoolAnalysis: SchoolAnalysisResult;
  levelsOnly: boolean;
}) {
  return (
    <div className="space-y-4">
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-10 w-10 rounded-[14px] bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white inline-flex items-center justify-center shrink-0">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="mh-label">Head teacher & management overview</p>
              <h3 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                School-Level Results & Trends
              </h3>
            </div>
          </div>
          <DeltaBadge value={schoolAnalysis.schoolMarkDelta} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">School average</p>
            <p className="num text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
              {!levelsOnly && schoolAnalysis.schoolMeanMark !== null
                ? `${schoolAnalysis.schoolMeanMark.toFixed(1)}%`
                : schoolAnalysis.schoolMeanPointsPerSubj !== null
                ? `${schoolAnalysis.schoolMeanPointsPerSubj.toFixed(2)} pts`
                : '—'}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">School EE + ME</p>
            <p className="num text-lg font-extrabold text-[var(--mh-ee)] mt-0.5">
              {schoolAnalysis.schoolEeMeRatePct !== null
                ? `${schoolAnalysis.schoolEeMeRatePct.toFixed(0)}%`
                : '—'}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Assessed grades</p>
            <p className="num text-lg font-extrabold text-[var(--mh-primary)] mt-0.5">
              {schoolAnalysis.totalGrades} ({schoolAnalysis.totalAssessed} learners)
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--mh-bg)]/80 dark:bg-[#10182e] border border-[var(--mh-line)] p-3">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">Priority support</p>
            <p className="num text-lg font-extrabold text-[var(--mh-be)] mt-0.5">
              {schoolAnalysis.learnersToHelp.length} learners
            </p>
          </div>
        </div>
      </GlassCard>

      <TrendCard
        title="Whole-school trend across exams"
        subtitle="School-wide mean progress over recorded assessments"
        trends={schoolAnalysis.trends}
        levelsOnly={levelsOnly}
      />

      {/* Grade-by-Grade Comparison */}
      {schoolAnalysis.gradeSummaries.length > 0 && (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Performance by Grade
            </h4>
            <span className="text-xs font-semibold text-[var(--mh-muted)] num">
              {schoolAnalysis.gradeSummaries.length} grades
            </span>
          </div>

          <div className="divide-y divide-[var(--mh-line)]">
            {schoolAnalysis.gradeSummaries.map((g) => (
              <div
                key={g.gradeLabel}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {g.gradeLabel}
                    </span>
                    <span className="text-xs font-semibold text-[var(--mh-muted)] num">
                      {g.assessedCount}/{g.learnerCount} assessed
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    {g.topSubject ? `Best: ${g.topSubject}` : 'No marks yet'}
                    {g.weakSubject ? ` · Focus: ${g.weakSubject}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <DeltaBadge value={g.markDelta} />
                  {g.eeMeRatePct !== null && (
                    <span className="text-xs font-bold text-[var(--mh-ee)] num">
                      {g.eeMeRatePct.toFixed(0)}% EE/ME
                    </span>
                  )}
                  <span className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {!levelsOnly && g.meanMark !== null
                      ? `${g.meanMark.toFixed(1)}%`
                      : g.meanPointsPerSubj !== null
                      ? `${g.meanPointsPerSubj.toFixed(2)} pts`
                      : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      <SubjectHighlightsGrid
        bestSubjects={schoolAnalysis.bestSubjects}
        attentionSubjects={schoolAnalysis.attentionSubjects}
        levelsOnly={levelsOnly}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <LearnerGroupCard
          title="School-wide gifted learners"
          subtitle="Top achievers across grades"
          learners={schoolAnalysis.giftedLearners}
          variant="gifted"
          levelsOnly={levelsOnly}
          emptyText="No EE (75%+) top achievers recorded yet across grades."
        />
        <LearnerGroupCard
          title="School-wide learners to help"
          subtitle="Priority learners across all classes needing remedial care"
          learners={schoolAnalysis.learnersToHelp}
          variant="help"
          levelsOnly={levelsOnly}
          emptyText="No learners currently flagged below expectations."
        />
      </div>

      <MeaningAndRecommendations
        meaningSummary={schoolAnalysis.meaningSummary}
        recommendations={schoolAnalysis.recommendations}
        meaningHeading="What the school results mean"
        recHeading="Realistic management recommendations"
      />
    </div>
  );
}

export function KnecPathwaysCard({
  pathways,
  subtitle = 'KJSEA Senior School pathway readiness based on assessed subjects',
}: {
  pathways: KnecPathwayBreakdown;
  subtitle?: string;
}) {
  const rows = [pathways.artsSports, pathways.socialScience, pathways.stem];
  const hasAny = rows.some((r) => r.pct !== null);
  if (!hasAny) return null;

  return (
    <GlassCard padding="md" className="space-y-3 mh-card-smooth">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="mh-label">Pathways</p>
          <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            CBC Senior School Pathway Fit
          </h4>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)]">{subtitle}</p>
        </div>
        {pathways.topPathway && pathways.topPathway.pct !== null && (
          <span className="text-xs font-extrabold text-[var(--mh-ee)] num">
            Lead: {pathways.topPathway.label} · {pathways.topPathway.pct.toFixed(1)}%
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {rows.map((bucket) => {
          const isLead = pathways.topPathway?.key === bucket.key && bucket.pct !== null;
          const pctNum = bucket.pct ?? 0;
          const barWidth = bucket.pct !== null ? Math.max(4, Math.min(100, pctNum)) : 0;
          return (
            <div
              key={bucket.key}
              className={`rounded-[16px] border p-3.5 space-y-2 transition-colors ${
                isLead
                  ? 'border-[var(--mh-primary)]/35 bg-[#dce8fb]/45 dark:bg-[#1d2e5c]/55'
                  : 'border-[var(--mh-line)] bg-[var(--mh-bg)]/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug">
                  {bucket.label}
                </p>
                {isLead && (
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.05em] text-[var(--mh-primary)] shrink-0">
                    Top
                  </span>
                )}
              </div>

              <p className="font-[var(--font-head)] text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
                {bucket.pct !== null ? `${bucket.pct.toFixed(2)}%` : '—'}
              </p>

              <div className="h-1.5 w-full rounded-full bg-[var(--mh-bg-2)] dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    bucket.pct === null
                      ? 'bg-[var(--mh-line)]'
                      : isLead
                      ? 'bg-gradient-to-r from-[#1b5cff] to-[#0b6e47]'
                      : 'bg-[var(--mh-primary)]/70'
                  }`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>

              <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                {bucket.subjects.length > 0
                  ? bucket.subjects.join(' · ')
                  : 'No assessed subjects yet'}
              </p>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );
}

export function LearnerPersonalAnalysisPanel({
  analysis,
  activeSubjects,
  chronologicalReports,
  levelsOnly,
  learnerName,
}: {
  analysis: LearnerPersonalAnalysisResult;
  activeSubjects?: ReadonlyArray<{
    code: string;
    absent?: boolean;
    mark: number | null;
    points?: number | null;
  }>;
  chronologicalReports: ReadonlyArray<{
    examId: string;
    title: string;
    term?: string;
    dateMs?: number | null;
    dateLabel?: string;
    totalPoints: number;
    meanMark: number | null;
    subjects?: Array<{
      code: string;
      absent?: boolean;
      mark: number | null;
      points: number | null;
    }>;
  }>;
  levelsOnly: boolean;
  learnerName?: string | null;
}) {
  const [scopeMode, setScopeMode] = useState<'exam' | 'year'>('exam');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [exploredCareer, setExploredCareer] = useState<CareerDetailProfile | null>(null);

  const normalizedChrono = useMemo(
    () =>
      chronologicalReports.map((r) => ({
        ...r,
        subjects: r.subjects ?? [],
      })),
    [chronologicalReports]
  );

  const fullYear = useMemo(
    () => buildFullYearLearnerAnalysis(normalizedChrono, selectedYear || null, learnerName),
    [normalizedChrono, selectedYear, learnerName]
  );

  const singleExamPathways = useMemo(() => {
    if (activeSubjects && activeSubjects.length > 0) {
      return computeKnecPathwayPercentages(activeSubjects);
    }
    const fallback = [
      ...analysis.bestSubjects,
      ...analysis.attentionSubjects.filter(
        (a) => !analysis.bestSubjects.some((b) => b.code === a.code)
      ),
    ];
    return computeKnecPathwayPercentages(fallback);
  }, [activeSubjects, analysis.bestSubjects, analysis.attentionSubjects]);

  // Direct Wafula drop alerts for current exam too
  const singleExamDropAlerts = useMemo(() => {
    const dips = analysis.attentionSubjects
      .filter((s) => s.delta !== null && s.delta <= -3)
      .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
    const first = (learnerName || '').trim().split(/\s+/)[0] || 'Friend';
    return dips.map(
      (d) =>
        `Wafula notice for ${first}: You have a problem in ${d.code} and I've noticed a drop (${Math.round(
          d.delta ?? 0
        )}% vs your previous exam) — put more effort there.`
    );
  }, [analysis.attentionSubjects, learnerName]);

  const activeGuidance = useMemo(
    () =>
      scopeMode === 'year'
        ? fullYear.careerGuidance
        : buildWafulaCareerGuidance(analysis, learnerName),
    [scopeMode, fullYear.careerGuidance, analysis, learnerName]
  );

  const activePathways = scopeMode === 'year' ? fullYear.pathways : singleExamPathways;

  return (
    <div className="space-y-4">
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="h-10 w-10 rounded-[14px] bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white inline-flex items-center justify-center shrink-0">
              <Target className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="mh-label">Personal analysis</p>
              <h3 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Your Progress &amp; Study Plan
              </h3>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scopeMode === 'exam' ? (
              <>
                <DeltaBadge value={analysis.deltaMarks} />
                <Pill
                  tone={
                    analysis.trendDirection === 'improving'
                      ? 'ee'
                      : analysis.trendDirection === 'needs_attention'
                      ? 'ae'
                      : 'me'
                  }
                >
                  {analysis.trendDirection === 'improving'
                    ? 'Improving'
                    : analysis.trendDirection === 'needs_attention'
                    ? 'Needs focus'
                    : 'Steady'}
                </Pill>
              </>
            ) : (
              <>
                <DeltaBadge value={fullYear.yearDelta} />
                <Pill
                  tone={
                    fullYear.droppingSubjects.length > 0
                      ? 'ae'
                      : fullYear.yearDelta !== null && fullYear.yearDelta >= 2
                      ? 'ee'
                      : 'me'
                  }
                >
                  {fullYear.examCount} {fullYear.examCount === 1 ? 'exam' : 'exams'} in {fullYear.yearLabel}
                </Pill>
              </>
            )}
          </div>
        </div>

        {/* Toggle: This exam vs Full year (all exams) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div
            role="tablist"
            aria-label="Analysis scope"
            className="inline-grid grid-cols-2 rounded-[14px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={scopeMode === 'exam'}
              onClick={() => setScopeMode('exam')}
              className={`min-h-[38px] px-3.5 rounded-[10px] text-xs font-extrabold transition-all ${
                scopeMode === 'exam'
                  ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                  : 'text-[var(--mh-muted)] hover:text-[var(--mh-navy)] dark:hover:text-[var(--mh-text)]'
              }`}
            >
              This exam
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scopeMode === 'year'}
              onClick={() => setScopeMode('year')}
              className={`min-h-[38px] px-3.5 rounded-[10px] text-xs font-extrabold transition-all inline-flex items-center gap-1.5 ${
                scopeMode === 'year'
                  ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                  : 'text-[var(--mh-muted)] hover:text-[var(--mh-navy)] dark:hover:text-[var(--mh-text)]'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Full year (All exams)</span>
            </button>
          </div>

          {scopeMode === 'year' && fullYear.availableYears.length > 1 && (
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--mh-muted)]">
              <span>Year</span>
              <select
                value={fullYear.yearLabel}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="!min-h-[38px] !py-1 !px-2.5 text-xs font-extrabold rounded-[10px]"
              >
                {fullYear.availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Multi-Exam Trend Bars */}
        {(scopeMode === 'year' ? fullYear.examsInYear : chronologicalReports).length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[var(--mh-line)]">
            <p className="mh-label">
              {scopeMode === 'year'
                ? `All ${fullYear.yearLabel} exams trajectory`
                : 'Your trend across exams'}
            </p>
            {(scopeMode === 'year' ? fullYear.examsInYear : chronologicalReports).map((item) => {
              const pct = item.meanMark !== null ? Math.max(5, Math.min(100, item.meanMark)) : 0;
              const barClass =
                item.meanMark !== null && item.meanMark >= 75
                  ? 'lvl-bar-ee'
                  : item.meanMark !== null && item.meanMark >= 50
                  ? 'lvl-bar-me'
                  : item.meanMark !== null && item.meanMark >= 25
                  ? 'lvl-bar-ae'
                  : 'lvl-bar-be';
              return (
                <div key={item.examId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--mh-text)] truncate">{item.title}</span>
                    <span className="num font-extrabold text-[var(--mh-muted)] shrink-0">
                      {!levelsOnly && item.meanMark !== null
                        ? `${Math.round(item.meanMark)}% · `
                        : ''}
                      {item.totalPoints} pts
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[var(--mh-bg-2)] dark:bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.meanMark !== null ? barClass : 'bg-[var(--mh-line)]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* Wafula Direct Coaching Notice (especially highlighting drops) */}
      {(scopeMode === 'year' ? fullYear.wafulaStatements : singleExamDropAlerts).length > 0 && (
        <GlassCard
          padding="md"
          className="space-y-2.5 border border-[var(--mh-ae)]/35 bg-[#fff9ec]/80 dark:bg-[#2a210f]/70 mh-card-smooth"
        >
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 rounded-[12px] bg-[#0d1b5e] text-[#f6c445] inline-flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="mh-label">Wafula coaching insight</p>
              <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {scopeMode === 'year'
                  ? `Full-Year (${fullYear.yearLabel}) Trend Review`
                  : 'Subject Watch & Effort Focus'}
              </h4>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs sm:text-sm font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-relaxed">
            {(scopeMode === 'year' ? fullYear.wafulaStatements : singleExamDropAlerts).map(
              (msg, i) => (
                <li key={i} className="flex items-start gap-2">
                  <AlertTriangle
                    className="h-4 w-4 text-[var(--mh-ae)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{msg}</span>
                </li>
              )
            )}
          </ul>
        </GlassCard>
      )}

      {/* KNEC KJSEA Pathway Percentages */}
      <KnecPathwaysCard
        pathways={activePathways}
        subtitle={
          scopeMode === 'year'
            ? `Combined pathway readiness across all ${fullYear.examCount} exam${
                fullYear.examCount === 1 ? '' : 's'
              } in ${fullYear.yearLabel}`
            : 'KJSEA pathway percentages calculated from your subjects in this exam'
        }
      />

      {scopeMode === 'year' ? (
        /* Full-Year Subject-by-Subject Trajectory Table */
        <GlassCard padding="md" className="space-y-3 mh-card-smooth">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="mh-label">Subject trajectory · {fullYear.yearLabel}</p>
              <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Strengths, Drops &amp; All-Year Averages
              </h4>
            </div>
            {fullYear.overallYearMean !== null && (
              <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] num">
                Year mean: {!levelsOnly ? `${fullYear.overallYearMean.toFixed(1)}% ` : ''}
                {fullYear.overallYearLevel ? `(${fullYear.overallYearLevel})` : ''}
              </span>
            )}
          </div>

          {fullYear.subjectTrajectories.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Not enough subject records in {fullYear.yearLabel} yet to compute trajectories.
            </p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)]">
              {fullYear.subjectTrajectories.map((traj) => (
                <div
                  key={traj.code}
                  className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {traj.code}
                      </span>
                      <span
                        className={`text-[11px] font-extrabold ${
                          traj.trend === 'dropping'
                            ? 'text-[var(--mh-be)]'
                            : traj.trend === 'rising'
                            ? 'text-[var(--mh-ee)]'
                            : 'text-[var(--mh-muted)]'
                        }`}
                      >
                        {traj.trend === 'dropping'
                          ? 'Dropping · needs effort'
                          : traj.trend === 'rising'
                          ? 'Improving'
                          : 'Steady'}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)] num">
                      {traj.history
                        .map((h) => `${h.title}: ${h.mark !== null ? `${h.mark}%` : '—'}`)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <DeltaBadge value={traj.deltaFromStart} />
                    {!levelsOnly && traj.meanMark !== null && (
                      <span className="num text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {Math.round(traj.meanMark)}% avg
                      </span>
                    )}
                    {traj.meanLevel && (
                      <Pill tone={levelToPillTone(traj.meanLevel)}>{traj.meanLevel}</Pill>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      ) : (
        /* Single Exam: Best vs Attention Subjects + Meaning & Habits */
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <GlassCard padding="md" className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] inline-flex items-center justify-center shrink-0">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Your best subjects
                </h4>
              </div>
              <div className="divide-y divide-[var(--mh-line)]">
                {analysis.bestSubjects.map((s) => (
                  <div
                    key={`l-best-${s.code}`}
                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {s.code}
                    </span>
                    <div className="flex items-center gap-2">
                      {!levelsOnly && s.mark !== null && (
                        <span className="num text-sm font-extrabold text-[var(--mh-ee)]">
                          {s.mark}%
                        </span>
                      )}
                      {s.level && <Pill tone={levelToPillTone(s.level)}>{s.level}</Pill>}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard padding="md" className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] inline-flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </span>
                <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Subjects to pay attention to
                </h4>
              </div>
              <div className="divide-y divide-[var(--mh-line)]">
                {analysis.attentionSubjects.map((s) => (
                  <div
                    key={`l-attn-${s.code}`}
                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <span className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {s.code}
                    </span>
                    <div className="flex items-center gap-2">
                      <DeltaBadge value={s.delta} />
                      {!levelsOnly && s.mark !== null && (
                        <span className="num text-sm font-extrabold text-[var(--mh-ae)]">
                          {s.mark}%
                        </span>
                      )}
                      {s.level && <Pill tone={levelToPillTone(s.level)}>{s.level}</Pill>}
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>

          <MeaningAndRecommendations
            meaningSummary={analysis.meaningSummary}
            recommendations={analysis.recommendations}
            meaningHeading="What your results mean"
            recHeading="Realistic study habits you can start today"
          />
        </>
      )}

      {/* Wafula Career Guidance — Interactive Clickable Exploration */}
      <GlassCard padding="md" className="space-y-3 border border-[var(--mh-primary)]/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="h-10 w-10 rounded-[14px] bg-[#0d1b5e] text-[#f6c445] inline-flex items-center justify-center shrink-0">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="mh-label">Wafula Career Guidance</p>
              <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {activeGuidance.pathway}
              </h4>
            </div>
          </div>
          <span className="text-[11px] font-bold text-[var(--mh-primary)]">
            Tap any career to explore
          </span>
        </div>

        <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          {activeGuidance.headline}
        </p>
        <p className="text-xs text-[var(--mh-muted)] leading-relaxed">{activeGuidance.reason}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {activeGuidance.careers.map((careerTitle) => (
            <button
              key={careerTitle}
              type="button"
              onClick={() =>
                setExploredCareer(lookupCareerProfile(careerTitle, activeGuidance.pathway))
              }
              className="min-h-[44px] px-3.5 py-2 rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] text-xs font-extrabold flex items-center justify-between gap-2 text-left hover:brightness-95 active:scale-[0.99] transition-all"
            >
              <span className="truncate">{careerTitle}</span>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>

        <p className="text-xs font-semibold text-[var(--mh-primary)] bg-[var(--mh-me-bg)] rounded-[12px] px-3 py-2">
          Next step with Wafula: {activeGuidance.nextStep}
        </p>
      </GlassCard>

      <CareerDetailModal
        career={exploredCareer}
        onClose={() => setExploredCareer(null)}
      />
    </div>
  );
}
