import { supabase } from './supabase';
import type { ClassTeacherAssignmentRecord } from './teacherWorkspaceAccess';
import type {
  CocurricularActivityType,
  FridayRotationConfig,
  PlannerEventCategory,
  TuesdayCategory,
} from './workspaceConstants';

export interface WorkspaceTaskRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string | null;
  title: string;
  description: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'completed' | 'cancelled';
  due_date: string | null;
  source_type: string;
  source_ref_id: string | null;
  created_at: string;
}

export interface InterventionRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string;
  learner_name: string;
  subject_code: string;
  intervention_type: string;
  identified_issue: string;
  root_cause_notes: string;
  action_plan: string;
  responsible_teacher_name: string;
  baseline_score: number | null;
  target_score: number | null;
  post_score: number | null;
  reassessment_date: string | null;
  follow_up_date: string | null;
  status: 'draft' | 'active' | 'reassessment_scheduled' | 'evaluated' | 'closed';
  outcome_summary: string;
  created_at: string;
}

export interface TuesdayReferralRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string;
  learner_name: string;
  category: TuesdayCategory;
  reason: string;
  teacher_observation: string;
  learner_explanation: string;
  agreed_action: string;
  responsible_teacher_name: string;
  scheduled_session_date: string | null;
  completion_status: 'scheduled' | 'in_progress' | 'completed' | 'follow_up_needed' | 'rescheduled';
  follow_up_date: string | null;
  outcome: string;
  created_at: string;
}

export interface PlannerEventRecord {
  id: string;
  school_id: string;
  grade: string;
  term_label: string;
  category: PlannerEventCategory;
  title: string;
  description: string;
  start_date: string;
  end_date: string;
  location: string;
  status: 'planned' | 'confirmed' | 'rescheduled' | 'cancelled';
  created_at: string;
}

export interface CocurricularEventRecord {
  id: string;
  school_id: string;
  grade: string;
  activity_type: CocurricularActivityType;
  title: string;
  event_date: string;
  friday_rotation_week: number | null;
  venue: string;
  results_summary: string;
}

export interface CocurricularParticipationRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string;
  learner_name: string;
  activity_type: string;
  role_or_team: string;
  achievement: string;
  observation: string;
  recorded_at: string;
}

export interface CareerPortfolioRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string;
  learner_name: string;
  career_interests: string[];
  recommended_pathway: string;
  strengths_summary: string;
  training_opportunities: string;
  research_notes: string;
  presentation_status: 'planned' | 'researching' | 'presented' | 'reviewed';
  follow_up_date: string | null;
}

export interface GncSessionRecord {
  id: string;
  school_id: string;
  grade: string;
  session_date: string;
  topic: string;
  theme_category: string;
  facilitator_name: string;
  summary_non_confidential: string;
  attendance_count: number;
  follow_up_date: string | null;
}

export interface GncConfidentialRecord {
  id: string;
  school_id: string;
  grade: string;
  learner_id: string;
  learner_name: string;
  record_date: string;
  sensitivity_level: 'confidential' | 'safeguarding';
  counselling_note: string;
  referral_made_to: string;
  follow_up_date: string | null;
  recorded_by_name: string;
}

export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(String(e.message ?? ''))
  );
}

export interface WorkspaceLoadBundle {
  migrationPending: boolean;
  assignments: ClassTeacherAssignmentRecord[];
  tasks: WorkspaceTaskRecord[];
  interventions: InterventionRecord[];
  tuesdayReferrals: TuesdayReferralRecord[];
  plannerEvents: PlannerEventRecord[];
  cocurricularEvents: CocurricularEventRecord[];
  cocurricularParticipation: CocurricularParticipationRecord[];
  careerPortfolios: CareerPortfolioRecord[];
  gncSessions: GncSessionRecord[];
  fridayRotation: FridayRotationConfig | null;
}

