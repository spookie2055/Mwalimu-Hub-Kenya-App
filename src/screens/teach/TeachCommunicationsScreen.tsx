import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  BookUser,
  Check,
  CheckCheck,
  Eye,
  Mail,
  Megaphone,
  MessageSquare,
  MessageSquareText,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Trash2,
  User,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  Fab,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
  type PillTone,
} from '../../components/ui';
import { MpesaTopUpSheet, getWalletStatusUi } from '../../components/wallet/MpesaTopUpSheet';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatServerError, isSessionExpiredError } from '../../lib/errors';
import { formatShortDate, isNoticeRead, parseDateMs } from '../../lib/learnHelpers';
import { markNoticesAsRead, useReadReceiptsVersion } from '../../lib/readStateStore';
import { notifySessionExpired } from '../../lib/sessionEvents';
import {
  estimateSmsSegmentsDetail,
  fetchEffectiveSmsRate,
  normalizeKenyanPhone,
  sendBulkSms,
  type BulkSmsResult,
  type SmsAudienceGroup,
} from '../../lib/smsWallet';
import {
  fetchWalletStatusEdge,
  formatKes as formatSupabaseKes,
  type WalletTxnRecord,
} from '../../lib/walletBackend';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { getRoleInitials, resolveTeacherRoleLabel } from '../../lib/teacherRoleLabel';
import {
  formatGradeLabel,
  getAssignEntries,
  getLearnerIdFromPath,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord, UserProfile } from '../../types/app';

type MainTab = 'sms' | 'notices' | 'staffroom' | 'addressbook';
type CommAudience = 'teachers' | 'students' | 'grade' | 'one' | 'teacher';
type FilterAudience = 'all' | CommAudience;

function formatBubbleDayHeader(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (dStart === todayStart) return 'Today';
  if (dStart === todayStart - 86_400_000) return 'Yesterday';
  return d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
}

function formatBubbleTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' });
}

interface SmsRecipient {
  phone: string;
  name: string;
  group: 'parent' | 'teacher';
}

function getReadCount(b: Record<string, unknown>): number {
  if (Array.isArray(b.readBy)) return b.readBy.length;
  if (Array.isArray(b.read_by)) return b.read_by.length;
  if (b.reads && typeof b.reads === 'object') return Object.keys(b.reads as object).length;
  if (b.read && typeof b.read === 'object') return Object.keys(b.read as object).length;
  return 0;
}

function classifyAudience(b: Record<string, unknown>): CommAudience {
  const aud = String(b.aud ?? '').toLowerCase();
  const toType = String(b.toType ?? b.to_type ?? '').toLowerCase();
  if (aud === 'teachers' || aud === 'staff') return 'teachers';
  if (aud === 'teacher' || (aud === 'one' && toType === 'teacher')) return 'teacher';
  if (aud === 'grade') return 'grade';
  if (aud === 'one') return 'one';
  return 'students';
}

function formatAudienceBadge(b: Record<string, unknown>): {
  label: string;
  tone: PillTone;
} {
  const kind = classifyAudience(b);
  if (kind === 'teachers') {
    return { label: 'All teachers', tone: 'me' };
  }
  if (kind === 'teacher') {
    return {
      label: b.toName ? `Teacher: ${String(b.toName)}` : 'One teacher',
      tone: 'me',
    };
  }
  if (kind === 'grade') {
    return {
      label: b.grade ? formatGradeLabel(String(b.grade)) : 'Grade',
      tone: 'ae',
    };
  }
  if (kind === 'one') {
    return {
      label: b.toName ? `Learner: ${String(b.toName)}` : 'One learner',
      tone: 'ee',
    };
  }
  return { label: 'All learners', tone: 'me' };
}

function formatKes(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `KES ${rounded.toLocaleString('en-KE')}`;
}

const SMS_TEMPLATES: ReadonlyArray<{
  label: string;
  audience?: SmsAudienceGroup;
  text: string;
}> = [
  {
    label: 'Results out',
    audience: 'parents',
    text: 'Dear Parent, End of Term results are now published on Mwalimu Hub. Open the app to view performance and teacher feedback.',
  },
  {
    label: 'Closing day',
    audience: 'parents',
    text: 'Dear Parent, school closes this Friday at 11:00 AM. Kindly arrange timely pick-up for your child.',
  },
  {
    label: 'Fee reminder',
    audience: 'parents',
    text: 'Dear Parent, kindly clear any outstanding term fee balance before Friday. Thank you for your continued support.',
  },
  {
    label: 'Staff brief',
    audience: 'teachers',
    text: 'Dear Staff, please attend a short curriculum review briefing tomorrow at 7:45 AM in the staffroom.',
  },
];

