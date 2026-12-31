import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Circle,
  GraduationCap,
  Landmark,
  Phone,
  Save,
  SkipForward,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useDocs } from '../hooks/useDocs';
import {
  cleanEmailValue,
  getStaffContactField,
  saveCompleteProfile,
} from '../lib/addressBook';
import { resizeImageUnderLimit } from '../lib/imageResize';
import {
  getProfileMeta,
  getStaffContactPhone,
  isProfileCompletionDeferred,
  setCachedProfilePct,
  setProfileCompletionCache,
  setProfileCompletionDeferred,
} from '../lib/profileCompletion';
import { GlassCard, Pill, SaveButton } from './ui';
import {
  claimReferralCode,
  clearPendingReferralCode,
  readPendingReferralCode,
} from '../lib/referralsApi';

export {
  isProfileCompletionDone,
  setProfileCompletionCache,
  type ProfileCompletionDraft,
} from '../lib/profileCompletion';

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'MH';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => toText(item).trim())
      .filter(Boolean)
      .join(', ');
  }
  return '';
}

function firstText(...values: unknown[]): string {
  for (const val of values) {
    const text = toText(val);
    if (text.trim()) return text;
  }
  return '';
}

export function ProfileCompletionGate({
  onUnlocked,
  manuallyOpened = false,
}: {
  onUnlocked: () => void;
  manuallyOpened?: boolean;
}) {
  const { user, profile, activeSchool, activeSchoolId, refreshProfile } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: completionDocs, loading: loadingCompletion } = useDocs('profile_completion');
  const { docs: learnerDocs, loading: loadingLearners } = useDocs('learners');
  const { docs: schoolDocs, loading: loadingSchool } = useDocs('school');
  const { docs: staffContactsDocs, loading: loadingStaffContacts } = useDocs('staff_contacts');

  const isStudent = profile?.role === 'student';
  const docPath = profile ? `profile_completion/user_${profile.id}` : '';
  const storedDoc = useMemo(
    () => completionDocs.find((d) => d.path === docPath) ?? null,
    [completionDocs, docPath]
  );

  const matchingLearnerDoc = useMemo(() => {
    if (!profile || !isStudent) return null;
    return (
      learnerDocs.find(
        (d) =>
          d.path === `learners/${profile.learner_id}` ||
          String(d.body?.id ?? '') === String(profile.learner_id ?? '')
      ) ?? null
    );
  }, [learnerDocs, profile, isStudent]);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [county, setCounty] = useState('');
  const [roleDetail, setRoleDetail] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [tsc, setTsc] = useState('');
  const [photo, setPhoto] = useState('');
  const [bio, setBio] = useState('');
  const [kemisCode, setKemisCode] = useState('');
  const [upiOrTsc, setUpiOrTsc] = useState('');
  const [referralCodeInput, setReferralCodeInput] = useState(() => readPendingReferralCode(30)?.code ?? '');
  const [resizingPhoto, setResizingPhoto] = useState(false);
  const [draggingPhoto, setDraggingPhoto] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [activePart, setActivePart] = useState<'contact' | 'learner' | 'personal' | 'kemis'>('contact');
  const [saving, setSaving] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const hydratedRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);

  const waitingForDocs =
    !manuallyOpened &&
    (loadingCompletion || loadingSchool || (isStudent ? loadingLearners : loadingStaffContacts));

  const docsReady =
    !loadingCompletion && !loadingSchool && (isStudent ? !loadingLearners : !loadingStaffContacts);

  // Hydrate initial values ONCE per user once docs settle so background refetches
  // never overwrite typed values or an uploaded profile photo.
  useEffect(() => {
    if (!profile) return;
    const isNewUser = hydratedRef.current !== profile.id;
    if (!isNewUser && dirtyRef.current) return;
    if (!isNewUser && !docsReady) return;
    if (isNewUser && !docsReady && !manuallyOpened) {
      // Wait for docs to finish loading on initial gate check before locking hydration
      return;
    }

    const b = (storedDoc?.body ?? {}) as Record<string, unknown>;
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const mh = getProfileMeta(user?.user_metadata as Record<string, unknown> | undefined);
    const rawProfile = profile as unknown as Record<string, unknown>;
    const lb = (matchingLearnerDoc?.body ?? {}) as Record<string, unknown>;
    const sb = (settingsDoc?.body?.school ?? {}) as Record<string, unknown>;
    const staffPhone =
      getStaffContactPhone(staffContactsDocs, profile.id) ||
      getStaffContactField(staffContactsDocs, 'phones', profile.id, profile.username);
    const staffEmail = getStaffContactField(staffContactsDocs, 'emails', profile.id, profile.username);
    const staffTsc = getStaffContactField(staffContactsDocs, 'tscs', profile.id, profile.username);
    const staffCounty = getStaffContactField(staffContactsDocs, 'counties', profile.id, profile.username);

    const rawRecoveryEmail =
      typeof rawProfile.recovery_email === 'string'
        ? rawProfile.recovery_email
        : typeof meta.recovery_email === 'string'
        ? meta.recovery_email
        : typeof rawProfile.email === 'string' && !rawProfile.email.endsWith('@mwalimuhub.app')
        ? rawProfile.email
        : '';

    const nextFullName = firstText(mh.fullName, b.fullName, meta.name, profile.name);
    const nextPhone = firstText(mh.phone, b.phone, meta.phone, staffPhone, lb.phone);
    const nextEmail = firstText(mh.email, b.email, staffEmail, rawRecoveryEmail, lb.email);
    const nextCounty = firstText(mh.county, b.county, staffCounty, lb.county, sb.county, activeSchool?.county);
    const nextRoleDetail = firstText(
      mh.roleDetail,
      b.roleDetail,
      profile.cgrade,
      lb.grade,
      profile.role === 'admin' ? (profile.school_id ? 'Head Teacher' : 'Platform Admin') : 'Teaching & Staff'
    );
    const nextGuardianName = firstText(mh.guardianName, b.guardianName, lb.guardian);
    const nextGuardianPhone = firstText(mh.guardianPhone, b.guardianPhone, lb.phone);
    const nextTsc = firstText(mh.tsc, b.tsc, meta.tsc, staffTsc, profile.tsc);
    const nextPhoto = firstText(b.photo, profile.photo, lb.photo, mh.photoUrl);
    const nextBio = toText(firstText(mh.bio, b.bio));
    const nextKemisCode = firstText(
      mh.kemisCode,
      b.kemisCode,
      settingsDoc?.body?.kemisCode,
      sb.kemisCode,
      activeSchool?.id?.slice(0, 8)
    );
    const nextUpiOrTsc = firstText(mh.upiOrTsc, b.upiOrTsc, lb.upi);

    setFullName(nextFullName);
    setPhone(nextPhone);
    setEmail(nextEmail);
    setCounty(nextCounty);
    setRoleDetail(nextRoleDetail);
    setGuardianName(nextGuardianName);
    setGuardianPhone(nextGuardianPhone);
    setTsc(nextTsc);
    setPhoto(nextPhoto);
    setBio(nextBio);
    setKemisCode(nextKemisCode);
    setUpiOrTsc(nextUpiOrTsc);
    hydratedRef.current = profile.id;

    // Auto-unlock only when not manually opened from "Finish up" / Settings
    if (!manuallyOpened && docsReady) {
      const hasAnyPhoto = Boolean(nextPhoto.trim() || mh.hasPhoto === true);
      const computedDone = isStudent
        ? Boolean(
            nextPhone.trim() &&
              nextCounty.trim() &&
              nextRoleDetail.trim() &&
              nextGuardianName.trim() &&
              nextKemisCode.trim() &&
              nextUpiOrTsc.trim()
          )
        : Boolean(
            nextPhone.trim() &&
              cleanEmailValue(nextEmail) &&
              nextFullName.trim() &&
              nextRoleDetail.trim() &&
              hasAnyPhoto
          );

      if (computedDone) {
        setProfileCompletionCache(profile.id, true);
        setProfileCompletionDeferred(profile.id, false);
        setCachedProfilePct(profile.id, 100);
        onUnlocked();
      } else if (
        b.deferred === true ||
        mh.deferred === true ||
        isProfileCompletionDeferred(profile.id)
      ) {
        setProfileCompletionDeferred(profile.id, true);
        onUnlocked();
      }
    }
  }, [
    user?.user_metadata,
    profile,
    isStudent,
    storedDoc,
    matchingLearnerDoc,
    settingsDoc,
    staffContactsDocs,
    activeSchool,
    manuallyOpened,
    docsReady,
    onUnlocked,
  ]);

  if (!profile) return null;

  const markDirty = () => {
    dirtyRef.current = true;
    setFormError(null);
  };

  // Exact per-field required-part completion (no coarse buckets)
  // Staff: 5 required parts (20% each); TSC is optional & auto-syncs to schemes/lesson plans
  // Learners: 6 required parts (~17% each)
  const validEmail = cleanEmailValue(email);
  const contactDone = isStudent
    ? Boolean(phone.trim() && county.trim())
    : Boolean(phone.trim() && validEmail);

  const learnerDone = Boolean(roleDetail.trim() && guardianName.trim());
  const kemisDone = Boolean(kemisCode.trim() && upiOrTsc.trim());

  const personalCoreDone = Boolean(fullName.trim() && roleDetail.trim());
  const mhMeta = getProfileMeta(user?.user_metadata as Record<string, unknown> | undefined);
  const photoDone = Boolean(photo.trim() || (!dirtyRef.current && mhMeta.hasPhoto === true));

  const checks = isStudent
    ? [
        { id: 'phone', label: 'Phone number', done: Boolean(phone.trim()), tab: 'contact' as const },
        { id: 'county', label: 'County / Home town', done: Boolean(county.trim()), tab: 'contact' as const },
        { id: 'roleDetail', label: 'Grade / Class', done: Boolean(roleDetail.trim()), tab: 'learner' as const },
        { id: 'guardianName', label: 'Parent / Guardian', done: Boolean(guardianName.trim()), tab: 'learner' as const },
        { id: 'kemisCode', label: 'School KEMIS code', done: Boolean(kemisCode.trim()), tab: 'kemis' as const },
        { id: 'upi', label: 'Learner UPI / Birth cert', done: Boolean(upiOrTsc.trim()), tab: 'kemis' as const },
      ]
    : [
        { id: 'fullName', label: 'Full name', done: Boolean(fullName.trim()), tab: 'personal' as const },
        { id: 'phone', label: 'Phone number', done: Boolean(phone.trim()), tab: 'contact' as const },
        { id: 'email', label: 'Email address', done: Boolean(validEmail), tab: 'contact' as const },
        { id: 'roleDetail', label: 'Role / Teaching focus', done: Boolean(roleDetail.trim()), tab: 'personal' as const },
        { id: 'photo', label: 'Profile photo', done: photoDone, tab: 'personal' as const },
      ];

  const completedParts = checks.filter((c) => c.done).length;
  const pct = Math.round((completedParts / checks.length) * 100);
  const remainingSections = checks.filter((c) => !c.done).map((c) => c.label);

  const persistProfile = async (opts: {
    completed: boolean;
    deferred: boolean;
    overridePhoto?: string;
    overridePct?: number;
  }) => {
    const nextPhoto = opts.overridePhoto !== undefined ? opts.overridePhoto : photo;
    return saveCompleteProfile({
      userId: profile.id,
      username: profile.username,
      role: profile.role,
      schoolId: activeSchoolId || profile.school_id || null,
      learnerId: profile.learner_id || null,
      fullName: fullName.trim() || profile.name || profile.username,
      phone: phone.trim(),
      email: email.trim(),
      county: county.trim(),
      roleDetail: roleDetail.trim(),
      guardianName: guardianName.trim(),
      guardianPhone: guardianPhone.trim(),
      tsc: tsc.trim(),
      photo: nextPhoto.trim(),
      bio: bio.trim(),
      kemisCode: isStudent ? kemisCode.trim() : '',
      upiOrTsc: isStudent ? upiOrTsc.trim() : '',
      completed: opts.completed,
      deferred: opts.deferred,
      pct: opts.overridePct ?? pct,
    });
  };

  const triggerPhotoPicker = () => {
    setPhotoMessage(null);
    photoInputRef.current?.click();
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    setPhotoMessage(null);
    setFormError(null);

    if (file.type && !file.type.startsWith('image/')) {
      const msg = 'Please choose an image file (JPG, PNG, or WebP).';
      setPhotoMessage({ tone: 'error', text: msg });
      showError(msg);
      return;
    }

    setResizingPhoto(true);
    dirtyRef.current = true;
    try {
      const resized = await resizeImageUnderLimit(file, 240, 150 * 1024);
      setPhoto(resized);

      // Immediately save the photo to the person's profile + address book so it is never lost
      const nextDoneCount = isStudent
        ? [
            Boolean(phone.trim()),
            Boolean(county.trim()),
            Boolean(roleDetail.trim()),
            Boolean(guardianName.trim()),
            Boolean(kemisCode.trim()),
            Boolean(upiOrTsc.trim()),
          ].filter(Boolean).length
        : [
            Boolean(fullName.trim()),
            Boolean(phone.trim()),
            Boolean(validEmail),
            Boolean(roleDetail.trim()),
            Boolean(resized.trim()),
          ].filter(Boolean).length;
      const nextCompleted = nextDoneCount === checks.length;
      const nextPct = Math.round((nextDoneCount / checks.length) * 100);

      const res = await persistProfile({
        completed: nextCompleted,
        deferred: !nextCompleted,
        overridePhoto: resized,
        overridePct: nextPct,
      });
      await refreshProfile().catch(() => {});

      if (res.ok) {
        setPhotoMessage({ tone: 'ok', text: 'Photo uploaded and saved to your profile.' });
        showSuccess('Profile photo uploaded and saved.');
      } else {
        setPhotoMessage({ tone: 'ok', text: 'Photo ready — tap Save to finish syncing.' });
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not read this image. Please try a JPG, PNG, or WebP photo.';
      setPhotoMessage({ tone: 'error', text: msg });
      showError(msg);
    } finally {
      setResizingPhoto(false);
      if (photoInputRef.current) {
        photoInputRef.current.value = '';
      }
    }
  };

  const handleRemovePhoto = async () => {
    dirtyRef.current = true;
    setPhoto('');
    setPhotoMessage(null);
    if (photoInputRef.current) photoInputRef.current.value = '';
    try {
      await persistProfile({
        completed: false,
        deferred: true,
        overridePhoto: '',
        overridePct: Math.max(0, Math.round(((completedParts - (photoDone ? 1 : 0)) / checks.length) * 100)),
      });
      await refreshProfile().catch(() => {});
    } catch {
      // Keep local removal
    }
  };

  const handleSkipNow = async () => {
    setCachedProfilePct(profile.id, pct);
    setProfileCompletionDeferred(profile.id, true);
    setSaving(true);
    try {
      await persistProfile({ completed: pct === 100, deferred: pct < 100 });
      await refreshProfile().catch(() => {});
    } catch {
      // Never trap the user on the gate if offline during skip
    } finally {
      setSaving(false);
      showSuccess(
        pct === 100
          ? 'Profile 100% complete!'
          : `Saved at ${pct}%. You can finish up anytime from Overview.`
      );
      onUnlocked();
    }
  };

  const handleSaveDraft = async (unlockIfFull = false) => {
    setFormError(null);

    if (email.trim() && !validEmail) {
      const msg = 'Enter a valid email address (for example: teacher@school.ac.ke).';
      setFormError(msg);
      setActivePart('contact');
      showError(msg);
      return;
    }

    if (unlockIfFull && pct < 100) {
      const firstIncomplete = checks.find((c) => !c.done);
      const msg = `Please complete remaining sections: ${remainingSections.join(', ')}`;
      setFormError(msg);
      showError(msg);
      if (firstIncomplete) setActivePart(firstIncomplete.tab);
      return;
    }

    setSaving(true);
    const done = pct === 100;
    try {
      const result = await persistProfile({
        completed: done,
        deferred: !done,
      });

      if (!result.ok) {
        const msg =
          result.warnings[0] ||
          'Could not save your profile details right now. Please check your connection and try again.';
        if (unlockIfFull) {
          setFormError(msg);
          showError(msg);
          return;
        }
      }

      await refreshProfile().catch(() => {});

      const refCandidate = referralCodeInput.trim().toUpperCase();
      if (refCandidate) {
        const pending = readPendingReferralCode(30);
        await claimReferralCode({
          code: refCandidate,
          source: pending?.code === refCandidate ? pending.source : 'manual_code',
          capturedAtMs: pending?.code === refCandidate ? pending.capturedAtMs : undefined,
          phone: phone.trim() || undefined,
        })
          .then(() => clearPendingReferralCode())
          .catch(() => {});
      }

      setCachedProfilePct(profile.id, pct);
      if (done) {
        setProfileCompletionCache(profile.id, true);
        setProfileCompletionDeferred(profile.id, false);
        showSuccess(
          result.warnings.length > 0
            ? 'Profile saved with a minor sync note. Welcome to Mwalimu Hub!'
            : 'Profile 100% complete and added to the school address book!'
        );
      } else {
        setProfileCompletionCache(profile.id, false);
        setProfileCompletionDeferred(profile.id, true);
        showSuccess(
          `Progress saved (${pct}%) to your profile and address book. You can finish up later.`
        );
      }

      onUnlocked();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save your profile details.';
      setFormError(msg);
      if (!unlockIfFull) {
        setCachedProfilePct(profile.id, pct);
        setProfileCompletionDeferred(profile.id, true);
        showError('Saved locally — continuing to workspace.');
        onUnlocked();
      } else {
        showError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  if (waitingForDocs) {
    return (
      <div className="min-h-dvh px-4 py-6 flex items-center justify-center bg-[var(--mh-bg)] text-[var(--mh-text)]">
        <div className="flex flex-col items-center gap-3 text-center" role="status" aria-live="polite">
          <div className="h-9 w-9 rounded-full border-2 border-[var(--mh-primary)] border-t-transparent animate-spin" />
          <p className="text-sm font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Loading workspace...
          </p>
        </div>
      </div>
    );
  }

  const tabs = isStudent
    ? [
        { id: 'contact' as const, label: '1. Contact', done: contactDone, icon: Phone },
        { id: 'learner' as const, label: '2. Learner', done: learnerDone, icon: GraduationCap },
        { id: 'kemis' as const, label: '3. KEMIS', done: kemisDone, icon: Landmark },
      ]
    : [
        { id: 'contact' as const, label: '1. Contact details', done: contactDone, icon: Phone },
        {
          id: 'personal' as const,
          label: '2. Personal profile',
          done: personalCoreDone && photoDone,
          icon: UserCheck,
        },
      ];

  return (
    <div className="min-h-dvh px-4 py-6 sm:py-10 flex items-center justify-center bg-[var(--mh-bg)] text-[var(--mh-text)]">
      <div className="w-full max-w-2xl space-y-4">
        <GlassCard padding="lg" className="space-y-5">
          {/* Header + Progress Bar */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-primary)] text-white inline-flex items-center justify-center shrink-0">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h1 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    Complete your profile
                  </h1>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    {isStudent
                      ? `Hello ${profile.name || profile.username} · Contact, Learner & KEMIS details`
                      : `Hello ${profile.name || profile.username} · Saved to your profile & school address book`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Pill tone={pct === 100 ? 'ee' : 'me'} className="num">
                  {pct}% Complete
                </Pill>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSkipNow()}
                  className="btn-tonal !min-h-[36px] !px-3 text-xs inline-flex items-center gap-1"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Skip for now</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div
                className="h-3 w-full rounded-full bg-[var(--mh-bg-2)] overflow-hidden"
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0029b7] to-[#0b6e47] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              {remainingSections.length > 0 ? (
                <p className="text-xs font-semibold text-[var(--mh-ae)]">
                  Remaining: {remainingSections.join(' · ')}
                </p>
              ) : (
                <p className="text-xs font-extrabold text-[var(--mh-ee)]">
                  Profile 100% complete — tap below to continue!
                </p>
              )}
            </div>
          </div>

          {/* Always-visible Profile Photo Card (native label-linked sr-only input + drag-and-drop + auto-save) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingPhoto(true);
            }}
            onDragLeave={() => setDraggingPhoto(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingPhoto(false);
              const dropped = e.dataTransfer.files?.[0] ?? null;
              void handlePhotoUpload(dropped);
            }}
            className={`rounded-[16px] border p-3.5 flex flex-wrap items-center gap-3.5 transition-colors ${
              draggingPhoto
                ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)]'
                : 'border-[var(--mh-line)] bg-[var(--mh-bg)]/55'
            }`}
          >
            <input
              id="pc-photo-input"
              ref={photoInputRef}
              type="file"
              accept="image/*"
              disabled={resizingPhoto}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                void handlePhotoUpload(file);
              }}
              className="sr-only"
            />

            {photo ? (
              <img
                src={photo}
                alt={fullName || profile.username}
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
              />
            ) : (
              <div className="h-16 w-16 rounded-full bg-gradient-to-br from-[#3b5bff] to-[#0d1b5e] text-white flex items-center justify-center text-lg font-extrabold shrink-0">
                {getInitials(fullName || profile.name || profile.username)}
              </div>
            )}

            <div className="flex-1 min-w-[200px] space-y-2">
              <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
                <Camera className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>{isStudent ? 'Profile photo (optional)' : 'Profile photo *'}</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="pc-photo-input"
                  className={`btn-tonal !min-h-[40px] !px-3.5 text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                    resizingPhoto ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{resizingPhoto ? 'Uploading...' : photo ? 'Change photo' : 'Add photo'}</span>
                </label>
                {photo && (
                  <button
                    type="button"
                    disabled={resizingPhoto}
                    onClick={() => void handleRemovePhoto()}
                    className="btn-tonal !min-h-[40px] !px-3 text-xs !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              {photoMessage ? (
                <p
                  role={photoMessage.tone === 'error' ? 'alert' : 'status'}
                  className={`text-[11px] font-bold ${
                    photoMessage.tone === 'error' ? 'text-[var(--mh-be)]' : 'text-[var(--mh-ee)]'
                  }`}
                >
                  {photoMessage.text}
                </p>
              ) : (
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Tap Add photo or drop a JPG, PNG, or WebP image here.
                </p>
              )}
            </div>
          </div>

          {/* Stepper Tabs */}
          <div className={`grid gap-2 ${isStudent ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {tabs.map((step) => {
              const Icon = step.icon;
              const active = activePart === step.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActivePart(step.id)}
                  className={`min-h-[48px] px-3 py-2 rounded-[14px] border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)] text-[var(--mh-primary)]'
                      : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-muted)]'
                  }`}
                >
                  {step.done ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
                  ) : (
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{step.label}</span>
                </button>
              );
            })}
          </div>

          {/* Section Form Body */}
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void handleSaveDraft(true);
            }}
            className="space-y-4"
            noValidate
          >
            {activePart === 'contact' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="pc-phone" className="mh-label block">
                    Phone number *
                  </label>
                  <input
                    id="pc-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      markDirty();
                      setPhone(e.target.value);
                    }}
                    placeholder="e.g. 0712 345 678"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="pc-email" className="mh-label block">
                    Email address {isStudent ? '' : '*'}
                  </label>
                  <input
                    id="pc-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      markDirty();
                      setEmail(e.target.value);
                    }}
                    placeholder={isStudent ? 'e.g. parent@example.com' : 'e.g. teacher@school.ac.ke'}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="pc-county" className="mh-label block">
                    County / Home town {isStudent ? '*' : '(optional)'}
                  </label>
                  <input
                    id="pc-county"
                    type="text"
                    value={county}
                    onChange={(e) => {
                      markDirty();
                      setCounty(e.target.value);
                    }}
                    placeholder="e.g. Kiambu"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="pc-referral-code" className="mh-label block">
                    Referral code (optional)
                  </label>
                  <input
                    id="pc-referral-code"
                    type="text"
                    value={referralCodeInput}
                    onChange={(e) => {
                      markDirty();
                      setReferralCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14));
                    }}
                    placeholder="Enter colleague's code if invited"
                    className="w-full font-mono uppercase"
                    maxLength={14}
                  />
                </div>
              </div>
            )}

            {/* Personal profile (Teachers & Staff — NO KEMIS) */}
            {!isStudent && activePart === 'personal' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="pc-fullname" className="mh-label block">
                    Full name *
                  </label>
                  <input
                    id="pc-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => {
                      markDirty();
                      setFullName(e.target.value);
                    }}
                    placeholder="Full name"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="pc-tsc" className="mh-label block">
                    TSC number (optional — schemes &amp; lesson plans)
                  </label>
                  <input
                    id="pc-tsc"
                    type="text"
                    value={tsc}
                    onChange={(e) => {
                      markDirty();
                      setTsc(e.target.value);
                    }}
                    placeholder="Auto-fills schemes & lesson plans"
                    className="w-full num"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="pc-role" className="mh-label block">
                    Role / Teaching focus *
                  </label>
                  <input
                    id="pc-role"
                    type="text"
                    value={roleDetail}
                    onChange={(e) => {
                      markDirty();
                      setRoleDetail(e.target.value);
                    }}
                    placeholder="e.g. Grade 6 Class Teacher / Accountant"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="pc-emergency" className="mh-label block">
                    Emergency contact / Next of kin
                  </label>
                  <input
                    id="pc-emergency"
                    type="text"
                    value={guardianName}
                    onChange={(e) => {
                      markDirty();
                      setGuardianName(e.target.value);
                    }}
                    placeholder="Optional name & phone"
                    className="w-full"
                  />
                </div>
              </div>
            )}

            {formError && (
              <p
                role="alert"
                className="rounded-xl bg-[var(--mh-be-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--mh-be)]"
              >
                {formError}
              </p>
            )}

            {/* Learner-specific sections (Learners ONLY) */}
            {isStudent && activePart === 'learner' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="mh-label block">Current Grade / Class *</label>
                  <input
                    type="text"
                    value={roleDetail}
                    onChange={(e) => {
                      markDirty();
                      setRoleDetail(e.target.value);
                    }}
                    placeholder="e.g. Grade 6"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="mh-label block">Parent / Guardian full name *</label>
                  <input
                    type="text"
                    value={guardianName}
                    onChange={(e) => {
                      markDirty();
                      setGuardianName(e.target.value);
                    }}
                    placeholder="Full name"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="mh-label block">Guardian phone number</label>
                  <input
                    type="tel"
                    value={guardianPhone}
                    onChange={(e) => {
                      markDirty();
                      setGuardianPhone(e.target.value);
                    }}
                    placeholder="e.g. 0722 000 000"
                    className="w-full"
                  />
                </div>
              </div>
            )}

            {isStudent && activePart === 'kemis' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="mh-label block">School KEMIS Code *</label>
                  <input
                    type="text"
                    value={kemisCode}
                    onChange={(e) => {
                      markDirty();
                      setKemisCode(e.target.value);
                    }}
                    placeholder="e.g. KE-20418"
                    className="w-full num"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="mh-label block">Learner UPI / Birth Cert No. *</label>
                  <input
                    type="text"
                    value={upiOrTsc}
                    onChange={(e) => {
                      markDirty();
                      setUpiOrTsc(e.target.value);
                    }}
                    placeholder="e.g. UPI-88412"
                    className="w-full num"
                  />
                </div>
              </div>
            )}

            {/* Status Checklist */}
            <div className="rounded-[16px] bg-[var(--mh-bg)]/70 border border-[var(--mh-line)] p-3 flex flex-wrap gap-3 text-xs font-semibold">
              {checks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'photo') {
                      triggerPhotoPicker();
                    } else {
                      setActivePart(item.tab);
                    }
                  }}
                  className="inline-flex items-center gap-1.5"
                >
                  {item.done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-[var(--mh-muted)]" aria-hidden="true" />
                  )}
                  <span className={item.done ? 'text-[var(--mh-ee)]' : 'text-[var(--mh-muted)]'}>
                    {item.label}
                  </span>
                </button>
              ))}
            </div>

            {/* Footer Controls: Save & continue later (always exits) OR Complete */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--mh-line)]">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveDraft(false)}
                className="btn-tonal !min-h-[48px] !px-4 text-xs sm:text-sm inline-flex items-center gap-1.5"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Save &amp; continue later</span>
              </button>

              <div className="flex items-center gap-2">
                {pct < 100 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isStudent) {
                        setActivePart(
                          activePart === 'contact'
                            ? 'learner'
                            : activePart === 'learner'
                            ? 'kemis'
                            : 'contact'
                        );
                      } else {
                        setActivePart(activePart === 'contact' ? 'personal' : 'contact');
                      }
                    }}
                    className="btn-tonal !min-h-[48px] !px-4 text-xs sm:text-sm"
                  >
                    Next section
                  </button>
                )}

                <SaveButton
                  type="submit"
                  saving={saving}
                  idleLabel={pct === 100 ? 'Complete & unlock (100%)' : `Finish (${pct}%)`}
                  savingLabel="Saving..."
                  className="!min-h-[48px] !px-5 text-xs sm:text-sm"
                />
              </div>
            </div>
          </form>
        </GlassCard>
      </div>
    </div>
  );
}