export async function fetchWorkspaceBundle(schoolId: string): Promise<WorkspaceLoadBundle> {
  const empty: WorkspaceLoadBundle = {
    migrationPending: false,
    assignments: [],
    tasks: [],
    interventions: [],
    tuesdayReferrals: [],
    plannerEvents: [],
    cocurricularEvents: [],
    cocurricularParticipation: [],
    careerPortfolios: [],
    gncSessions: [],
    fridayRotation: null,
  };

  if (!schoolId) return empty;

  const [
    assignmentsRes,
    tasksRes,
    interventionsRes,
    tuesdayRes,
    plannerRes,
    cocurrEventsRes,
    cocurrPartRes,
    careerRes,
    gncSessionsRes,
    rotationRes,
  ] = await Promise.all([
    supabase.from('class_teacher_assignments').select('*').eq('school_id', schoolId).order('assigned_at', { ascending: false }),
    supabase.from('class_teacher_tasks').select('*').eq('school_id', schoolId).order('created_at', { ascending: false }),
    supabase.from('learner_interventions').select('*').eq('school_id', schoolId).order('created_at', { ascending: false }),
    supabase.from('tuesday_accountability_referrals').select('*').eq('school_id', schoolId).order('created_at', { ascending: false }),
    supabase.from('planner_events').select('*').eq('school_id', schoolId).order('start_date', { ascending: true }),
    supabase.from('cocurricular_events').select('*').eq('school_id', schoolId).order('event_date', { ascending: false }),
    supabase.from('cocurricular_participation').select('*').eq('school_id', schoolId).order('recorded_at', { ascending: false }),
    supabase.from('career_portfolios').select('*').eq('school_id', schoolId).order('updated_at', { ascending: false }),
    supabase.from('gnc_sessions').select('*').eq('school_id', schoolId).order('session_date', { ascending: false }),
    supabase.from('school_friday_rotation').select('*').eq('school_id', schoolId).maybeSingle(),
  ]);

  const anyMissingTable = [
    assignmentsRes.error,
    tasksRes.error,
    interventionsRes.error,
    tuesdayRes.error,
    plannerRes.error,
    cocurrEventsRes.error,
    cocurrPartRes.error,
    careerRes.error,
    gncSessionsRes.error,
    rotationRes.error,
  ].some(isMissingTableError);

  if (anyMissingTable) {
    return { ...empty, migrationPending: true };
  }

  const rotationRow = rotationRes.data as
    | {
        week_1_activity?: string;
        week_2_activity?: string;
        week_3_activity?: string;
        anchor_friday_date?: string | null;
        notes?: string;
      }
    | null;

  return {
    migrationPending: false,
    assignments: (assignmentsRes.data ?? []) as ClassTeacherAssignmentRecord[],
    tasks: (tasksRes.data ?? []) as WorkspaceTaskRecord[],
    interventions: (interventionsRes.data ?? []) as InterventionRecord[],
    tuesdayReferrals: (tuesdayRes.data ?? []) as TuesdayReferralRecord[],
    plannerEvents: (plannerRes.data ?? []) as PlannerEventRecord[],
    cocurricularEvents: (cocurrEventsRes.data ?? []) as CocurricularEventRecord[],
    cocurricularParticipation: (cocurrPartRes.data ?? []) as CocurricularParticipationRecord[],
    careerPortfolios: (careerRes.data ?? []) as CareerPortfolioRecord[],
    gncSessions: (gncSessionsRes.data ?? []) as GncSessionRecord[],
    fridayRotation: rotationRow
      ? {
          week1Activity: rotationRow.week_1_activity || 'English Spelling Bee',
          week2Activity: rotationRow.week_2_activity || 'English Debate',
          week3Activity: rotationRow.week_3_activity || 'Kiswahili Mjadala',
          anchorFridayDate: rotationRow.anchor_friday_date ?? null,
          notes: rotationRow.notes ?? '',
        }
      : null,
  };
}

export async function fetchConfidentialGncRecords(
  schoolId: string
): Promise<{ records: GncConfidentialRecord[]; migrationPending: boolean; denied: boolean }> {
  const { data, error } = await supabase
    .from('gnc_confidential_records')
    .select('*')
    .eq('school_id', schoolId)
    .order('record_date', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { records: [], migrationPending: true, denied: false };
    }
    if (error.code === '42501') {
      return { records: [], migrationPending: false, denied: true };
    }
    throw error;
  }

  return {
    records: (data ?? []) as GncConfidentialRecord[],
    migrationPending: false,
    denied: false,
  };
}