export function TeachCommunicationsScreen({
  defaultTab,
}: {
  defaultTab?: MainTab;
} = {}) {
  const { profile, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const readVersion = useReadReceiptsVersion();

  const {
    docs: noticeDocs,
    loading: loadingNotices,
    error: noticesError,
    refetch,
  } = useDocs('notices');
  const {
    docs: chatDocs,
    loading: loadingChat,
    error: chatError,
    refetch: refetchChat,
  } = useDocs('chat');
  const { docs: schoolDocs } = useDocs('school');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: staffContactDocs, refetch: refetchStaffContacts } = useDocs('staff_contacts');
  const { docs: addressBookDocs, refetch: refetchAddressBook } = useDocs('address_book');
  const { docs: profileCompletionDocs } = useDocs('profile_completion');

  const headTeacher = isHeadTeacher(profile) || isPlatformAdmin;
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  const [mainTab, setMainTab] = useState<MainTab>(() => {
    const param = searchParams.get('tab');
    if (
      param === 'notices' ||
      param === 'staffroom' ||
      param === 'sms' ||
      param === 'addressbook'
    ) {
      return param;
    }
    return defaultTab ?? 'sms';
  });
  const [addressQuery, setAddressQuery] = useState('');
  const [addressFilter, setAddressFilter] = useState<'all' | 'staff' | 'learner'>('all');

  useEffect(() => {
    if (defaultTab && !searchParams.get('tab')) {
      setMainTab(defaultTab);
    }
  }, [defaultTab, searchParams]);

  // [UX] Collapsed Bulk SMS modal/sheet
  const [smsComposeOpen, setSmsComposeOpen] = useState(false);

  // [5] Notices read & detail modal + Staffroom chat state
  const [optimisticRead, setOptimisticRead] = useState<Set<string>>(() => new Set());
  const [selectedNotice, setSelectedNotice] =
    useState<DocRecord<Record<string, unknown>> | null>(null);
  const [staffChatInput, setStaffChatInput] = useState('');
  const [sendingStaffChat, setSendingStaffChat] = useState(false);
  const staffChatEndRef = useRef<HTMLDivElement | null>(null);

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [teachersError, setTeachersError] = useState<string | null>(null);

  const loadTeachers = useCallback(async () => {
    if (!activeSchoolId) {
      setTeachers([]);
      setTeachersError(null);
      return;
    }
    try {
      const rows = await fetchAllRows<UserProfile>((from, to) =>
        supabase
          .from('profiles')
          .select('*')
          .eq('school_id', activeSchoolId)
          .in('role', ['teacher', 'admin'])
          .range(from, to)
      );
      const sorted = [...rows].sort((a, b) =>
        (a.name || a.username).localeCompare(b.name || b.username)
      );
      setTeachers(sorted);
      setTeachersError(null);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setTeachersError(formatServerError(err));
    }
  }, [activeSchoolId]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  // Head Teacher Supabase Wallet & Bulk SMS State
  const [sbWalletBalanceKes, setSbWalletBalanceKes] = useState<number | null>(null);
  const [sbWalletTxns, setSbWalletTxns] = useState<WalletTxnRecord[]>([]);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [liveSmsUnitCostKes, setLiveSmsUnitCostKes] = useState<number>(0.8);
  const [activeSmsProviderName, setActiveSmsProviderName] = useState<string>("Africa's Talking");
  const [smsConfirmStep, setSmsConfirmStep] = useState(false);
  const [lastSmsOutcome, setLastSmsOutcome] = useState<BulkSmsResult | null>(null);

  const loadWallet = useCallback(async () => {
    if (!activeSchoolId || !headTeacher) {
      setSbWalletBalanceKes(null);
      setSbWalletTxns([]);
      return;
    }
    setWalletLoading(true);
    try {
      const [status, rateInfo] = await Promise.all([
        fetchWalletStatusEdge(
          isPlatformAdmin && activeSchoolId ? { school: activeSchoolId } : undefined
        ),
        fetchEffectiveSmsRate(activeSchoolId).catch(() => null),
      ]);
      setSbWalletBalanceKes(status.balance);
      setSbWalletTxns(status.recentTopups.length > 0 ? status.recentTopups : status.transactions);
      if (rateInfo) {
        setLiveSmsUnitCostKes(rateInfo.unitCostKes);
        setActiveSmsProviderName(rateInfo.activeProviderName);
      }
      setWalletError(null);
    } catch (err) {
      setWalletError(formatServerError(err));
    } finally {
      setWalletLoading(false);
    }
  }, [activeSchoolId, headTeacher, isPlatformAdmin]);

  useEffect(() => {
    if (mainTab === 'sms' && headTeacher) {
      void loadWallet();
    }
  }, [mainTab, headTeacher, loadWallet]);

  // Support ?text= prefill for portal/register SMS alerts
  const appliedPrefillRef = useRef<string | null>(null);
  useEffect(() => {
    const prefillText = searchParams.get('text');
    if (prefillText && appliedPrefillRef.current !== prefillText) {
      appliedPrefillRef.current = prefillText;
      setMainTab('sms');
      setSmsAudience('parents');
      setSmsMessage(prefillText);
      setSmsComposeOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('text');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Staff phones map from docs ('staff_contacts/main') merged with unified 'address_book/main'
  const staffPhoneMap = useMemo(() => {
    const out: Record<string, unknown> = {};
    const bookDoc =
      addressBookDocs.find((d) => d.path === 'address_book/main') ?? addressBookDocs[0];
    const bookEntries = bookDoc?.body?.entries;
    if (bookEntries && typeof bookEntries === 'object' && !Array.isArray(bookEntries)) {
      for (const [id, entry] of Object.entries(bookEntries as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        if (rec.phone) {
          out[id] = rec.phone;
          if (typeof rec.username === 'string' && rec.username) {
            out[rec.username] = rec.phone;
          }
        }
      }
    }
    const doc = staffContactDocs.find((d) => d.path === 'staff_contacts/main') ?? staffContactDocs[0];
    const rawPhones = doc?.body?.phones;
    if (rawPhones && typeof rawPhones === 'object') {
      Object.assign(out, rawPhones as Record<string, unknown>);
    }
    for (const pc of profileCompletionDocs) {
      const uid = pc.path.replace(/^profile_completion\/user_/, '').trim();
      const ph = typeof pc.body?.phone === 'string' ? pc.body.phone.trim() : '';
      if (uid && ph && !out[uid]) {
        out[uid] = ph;
      }
    }
    return out;
  }, [staffContactDocs, addressBookDocs, profileCompletionDocs]);

  // Active learners & parent phones
  const activeLearners = useMemo(() => {
    return learnerDocs
      .filter((d) => !isLearnerArchived(d.body))
      .map((d) => ({
        id: getLearnerIdFromPath(d.path, d.body),
        name: String(d.body?.name ?? 'Learner'),
        adm: String(d.body?.adm ?? ''),
        grade: formatGradeLabel(d.body?.grade ?? ''),
        parentPhoneRaw:
          d.body?.phone ?? d.body?.parentPhone ?? d.body?.parent_phone ?? '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [learnerDocs]);

  const addressBookEntries = useMemo(() => {
    type DirectoryContact = {
      id: string;
      name: string;
      kind: 'staff' | 'learner';
      roleLabel: string;
      phone: string;
      email: string;
      tsc: string;
      upi: string;
      county: string;
      photo: string;
      guardianName: string;
    };
    const map = new Map<string, DirectoryContact>();
    const upsert = (id: string, patch: Partial<DirectoryContact> & { name?: string; kind?: 'staff' | 'learner' }) => {
      if (!id) return;
      const existing = map.get(id);
      const next: DirectoryContact = existing ?? {
        id,
        name: patch.name?.trim() || 'Contact',
        kind: patch.kind ?? 'staff',
        roleLabel: '',
        phone: '',
        email: '',
        tsc: '',
        upi: '',
        county: '',
        photo: '',
        guardianName: '',
      };
      if (patch.name?.trim()) next.name = patch.name.trim();
      if (patch.kind) next.kind = patch.kind;
      if (patch.roleLabel?.trim()) next.roleLabel = patch.roleLabel.trim();
      if (patch.phone?.trim()) next.phone = patch.phone.trim();
      if (patch.email?.trim()) next.email = patch.email.trim();
      if (patch.tsc?.trim()) next.tsc = patch.tsc.trim();
      if (patch.upi?.trim()) next.upi = patch.upi.trim();
      if (patch.county?.trim()) next.county = patch.county.trim();
      if (patch.photo?.trim()) next.photo = patch.photo.trim();
      if (patch.guardianName?.trim()) next.guardianName = patch.guardianName.trim();
      map.set(id, next);
    };

    const staffDoc =
      staffContactDocs.find((d) => d.path === 'staff_contacts/main') ?? staffContactDocs[0];
    const phonesMap = (staffDoc?.body?.phones ?? {}) as Record<string, unknown>;
    const emailsMap = (staffDoc?.body?.emails ?? {}) as Record<string, unknown>;
    const tscsMap = (staffDoc?.body?.tscs ?? {}) as Record<string, unknown>;
    const countiesMap = (staffDoc?.body?.counties ?? {}) as Record<string, unknown>;

    for (const t of teachers) {
      upsert(t.id, {
        name: t.name || t.username,
        kind: 'staff',
        roleLabel: t.role === 'admin' ? 'Head Teacher' : t.cgrade ? `${formatGradeLabel(t.cgrade)} Teacher` : 'Staff',
        phone: String(phonesMap[t.id] ?? phonesMap[t.username] ?? ''),
        email: String(emailsMap[t.id] ?? emailsMap[t.username] ?? ''),
        tsc: String(tscsMap[t.id] ?? tscsMap[t.username] ?? t.tsc ?? ''),
        county: String(countiesMap[t.id] ?? countiesMap[t.username] ?? ''),
        photo: String(t.photo ?? ''),
      });
    }

    for (const d of learnerDocs) {
      if (isLearnerArchived(d.body)) continue;
      const lid = getLearnerIdFromPath(d.path, d.body);
      upsert(`learner_${lid}`, {
        name: String(d.body?.name ?? 'Learner'),
        kind: 'learner',
        roleLabel: formatGradeLabel(d.body?.grade ?? ''),
        phone: String(d.body?.phone ?? d.body?.parentPhone ?? d.body?.parent_phone ?? ''),
        email: String(d.body?.email ?? ''),
        upi: String(d.body?.upi ?? ''),
        county: String(d.body?.county ?? ''),
        photo: String(d.body?.photo ?? ''),
        guardianName: String(d.body?.guardian ?? ''),
      });
    }

    const bookDoc =
      addressBookDocs.find((d) => d.path === 'address_book/main') ?? addressBookDocs[0];
    const bookEntries = bookDoc?.body?.entries;
    if (bookEntries && typeof bookEntries === 'object' && !Array.isArray(bookEntries)) {
      for (const [id, raw] of Object.entries(bookEntries as Record<string, unknown>)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        upsert(id, {
          name: String(r.name ?? r.username ?? 'Contact'),
          kind: r.kind === 'learner' ? 'learner' : 'staff',
          roleLabel: String(r.roleDetail ?? r.role ?? ''),
          phone: String(r.phone ?? r.guardianPhone ?? ''),
          email: String(r.email ?? ''),
          tsc: String(r.tsc ?? ''),
          upi: String(r.upi ?? ''),
          county: String(r.county ?? ''),
          photo: String(r.photo ?? ''),
          guardianName: String(r.guardianName ?? r.emergencyContact ?? ''),
        });
      }
    }

    for (const pc of profileCompletionDocs) {
      const uid = pc.path.replace(/^profile_completion\/user_/, '').trim();
      if (!uid) continue;
      const b = (pc.body ?? {}) as Record<string, unknown>;
      const isLearnerPc = Boolean(b.kemisCode || b.upiOrTsc);
      upsert(uid, {
        name: String(b.fullName ?? ''),
        kind: isLearnerPc ? 'learner' : 'staff',
        roleLabel: String(b.roleDetail ?? ''),
        phone: String(b.phone ?? b.guardianPhone ?? ''),
        email: String(b.email ?? ''),
        tsc: String(b.tsc ?? ''),
        upi: String(b.upiOrTsc ?? ''),
        county: String(b.county ?? ''),
        photo: String(b.photo ?? ''),
        guardianName: String(b.guardianName ?? ''),
      });
    }

    const q = addressQuery.trim().toLowerCase();
    return Array.from(map.values())
      .filter((item) => {
        if (addressFilter !== 'all' && item.kind !== addressFilter) return false;
        if (!q) return true;
        return [item.name, item.roleLabel, item.phone, item.email, item.tsc, item.upi, item.county, item.guardianName]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [addressBookDocs, staffContactDocs, profileCompletionDocs, teachers, learnerDocs, addressQuery, addressFilter]);

  const gradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };
    activeLearners.forEach((l) => add(l.grade));
    assignEntries.forEach((e) => add(e.grade));
    [
      'Grade 1',
      'Grade 2',
      'Grade 3',
      'Grade 4',
      'Grade 5',
      'Grade 6',
      'Grade 7',
      'Grade 8',
      'Grade 9',
    ].forEach(add);
    return sortGrades(Array.from(map.values()));
  }, [activeLearners, assignEntries]);

  // SMS compose state (supports one contact or bulk groups)
  const [smsAudience, setSmsAudience] = useState<SmsAudienceGroup>('parents');
  const [smsGradeFilter, setSmsGradeFilter] = useState<string>('all');
  const [smsSingleQuery, setSmsSingleQuery] = useState('');
  const [smsSinglePhone, setSmsSinglePhone] = useState('');
  const [smsSingleName, setSmsSingleName] = useState('');
  const [smsSingleGroup, setSmsSingleGroup] = useState<'parent' | 'teacher'>('parent');
  const [smsMessage, setSmsMessage] = useState('');
  const [smsSending, setSmsSending] = useState(false);

  const parentPool = useMemo(() => {
    const scoped =
      smsGradeFilter === 'all'
        ? activeLearners
        : activeLearners.filter(
            (l) => normalizeGradeKey(l.grade) === normalizeGradeKey(smsGradeFilter)
          );
    const seen = new Map<string, SmsRecipient>();
    let missingCount = 0;
    for (const l of scoped) {
      const e164 = normalizeKenyanPhone(l.parentPhoneRaw);
      if (!e164) {
        missingCount += 1;
        continue;
      }
      if (!seen.has(e164)) {
        seen.set(e164, {
          phone: e164,
          name: `${l.name}'s parent`,
          group: 'parent',
        });
      }
    }
    return { valid: Array.from(seen.values()), missingCount, totalScoped: scoped.length };
  }, [activeLearners, smsGradeFilter]);

  const teacherPool = useMemo(() => {
    const seen = new Map<string, SmsRecipient>();
    let missingCount = 0;
    for (const t of teachers) {
      const rawPhone =
        (t as unknown as { phone?: unknown }).phone ??
        staffPhoneMap[t.id] ??
        staffPhoneMap[t.username];
      const e164 = normalizeKenyanPhone(rawPhone);
      if (!e164) {
        missingCount += 1;
        continue;
      }
      if (!seen.has(e164)) {
        seen.set(e164, {
          phone: e164,
          name: t.name || t.username,
          group: 'teacher',
        });
      }
    }
    return { valid: Array.from(seen.values()), missingCount, totalScoped: teachers.length };
  }, [teachers, staffPhoneMap]);

  const allPool = useMemo(() => {
    const seen = new Map<string, SmsRecipient>();
    for (const r of parentPool.valid) seen.set(r.phone, r);
    for (const r of teacherPool.valid) {
      if (!seen.has(r.phone)) seen.set(r.phone, r);
    }
    return {
      valid: Array.from(seen.values()),
      missingCount: parentPool.missingCount + teacherPool.missingCount,
    };
  }, [parentPool, teacherPool]);

  const allSchoolContactsForSms = useMemo(() => {
    const seen = new Map<string, SmsRecipient>();
    for (const l of activeLearners) {
      const e164 = normalizeKenyanPhone(l.parentPhoneRaw);
      if (e164 && !seen.has(e164)) {
        seen.set(e164, {
          phone: e164,
          name: `${l.name}'s parent`,
          group: 'parent',
        });
      }
    }
    for (const r of teacherPool.valid) {
      if (!seen.has(r.phone)) seen.set(r.phone, r);
    }
    return Array.from(seen.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [activeLearners, teacherPool.valid]);

  const filteredSingleContacts = useMemo(() => {
    const q = smsSingleQuery.trim().toLowerCase();
    if (!q) return allSchoolContactsForSms.slice(0, 8);
    const digits = q.replace(/\D/g, '');
    return allSchoolContactsForSms
      .filter((c) => {
        const nameMatch = (c.name || '').toLowerCase().includes(q);
        const phoneMatch =
          c.phone.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.includes(digits));
        return nameMatch || phoneMatch;
      })
      .slice(0, 8);
  }, [allSchoolContactsForSms, smsSingleQuery]);

  const normalizedSinglePhone = useMemo(
    () => normalizeKenyanPhone(smsSinglePhone),
    [smsSinglePhone]
  );

  const singleRecipients = useMemo<SmsRecipient[]>(
    () =>
      normalizedSinglePhone
        ? [
            {
              phone: normalizedSinglePhone,
              name: smsSingleName.trim() || normalizedSinglePhone,
              group: smsSingleGroup,
            },
          ]
        : [],
    [normalizedSinglePhone, smsSingleName, smsSingleGroup]
  );

  const openSingleSmsComposer = useCallback(
    (contact?: { phone: string; name?: string; group?: 'parent' | 'teacher' }) => {
      setMainTab('sms');
      setSmsAudience('single');
      setSmsConfirmStep(false);
      setLastSmsOutcome(null);
      if (contact) {
        const normalized = normalizeKenyanPhone(contact.phone);
        setSmsSinglePhone(normalized || contact.phone);
        setSmsSingleName(contact.name || '');
        setSmsSingleGroup(contact.group || 'parent');
        setSmsSingleQuery('');
      }
      setSmsComposeOpen(true);
    },
    []
  );

  const activeSmsRecipients =
    smsAudience === 'single'
      ? singleRecipients
      : smsAudience === 'parents'
      ? parentPool.valid
      : smsAudience === 'teachers'
      ? teacherPool.valid
      : allPool.valid;

  const missingSmsPhonesCount =
    smsAudience === 'single'
      ? 0
      : smsAudience === 'parents'
      ? parentPool.missingCount
      : smsAudience === 'teachers'
      ? teacherPool.missingCount
      : allPool.missingCount;

  const unitCostKes = liveSmsUnitCostKes;
  const walletBalanceKes = sbWalletBalanceKes ?? 0;
  const smsSegmentDetail = useMemo(() => estimateSmsSegmentsDetail(smsMessage), [smsMessage]);
  const smsSegments = smsSegmentDetail.segments;
  const estimatedSmsCostKes =
    Math.round(activeSmsRecipients.length * smsSegments * unitCostKes * 100) / 100;
  const estimatedRemainingKes = Math.round((walletBalanceKes - estimatedSmsCostKes) * 100) / 100;
  const shortfallKes = headTeacher
    ? Math.max(0, Math.ceil((estimatedSmsCostKes - walletBalanceKes) * 100) / 100)
    : 0;

  // Collapsed Top-Up Modal state (Head Teacher only)
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpInitialAmount, setTopUpInitialAmount] = useState<number | undefined>(undefined);

  const openTopUpSheet = (initialAmount?: number) => {
    if (!headTeacher) return;
    setTopUpInitialAmount(
      initialAmount && initialAmount >= 1 ? Math.ceil(initialAmount) : undefined
    );
    setTopUpOpen(true);
  };

  const handleSendBulkSms = async (e: FormEvent) => {
    e.preventDefault();
    if (!smsMessage.trim()) {
      showError('Write an SMS message first.');
      return;
    }
    if (activeSmsRecipients.length === 0) {
      showError(
        smsAudience === 'single'
          ? 'Select a contact or enter a valid phone number first.'
          : 'No valid phone numbers found for the selected audience.'
      );
      return;
    }
    if (headTeacher && estimatedSmsCostKes > walletBalanceKes) {
      showError(
        `Top up KSh ${shortfallKes.toFixed(2)} to send this SMS (KSh ${estimatedSmsCostKes.toFixed(2)} needed).`
      );
      openTopUpSheet(Math.max(100, shortfallKes));
      return;
    }

    // Require explicit pre-send confirmation before submitting
    if (!smsConfirmStep) {
      setLastSmsOutcome(null);
      setSmsConfirmStep(true);
      return;
    }

    setSmsSending(true);
    setLastSmsOutcome(null);
    try {
      const res = await sendBulkSms({
        audience: smsAudience,
        gradeLabel:
          smsAudience === 'parents' && smsGradeFilter !== 'all' ? smsGradeFilter : undefined,
        recipients: activeSmsRecipients,
        message: smsMessage.trim(),
        schoolId: activeSchoolId,
      });
      setLastSmsOutcome(res);
      setSmsConfirmStep(false);

      if (res.acceptanceUncertain || res.pendingReconciliation) {
        showError(
          res.message ||
            'Gateway timed out. Status is pending reconciliation — do not retry automatically.'
        );
      } else if (res.simulationMode) {
        showError(
          res.message ||
            'Provider responded in simulation mode. No real SMS was sent and wallet was not charged.'
        );
      } else {
        const singleTarget =
          smsAudience === 'single'
            ? smsSingleName.trim() || normalizedSinglePhone || 'contact'
            : null;
        showSuccess(
          singleTarget
            ? `Sent SMS to ${singleTarget} (${res.totalSegments ?? res.segments} unit(s)) via ${res.providerName || activeSmsProviderName}. Charged KSh ${res.chargedKes.toFixed(2)}.`
            : `Submitted ${res.sentCount} SMS (${res.totalSegments ?? res.segments} unit(s)) via ${res.providerName || activeSmsProviderName}. Charged KSh ${res.chargedKes.toFixed(2)}.`
        );
        setSmsMessage('');
      }
      await loadWallet();
    } catch (err) {
      setSmsConfirmStep(false);
      showError(err);
    } finally {
      setSmsSending(false);
    }
  };

  // In-app Notices state
  const [audienceFilter, setAudienceFilter] = useState<FilterAudience>('all');
  const [onlyMine, setOnlyMine] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [aud, setAud] = useState<CommAudience>('teachers');
  const [targetGrade, setTargetGrade] = useState('');
  const [targetLearnerId, setTargetLearnerId] = useState('');
  const [targetTeacherId, setTargetTeacherId] = useState('');
  const [recipientQuery, setRecipientQuery] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

  const teacherChoices = useMemo(() => {
    return teachers
      .filter((t) => t.id !== profile?.id)
      .map((t) => ({
        id: t.id,
        name: t.name || t.username,
        username: t.username,
        roleLabel:
          t.role === 'admin'
            ? 'Head Teacher'
            : t.trole === 'class'
            ? `Class Teacher${t.cgrade ? ` (${formatGradeLabel(t.cgrade)})` : ''}`
            : 'Subject Teacher',
      }));
  }, [teachers, profile?.id]);

  const filteredLearners = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) return activeLearners.slice(0, 60);
    return activeLearners
      .filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          l.adm.toLowerCase().includes(q) ||
          l.grade.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [activeLearners, recipientQuery]);

  const filteredTeachers = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) return teacherChoices;
    return teacherChoices.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.username.toLowerCase().includes(q) ||
        t.roleLabel.toLowerCase().includes(q)
    );
  }, [teacherChoices, recipientQuery]);

  const sentMessages = useMemo(() => {
    return [...noticeDocs]
      .filter((doc) => {
        const b = doc.body ?? {};
        if (onlyMine && b.by !== profile?.id) return false;
        if (audienceFilter === 'all') return true;
        return classifyAudience(b) === audienceFilter;
      })
      .sort((a, b) => {
        const ta = parseDateMs(a.body?.ts ?? a.body?.created_at ?? a.body?.date) ?? 0;
        const tb = parseDateMs(b.body?.ts ?? b.body?.created_at ?? b.body?.date) ?? 0;
        return tb - ta;
      });
  }, [noticeDocs, audienceFilter, onlyMine, profile?.id]);

  const openCompose = (initialAud: CommAudience = 'teachers') => {
    setAud(initialAud);
    setTargetGrade(gradeOptions[0] ?? 'Grade 4');
    setRecipientQuery('');
    setTargetLearnerId(activeLearners[0]?.id ?? '');
    setTargetTeacherId(teacherChoices[0]?.id ?? '');
    setTitle('');
    setText('');
    setComposeOpen(true);
  };

  const handleAudienceSwitch = (next: CommAudience) => {
    setAud(next);
    setRecipientQuery('');
    if (next === 'one' && !targetLearnerId && activeLearners.length > 0) {
      setTargetLearnerId(activeLearners[0].id);
    }
    if (next === 'teacher' && !targetTeacherId && teacherChoices.length > 0) {
      setTargetTeacherId(teacherChoices[0].id);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    if (!title.trim() || !text.trim()) {
      showError('Enter both a subject and message.');
      return;
    }
    if (aud === 'grade' && !targetGrade) {
      showError('Select a grade.');
      return;
    }
    if (aud === 'one' && !targetLearnerId) {
      showError('Select a learner.');
      return;
    }
    if (aud === 'teacher' && !targetTeacherId) {
      showError('Select a teacher.');
      return;
    }

    setSending(true);
    try {
      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      let toId: string | null = null;
      let toName: string | null = null;
      let toType: 'learner' | 'teacher' | null = null;

      if (aud === 'one') {
        const chosen = activeLearners.find((l) => l.id === targetLearnerId);
        toId = targetLearnerId;
        toName = chosen ? `${chosen.name}${chosen.adm ? ` (${chosen.adm})` : ''}` : null;
        toType = 'learner';
      } else if (aud === 'teacher') {
        const chosen = teacherChoices.find((t) => t.id === targetTeacherId);
        toId = targetTeacherId;
        toName = chosen?.name ?? null;
        toType = 'teacher';
      }

      const senderProf =
        teachers.find((t) => t.id === profile.id) ?? (profile as unknown as UserProfile);
      const roleLabel = resolveTeacherRoleLabel(senderProf, dosIdSet, profile.role);

      await saveDoc(`notices/ntc_${uid}`, {
        title: title.trim(),
        text: text.trim(),
        aud,
        grade: aud === 'grade' ? targetGrade : null,
        to: toId,
        toName,
        toType,
        by: profile.id,
        byName: profile.name || profile.username,
        byRoleLabel: roleLabel,
        role: profile.role,
        ts: Date.now(),
      });

      showSuccess('Message sent.');
      setComposeOpen(false);
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setSending(false);
    }
  };

  const handleConfirmDelete = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!activeSchoolId) return;
    setDeletingPath(doc.path);
    const snapshot = { ...(doc.body ?? {}) };
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', doc.path);
      if (error) throw error;
      setDeleteTarget(null);
      showSuccess('Message deleted.', {
        actionLabel: 'Undo',
        onAction: () => {
          void saveDoc(doc.path, snapshot)
            .then(() => {
              void refetch();
              void refetchChat();
            })
            .then(() => showSuccess('Message restored.'))
            .catch(showError);
        },
      });
      await Promise.all([refetch(), refetchChat()]);
    } catch (err) {
      showError(err);
    } finally {
      setDeletingPath(null);
    }
  };

  const totalReads = useMemo(
    () => sentMessages.reduce((sum, doc) => sum + getReadCount(doc.body ?? {}), 0),
    [sentMessages]
  );

  // [5] Map teachers & DOS for strictly role-labeled teacher messages
  const dosIdSet = useMemo(() => {
    const sb = schoolDocs.find((d) => d.path === 'school/settings')?.body ?? {};
    const set = new Set<string>();
    if (typeof sb.dos === 'string' && sb.dos.trim()) set.add(sb.dos.trim());
    if (Array.isArray(sb.dosIds)) sb.dosIds.forEach((v) => v && set.add(String(v)));
    return set;
  }, [schoolDocs]);

  const teacherMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const t of teachers) map.set(t.id, t);
    return map;
  }, [teachers]);

  const getRoleLabelForDoc = useCallback(
    (b: Record<string, unknown>): string => {
      const byId = String(b.by ?? b.senderId ?? '');
      const prof = teacherMap.get(byId);
      if (typeof b.byRoleLabel === 'string' && b.byRoleLabel.trim()) return b.byRoleLabel;
      return resolveTeacherRoleLabel(prof, dosIdSet, b.role);
    },
    [teacherMap, dosIdSet]
  );

  // [UX] Mark notice read immediately when tapped
  const handleOpenNotice = async (doc: DocRecord<Record<string, unknown>>) => {
    setSelectedNotice(doc);
    const alreadyRead =
      readVersion >= 0 && isNoticeRead(doc, profile, optimisticRead);
    if (alreadyRead) return;

    setOptimisticRead((prev) => {
      const next = new Set(prev);
      next.add(doc.path);
      return next;
    });
    void markNoticesAsRead(profile?.id, [doc]);

    try {
      const { error } = await supabase.rpc('mark_read', { p_notice: doc.path });
      if (error) throw error;
      void refetch();
    } catch {
      // Non-blocking
    }
  };

  // Group notices by day (oldest->newest in Google Messages stream)
  const groupedNoticeDays = useMemo(() => {
    const chronological = [...sentMessages].reverse();
    const groups: Array<{ day: string; items: DocRecord<Record<string, unknown>>[] }> = [];
    for (const doc of chronological) {
      const ms = parseDateMs(doc.body?.ts ?? doc.body?.created_at ?? doc.body?.date) ?? Date.now();
      const dayLabel = formatBubbleDayHeader(ms);
      const last = groups[groups.length - 1];
      if (!last || last.day !== dayLabel) groups.push({ day: dayLabel, items: [doc] });
      else last.items.push(doc);
    }
    return groups;
  }, [sentMessages]);

  // Staffroom messages grouped by day
  const staffMessages = useMemo(() => {
    return [...chatDocs]
      .filter((d) => d.body?.cid === 'staff')
      .sort((a, b) => {
        const ta = parseDateMs(a.body?.ts ?? a.body?.created_at) ?? 0;
        const tb = parseDateMs(b.body?.ts ?? b.body?.created_at) ?? 0;
        return ta - tb;
      });
  }, [chatDocs]);

  const groupedStaffDays = useMemo(() => {
    const groups: Array<{ day: string; items: DocRecord<Record<string, unknown>>[] }> = [];
    for (const doc of staffMessages) {
      const ms = parseDateMs(doc.body?.ts ?? doc.body?.created_at) ?? Date.now();
      const dayLabel = formatBubbleDayHeader(ms);
      const last = groups[groups.length - 1];
      if (!last || last.day !== dayLabel) groups.push({ day: dayLabel, items: [doc] });
      else last.items.push(doc);
    }
    return groups;
  }, [staffMessages]);

  useEffect(() => {
    if (mainTab === 'staffroom') {
      staffChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [mainTab, staffMessages.length]);

  const handleSendStaffChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const trimmed = staffChatInput.trim();
    if (!trimmed) return;

    setSendingStaffChat(true);
    try {
      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const senderProf =
        teachers.find((t) => t.id === profile.id) ?? (profile as unknown as UserProfile);
      const roleLabel = resolveTeacherRoleLabel(senderProf, dosIdSet, profile.role);

      await saveDoc(`chat/msg_${uid}`, {
        cid: 'staff',
        text: trimmed,
        by: profile.id,
        byRoleLabel: roleLabel,
        role: profile.role,
        ts: Date.now(),
      });
      setStaffChatInput('');
      await refetchChat();
    } catch (err) {
      showError(err);
    } finally {
      setSendingStaffChat(false);
    }
  };

  return (
    <M3PullToRefresh
      onRefresh={() =>
        Promise.all([refetch(), refetchChat(), refetchStaffContacts(), loadTeachers(), loadWallet()])
      }
    >
      <div className="space-y-4 pb-24">
        {/* [5] Unified 4-Tab Segmented Switcher: Bulk SMS | Notices | Staffroom | Address Book */}
        <div
          className="glass p-1.5 rounded-[20px] grid grid-cols-2 sm:grid-cols-4 gap-1.5"
          role="tablist"
          aria-label="Communication channels"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'sms'}
            onClick={() => setMainTab('sms')}
            className={`min-h-[46px] px-2.5 rounded-[15px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
              mainTab === 'sms'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)] hover:text-[var(--mh-text)]'
            }`}
            style={{ fontFamily: 'var(--font-head)' }}
          >
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">SMS</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'notices'}
            onClick={() => setMainTab('notices')}
            className={`min-h-[46px] px-2.5 rounded-[15px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
              mainTab === 'notices'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)] hover:text-[var(--mh-text)]'
            }`}
            style={{ fontFamily: 'var(--font-head)' }}
          >
            <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Notices</span>
            <span
              className={`num px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                mainTab === 'notices'
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--mh-bg-2)] dark:bg-white/10 text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
              }`}
            >
              {sentMessages.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'staffroom'}
            onClick={() => setMainTab('staffroom')}
            className={`min-h-[46px] px-2.5 rounded-[15px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
              mainTab === 'staffroom'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)] hover:text-[var(--mh-text)]'
            }`}
            style={{ fontFamily: 'var(--font-head)' }}
          >
            <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Staffroom</span>
            <span
              className={`num px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                mainTab === 'staffroom'
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--mh-bg-2)] dark:bg-white/10 text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
              }`}
            >
              {staffMessages.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'addressbook'}
            onClick={() => setMainTab('addressbook')}
            className={`min-h-[46px] px-2.5 rounded-[15px] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
              mainTab === 'addressbook'
                ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                : 'text-[var(--mh-muted)] hover:text-[var(--mh-text)]'
            }`}
            style={{ fontFamily: 'var(--font-head)' }}
          >
            <BookUser className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Address Book</span>
          </button>
        </div>

        {mainTab === 'sms' ? (
          <div className="space-y-4">
            {headTeacher && walletError && (
              <QueryErrorBanner
                error={walletError}
                title="Could not load school wallet"
                onRetry={() => void loadWallet()}
              />
            )}

            {/* Head Teacher Only School Wallet Card (strictly hidden for teachers & non-head staff) */}
            {headTeacher && (
              <GlassCard className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-12 w-12 rounded-[16px] bg-gradient-to-b from-[var(--mh-primary-2)] to-[var(--mh-primary)] text-white flex items-center justify-center shrink-0 shadow-[var(--mh-shadow-sm)]">
                      <Wallet className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="mh-label">School Wallet Balance</p>
                      <p className="num text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {walletLoading && sbWalletBalanceKes === null
                          ? '—'
                          : formatSupabaseKes(walletBalanceKes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to="/teach/wallet"
                      className="btn-tonal !min-h-[44px] !px-3.5 !text-xs inline-flex items-center gap-1"
                    >
                      <span>Ledger</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => openTopUpSheet()}
                      className="btn-primary !min-h-[44px] !px-4 !text-xs inline-flex items-center gap-1.5"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Top up with M-Pesa</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-[var(--mh-line)] rounded-[16px] bg-[var(--mh-bg)]/80 dark:bg-white/5 border border-[var(--mh-line)] py-2.5 text-center">
                  <div className="px-2 min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                      Rate
                    </p>
                    <p className="num text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5 truncate">
                      {unitCostKes} KES/SMS
                    </p>
                  </div>
                  <div className="px-2 min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                      Ready
                    </p>
                    <p className="num text-xs sm:text-sm font-extrabold text-[var(--mh-ee)] mt-0.5 truncate">
                      ~{Math.floor(walletBalanceKes / Math.max(0.01, unitCostKes)).toLocaleString('en-KE')} SMS
                    </p>
                  </div>
                  <div className="px-2 min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                      Billing
                    </p>
                    <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5 truncate">
                      Verified ledger
                    </p>
                  </div>
                </div>
              </GlassCard>
            )}

            {/* [UX] Collapsed Send SMS Trigger Bar (supports single contact or bulk) */}
            <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Send SMS
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Message one contact or broadcast to parents, teachers, or everyone.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openSingleSmsComposer()}
                  className="btn-tonal !min-h-[46px] !px-3.5 text-xs inline-flex items-center gap-1.5"
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                  <span>One Contact</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (smsAudience === 'single') setSmsAudience('parents');
                    setSmsConfirmStep(false);
                    setSmsComposeOpen(true);
                  }}
                  className="btn-primary !min-h-[46px] !px-4 text-xs inline-flex items-center gap-1.5"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Bulk SMS</span>
                </button>
              </div>
            </GlassCard>

            {/* Head Teacher Only Wallet & SMS History */}
            {headTeacher && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h3 className="mh-label">Recent Wallet Transactions</h3>
                  <button
                    type="button"
                    onClick={() => void loadWallet()}
                    className="min-h-[40px] px-2.5 rounded-[12px] text-xs font-bold text-[var(--mh-primary)] inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${walletLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {walletLoading && sbWalletTxns.length === 0 ? (
                  <Skeleton variant="listRow" count={3} />
                ) : sbWalletTxns.length === 0 ? (
                  <EmptyState
                    icon={Wallet}
                    title="No wallet transactions yet"
                    description="Tap Top up with M-Pesa above to add funds to your school wallet."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {sbWalletTxns.slice(0, 12).map((tx) => {
                      const statusUi = getWalletStatusUi(tx.status);
                      return (
                        <GlassCard key={tx.id || `${tx.createdAtMs}-${tx.phoneMasked}`}>
                          <div className="flex items-start gap-3">
                            <span className="h-10 w-10 rounded-[14px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                              <Smartphone className="h-4 w-4" aria-hidden="true" />
                            </span>

                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                                {tx.phoneMasked}
                                {tx.ref ? ` · ${tx.ref}` : ''}
                              </p>
                              <p className="text-xs text-[var(--mh-muted)] mt-0.5 num flex flex-wrap items-center gap-x-2">
                                <span>M-Pesa</span>
                                <span>{formatShortDate(tx.createdAtMs)}</span>
                                {tx.receipt && (
                                  <span className="inline-flex items-center gap-1 font-bold text-[var(--mh-ee)]">
                                    <Receipt className="h-3 w-3" aria-hidden="true" />
                                    {tx.receipt}
                                  </span>
                                )}
                              </p>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              <p className="num text-sm font-extrabold font-[var(--font-head)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                {formatSupabaseKes(tx.amountKes)}
                              </p>
                              <Pill tone={statusUi.tone}>{statusUi.label}</Pill>
                            </div>
                          </div>
                        </GlassCard>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        ) : mainTab === 'notices' ? (
          <>
            {/* One row of filter chips */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar max-w-full">
                {(
                  [
                    { id: 'all', label: 'All sent' },
                    { id: 'teachers', label: 'All teachers' },
                    { id: 'students', label: 'All learners' },
                    { id: 'grade', label: 'Grade' },
                    { id: 'one', label: 'One learner' },
                    { id: 'teacher', label: 'One teacher' },
                  ] as const
                ).map((tab) => (
                  <Chip
                    key={tab.id}
                    selected={audienceFilter === tab.id}
                    onClick={() => setAudienceFilter(tab.id)}
                  >
                    {tab.label}
                  </Chip>
                ))}
              </div>

              <label className="min-h-[48px] inline-flex items-center gap-2 text-xs font-bold text-[var(--mh-muted)] cursor-pointer px-1 shrink-0">
                <input
                  type="checkbox"
                  checked={onlyMine}
                  onChange={(e) => setOnlyMine(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0029b7]"
                />
                <span>Sent by me only</span>
              </label>
            </div>

            {/* Summary row */}
            <StatGrid>
              <StatTile icon={Megaphone} label="Notices" value={sentMessages.length} />
              <StatTile
                icon={Eye}
                label="Read receipts"
                value={totalReads}
                gradientClass="bg-gradient-to-b from-[#178b5c] to-[#0b6e47]"
              />
              <StatTile
                icon={Users}
                label="Staff recipients"
                value={teacherChoices.length}
                gradientClass="bg-gradient-to-b from-[#233a99] to-[#0d1b5e]"
              />
            </StatGrid>

            {(noticesError || teachersError) && (
              <QueryErrorBanner
                error={noticesError ?? teachersError}
                title="Could not load communications"
                onRetry={() => {
                  void refetch();
                  void loadTeachers();
                }}
              />
            )}

            {/* [5] Google Messages-style Day-Grouped Notices Stream with Sent / Delivered / Read Ticks */}
            {loadingNotices ? (
              <Skeleton variant="listRow" count={4} />
            ) : noticesError && sentMessages.length === 0 ? null : sentMessages.length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title="No notices yet"
                description="Tap + to send a notice to teachers, learners, or a specific grade."
              />
            ) : (
              <GlassCard padding="md" className="space-y-4">
                {groupedNoticeDays.map((group) => (
                  <div key={group.day} className="space-y-3">
                    <div className="flex justify-center">
                      <span className="px-3 py-0.5 rounded-full bg-[var(--mh-bg-2)] text-[11px] font-bold text-[var(--mh-muted)]">
                        {group.day}
                      </span>
                    </div>

                    {group.items.map((doc) => {
                      const b = doc.body ?? {};
                      const badge = formatAudienceBadge(b);
                      const isMine = b.by === profile?.id;
                      const readByMe = isNoticeRead(doc, profile, optimisticRead);
                      const readCount = getReadCount(b);
                      const isReadStatus = readCount > 0 || (readByMe && !isMine);
                      const canDelete = headTeacher || isMine;
                      const isDeleting = deletingPath === doc.path;
                      const ms = parseDateMs(b.ts ?? b.created_at ?? b.date) ?? Date.now();
                      // [5] Teacher messages show role label only (never real teacher name)
                      const senderRoleLabel = isMine ? 'You' : getRoleLabelForDoc(b);
                      const initials = getRoleInitials(senderRoleLabel);

                      return (
                          <div
                            key={doc.path}
                            className={`flex items-end gap-2.5 ${
                              isMine ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {!isMine && (
                              <div className="h-9 w-9 rounded-full bg-[var(--mh-primary)] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                {initials}
                              </div>
                            )}

                            <div
                              className={`max-w-[88%] sm:max-w-[78%] rounded-[20px] px-4 py-3 space-y-1.5 border ${
                                isMine
                                  ? 'rounded-br-[6px] bg-[var(--mh-me-bg)] border-[var(--mh-primary)]/25 text-[var(--mh-text)]'
                                  : 'rounded-bl-[6px] bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-extrabold text-[var(--mh-primary)]">
                                    {senderRoleLabel}
                                  </span>
                                  <Pill tone={badge.tone} className="!text-[10px]">
                                    {badge.label}
                                  </Pill>
                                  {!isMine && !readByMe && (
                                    <Pill tone="ae" className="!text-[10px]">
                                      Unread
                                    </Pill>
                                  )}
                                </div>

                                {canDelete && (
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setDeleteTarget(doc)}
                                    aria-label="Delete message"
                                    className="text-[var(--mh-be)] p-1 rounded-lg hover:bg-[var(--mh-be-bg)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => void handleOpenNotice(doc)}
                                className="w-full text-left space-y-1"
                              >
                                <h4 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                                  {String(b.title ?? b.subject ?? 'Notice')}
                                </h4>
                                <p className="text-xs sm:text-sm text-[var(--mh-muted)] line-clamp-3 whitespace-pre-line break-words">
                                  {String(b.text ?? b.message ?? '')}
                                </p>
                              </button>

                              {/* Verification ticks: Sent (✓), Delivered (✓✓), Read (blue ✓✓) */}
                              <div className="flex items-center justify-end gap-1.5 text-[10.5px] text-[var(--mh-muted)] num">
                                <span>{formatBubbleTime(ms)}</span>
                                {readCount > 0 && <span>· {readCount} read</span>}
                                {isReadStatus ? (
                                  <CheckCheck
                                    className="h-3.5 w-3.5 text-sky-500"
                                    aria-label="Read"
                                  />
                                ) : b.delivered !== false ? (
                                  <CheckCheck
                                    className="h-3.5 w-3.5 opacity-60"
                                    aria-label="Delivered"
                                  />
                                ) : (
                                  <Check className="h-3.5 w-3.5 opacity-60" aria-label="Sent" />
                                )}
                              </div>
                            </div>
                          </div>
                      );
                    })}
                  </div>
                ))}
              </GlassCard>
            )}

            <Fab icon={Send} label="New notice" onClick={() => openCompose('teachers')} />
          </>
        ) : mainTab === 'staffroom' ? (
          /* [5] STAFFROOM CHAT TAB — Google Messages style, day-grouped, role-label only (never real names) */
          <GlassCard as="section" padding="none" className="flex flex-col overflow-hidden">
            <div className="p-4 h-[58dvh] min-h-[340px] overflow-y-auto space-y-4">
              {loadingChat ? (
                <Skeleton variant="listRow" count={4} />
              ) : chatError ? (
                <QueryErrorBanner
                  error={chatError}
                  title="Could not load staffroom chat"
                  onRetry={() => void refetchChat()}
                />
              ) : groupedStaffDays.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title="No staffroom messages yet"
                  description="Start collaborating below — your school role label is shown safely."
                />
              ) : (
                groupedStaffDays.map((group) => (
                  <div key={group.day} className="space-y-3">
                    <div className="flex justify-center">
                      <span className="px-3 py-0.5 rounded-full bg-[var(--mh-bg-2)] text-[11px] font-bold text-[var(--mh-muted)]">
                        {group.day}
                      </span>
                    </div>

                    {group.items.map((doc) => {
                      const b = doc.body ?? {};
                      const isMine = b.by === profile?.id;
                      const canRemove = headTeacher || isMine;
                      // [5] Teacher messages NEVER display real names; role label only!
                      const roleLabel = getRoleLabelForDoc(b);
                      const initials = getRoleInitials(roleLabel);
                      const ms = parseDateMs(b.ts ?? b.created_at) ?? Date.now();
                      const msgText = String(b.text ?? '');

                      return (
                        <div
                          key={doc.path}
                          className={`flex items-end gap-2 ${
                            isMine ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          {!isMine && (
                            <div className="h-8 w-8 rounded-full bg-[var(--mh-primary)] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">
                              {initials}
                            </div>
                          )}

                          <div
                            className={`max-w-[84%] sm:max-w-[74%] rounded-[20px] px-4 py-2.5 space-y-1 border ${
                              isMine
                                ? 'rounded-br-[6px] bg-[var(--mh-primary)] text-white border-transparent'
                                : 'rounded-bl-[6px] bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3 text-[11px]">
                              <span
                                className={`font-extrabold ${
                                  isMine ? 'text-white/95' : 'text-[var(--mh-primary)]'
                                }`}
                              >
                                {isMine ? `You (${roleLabel})` : roleLabel}
                              </span>
                              {canRemove && (
                                <button
                                  type="button"
                                  disabled={deletingPath === doc.path}
                                  onClick={() => setDeleteTarget(doc)}
                                  aria-label="Delete message"
                                  className={`p-1 rounded ${
                                    isMine ? 'text-white/80 hover:text-white' : 'text-[var(--mh-be)]'
                                  }`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>

                            <p className="text-sm whitespace-pre-line break-words">{msgText}</p>

                            <div
                              className={`flex items-center justify-end gap-1 text-[10px] num ${
                                isMine ? 'text-white/80' : 'text-[var(--mh-muted)]'
                              }`}
                            >
                              <span>{formatBubbleTime(ms)}</span>
                              {isMine && <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
              <div ref={staffChatEndRef} />
            </div>

            <form
              onSubmit={handleSendStaffChat}
              className="p-3 border-t border-[var(--mh-line)] bg-[var(--mh-bg)]/60 flex items-center gap-2"
            >
              <input
                type="text"
                value={staffChatInput}
                onChange={(e) => setStaffChatInput(e.target.value)}
                placeholder="Write a staffroom message (posted under your role label)..."
                aria-label="Staffroom message"
                className="flex-1 min-w-0 !text-sm"
              />
              <SaveButton
                type="submit"
                saving={sendingStaffChat}
                disabled={!staffChatInput.trim()}
                idleLabel="Send"
                savingLabel="Sending..."
                icon={<Send className="h-4 w-4" aria-hidden="true" />}
                className="shrink-0"
              />
            </form>
          </GlassCard>
        ) : (
          /* SCHOOL ADDRESS BOOK TAB */
          <div className="space-y-4">
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BookUser className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <h3 className="font-[var(--font-head)] text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    School Address Book
                  </h3>
                  <Pill tone="me" className="num">
                    {addressBookEntries.length}
                  </Pill>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void refetchAddressBook();
                    void refetchStaffContacts();
                    void loadTeachers();
                  }}
                  className="btn-tonal !min-h-[38px] !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="h-4 w-4 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={addressQuery}
                    onChange={(e) => setAddressQuery(e.target.value)}
                    placeholder="Search name, phone, email, TSC, UPI, or county..."
                    aria-label="Search address book"
                    className="w-full !pl-9 !text-sm"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {(['all', 'staff', 'learner'] as const).map((kind) => (
                    <Chip
                      key={kind}
                      selected={addressFilter === kind}
                      onClick={() => setAddressFilter(kind)}
                    >
                      {kind === 'all' ? 'All' : kind === 'staff' ? 'Staff' : 'Learners'}
                    </Chip>
                  ))}
                </div>
              </div>
            </GlassCard>

            {addressBookEntries.length === 0 ? (
              <EmptyState
                icon={BookUser}
                title="No matching contacts"
                description="Saved staff and learner profiles automatically appear here."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {addressBookEntries.map((contact) => {
                  const initials = contact.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() ?? '')
                    .join('') || 'MH';
                  return (
                    <GlassCard key={contact.id} padding="md" className="space-y-2.5">
                      <div className="flex items-start gap-3">
                        {contact.photo ? (
                          <img
                            src={contact.photo}
                            alt={contact.name}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-full bg-[var(--mh-primary)] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                              {contact.name}
                            </p>
                            <Pill tone={contact.kind === 'staff' ? 'ee' : 'me'}>
                              {contact.kind === 'staff' ? 'Staff' : 'Learner'}
                            </Pill>
                          </div>
                          {contact.roleLabel && (
                            <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                              {contact.roleLabel}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold">
                        {contact.phone && (
                          <div className="inline-flex flex-wrap items-center gap-2">
                            <a
                              href={`tel:${contact.phone.replace(/\s+/g, '')}`}
                              className="inline-flex items-center gap-1 text-[var(--mh-primary)] hover:underline num"
                            >
                              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{contact.phone}</span>
                            </a>
                            {normalizeKenyanPhone(contact.phone) && (
                              <button
                                type="button"
                                onClick={() =>
                                  openSingleSmsComposer({
                                    phone: contact.phone,
                                    name:
                                      contact.kind === 'staff'
                                        ? contact.name
                                        : `${contact.name}'s parent`,
                                    group: contact.kind === 'staff' ? 'teacher' : 'parent',
                                  })
                                }
                                className="!min-h-[30px] px-2.5 rounded-full bg-[var(--mh-me-bg)] text-[var(--mh-primary)] hover:opacity-90 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                              >
                                <MessageSquareText className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>SMS</span>
                              </button>
                            )}
                          </div>
                        )}
                        {contact.email && (
                          <a
                            href={`mailto:${contact.email}`}
                            className="inline-flex items-center gap-1 text-[var(--mh-primary)] hover:underline truncate max-w-full"
                          >
                            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{contact.email}</span>
                          </a>
                        )}
                        {contact.tsc && (
                          <span className="text-[var(--mh-muted)] num">TSC: {contact.tsc}</span>
                        )}
                        {contact.upi && (
                          <span className="text-[var(--mh-muted)] num">UPI: {contact.upi}</span>
                        )}
                        {contact.county && (
                          <span className="text-[var(--mh-muted)]">{contact.county}</span>
                        )}
                        {contact.guardianName && (
                          <span className="text-[var(--mh-muted)]">
                            {contact.kind === 'staff' ? 'Next of kin' : 'Guardian'}: {contact.guardianName}
                          </span>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Head Teacher Only Collapsed M-Pesa Top-Up Popup */}
        {headTeacher && (
          <MpesaTopUpSheet
            open={topUpOpen}
            onClose={() => setTopUpOpen(false)}
            schoolId={activeSchoolId}
            initialAmountKes={topUpInitialAmount}
            onWalletUpdated={loadWallet}
          />
        )}

        {/* Delete Notice Confirm Sheet */}
        <ConfirmSheet
          open={Boolean(deleteTarget)}
          onClose={() => {
            if (!deletingPath) setDeleteTarget(null);
          }}
          onConfirm={() => {
            if (deleteTarget) void handleConfirmDelete(deleteTarget);
          }}
          title="Delete sent message?"
          description={`Remove "${String(deleteTarget?.body?.title ?? deleteTarget?.body?.subject ?? 'Message')}" permanently?`}
          confirmLabel="Delete"
          destructive
          busy={Boolean(deletingPath)}
        />

        {/* In-App Notice Compose Sheet */}
        <Sheet
          open={composeOpen}
          onClose={() => {
            if (!sending) setComposeOpen(false);
          }}
          title="New notice"
        >
          <form onSubmit={handleSend} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label className="mh-label block">Send to</label>
              <div className="m3-tile-grid">
                {(
                  [
                    { value: 'teachers', label: 'All teachers', icon: Users },
                    { value: 'students', label: 'All learners', icon: Users },
                    { value: 'grade', label: 'A grade', icon: Users },
                    { value: 'one', label: 'One learner', icon: UserCheck },
                    { value: 'teacher', label: 'One teacher', icon: UserCheck },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleAudienceSwitch(opt.value)}
                      className={`min-h-[48px] px-3 rounded-[14px] text-xs font-bold inline-flex items-center justify-center gap-1.5 min-w-0 ${
                        aud === opt.value
                          ? 'btn-primary !min-h-[48px] !px-3 !text-xs'
                          : 'btn-tonal !min-h-[48px] !px-3 !text-xs'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {aud === 'grade' && (
              <div className="space-y-1">
                <label htmlFor="comm-grade-select" className="mh-label block">
                  Grade
                </label>
                <select
                  id="comm-grade-select"
                  value={targetGrade}
                  onChange={(e) => setTargetGrade(e.target.value)}
                  className="w-full !text-sm"
                >
                  {gradeOptions.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {aud === 'one' && (
              <div className="space-y-2">
                <label htmlFor="comm-learner-select" className="mh-label block">
                  Select learner
                </label>
                <input
                  type="search"
                  value={recipientQuery}
                  onChange={(e) => setRecipientQuery(e.target.value)}
                  placeholder="Search learner by name, adm, or grade..."
                  className="w-full !text-sm"
                />
                <select
                  id="comm-learner-select"
                  value={targetLearnerId}
                  onChange={(e) => setTargetLearnerId(e.target.value)}
                  className="w-full !text-sm"
                >
                  {filteredLearners.length === 0 ? (
                    <option value="">No matching learners</option>
                  ) : (
                    filteredLearners.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.grade || '—'} · {l.adm || '—'})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {aud === 'teacher' && (
              <div className="space-y-2">
                <label htmlFor="comm-teacher-select" className="mh-label block">
                  Select teacher
                </label>
                <input
                  type="search"
                  value={recipientQuery}
                  onChange={(e) => setRecipientQuery(e.target.value)}
                  placeholder="Search teacher by name or username..."
                  className="w-full !text-sm"
                />
                <select
                  id="comm-teacher-select"
                  value={targetTeacherId}
                  onChange={(e) => setTargetTeacherId(e.target.value)}
                  className="w-full !text-sm"
                >
                  {filteredTeachers.length === 0 ? (
                    <option value="">No matching teachers</option>
                  ) : (
                    filteredTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} (@{t.username} · {t.roleLabel})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="comm-subject" className="mh-label block">
                Subject
              </label>
              <input
                id="comm-subject"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Staff Briefing / Closing Day Update"
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="comm-body" className="mh-label block">
                Message
              </label>
              <textarea
                id="comm-body"
                rows={4}
                required
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write your message..."
                className="w-full !text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={sending}
                onClick={() => setComposeOpen(false)}
                className="btn-tonal !min-h-[48px] !px-4 disabled:opacity-50"
              >
                Cancel
              </button>
              <SaveButton
                type="submit"
                saving={sending}
                idleLabel="Send message"
                savingLabel="Sending..."
              />
            </div>
          </form>
        </Sheet>

        {/* [UX] Collapsed Send SMS Composer Sheet (Single contact or Bulk) */}
        <Sheet
          open={smsComposeOpen}
          onClose={() => {
            if (!smsSending) {
              setSmsComposeOpen(false);
              setSmsConfirmStep(false);
            }
          }}
          title={smsAudience === 'single' ? 'Send Single SMS' : 'Send Bulk SMS'}
          subtitle={`KSh ${unitCostKes.toFixed(2)} per SMS unit · ${activeSmsProviderName}`}
        >
          <form onSubmit={handleSendBulkSms} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label className="mh-label block">Recipients</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    {
                      id: 'single',
                      label: 'One Contact',
                      count: singleRecipients.length,
                      icon: User,
                    },
                    { id: 'parents', label: 'Parents', count: parentPool.valid.length, icon: Users },
                    { id: 'teachers', label: 'Teachers', count: teacherPool.valid.length, icon: UserCheck },
                    { id: 'all', label: 'All', count: allPool.valid.length, icon: Send },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = smsAudience === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSmsAudience(opt.id);
                        setSmsConfirmStep(false);
                      }}
                      className={`min-h-[54px] px-2.5 py-2 rounded-[16px] flex flex-col items-start justify-between gap-1 text-left transition ${
                        active
                          ? 'bg-[var(--mh-primary)] text-white shadow-[var(--mh-shadow-sm)]'
                          : 'bg-[var(--mh-bg)] dark:bg-white/5 border border-[var(--mh-line)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between gap-1">
                        <Icon className="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />
                        <span className={`num text-xs font-extrabold ${active ? 'text-white/95' : 'text-[var(--mh-primary)]'}`}>
                          {opt.count}
                        </span>
                      </div>
                      <span className="text-xs font-extrabold leading-none truncate w-full font-[var(--font-head)]">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {smsAudience === 'single' && (
              <div className="space-y-3 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 dark:bg-white/5 p-3">
                {normalizedSinglePhone ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-white dark:bg-slate-900/80 border border-[var(--mh-line-strong)] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        {smsSingleName.trim() || 'Direct recipient'}
                      </p>
                      <p className="text-xs font-semibold text-[var(--mh-primary)] num">
                        {normalizedSinglePhone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSmsSinglePhone('');
                        setSmsSingleName('');
                        setSmsConfirmStep(false);
                      }}
                      className="btn-tonal !min-h-[34px] !px-3 !text-xs"
                    >
                      Change
                    </button>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="sms-single-phone" className="text-[11px] font-bold text-[var(--mh-muted)] block">
                      Phone number
                    </label>
                    <input
                      id="sms-single-phone"
                      type="tel"
                      inputMode="tel"
                      value={smsSinglePhone}
                      onChange={(e) => {
                        setSmsSinglePhone(e.target.value);
                        setSmsConfirmStep(false);
                      }}
                      placeholder="0712 345 678"
                      className="w-full !min-h-[44px] !text-sm"
                    />
                    {smsSinglePhone.trim() && !normalizedSinglePhone && (
                      <p className="text-[11px] font-semibold text-[#8f413f]">
                        Enter a valid Kenyan number (e.g. 0712345678 or +254712345678).
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="sms-single-name" className="text-[11px] font-bold text-[var(--mh-muted)] block">
                      Contact name (optional)
                    </label>
                    <input
                      id="sms-single-name"
                      type="text"
                      value={smsSingleName}
                      onChange={(e) => {
                        setSmsSingleName(e.target.value);
                        setSmsConfirmStep(false);
                      }}
                      placeholder="e.g. Jane Wanjiku"
                      className="w-full !min-h-[44px] !text-sm"
                    />
                  </div>
                </div>

                {allSchoolContactsForSms.length > 0 && (
                  <div className="space-y-2 pt-1 border-t border-[var(--mh-line)]">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-[var(--mh-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        type="search"
                        value={smsSingleQuery}
                        onChange={(e) => setSmsSingleQuery(e.target.value)}
                        placeholder="Search saved parents or teachers..."
                        className="w-full !min-h-[40px] !pl-8 !text-xs"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                      {filteredSingleContacts.map((c) => {
                        const isSelected = normalizedSinglePhone === c.phone;
                        return (
                          <button
                            key={c.phone}
                            type="button"
                            onClick={() => {
                              setSmsSinglePhone(c.phone);
                              setSmsSingleName(c.name || '');
                              setSmsSingleGroup(c.group);
                              setSmsConfirmStep(false);
                            }}
                            className={`w-full !min-h-[40px] px-2.5 py-1.5 rounded-[12px] flex items-center justify-between gap-2 text-left text-xs transition ${
                              isSelected
                                ? 'bg-[var(--mh-primary)] text-white'
                                : 'bg-white/90 dark:bg-slate-900/60 hover:bg-[var(--mh-me-bg)]/60 text-[var(--mh-text)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="font-bold block truncate">{c.name || c.phone}</span>
                              <span className={`num text-[11px] ${isSelected ? 'text-white/85' : 'text-[var(--mh-muted)]'}`}>
                                {c.phone}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : 'bg-[var(--mh-bg-2)] dark:bg-white/10 text-[var(--mh-muted)]'
                              }`}
                            >
                              {c.group === 'teacher' ? 'Teacher' : 'Parent'}
                            </span>
                          </button>
                        );
                      })}
                      {filteredSingleContacts.length === 0 && (
                        <p className="text-[11px] font-semibold text-[var(--mh-muted)] text-center py-2">
                          No matching saved contacts — type the phone number above.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {smsAudience === 'parents' && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <Chip
                  selected={smsGradeFilter === 'all'}
                  onClick={() => {
                    setSmsGradeFilter('all');
                    setSmsConfirmStep(false);
                  }}
                >
                  All grades
                </Chip>
                {gradeOptions.map((g) => (
                  <Chip
                    key={g}
                    selected={normalizeGradeKey(smsGradeFilter) === normalizeGradeKey(g)}
                    onClick={() => {
                      setSmsGradeFilter(g);
                      setSmsConfirmStep(false);
                    }}
                  >
                    {formatGradeLabel(g)}
                  </Chip>
                ))}
              </div>
            )}

            {missingSmsPhonesCount > 0 && (
              <p className="text-xs font-semibold text-[var(--mh-ae)] bg-[var(--mh-ae-bg)] px-3 py-2 rounded-[14px]">
                {missingSmsPhonesCount} profile(s) missing a valid phone number will be skipped.
              </p>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="bulk-sms-text-sheet" className="mh-label">SMS Message</label>
                <span className="text-[11px] font-bold text-[var(--mh-muted)] num">
                  {smsSegmentDetail.encoding} · {smsSegmentDetail.characterCount} chars · {smsSegments} seg
                </span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {SMS_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setSmsMessage(tpl.text);
                      if (tpl.audience && smsAudience !== 'single') setSmsAudience(tpl.audience);
                      setSmsConfirmStep(false);
                    }}
                    className="min-h-[34px] px-3 rounded-full bg-[var(--mh-bg)] dark:bg-white/10 border border-[var(--mh-line)] text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>

              <textarea
                id="bulk-sms-text-sheet"
                rows={4}
                maxLength={640}
                value={smsMessage}
                onChange={(e) => {
                  setSmsMessage(e.target.value);
                  setSmsConfirmStep(false);
                }}
                placeholder="e.g. Dear Parent, End of Term results are now available on Mwalimu Hub."
                className="w-full !text-sm"
              />

              {smsSegmentDetail.containsEmojiOrSpecial && (
                <p className="text-[11px] font-semibold text-[var(--mh-ae)] bg-[var(--mh-ae-bg)] px-3 py-1.5 rounded-[12px]">
                  Unicode characters or emojis detected (70/67 chars per SMS). Switch to plain text to use fewer SMS units.
                </p>
              )}

              <div className="rounded-[14px] border border-[var(--mh-line)] bg-slate-50 px-3 py-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-[var(--mh-muted)] block">Recipients × Segs</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                    {activeSmsRecipients.length} × {smsSegments} = {activeSmsRecipients.length * smsSegments}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[var(--mh-muted)] block">Estimated Charge</span>
                  <span className="font-extrabold tabular-nums text-[var(--mh-navy)]">
                    KSh {estimatedSmsCostKes.toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[var(--mh-muted)] block">Wallet Balance</span>
                  <span className={`font-extrabold tabular-nums ${shortfallKes > 0 ? 'text-[var(--mh-be)]' : 'text-[var(--mh-ee)]'}`}>
                    KSh {walletBalanceKes.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            {smsConfirmStep && !smsSending && (
              <div className="rounded-[14px] border border-[var(--mh-primary)]/30 bg-[var(--mh-primary)]/5 px-3.5 py-3 space-y-1.5 text-xs">
                <p className="font-extrabold text-[var(--mh-navy)]">
                  {smsAudience === 'single'
                    ? 'Confirm SMS before sending'
                    : 'Confirm SMS batch before sending'}
                </p>
                <p className="text-[var(--mh-text)] font-medium">
                  {smsAudience === 'single' ? (
                    <>
                      Sending to{' '}
                      <strong>{smsSingleName.trim() || normalizedSinglePhone}</strong> (
                      <span className="num">{normalizedSinglePhone}</span>, {smsSegments} SMS unit(s) at KSh{' '}
                      {unitCostKes.toFixed(2)}/unit). Estimated charge:{' '}
                      <strong>KSh {estimatedSmsCostKes.toFixed(2)}</strong>. Balance after:{' '}
                      <strong>KSh {Math.max(0, estimatedRemainingKes).toFixed(2)}</strong>.
                    </>
                  ) : (
                    <>
                      Sending to <strong>{activeSmsRecipients.length}</strong> recipient(s) (
                      {activeSmsRecipients.length * smsSegments} total SMS units at KSh{' '}
                      {unitCostKes.toFixed(2)}/unit). Estimated charge:{' '}
                      <strong>KSh {estimatedSmsCostKes.toFixed(2)}</strong>. Balance after:{' '}
                      <strong>KSh {Math.max(0, estimatedRemainingKes).toFixed(2)}</strong>.
                    </>
                  )}
                </p>
                <p className="text-[11px] text-[var(--mh-muted)]">
                  Actual charge reconciles against accepted units reported by {activeSmsProviderName}. Any excess reservation is refunded automatically.
                </p>
              </div>
            )}

            {lastSmsOutcome && (
              <div
                className={`rounded-[14px] border px-3.5 py-3 space-y-1 text-xs ${
                  lastSmsOutcome.acceptanceUncertain || lastSmsOutcome.simulationMode
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <p className="font-extrabold">
                  {lastSmsOutcome.acceptanceUncertain
                    ? 'Status Pending Reconciliation — Do Not Retry'
                    : lastSmsOutcome.simulationMode
                    ? 'Simulation Response — Not Sent or Billed'
                    : 'Batch Submitted to SMS Provider'}
                </p>
                <p className="tabular-nums font-semibold">
                  {lastSmsOutcome.acceptanceUncertain
                    ? `Ref ${lastSmsOutcome.txId} · Provider did not confirm acceptance in time.`
                    : lastSmsOutcome.simulationMode
                    ? 'No real SMS was delivered and your wallet was not charged.'
                    : `Accepted: ${lastSmsOutcome.sentCount} · Failed: ${lastSmsOutcome.failedCount} · Charged: KSh ${lastSmsOutcome.chargedKes.toFixed(2)}${lastSmsOutcome.refundedReservedKes ? ` · Excess released: KSh ${lastSmsOutcome.refundedReservedKes.toFixed(2)}` : ''}`}
                </p>
                {lastSmsOutcome.messageId && (
                  <p className="text-[11px] opacity-80">
                    Provider Ref: {lastSmsOutcome.messageId} · Status: {lastSmsOutcome.deliveryStatus || 'submitted'}
                  </p>
                )}
              </div>
            )}

            {headTeacher && shortfallKes > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--mh-me-bg)] border border-[var(--mh-me)]/20 px-3.5 py-2.5 text-xs text-[var(--mh-me)] font-bold">
                <span>Top up KSh {shortfallKes.toFixed(2)} to send.</span>
                <button
                  type="button"
                  onClick={() => openTopUpSheet(Math.max(100, shortfallKes))}
                  className="min-h-[38px] px-3.5 rounded-[12px] bg-[var(--mh-primary)] text-white font-extrabold"
                >
                  Top up {formatKes(Math.ceil(shortfallKes))}
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={smsSending}
                onClick={() => {
                  if (smsConfirmStep) {
                    setSmsConfirmStep(false);
                  } else {
                    setSmsComposeOpen(false);
                  }
                }}
                className="btn-tonal !min-h-[48px] !px-4"
              >
                {smsConfirmStep ? 'Edit Message' : 'Cancel'}
              </button>
              <SaveButton
                type="submit"
                saving={smsSending}
                disabled={
                  activeSmsRecipients.length === 0 ||
                  !smsMessage.trim() ||
                  (headTeacher && shortfallKes > 0)
                }
                idleLabel={
                  smsConfirmStep
                    ? `Confirm & Send (KSh ${estimatedSmsCostKes.toFixed(2)})`
                    : `Review & Send (KSh ${estimatedSmsCostKes.toFixed(2)})`
                }
                savingLabel="Sending SMS..."
              />
            </div>
          </form>
        </Sheet>

        {/* Notice Bubble Detail Sheet */}
        <Sheet
          open={Boolean(selectedNotice)}
          onClose={() => setSelectedNotice(null)}
          title={selectedNotice ? String(selectedNotice.body?.title ?? selectedNotice.body?.subject ?? 'Notice') : undefined}
          subtitle={
            selectedNotice
              ? `${getRoleLabelForDoc(selectedNotice.body ?? {})} · ${formatShortDate(
                  selectedNotice.body?.ts ?? selectedNotice.body?.created_at
                )}`
              : undefined
          }
        >
          {selectedNotice && (
            <div className="space-y-4">
              <p className="text-sm text-[var(--mh-text)] leading-relaxed whitespace-pre-line break-words">
                {String(selectedNotice.body?.text ?? selectedNotice.body?.message ?? '')}
              </p>
              <div className="flex justify-end pt-2 border-t border-[var(--mh-line)]">
                <button
                  type="button"
                  onClick={() => setSelectedNotice(null)}
                  className="btn-primary !min-h-[46px] !px-5 text-xs"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
