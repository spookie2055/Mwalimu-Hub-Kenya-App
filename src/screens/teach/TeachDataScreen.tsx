import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Database,
  Download,
  FileJson,
  FileText,
  FlaskConical,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  ConfirmSheet,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { UPPER_PRIMARY_SUBJECTS } from '../../lib/cbc';
import { getCollFromPath } from '../../lib/docs';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { getDocIdFromPath, getLearnerIdFromPath, isHeadTeacher, isLearnerArchived } from '../../lib/teachHelpers';
import type { UserProfile } from '../../types/app';

const TRACKED_COLLECTIONS = [
  { coll: 'learners', label: 'Learners' },
  { coll: 'exams', label: 'Exams' },
  { coll: 'marks', label: 'Mark sheets' },
  { coll: 'assignments', label: 'Assignments' },
  { coll: 'schemes', label: 'Schemes of work' },
  { coll: 'notices', label: 'Notices' },
  { coll: 'library', label: 'Teachers Lab' },
  { coll: 'school', label: 'School settings' },
  { coll: 'timetable', label: 'Timetable' },
  { coll: 'documents', label: 'Documents' },
  { coll: 'chat', label: 'Messages / chat' },
] as const;

interface ServerCountRow {
  key: string;
  label: string;
  localCount: number | null;
  serverCount: number;
}

interface BackupDocItem {
  path: string;
  coll: string;
  body: Record<string, unknown>;
}

interface ParsedBackupPreview {
  fileName: string;
  exportedAt: string | null;
  sourceSchoolName: string | null;
  docs: BackupDocItem[];
  countsByColl: Array<{ coll: string; count: number }>;
}

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function normalizeBackupDocs(raw: unknown): {
  exportedAt: string | null;
  sourceSchoolName: string | null;
  docs: BackupDocItem[];
} {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file must contain a JSON object.');
  }

  const obj = raw as Record<string, unknown>;
  const exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : null;
  const schoolObj =
    obj.school && typeof obj.school === 'object' ? (obj.school as Record<string, unknown>) : null;
  const sourceSchoolName =
    schoolObj && typeof schoolObj.name === 'string' ? schoolObj.name : null;

  const byPath = new Map<string, BackupDocItem>();

  const ingestArray = (arr: unknown, fallbackColl?: string) => {
    if (!Array.isArray(arr)) return;
    for (const entry of arr) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const rawPath = typeof rec.path === 'string' ? rec.path.trim().replace(/^\/+/, '') : '';
      if (!rawPath) continue;
      const coll =
        typeof rec.coll === 'string' && rec.coll.trim()
          ? rec.coll.trim()
          : fallbackColl || getCollFromPath(rawPath);
      if (!coll) continue;
      const body =
        rec.body && typeof rec.body === 'object' && !Array.isArray(rec.body)
          ? (rec.body as Record<string, unknown>)
          : {};
      byPath.set(rawPath, { path: rawPath, coll, body });
    }
  };

  if (Array.isArray(obj.docs)) {
    ingestArray(obj.docs);
  }

  // Also support legacy collection-keyed backup JSON snapshots
  const legacyKeys: Array<[string, string]> = [
    ['schoolSettings', 'school'],
    ['learners', 'learners'],
    ['exams', 'exams'],
    ['marks', 'marks'],
    ['assignments', 'assignments'],
    ['schemes', 'schemes'],
    ['notices', 'notices'],
    ['library', 'library'],
    ['timetable', 'timetable'],
    ['documents', 'documents'],
    ['chat', 'chat'],
  ];
  for (const [key, coll] of legacyKeys) {
    if (Array.isArray(obj[key])) {
      ingestArray(obj[key], coll);
    }
  }

  const docs = Array.from(byPath.values());
  if (docs.length === 0) {
    throw new Error('No valid school documents were found in this backup file.');
  }

  return { exportedAt, sourceSchoolName, docs };
}