export async function syncClassTeacherAssignmentClient(params: {
  schoolId: string;
  teacherId: string;
  trole: 'class' | 'subject';
  cgrade: string | null;
  assignedBy?: string | null;
}): Promise<void> {
  const { schoolId, teacherId, trole, cgrade, assignedBy } = params;
  if (!schoolId || !teacherId) return;

  const normalized = (cgrade ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (trole === 'class' && cgrade && normalized) {
    await supabase
      .from('class_teacher_assignments')
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq('school_id', schoolId)
      .eq('teacher_id', teacherId)
      .eq('is_active', true)
      .neq('grade_norm', normalized);

    await supabase.from('class_teacher_assignments').insert({
      school_id: schoolId,
      teacher_id: teacherId,
      grade: cgrade.trim(),
      grade_norm: normalized,
      is_active: true,
      assigned_by: assignedBy ?? null,
      notes: 'Synced from staff role assignment',
    });
  } else {
    await supabase
      .from('class_teacher_assignments')
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq('school_id', schoolId)
      .eq('teacher_id', teacherId)
      .eq('is_active', true);
  }
}

export async function saveWorkspaceTask(payload: {
  school_id: string;
  grade: string;
  learner_id?: string | null;
  title: string;
  description?: string;
  category?: string;
  priority?: 'low' | 'medium' | 'high';
  due_date?: string | null;
  source_type?: string;
  source_ref_id?: string | null;
  created_by?: string | null;
}): Promise<WorkspaceTaskRecord> {
  const { data, error } = await supabase
    .from('class_teacher_tasks')
    .insert({
      ...payload,
      status: 'open',
      approved_by_teacher: true,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as WorkspaceTaskRecord;
}

export async function saveIntervention(payload: Omit<InterventionRecord, 'id' | 'created_at'> & { created_by?: string | null }): Promise<InterventionRecord> {
  const { data, error } = await supabase
    .from('learner_interventions')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as InterventionRecord;
}

export async function updateInterventionEvaluation(params: {
  id: string;
  post_score: number | null;
  status: InterventionRecord['status'];
  outcome_summary: string;
}): Promise<void> {
  const { error } = await supabase
    .from('learner_interventions')
    .update({
      post_score: params.post_score,
      status: params.status,
      outcome_summary: params.outcome_summary,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.id);
  if (error) throw error;
}

export async function saveTuesdayReferral(
  payload: Omit<TuesdayReferralRecord, 'id' | 'created_at'> & { created_by?: string | null }
): Promise<TuesdayReferralRecord> {
  const { data, error } = await supabase
    .from('tuesday_accountability_referrals')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as TuesdayReferralRecord;
}

export async function updateTuesdayStatus(params: {
  id: string;
  completion_status: TuesdayReferralRecord['completion_status'];
  outcome?: string;
  follow_up_date?: string | null;
}): Promise<void> {
  const { error } = await supabase
    .from('tuesday_accountability_referrals')
    .update({
      completion_status: params.completion_status,
      outcome: params.outcome ?? '',
      follow_up_date: params.follow_up_date ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.id);
  if (error) throw error;
}

export async function savePlannerEvent(
  payload: Omit<PlannerEventRecord, 'id' | 'created_at'> & { created_by?: string | null }
): Promise<PlannerEventRecord> {
  const { data, error } = await supabase
    .from('planner_events')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as PlannerEventRecord;
}

export async function saveFridayRotation(
  schoolId: string,
  config: FridayRotationConfig,
  updatedBy?: string | null
): Promise<void> {
  const { error } = await supabase.from('school_friday_rotation').upsert({
    school_id: schoolId,
    week_1_activity: config.week1Activity,
    week_2_activity: config.week2Activity,
    week_3_activity: config.week3Activity,
    anchor_friday_date: config.anchorFridayDate || null,
    notes: config.notes,
    updated_by: updatedBy ?? null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function saveCocurricularEvent(
  payload: Omit<CocurricularEventRecord, 'id'> & { created_by?: string | null }
): Promise<CocurricularEventRecord> {
  const { data, error } = await supabase
    .from('cocurricular_events')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as CocurricularEventRecord;
}

export async function saveCocurricularParticipation(
  payload: Omit<CocurricularParticipationRecord, 'id' | 'recorded_at'>
): Promise<CocurricularParticipationRecord> {
  const { data, error } = await supabase
    .from('cocurricular_participation')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as CocurricularParticipationRecord;
}

export async function saveCareerPortfolio(
  payload: Omit<CareerPortfolioRecord, 'id'> & { updated_by?: string | null }
): Promise<CareerPortfolioRecord> {
  const { data, error } = await supabase
    .from('career_portfolios')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as CareerPortfolioRecord;
}

export async function saveGncSession(
  payload: Omit<GncSessionRecord, 'id'> & { created_by?: string | null }
): Promise<GncSessionRecord> {
  const { data, error } = await supabase
    .from('gnc_sessions')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as GncSessionRecord;
}

export async function saveConfidentialGncRecord(
  payload: Omit<GncConfidentialRecord, 'id'> & { recorded_by: string }
): Promise<GncConfidentialRecord> {
  const { data, error } = await supabase
    .from('gnc_confidential_records')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw error;
  return data as GncConfidentialRecord;
}
