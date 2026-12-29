import type { ClassPerformanceSnapshot } from './workspaceIntelligence';

export type WorkspaceWafulaTask =
  | 'weekly_report'
  | 'performance_analysis'
  | 'revision_plan'
  | 'lesson_prep'
  | 'quiz_generation'
  | 'intervention_suggestions'
  | 'career_research'
  | 'parent_draft'
  | 'activity_planning'
  | 'follow_up_reminders';

export const WORKSPACE_WAFULA_TASKS: ReadonlyArray<{
  id: WorkspaceWafulaTask;
  label: string;
  description: string;
}> = [
  { id: 'weekly_report', label: 'Weekly Class Report', description: 'Summarise attendance, progress & actions' },
  { id: 'performance_analysis', label: 'Performance Analysis', description: 'Interpret real period shifts & gaps' },
  { id: 'revision_plan', label: 'Revision Plan', description: 'Targeted CBC / KJSEA revision schedule' },
  { id: 'lesson_prep', label: 'Lesson Support', description: 'Structured lesson support ideas' },
  { id: 'quiz_generation', label: 'Quick Quiz Draft', description: 'Check-for-understanding questions' },
  { id: 'intervention_suggestions', label: 'Intervention Ideas', description: 'Supportive plans for declining learners' },
  { id: 'career_research', label: 'Career Research', description: 'CBC senior pathway exploration notes' },
  { id: 'parent_draft', label: 'Parent Communication Draft', description: 'Calm, restorative guardian message' },
  { id: 'activity_planning', label: 'Activity Plan', description: 'Spelling Bee, Debate or Mjadala plan' },
  { id: 'follow_up_reminders', label: 'Follow-up Checklist', description: 'Pending tasks & review dates' },
];

export interface WafulaProvenanceEnvelope {
  prompt: string;
  sourceCitations: string[];
  missingDataFlags: string[];
  privacyGuarantee: string;
}

const SENSITIVE_COUNSELLING_KEYS = /counselling|counseling|safeguarding|confidential|gnc_confidential/i;

/**
 * Strips any accidentally passed confidential counselling properties before
 * constructing a Wafula prompt.
 */
export function stripConfidentialContext(text: string): string {
  return text
    .split('\n')
    .filter((line) => !SENSITIVE_COUNSELLING_KEYS.test(line))
    .join('\n')
    .trim();
}

/**
 * Builds a strictly permission-scoped, provenance-cited prompt for the existing
 * Wafula AI infrastructure. Never fabricates marks and explicitly distinguishes
 * Recorded Facts vs Recommendations vs Missing Data.
 */
export function buildWorkspaceWafulaPrompt(params: {
  task: WorkspaceWafulaTask;
  grade: string;
  schoolName: string;
  snapshot: ClassPerformanceSnapshot;
  openInterventionCount: number;
  tuesdaySessionCount: number;
  cocurricularActivity?: string;
  extraNotes?: string;
}): WafulaProvenanceEnvelope {
  const { task, grade, schoolName, snapshot } = params;
  const citations: string[] = [];
  const missingDataFlags: string[] = [];

  if (snapshot.latestExamTitle) {
    citations.push(`Latest exam: ${snapshot.latestExamTitle}`);
  } else {
    missingDataFlags.push('No exam marks recorded for this class yet.');
  }

  if (snapshot.previousExamTitle) {
    citations.push(`Previous exam: ${snapshot.previousExamTitle}`);
  } else {
    missingDataFlags.push('No previous exam available for period-over-period comparison.');
  }

  if (snapshot.missingMarksTotal > 0) {
    missingDataFlags.push(`${snapshot.missingMarksTotal} missing subject mark entries in latest exam.`);
  }

  if (params.openInterventionCount > 0) {
    citations.push(`Active learner interventions: ${params.openInterventionCount}`);
  }
  if (params.tuesdaySessionCount > 0) {
    citations.push(`Scheduled Tuesday restorative sessions: ${params.tuesdaySessionCount}`);
  }
  if (params.cocurricularActivity) {
    citations.push(`Co-curricular activity: ${params.cocurricularActivity}`);
  }

  const factLines: string[] = [
    `School: ${schoolName || 'School'}`,
    `Class: ${grade}`,
    `Active learners: ${snapshot.learnerCount}`,
    `Latest class average: ${snapshot.latestClassAvgPct !== null ? `${snapshot.latestClassAvgPct}%` : 'Missing / not recorded'}`,
    `Previous class average: ${snapshot.previousClassAvgPct !== null ? `${snapshot.previousClassAvgPct}%` : 'Missing / not recorded'}`,
    `Period change: ${snapshot.classDeltaPct !== null ? `${snapshot.classDeltaPct > 0 ? '+' : ''}${snapshot.classDeltaPct}%` : 'Not available'}`,
    `Learners with declining scores (>=5% drop): ${snapshot.decliningLearners.length}`,
    `Learners with incomplete marks: ${snapshot.incompleteLearners.length}`,
    `Active interventions: ${params.openInterventionCount}`,
    `Tuesday accountability sessions: ${params.tuesdaySessionCount}`,
  ];

  if (params.extraNotes) {
    const safeExtra = stripConfidentialContext(params.extraNotes);
    if (safeExtra) {
      factLines.push(`Teacher context (non-confidential): ${safeExtra}`);
    }
  }

  const taskInstruction: Record<WorkspaceWafulaTask, string> = {
    weekly_report:
      'Draft a concise, practical weekly class teacher report using ONLY the recorded facts above.',
    performance_analysis:
      'Explain the class performance trends, identify likely academic priorities, and list which missing records must be verified.',
    revision_plan:
      'Create a realistic 2-week CBC/KJSEA-aligned revision plan focused on supporting learners without inventing official KNEC formats.',
    lesson_prep:
      'Suggest clear lesson reinforcement strategies and learner-centred activities for this class.',
    quiz_generation:
      'Generate a short 5-question diagnostic check-for-understanding quiz outline suitable for this grade.',
    intervention_suggestions:
      'Suggest supportive, restorative academic interventions (never punitive) for learners experiencing declining scores.',
    career_research:
      'Outline CBC career pathway exploration activities and portfolio reflection prompts for this class.',
    parent_draft:
      'Draft a calm, respectful parent/guardian update inviting partnership in supporting learner progress.',
    activity_planning:
      `Draft a structured Friday co-curricular session plan for ${params.cocurricularActivity || 'Spelling Bee / Debate / Kiswahili Mjadala'}.`,
    follow_up_reminders:
      'Produce an actionable follow-up checklist with recommended review checkpoints for the class teacher.',
  };

  const prompt = [
    `TASK: ${taskInstruction[task]}`,
    '',
    'STRICT OUTPUT RULES:',
    '1. Separate clearly into three sections: "Recorded Facts", "Recommendations (Teacher Approval Required)", and "Missing Data / Limitations".',
    '2. NEVER invent learner marks, official dates, or attendance figures not listed below.',
    '3. Do NOT include or speculate about confidential counselling or safeguarding notes.',
    '4. Treat academic difficulty as a learning support need, never as misconduct.',
    '',
    'AUTHORISED RECORDED FACTS:',
    ...factLines.map((line) => `- ${line}`),
    ...(missingDataFlags.length > 0
      ? ['', 'KNOWN DATA GAPS:', ...missingDataFlags.map((flag) => `- ${flag}`)]
      : []),
  ].join('\n');

  return {
    prompt,
    sourceCitations: citations,
    missingDataFlags,
    privacyGuarantee:
      'Confidential GNC counselling notes are strictly excluded from Wafula AI requests.',
  };
}