const SAMPLE_LEARNERS: Array<{ id: string; name: string; adm: string; gender: string }> = [
  { id: 'sample_g4_1', name: 'Amina Wanjiku', adm: 'SMP-401', gender: 'Female' },
  { id: 'sample_g4_2', name: 'Brian Kiprop', adm: 'SMP-402', gender: 'Male' },
  { id: 'sample_g4_3', name: 'Faith Mutheu', adm: 'SMP-403', gender: 'Female' },
  { id: 'sample_g4_4', name: 'Daniel Ochieng', adm: 'SMP-404', gender: 'Male' },
  { id: 'sample_g4_5', name: 'Grace Chebet', adm: 'SMP-405', gender: 'Female' },
  { id: 'sample_g4_6', name: 'Hassan Abdalla', adm: 'SMP-406', gender: 'Male' },
  { id: 'sample_g4_7', name: 'Mercy Nyambura', adm: 'SMP-407', gender: 'Female' },
  { id: 'sample_g4_8', name: 'Kelvin Kamau', adm: 'SMP-408', gender: 'Male' },
];

const SAMPLE_SCORES: Array<Record<string, number>> = [
  { ENG: 84, MAT: 78, KIS: 81, CRE: 88, AGR: 76, SST: 79, CAR: 85, SCT: 82 },
  { ENG: 68, MAT: 74, KIS: 66, CRE: 71, AGR: 69, SST: 64, CAR: 72, SCT: 70 },
  { ENG: 91, MAT: 89, KIS: 87, CRE: 93, AGR: 85, SST: 88, CAR: 90, SCT: 92 },
  { ENG: 55, MAT: 61, KIS: 58, CRE: 63, AGR: 59, SST: 54, CAR: 60, SCT: 57 },
  { ENG: 76, MAT: 71, KIS: 79, CRE: 80, AGR: 74, SST: 75, CAR: 78, SCT: 73 },
  { ENG: 46, MAT: 52, KIS: 49, CRE: 54, AGR: 50, SST: 44, CAR: 51, SCT: 48 },
  { ENG: 79, MAT: 82, KIS: 77, CRE: 84, AGR: 80, SST: 76, CAR: 81, SCT: 83 },
  { ENG: 63, MAT: 59, KIS: 65, CRE: 68, AGR: 62, SST: 60, CAR: 64, SCT: 61 },
];

