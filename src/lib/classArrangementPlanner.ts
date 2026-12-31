import type { DocRecord } from '../types/app';
import {
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  resolveGradeSubjects,
} from './resultsHelpers';
import type {
  CareerPortfolioRecord,
  CocurricularParticipationRecord,
  InterventionRecord,
  TuesdayReferralRecord,
} from './teacherWorkspaceStore';
import { formatGradeLabel, getDocIdFromPath, gradesMatch } from './teachHelpers';

export type CbcGroupRole =
  | 'Facilitator'
  | 'Recorder'
  | 'Presenter'
  | 'Timekeeper'
  | 'Resource Lead';

const CBC_ROLES: CbcGroupRole[] = [
  'Facilitator',
  'Recorder',
  'Presenter',
  'Timekeeper',
  'Resource Lead',
];

export type ArrangementPlanId =
  | 'mixed_clusters'
  | 'support_pods'
  | 'peer_pairs'
  | 'inquiry_teams';

export interface LearnerArrangementProfile {
  learnerId: string;
  name: string;
  adm: string;
  gender: 'F' | 'M' | 'U';
  ageYears: number | null;
  latestAvgPct: number | null;
  deltaPct: number | null;
  band: 'EE' | 'ME' | 'AE' | 'BE' | 'None';
  strongSubjects: string[];
  supportSubjects: string[];
  missingSubjectsCount: number;
  hasSpecialNeeds: boolean;
  hasActiveIntervention: boolean;
  needsRestorativeStructure: boolean;
  isLeaderOrClubActive: boolean;
  clubRoleSummary: string | null;
  careerPathway: string | null;
  strengthNote: string | null;
  priorityFrontRow: boolean;
  supportTier: 'priority' | 'steady' | 'mentor';
  badges: string[];
}

export interface ArrangedSeatMember {
  learner: LearnerArrangementProfile;
  role: CbcGroupRole;
  deskPosition: string;
  rationale: string[];
}

export interface ArrangementGroup {
  id: string;
  label: string;
  zone: 'Front Row (Teacher Focus)' | 'Middle Zone' | 'Back / Collaboration Zone';
  members: ArrangedSeatMember[];
  focusSubjects: string[];
  groupRationale: string;
  genderSummary: string;
  bandSummary: string;
}

export interface ArrangementMetrics {
  overallBalanceScore: number; // 0-100
  academicMix: number; // 0-100
  genderBalance: number; // 0-100
  supportCoverage: number; // 0-100
  accessibilityPriority: number; // 0-100
  leadershipSpread: number; // 0-100
}

export interface ClassArrangementPlan {
  id: ArrangementPlanId;
  title: string;
  subtitle: string;
  layoutType: 'Clusters of 4–5' | 'Front Support Pods' | 'Think-Pair-Share Pairs' | 'Project Teams';
  bestFor: string;
  cbcCompetencies: string[];
  metrics: ArrangementMetrics;
  groups: ArrangementGroup[];
  teacherTips: string[];
}

export interface ProfileCompletenessSummary {
  totalLearners: number;
  withMarks: number;
  withGender: number;
  withDob: number;
  withSpecialNeedsFlag: number;
  withInterventions: number;
  withCocurricular: number;
  withCareerPortfolio: number;
  withTuesdayRecord: number;
  suggestions: string[];
}

export interface ClassArrangementBundle {
  grade: string;
  generatedAt: string;
  profiles: LearnerArrangementProfile[];
  completeness: ProfileCompletenessSummary;
  plans: ClassArrangementPlan[];
}

function parseGender(raw: unknown): 'F' | 'M' | 'U' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'f' || s === 'female' || s === 'girl') return 'F';
  if (s === 'm' || s === 'male' || s === 'boy') return 'M';
  return 'U';
}

function computeAgeYears(dobRaw: unknown): number | null {
  const str = String(dobRaw ?? '').trim();
  if (!str) return null;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 3 && age <= 25 ? age : null;
}

