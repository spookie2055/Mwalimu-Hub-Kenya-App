import './teachPrint.css';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Copy,
  IdCard,
  KeyRound,
  Layers,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  Fab,
  GlassCard,
  ListRow,
  ListStack,
  Pill,
  SaveButton,
  SectionHeader,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import {
  LearnerFormModal,
  buildLearnerFormValues,
  type LearnerFormValues,
} from '../../components/teach/LearnerFormModal';
import { getDefaultAccountPassword } from '../../lib/defaultPassword';
import {
  LearnerIdCard,
  LearnerIdCardsPrintSheet,
  type LearnerIdCardItem,
} from '../../components/teach/LearnerIdCardPrint';
import { useSchoolBrandSettings } from '../../components/teach/SchoolPrintShell';
import { LearnerProfileView } from '../../components/teach/LearnerProfileView';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { parseGradeNumber } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import { triggerPdfDownload } from '../../lib/download';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { getSafeBadgeUrl } from '../../lib/resultsHelpers';
import { notifySessionExpired } from '../../lib/sessionEvents';
import {
  canViewLearnerIdCards,
  getStaffRolesMap,
  parseIdCardAccessPolicy,
  resolveStaffCategoryAndLabel,
  type IdCardAccessPolicy,
} from '../../lib/staffRoles';
import { SUPABASE_ANON_KEY, SUPABASE_URL, fetchAllRows, resilientSupabaseFetch, supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getLearnerIdFromPath,
  gradesMatch,
  isClassTeacherForGrade,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord, UserProfile } from '../../types/app';

const LEVEL_GROUPS: ReadonlyArray<{
  id: string;
  title: string;
  subtitle: string;
  grades: readonly string[];
}> = [
  {
    id: 'lower',
    title: 'Lower Primary (1–3)',
    subtitle: 'Foundational Years',
    grades: ['Grade 1', 'Grade 2', 'Grade 3'],
  },
  {
    id: 'upper',
    title: 'Upper Primary (4–6)',
    subtitle: 'Middle School Foundation',
    grades: ['Grade 4', 'Grade 5', 'Grade 6'],
  },
  {
    id: 'jss',
    title: 'Junior Secondary (7–9)',
    subtitle: 'Junior School Pathways',
    grades: ['Grade 7', 'Grade 8', 'Grade 9'],
  },
];

interface GradeBucket {
  grade: string;
  activeCount: number;
  archivedCount: number;
}

interface OneTimeCredentials {
  title: string;
  username: string;
  password: string;
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function deriveSchoolAbbr(schoolName: string): string {
  const words = schoolName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return 'SCH';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 5)
    .toUpperCase();
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function callApiFunction<T = Record<string, unknown>>(
  payload: Record<string, unknown>
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    notifySessionExpired();
    throw new Error('Your session has expired. Please sign in again.');
  }

  const response = await resilientSupabaseFetch(`${SUPABASE_URL}/functions/v1/api`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // Empty body
  }

  if (response.status === 401) {
    notifySessionExpired();
    throw new Error('Your session has expired. Please sign in again.');
  }

  if (!response.ok || body.error) {
    const rawMsg = body.error || body.message || 'Request failed.';
    if (isSessionExpiredError(rawMsg)) {
      notifySessionExpired();
    }
    throw new Error(formatServerError(rawMsg));
  }

  return body as T;
}

