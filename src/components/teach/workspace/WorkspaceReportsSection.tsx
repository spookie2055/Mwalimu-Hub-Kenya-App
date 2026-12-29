import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { GlassCard } from '../../ui';
import { triggerPdfDownload } from '../../../lib/download';
import { buildCsvContent, downloadCsvFile } from '../../../lib/workspaceConstants';
import type { ClassPerformanceSnapshot } from '../../../lib/workspaceIntelligence';
import type {
  CareerPortfolioRecord,
  CocurricularParticipationRecord,
  InterventionRecord,
  TuesdayReferralRecord,
} from '../../../lib/teacherWorkspaceStore';

interface WorkspaceReportsSectionProps {
  schoolName: string;
  grade: string;
  snapshot: ClassPerformanceSnapshot;
  interventions: ReadonlyArray<InterventionRecord>;
  tuesdayReferrals: ReadonlyArray<TuesdayReferralRecord>;
  portfolios: ReadonlyArray<CareerPortfolioRecord>;
  participation: ReadonlyArray<CocurricularParticipationRecord>;
}

export function WorkspaceReportsSection({
  schoolName,
  grade,
  snapshot,
  interventions,
  tuesdayReferrals,
  portfolios,
  participation,
}: WorkspaceReportsSectionProps) {
  const safeGradeSlug = grade.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const gradeInterventions = interventions.filter((i) => i.grade.toLowerCase() === grade.toLowerCase());
  const gradeTuesday = tuesdayReferrals.filter((t) => t.grade.toLowerCase() === grade.toLowerCase());
  const gradePortfolios = portfolios.filter((p) => p.grade.toLowerCase() === grade.toLowerCase());
  const gradeParticipation = participation.filter((p) => p.grade.toLowerCase() === grade.toLowerCase());

  const reports = [
    {
      id: 'weekly',
      title: 'Weekly Class-Teacher Report',
      description: 'Class overview, averages, declining learners & active Tuesday sessions.',
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Metric', 'Value'],
          [
            ['School', schoolName],
            ['Grade', grade],
            ['Active learners', snapshot.learnerCount],
            ['Latest exam', snapshot.latestExamTitle ?? 'Not recorded'],
            ['Latest class average (%)', snapshot.latestClassAvgPct ?? '—'],
            ['Period change (%)', snapshot.classDeltaPct ?? '—'],
            ['Declining learners (>=5% drop)', snapshot.decliningLearners.length],
            ['Missing mark entries', snapshot.missingMarksTotal],
            ['Active interventions', gradeInterventions.length],
            ['Tuesday restorative sessions', gradeTuesday.length],
          ]
        );
        downloadCsvFile(`${safeGradeSlug}-weekly-report.csv`, csv);
      },
    },
    {
      id: 'monthly',
      title: 'Monthly Progress Report',
      description: 'Learner-by-learner performance, period change, and missing subjects.',
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Admission', 'Learner', 'Latest Avg (%)', 'Previous Avg (%)', 'Delta (%)', 'Band', 'Missing Subjects'],
          snapshot.learners.map((l) => [
            l.adm,
            l.name,
            l.latestAvgPct ?? '—',
            l.previousAvgPct ?? '—',
            l.deltaPct ?? '—',
            l.bandLabel,
            l.missingSubjects.join('; '),
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-monthly-progress.csv`, csv);
      },
    },
    {
      id: 'termly',
      title: 'Termly Performance Summary',
      description: 'Full class export including academic band and comparison deltas.',
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Grade', 'Exam', 'Admission', 'Learner', 'Score (%)', 'Band'],
          snapshot.learners.map((l) => [
            grade,
            snapshot.latestExamTitle ?? '—',
            l.adm,
            l.name,
            l.latestAvgPct ?? '—',
            l.bandLabel,
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-termly-performance.csv`, csv);
      },
    },
    {
      id: 'interventions',
      title: 'Intervention & Reassessment Report',
      description: `${gradeInterventions.length} active or evaluated learner support plan(s).`,
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Learner', 'Subject', 'Issue', 'Action Plan', 'Baseline', 'Target', 'Post Score', 'Status'],
          gradeInterventions.map((i) => [
            i.learner_name,
            i.subject_code,
            i.identified_issue,
            i.action_plan,
            i.baseline_score ?? '—',
            i.target_score ?? '—',
            i.post_score ?? '—',
            i.status,
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-interventions.csv`, csv);
      },
    },
    {
      id: 'tuesday',
      title: 'Tuesday Accountability Report',
      description: `${gradeTuesday.length} restorative session(s) across 3 categories.`,
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Learner', 'Category', 'Reason', 'Agreed Action', 'Session Date', 'Status', 'Outcome'],
          gradeTuesday.map((t) => [
            t.learner_name,
            t.category,
            t.reason,
            t.agreed_action,
            t.scheduled_session_date ?? '—',
            t.completion_status,
            t.outcome,
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-tuesday-accountability.csv`, csv);
      },
    },
    {
      id: 'careers',
      title: 'Career Portfolio Report',
      description: `${gradePortfolios.length} learner career pathway exploration record(s).`,
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Learner', 'Interests', 'Pathway', 'Status', 'Notes'],
          gradePortfolios.map((p) => [
            p.learner_name,
            p.career_interests.join('; '),
            p.recommended_pathway,
            p.presentation_status,
            p.research_notes,
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-career-portfolios.csv`, csv);
      },
    },
    {
      id: 'cocurricular',
      title: 'Co-curricular Participation Report',
      description: `${gradeParticipation.length} participation & achievement entry(ies).`,
      exportCsv: () => {
        const csv = buildCsvContent(
          ['Learner', 'Activity', 'Role / Team', 'Achievement', 'Date'],
          gradeParticipation.map((p) => [
            p.learner_name,
            p.activity_type,
            p.role_or_team,
            p.achievement,
            p.recorded_at,
          ])
        );
        downloadCsvFile(`${safeGradeSlug}-cocurricular.csv`, csv);
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Reports &amp; Exports
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Confidential counselling notes are strictly excluded from every export and printout.
          </p>
        </div>
        <button
          type="button"
          onClick={() => triggerPdfDownload(() => window.print())}
          className="btn-primary !min-h-[42px] !px-4 !text-xs shrink-0"
        >
          <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Print / Save PDF</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {reports.map((rep) => (
          <GlassCard key={rep.id} padding="md" className="flex flex-col justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="h-10 w-10 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug">
                  {rep.title}
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                  {rep.description}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={rep.exportCsv}
                className="btn-tonal !min-h-[40px] !px-3.5 !text-xs"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Download CSV</span>
              </button>
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