function bandFromAvg(avg: number | null): 'EE' | 'ME' | 'AE' | 'BE' | 'None' {
  if (avg === null) return 'None';
  if (avg >= 75) return 'EE';
  if (avg >= 55) return 'ME';
  if (avg >= 40) return 'AE';
  return 'BE';
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  let s = Math.max(1, seed | 0);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Builds rich, non-fabricated learner profiles from every real table/document in the workspace.
 * Never displays raw sensitive medical text on printable seating charts — only neutral placement flags.
 */
export function buildLearnerArrangementProfiles(params: {
  grade: string;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  interventions: ReadonlyArray<InterventionRecord>;
  tuesdayReferrals: ReadonlyArray<TuesdayReferralRecord>;
  cocurricularParticipation: ReadonlyArray<CocurricularParticipationRecord>;
  careerPortfolios: ReadonlyArray<CareerPortfolioRecord>;
}): { profiles: LearnerArrangementProfile[]; completeness: ProfileCompletenessSummary } {
  const gradeLabel = formatGradeLabel(params.grade);
  const learners = extractGradeLearners(params.learnerDocs, gradeLabel);
  const docById = new Map<string, Record<string, unknown>>();
  for (const d of params.learnerDocs) {
    const id = String(d.body?.id ?? getDocIdFromPath(d.path));
    docById.set(id, d.body ?? {});
  }

  const relevantExams = [...params.examDocs]
    .filter((exam) => {
      const gList = Array.isArray(exam.body?.grades)
        ? exam.body.grades.map(String).filter(Boolean)
        : [];
      return gList.length === 0 || gList.some((eg) => gradesMatch(eg, gradeLabel));
    })
    .sort((a, b) => getExamTimestamp(b) - getExamTimestamp(a));

  const latestExam = relevantExams[0] ?? null;
  const prevExam = relevantExams[1] ?? null;
  const latestMarksMap = latestExam
    ? getExamMarksMap(params.markDocs, String(latestExam.body?.id ?? getDocIdFromPath(latestExam.path)))
    : new Map<string, DocRecord<Record<string, unknown>>>();
  const prevMarksMap = prevExam
    ? getExamMarksMap(params.markDocs, String(prevExam.body?.id ?? getDocIdFromPath(prevExam.path)))
    : new Map<string, DocRecord<Record<string, unknown>>>();
  const subjects = resolveGradeSubjects(gradeLabel, learners, latestMarksMap);

  const activeInterventionIds = new Set(
    params.interventions
      .filter((i) => gradesMatch(i.grade, gradeLabel) && i.status !== 'closed')
      .map((i) => i.learner_id)
  );
  const tuesdayIds = new Set(
    params.tuesdayReferrals
      .filter(
        (t) =>
          gradesMatch(t.grade, gradeLabel) &&
          (t.completion_status === 'scheduled' ||
            t.completion_status === 'in_progress' ||
            t.completion_status === 'follow_up_needed')
      )
      .map((t) => t.learner_id)
  );

  const clubByLearner = new Map<string, string>();
  for (const c of params.cocurricularParticipation) {
    if (!gradesMatch(c.grade, gradeLabel)) continue;
    const label = [c.activity_type, c.role_or_team].filter(Boolean).join(' · ');
    if (label && !clubByLearner.has(c.learner_id)) clubByLearner.set(c.learner_id, label);
  }

  const portfolioByLearner = new Map<string, CareerPortfolioRecord>();
  for (const p of params.careerPortfolios) {
    if (gradesMatch(p.grade, gradeLabel)) portfolioByLearner.set(p.learner_id, p);
  }

  const profiles: LearnerArrangementProfile[] = learners.map((l) => {
    const rawDoc = docById.get(l.id) ?? {};
    const gender = parseGender(rawDoc.gender);
    const ageYears = computeAgeYears(rawDoc.dob);
    const specialNeedsRaw = String(rawDoc.specialNeeds ?? rawDoc.special_needs ?? '').trim();
    const hasSpecialNeeds = specialNeedsRaw.length > 0;

    const latestV = latestMarksMap.get(l.id)?.body?.v as Record<string, unknown> | undefined;
    const prevV = prevMarksMap.get(l.id)?.body?.v as Record<string, unknown> | undefined;

    const latestScores: Array<{ subj: string; score: number }> = [];
    let missingSubjectsCount = 0;
    for (const s of subjects) {
      const val = latestV?.[s];
      const num = typeof val === 'number' ? val : Number(val);
      if (val !== undefined && val !== null && val !== '' && Number.isFinite(num)) {
        latestScores.push({ subj: s, score: num });
      } else {
        missingSubjectsCount += 1;
      }
    }

    const prevScores: number[] = [];
    for (const s of subjects) {
      const val = prevV?.[s];
      const num = typeof val === 'number' ? val : Number(val);
      if (val !== undefined && val !== null && val !== '' && Number.isFinite(num)) {
        prevScores.push(num);
      }
    }

    const latestAvgPct =
      latestScores.length > 0
        ? Math.round((latestScores.reduce((a, b) => a + b.score, 0) / latestScores.length) * 10) / 10
        : null;
    const prevAvgPct =
      prevScores.length > 0
        ? Math.round((prevScores.reduce((a, b) => a + b, 0) / prevScores.length) * 10) / 10
        : null;
    const deltaPct =
      latestAvgPct !== null && prevAvgPct !== null
        ? Math.round((latestAvgPct - prevAvgPct) * 10) / 10
        : null;

    const strongSubjects = latestScores
      .filter((s) => s.score >= 70)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((s) => s.subj);
    const supportSubjects = latestScores
      .filter((s) => s.score < 50)
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map((s) => s.subj);

    const band = bandFromAvg(latestAvgPct);
    const hasActiveIntervention = activeInterventionIds.has(l.id);
    const needsRestorativeStructure = tuesdayIds.has(l.id);
    const clubRoleSummary = clubByLearner.get(l.id) ?? null;
    const isLeaderOrClubActive = Boolean(clubRoleSummary);
    const portfolio = portfolioByLearner.get(l.id);
    const careerPathway = portfolio?.recommended_pathway?.trim() || null;
    const strengthNote = portfolio?.strengths_summary?.trim() || null;

    const priorityFrontRow =
      hasSpecialNeeds ||
      hasActiveIntervention ||
      band === 'BE' ||
      (deltaPct !== null && deltaPct <= -8) ||
      needsRestorativeStructure;

    const supportTier: LearnerArrangementProfile['supportTier'] = priorityFrontRow
      ? 'priority'
      : band === 'EE' || (band === 'ME' && strongSubjects.length > 0) || isLeaderOrClubActive
      ? 'mentor'
      : 'steady';

    const badges: string[] = [];
    if (hasSpecialNeeds) badges.push('Accessibility priority');
    if (hasActiveIntervention) badges.push('Support plan');
    if (deltaPct !== null && deltaPct <= -6) badges.push(`Trend ${deltaPct}%`);
    if (deltaPct !== null && deltaPct >= 6) badges.push(`Improving +${deltaPct}%`);
    if (missingSubjectsCount > 0 && latestScores.length > 0) badges.push(`${missingSubjectsCount} missing score`);
    if (needsRestorativeStructure) badges.push('Structured seating');
    if (isLeaderOrClubActive) badges.push('Active co-curricular');
    if (band === 'EE') badges.push('Peer mentor');

    return {
      learnerId: l.id,
      name: l.name,
      adm: l.adm,
      gender,
      ageYears,
      latestAvgPct,
      deltaPct,
      band,
      strongSubjects,
      supportSubjects,
      missingSubjectsCount,
      hasSpecialNeeds,
      hasActiveIntervention,
      needsRestorativeStructure,
      isLeaderOrClubActive,
      clubRoleSummary,
      careerPathway,
      strengthNote,
      priorityFrontRow,
      supportTier,
      badges,
    };
  });

  const withMarks = profiles.filter((p) => p.latestAvgPct !== null).length;
  const withGender = profiles.filter((p) => p.gender !== 'U').length;
  const withDob = profiles.filter((p) => p.ageYears !== null).length;
  const withSpecialNeedsFlag = profiles.filter((p) => p.hasSpecialNeeds).length;
  const withInterventions = profiles.filter((p) => p.hasActiveIntervention).length;
  const withCocurricular = profiles.filter((p) => p.isLeaderOrClubActive).length;
  const withCareerPortfolio = profiles.filter((p) => Boolean(p.careerPathway || p.strengthNote)).length;
  const withTuesdayRecord = profiles.filter((p) => p.needsRestorativeStructure).length;

  const suggestions: string[] = [];
  if (profiles.length > 0 && withGender < profiles.length) {
    suggestions.push(`Add gender on ${profiles.length - withGender} learner profile(s) to sharpen gender-balanced CBC groups.`);
  }
  if (profiles.length > 0 && withMarks === 0) {
    suggestions.push('Enter exam marks to unlock mixed-ability and subject-pairing balance.');
  }
  if (profiles.length > 0 && withCocurricular === 0) {
    suggestions.push('Log co-curricular roles in the Co-curricular tab to spread club leaders across teams.');
  }
  if (profiles.length > 0 && withCareerPortfolio === 0) {
    suggestions.push('Add strengths & pathways in GNC & Careers to enrich CBC project team matching.');
  }

  return {
    profiles,
    completeness: {
      totalLearners: profiles.length,
      withMarks,
      withGender,
      withDob,
      withSpecialNeedsFlag,
      withInterventions,
      withCocurricular,
      withCareerPortfolio,
      withTuesdayRecord,
      suggestions,
    },
  };
}

function summarizeGroupMeta(members: ArrangedSeatMember[]): {
  genderSummary: string;
  bandSummary: string;
  focusSubjects: string[];
} {
  const f = members.filter((m) => m.learner.gender === 'F').length;
  const m = members.filter((m) => m.learner.gender === 'M').length;
  const genderSummary = f + m > 0 ? `${f}F · ${m}M` : 'Gender not set';

  const bandCounts = new Map<string, number>();
  const supportCount = new Map<string, number>();
  for (const mem of members) {
    if (mem.learner.band !== 'None') {
      bandCounts.set(mem.learner.band, (bandCounts.get(mem.learner.band) ?? 0) + 1);
    }
    for (const s of mem.learner.supportSubjects) {
      supportCount.set(s, (supportCount.get(s) ?? 0) + 1);
    }
  }
  const bandSummary =
    bandCounts.size > 0
      ? ['EE', 'ME', 'AE', 'BE']
          .filter((b) => (bandCounts.get(b) ?? 0) > 0)
          .map((b) => `${bandCounts.get(b)}${b}`)
          .join(' · ')
      : 'Marks pending';

  const focusSubjects = Array.from(supportCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([s]) => s);

  return { genderSummary, bandSummary, focusSubjects };
}

function scorePlanMetrics(groups: ArrangementGroup[]): ArrangementMetrics {
  if (groups.length === 0) {
    return {
      overallBalanceScore: 0,
      academicMix: 0,
      genderBalance: 0,
      supportCoverage: 0,
      accessibilityPriority: 0,
      leadershipSpread: 0,
    };
  }

  // Academic mix: groups with >=2 distinct bands or balanced averages
  let academicSum = 0;
  let academicEligible = 0;
  let genderSum = 0;
  let genderEligible = 0;
  let supportPaired = 0;
  let supportTotal = 0;
  let frontAccessOk = 0;
  let frontAccessTotal = 0;
  let groupsWithLeader = 0;
  let totalLeaders = 0;

  for (const g of groups) {
    const knownBands = new Set(g.members.map((m) => m.learner.band).filter((b) => b !== 'None'));
    if (knownBands.size > 0) {
      academicEligible += 1;
      const maxDesired = Math.min(g.members.length, 3);
      academicSum += Math.min(1, knownBands.size / maxDesired);
    }

    const f = g.members.filter((m) => m.learner.gender === 'F').length;
    const m = g.members.filter((m) => m.learner.gender === 'M').length;
    if (f + m > 1) {
      genderEligible += 1;
      const diff = Math.abs(f - m);
      genderSum += diff <= 1 ? 1 : diff === 2 ? 0.65 : 0.35;
    }

    const hasMentor = g.members.some((mem) => mem.learner.band === 'EE' || mem.learner.band === 'ME');
    for (const mem of g.members) {
      if (mem.learner.supportTier === 'priority') {
        supportTotal += 1;
        if (hasMentor) supportPaired += 1;
      }
      if (mem.learner.hasSpecialNeeds || mem.learner.hasActiveIntervention) {
        frontAccessTotal += 1;
        if (g.zone === 'Front Row (Teacher Focus)') frontAccessOk += 1;
      }
      if (mem.learner.isLeaderOrClubActive) totalLeaders += 1;
    }
    if (g.members.some((mem) => mem.learner.isLeaderOrClubActive)) groupsWithLeader += 1;
  }

  const academicMix = academicEligible > 0 ? Math.round((academicSum / academicEligible) * 100) : 75;
  const genderBalance = genderEligible > 0 ? Math.round((genderSum / genderEligible) * 100) : 80;
  const supportCoverage = supportTotal > 0 ? Math.round((supportPaired / supportTotal) * 100) : 100;
  const accessibilityPriority =
    frontAccessTotal > 0 ? Math.round((frontAccessOk / frontAccessTotal) * 100) : 100;
  const leadershipSpread =
    totalLeaders > 0
      ? Math.round((groupsWithLeader / Math.min(groups.length, totalLeaders)) * 100)
      : 80;

  const overallBalanceScore = Math.round(
    academicMix * 0.28 +
      genderBalance * 0.2 +
      supportCoverage * 0.22 +
      accessibilityPriority * 0.18 +
      leadershipSpread * 0.12
  );

  return {
    overallBalanceScore,
    academicMix,
    genderBalance,
    supportCoverage,
    accessibilityPriority,
    leadershipSpread,
  };
}

function buildMixedClustersPlan(
  profiles: LearnerArrangementProfile[],
  seed: number
): ClassArrangementPlan {
  const groupCount = Math.max(1, Math.ceil(profiles.length / 4.5));
  const buckets: LearnerArrangementProfile[][] = Array.from({ length: groupCount }, () => []);

  // Sort by academic avg descending (with seeded tie-breaker), keeping priority learners in front-zone groups
  const sorted = seededShuffle(profiles, seed).sort((a, b) => {
    const scoreA = a.latestAvgPct ?? 50;
    const scoreB = b.latestAvgPct ?? 50;
    return scoreB - scoreA;
  });

  // Separate priority front-row first and distribute across the first half (front-zone clusters)
  const frontCount = Math.max(1, Math.ceil(groupCount / 2));
  const priority = sorted.filter((p) => p.hasSpecialNeeds || p.hasActiveIntervention);
  const rest = sorted.filter((p) => !(p.hasSpecialNeeds || p.hasActiveIntervention));

  // Keep restorative learners apart where possible
  priority.forEach((p, idx) => {
    buckets[idx % frontCount].push(p);
  });

  // Snake-draft the rest across groups so every cluster gets balanced EE/ME/AE/BE & gender mix
  rest.forEach((p) => {
    const candidateIdxs = buckets
      .map((b, i) => ({ i, size: b.length }))
      .sort((a, b) => a.size - b.size);
    const minSize = candidateIdxs[0].size;
    const tied = candidateIdxs.filter((c) => c.size === minSize);

    // Pick group with fewest of same gender & fewest restorative flags
    const chosen = tied.sort((a, b) => {
      const ga = buckets[a.i];
      const gb = buckets[b.i];
      const rA = p.needsRestorativeStructure
        ? ga.filter((x) => x.needsRestorativeStructure).length
        : 0;
      const rB = p.needsRestorativeStructure
        ? gb.filter((x) => x.needsRestorativeStructure).length
        : 0;
      if (rA !== rB) return rA - rB;
      if (p.gender !== 'U') {
        const gA = ga.filter((x) => x.gender === p.gender).length;
        const gB = gb.filter((x) => x.gender === p.gender).length;
        if (gA !== gB) return gA - gB;
      }
      if (p.isLeaderOrClubActive) {
        const lA = ga.filter((x) => x.isLeaderOrClubActive).length;
        const lB = gb.filter((x) => x.isLeaderOrClubActive).length;
        if (lA !== lB) return lA - lB;
      }
      return a.i - b.i;
    })[0];

    buckets[chosen.i].push(p);
  });

  const groups: ArrangementGroup[] = buckets
    .filter((b) => b.length > 0)
    .map((membersRaw, idx) => {
      const zone: ArrangementGroup['zone'] =
        idx < frontCount
          ? 'Front Row (Teacher Focus)'
          : idx < Math.ceil(groupCount * 0.8)
          ? 'Middle Zone'
          : 'Back / Collaboration Zone';

      const members: ArrangedSeatMember[] = membersRaw.map((learner, mIdx) => {
        const role = CBC_ROLES[(idx + mIdx) % CBC_ROLES.length];
        const rationale: string[] = [];
        if (learner.hasSpecialNeeds) rationale.push('Front-zone accessibility priority');
        if (learner.hasActiveIntervention) rationale.push('Active support plan near teacher');
        if (learner.band === 'EE') rationale.push('Academic anchor / peer mentor');
        if (learner.isLeaderOrClubActive) rationale.push('Co-curricular collaborator');
        if (learner.needsRestorativeStructure) rationale.push('Separated for positive peer structure');
        if (rationale.length === 0) rationale.push('Balances group mix & participation');
        return {
          learner,
          role,
          deskPosition: `${zone.split(' ')[0]} · Seat ${mIdx + 1}`,
          rationale,
        };
      });

      const meta = summarizeGroupMeta(members);
      return {
        id: `cluster_${idx + 1}`,
        label: `Cluster ${idx + 1}`,
        zone,
        members,
        focusSubjects: meta.focusSubjects,
        groupRationale:
          meta.focusSubjects.length > 0
            ? `Mixed-ability peer cluster supporting ${meta.focusSubjects.join(' & ')} collaboratively.`
            : 'Balanced mixed-ability CBC learning cluster with rotating group roles.',
        genderSummary: meta.genderSummary,
        bandSummary: meta.bandSummary,
      };
    });

  return {
    id: 'mixed_clusters',
    title: 'Mixed-Ability CBC Clusters',
    subtitle: 'Balanced 4–5 learner groups with rotating CBC roles & peer mentoring.',
    layoutType: 'Clusters of 4–5',
    bestFor: 'Daily CBC group work, peer teaching & inclusive discussions',
    cbcCompetencies: ['Communication & Collaboration', 'Citizenship', 'Learning to Learn'],
    metrics: scorePlanMetrics(groups),
    groups,
    teacherTips: [
      'Rotate Facilitator, Recorder, Presenter, and Timekeeper roles every Monday.',
      'Re-shuffle groups every 3–4 weeks using the Regenerate button so learners collaborate across the whole class.',
      'Keep accessibility & support-plan clusters in direct sightline of the board.',
    ],
  };
}

function buildSupportPodsPlan(
  profiles: LearnerArrangementProfile[],
  seed: number
): ClassArrangementPlan {
  const priority = seededShuffle(
    profiles.filter((p) => p.priorityFrontRow),
    seed
  );
  const mentors = seededShuffle(
    profiles.filter((p) => !p.priorityFrontRow && (p.band === 'EE' || p.band === 'ME')),
    seed + 3
  ).sort((a, b) => (b.latestAvgPct ?? 0) - (a.latestAvgPct ?? 0));
  const steady = seededShuffle(
    profiles.filter((p) => !p.priorityFrontRow && p.band !== 'EE' && p.band !== 'ME'),
    seed + 7
  );

  const podCount = Math.max(1, Math.ceil(profiles.length / 4));
  const frontPodCount = Math.max(1, Math.min(podCount, Math.ceil(priority.length / 2) || 1));
  const buckets: LearnerArrangementProfile[][] = Array.from({ length: podCount }, () => []);

  priority.forEach((p, idx) => buckets[idx % frontPodCount].push(p));
  // Pair at least 1 supportive mentor into every front support pod
  mentors.forEach((m, idx) => {
    const targetIdx = idx < frontPodCount ? idx : idx % podCount;
    if (buckets[targetIdx].length < 5) buckets[targetIdx].push(m);
    else {
      const smallest = buckets
        .map((b, i) => ({ i, size: b.length }))
        .sort((a, b) => a.size - b.size)[0].i;
      buckets[smallest].push(m);
    }
  });
  steady.forEach((s) => {
    const smallest = buckets
      .map((b, i) => ({ i, size: b.length }))
      .sort((a, b) => a.size - b.size)[0].i;
    buckets[smallest].push(s);
  });

  const groups: ArrangementGroup[] = buckets
    .filter((b) => b.length > 0)
    .map((membersRaw, idx) => {
      const isFront = idx < frontPodCount;
      const zone: ArrangementGroup['zone'] = isFront
        ? 'Front Row (Teacher Focus)'
        : idx < Math.ceil(podCount * 0.75)
        ? 'Middle Zone'
        : 'Back / Collaboration Zone';

      const members: ArrangedSeatMember[] = membersRaw.map((learner, mIdx) => {
        const rationale: string[] = [];
        if (isFront && learner.priorityFrontRow) rationale.push('Priority check-in zone');
        if (learner.band === 'EE' || learner.band === 'ME') rationale.push('Supportive peer buddy');
        if (learner.missingSubjectsCount > 0) rationale.push('Follow up missing assessments');
        if (rationale.length === 0) rationale.push('Collaborative pod member');
        return {
          learner,
          role: CBC_ROLES[(mIdx + 1) % CBC_ROLES.length],
          deskPosition: `${isFront ? 'Front Pod' : 'Pod'} ${idx + 1} · Seat ${mIdx + 1}`,
          rationale,
        };
      });

      const meta = summarizeGroupMeta(members);
      return {
        id: `pod_${idx + 1}`,
        label: isFront ? `Focus Pod ${idx + 1}` : `Study Pod ${idx + 1}`,
        zone,
        members,
        focusSubjects: meta.focusSubjects,
        groupRationale: isFront
          ? 'Teacher-proximity pod pairing targeted support learners with calm peer buddies.'
          : 'Balanced independent study pod with mixed ability and peer accountability.',
        genderSummary: meta.genderSummary,
        bandSummary: meta.bandSummary,
      };
    });

  return {
    id: 'support_pods',
    title: 'Targeted Support Pods',
    subtitle: 'Places support-plan & front-row learners near the teacher with peer buddies.',
    layoutType: 'Front Support Pods',
    bestFor: 'Remedial lessons, assessment recovery & inclusive accessibility support',
    cbcCompetencies: ['Self-Efficacy', 'Learning to Learn', 'Communication & Collaboration'],
    metrics: scorePlanMetrics(groups),
    groups,
    teacherTips: [
      'Avoid announcing why learners sit in front pods — frame all pods as rotating study stations.',
      'Check in with Focus Pods first during guided practice before circulating to the back.',
      'Move learners out of Focus Pods as their reassessment targets are met.',
    ],
  };
}

function buildPeerPairsPlan(
  profiles: LearnerArrangementProfile[],
  seed: number
): ClassArrangementPlan {
  const ordered = seededShuffle(profiles, seed).sort((a, b) => {
    if (a.priorityFrontRow !== b.priorityFrontRow) return a.priorityFrontRow ? -1 : 1;
    return (b.latestAvgPct ?? 50) - (a.latestAvgPct ?? 50);
  });

  const used = new Set<string>();
  const pairs: LearnerArrangementProfile[][] = [];

  for (const learner of ordered) {
    if (used.has(learner.learnerId)) continue;
    used.add(learner.learnerId);

    const remaining = ordered.filter((x) => !used.has(x.learnerId));
    if (remaining.length === 0) {
      if (pairs.length > 0) pairs[pairs.length - 1].push(learner);
      else pairs.push([learner]);
      break;
    }

    // Best complementary partner: strong in learner's support subject, calm if restorative, balanced gender
    const partner = remaining.sort((a, b) => {
      const scorePartner = (cand: LearnerArrangementProfile) => {
        let sc = 0;
        const helpsLearner = learner.supportSubjects.some((s) => cand.strongSubjects.includes(s));
        const learnerHelps = cand.supportSubjects.some((s) => learner.strongSubjects.includes(s));
        if (helpsLearner) sc += 30;
        if (learnerHelps) sc += 20;
        if (learner.gender !== 'U' && cand.gender !== 'U' && cand.gender !== learner.gender) sc += 12;
        if (learner.needsRestorativeStructure && cand.needsRestorativeStructure) sc -= 40;
        if (learner.supportTier === 'priority' && cand.supportTier === 'mentor') sc += 25;
        if (learner.ageYears !== null && cand.ageYears !== null && Math.abs(learner.ageYears - cand.ageYears) <= 2) {
          sc += 6;
        }
        return sc;
      };
      return scorePartner(b) - scorePartner(a);
    })[0];

    used.add(partner.learnerId);
    pairs.push([learner, partner]);
  }

  const frontRows = Math.max(1, Math.ceil(pairs.length * 0.35));
  const groups: ArrangementGroup[] = pairs.map((membersRaw, idx) => {
    const zone: ArrangementGroup['zone'] =
      idx < frontRows
        ? 'Front Row (Teacher Focus)'
        : idx < Math.ceil(pairs.length * 0.72)
        ? 'Middle Zone'
        : 'Back / Collaboration Zone';

    const members: ArrangedSeatMember[] = membersRaw.map((learner, mIdx) => {
      const other = membersRaw.find((o) => o.learnerId !== learner.learnerId);
      const rationale: string[] = [];
      if (other) {
        const shared = other.supportSubjects.filter((s) => learner.strongSubjects.includes(s));
        if (shared.length > 0) rationale.push(`Strong in ${shared.join(', ')} (can guide)`);
        const helped = learner.supportSubjects.filter((s) => other.strongSubjects.includes(s));
        if (helped.length > 0) rationale.push(`Receives support in ${helped.join(', ')}`);
      }
      if (rationale.length === 0) rationale.push('Balanced Think-Pair-Share partner');
      return {
        learner,
        role: mIdx === 0 ? 'Facilitator' : mIdx === 1 ? 'Recorder' : 'Presenter',
        deskPosition: `Desk ${idx + 1} · Seat ${mIdx + 1}`,
        rationale,
      };
    });

    const meta = summarizeGroupMeta(members);
    return {
      id: `pair_${idx + 1}`,
      label: membersRaw.length === 3 ? `Desk ${idx + 1} (Trio)` : `Desk ${idx + 1}`,
      zone,
      members,
      focusSubjects: meta.focusSubjects,
      groupRationale:
        meta.focusSubjects.length > 0
          ? `Complementary strength pair targeting ${meta.focusSubjects.join(' & ')}.`
          : 'Balanced two-desk pairing for focused lessons and examinations.',
      genderSummary: meta.genderSummary,
      bandSummary: meta.bandSummary,
    };
  });

  return {
    id: 'peer_pairs',
    title: 'Complementary Think-Pair-Share',
    subtitle: 'Two-desk pairing matching subject strengths with peers needing support.',
    layoutType: 'Think-Pair-Share Pairs',
    bestFor: 'Direct instruction, Mathematics/Language practice & quiet individual checks',
    cbcCompetencies: ['Critical Thinking', 'Communication & Collaboration', 'Citizenship'],
    metrics: scorePlanMetrics(groups),
    groups,
    teacherTips: [
      'Front desks prioritize accessibility, active interventions, and visual/hearing comfort.',
      'Give paired learners 2-minute Think-Pair-Share prompts before calling for whole-class answers.',
      'If a trio is formed for an odd class count, seat it near the aisle for easy movement.',
    ],
  };
}

function buildInquiryTeamsPlan(
  profiles: LearnerArrangementProfile[],
  seed: number
): ClassArrangementPlan {
  const teamCount = Math.max(1, Math.min(8, Math.ceil(profiles.length / 6)));
  const buckets: LearnerArrangementProfile[][] = Array.from({ length: teamCount }, () => []);

  const leaders = seededShuffle(profiles.filter((p) => p.isLeaderOrClubActive), seed);
  const pathways = seededShuffle(
    profiles.filter((p) => !p.isLeaderOrClubActive && Boolean(p.careerPathway)),
    seed + 5
  );
  const remaining = seededShuffle(
    profiles.filter((p) => !p.isLeaderOrClubActive && !p.careerPathway),
    seed + 11
  ).sort((a, b) => (b.latestAvgPct ?? 50) - (a.latestAvgPct ?? 50));

  leaders.forEach((l, idx) => buckets[idx % teamCount].push(l));
  pathways.forEach((p, idx) => buckets[(idx + 1) % teamCount].push(p));
  remaining.forEach((r) => {
    const chosen = buckets
      .map((b, i) => ({ i, size: b.length }))
      .sort((a, b) => a.size - b.size)[0].i;
    buckets[chosen].push(r);
  });

  const groups: ArrangementGroup[] = buckets
    .filter((b) => b.length > 0)
    .map((membersRaw, idx) => {
      const zone: ArrangementGroup['zone'] =
        idx < Math.ceil(teamCount / 2) ? 'Front Row (Teacher Focus)' : 'Back / Collaboration Zone';
      const members: ArrangedSeatMember[] = membersRaw.map((learner, mIdx) => {
        const rationale: string[] = [];
        if (learner.clubRoleSummary) rationale.push(`Club: ${learner.clubRoleSummary}`);
        if (learner.careerPathway) rationale.push(`Pathway: ${learner.careerPathway}`);
        if (rationale.length === 0) rationale.push('Diverse contributor to inquiry team');
        return {
          learner,
          role: CBC_ROLES[mIdx % CBC_ROLES.length],
          deskPosition: `Team ${idx + 1} · Seat ${mIdx + 1}`,
          rationale,
        };
      });

      const meta = summarizeGroupMeta(members);
      return {
        id: `team_${idx + 1}`,
        label: `Inquiry Team ${idx + 1}`,
        zone,
        members,
        focusSubjects: meta.focusSubjects,
        groupRationale:
          'Balances co-curricular leadership, career pathway interests, and academic strengths for CBC projects & CSL.',
        genderSummary: meta.genderSummary,
        bandSummary: meta.bandSummary,
      };
    });

  return {
    id: 'inquiry_teams',
    title: 'CBC Inquiry & CSL Project Teams',
    subtitle: 'Larger balanced teams mixing club leaders, career pathways & academic strengths.',
    layoutType: 'Project Teams',
    bestFor: 'Debates, Community Service Learning (CSL), Science fairs & presentations',
    cbcCompetencies: ['Creativity & Imagination', 'Digital Literacy', 'Citizenship'],
    metrics: scorePlanMetrics(groups),
    groups,
    teacherTips: [
      'Appoint one Resource Lead per team to track apparatus, charts, or portfolio artefacts.',
      'Score both the final group product and individual reflection to ensure equitable participation.',
      'Ideal for Friday co-curricular reflection and Career Guidance showcase sessions.',
    ],
  };
}

export function generateClassArrangementPlans(params: {
  grade: string;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  interventions: ReadonlyArray<InterventionRecord>;
  tuesdayReferrals: ReadonlyArray<TuesdayReferralRecord>;
  cocurricularParticipation: ReadonlyArray<CocurricularParticipationRecord>;
  careerPortfolios: ReadonlyArray<CareerPortfolioRecord>;
  seed?: number;
}): ClassArrangementBundle {
  const seed = params.seed ?? 42;
  const { profiles, completeness } = buildLearnerArrangementProfiles(params);

  const plans =
    profiles.length === 0
      ? []
      : [
          buildMixedClustersPlan(profiles, seed),
          buildSupportPodsPlan(profiles, seed + 17),
          buildPeerPairsPlan(profiles, seed + 31),
          buildInquiryTeamsPlan(profiles, seed + 53),
        ].sort((a, b) => b.metrics.overallBalanceScore - a.metrics.overallBalanceScore);

  return {
    grade: formatGradeLabel(params.grade) || params.grade,
    generatedAt: new Date().toISOString(),
    profiles,
    completeness,
    plans,
  };
}
