import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileText,
  FolderOpen,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { getStaffContactField } from '../../lib/addressBook';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { resolveSubjectTeacherForDoc } from '../../lib/subjectTeacher';
import {
  exportLessonPlanPdf,
  exportLessonPlanWord,
  exportSchemePdf,
} from '../../lib/teacherResourceExport';
import {
  wafulaApi,
  type LessonPlanPayload,
  type SavedTeacherResource,
  type SchemeOfWorkPayload,
  type SchemeRow,
} from '../../lib/wafulaApi';
import type { UserProfile } from '../../types/app';
import { GlassCard } from '../ui/GlassCard';

const GRADES = [
  'PP1',
  'PP2',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
];

const TERMS = ['Term 1', 'Term 2', 'Term 3'];

const EMPTY_ROW = (week: number, lessonNumber: number): SchemeRow => ({
  id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  week,
  lessonNumber,
  strand: '',
  subStrand: '',
  specificLearningOutcomes: '',
  learningExperiences: '',
  keyInquiryQuestions: '',
  coreCompetencies: '',
  values: '',
  pcis: '',
  learningResources: '',
  assessmentMethods: '',
  remarks: '',
});

const SCHEME_COLS: Array<{ key: keyof SchemeRow; label: string; width: string; numeric?: boolean }> = [
  { key: 'week', label: 'Week', width: 'w-14', numeric: true },
  { key: 'lessonNumber', label: 'Lesson', width: 'w-14', numeric: true },
  { key: 'strand', label: 'Strand', width: 'w-36' },
  { key: 'subStrand', label: 'Sub-strand', width: 'w-36' },
  { key: 'specificLearningOutcomes', label: 'Specific Learning Outcomes', width: 'w-56' },
  { key: 'learningExperiences', label: 'Learning Experiences', width: 'w-56' },
  { key: 'keyInquiryQuestions', label: 'Key Inquiry Questions', width: 'w-44' },
  { key: 'coreCompetencies', label: 'Core Competencies', width: 'w-40' },
  { key: 'values', label: 'Values', width: 'w-32' },
  { key: 'pcis', label: 'PCIs', width: 'w-36' },
  { key: 'learningResources', label: 'Learning Resources', width: 'w-40' },
  { key: 'assessmentMethods', label: 'Assessment Methods', width: 'w-40' },
  { key: 'remarks', label: 'Remarks', width: 'w-32' },
];

