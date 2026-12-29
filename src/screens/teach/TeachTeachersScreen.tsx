import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  GraduationCap,
  KeyRound,
  Mail,
  Pencil,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  Fab,
  GlassCard,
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
  TeacherFormModal,
  generateTempPassword,
} from '../../components/teach/TeacherFormModal';
import { SignatoryPadSection } from '../../components/teach/SignatoryPadSection';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import {
  buildAddressBookEntry,
  getStaffContactField,
  syncContactToAddressBook,
} from '../../lib/addressBook';
import { saveDoc } from '../../lib/docs';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { formatShortDate } from '../../lib/learnHelpers';
import { getDefaultAccountPassword } from '../../lib/defaultPassword';
import { getSafeBadgeUrl } from '../../lib/resultsHelpers';
import { notifySessionExpired } from '../../lib/sessionEvents';
import { sendPasswordResetOtp, verifyOtpAndResetPassword } from '../../lib/otpAuth';
import { SUPABASE_ANON_KEY, SUPABASE_URL, fetchAllRows, resilientSupabaseFetch, supabase } from '../../lib/supabase';
import {
  getStaffRolesMap,
  isNonTeachingCategory,
  resolveStaffCategoryAndLabel,
  type StaffRoleCategory,
} from '../../lib/staffRoles';
import { formatGradeLabel, getAssignEntries, isHeadTeacher } from '../../lib/teachHelpers';
import { syncClassTeacherAssignmentClient } from '../../lib/teacherWorkspaceStore';
import type { UserProfile } from '../../types/app';

interface PasswordRequestItem {
  id: string;
  username: string;
  name?: string;
  role?: string;
  created?: unknown;
}

interface OneTimeSecret {
  title: string;
  username?: string;
  password: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

async function callEdgeFunction<T = Record<string, unknown>>(
  fnName: 'api' | 'reset',
  payload: Record<string, unknown>
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    notifySessionExpired();
    throw new Error('Your session has expired. Please sign in again.');
  }

  const response = await resilientSupabaseFetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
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

function extractRequestsArray(raw: unknown): PasswordRequestItem[] {
  if (!raw) return [];
  const candidate = Array.isArray(raw)
    ? raw
    : typeof raw === 'object'
    ? (raw as Record<string, unknown>).requests ??
      (raw as Record<string, unknown>).list ??
      (raw as Record<string, unknown>).items ??
      (raw as Record<string, unknown>).data
    : null;

  if (!Array.isArray(candidate)) return [];
  return candidate
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id ?? item.req_id ?? ''),
      username: String(item.username ?? item.user ?? ''),
      name: item.name ? String(item.name) : undefined,
      role: item.role ? String(item.role) : undefined,
      created: item.created ?? item.created_at ?? item.ts,
    }))
    .filter((item) => item.id);
}