export function TeachDataScreen() {
  const { profile, activeSchoolId, activeSchool } = useAuth();
  const { showError, showSuccess } = useToast();
  const headTeacher = isHeadTeacher(profile);

  const { docs: learnerDocs, loading: loadingLearners, error: learnersError, refetch: refetchLearners } = useDocs('learners');
  const { docs: examDocs, loading: loadingExams, error: examsError, refetch: refetchExams } = useDocs('exams');
  const { docs: markDocs, loading: loadingMarks, error: marksError, refetch: refetchMarks } = useDocs('marks');
  const { docs: assignmentDocs, refetch: refetchAssignments } = useDocs('assignments');
  const { docs: schemeDocs, refetch: refetchSchemes } = useDocs('schemes');
  const { docs: noticeDocs, refetch: refetchNotices } = useDocs('notices');
  const { docs: libraryDocs, refetch: refetchLibrary } = useDocs('library');
  const { docs: schoolDocs, refetch: refetchSchool } = useDocs('school');

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [teachersError, setTeachersError] = useState<string | null>(null);
  const [loadingTeachers, setLoadingTeachers] = useState(true);
  const [selectedExamId, setSelectedExamId] = useState('');

  // Server check state
  const [checkingServer, setCheckingServer] = useState(false);
  const [serverCounts, setServerCounts] = useState<ServerCountRow[] | null>(null);
  const [serverTotalDocs, setServerTotalDocs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  // Backup / Restore state
  const [backingUpJson, setBackingUpJson] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restorePreview, setRestorePreview] = useState<ParsedBackupPreview | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{ done: number; total: number } | null>(null);

  // Sample class state
  const [sampleConfirmOpen, setSampleConfirmOpen] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  // Clear all data double confirm state
  const [clearStep, setClearStep] = useState<0 | 1 | 2>(0);
  const [keepSettings, setKeepSettings] = useState(true);
  const [clearPhrase, setClearPhrase] = useState('');
  const [clearingAll, setClearingAll] = useState(false);
  const [clearProgress, setClearProgress] = useState<{ done: number; total: number } | null>(null);

  const loadTeachers = useCallback(async () => {
    if (!headTeacher || !activeSchoolId) {
      setTeachers([]);
      setLoadingTeachers(false);
      return;
    }
    setLoadingTeachers(true);
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('role', 'teacher')
          .range(from, to)
      );
      setTeachers(rows);
      setTeachersError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setTeachersError(formatServerError(err));
    } finally {
      setLoadingTeachers(false);
    }
  }, [headTeacher, activeSchoolId]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  useEffect(() => {
    if (!selectedExamId && examDocs.length > 0) {
      const first = examDocs[0];
      setSelectedExamId(String(first.body?.id ?? getDocIdFromPath(first.path)));
    }
  }, [examDocs, selectedExamId]);

  const activeLearners = useMemo(
    () => learnerDocs.filter((d) => !isLearnerArchived(d.body)),
    [learnerDocs]
  );

  const refetchAllWorkspace = useCallback(async () => {
    await Promise.all([
      refetchLearners(),
      refetchExams(),
      refetchMarks(),
      refetchAssignments(),
      refetchSchemes(),
      refetchNotices(),
      refetchLibrary(),
      refetchSchool(),
      loadTeachers(),
    ]);
  }, [
    refetchLearners,
    refetchExams,
    refetchMarks,
    refetchAssignments,
    refetchSchemes,
    refetchNotices,
    refetchLibrary,
    refetchSchool,
    loadTeachers,
  ]);

  const localCountsMap = useMemo<Record<string, number | null>>(
    () => ({
      learners: learnerDocs.length,
      exams: examDocs.length,
      marks: markDocs.length,
      assignments: assignmentDocs.length,
      schemes: schemeDocs.length,
      notices: noticeDocs.length,
      library: libraryDocs.length,
      school: schoolDocs.length,
      timetable: null,
      documents: null,
      chat: null,
    }),
    [
      learnerDocs.length,
      examDocs.length,
      markDocs.length,
      assignmentDocs.length,
      schemeDocs.length,
      noticeDocs.length,
      libraryDocs.length,
      schoolDocs.length,
    ]
  );

  const runServerCheck = useCallback(async () => {
    if (!activeSchoolId) return;
    setCheckingServer(true);
    setCheckError(null);

    try {
      const collResults = await Promise.all(
        TRACKED_COLLECTIONS.map(async (item) => {
          const { count, error } = await supabase
            .from('docs')
            .select('path', { count: 'exact', head: true })
            .eq('school', activeSchoolId)
            .eq('coll', item.coll);
          if (error) throw error;
          return {
            key: item.coll,
            label: item.label,
            localCount: localCountsMap[item.coll] ?? null,
            serverCount: count ?? 0,
          };
        })
      );

      const [totalDocsRes, teachersRes, studentsRes] = await Promise.all([
        supabase
          .from('docs')
          .select('path', { count: 'exact', head: true })
          .eq('school', activeSchoolId),
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', activeSchoolId)
          .eq('role', 'teacher'),
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', activeSchoolId)
          .eq('role', 'student'),
      ]);

      if (totalDocsRes.error) throw totalDocsRes.error;
      if (teachersRes.error) throw teachersRes.error;
      if (studentsRes.error) throw studentsRes.error;

      setServerTotalDocs(totalDocsRes.count ?? 0);
      setServerCounts([
        ...collResults,
        {
          key: 'profile_teachers',
          label: 'Teacher accounts',
          localCount: teachers.length,
          serverCount: teachersRes.count ?? 0,
        },
        {
          key: 'profile_students',
          label: 'Learner login accounts',
          localCount: null,
          serverCount: studentsRes.count ?? 0,
        },
      ]);
      setLastCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      showSuccess('Server count check complete.');
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      const msg = formatServerError(err);
      setCheckError(msg);
      showError(err);
    } finally {
      setCheckingServer(false);
    }
  }, [activeSchoolId, localCountsMap, teachers.length, showError, showSuccess]);

  if (!headTeacher) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Head teacher access only"
        description="School data exports are available only to the school administrator."
      />
    );
  }

  const schoolSlug = (activeSchool?.name || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const exportLearnersCsv = () => {
    const header = ['id', 'name', 'adm', 'grade', 'guardian', 'phone', 'archived'];
    const lines = [header.join(',')];
    for (const doc of learnerDocs) {
      const b = doc.body ?? {};
      lines.push(
        [
          getLearnerIdFromPath(doc.path, b),
          b.name ?? '',
          b.adm ?? '',
          b.grade ?? '',
          b.guardian ?? '',
          b.phone ?? '',
          isLearnerArchived(b) ? 'true' : 'false',
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
    downloadBlob(`${schoolSlug}-learners.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showSuccess('Learners CSV exported.');
  };

  const exportTeachersCsv = () => {
    const header = ['id', 'username', 'name', 'tsc', 'trole', 'cgrade', 'assign'];
    const lines = [header.join(',')];
    for (const t of teachers) {
      lines.push(
        [
          t.id,
          t.username,
          t.name,
          t.tsc ?? '',
          t.trole ?? '',
          t.cgrade ?? '',
          t.assign ? JSON.stringify(t.assign) : '',
        ]
          .map(escapeCsv)
          .join(',')
      );
    }
    downloadBlob(`${schoolSlug}-teachers.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showSuccess('Teachers CSV exported.');
  };

  const exportExamMarksCsv = () => {
    if (!selectedExamId) {
      showError('Select an exam first.');
      return;
    }
    const prefix = `marks/${selectedExamId}__`;
    const matchingMarks = markDocs.filter((d) => d.path.startsWith(prefix));
    const subjectKeys = new Set<string>();
    for (const m of matchingMarks) {
      const v = m.body?.v;
      if (v && typeof v === 'object') {
        Object.keys(v as Record<string, unknown>).forEach((k) => subjectKeys.add(k));
      }
    }
    const subjects = Array.from(subjectKeys).sort();
    const learnerById = new Map(
      learnerDocs.map((d) => [getLearnerIdFromPath(d.path, d.body), d.body ?? {}])
    );

    const header = ['learner_id', 'name', 'adm', 'grade', ...subjects];
    const lines = [header.join(',')];

    for (const m of matchingMarks) {
      const lId = String(m.body?.l ?? m.path.slice(prefix.length));
      const lBody = learnerById.get(lId) ?? {};
      const v = (m.body?.v as Record<string, unknown>) ?? {};
      lines.push(
        [
          lId,
          lBody.name ?? '',
          lBody.adm ?? '',
          lBody.grade ?? '',
          ...subjects.map((s) => v[s] ?? ''),
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    downloadBlob(`${schoolSlug}-marks-${selectedExamId}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showSuccess('Exam marks CSV exported.');
  };

  const exportFullJson = async () => {
    if (!activeSchoolId) return;
    setBackingUpJson(true);
    try {
      const allDocs = await fetchAllRows<{
        path: string;
        coll: string;
        body: Record<string, unknown>;
        updated_at: string | null;
      }>((from, to) =>
        supabase
          .from('docs')
          .select('path, coll, body, updated_at')
          .eq('school', activeSchoolId)
          .order('path', { ascending: true })
          .range(from, to)
      );

      const snapshot = {
        version: 2,
        exportedAt: new Date().toISOString(),
        school: activeSchool ?? { id: activeSchoolId },
        totalDocs: allDocs.length,
        docs: allDocs.map((d) => ({
          path: d.path,
          coll: d.coll,
          body: d.body ?? {},
          updated_at: d.updated_at ?? null,
        })),
        teachers,
      };

      downloadBlob(
        `${schoolSlug}-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(snapshot, null, 2),
        'application/json'
      );
      showSuccess(`JSON backup downloaded (${allDocs.length} documents).`);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      showError(err);
    } finally {
      setBackingUpJson(false);
    }
  };

  const handleSelectBackupFile = async (file: File | null) => {
    setRestoreError(null);
    setRestorePreview(null);
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const normalized = normalizeBackupDocs(parsed);

      const countMap = new Map<string, number>();
      for (const doc of normalized.docs) {
        countMap.set(doc.coll, (countMap.get(doc.coll) ?? 0) + 1);
      }
      const countsByColl = Array.from(countMap.entries())
        .map(([coll, count]) => ({ coll, count }))
        .sort((a, b) => b.count - a.count);

      setRestorePreview({
        fileName: file.name,
        exportedAt: normalized.exportedAt,
        sourceSchoolName: normalized.sourceSchoolName,
        docs: normalized.docs,
        countsByColl,
      });
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Could not parse backup JSON file.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!activeSchoolId || !restorePreview) return;
    setRestoring(true);
    setRestoreError(null);
    const total = restorePreview.docs.length;
    setRestoreProgress({ done: 0, total });

    try {
      const BATCH_SIZE = 50;
      for (let i = 0; i < total; i += BATCH_SIZE) {
        const batch = restorePreview.docs.slice(i, i + BATCH_SIZE).map((d) => ({
          school: activeSchoolId,
          path: d.path,
          coll: d.coll,
          body: d.body,
        }));
        const { error } = await supabase
          .from('docs')
          .upsert(batch, { onConflict: 'school,path' });
        if (error) throw error;
        setRestoreProgress({ done: Math.min(total, i + batch.length), total });
      }

      await refetchAllWorkspace();
      setRestorePreview(null);
      if (restoreInputRef.current) {
        restoreInputRef.current.value = '';
      }
      showSuccess(`Restored ${total} documents into ${activeSchool?.name ?? 'the active school'}.`);
      void runServerCheck();
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      const msg = formatServerError(err);
      setRestoreError(msg);
      showError(err);
    } finally {
      setRestoring(false);
      setRestoreProgress(null);
    }
  };

  const handleLoadSampleClass = async () => {
    if (!activeSchoolId) return;
    setLoadingSample(true);
    try {
      const nowIso = new Date().toISOString();
      const examId = 'sample_g4_exam';

      const rows: Array<{
        school: string;
        path: string;
        coll: string;
        body: Record<string, unknown>;
      }> = [
        {
          school: activeSchoolId,
          path: `exams/${examId}`,
          coll: 'exams',
          body: {
            id: examId,
            title: 'Sample Mid-Term Exam (Grade 4)',
            name: 'Sample Mid-Term Exam (Grade 4)',
            term: 'Term 1',
            year: new Date().getFullYear(),
            closed: false,
            sample: true,
            createdAt: nowIso,
          },
        },
      ];

      SAMPLE_LEARNERS.forEach((learner, idx) => {
        rows.push({
          school: activeSchoolId,
          path: `learners/${learner.id}`,
          coll: 'learners',
          body: {
            id: learner.id,
            name: learner.name,
            adm: learner.adm,
            grade: 'Grade 4',
            gender: learner.gender,
            arch: false,
            sample: true,
            createdAt: nowIso,
          },
        });

        const scores = SAMPLE_SCORES[idx] ?? SAMPLE_SCORES[0];
        const v: Record<string, number> = {};
        for (const subj of UPPER_PRIMARY_SUBJECTS) {
          v[subj] = scores[subj] ?? 65;
        }

        rows.push({
          school: activeSchoolId,
          path: `marks/${examId}__${learner.id}`,
          coll: 'marks',
          body: {
            e: examId,
            l: learner.id,
            g: 'Grade 4',
            v,
            sample: true,
            updatedAt: nowIso,
          },
        });
      });

      const { error } = await supabase
        .from('docs')
        .upsert(rows, { onConflict: 'school,path' });
      if (error) throw error;

      setSampleConfirmOpen(false);
      await refetchAllWorkspace();
      showSuccess('Sample Grade 4 class, exam, and mark sheets loaded.');
      void runServerCheck();
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      showError(err);
    } finally {
      setLoadingSample(false);
    }
  };

  const handleClearAllData = async () => {
    if (!activeSchoolId || clearPhrase.trim().toUpperCase() !== 'CLEAR ALL') return;
    setClearingAll(true);
    try {
      const allDocs = await fetchAllRows<{ path: string }>((from, to) =>
        supabase
          .from('docs')
          .select('path')
          .eq('school', activeSchoolId)
          .range(from, to)
      );

      const targetPaths = allDocs
        .map((d) => d.path)
        .filter((p) => !(keepSettings && p === 'school/settings'));

      if (targetPaths.length === 0) {
        setClearStep(0);
        setClearPhrase('');
        showSuccess('No documents matched for deletion.');
        return;
      }

      setClearProgress({ done: 0, total: targetPaths.length });
      const BATCH_SIZE = 100;
      for (let i = 0; i < targetPaths.length; i += BATCH_SIZE) {
        const batch = targetPaths.slice(i, i + BATCH_SIZE);
        const { error } = await supabase
          .from('docs')
          .delete()
          .eq('school', activeSchoolId)
          .in('path', batch);
        if (error) throw error;
        setClearProgress({
          done: Math.min(targetPaths.length, i + batch.length),
          total: targetPaths.length,
        });
      }

      setClearStep(0);
      setClearPhrase('');
      await refetchAllWorkspace();
      showSuccess(`Deleted ${targetPaths.length} documents for ${activeSchool?.name ?? 'the school'}.`);
      void runServerCheck();
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      showError(err);
    } finally {
      setClearingAll(false);
      setClearProgress(null);
    }
  };

  const loading = loadingLearners || loadingExams || loadingMarks || loadingTeachers;
  const anyError = learnersError ?? examsError ?? marksError ?? teachersError;
  const hasMismatches = Boolean(
    serverCounts?.some((row) => row.localCount !== null && row.localCount !== row.serverCount)
  );

  return (
    <M3PullToRefresh onRefresh={refetchAllWorkspace}>
      <div className="space-y-5 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <SaveButton
            saving={checkingServer}
            idleLabel="Check now"
            savingLabel="Checking server..."
            onClick={() => void runServerCheck()}
            icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          />

          <button
            type="button"
            onClick={() => void refetchAllWorkspace()}
            className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Refresh workspace</span>
          </button>
        </div>

        {anyError && (
          <QueryErrorBanner
            error={anyError}
            title="Could not load some school records"
            onRetry={() => void refetchAllWorkspace()}
          />
        )}

        {checkError && (
          <QueryErrorBanner
            error={checkError}
            title="Server count check failed"
            onRetry={() => void runServerCheck()}
          />
        )}

        {loading ? (
          <Skeleton variant="statTile" count={4} />
        ) : (
          <>
            {/* Live Loaded Summary Cards */}
            <StatGrid>
              <StatTile icon={Users} label="Active learners" value={activeLearners.length} />
              <StatTile icon={UserCheck} label="Teachers" value={teachers.length} />
              <StatTile icon={FileText} label="Exams" value={examDocs.length} />
              <StatTile icon={CheckSquare} label="Mark sheets" value={markDocs.length} />
              <StatTile icon={BookOpen} label="Assignments" value={assignmentDocs.length} />
              <StatTile icon={BookMarked} label="Schemes of work" value={schemeDocs.length} />
              <StatTile icon={Megaphone} label="Notices" value={noticeDocs.length} />
              <StatTile icon={FlaskConical} label="Teachers Lab" value={libraryDocs.length} />
            </StatGrid>

            {/* Server Count Check Comparison */}
            {serverCounts && (
              <GlassCard as="section" padding="md" className="sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3
                      className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                      style={{ fontFamily: 'var(--font-head)' }}
                    >
                      Live server count comparison
                    </h3>
                    <p className="text-xs text-[var(--mh-muted)] num">
                      Last checked at {lastCheckedAt} · {serverTotalDocs ?? 0} total documents on server
                    </p>
                  </div>

                  <Pill tone={hasMismatches ? 'ae' : 'ee'}>
                    {hasMismatches ? 'Difference detected' : 'All synced counts match'}
                  </Pill>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--mh-line)] text-[var(--mh-muted)]">
                        <th className="py-2 pr-3 font-bold">Collection</th>
                        <th className="py-2 px-3 font-bold text-right">Loaded</th>
                        <th className="py-2 px-3 font-bold text-right">Server</th>
                        <th className="py-2 pl-3 font-bold text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--mh-line)]">
                      {serverCounts.map((row) => {
                        const matches =
                          row.localCount === null || row.localCount === row.serverCount;
                        return (
                          <tr key={row.key}>
                            <td className="py-2.5 pr-3 font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {row.label}
                            </td>
                            <td className="py-2.5 px-3 text-right num font-semibold text-[var(--mh-muted)]">
                              {row.localCount === null ? '—' : row.localCount}
                            </td>
                            <td className="py-2.5 px-3 text-right num font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {row.serverCount}
                            </td>
                            <td className="py-2.5 pl-3 text-right">
                              {row.localCount === null ? (
                                <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                                  Server only
                                </span>
                              ) : matches ? (
                                <Pill tone="ee">Matched</Pill>
                              ) : (
                                <Pill tone="ae" className="num">
                                  Diff ({row.serverCount - row.localCount > 0 ? '+' : ''}
                                  {row.serverCount - row.localCount})
                                </Pill>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            )}

            {/* Export CSV & Full JSON Backup */}
            <GlassCard as="section" padding="md" className="sm:p-5 space-y-4">
              <div>
                <h3
                  className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  style={{ fontFamily: 'var(--font-head)' }}
                >
                  Export &amp; backup
                </h3>
                <p className="text-xs text-[var(--mh-muted)]">
                  Download spreadsheet CSV files or a complete JSON backup of all school documents
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={exportLearnersCsv}
                  className="min-w-0 min-h-[56px] px-4 py-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 text-left flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Learners register (CSV)
                    </p>
                    <p className="text-xs text-[var(--mh-muted)] num">
                      {learnerDocs.length} rows including archived
                    </p>
                  </div>
                  <Download className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={exportTeachersCsv}
                  className="min-w-0 min-h-[56px] px-4 py-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 text-left flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Teaching staff (CSV)
                    </p>
                    <p className="text-xs text-[var(--mh-muted)] num">
                      {teachers.length} teacher profiles
                    </p>
                  </div>
                  <Download className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                </button>

                <div className="sm:col-span-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Exam marks (CSV)
                    </p>
                    <select
                      aria-label="Select exam to export"
                      value={selectedExamId}
                      onChange={(e) => setSelectedExamId(e.target.value)}
                      className="w-full sm:max-w-xs !text-xs sm:!text-sm"
                    >
                      {examDocs.length === 0 ? (
                        <option value="">No exams available</option>
                      ) : (
                        examDocs.map((ex) => {
                          const id = String(ex.body?.id ?? getDocIdFromPath(ex.path));
                          return (
                            <option key={ex.path} value={id}>
                              {String(ex.body?.title ?? ex.body?.name ?? id)}
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={!selectedExamId}
                    onClick={exportExamMarksCsv}
                    className="btn-tonal !min-h-[48px] !px-4 disabled:opacity-50 !text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download CSV</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--mh-muted)]">
                  Includes every collection stored on Supabase for {activeSchool?.name ?? 'this school'}.
                </p>
                <SaveButton
                  saving={backingUpJson}
                  idleLabel="Download backup as JSON"
                  savingLabel="Preparing JSON..."
                  onClick={() => void exportFullJson()}
                  icon={<Database className="h-4 w-4 shrink-0" aria-hidden="true" />}
                />
              </div>
            </GlassCard>

            {/* Restore from JSON Backup */}
            <GlassCard as="section" padding="md" className="sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3
                    className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                    style={{ fontFamily: 'var(--font-head)' }}
                  >
                    Restore from JSON backup
                  </h3>
                  <p className="text-xs text-[var(--mh-muted)]">
                    Preview collections in a backup file before confirming restoration into {activeSchool?.name ?? 'this school'}
                  </p>
                </div>

                <label className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>Choose JSON file</span>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => void handleSelectBackupFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
              </div>

              {restoreError && (
                <div
                  role="alert"
                  className="rounded-[16px] border border-[rgba(168,42,34,.28)] bg-[var(--mh-be-bg)] p-3 text-xs sm:text-sm font-semibold text-[var(--mh-be)]"
                >
                  {restoreError}
                </div>
              )}

              {restorePreview && (
                <div className="rounded-[18px] border border-[rgba(0,41,183,.22)] bg-[var(--mh-me-bg)]/55 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      <FileJson className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                      <span>{restorePreview.fileName}</span>
                    </div>
                    <Pill tone="me" className="num">
                      {restorePreview.docs.length} documents ready
                    </Pill>
                  </div>

                  <div className="text-xs text-[var(--mh-muted)] space-y-0.5">
                    {restorePreview.sourceSchoolName && (
                      <p>Source school: {restorePreview.sourceSchoolName}</p>
                    )}
                    {restorePreview.exportedAt && (
                      <p>Exported: {new Date(restorePreview.exportedAt).toLocaleString()}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {restorePreview.countsByColl.map((item) => (
                      <span
                        key={item.coll}
                        className="px-2.5 py-1 rounded-[12px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] text-xs font-bold text-[var(--mh-text)] num"
                      >
                        {item.coll}: {item.count}
                      </span>
                    ))}
                  </div>

                  <p className="text-xs text-[var(--mh-muted)]">
                    Existing documents with matching paths will be overwritten with the backup contents. Teacher login accounts are not altered by document restore.
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <SaveButton
                      saving={restoring}
                      idleLabel={`Confirm restore (${restorePreview.docs.length} docs)`}
                      savingLabel={
                        restoreProgress
                          ? `Restoring ${restoreProgress.done}/${restoreProgress.total}...`
                          : 'Restoring...'
                      }
                      onClick={() => void handleConfirmRestore()}
                    />

                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => {
                        setRestorePreview(null);
                        setRestoreError(null);
                        if (restoreInputRef.current) restoreInputRef.current.value = '';
                      }}
                      className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </GlassCard>

            {/* Sample Class Loader */}
            <GlassCard as="section" padding="md" className="sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3
                    className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                    style={{ fontFamily: 'var(--font-head)' }}
                  >
                    Sample class
                  </h3>
                  <p className="text-xs text-[var(--mh-muted)]">
                    Load 8 sample Grade 4 learners (SMP-401 to SMP-408), 1 sample exam, and CBC marks to test reports and rankings
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSampleConfirmOpen(true)}
                  className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2"
                >
                  <Sparkles className="h-4 w-4 text-[var(--mh-gold)]" aria-hidden="true" />
                  <span>Load sample class</span>
                </button>
              </div>
            </GlassCard>

            {/* Danger Zone: Clear All Data (Double Confirm Sheet) */}
            <GlassCard
              as="section"
              padding="md"
              className="sm:p-5 space-y-4 !border-[rgba(168,42,34,.30)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-[var(--mh-be)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <h3
                      className="text-base font-extrabold"
                      style={{ fontFamily: 'var(--font-head)' }}
                    >
                      Clear all school data
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--mh-muted)]">
                    Permanently remove school documents (learners, exams, marks, schemes, notices, and assignments) for {activeSchool?.name ?? 'this school'}.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setClearStep(1);
                    setClearPhrase('');
                    if (serverTotalDocs === null) {
                      void runServerCheck();
                    }
                  }}
                  className="min-h-[48px] px-4 rounded-[14px] border border-[rgba(168,42,34,.32)] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs sm:text-sm font-bold inline-flex items-center gap-2"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Clear all data</span>
                </button>
              </div>
            </GlassCard>
          </>
        )}

        <ConfirmSheet
          open={sampleConfirmOpen}
          onClose={() => {
            if (!loadingSample) setSampleConfirmOpen(false);
          }}
          onConfirm={() => void handleLoadSampleClass()}
          title="Load sample Grade 4 class?"
          description="This adds 8 Grade 4 sample learners, 1 exam, and 8 mark sheets without removing existing school records."
          confirmLabel="Confirm sample class"
          busy={loadingSample}
        />

        <Sheet
          open={clearStep > 0}
          onClose={() => {
            if (!clearingAll) {
              setClearStep(0);
              setClearPhrase('');
            }
          }}
          title={
            clearStep === 1
              ? `Step 1 of 2: Review before clearing${
                  serverTotalDocs !== null ? ` (${serverTotalDocs} docs)` : ''
                }`
              : 'Step 2 of 2: Final confirmation'
          }
        >
          {clearStep === 1 ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm font-semibold text-[var(--mh-be)]">
                Deleted learners, exams, marks, and notices cannot be recovered unless you download a JSON backup first.
              </p>

              <label className="min-h-[48px] flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[var(--mh-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepSettings}
                  onChange={(e) => setKeepSettings(e.target.checked)}
                  className="h-5 w-5 rounded accent-[#0029b7]"
                />
                <span>Keep school details, badge, and term calendar (school/settings)</span>
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={backingUpJson}
                  onClick={() => void exportFullJson()}
                  className="btn-tonal !min-h-[48px] !px-4 !text-xs inline-flex items-center gap-1.5"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download JSON backup first</span>
                </button>

                <button
                  type="button"
                  onClick={() => setClearStep(2)}
                  className="min-h-[48px] px-4 rounded-[14px] bg-[#a82a22] text-white text-xs font-bold"
                >
                  Continue to final confirm
                </button>

                <button
                  type="button"
                  onClick={() => setClearStep(0)}
                  className="btn-tonal !min-h-[48px] !px-4 !text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm font-bold text-[var(--mh-be)]">
                Type <span className="num font-extrabold">CLEAR ALL</span> to permanently delete school data
              </p>

              <input
                type="text"
                value={clearPhrase}
                onChange={(e) => setClearPhrase(e.target.value)}
                placeholder="Type CLEAR ALL"
                aria-label="Confirmation phrase"
                className="w-full !text-sm !border-[var(--mh-be)]"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => {
                    setClearStep(0);
                    setClearPhrase('');
                  }}
                  className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm"
                >
                  Cancel
                </button>
                <SaveButton
                  variant="danger"
                  saving={clearingAll}
                  disabled={clearPhrase.trim().toUpperCase() !== 'CLEAR ALL'}
                  idleLabel="Permanently delete all data"
                  savingLabel={
                    clearProgress
                      ? `Deleting ${clearProgress.done}/${clearProgress.total}...`
                      : 'Deleting...'
                  }
                  onClick={() => void handleClearAllData()}
                />
              </div>
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