export function WafulaTeacherGenerators() {
  const { user, profile, activeSchool } = useAuth();
  const { showToast: toast } = useToast();
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const [subTab, setSubTab] = useState<'scheme' | 'lesson' | 'saved'>('scheme');

  // Teacher & school auto-population from subject assignment (never stamp admin as subject teacher)
  const schoolId = activeSchool?.id || profile?.school_id || '';
  const isAdminLike = useMemo(() => {
    const r = String(profile?.role ?? '').trim().toLowerCase();
    return (
      r === 'admin' ||
      r === 'head' ||
      r === 'headteacher' ||
      r === 'head_teacher' ||
      r === 'school_admin' ||
      r === 'super_admin'
    );
  }, [profile?.role]);
  const [schoolTeachers, setSchoolTeachers] = useState<UserProfile[]>([]);

  useEffect(() => {
    if (!schoolId) {
      setSchoolTeachers([]);
      return;
    }
    let active = true;
    fetchAllRows<UserProfile>((from, to) =>
      supabase
        .from('profiles')
        .select('id, school_id, name, username, role, assign, trole, cgrade, must_change, photo, learner_id, tsc')
        .eq('school_id', schoolId)
        .range(from, to)
    )
      .then((rows) => {
        if (!active) return;
        setSchoolTeachers(rows.filter((r) => r.role !== 'student'));
      })
      .catch(() => {
        if (active) setSchoolTeachers([]);
      });
    return () => {
      active = false;
    };
  }, [schoolId]);

  const defaultTeacher = isAdminLike ? '' : profile?.name || '';
  const defaultSchool = activeSchool?.name || '';

  // Scheme of Work state
  const [schemeTitle, setSchemeTitle] = useState('');
  const [schemeGrade, setSchemeGrade] = useState('Grade 7');
  const [schemeArea, setSchemeArea] = useState('Mathematics');
  const [schemeTerm, setSchemeTerm] = useState('Term 1');
  const [schemeWeeks, setSchemeWeeks] = useState(4);
  const [schemeLpw, setSchemeLpw] = useState(2);
  const [schemeDuration, setSchemeDuration] = useState(40);
  const [schemeStrand, setSchemeStrand] = useState('');
  const [schemeSubStrand, setSchemeSubStrand] = useState('');
  const [schemeOutcomes, setSchemeOutcomes] = useState('');
  const [schemeResources, setSchemeResources] = useState('');
  const [schemeAssessment, setSchemeAssessment] = useState('');
  const [schemeDraft, setSchemeDraft] = useState<SchemeOfWorkPayload | null>(null);
  const [schemeSavedId, setSchemeSavedId] = useState<string | null>(null);
  const [generatingScheme, setGeneratingScheme] = useState(false);
  const [regenRowId, setRegenRowId] = useState<string | null>(null);
  const [savingScheme, setSavingScheme] = useState(false);

  // Lesson Plan state
  const [lpTitle, setLpTitle] = useState('');
  const [lpTeacher, setLpTeacher] = useState(defaultTeacher);
  const [lpTeacherTsc, setLpTeacherTsc] = useState('');
  const [lpSchool, setLpSchool] = useState(defaultSchool);
  const [lpGrade, setLpGrade] = useState('Grade 7');
  const [lpArea, setLpArea] = useState('Integrated Science');
  const [lpStrand, setLpStrand] = useState('');
  const [lpSubStrand, setLpSubStrand] = useState('');
  const [lpDuration, setLpDuration] = useState(40);
  const [lpDate, setLpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lpApproach, setLpApproach] = useState('Inquiry-based learner-centred');
  const [lpOutcomesHint, setLpOutcomesHint] = useState('');
  const [lpResourcesHint, setLpResourcesHint] = useState('');
  const [lpPrevKnowledge, setLpPrevKnowledge] = useState('');
  const [lpDraft, setLpDraft] = useState<LessonPlanPayload | null>(null);
  const [lpSavedId, setLpSavedId] = useState<string | null>(null);
  const [generatingLp, setGeneratingLp] = useState(false);
  const [savingLp, setSavingLp] = useState(false);

  // Saved Resources library
  const [savedResources, setSavedResources] = useState<SavedTeacherResource[]>([]);
  const [savedFilterGrade, setSavedFilterGrade] = useState('');
  const [savedFilterArea, setSavedFilterArea] = useState('');
  const [loadingSaved, setLoadingSaved] = useState(false);

  const resolvedSchemeTeacher = useMemo(
    () =>
      resolveSubjectTeacherForDoc({
        grade: schemeGrade,
        subjectName: schemeArea,
        teachers: schoolTeachers,
        currentUser: profile,
      }),
    [schemeGrade, schemeArea, schoolTeachers, profile]
  );

  const resolvedLpTeacher = useMemo(
    () =>
      resolveSubjectTeacherForDoc({
        grade: lpGrade,
        subjectName: lpArea,
        teachers: schoolTeachers,
        currentUser: profile,
      }),
    [lpGrade, lpArea, schoolTeachers, profile]
  );

  const resolveTeacherTsc = useCallback(
    (teacherId?: string | null) => {
      const metaTsc =
        typeof (user?.user_metadata as Record<string, unknown> | undefined)?.tsc === 'string'
          ? String((user?.user_metadata as Record<string, unknown>).tsc).trim()
          : '';
      if (teacherId) {
        const matched = schoolTeachers.find((t) => String(t.id) === String(teacherId));
        if (matched?.tsc?.trim()) return matched.tsc.trim();
        const staffTsc = getStaffContactField(
          staffContactsDocs,
          'tscs',
          matched?.id ?? teacherId,
          matched?.username
        );
        if (staffTsc) return staffTsc;
        if (profile?.id === teacherId) {
          return String(profile?.tsc || metaTsc || '').trim();
        }
      }
      if (!isAdminLike) {
        const ownStaffTsc = getStaffContactField(
          staffContactsDocs,
          'tscs',
          profile?.id,
          profile?.username
        );
        return String(profile?.tsc || metaTsc || ownStaffTsc || '').trim();
      }
      return '';
    },
    [user?.user_metadata, schoolTeachers, staffContactsDocs, profile?.id, profile?.tsc, profile?.username, isAdminLike]
  );

  const schemeTeacherTsc = useMemo(
    () => resolveTeacherTsc(resolvedSchemeTeacher.id),
    [resolveTeacherTsc, resolvedSchemeTeacher.id]
  );

  const lpResolvedTsc = useMemo(
    () => resolveTeacherTsc(resolvedLpTeacher.id),
    [resolveTeacherTsc, resolvedLpTeacher.id]
  );

  useEffect(() => {
    if (resolvedLpTeacher.name) {
      setLpTeacher(resolvedLpTeacher.name);
    } else if (isAdminLike) {
      setLpTeacher('');
    } else if (defaultTeacher) {
      setLpTeacher((prev) => prev || defaultTeacher);
    }
  }, [resolvedLpTeacher.name, isAdminLike, defaultTeacher]);

  useEffect(() => {
    if (lpResolvedTsc) {
      setLpTeacherTsc(lpResolvedTsc);
    } else if (isAdminLike && !resolvedLpTeacher.id) {
      setLpTeacherTsc('');
    }
  }, [lpResolvedTsc, isAdminLike, resolvedLpTeacher.id]);

  useEffect(() => {
    if (defaultSchool && !lpSchool) setLpSchool(defaultSchool);
  }, [defaultSchool, lpSchool]);

  const loadSaved = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await wafulaApi.listTeacherResources({
        grade: savedFilterGrade || undefined,
        learningArea: savedFilterArea || undefined,
      });
      if (res.ok) setSavedResources(res.resources ?? []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load saved resources.', 'error');
    } finally {
      setLoadingSaved(false);
    }
  }, [savedFilterGrade, savedFilterArea, toast]);

  useEffect(() => {
    if (subTab === 'saved') void loadSaved();
  }, [subTab, loadSaved]);

  const handleGenerateScheme = async () => {
    if (!schemeGrade.trim() || !schemeArea.trim()) {
      toast('Enter Grade and Learning Area first.', 'error');
      return;
    }
    setGeneratingScheme(true);
    try {
      const res = await wafulaApi.generateScheme({
        gradeLevel: schemeGrade,
        learningArea: schemeArea,
        term: schemeTerm,
        weeks: schemeWeeks,
        lessonsPerWeek: schemeLpw,
        lessonDurationMinutes: schemeDuration,
        strand: schemeStrand,
        subStrand: schemeSubStrand,
        specificLearningOutcomes: schemeOutcomes,
        learningResources: schemeResources,
        assessmentApproaches: schemeAssessment,
        schoolName: defaultSchool || 'Mwalimu Hub School',
      });
      if (res.ok && res.scheme) {
        const subjectTeacherName = resolvedSchemeTeacher.name || (isAdminLike ? '' : defaultTeacher);
        setSchemeDraft({
          ...res.scheme,
          teacherName: subjectTeacherName || res.scheme.teacherName || '',
          teacherTsc: schemeTeacherTsc || '',
          schoolName: res.scheme.schoolName || defaultSchool,
        });
        setSchemeSavedId(null);
        setSchemeTitle(`${schemeGrade} ${schemeArea} — ${schemeTerm} Scheme of Work`);
        toast(`Scheme generated (${res.scheme.rows.length} rows). Review before saving.`, 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not generate scheme.', 'error');
    } finally {
      setGeneratingScheme(false);
    }
  };

  const updateSchemeCell = (rowId: string, key: keyof SchemeRow, val: string) => {
    setSchemeDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r) =>
          r.id === rowId
            ? {
                ...r,
                [key]: key === 'week' || key === 'lessonNumber' ? Math.max(1, Number(val) || 1) : val,
              }
            : r
        ),
      };
    });
  };

  const handleRegenRow = async (row: SchemeRow) => {
    if (!schemeDraft) return;
    setRegenRowId(row.id);
    try {
      const res = await wafulaApi.regenerateSchemeRow({
        gradeLevel: schemeDraft.gradeLevel,
        learningArea: schemeDraft.learningArea,
        week: row.week,
        lessonNumber: row.lessonNumber,
        strand: row.strand,
        subStrand: row.subStrand,
      });
      if (res.ok && res.row) {
        setSchemeDraft((prev) =>
          prev
            ? { ...prev, rows: prev.rows.map((r) => (r.id === row.id ? { ...res.row, id: row.id } : r)) }
            : prev
        );
        toast(`Regenerated Week ${row.week} Lesson ${row.lessonNumber}.`, 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not regenerate row.', 'error');
    } finally {
      setRegenRowId(null);
    }
  };

  const handleSaveScheme = async (status: 'draft' | 'completed') => {
    if (!schemeDraft) return;
    setSavingScheme(true);
    try {
      const title = schemeTitle.trim() || `${schemeDraft.gradeLevel} ${schemeDraft.learningArea} Scheme of Work`;
      if (schemeSavedId) {
        const res = await wafulaApi.updateTeacherResource(schemeSavedId, {
          title,
          gradeLevel: schemeDraft.gradeLevel,
          learningArea: schemeDraft.learningArea,
          term: schemeDraft.term,
          status,
          payload: schemeDraft,
        });
        if (res.ok) toast(`Scheme updated (${status}).`, 'success');
      } else {
        const res = await wafulaApi.saveTeacherResource({
          resourceType: 'scheme_of_work',
          title,
          gradeLevel: schemeDraft.gradeLevel,
          learningArea: schemeDraft.learningArea,
          term: schemeDraft.term,
          status,
          payload: schemeDraft,
        });
        if (res.ok && res.resource) {
          setSchemeSavedId(res.resource.id);
          toast(`Scheme saved (${status}).`, 'success');
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save scheme.', 'error');
    } finally {
      setSavingScheme(false);
    }
  };

  const handleGenerateLessonPlan = async () => {
    if (!lpGrade.trim() || !lpArea.trim()) {
      toast('Enter Grade and Learning Area first.', 'error');
      return;
    }
    setGeneratingLp(true);
    try {
      const effectiveLpTeacher = lpTeacher.trim() || resolvedLpTeacher.name || (isAdminLike ? '' : defaultTeacher);
      const res = await wafulaApi.generateLessonPlan({
        teacherName: effectiveLpTeacher,
        schoolName: lpSchool || defaultSchool,
        gradeLevel: lpGrade,
        learningArea: lpArea,
        strand: lpStrand,
        subStrand: lpSubStrand,
        durationMinutes: lpDuration,
        date: lpDate,
        teachingApproach: lpApproach,
        specificLearningOutcomes: lpOutcomesHint,
        availableResources: lpResourcesHint,
        previousKnowledge: lpPrevKnowledge,
      });
      if (res.ok && res.lessonPlan) {
        setLpDraft({
          ...res.lessonPlan,
          identification: {
            ...res.lessonPlan.identification,
            teacherName: effectiveLpTeacher || res.lessonPlan.identification.teacherName || '',
            teacherTsc: lpTeacherTsc.trim() || lpResolvedTsc || '',
          },
        });
        setLpSavedId(null);
        setLpTitle(`${lpGrade} ${lpArea} — ${res.lessonPlan.identification.subStrand || 'Lesson Plan'}`);
        toast('12-section lesson plan drafted. Review and edit before saving.', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not generate lesson plan.', 'error');
    } finally {
      setGeneratingLp(false);
    }
  };

  const handleSaveLessonPlan = async (status: 'draft' | 'completed') => {
    if (!lpDraft) return;
    setSavingLp(true);
    try {
      const title = lpTitle.trim() || `${lpDraft.identification.gradeLevel} ${lpDraft.identification.learningArea} Lesson Plan`;
      if (lpSavedId) {
        const res = await wafulaApi.updateTeacherResource(lpSavedId, {
          title,
          gradeLevel: lpDraft.identification.gradeLevel,
          learningArea: lpDraft.identification.learningArea,
          status,
          payload: lpDraft,
        });
        if (res.ok) toast(`Lesson plan updated (${status}).`, 'success');
      } else {
        const res = await wafulaApi.saveTeacherResource({
          resourceType: 'lesson_plan',
          title,
          gradeLevel: lpDraft.identification.gradeLevel,
          learningArea: lpDraft.identification.learningArea,
          status,
          payload: lpDraft,
        });
        if (res.ok && res.resource) {
          setLpSavedId(res.resource.id);
          toast(`Lesson plan saved (${status}).`, 'success');
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save lesson plan.', 'error');
    } finally {
      setSavingLp(false);
    }
  };

  const openSavedItem = (item: SavedTeacherResource, duplicate = false) => {
    if (item.resourceType === 'scheme_of_work') {
      setSchemeDraft(structuredClone(item.payload as SchemeOfWorkPayload));
      setSchemeTitle(duplicate ? `${item.title} (Copy)` : item.title);
      setSchemeSavedId(duplicate ? null : item.id);
      setSubTab('scheme');
    } else {
      setLpDraft(structuredClone(item.payload as LessonPlanPayload));
      setLpTitle(duplicate ? `${item.title} (Copy)` : item.title);
      setLpSavedId(duplicate ? null : item.id);
      setSubTab('lesson');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await wafulaApi.deleteTeacherResource(id);
      setSavedResources((prev) => prev.filter((r) => r.id !== id));
      toast('Saved resource removed.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete resource.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'scheme', label: 'Schemes of Work (13-Col)' },
            { id: 'lesson', label: 'Lesson Plan (12-Section)' },
            { id: 'saved', label: 'Saved Resources' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors ${
              subTab === t.id
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'bg-white border border-[var(--mh-line)] text-[var(--mh-navy)] hover:bg-sky-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SCHEMES OF WORK GENERATOR */}
      {subTab === 'scheme' && (
        <div className="space-y-4">
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  CBC Schemes of Work Generator
                </h3>
                <p className="text-xs font-medium text-[var(--mh-muted)]">
                  Generate an editable CBC scheme, regenerate any single row, save, and download the official A4 Landscape PDF.
                </p>
              </div>
              <button
                type="button"
                disabled={generatingScheme}
                onClick={() => void handleGenerateScheme()}
                className="btn-primary !min-h-[42px] !px-4 !text-xs inline-flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {generatingScheme ? 'Generating…' : 'Generate Scheme'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Grade</span>
                <select value={schemeGrade} onChange={(e) => setSchemeGrade(e.target.value)} className="w-full !min-h-[42px] !text-xs">
                  {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Learning Area</span>
                <input value={schemeArea} onChange={(e) => setSchemeArea(e.target.value)} placeholder="e.g. Mathematics" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Term</span>
                <select value={schemeTerm} onChange={(e) => setSchemeTerm(e.target.value)} className="w-full !min-h-[42px] !text-xs">
                  {TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                  <span>Weeks</span>
                  <input type="number" min={1} max={14} value={schemeWeeks} onChange={(e) => setSchemeWeeks(Number(e.target.value) || 4)} className="w-full !min-h-[42px] !text-xs !px-2" />
                </label>
                <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                  <span>Lsn/Wk</span>
                  <input type="number" min={1} max={8} value={schemeLpw} onChange={(e) => setSchemeLpw(Number(e.target.value) || 2)} className="w-full !min-h-[42px] !text-xs !px-2" />
                </label>
                <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                  <span>Min</span>
                  <input type="number" min={20} max={120} value={schemeDuration} onChange={(e) => setSchemeDuration(Number(e.target.value) || 40)} className="w-full !min-h-[42px] !text-xs !px-2" />
                </label>
              </div>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Strand (optional)</span>
                <input value={schemeStrand} onChange={(e) => setSchemeStrand(e.target.value)} placeholder="e.g. Numbers" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Sub-strand (optional)</span>
                <input value={schemeSubStrand} onChange={(e) => setSchemeSubStrand(e.target.value)} placeholder="e.g. Integers" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Available Resources</span>
                <input value={schemeResources} onChange={(e) => setSchemeResources(e.target.value)} placeholder="Textbooks, number line…" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Assessment Approaches</span>
                <input value={schemeAssessment} onChange={(e) => setSchemeAssessment(e.target.value)} placeholder="Observation, oral, written…" className="w-full !min-h-[42px] !text-xs" />
              </label>
            </div>
            <label className="block text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
              <span>Specific Learning Outcomes hint (optional)</span>
              <input value={schemeOutcomes} onChange={(e) => setSchemeOutcomes(e.target.value)} placeholder="Guide Wafula on key learner competencies…" className="w-full !min-h-[42px] !text-xs" />
            </label>
          </GlassCard>

          {schemeDraft && (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={schemeTitle}
                  onChange={(e) => setSchemeTitle(e.target.value)}
                  className="flex-1 min-w-0 sm:min-w-[220px] w-full sm:w-auto !min-h-[40px] !text-xs font-bold"
                  aria-label="Scheme title"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSchemeDraft((prev) =>
                        prev ? { ...prev, rows: [...prev.rows, EMPTY_ROW(Math.max(1, prev.weeks), prev.rows.length + 1)] } : prev
                      )
                    }
                    className="btn-tonal !min-h-[38px] !px-3 !text-[11px] inline-flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Row
                  </button>
                  <button
                    type="button"
                    disabled={savingScheme}
                    onClick={() => void handleSaveScheme('draft')}
                    className="btn-tonal !min-h-[38px] !px-3 !text-[11px] inline-flex items-center gap-1"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" /> Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={savingScheme}
                    onClick={() => void handleSaveScheme('completed')}
                    className="btn-primary !min-h-[38px] !px-3 !text-[11px] inline-flex items-center gap-1"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" /> Save Completed
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void exportSchemePdf(schemeTitle, schemeDraft, {
                        schoolLogoUrl: activeSchool?.logo ?? null,
                      })
                    }
                    className="rounded-xl border border-[var(--mh-line-strong)] bg-white px-3 py-1.5 text-[11px] font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download PDF
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-[var(--mh-line)] rounded-xl">
                <table className="min-w-[1600px] w-full text-[11px] border-collapse">
                  <thead className="bg-sky-50 text-[var(--mh-navy)]">
                    <tr>
                      {SCHEME_COLS.map((c) => (
                        <th key={c.key} className={`p-2 text-left font-extrabold border-b border-r border-[var(--mh-line)] ${c.width}`}>
                          {c.label}
                        </th>
                      ))}
                      <th className="p-2 text-center font-extrabold border-b border-[var(--mh-line)] w-20">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schemeDraft.rows.map((row) => (
                      <tr key={row.id} className="align-top border-b border-[var(--mh-line)] bg-white">
                        {SCHEME_COLS.map((col) => (
                          <td key={col.key} className="p-1 border-r border-[var(--mh-line)]">
                            {col.numeric ? (
                              <input
                                type="number"
                                min={1}
                                value={String(row[col.key])}
                                onChange={(e) => updateSchemeCell(row.id, col.key, e.target.value)}
                                className="w-full !min-h-[34px] !px-1.5 !text-[11px] !border-transparent hover:!border-[var(--mh-line)]"
                              />
                            ) : (
                              <textarea
                                rows={3}
                                value={String(row[col.key])}
                                onChange={(e) => updateSchemeCell(row.id, col.key, e.target.value)}
                                className="w-full !min-h-[56px] !p-1.5 !text-[11px] !border-transparent hover:!border-[var(--mh-line)] leading-snug"
                              />
                            )}
                          </td>
                        ))}
                        <td className="p-1.5 text-center space-y-1">
                          <button
                            type="button"
                            disabled={regenRowId === row.id}
                            onClick={() => void handleRegenRow(row)}
                            title="Regenerate this row"
                            className="h-8 w-8 min-h-0 rounded-lg bg-sky-50 text-[var(--mh-primary)] inline-flex items-center justify-center hover:bg-sky-100"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${regenRowId === row.id ? 'animate-spin' : ''}`} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSchemeDraft((prev) =>
                                prev ? { ...prev, rows: prev.rows.filter((r) => r.id !== row.id) } : prev
                              )
                            }
                            title="Remove row"
                            className="h-8 w-8 min-h-0 rounded-lg bg-rose-50 text-rose-600 inline-flex items-center justify-center hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] font-medium text-[var(--mh-muted)]">{schemeDraft.disclaimer}</p>
            </GlassCard>
          )}
        </div>
      )}

      {/* 12-SECTION LESSON PLAN GENERATOR */}
      {subTab === 'lesson' && (
        <div className="space-y-4">
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
                  CBC 12-Section Lesson Plan Generator
                </h3>
                <p className="text-xs font-medium text-[var(--mh-muted)]">
                  Auto-fills teacher and school details from your profile. Edit any section, save, print, or export PDF/Word.
                </p>
              </div>
              <button
                type="button"
                disabled={generatingLp}
                onClick={() => void handleGenerateLessonPlan()}
                className="btn-primary !min-h-[42px] !px-4 !text-xs inline-flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {generatingLp ? 'Drafting…' : 'Generate Lesson Plan'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Teacher</span>
                <input value={lpTeacher} onChange={(e) => setLpTeacher(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>TSC Number</span>
                <input value={lpTeacherTsc} onChange={(e) => setLpTeacherTsc(e.target.value)} placeholder="Auto-filled from profile" className="w-full !min-h-[42px] !text-xs num" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>School</span>
                <input value={lpSchool} onChange={(e) => setLpSchool(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Grade</span>
                <select value={lpGrade} onChange={(e) => setLpGrade(e.target.value)} className="w-full !min-h-[42px] !text-xs">
                  {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Learning Area</span>
                <input value={lpArea} onChange={(e) => setLpArea(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Strand</span>
                <input value={lpStrand} onChange={(e) => setLpStrand(e.target.value)} placeholder="e.g. Living Things" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Sub-strand</span>
                <input value={lpSubStrand} onChange={(e) => setLpSubStrand(e.target.value)} placeholder="e.g. Plant cells" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Duration (min)</span>
                <input type="number" min={20} max={120} value={lpDuration} onChange={(e) => setLpDuration(Number(e.target.value) || 40)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1">
                <span>Date</span>
                <input type="date" value={lpDate} onChange={(e) => setLpDate(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1 sm:col-span-2">
                <span>Teaching Approach</span>
                <input value={lpApproach} onChange={(e) => setLpApproach(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1 sm:col-span-2">
                <span>Available Resources</span>
                <input value={lpResourcesHint} onChange={(e) => setLpResourcesHint(e.target.value)} placeholder="Charts, textbook, realia…" className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1 sm:col-span-2">
                <span>Specific Learning Outcomes hint</span>
                <input value={lpOutcomesHint} onChange={(e) => setLpOutcomesHint(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
              <label className="text-[11px] font-bold text-[var(--mh-muted)] space-y-1 sm:col-span-2">
                <span>Previous Knowledge</span>
                <input value={lpPrevKnowledge} onChange={(e) => setLpPrevKnowledge(e.target.value)} className="w-full !min-h-[42px] !text-xs" />
              </label>
            </div>
          </GlassCard>

          {lpDraft && (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={lpTitle}
                  onChange={(e) => setLpTitle(e.target.value)}
                  className="flex-1 min-w-0 sm:min-w-[220px] w-full sm:w-auto !min-h-[40px] !text-xs font-bold"
                  aria-label="Lesson plan title"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={savingLp} onClick={() => void handleSaveLessonPlan('draft')} className="btn-tonal !min-h-[38px] !px-3 !text-[11px] inline-flex items-center gap-1">
                    <Save className="h-3.5 w-3.5" aria-hidden="true" /> Save Draft
                  </button>
                  <button type="button" disabled={savingLp} onClick={() => void handleSaveLessonPlan('completed')} className="btn-primary !min-h-[38px] !px-3 !text-[11px] inline-flex items-center gap-1">
                    <Save className="h-3.5 w-3.5" aria-hidden="true" /> Save Completed
                  </button>
                  <button type="button" onClick={() => window.print()} className="rounded-xl border border-[var(--mh-line-strong)] bg-white px-3 py-1.5 text-[11px] font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1 print:hidden">
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
                  </button>
                  <button type="button" onClick={() => exportLessonPlanPdf(lpTitle, lpDraft)} className="rounded-xl border border-[var(--mh-line-strong)] bg-white px-3 py-1.5 text-[11px] font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1 print:hidden">
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> PDF
                  </button>
                  <button type="button" onClick={() => exportLessonPlanWord(lpTitle, lpDraft)} className="rounded-xl border border-[var(--mh-line-strong)] bg-white px-3 py-1.5 text-[11px] font-extrabold text-[var(--mh-navy)] inline-flex items-center gap-1 print:hidden">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Word (.doc)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    ['learningOutcomes', '2. Specific Learning Outcomes'],
                    ['keyInquiryQuestion', '3. Key Inquiry Question'],
                    ['requiredResources', '4. Required Resources'],
                    ['previousKnowledge', '5. Previous Knowledge'],
                    ['introduction', '6. Introduction / Warm-Up'],
                    ['developmentActivities', '7. Lesson Development Activities'],
                    ['learnerParticipation', '8. Learner Participation'],
                    ['teacherActivities', '9. Teacher Activities'],
                    ['differentiation', '10. Differentiation & Support Strategies'],
                    ['assessment', '11. Assessment'],
                    ['conclusion', '12. Conclusion'],
                    ['reflectionFollowUp', 'Reflection & Follow-Up'],
                  ] as Array<[keyof Omit<LessonPlanPayload, 'identification' | 'disclaimer'>, string]>
                ).map(([field, label]) => (
                  <label key={field} className="block text-[11px] font-extrabold text-[var(--mh-navy)] space-y-1">
                    <span>{label}</span>
                    <textarea
                      rows={3}
                      value={lpDraft[field]}
                      onChange={(e) => setLpDraft((prev) => (prev ? { ...prev, [field]: e.target.value } : prev))}
                      className="w-full !text-xs font-medium leading-relaxed"
                    />
                  </label>
                ))}
              </div>
              <p className="text-[11px] font-medium text-[var(--mh-muted)]">{lpDraft.disclaimer}</p>
            </GlassCard>
          )}
        </div>
      )}

      {/* SAVED RESOURCES LIBRARY */}
      {subTab === 'saved' && (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Saved Schemes & Lesson Plans
            </h3>
            <div className="flex flex-wrap gap-2">
              <input
                value={savedFilterGrade}
                onChange={(e) => setSavedFilterGrade(e.target.value)}
                placeholder="Filter grade…"
                className="!min-h-[38px] !text-xs w-32"
              />
              <input
                value={savedFilterArea}
                onChange={(e) => setSavedFilterArea(e.target.value)}
                placeholder="Filter learning area…"
                className="!min-h-[38px] !text-xs w-40"
              />
            </div>
          </div>

          {loadingSaved ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)] py-6 text-center">Loading saved resources…</p>
          ) : savedResources.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)] py-6 text-center">
              No saved schemes or lesson plans yet. Generate one and click Save Draft or Save Completed.
            </p>
          ) : (
            <div className="space-y-2">
              {savedResources.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl border border-[var(--mh-line)] bg-white flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-[var(--mh-primary)]">
                      {item.resourceType === 'scheme_of_work' ? 'Scheme of Work' : 'Lesson Plan'} · {item.status}
                    </div>
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] truncate">{item.title}</p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                      {item.gradeLevel} · {item.learningArea} {item.term ? `· ${item.term}` : ''} · Updated{' '}
                      {new Date(item.updatedAt).toLocaleDateString('en-KE')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openSavedItem(item, false)}
                      className="btn-tonal !min-h-[36px] !px-3 !text-[11px] inline-flex items-center gap-1"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" /> Open
                    </button>
                    <button
                      type="button"
                      onClick={() => openSavedItem(item, true)}
                      className="rounded-xl border border-[var(--mh-line-strong)] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[var(--mh-navy)] inline-flex items-center gap-1"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSaved(item.id)}
                      className="h-9 w-9 min-h-0 rounded-xl bg-rose-50 text-rose-600 inline-flex items-center justify-center hover:bg-rose-100"
                      aria-label="Delete saved resource"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}
    </div>
  );
}