export function TeachLearnersScreen() {
  const { profile, activeSchoolId, activeSchool } = useAuth();
  const { showError, showSuccess } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const { docs: examDocs, refetch: refetchExams } = useDocs('exams');
  const { docs: markDocs, refetch: refetchMarks } = useDocs('marks');
  const { docs: schoolDocs, refetch: refetchSchool } = useDocs('school');
  const { docs: sigDocs } = useDocs('signatories');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');

  const brand = useSchoolBrandSettings(schoolDocs);
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const [studentProfiles, setStudentProfiles] = useState<UserProfile[]>([]);
  const [studentProfilesError, setStudentProfilesError] = useState<string | null>(null);

  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [profileLearnerPath, setProfileLearnerPath] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [formValues, setFormValues] = useState<LearnerFormValues | null>(null);
  const [formGeneratedAdm, setFormGeneratedAdm] = useState<string | undefined>(undefined);
  const [actionTargetDoc, setActionTargetDoc] = useState<DocRecord<Record<string, unknown>> | null>(
    null
  );
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<DocRecord<Record<string, unknown>> | null>(
    null
  );
  const [busyPath, setBusyPath] = useState<string | null>(null);

  // Create student login modal
  const [createLoginDoc, setCreateLoginDoc] = useState<DocRecord<Record<string, unknown>> | null>(
    null
  );
  const [createLoginAbbr, setCreateLoginAbbr] = useState('');
  const [createLoginPassword, setCreateLoginPassword] = useState('');
  const [creatingLogin, setCreatingLogin] = useState(false);

  // Reset student password modal
  const [resetTarget, setResetTarget] = useState<{
    learnerName: string;
    adm: string;
    studentProfile: UserProfile;
  } | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);

  // One-click reset student to default password confirm sheet
  const [defaultResetTarget, setDefaultResetTarget] = useState<{
    learnerName: string;
    adm: string;
    studentProfile: UserProfile;
  } | null>(null);
  const [defaultResettingPwd, setDefaultResettingPwd] = useState(false);

  // One-time secret modal
  const [oneTimeSecret, setOneTimeSecret] = useState<OneTimeCredentials | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Learner ID Cards generator & Head Teacher viewer permissions
  const [idCardsOpen, setIdCardsOpen] = useState(false);
  const [idCardsSelectedIds, setIdCardsSelectedIds] = useState<string[]>([]);
  const [idAccessOpen, setIdAccessOpen] = useState(false);
  const [idAccessPolicyDraft, setIdAccessPolicyDraft] = useState<IdCardAccessPolicy>({
    allowDos: false,
    allowClassTeachers: false,
    allowedUserIds: [],
  });
  const [staffProfiles, setStaffProfiles] = useState<UserProfile[]>([]);
  const [loadingStaffProfiles, setLoadingStaffProfiles] = useState(false);
  const [savingIdAccess, setSavingIdAccess] = useState(false);

  const headTeacher = isHeadTeacher(profile);
  const canViewIdCards = useMemo(
    () => canViewLearnerIdCards(profile, settingsDoc?.body),
    [profile, settingsDoc]
  );
  const staffRolesMap = useMemo(
    () => getStaffRolesMap(staffContactsDocs),
    [staffContactsDocs]
  );
  const headTeacherSigUrl = useMemo(() => {
    const match = sigDocs.find((d) =>
      String(d.body?.roleLabel ?? '')
        .toLowerCase()
        .includes('head teacher')
    );
    return typeof match?.body?.dataUrl === 'string' ? match.body.dataUrl : null;
  }, [sigDocs]);
  const isClassTeacherOnly =
    !headTeacher &&
    profile?.role === 'teacher' &&
    profile?.trole === 'class' &&
    Boolean(profile?.cgrade);
  const ownClassGrade =
    isClassTeacherOnly && profile?.cgrade ? formatGradeLabel(String(profile.cgrade)) : '';

  // Load student profiles for activeSchoolId so we know existing student logins
  const loadStudentProfiles = useCallback(async () => {
    if (!activeSchoolId) {
      setStudentProfiles([]);
      setStudentProfilesError(null);
      return;
    }
    setStudentProfilesError(null);
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('role', 'student')
          .range(from, to)
      );
      setStudentProfiles(rows);
    } catch (err) {
      setStudentProfilesError(formatServerError(err));
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void loadStudentProfiles();
  }, [loadStudentProfiles]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([
      refetchLearners(),
      refetchExams(),
      refetchMarks(),
      loadStudentProfiles(),
    ]);
  }, [refetchLearners, refetchExams, refetchMarks, loadStudentProfiles]);

  const studentProfileByLearnerId = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const sp of studentProfiles) {
      if (sp.learner_id) {
        map.set(String(sp.learner_id), sp);
      }
    }
    return map;
  }, [studentProfiles]);

  // Default abbreviation & [8] admission number options from school/settings
  const { defaultSchoolAbbr, admOpts, nextGeneratedAdm, nextSeqCandidate } = useMemo(() => {
    const settingsDoc =
      schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0];
    const sb = settingsDoc?.body ?? {};
    const schoolObj =
      sb.school && typeof sb.school === 'object'
        ? (sb.school as Record<string, unknown>)
        : {};
    const explicit = String(
      schoolObj.abbreviation ?? schoolObj.abbr ?? sb.abbreviation ?? ''
    ).trim();
    const schoolName = String(schoolObj.name ?? sb.name ?? activeSchool?.name ?? '');
    const abbr = explicit || deriveSchoolAbbr(schoolName);

    const rawAdm =
      sb.admissionOpts && typeof sb.admissionOpts === 'object'
        ? (sb.admissionOpts as Record<string, unknown>)
        : {};
    const prefix = String(rawAdm.prefix ?? 'ADM').trim().toUpperCase() || 'ADM';
    const year = String(rawAdm.year ?? new Date().getFullYear()).trim() || String(new Date().getFullYear());
    let seq = Math.max(1, Math.round(Number(rawAdm.nextSeq ?? 1) || 1));
    const allowOverride = Boolean(headTeacher && rawAdm.allowOverride === true);

    const existingAdms = new Set(
      learnerDocs.map((d) => String(d.body?.adm ?? '').trim().toLowerCase()).filter(Boolean)
    );
    // Find sequential candidate not already taken
    let candidate = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
    let guard = 0;
    while (existingAdms.has(candidate.toLowerCase()) && guard < 500) {
      seq += 1;
      candidate = `${prefix}/${year}/${String(seq).padStart(4, '0')}`;
      guard += 1;
    }

    return {
      defaultSchoolAbbr: abbr,
      admOpts: { prefix, year, nextSeq: seq, allowOverride },
      nextGeneratedAdm: candidate,
      nextSeqCandidate: seq,
    };
  }, [schoolDocs, activeSchool, learnerDocs, headTeacher]);

  // Sync URL ?grade= param if provided; Class Teachers stay locked to their own class
  useEffect(() => {
    if (isClassTeacherOnly && ownClassGrade) {
      setSelectedGrade(ownClassGrade);
      return;
    }
    const paramGrade = searchParams.get('grade');
    if (paramGrade) {
      setSelectedGrade(formatGradeLabel(paramGrade));
      setProfileLearnerPath(null);
    }
  }, [searchParams, isClassTeacherOnly, ownClassGrade]);

  // Build counts for Grades 1-9 plus any custom grades found in data
  const { bucketsMap, extraGrades } = useMemo(() => {
    const map = new Map<string, GradeBucket>();
    const ensureBucket = (rawGrade: string) => {
      const label = formatGradeLabel(rawGrade);
      const norm = normalizeGradeKey(label);
      if (!norm) return null;
      if (!map.has(norm)) {
        map.set(norm, { grade: label, activeCount: 0, archivedCount: 0 });
      }
      return map.get(norm)!;
    };

    for (const group of LEVEL_GROUPS) {
      for (const g of group.grades) {
        ensureBucket(g);
      }
    }

    if (profile?.cgrade) {
      ensureBucket(String(profile.cgrade));
    }
    for (const entry of getAssignEntries(profile)) {
      ensureBucket(entry.grade);
    }

    for (const doc of learnerDocs) {
      const raw = doc.body?.grade ? String(doc.body.grade) : '';
      const bucket = ensureBucket(raw);
      if (!bucket) continue;
      if (isLearnerArchived(doc.body)) {
        bucket.archivedCount += 1;
      } else {
        bucket.activeCount += 1;
      }
    }

    const extras = sortGrades(
      Array.from(map.values())
        .filter((b) => {
          const num = parseGradeNumber(b.grade);
          return num === null || num < 1 || num > 9;
        })
        .map((b) => b.grade)
    );

    return { bucketsMap: map, extraGrades: extras };
  }, [learnerDocs, profile]);

  const totalActiveLearners = useMemo(() => {
    let count = 0;
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body)) count += 1;
    }
    return count;
  }, [learnerDocs]);

  const selectedBucket = useMemo(() => {
    if (!selectedGrade) return null;
    return bucketsMap.get(normalizeGradeKey(selectedGrade)) ?? null;
  }, [bucketsMap, selectedGrade]);

  const canAddOrEditGrade = useCallback(
    (grade: string) => headTeacher || isClassTeacherForGrade(profile, grade),
    [headTeacher, profile]
  );

  const visibleLearners = useMemo(() => {
    if (!selectedGrade) return [];
    const q = searchQuery.trim().toLowerCase();
    return learnerDocs
      .filter((doc) => {
        const body = doc.body ?? {};
        if (!gradesMatch(body.grade ? String(body.grade) : '', selectedGrade)) {
          return false;
        }
        const archived = isLearnerArchived(body);
        if (archived && !showArchived) return false;
        if (!archived && showArchived && headTeacher) return false;
        if (!q) return true;
        const name = String(body.name ?? '').toLowerCase();
        const adm = String(body.adm ?? '').toLowerCase();
        return name.includes(q) || adm.includes(q);
      })
      .sort((a, b) =>
        String(a.body?.name ?? '').localeCompare(String(b.body?.name ?? ''))
      );
  }, [learnerDocs, selectedGrade, showArchived, headTeacher, searchQuery]);

  const selectedLearnerDoc = useMemo(
    () =>
      profileLearnerPath
        ? learnerDocs.find((d) => d.path === profileLearnerPath) ?? null
        : null,
    [learnerDocs, profileLearnerPath]
  );

  const openGradeView = (grade: string) => {
    setSelectedGrade(grade);
    setShowArchived(false);
    setSearchQuery('');
    setConfirmDeleteDoc(null);
    setActionTargetDoc(null);
    setProfileLearnerPath(null);
  };

  const backToAllGrades = () => {
    if (isClassTeacherOnly) return;
    setSelectedGrade('');
    setProfileLearnerPath(null);
    setSearchQuery('');
    setShowArchived(false);
    setConfirmDeleteDoc(null);
    setActionTargetDoc(null);
    if (searchParams.has('grade')) {
      const next = new URLSearchParams(searchParams);
      next.delete('grade');
      setSearchParams(next, { replace: true });
    }
  };

  const openAddLearnerModal = (defaultGrade?: string) => {
    const grade =
      defaultGrade ||
      selectedGrade ||
      (profile?.cgrade ? formatGradeLabel(profile.cgrade) : 'Grade 1');
    if (!canAddOrEditGrade(grade)) {
      showError('You do not have permission to add learners to this grade.');
      return;
    }
    // [8] Auto-generate sequential admission number for new learner
    const initial = buildLearnerFormValues(null, grade);
    initial.adm = nextGeneratedAdm;
    setFormGeneratedAdm(nextGeneratedAdm);
    setFormValues(initial);
  };

  const openEditLearnerModal = (doc: DocRecord<Record<string, unknown>>) => {
    const grade = formatGradeLabel(doc.body?.grade ?? selectedGrade);
    if (!canAddOrEditGrade(grade)) {
      showError('You do not have permission to edit learners in this grade.');
      return;
    }
    setActionTargetDoc(null);
    setFormGeneratedAdm(undefined);
    setFormValues(buildLearnerFormValues(doc, grade));
  };

  const handleToggleArchive = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!headTeacher) return;
    setActionTargetDoc(null);
    setBusyPath(doc.path);
    try {
      const nextArchived = !isLearnerArchived(doc.body);
      await saveDoc(doc.path, { arch: nextArchived, archived: nextArchived });
      showSuccess(nextArchived ? 'Learner archived.' : 'Learner restored.');
      await refetchLearners();
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteDoc || !headTeacher || !activeSchoolId) return;
    const learnerId = getLearnerIdFromPath(confirmDeleteDoc.path, confirmDeleteDoc.body);
    setBusyPath(confirmDeleteDoc.path);
    try {
      // Collect every marks doc whose body.l equals this learner id
      const allMarks = await fetchAllRows<DocRecord<Record<string, unknown>>>((from, to) =>
        supabase
          .from('docs')
          .select('school, path, coll, body')
          .eq('school', activeSchoolId)
          .eq('coll', 'marks')
          .range(from, to)
      );

      const marksPathsToDelete = allMarks
        .filter((m) => String(m.body?.l ?? '') === learnerId)
        .map((m) => m.path);

      const allPathsToDelete = Array.from(
        new Set([confirmDeleteDoc.path, ...marksPathsToDelete])
      );

      // Delete in batches of 100
      for (let i = 0; i < allPathsToDelete.length; i += 100) {
        const batch = allPathsToDelete.slice(i, i + 100);
        const { error } = await supabase
          .from('docs')
          .delete()
          .eq('school', activeSchoolId)
          .in('path', batch);
        if (error) throw error;
      }

      showSuccess(
        marksPathsToDelete.length > 0
          ? `Learner and ${marksPathsToDelete.length} marks record${
              marksPathsToDelete.length === 1 ? '' : 's'
            } deleted.`
          : 'Learner deleted.'
      );
      if (profileLearnerPath === confirmDeleteDoc.path) {
        setProfileLearnerPath(null);
      }
      setConfirmDeleteDoc(null);
      await Promise.all([refetchLearners(), refetchMarks()]);
    } catch (err) {
      showError(err);
    } finally {
      setBusyPath(null);
    }
  };

  const openCreateLoginModal = (doc: DocRecord<Record<string, unknown>>) => {
    setActionTargetDoc(null);
    const learnerId = getLearnerIdFromPath(doc.path, doc.body);
    const existing = studentProfileByLearnerId.get(learnerId);
    if (existing) {
      showError(`This learner already has login @${existing.username}. Use Reset password instead.`);
      return;
    }
    setCreateLoginDoc(doc);
    setCreateLoginAbbr(defaultSchoolAbbr);
    setCreateLoginPassword(generateTempPassword());
  };

  const handleCreateStudentLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!createLoginDoc || !activeSchoolId) return;

    const body = createLoginDoc.body ?? {};
    const learnerId = getLearnerIdFromPath(createLoginDoc.path, body);
    const learnerName = String(body.name ?? '').trim();
    const adm = String(body.adm ?? '').trim();
    const abbr = createLoginAbbr.trim().toUpperCase();

    if (!adm) {
      showError('This learner needs an admission number before creating a login.');
      return;
    }
    if (!abbr) {
      showError('Enter a school abbreviation.');
      return;
    }
    if (createLoginPassword.length < 6) {
      showError('Password must be at least 6 characters.');
      return;
    }

    setCreatingLogin(true);
    try {
      const res = await callApiFunction<{
        username?: string;
        password?: string;
        user?: { username?: string };
      }>({
        action: 'create_student',
        name: learnerName,
        learner_id: learnerId,
        adm,
        abbr,
        password: createLoginPassword,
        school_id: activeSchoolId,
      });

      const createdUsername =
        res.username ?? res.user?.username ?? `${abbr.toLowerCase()}-${adm.toLowerCase()}`;
      const createdPassword = res.password ?? createLoginPassword;

      setCreateLoginDoc(null);
      setCopiedSecret(false);
      setOneTimeSecret({
        title: `Student login created for ${learnerName}`,
        username: createdUsername,
        password: createdPassword,
      });
      showSuccess('Student login created.');
      await loadStudentProfiles();
    } catch (err) {
      showError(err);
    } finally {
      setCreatingLogin(false);
    }
  };

  const openResetPasswordModal = (doc: DocRecord<Record<string, unknown>>) => {
    setActionTargetDoc(null);
    const body = doc.body ?? {};
    const learnerId = getLearnerIdFromPath(doc.path, body);
    const studentProfile = studentProfileByLearnerId.get(learnerId);
    if (!studentProfile) {
      showError('This learner does not have a login yet. Choose Create login first.');
      return;
    }
    setResetTarget({
      learnerName: String(body.name ?? 'Learner'),
      adm: String(body.adm ?? ''),
      studentProfile,
    });
    setResetPwd(generateTempPassword());
  };

  const openDefaultResetStudent = (doc: DocRecord<Record<string, unknown>>) => {
    setActionTargetDoc(null);
    const body = doc.body ?? {};
    const learnerId = getLearnerIdFromPath(doc.path, body);
    const studentProfile = studentProfileByLearnerId.get(learnerId);
    if (!studentProfile) {
      showError('This learner does not have a login yet. Choose Create login first.');
      return;
    }
    setDefaultResetTarget({
      learnerName: String(body.name ?? 'Learner'),
      adm: String(body.adm ?? ''),
      studentProfile,
    });
  };

  const handleConfirmDefaultResetStudent = async () => {
    if (!defaultResetTarget) return;
    const defaultPwd = getDefaultAccountPassword({
      role: 'student',
      adm: defaultResetTarget.adm,
      username: defaultResetTarget.studentProfile.username,
    });
    setDefaultResettingPwd(true);
    try {
      await callApiFunction({
        action: 'reset_password',
        id: defaultResetTarget.studentProfile.id,
        password: defaultPwd,
      });
      setCopiedSecret(false);
      setOneTimeSecret({
        title: `Default password set for ${defaultResetTarget.learnerName}`,
        username: defaultResetTarget.studentProfile.username,
        password: defaultPwd,
      });
      setDefaultResetTarget(null);
      showSuccess('Student account reset to default password.');
    } catch (err) {
      showError(err);
    } finally {
      setDefaultResettingPwd(false);
    }
  };

  const handleResetStudentPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPwd.length < 6) {
      showError('Password must be at least 6 characters.');
      return;
    }

    setResettingPwd(true);
    try {
      await callApiFunction({
        action: 'reset_password',
        id: resetTarget.studentProfile.id,
        password: resetPwd,
      });
      setCopiedSecret(false);
      setOneTimeSecret({
        title: `Password reset for ${resetTarget.learnerName}`,
        username: resetTarget.studentProfile.username,
        password: resetPwd,
      });
      setResetTarget(null);
      setResetPwd('');
      showSuccess('Student password updated.');
    } catch (err) {
      showError(err);
    } finally {
      setResettingPwd(false);
    }
  };

  const handleCopyCredentials = async (creds: OneTimeCredentials) => {
    const text = `Username: ${creds.username}\nPassword: ${creds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      showError('Copy failed — please copy manually.');
    }
  };

  const gradeIdCardItems = useMemo<LearnerIdCardItem[]>(() => {
    return visibleLearners
      .filter((d) => !isLearnerArchived(d.body))
      .map((doc) => {
        const b = doc.body ?? {};
        return {
          id: getLearnerIdFromPath(doc.path, b),
          name: String(b.name ?? 'Learner').trim() || 'Learner',
          adm: String(b.adm ?? '').trim(),
          grade: formatGradeLabel(b.grade ?? selectedGrade),
          assessmentNo: String(b.assessmentNo ?? b.assessment_no ?? b.assess ?? '').trim(),
          upi: String(b.upi ?? b.nemis ?? '').trim(),
          guardian: String(b.guardian ?? b.parentName ?? b.parent_name ?? '').trim(),
          phone: String(b.phone ?? b.parentPhone ?? b.parent_phone ?? '').trim(),
          photoUrl: getSafeBadgeUrl(b.photo ?? b.avatar),
        };
      });
  }, [visibleLearners, selectedGrade]);

  const selectedIdCardItems = useMemo(() => {
    if (idCardsSelectedIds.length === 0) return [];
    const set = new Set(idCardsSelectedIds);
    return gradeIdCardItems.filter((item) => set.has(item.id));
  }, [gradeIdCardItems, idCardsSelectedIds]);

  // RENDER 3: LEARNER PROFILE VIEW
  if (selectedLearnerDoc) {
    const learnerId = getLearnerIdFromPath(selectedLearnerDoc.path, selectedLearnerDoc.body);
    const learnerGrade = formatGradeLabel(selectedLearnerDoc.body?.grade ?? selectedGrade);
    return (
      <>
        <LearnerProfileView
          learnerDoc={selectedLearnerDoc}
          allLearnerDocs={learnerDocs}
          examDocs={examDocs}
          markDocs={markDocs}
          schoolDocs={schoolDocs}
          studentProfile={studentProfileByLearnerId.get(learnerId) ?? null}
          canEdit={canAddOrEditGrade(learnerGrade)}
          onBack={() => setProfileLearnerPath(null)}
          onEdit={() => openEditLearnerModal(selectedLearnerDoc)}
        />

        {formValues && (
          <LearnerFormModal
            initialValues={formValues}
            allLearners={learnerDocs}
            lockGrade={!headTeacher && Boolean(profile?.cgrade)}
            allowAdmOverride={admOpts.allowOverride}
            generatedAdm={formGeneratedAdm}
            onClose={() => {
              setFormValues(null);
              setFormGeneratedAdm(undefined);
            }}
            onSaved={async () => {
              if (!formValues.path && headTeacher) {
                await saveDoc('school/settings', {
                  admissionOpts: {
                    ...admOpts,
                    nextSeq: nextSeqCandidate + 1,
                  },
                }).catch(() => {});
              }
              setFormValues(null);
              setFormGeneratedAdm(undefined);
              await refetchLearners();
            }}
          />
        )}
      </>
    );
  }

  const canShowFab = selectedGrade
    ? canAddOrEditGrade(selectedGrade)
    : headTeacher || Boolean(profile?.cgrade);

  const actionTargetBody = actionTargetDoc?.body ?? {};
  const actionTargetName = String(actionTargetBody.name ?? 'Learner');
  const actionTargetGrade = String(actionTargetBody.grade ?? selectedGrade);
  const actionTargetCanEdit = canAddOrEditGrade(actionTargetGrade);
  const actionTargetArchived = isLearnerArchived(actionTargetBody);

  const openGradeIdCardsSheet = (onlyIds?: string[]) => {
    if (!canViewIdCards) {
      showError('Learner ID cards are restricted to the Head Teacher and approved staff.');
      return;
    }
    const targetIds =
      onlyIds && onlyIds.length > 0 ? onlyIds : gradeIdCardItems.map((i) => i.id);
    setIdCardsSelectedIds(targetIds);
    setIdCardsOpen(true);
  };

  const openIdAccessSheet = async () => {
    if (!headTeacher || !activeSchoolId) return;
    setIdAccessPolicyDraft(parseIdCardAccessPolicy(settingsDoc?.body));
    setIdAccessOpen(true);
    setLoadingStaffProfiles(true);
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .neq('role', 'student')
          .range(from, to)
      );
      setStaffProfiles(
        rows
          .filter((r) => r.role !== 'admin')
          .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username))
      );
    } catch (err) {
      showError(err);
    } finally {
      setLoadingStaffProfiles(false);
    }
  };

  const handleSaveIdAccess = async () => {
    if (!headTeacher) return;
    setSavingIdAccess(true);
    try {
      await saveDoc('school/settings', {
        idCardAccess: idAccessPolicyDraft,
      });
      await refetchSchool();
      showSuccess('Learner ID card access permissions saved.');
      setIdAccessOpen(false);
    } catch (err) {
      showError(err);
    } finally {
      setSavingIdAccess(false);
    }
  };

  return (
    <>
      <div className="no-print">
        <M3PullToRefresh onRefresh={handleRefreshAll}>
          <div className="space-y-4 pb-20 min-[600px]:pb-10 min-w-0">
            {/* 1. Selector / Back bar (when viewing a grade) */}
            {selectedGrade ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {!isClassTeacherOnly && (
                    <button
                      type="button"
                      onClick={backToAllGrades}
                      aria-label="Back to all grades"
                      className="btn-tonal !min-h-[48px] !min-w-[48px] !px-0 shrink-0"
                    >
                      <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                      {formatGradeLabel(selectedGrade)}
                      {isClassTeacherOnly ? ' · My class' : ''}
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                      {selectedBucket?.activeCount ?? 0} active
                      {headTeacher && (selectedBucket?.archivedCount ?? 0) > 0
                        ? ` · ${selectedBucket?.archivedCount} archived`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canViewIdCards && gradeIdCardItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openGradeIdCardsSheet()}
                      className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
                    >
                      <IdCard className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                      <span>Learner ID cards</span>
                    </button>
                  )}
                  {headTeacher && (
                    <button
                      type="button"
                      onClick={() => void openIdAccessSheet()}
                      className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
                    >
                      <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                      <span>ID card access</span>
                    </button>
                  )}
                </div>
              </div>
            ) : headTeacher ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void openIdAccessSheet()}
                  className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
                >
                  <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span>ID card access permissions</span>
                </button>
              </div>
            ) : null}

        {selectedGrade && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <GlassCard
              padding="none"
              className="flex-1 min-w-0 !rounded-[16px] min-h-[52px] px-3.5 flex items-center gap-2.5 focus-within:ring-2 focus-within:ring-[var(--mh-primary)]"
            >
              <Search className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${formatGradeLabel(selectedGrade)} by name or adm no...`}
                className="flex-1 min-w-0 !min-h-[46px] !border-0 !bg-transparent !px-0 !shadow-none !rounded-none py-2 text-sm text-[var(--mh-text)] placeholder:text-[var(--mh-muted)]"
              />
            </GlassCard>

            {headTeacher && ((selectedBucket?.archivedCount ?? 0) > 0 || showArchived) && (
              <div className="flex flex-wrap items-center gap-2 self-start">
                <Chip
                  selected={!showArchived}
                  count={selectedBucket?.activeCount ?? 0}
                  onClick={() => setShowArchived(false)}
                >
                  Active
                </Chip>
                <Chip
                  selected={showArchived}
                  count={selectedBucket?.archivedCount ?? 0}
                  onClick={() => setShowArchived(true)}
                >
                  Archived
                </Chip>
              </div>
            )}
          </div>
        )}

        {/* 2. Summary row */}
        <StatGrid>
          <StatTile
            icon={Users}
            label={selectedGrade ? 'In this class' : 'Active learners'}
            value={selectedGrade ? visibleLearners.length : totalActiveLearners}
          />
          <StatTile
            icon={KeyRound}
            label="Student logins"
            value={
              isClassTeacherOnly
                ? visibleLearners.filter((d) =>
                    studentProfileByLearnerId.has(getLearnerIdFromPath(d.path, d.body))
                  ).length
                : studentProfiles.length
            }
            gradientClass="bg-gradient-to-b from-[#118a58] to-[#0b6e47]"
          />
          <StatTile
            icon={Layers}
            label={isClassTeacherOnly ? 'Assigned class' : 'Grades'}
            value={isClassTeacherOnly ? 1 : bucketsMap.size}
            gradientClass="bg-gradient-to-b from-[#0d1b5e] to-[#1e317a]"
          />
        </StatGrid>

        {/* Errors */}
        {learnersError && (
          <QueryErrorBanner
            error={learnersError}
            title="Could not load learners"
            onRetry={() => void handleRefreshAll()}
          />
        )}

        {studentProfilesError && (
          <QueryErrorBanner
            error={studentProfilesError}
            title="Could not load student login status"
            onRetry={() => void loadStudentProfiles()}
          />
        )}

        {loadingLearners ? (
          <Skeleton variant="listRow" count={5} />
        ) : !selectedGrade ? (
          /* VIEW 1: LEVEL-GROUPED GRADE CARDS */
          <div className="space-y-5">
            {LEVEL_GROUPS.map((group) => {
              const groupTotal = group.grades.reduce(
                (sum, g) => sum + (bucketsMap.get(normalizeGradeKey(g))?.activeCount ?? 0),
                0
              );
              return (
                <section key={group.id} aria-label={group.title} className="space-y-3">
                  <SectionHeader
                    title={group.title}
                    subtitle={group.subtitle}
                    rightNode={<Pill tone="neutral">{groupTotal} total</Pill>}
                    className="!mt-2"
                  />

                  <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-3">
                    {group.grades.map((g) => {
                      const bucket = bucketsMap.get(normalizeGradeKey(g)) ?? {
                        grade: g,
                        activeCount: 0,
                        archivedCount: 0,
                      };
                      const isOwnClass = isClassTeacherForGrade(profile, g);

                      return (
                        <ListRow
                          key={g}
                          leadingIcon={Users}
                          leadingTone={isOwnClass ? 'primary' : 'navy'}
                          title={g}
                          subtitle={`${bucket.activeCount} ${bucket.activeCount === 1 ? 'learner' : 'learners'}${
                            headTeacher && bucket.archivedCount > 0
                              ? ` · ${bucket.archivedCount} archived`
                              : ''
                          }`}
                          pill={isOwnClass ? { label: 'My class', tone: 'me' } : undefined}
                          showChevron
                          onClick={() => openGradeView(g)}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}

            {extraGrades.length > 0 && (
              <section aria-label="Other grades" className="space-y-3">
                <SectionHeader title="Other Grades" className="!mt-2" />
                <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-3">
                  {extraGrades.map((g) => {
                    const bucket = bucketsMap.get(normalizeGradeKey(g)) ?? {
                      grade: g,
                      activeCount: 0,
                      archivedCount: 0,
                    };
                    return (
                      <ListRow
                        key={g}
                        leadingIcon={Users}
                        leadingTone="navy"
                        title={g}
                        subtitle={`${bucket.activeCount} ${bucket.activeCount === 1 ? 'learner' : 'learners'}`}
                        showChevron
                        onClick={() => openGradeView(g)}
                      />
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : (
          /* VIEW 2: GRADE VIEW (SHARED LIST ROWS, SWIPE DELETE, ACTION SHEET, FAB) */
          <div className="space-y-4">
            {visibleLearners.length === 0 ? (
              <EmptyState
                icon={Users}
                title={
                  showArchived
                    ? `No archived learners in ${formatGradeLabel(selectedGrade)}`
                    : searchQuery.trim()
                    ? 'No matching learners'
                    : `No learners in ${formatGradeLabel(selectedGrade)}`
                }
                description={
                  searchQuery.trim()
                    ? 'Try another name or admission number.'
                    : canAddOrEditGrade(selectedGrade) && !showArchived
                    ? 'Tap the + button to register the first learner in this class.'
                    : 'No learner records found for this grade.'
                }
              />
            ) : (
              <ListStack>
                {visibleLearners.map((doc) => {
                  const body = doc.body ?? {};
                  const learnerId = getLearnerIdFromPath(doc.path, body);
                  const name = String(body.name ?? 'Unnamed learner');
                  const adm = body.adm ? String(body.adm) : '—';
                  const phone = body.phone ?? body.parentPhone ?? body.parent_phone;
                  const guardian = body.guardian ?? body.parentName ?? body.parent_name;
                  const photoUrl = getSafeBadgeUrl(body.photo ?? body.avatar);
                  const studentProfile = studentProfileByLearnerId.get(learnerId) ?? null;
                  const isBusy = busyPath === doc.path;
                  const canEditRow = canAddOrEditGrade(String(body.grade ?? selectedGrade));

                  return (
                    <ListRow
                      key={doc.path}
                      disabled={isBusy}
                      onDelete={headTeacher ? () => setConfirmDeleteDoc(doc) : undefined}
                      onClick={() => setProfileLearnerPath(doc.path)}
                      avatarPhoto={photoUrl}
                      avatarText={!photoUrl ? getInitials(name) : undefined}
                      leadingTone="me"
                      title={name}
                      subtitle={[
                        `Adm ${adm}`,
                        studentProfile?.username ? `@${studentProfile.username}` : null,
                        guardian ? String(guardian) : null,
                        phone ? String(phone) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      trailing={
                        canEditRow || headTeacher ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Actions for ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActionTargetDoc(doc);
                            }}
                            className="min-h-[48px] min-w-[48px] -mr-2 rounded-full flex items-center justify-center text-[var(--mh-muted)] active:bg-[var(--mh-bg)] dark:active:bg-[#1b2747] disabled:opacity-50"
                          >
                            <MoreVertical className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : undefined
                      }
                      showChevron={!canEditRow && !headTeacher}
                    />
                  );
                })}
              </ListStack>
            )}
          </div>
        )}

        {/* Primary Action FAB */}
        {canShowFab && (
          <Fab
            icon={Plus}
            label="Add learner"
            onClick={() => openAddLearnerModal()}
          />
        )}

        {/* ROW ACTION SHEET */}
        <Sheet
          open={Boolean(actionTargetDoc)}
          onClose={() => setActionTargetDoc(null)}
          title={actionTargetName}
          subtitle={
            actionTargetDoc
              ? `${formatGradeLabel(actionTargetGrade)} · Adm ${String(
                  actionTargetBody.adm ?? '—'
                )}`
              : undefined
          }
        >
          {actionTargetDoc && (
            <ListStack>
              {actionTargetCanEdit && (
                <ListRow
                  leadingIcon={Pencil}
                  leadingTone="me"
                  title="Edit learner details"
                  showChevron
                  onClick={() => openEditLearnerModal(actionTargetDoc)}
                />
              )}

              {canViewIdCards && (
                <ListRow
                  leadingIcon={IdCard}
                  leadingTone="primary"
                  title="Generate Learner ID card"
                  showChevron
                  onClick={() => {
                    const lid = getLearnerIdFromPath(actionTargetDoc.path, actionTargetDoc.body);
                    setActionTargetDoc(null);
                    openGradeIdCardsSheet([lid]);
                  }}
                />
              )}

              {headTeacher && (
                <>
                  <ListRow
                    leadingIcon={UserPlus}
                    leadingTone="primary"
                    title="Create student login"
                    showChevron
                    onClick={() => openCreateLoginModal(actionTargetDoc)}
                  />
                  <ListRow
                    leadingIcon={KeyRound}
                    leadingTone="ae"
                    title="Reset student password"
                    showChevron
                    onClick={() => openResetPasswordModal(actionTargetDoc)}
                  />
                  <ListRow
                    leadingIcon={RotateCcw}
                    leadingTone="ae"
                    title="Reset to default password"
                    subtitle={`Sets ${getDefaultAccountPassword({
                      role: 'student',
                      adm: String(actionTargetBody.adm ?? ''),
                    })}`}
                    showChevron
                    onClick={() => openDefaultResetStudent(actionTargetDoc)}
                  />
                  <ListRow
                    leadingIcon={actionTargetArchived ? ArchiveRestore : Archive}
                    leadingTone="navy"
                    title={actionTargetArchived ? 'Unarchive learner' : 'Archive learner'}
                    showChevron
                    onClick={() => void handleToggleArchive(actionTargetDoc)}
                  />
                  <ListRow
                    leadingIcon={Trash2}
                    leadingTone="be"
                    title={<span className="text-[var(--mh-be)]">Delete learner</span>}
                    onClick={() => {
                      const doc = actionTargetDoc;
                      setActionTargetDoc(null);
                      setConfirmDeleteDoc(doc);
                    }}
                  />
                </>
              )}
            </ListStack>
          )}
        </Sheet>

        {/* DELETE LEARNER CONFIRMATION SHEET */}
        <ConfirmSheet
          open={Boolean(confirmDeleteDoc)}
          onClose={() => {
            if (!busyPath) setConfirmDeleteDoc(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
          title={`Delete ${String(confirmDeleteDoc?.body?.name ?? 'learner')}?`}
          description="This permanently removes the learner and all of their marks records."
          confirmLabel="Delete learner"
          destructive
          busy={Boolean(confirmDeleteDoc && busyPath === confirmDeleteDoc.path)}
        />

        {/* ADD / EDIT LEARNER FULL-SCREEN PAGE */}
        {formValues && (
          <LearnerFormModal
            initialValues={formValues}
            allLearners={learnerDocs}
            lockGrade={!headTeacher && Boolean(profile?.cgrade)}
            allowAdmOverride={admOpts.allowOverride}
            generatedAdm={formGeneratedAdm}
            onClose={() => {
              setFormValues(null);
              setFormGeneratedAdm(undefined);
            }}
            onSaved={async () => {
              if (!formValues.path && headTeacher) {
                await saveDoc('school/settings', {
                  admissionOpts: {
                    ...admOpts,
                    nextSeq: nextSeqCandidate + 1,
                  },
                }).catch(() => {});
              }
              setFormValues(null);
              setFormGeneratedAdm(undefined);
              await refetchLearners();
            }}
          />
        )}

        {/* CREATE STUDENT LOGIN BOTTOM SHEET */}
        <Sheet
          open={Boolean(createLoginDoc)}
          onClose={() => setCreateLoginDoc(null)}
          title="Create student login"
          subtitle={
            createLoginDoc
              ? `${String(createLoginDoc.body?.name ?? '')} · Adm ${String(
                  createLoginDoc.body?.adm ?? '—'
                )}`
              : undefined
          }
        >
          {createLoginDoc && (
            <form onSubmit={handleCreateStudentLogin} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label className="mh-label block">School abbreviation</label>
                <input
                  type="text"
                  required
                  value={createLoginAbbr}
                  onChange={(e) => setCreateLoginAbbr(e.target.value)}
                  placeholder="e.g. RCS"
                  className="w-full font-mono uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <label className="mh-label block">Initial password</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={createLoginPassword}
                    onChange={(e) => setCreateLoginPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="flex-1 min-w-0 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setCreateLoginPassword(generateTempPassword())}
                    className="btn-tonal !min-h-[52px] !px-4 !text-xs shrink-0"
                  >
                    Generate
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateLoginDoc(null)}
                  className="btn-tonal"
                >
                  Cancel
                </button>
                <SaveButton
                  type="submit"
                  saving={creatingLogin}
                  idleLabel="Create login"
                  savingLabel="Creating..."
                  className="!min-h-[48px] !px-5"
                />
              </div>
            </form>
          )}
        </Sheet>

        {/* RESET STUDENT PASSWORD BOTTOM SHEET */}
        <Sheet
          open={Boolean(resetTarget)}
          onClose={() => setResetTarget(null)}
          title="Reset student password"
          subtitle={
            resetTarget
              ? `${resetTarget.learnerName} (@${resetTarget.studentProfile.username})`
              : undefined
          }
        >
          {resetTarget && (
            <form onSubmit={handleResetStudentPassword} className="space-y-4" noValidate>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  required
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  placeholder="New password"
                  className="flex-1 min-w-[160px] font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    setResetPwd(
                      getDefaultAccountPassword({
                        role: 'student',
                        adm: resetTarget.adm,
                        username: resetTarget.studentProfile.username,
                      })
                    )
                  }
                  className="btn-tonal !min-h-[52px] !px-3.5 !text-xs shrink-0 inline-flex items-center gap-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Default</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetPwd(generateTempPassword())}
                  className="btn-tonal !min-h-[52px] !px-4 !text-xs shrink-0"
                >
                  Generate
                </button>
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="btn-tonal"
                >
                  Cancel
                </button>
                <SaveButton
                  type="submit"
                  saving={resettingPwd}
                  idleLabel="Reset password"
                  savingLabel="Saving..."
                  className="!min-h-[48px] !px-5"
                />
              </div>
            </form>
          )}
        </Sheet>

        {/* ONE-CLICK RESET TO DEFAULT PASSWORD CONFIRMATION */}
        <ConfirmSheet
          open={Boolean(defaultResetTarget)}
          onClose={() => {
            if (!defaultResettingPwd) setDefaultResetTarget(null);
          }}
          onConfirm={() => void handleConfirmDefaultResetStudent()}
          title={`Reset ${defaultResetTarget?.learnerName || 'learner'} to default?`}
          description={
            defaultResetTarget
              ? `This immediately resets @${defaultResetTarget.studentProfile.username}'s password to ${getDefaultAccountPassword({
                  role: 'student',
                  adm: defaultResetTarget.adm,
                  username: defaultResetTarget.studentProfile.username,
                })}.`
              : ''
          }
          confirmLabel="Reset to default"
          busy={defaultResettingPwd}
        />

        {/* ONE-TIME STUDENT CREDENTIALS BOTTOM SHEET */}
        <Sheet
          open={Boolean(oneTimeSecret)}
          onClose={() => setOneTimeSecret(null)}
          title={oneTimeSecret?.title}
          subtitle="Copy these credentials now. The password is shown only once."
        >
          {oneTimeSecret && (
            <div className="space-y-4">
              <GlassCard padding="md" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="mh-label">Username</span>
                  <span className="font-mono text-sm font-bold text-[var(--mh-text)] select-all">
                    {oneTimeSecret.username}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="mh-label">Password</span>
                  <span className="font-mono text-base font-extrabold text-[#0029b7] dark:text-[#8da2ff] select-all">
                    {oneTimeSecret.password}
                  </span>
                </div>
              </GlassCard>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyCredentials(oneTimeSecret)}
                  className="btn-tonal"
                >
                  {copiedSecret ? (
                    <Check className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOneTimeSecret(null)}
                  className="btn-primary !min-h-[48px] !px-5"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </Sheet>

        {/* LEARNER ID CARDS GENERATOR & PRINT PREVIEW SHEET */}
        {canViewIdCards && (
          <Sheet
            open={idCardsOpen}
            onClose={() => setIdCardsOpen(false)}
            title={`Learner ID Cards · ${formatGradeLabel(selectedGrade)}`}
            subtitle={`${selectedIdCardItems.length} of ${gradeIdCardItems.length} selected for printing`}
            maxWidthClass="min-[600px]:max-w-3xl"
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIdCardsSelectedIds(gradeIdCardItems.map((i) => i.id))}
                    className="btn-tonal !min-h-[42px] !px-3 text-xs"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setIdCardsSelectedIds([])}
                    className="btn-tonal !min-h-[42px] !px-3 text-xs"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIdCardsOpen(false)}
                    className="btn-tonal !min-h-[44px] !px-4 text-xs"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={selectedIdCardItems.length === 0}
                    onClick={() => triggerPdfDownload(() => window.print())}
                    className="btn-primary !min-h-[44px] !px-4 text-xs sm:text-sm disabled:opacity-45"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    <span>Print / Save PDF ({selectedIdCardItems.length})</span>
                  </button>
                </div>
              </div>
            }
          >
            <div className="space-y-4">
              {/* Quick selection strip */}
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                {gradeIdCardItems.map((item) => {
                  const selected = idCardsSelectedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setIdCardsSelectedIds((prev) =>
                          prev.includes(item.id)
                            ? prev.filter((x) => x !== item.id)
                            : [...prev, item.id]
                        )
                      }
                      className={`min-h-[36px] px-2.5 rounded-[10px] border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                        selected
                          ? 'bg-[var(--mh-me-bg)] border-[var(--mh-primary)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                          : 'bg-[var(--mh-bg)] border-[var(--mh-line)] text-[var(--mh-muted)]'
                      }`}
                    >
                      <Check
                        className={`h-3 w-3 shrink-0 ${selected ? 'opacity-100 text-[var(--mh-primary)]' : 'opacity-25'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate max-w-[160px]">{item.name}</span>
                    </button>
                  );
                })}
              </div>

              {selectedIdCardItems.length === 0 ? (
                <p className="text-xs font-semibold text-[var(--mh-muted)] text-center py-6">
                  Select at least one learner above to preview and print their ID card.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 justify-items-center">
                  {selectedIdCardItems.map((item) => (
                    <LearnerIdCard
                      key={item.id}
                      learner={item}
                      brand={brand}
                      headTeacherSignatureUrl={headTeacherSigUrl}
                    />
                  ))}
                </div>
              )}
            </div>
          </Sheet>
        )}

        {/* HEAD TEACHER LEARNER ID CARD ACCESS PERMISSIONS SHEET */}
        {headTeacher && (
          <Sheet
            open={idAccessOpen}
            onClose={() => {
              if (!savingIdAccess) setIdAccessOpen(false);
            }}
            title="Learner ID Card Access"
            subtitle="Only the Head Teacher views learner IDs by default. Choose who else may view or print them."
            footer={
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingIdAccess}
                  onClick={() => setIdAccessOpen(false)}
                  className="btn-tonal !min-h-[46px] !px-4 text-xs"
                >
                  Cancel
                </button>
                <SaveButton
                  saving={savingIdAccess}
                  idleLabel="Save permissions"
                  savingLabel="Saving..."
                  onClick={() => void handleSaveIdAccess()}
                  className="!min-h-[46px] !px-5 text-xs sm:text-sm"
                />
              </div>
            }
          >
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] px-3.5 py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Head Teacher
                  </p>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Always allowed to view, generate, and print all learner ID cards
                  </p>
                </div>
                <Pill tone="ee">Always on</Pill>
              </div>

              <div className="space-y-2">
                <label className="flex items-start justify-between gap-3 rounded-[16px] border border-[var(--mh-line)] p-3.5 cursor-pointer">
                  <div>
                    <p className="text-sm font-bold text-[var(--mh-text)]">
                      Director of Studies (DOS)
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Allow the appointed DOS to generate & print learner ID cards
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={idAccessPolicyDraft.allowDos}
                    onChange={(e) =>
                      setIdAccessPolicyDraft((prev) => ({
                        ...prev,
                        allowDos: e.target.checked,
                      }))
                    }
                    className="h-5 w-5 mt-0.5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 rounded-[16px] border border-[var(--mh-line)] p-3.5 cursor-pointer">
                  <div>
                    <p className="text-sm font-bold text-[var(--mh-text)]">
                      Class Teachers (own class only)
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Allow Class Teachers to view and print ID cards for their assigned class
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={idAccessPolicyDraft.allowClassTeachers}
                    onChange={(e) =>
                      setIdAccessPolicyDraft((prev) => ({
                        ...prev,
                        allowClassTeachers: e.target.checked,
                      }))
                    }
                    className="h-5 w-5 mt-0.5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <p className="mh-label">Specific staff accounts</p>
                {loadingStaffProfiles ? (
                  <p className="text-xs font-semibold text-[var(--mh-muted)] py-2">
                    Loading staff directory...
                  </p>
                ) : staffProfiles.length === 0 ? (
                  <p className="text-xs font-semibold text-[var(--mh-muted)] py-2">
                    No other staff accounts found for this school yet.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {staffProfiles.map((sp) => {
                      const roleInfo = resolveStaffCategoryAndLabel(sp, staffRolesMap);
                      const checked =
                        idAccessPolicyDraft.allowedUserIds.includes(sp.id) ||
                        idAccessPolicyDraft.allowedUserIds.includes(sp.username);
                      return (
                        <label
                          key={sp.id}
                          className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--mh-line)] px-3.5 py-2.5 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[var(--mh-text)] truncate">
                              {sp.name || sp.username}
                            </p>
                            <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                              @{sp.username} · {roleInfo.label}
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setIdAccessPolicyDraft((prev) => {
                                const set = new Set(prev.allowedUserIds);
                                if (e.target.checked) {
                                  set.add(sp.id);
                                } else {
                                  set.delete(sp.id);
                                  set.delete(sp.username);
                                }
                                return {
                                  ...prev,
                                  allowedUserIds: Array.from(set),
                                };
                              });
                            }}
                            className="h-4 w-4 rounded accent-[var(--mh-primary)] shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </Sheet>
        )}
          </div>
        </M3PullToRefresh>
      </div>

      {/* PRINTABLE LEARNER ID CARDS SHEET */}
      {canViewIdCards && selectedIdCardItems.length > 0 && (
        <LearnerIdCardsPrintSheet
          learners={selectedIdCardItems}
          brand={brand}
          headTeacherSignatureUrl={headTeacherSigUrl}
        />
      )}
    </>
  );
}