export function TeachTeachersScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: markDocs } = useDocs('marks');
  const { docs: schoolDocs, refetch: refetchSchool } = useDocs('school');
  const { docs: staffContactDocs, refetch: refetchStaffContacts } = useDocs('staff_contacts');
  const { docs: sigDocs } = useDocs('signatories');

  const sigByUserId = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of sigDocs) {
      const uid = String(d.body?.userId ?? '').trim();
      const url = typeof d.body?.dataUrl === 'string' ? d.body.dataUrl : '';
      if (uid && url) map.set(uid, url);
    }
    return map;
  }, [sigDocs]);

  const staffPhoneMap = useMemo(() => {
    const doc =
      staffContactDocs.find((d) => d.path === 'staff_contacts/main') ??
      staffContactDocs[0];
    const phones = doc?.body?.phones;
    if (phones && typeof phones === 'object' && !Array.isArray(phones)) {
      return phones as Record<string, string>;
    }
    return {};
  }, [staffContactDocs]);

  const staffRolesMap = useMemo(
    () => getStaffRolesMap(staffContactDocs),
    [staffContactDocs]
  );

  const feesOfficersMap = useMemo(() => {
    const doc =
      staffContactDocs.find((d) => d.path === 'staff_contacts/main') ??
      staffContactDocs[0];
    const raw = doc?.body?.feesOfficers;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, boolean>;
    }
    return {};
  }, [staffContactDocs]);

  const headTeacher = isHeadTeacher(profile);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const currentDosId = useMemo(() => {
    const body = settingsDoc?.body;
    if (body && typeof body === 'object') {
      if (typeof body.dos === 'string' && body.dos.trim()) return body.dos.trim();
      if (Array.isArray(body.dosIds)) {
        for (const v of body.dosIds) {
          const s = String(v ?? '').trim();
          if (s) return s;
        }
      }
    }
    return null;
  }, [settingsDoc]);

  const dosIdSet = useMemo(() => {
    const set = new Set<string>();
    if (currentDosId) set.add(currentDosId);
    return set;
  }, [currentDosId]);

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [requests, setRequests] = useState<PasswordRequestItem[]>([]);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [loadingStaff, setLoadingStaff] = useState(true);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [busyDosId, setBusyDosId] = useState<string | null>(null);

  // Add / Edit modal state
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingTeacher, setEditingTeacher] = useState<UserProfile | null>(null);

  // Reset password sheet
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetMode, setResetMode] = useState<'direct' | 'otp'>('direct');
  const [otpDelivery, setOtpDelivery] = useState<'admin' | 'staff'>('admin');
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);

  // Remove confirm sheet
  const [removeTarget, setRemoveTarget] = useState<UserProfile | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // One-click reset to default password confirm sheet
  const [defaultResetTarget, setDefaultResetTarget] = useState<UserProfile | null>(null);
  const [defaultResetting, setDefaultResetting] = useState(false);

  // Password request actions
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  // One-time revealed password sheet
  const [oneTimeSecret, setOneTimeSecret] = useState<OneTimeSecret | null>(null);
  const [copied, setCopied] = useState(false);

  const handleToggleDos = async (teacher: UserProfile) => {
    if (!headTeacher) return;
    setBusyDosId(teacher.id);
    try {
      const isCurrentlyDos =
        dosIdSet.has(teacher.id) || dosIdSet.has(teacher.username);
      const prevDos =
        !isCurrentlyDos && currentDosId
          ? teachers.find(
              (t) => t.id === currentDosId || t.username === currentDosId
            )
          : null;

      // Strictly ONE DOS per school
      const nextList = isCurrentlyDos ? [] : [teacher.id];
      await saveDoc('school/settings', {
        dosIds: nextList,
        dos: nextList[0] ?? null,
      });

      if (isCurrentlyDos) {
        showSuccess(`${teacher.name || teacher.username} removed from DOS role.`);
      } else if (prevDos) {
        showSuccess(
          `${teacher.name || teacher.username} is now the Director of Studies (DOS), replacing ${prevDos.name || prevDos.username}.`
        );
      } else {
        showSuccess(
          `${teacher.name || teacher.username} designated as the Director of Studies (DOS).`
        );
      }
      await refetchSchool();
    } catch (err) {
      showError(err);
    } finally {
      setBusyDosId(null);
    }
  };

  const loadTeachers = useCallback(async () => {
    if (!headTeacher) return;
    if (!activeSchoolId) {
      setTeachers([]);
      setStaffError(null);
      setLoadingStaff(false);
      return;
    }
    setLoadingStaff(true);
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('role', 'teacher')
          .range(from, to)
      );
      const list = [...rows].sort((a, b) =>
        (a.name || a.username).localeCompare(b.name || b.username)
      );
      setTeachers(list);
      setStaffError(null);
    } catch (err) {
      const formatted = formatServerError(err);
      setStaffError(formatted);
      showError(err);
    } finally {
      setLoadingStaff(false);
    }
  }, [headTeacher, activeSchoolId, showError]);

  const loadRequests = useCallback(async () => {
    if (!headTeacher) return;
    setLoadingRequests(true);
    try {
      const res = await callEdgeFunction('reset', { action: 'pwreq_list' });
      setRequests(extractRequestsArray(res));
      setRequestsError(null);
    } catch (err) {
      const formatted = formatServerError(err);
      setRequestsError(formatted);
      showError(err);
    } finally {
      setLoadingRequests(false);
    }
  }, [headTeacher, showError]);

  useEffect(() => {
    if (!headTeacher) return;
    void loadTeachers();
    void loadRequests();

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadTeachers();
        void loadRequests();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const interval = window.setInterval(() => {
      void loadTeachers();
      void loadRequests();
    }, 45_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(interval);
    };
  }, [headTeacher, loadTeachers, loadRequests]);

  if (!headTeacher) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Head teacher access required"
        description="Only the school administrator can manage teacher accounts and password reset requests."
      />
    );
  }

  const handleAddTeacher = async (payload: {
    name: string;
    tsc: string;
    phone: string;
    password: string;
    trole: 'class' | 'subject';
    staffCategory: StaffRoleCategory;
    customRoleLabel?: string;
    cgrade: string | null;
    assign: Record<string, string[]>;
  }) => {
    if (!activeSchoolId) {
      showError('Select a school first.');
      return;
    }

    try {
      const res = await callEdgeFunction<{
        id?: string;
        username?: string;
        user?: { id?: string; username?: string };
        password?: string;
      }>('api', {
        action: 'create_teacher',
        name: payload.name,
        tsc: payload.tsc || null,
        assign: payload.assign,
        password: payload.password,
        trole: payload.trole,
        cgrade: payload.cgrade,
        school_id: activeSchoolId,
      });

      const createdUsername = res.username ?? res.user?.username ?? '';
      const createdId = res.id ?? res.user?.id ?? createdUsername;
      if (createdId) {
        const entry = buildAddressBookEntry({
          id: createdId,
          username: createdUsername,
          name: payload.name,
          kind: 'staff',
          role: 'teacher',
          phone: payload.phone,
          tsc: payload.tsc,
          roleDetail: payload.customRoleLabel || payload.staffCategory,
        });
        const contactPatch: Record<string, unknown> = {
          addressBook: { [createdId]: entry },
        };
        if (payload.phone) {
          contactPatch.phones = { ...staffPhoneMap, [createdId]: payload.phone };
        }
        if (payload.tsc) {
          contactPatch.tscs = { [createdId]: payload.tsc };
        }
        contactPatch.roles = {
          ...staffRolesMap,
          [createdId]: {
            category: payload.staffCategory,
            ...(payload.customRoleLabel ? { label: payload.customRoleLabel } : {}),
          },
        };
        if (typeof (payload as { feesOfficer?: boolean }).feesOfficer === 'boolean') {
          contactPatch.feesOfficers = {
            ...feesOfficersMap,
            [createdId]: Boolean((payload as { feesOfficer?: boolean }).feesOfficer),
          };
        }
        await saveDoc('staff_contacts/main', contactPatch);
        await syncContactToAddressBook(entry).catch(() => {});
        await refetchStaffContacts();
        await syncClassTeacherAssignmentClient({
          schoolId: activeSchoolId,
          teacherId: createdId,
          trole: payload.trole,
          cgrade: payload.cgrade,
          assignedBy: profile?.id ?? null,
        }).catch(() => {});
      }
      setModalMode(null);
      setEditingTeacher(null);
      showSuccess(
        payload.trole === 'class' && payload.cgrade
          ? `Staff account created. Teacher's Workspace automatically activated for ${formatGradeLabel(payload.cgrade)}.`
          : 'Staff account created.'
      );
      setCopied(false);
      setOneTimeSecret({
        title: `Account created for ${payload.name}`,
        username: createdUsername || undefined,
        password: res.password ?? payload.password,
      });
      await loadTeachers();
    } catch (err) {
      showError(err);
    }
  };

  const handleEditTeacher = async (payload: {
    id: string;
    name: string;
    tsc: string;
    phone: string;
    trole: 'class' | 'subject';
    staffCategory: StaffRoleCategory;
    customRoleLabel?: string;
    feesOfficer?: boolean;
    cgrade: string | null;
    assign: Record<string, string[]>;
  }) => {
    if (!activeSchoolId) {
      showError('Select a school first.');
      return;
    }

    try {
      await callEdgeFunction('api', {
        action: 'update_teacher',
        id: payload.id,
        name: payload.name,
        tsc: payload.tsc || null,
        trole: payload.trole,
        cgrade: payload.cgrade,
        assign: payload.assign,
        school_id: activeSchoolId,
      });

      const editedEntry = buildAddressBookEntry({
        id: payload.id,
        username: editingTeacher?.username,
        name: payload.name,
        kind: 'staff',
        role: editingTeacher?.role || 'teacher',
        phone: payload.phone,
        email: getStaffContactField(staffContactDocs, 'emails', payload.id, editingTeacher?.username),
        tsc: payload.tsc,
        roleDetail: payload.customRoleLabel || payload.staffCategory,
        photo: editingTeacher?.photo,
      });

      await saveDoc('staff_contacts/main', {
        phones: { ...staffPhoneMap, [payload.id]: payload.phone || '' },
        ...(payload.tsc ? { tscs: { [payload.id]: payload.tsc } } : {}),
        addressBook: { [payload.id]: editedEntry },
        roles: {
          ...staffRolesMap,
          [payload.id]: {
            category: payload.staffCategory,
            ...(payload.customRoleLabel ? { label: payload.customRoleLabel } : {}),
          },
        },
        feesOfficers: {
          ...feesOfficersMap,
          [payload.id]: Boolean(payload.feesOfficer),
        },
      });
      await syncContactToAddressBook(editedEntry).catch(() => {});
      await refetchStaffContacts();
      await syncClassTeacherAssignmentClient({
        schoolId: activeSchoolId,
        teacherId: payload.id,
        trole: payload.trole,
        cgrade: payload.cgrade,
        assignedBy: profile?.id ?? null,
      }).catch(() => {});

      setModalMode(null);
      setEditingTeacher(null);
      showSuccess(
        payload.trole === 'class' && payload.cgrade
          ? `Staff details updated. Class-teacher workspace synced for ${formatGradeLabel(payload.cgrade)}.`
          : 'Staff details updated. Previous class-teacher access revoked.'
      );
      await loadTeachers();
    } catch (err) {
      showError(err);
    }
  };

  const handleSendStaffOtp = async () => {
    if (!resetTarget) return;
    setSendingOtp(true);
    try {
      const res = await sendPasswordResetOtp({
        scope: 'staff_reset',
        targetUserId: resetTarget.id,
        deliveryTarget: otpDelivery,
      });
      setOtpChallengeId(res.challengeId);
      setOtpMaskedEmail(res.maskedEmail);
      showSuccess(`6-digit OTP sent to ${res.maskedEmail}`);
    } catch (err) {
      showError(err);
    } finally {
      setSendingOtp(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPwd.length < 6) {
      showError('Password must be at least 6 characters.');
      return;
    }

    if (resetMode === 'otp') {
      if (!otpChallengeId) {
        showError('Send the 6-digit OTP code to email first.');
        return;
      }
      if (!/^\d{6}$/.test(otpCode.trim())) {
        showError('Enter the 6-digit OTP code from your email.');
        return;
      }

      setResetting(true);
      try {
        await verifyOtpAndResetPassword({
          challengeId: otpChallengeId,
          otp: otpCode.trim(),
          newPassword: resetPwd,
        });
        const targetName = resetTarget.name || resetTarget.username;
        const targetUsername = resetTarget.username;
        const revealed = resetPwd;

        setResetTarget(null);
        setResetPwd('');
        setOtpChallengeId(null);
        setOtpCode('');
        setCopied(false);
        setOneTimeSecret({
          title: `New password for ${targetName}`,
          username: targetUsername,
          password: revealed,
        });
        showSuccess(`Password reset via Email OTP for ${targetName}.`);
        await loadTeachers();
      } catch (err) {
        showError(err);
      } finally {
        setResetting(false);
      }
      return;
    }

    setResetting(true);
    try {
      const res = await callEdgeFunction<{ password?: string }>('api', {
        action: 'reset_password',
        id: resetTarget.id,
        password: resetPwd,
      });

      const revealed = res.password ?? resetPwd;
      const targetName = resetTarget.name || resetTarget.username;
      const targetUsername = resetTarget.username;

      setResetTarget(null);
      setResetPwd('');
      setCopied(false);
      setOneTimeSecret({
        title: `New password for ${targetName}`,
        username: targetUsername,
        password: revealed,
      });
      showSuccess(`Password reset for ${targetName}.`);
      await loadTeachers();
    } catch (err) {
      showError(err);
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmDefaultReset = async () => {
    if (!defaultResetTarget) return;
    const defaultPwd = getDefaultAccountPassword({
      role: defaultResetTarget.role,
      username: defaultResetTarget.username,
    });
    const targetName = defaultResetTarget.name || defaultResetTarget.username;
    const targetUsername = defaultResetTarget.username;
    setDefaultResetting(true);
    try {
      const res = await callEdgeFunction<{ password?: string }>('api', {
        action: 'reset_password',
        id: defaultResetTarget.id,
        password: defaultPwd,
      });
      setDefaultResetTarget(null);
      setCopied(false);
      setOneTimeSecret({
        title: `Default password set for ${targetName}`,
        username: targetUsername,
        password: res.password ?? defaultPwd,
      });
      showSuccess(`Account reset to default password for ${targetName}.`);
      await loadTeachers();
    } catch (err) {
      showError(err);
    } finally {
      setDefaultResetting(false);
    }
  };

  const handleRemoveTeacher = async (teacher: UserProfile) => {
    setRemovingId(teacher.id);
    try {
      await callEdgeFunction('api', {
        action: 'remove_teacher',
        id: teacher.id,
      });
      setRemoveTarget(null);
      showSuccess(`${teacher.name || teacher.username} removed.`);
      await loadTeachers();
    } catch (err) {
      showError(err);
    } finally {
      setRemovingId(null);
    }
  };

  const handleGrantRequest = async (req: PasswordRequestItem) => {
    setBusyReqId(req.id);
    try {
      const res = await callEdgeFunction<{
        password?: string;
        new_password?: string;
        temp_password?: string;
        pw?: string;
      }>('reset', {
        action: 'pwreq_grant',
        id: req.id,
      });

      const grantedPwd =
        res.password ?? res.new_password ?? res.temp_password ?? res.pw ?? '';

      if (grantedPwd) {
        setCopied(false);
        setOneTimeSecret({
          title: `New password for ${req.name || req.username}`,
          username: req.username,
          password: String(grantedPwd),
        });
      } else {
        showSuccess('Password reset request granted.');
      }

      await Promise.all([loadRequests(), loadTeachers()]);
    } catch (err) {
      showError(err);
    } finally {
      setBusyReqId(null);
    }
  };

  const handleDismissRequest = async (req: PasswordRequestItem) => {
    setBusyReqId(req.id);
    try {
      await callEdgeFunction('reset', {
        action: 'pwreq_dismiss',
        id: req.id,
      });
      showSuccess('Request dismissed.');
      await loadRequests();
    } catch (err) {
      showError(err);
    } finally {
      setBusyReqId(null);
    }
  };

  const handleCopySecret = async (secret: OneTimeSecret) => {
    const text = secret.username
      ? `Username: ${secret.username}\nPassword: ${secret.password}`
      : secret.password;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showError('Copy failed — please copy manually.');
    }
  };

  return (
    <M3PullToRefresh onRefresh={() => Promise.all([loadTeachers(), loadRequests()])}>
      <div className="space-y-4 pb-20 min-w-0">
        {/* 1. Summary Row */}
        <StatGrid>
          <StatTile
            icon={Users}
            label="Staff accounts"
            value={loadingStaff ? '—' : teachers.length}
          />
          <StatTile
            icon={GraduationCap}
            label="Class teachers"
            value={loadingStaff ? '—' : teachers.filter((t) => t.trole === 'class').length}
            gradientClass="bg-gradient-to-b from-[#118a58] to-[#0b6e47]"
          />
          <StatTile
            icon={KeyRound}
            label="Password requests"
            value={loadingRequests ? '—' : requests.length}
            delta={requests.length > 0 ? 'Pending' : undefined}
            deltaTone="ae"
            gradientClass="bg-gradient-to-b from-[#e5aa1d] to-[#b37000]"
          />
        </StatGrid>

        {/* TOP CARD: PASSWORD REQUESTS (/functions/v1/reset) */}
        <GlassCard as="section" padding="md" className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 rounded-[14px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] flex items-center justify-center shrink-0">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Password requests
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Grant generates a new temporary password to share once
                </p>
              </div>
            </div>

            <Pill tone={requests.length > 0 ? 'ae' : 'me'}>
              {requests.length} pending
            </Pill>
          </div>

          {loadingRequests ? (
            <Skeleton variant="listRow" count={2} />
          ) : requestsError ? (
            <QueryErrorBanner
              error={requestsError}
              title="Could not load password requests"
              onRetry={() => void loadRequests()}
            />
          ) : requests.length === 0 ? (
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              No pending password reset requests.
            </p>
          ) : (
            <div className="divide-y divide-[var(--mh-line)] rounded-[16px] border border-[var(--mh-line)] overflow-hidden">
              {requests.map((req) => {
                const busy = busyReqId === req.id;
                const dateLabel = req.created ? formatShortDate(req.created) : null;
                return (
                  <div
                    key={req.id}
                    className="p-3.5 bg-[var(--mh-bg)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-text)] break-words">
                        {req.name || req.username}
                      </p>
                      <p className="text-xs font-semibold text-[var(--mh-muted)] break-words">
                        {[
                          `@${req.username}`,
                          req.role || null,
                          dateLabel ? `Requested ${dateLabel}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end sm:shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismissRequest(req)}
                        className="btn-tonal !min-h-[44px] !px-3.5 text-xs flex-1 sm:flex-initial disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                      <SaveButton
                        type="button"
                        saving={busy}
                        idleLabel="Grant"
                        savingLabel="Granting..."
                        onClick={() => void handleGrantRequest(req)}
                        className="!min-h-[44px] !px-4 !rounded-[14px] !text-xs flex-1 sm:flex-initial"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>

        {/* [7] SIGNATORIES SECTION */}
        <SignatoryPadSection />

        {/* ACCOUNTS LIST */}
        <section className="space-y-3">
          <SectionHeader title={`Staff & teacher accounts (${teachers.length})`} className="!mt-2" />
          <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-muted)] flex flex-wrap items-center justify-between gap-2">
            <span>
              Rule: <strong className="text-[var(--mh-navy)] dark:text-slate-100">Only one Director of Studies (DOS) per school.</strong> The DOS creates and manages the school timetable and academic approvals.
            </span>
            {currentDosId && (
              <Pill tone="primary">
                Current DOS:{' '}
                {teachers.find((t) => t.id === currentDosId || t.username === currentDosId)?.name ||
                  currentDosId}
              </Pill>
            )}
          </div>

          {loadingStaff ? (
            <Skeleton variant="listRow" count={4} />
          ) : staffError ? (
            <QueryErrorBanner
              error={staffError}
              title="Could not load staff accounts"
              onRetry={() => void loadTeachers()}
            />
          ) : !activeSchoolId ? (
            <EmptyState
              icon={Users}
              title="No school selected"
              description="Select a school above to view and manage its staff."
            />
          ) : teachers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No staff found"
              description="Tap the + button to add teachers and support staff (manager, director, secretary, accountant, security)."
            />
          ) : (
            <ListStack>
              {teachers.map((t) => {
                const isSelf = t.id === profile?.id;
                const isClassTeacher = t.trole === 'class';
                const resolvedRole = resolveStaffCategoryAndLabel(t, staffRolesMap);
                const nonTeaching = isNonTeachingCategory(resolvedRole.category);
                const isDos =
                  dosIdSet.has(t.id) ||
                  dosIdSet.has(t.username) ||
                  String(t.trole ?? '').toLowerCase() === 'dos';
                const roleLabel = resolvedRole.label;
                const assignEntries = getAssignEntries(t);
                const photoUrl = getSafeBadgeUrl(t.photo);
                const defaultPwd = t.must_change === true;
                const isRemoving = removingId === t.id;

                return (
                  <GlassCard key={t.id} padding="none" className="!rounded-[20px] overflow-hidden min-w-0">
                    <article className="p-4 space-y-3 min-w-0">
                      {/* Identity Row */}
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="h-11 w-11 rounded-full bg-[var(--mh-me-bg)] border border-[var(--mh-line)] overflow-hidden flex items-center justify-center shrink-0">
                          {photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={t.name || t.username}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="font-[var(--font-head)] text-xs font-extrabold text-[var(--mh-primary)]">
                              {getInitials(t.name || t.username)}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words leading-snug">
                            {t.name || t.username}
                          </h4>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-semibold text-[var(--mh-muted)]">
                            <span className="num truncate max-w-full">@{t.username}</span>
                            {(t.tsc || getStaffContactField(staffContactDocs, 'tscs', t.id, t.username)) && (
                              <span className="num">
                                TSC {t.tsc || getStaffContactField(staffContactDocs, 'tscs', t.id, t.username)}
                              </span>
                            )}
                            {(staffPhoneMap[t.id] || staffPhoneMap[t.username]) && (
                              <span className="num">{staffPhoneMap[t.id] || staffPhoneMap[t.username]}</span>
                            )}
                            {(() => {
                              const emailVal =
                                (typeof (t as unknown as { recovery_email?: unknown }).recovery_email === 'string'
                                  ? String((t as unknown as { recovery_email?: unknown }).recovery_email)
                                  : '') || getStaffContactField(staffContactDocs, 'emails', t.id, t.username);
                              return emailVal ? <span className="truncate max-w-full">{emailVal}</span> : null;
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Status & Role Badges */}
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <Pill tone={isClassTeacher ? 'me' : nonTeaching ? 'ae' : 'neutral'}>
                          {roleLabel}
                        </Pill>
                        {isDos && <Pill tone="primary">DOS</Pill>}
                        {sigByUserId.has(t.id) && <Pill tone="ee">Signatory saved</Pill>}
                        <Pill tone={defaultPwd ? 'ae' : 'ee'}>
                          {defaultPwd ? 'Default password' : 'Own password set'}
                        </Pill>
                      </div>

                      {/* Grade / Subject Chips */}
                      {assignEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                          {assignEntries.map(({ grade, subjects }) => (
                            <span
                              key={grade}
                              className="inline-flex flex-wrap items-center gap-1.5 max-w-full px-2.5 py-1 rounded-[12px] bg-[var(--mh-bg)] border border-[var(--mh-line)] text-xs text-[var(--mh-text)]"
                            >
                              <strong className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] shrink-0">
                                {formatGradeLabel(grade)}
                              </strong>
                              <span className="num text-[11px] text-[var(--mh-muted)] break-words">
                                {subjects.length > 0 ? subjects.join(', ') : 'All'}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Bounded Card Action Strip */}
                      <div className="pt-3 border-t border-[var(--mh-line)] grid grid-cols-2 min-[520px]:flex min-[520px]:flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyDosId === t.id || isRemoving}
                          onClick={() => void handleToggleDos(t)}
                          className={`min-h-[44px] px-3 rounded-[14px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-60 min-w-0 ${
                            isDos
                              ? 'border-[var(--mh-primary)]/30 bg-[var(--mh-me-bg)] text-[var(--mh-primary)]'
                              : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {isDos ? 'DOS ✓' : currentDosId ? 'Replace DOS' : 'Make DOS'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => {
                            setEditingTeacher(t);
                            setModalMode('edit');
                          }}
                          className="btn-tonal !min-h-[44px] !px-3 text-xs inline-flex items-center justify-center gap-1.5 min-w-0"
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">Edit</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => {
                            setResetTarget(t);
                            setResetPwd(generateTempPassword());
                            setResetMode('direct');
                            setOtpChallengeId(null);
                            setOtpCode('');
                            setOtpMaskedEmail('');
                          }}
                          className="btn-tonal !min-h-[44px] !px-3 text-xs inline-flex items-center justify-center gap-1.5 min-w-0"
                        >
                          <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">Reset password</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRemoving || defaultResetting}
                          onClick={() => setDefaultResetTarget(t)}
                          className="btn-tonal !min-h-[44px] !px-3 text-xs inline-flex items-center justify-center gap-1.5 min-w-0 !bg-[var(--mh-ae-bg)] !text-[var(--mh-ae)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">Reset default</span>
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            disabled={isRemoving}
                            onClick={() => setRemoveTarget(t)}
                            aria-label={`Remove ${t.name || t.username}`}
                            className="min-h-[44px] px-3 rounded-[14px] border border-[var(--mh-be)]/25 bg-[var(--mh-be-bg)] text-xs font-extrabold font-[var(--font-head)] text-[var(--mh-be)] inline-flex items-center justify-center gap-1.5 min-w-0"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">Remove</span>
                          </button>
                        )}
                      </div>
                    </article>
                  </GlassCard>
                );
              })}
            </ListStack>
          )}
        </section>

        <Fab
          icon={UserPlus}
          label="Add staff"
          onClick={() => {
            setEditingTeacher(null);
            setModalMode('add');
          }}
        />

        {/* ADD / EDIT TEACHER & STAFF MODAL */}
        {modalMode && (
          <TeacherFormModal
            mode={modalMode}
            initialTeacher={modalMode === 'edit' ? editingTeacher : null}
            initialPhone={
              modalMode === 'edit' && editingTeacher
                ? staffPhoneMap[editingTeacher.id] ??
                  staffPhoneMap[editingTeacher.username] ??
                  ''
                : ''
            }
            initialStaffCategory={
              modalMode === 'edit' && editingTeacher
                ? (staffRolesMap[editingTeacher.id] ?? staffRolesMap[editingTeacher.username])?.category
                : undefined
            }
            initialCustomRoleLabel={
              modalMode === 'edit' && editingTeacher
                ? (staffRolesMap[editingTeacher.id] ?? staffRolesMap[editingTeacher.username])?.label ?? ''
                : ''
            }
            initialFeesOfficer={
              modalMode === 'edit' && editingTeacher
                ? Boolean(feesOfficersMap[editingTeacher.id] ?? feesOfficersMap[editingTeacher.username])
                : false
            }
            allTeachers={teachers}
            markDocs={markDocs}
            onClose={() => {
              setModalMode(null);
              setEditingTeacher(null);
            }}
            onSubmitAdd={handleAddTeacher}
            onSubmitEdit={handleEditTeacher}
          />
        )}

        <ConfirmSheet
          open={Boolean(removeTarget)}
          onClose={() => {
            if (!removingId) setRemoveTarget(null);
          }}
          onConfirm={() => {
            if (removeTarget) void handleRemoveTeacher(removeTarget);
          }}
          title="Remove teacher?"
          description={`Remove ${removeTarget?.name || removeTarget?.username || 'this teacher'} from staff?`}
          confirmLabel="Remove"
          destructive
          busy={Boolean(removingId)}
        />

        {/* RESET PASSWORD SHEET */}
        <Sheet
          open={Boolean(resetTarget)}
          onClose={() => {
            if (!resetting && !sendingOtp) {
              setResetTarget(null);
              setOtpChallengeId(null);
              setOtpCode('');
            }
          }}
          title="Reset password"
          subtitle={
            resetTarget
              ? `${resetTarget.name || resetTarget.username} (@${resetTarget.username})`
              : undefined
          }
        >
          {resetTarget && (
            <form onSubmit={handleResetPassword} className="space-y-4" noValidate>
              <div className="flex flex-wrap items-center gap-2">
                <Chip
                  selected={resetMode === 'direct'}
                  onClick={() => setResetMode('direct')}
                >
                  Temporary password
                </Chip>
                <Chip
                  selected={resetMode === 'otp'}
                  onClick={() => setResetMode('otp')}
                >
                  Email OTP verification
                </Chip>
              </div>

              {resetMode === 'otp' && (
                <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip
                      selected={otpDelivery === 'admin'}
                      onClick={() => {
                        setOtpDelivery('admin');
                        setOtpChallengeId(null);
                        setOtpCode('');
                      }}
                    >
                      Send OTP to my email
                    </Chip>
                    <Chip
                      selected={otpDelivery === 'staff'}
                      onClick={() => {
                        setOtpDelivery('staff');
                        setOtpChallengeId(null);
                        setOtpCode('');
                      }}
                    >
                      Send OTP to teacher&apos;s email
                    </Chip>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      {otpChallengeId
                        ? `6-digit code sent to ${otpMaskedEmail}`
                        : 'Request a 6-digit OTP email before setting the new password.'}
                    </p>
                    <button
                      type="button"
                      disabled={sendingOtp}
                      onClick={() => void handleSendStaffOtp()}
                      className="btn-tonal !min-h-[42px] !px-3.5 text-xs inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {sendingOtp
                          ? 'Sending...'
                          : otpChallengeId
                          ? 'Resend OTP'
                          : 'Send OTP'}
                      </span>
                    </button>
                  </div>

                  {otpChallengeId && (
                    <div className="space-y-1.5">
                      <label htmlFor="staff-otp-code" className="mh-label block">
                        6-digit email OTP
                      </label>
                      <input
                        id="staff-otp-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full num tracking-[0.3em] font-extrabold"
                      />
                    </div>
                  )}
                </div>
              )}

              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Set a new temporary password for{' '}
                <span className="font-bold text-[var(--mh-text)]">
                  {resetTarget.name || resetTarget.username}
                </span>{' '}
                (@{resetTarget.username}).
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  required
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  placeholder="New password"
                  className="flex-1 min-w-[160px] num"
                />
                <button
                  type="button"
                  onClick={() =>
                    setResetPwd(
                      getDefaultAccountPassword({
                        role: resetTarget.role,
                        username: resetTarget.username,
                      })
                    )
                  }
                  className="btn-tonal !min-h-[48px] !px-3 text-xs shrink-0 inline-flex items-center gap-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Default</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetPwd(generateTempPassword())}
                  className="btn-tonal !min-h-[48px] !px-3.5 text-xs shrink-0"
                >
                  Generate
                </button>
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => setResetTarget(null)}
                  className="btn-tonal !min-h-[48px] !px-4 text-sm disabled:opacity-50"
                >
                  Cancel
                </button>
                <SaveButton
                  type="submit"
                  saving={resetting}
                  idleLabel={resetMode === 'otp' ? 'Verify OTP & reset' : 'Reset password'}
                  savingLabel="Saving..."
                  className="!min-h-[48px] !px-5 text-sm"
                />
              </div>
            </form>
          )}
        </Sheet>

        {/* ONE-TIME PASSWORD SHEET */}
        <Sheet
          open={Boolean(oneTimeSecret)}
          onClose={() => setOneTimeSecret(null)}
          title={oneTimeSecret?.title}
          subtitle="Copy these credentials now. The password is shown only once."
        >
          {oneTimeSecret && (
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] p-4 space-y-2.5">
                {oneTimeSecret.username && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--mh-muted)]">Username</span>
                    <span className="num text-sm font-bold text-[var(--mh-text)] select-all">
                      {oneTimeSecret.username}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--mh-muted)]">Password</span>
                  <span className="num text-base font-extrabold text-[var(--mh-primary)] select-all">
                    {oneTimeSecret.password}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopySecret(oneTimeSecret)}
                  className="btn-tonal !min-h-[48px] !px-4 text-sm inline-flex items-center gap-1.5"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOneTimeSecret(null)}
                  className="btn-primary !min-h-[48px] !px-5 text-sm"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </Sheet>

        <ConfirmSheet
          open={Boolean(defaultResetTarget)}
          onClose={() => {
            if (!defaultResetting) setDefaultResetTarget(null);
          }}
          onConfirm={() => void handleConfirmDefaultReset()}
          title={`Reset ${defaultResetTarget?.name || defaultResetTarget?.username || 'account'} to default?`}
          description={
            defaultResetTarget
              ? `This immediately resets @${defaultResetTarget.username}'s password to the default (${getDefaultAccountPassword({
                  role: defaultResetTarget.role,
                  username: defaultResetTarget.username,
                })}). Share it once so they can sign in and set a new password.`
              : ''
          }
          confirmLabel="Reset to default"
          busy={defaultResetting}
        />
      </div>
    </M3PullToRefresh>
  );
}
