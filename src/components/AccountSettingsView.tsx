import { Suspense, lazy, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  CheckCircle2,
  Gauge,
  KeyRound,
  LogOut,
  Mail,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLowData } from '../context/LowDataContext';
import { useToast } from '../context/ToastContext';
import { useDocs } from '../hooks/useDocs';
import { callEdgeFunction, callRecoverSave, callRecoverStatus, maskEmail } from '../lib/api';
import {
  getMyNotificationPreferences,
  saveMyNotificationPreferences,
} from '../lib/emailService';
import {
  buildAddressBookEntry,
  syncContactToAddressBook,
  syncStaffContactMaps,
} from '../lib/addressBook';
import { resizeImageUnderLimit } from '../lib/imageResize';
import {
  EMAIL_OTP_BLOCKED_MESSAGE,
  EMAIL_OTP_ELIGIBLE_SUMMARY,
  isEligibleForEmailOtpReset,
  sendPasswordResetOtp,
  verifyOtpAndResetPassword,
} from '../lib/otpAuth';
import { getStaffRolesMap, resolveStaffCategoryAndLabel } from '../lib/staffRoles';
import { isHeadTeacher } from '../lib/teachHelpers';
import { AppUpdateButton } from './PWAInstallButton';
import { BrandCustomizerSection } from './BrandCustomizerSection';
import { SignatoryPadSection } from './teach/SignatoryPadSection';
import { Chip, GlassCard, Pill, SaveButton } from './ui';

const FirebaseCloudSyncSection = lazy(() =>
  import('./FirebaseCloudSyncSection').then((m) => ({
    default: m.FirebaseCloudSyncSection,
  }))
);

const SECURITY_QUESTION_SUGGESTIONS = [
  'What is the name of the primary school you attended?',
  'What is the name of your favourite teacher?',
  'In which town or county were you born?',
  'What was your childhood nickname?',
  'What is your mother’s first name?',
  'What is the name of your first pet?',
] as const;

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'MH';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export function AccountSettingsView() {
  const { profile, activeSchoolId, isPlatformAdmin, updatePassword, refreshProfile, signOut } = useAuth();
  const { dataSaver, setDataSaver, sessionBytesLabel, resetSessionCounter } = useLowData();
  const { showError, showSuccess } = useToast();
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const { docs: schoolSettingsDocs } = useDocs('school');

  // Email notification preferences (`notification_preferences` RLS table)
  const [notifPrefs, setNotifPrefs] = useState({
    email_results: true,
    email_announcements: true,
    email_support: true,
    email_surveys: true,
  });
  const [loadingNotifPrefs, setLoadingNotifPrefs] = useState(false);
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);

  // Profile fields
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [photo, setPhoto] = useState('');
  const [tsc, setTsc] = useState('');
  const [resizingPhoto, setResizingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFormError, setProfileFormError] = useState<string | null>(null);

  // Password fields
  const [pwResetMode, setPwResetMode] = useState<'current' | 'otp'>('current');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);

  // Admin / Head Teacher Email OTP password reset state
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);

  // Recovery fields
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [maskedSavedEmail, setMaskedSavedEmail] = useState('');
  const [changeEmailOpen, setChangeEmailOpen] = useState(false);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [currentEmailPassword, setCurrentEmailPassword] = useState('');
  const [savingStaffEmail, setSavingStaffEmail] = useState(false);

  const isStaffUser =
    profile?.role === 'admin' || (profile?.role as string) === 'head' || profile?.role === 'teacher';

  useEffect(() => {
    if (!isStaffUser) return;
    callRecoverStatus()
      .then((res) => {
        if (res.set) {
          setMaskedSavedEmail(maskEmail(res.masked || res.email || ''));
        }
      })
      .catch(() => {
        // Ignore offline check
      });
  }, [isStaffUser]);
  const [question1, setQuestion1] = useState<string>(SECURITY_QUESTION_SUGGESTIONS[0]);
  const [answer1, setAnswer1] = useState('');
  const [question2, setQuestion2] = useState<string>(SECURITY_QUESTION_SUGGESTIONS[2]);
  const [answer2, setAnswer2] = useState('');
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [recoveryFormError, setRecoveryFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    const raw = profile as unknown as Record<string, unknown>;
    setName(profile.name ?? '');
    setUsername(profile.username ?? '');
    setPhoto(profile.photo ?? '');
    setTsc(profile.tsc ?? '');

    const emailVal =
      typeof raw.recovery_email === 'string'
        ? raw.recovery_email
        : typeof raw.email === 'string' && !raw.email.endsWith('@mwalimuhub.app')
        ? raw.email
        : '';
    if (emailVal) setRecoveryEmail(emailVal);

    if (typeof raw.q1 === 'string' && raw.q1.trim()) {
      setQuestion1(raw.q1);
    } else if (Array.isArray(raw.recovery_questions) && raw.recovery_questions[0]) {
      const firstQ = (raw.recovery_questions[0] as Record<string, unknown>)?.q;
      if (typeof firstQ === 'string' && firstQ.trim()) setQuestion1(firstQ);
    }

    if (typeof raw.q2 === 'string' && raw.q2.trim()) {
      setQuestion2(raw.q2);
    } else if (Array.isArray(raw.recovery_questions) && raw.recovery_questions[1]) {
      const secondQ = (raw.recovery_questions[1] as Record<string, unknown>)?.q;
      if (typeof secondQ === 'string' && secondQ.trim()) setQuestion2(secondQ);
    }

    let cancelled = false;
    setLoadingNotifPrefs(true);
    void getMyNotificationPreferences()
      .then((prefs) => {
        if (!cancelled && prefs) {
          setNotifPrefs({
            email_results: prefs.email_results,
            email_announcements: prefs.email_announcements,
            email_support: prefs.email_support,
            email_surveys: prefs.email_surveys,
          });
        }
      })
      .catch(() => {
        // Non-blocking fallback to defaults when row does not exist yet
      })
      .finally(() => {
        if (!cancelled) setLoadingNotifPrefs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const handleSaveNotifPrefs = async () => {
    setSavingNotifPrefs(true);
    try {
      await saveMyNotificationPreferences({
        school_id: activeSchoolId || profile?.school_id || null,
        ...notifPrefs,
      });
      showSuccess('Email notification preferences saved.');
    } catch (err) {
      showError(err);
    } finally {
      setSavingNotifPrefs(false);
    }
  };

  if (!profile) return null;

  const isStaff = profile.role !== 'student';
  const rawProfile = profile as unknown as Record<string, unknown>;
  const hasSavedRecovery = Boolean(
    rawProfile.recovery_email ||
      rawProfile.has_recovery ||
      rawProfile.recovery_set ||
      (Array.isArray(rawProfile.recovery_questions) && rawProfile.recovery_questions.length > 0)
  );

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    setResizingPhoto(true);
    setProfileFormError(null);
    try {
      const resized = await resizeImageUnderLimit(file, 240, 150 * 1024);
      setPhoto(resized);
      showSuccess('Photo ready. Tap Save profile to apply.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not process image.';
      setProfileFormError(msg);
      showError(err);
    } finally {
      setResizingPhoto(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileFormError(null);
    const cleanName = name.trim();
    const cleanUsername = username.trim();

    if (!cleanName) {
      setProfileFormError('Full name is required.');
      return;
    }
    if (!cleanUsername) {
      setProfileFormError('Username is required.');
      return;
    }

    setSavingProfile(true);
    try {
      const payload: Record<string, unknown> = {
        action: 'update_me',
        name: cleanName,
        username: cleanUsername,
        photo: photo.trim() || null,
      };
      if (isStaff) {
        payload.tsc = tsc.trim() || null;
      }

      await callEdgeFunction('api', payload);
      if (activeSchoolId || profile.school_id) {
        const entry = buildAddressBookEntry({
          id: profile.id,
          username: cleanUsername,
          name: cleanName,
          kind: isStaff ? 'staff' : 'learner',
          role: profile.role,
          tsc: isStaff ? tsc.trim() : undefined,
          photo: photo.trim(),
        });
        await syncContactToAddressBook(entry, { silent: true }).catch(() => {});
        if (isStaff) {
          await syncStaffContactMaps(
            {
              id: profile.id,
              username: cleanUsername,
              tsc: tsc.trim(),
              entry,
            },
            { silent: true }
          ).catch(() => {});
        }
      }
      await refreshProfile();
      showSuccess('Profile updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update profile.';
      setProfileFormError(msg);
      showError(err);
    } finally {
      setSavingProfile(false);
    }
  };

  const schoolSettingsBody =
    (schoolSettingsDocs.find((d) => d.path === 'school/settings')?.body as Record<string, unknown> | undefined) ??
    null;
  const staffRolesForOtp = getStaffRolesMap(staffContactsDocs);
  const canUseEmailOtp = isEligibleForEmailOtpReset(
    {
      id: profile.id,
      username: profile.username,
      school_id: profile.school_id,
      role: profile.role,
      trole: profile.trole,
    },
    {
      schoolSettingsBody,
      staffContactsRoles: staffRolesForOtp,
    }
  );

  const handleSendSelfOtp = async () => {
    setPasswordFormError(null);
    setSendingOtp(true);
    try {
      const res = await sendPasswordResetOtp({ scope: 'self_authenticated' });
      setOtpChallengeId(res.challengeId);
      setOtpMaskedEmail(res.maskedEmail);
      showSuccess(`6-digit OTP sent to ${res.maskedEmail}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send OTP to your email.';
      setPasswordFormError(msg);
      showError(err);
    } finally {
      setSendingOtp(false);
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordFormError(null);

    if (pwResetMode === 'otp' && canUseEmailOtp) {
      if (!otpChallengeId) {
        setPasswordFormError('Send the 6-digit OTP to your email first.');
        return;
      }
      if (!/^\d{6}$/.test(otpCode.trim())) {
        setPasswordFormError('Enter the 6-digit OTP code from your email.');
        return;
      }
      if (newPassword.length < 6) {
        setPasswordFormError('New password must be at least 6 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setPasswordFormError('New passwords do not match.');
        return;
      }

      setSavingPassword(true);
      try {
        await verifyOtpAndResetPassword({
          challengeId: otpChallengeId,
          otp: otpCode.trim(),
          newPassword,
        });
        setOtpChallengeId(null);
        setOtpCode('');
        setNewPassword('');
        setConfirmPassword('');
        showSuccess('Password reset via email OTP.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to verify OTP.';
        setPasswordFormError(msg);
        showError(err);
      } finally {
        setSavingPassword(false);
      }
      return;
    }

    if (!currentPassword || !newPassword) {
      setPasswordFormError('Enter your current password and a new password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordFormError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFormError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await updatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showSuccess('Password updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setPasswordFormError(msg);
      showError(err);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveRecovery = async (e: FormEvent) => {
    e.preventDefault();
    setRecoveryFormError(null);

    const cleanEmail = recoveryEmail.trim();
    const cleanQ1 = question1.trim();
    const cleanA1 = answer1.trim();
    const cleanQ2 = question2.trim();
    const cleanA2 = answer2.trim();

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setRecoveryFormError('Enter a valid recovery email address.');
      return;
    }
    if (!cleanEmail && (!cleanA1 || !cleanA2)) {
      setRecoveryFormError('Provide a recovery email or complete both security questions and answers.');
      return;
    }
    if ((cleanA1 && !cleanQ1) || (cleanA2 && !cleanQ2)) {
      setRecoveryFormError('Each answered recovery question must include a question.');
      return;
    }
    if (cleanA1 && cleanA2 && cleanQ1.toLowerCase() === cleanQ2.toLowerCase()) {
      setRecoveryFormError('Please choose two different security questions.');
      return;
    }

    setSavingRecovery(true);
    try {
      const questions: Array<{ q: string; a: string }> = [];
      if (cleanQ1 && cleanA1) questions.push({ q: cleanQ1, a: cleanA1 });
      if (cleanQ2 && cleanA2) questions.push({ q: cleanQ2, a: cleanA2 });

      await callEdgeFunction('api', {
        action: 'recovery_save',
        recovery_email: cleanEmail || null,
        email: cleanEmail || null,
        q1: cleanQ1 || null,
        a1: cleanA1 || null,
        q2: cleanQ2 || null,
        a2: cleanA2 || null,
        questions,
      });

      setAnswer1('');
      setAnswer2('');
      await refreshProfile();
      showSuccess('Account recovery settings saved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save recovery settings.';
      setRecoveryFormError(msg);
      showError(err);
    } finally {
      setSavingRecovery(false);
    }
  };

  const staffRolesMap = getStaffRolesMap(staffContactsDocs);
  const roleBadgeLabel =
    profile.role === 'teacher'
      ? resolveStaffCategoryAndLabel(profile, staffRolesMap).shortLabel
      : profile.role === 'admin'
      ? profile.school_id
        ? 'Head Teacher'
        : 'Platform Admin'
      : 'Learner';

  return (
    <div className="space-y-4 max-w-3xl">
      {/* Identity Summary Card */}
      <GlassCard as="section" padding="md" className="flex items-center gap-4">
        {photo ? (
          <img
            src={photo}
            alt={name || profile.username}
            referrerPolicy="no-referrer"
            className="h-14 w-14 rounded-full object-cover border border-[var(--mh-line)] shrink-0 shadow-[var(--mh-shadow-sm)]"
          />
        ) : (
          <div className="h-14 w-14 rounded-full bg-gradient-to-br from-[#3b5bff] to-[#0d1b5e] text-white flex items-center justify-center text-lg font-extrabold font-[var(--font-head)] shrink-0 shadow-[var(--mh-shadow-sm)]">
            {getInitials(name || profile.name || profile.username)}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
              {profile.name || profile.username}
            </h2>
            <Pill tone="me">{roleBadgeLabel}</Pill>
          </div>
          <p className="text-xs font-bold text-[var(--mh-muted)] truncate">
            {[
              `@${profile.username}`,
              profile.cgrade || null,
              profile.tsc ? `TSC ${profile.tsc}` : null,
              profile.learner_id ? `ID ${profile.learner_id}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </GlassCard>

      {/* Profile Details Form */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Profile details
          </h3>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="acct-name" className="mh-label block">
                Full name
              </label>
              <input
                id="acct-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label htmlFor="acct-username" className="mh-label block">
                Username
              </label>
              <input
                id="acct-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full"
              />
            </div>

            {isStaff && (
              <div className="space-y-1.5 min-w-0">
                <label htmlFor="acct-tsc" className="mh-label block">
                  TSC number
                </label>
                <input
                  id="acct-tsc"
                  type="text"
                  value={tsc}
                  onChange={(e) => setTsc(e.target.value)}
                  placeholder="Optional"
                  className="w-full"
                />
              </div>
            )}

            <div className="space-y-1.5 sm:col-span-2 min-w-0">
              <label htmlFor="acct-photo" className="mh-label block">
                Profile photo (upload or image URL)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="acct-photo"
                  type="text"
                  value={photo}
                  onChange={(e) => setPhoto(e.target.value)}
                  placeholder="https://... or upload an image"
                  className="w-full sm:w-auto sm:flex-1 min-w-[min(200px,100%)]"
                />

                <label className="btn-tonal !min-h-[52px] !px-4 text-xs cursor-pointer shrink-0">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>{resizingPhoto ? 'Preparing photo...' : 'Upload photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={resizingPhoto}
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>

                {photo && (
                  <button
                    type="button"
                    onClick={() => setPhoto('')}
                    className="btn-tonal !min-h-[52px] !px-4 text-xs !bg-[var(--mh-be-bg)] !text-[var(--mh-be)]"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                Uploaded photos are automatically resized to 240px max and under 150 KB.
              </p>
            </div>
          </div>

          {profileFormError && (
            <p role="alert" className="text-sm font-bold text-[var(--mh-be)]">
              {profileFormError}
            </p>
          )}

          <SaveButton
            type="submit"
            saving={savingProfile}
            disabled={resizingPhoto}
            idleLabel="Save profile"
            savingLabel="Saving..."
          />
        </form>
      </GlassCard>

      {/* Change Password */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Change password
            </h3>
          </div>

          {canUseEmailOtp && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip
                selected={pwResetMode === 'current'}
                onClick={() => {
                  setPwResetMode('current');
                  setPasswordFormError(null);
                }}
              >
                Current password
              </Chip>
              <Chip
                selected={pwResetMode === 'otp'}
                onClick={() => {
                  setPwResetMode('otp');
                  setPasswordFormError(null);
                }}
              >
                Email OTP
              </Chip>
            </div>
          )}
        </div>

        <p className="text-xs font-medium text-[var(--mh-muted)]">
          {canUseEmailOtp ? EMAIL_OTP_ELIGIBLE_SUMMARY : EMAIL_OTP_BLOCKED_MESSAGE}
        </p>

        <form onSubmit={handlePasswordChange} className="space-y-3.5 max-w-lg" noValidate>
          {pwResetMode === 'otp' && canUseEmailOtp ? (
            <div className="space-y-3">
              <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {otpChallengeId
                      ? `OTP sent to ${otpMaskedEmail}`
                      : recoveryEmail
                      ? `Send OTP to ${recoveryEmail}`
                      : 'Save a recovery email below first'}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                    Verify with a 6-digit code sent to your email to reset your password
                  </p>
                </div>
                <button
                  type="button"
                  disabled={sendingOtp}
                  onClick={() => void handleSendSelfOtp()}
                  className="btn-tonal !min-h-[42px] !px-3.5 text-xs shrink-0 inline-flex items-center gap-1.5"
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
                  <label htmlFor="acct-otp-code" className="mh-label block">
                    6-digit email OTP
                  </label>
                  <input
                    id="acct-otp-code"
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
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="acct-current-pw" className="mh-label block">
                Current password
              </label>
              <input
                id="acct-current-pw"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full"
              />
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="acct-new-pw" className="mh-label block">
                New password
              </label>
              <input
                id="acct-new-pw"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="acct-confirm-pw" className="mh-label block">
                Confirm new password
              </label>
              <input
                id="acct-confirm-pw"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full"
              />
            </div>
          </div>

          {passwordFormError && (
            <p role="alert" className="text-sm font-bold text-[var(--mh-be)]">
              {passwordFormError}
            </p>
          )}

          <SaveButton
            type="submit"
            saving={savingPassword}
            idleLabel={pwResetMode === 'otp' ? 'Verify OTP & reset password' : 'Update password'}
            savingLabel="Saving..."
          />
        </form>
      </GlassCard>

      {/* Account Recovery */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Account recovery
            </h3>
          </div>

          {hasSavedRecovery && (
            <Pill tone="ee">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Recovery configured</span>
            </Pill>
          )}
        </div>

        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Set a recovery email and two security questions to recover access if you forget your password.
        </p>

        <form onSubmit={handleSaveRecovery} className="space-y-4" noValidate>
          <div className="space-y-2 max-w-md">
            <label htmlFor="acct-recovery-email" className="mh-label block">
              Recovery email
            </label>
            {isStaffUser ? (
              <div className="space-y-2 rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-mono">
                    {maskedSavedEmail || maskEmail(recoveryEmail) || 'Not added yet'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setChangeEmailOpen((v) => !v)}
                    className="btn-tonal !min-h-[34px] !px-3 text-xs"
                  >
                    {changeEmailOpen ? 'Cancel' : maskedSavedEmail || recoveryEmail ? 'Change email' : 'Add email'}
                  </button>
                </div>
                {changeEmailOpen && (
                  <div className="space-y-2 pt-2 border-t border-[var(--mh-line)]">
                    <input
                      type="email"
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      placeholder="New email address"
                      className="w-full mh-input !min-h-[38px] text-xs"
                    />
                    <input
                      type="password"
                      value={currentEmailPassword}
                      onChange={(e) => setCurrentEmailPassword(e.target.value)}
                      placeholder="Current password (required)"
                      className="w-full mh-input !min-h-[38px] text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingStaffEmail}
                      onClick={async () => {
                        const clean = newStaffEmail.trim();
                        if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
                          showError('Enter a valid email address.');
                          return;
                        }
                        if (!currentEmailPassword) {
                          showError('Enter your current password to confirm.');
                          return;
                        }
                        setSavingStaffEmail(true);
                        try {
                          const res = await callRecoverSave(clean, currentEmailPassword);
                          setMaskedSavedEmail(maskEmail(res.masked || res.email || clean));
                          setRecoveryEmail(clean);
                          setNewStaffEmail('');
                          setCurrentEmailPassword('');
                          setChangeEmailOpen(false);
                          showSuccess(res.message || 'Recovery email updated.');
                        } catch (err) {
                          showError(err instanceof Error ? err.message : 'Could not update email.');
                        } finally {
                          setSavingStaffEmail(false);
                        }
                      }}
                      className="btn-primary !min-h-[38px] !px-4 text-xs"
                    >
                      {savingStaffEmail ? 'Saving...' : 'Save email'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <input
                id="acct-recovery-email"
                type="email"
                value={recoveryEmail}
                onChange={(e) => setRecoveryEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full"
              />
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 dark:bg-[#0e1730]/55 p-3.5">
              <label htmlFor="acct-q1" className="mh-label block">
                Security question 1
              </label>
              <select
                id="acct-q1"
                value={question1}
                onChange={(e) => setQuestion1(e.target.value)}
                className="w-full !text-xs"
              >
                {SECURITY_QUESTION_SUGGESTIONS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
                {!SECURITY_QUESTION_SUGGESTIONS.includes(
                  question1 as (typeof SECURITY_QUESTION_SUGGESTIONS)[number]
                ) &&
                  question1 && <option value={question1}>{question1}</option>}
              </select>

              <label htmlFor="acct-a1" className="mh-label block pt-1">
                Answer 1
              </label>
              <input
                id="acct-a1"
                type="text"
                value={answer1}
                onChange={(e) => setAnswer1(e.target.value)}
                placeholder={hasSavedRecovery ? 'Enter new answer to update' : 'Your answer'}
                className="w-full"
              />
            </div>

            <div className="min-w-0 space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 dark:bg-[#0e1730]/55 p-3.5">
              <label htmlFor="acct-q2" className="mh-label block">
                Security question 2
              </label>
              <select
                id="acct-q2"
                value={question2}
                onChange={(e) => setQuestion2(e.target.value)}
                className="w-full !text-xs"
              >
                {SECURITY_QUESTION_SUGGESTIONS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
                {!SECURITY_QUESTION_SUGGESTIONS.includes(
                  question2 as (typeof SECURITY_QUESTION_SUGGESTIONS)[number]
                ) &&
                  question2 && <option value={question2}>{question2}</option>}
              </select>

              <label htmlFor="acct-a2" className="mh-label block pt-1">
                Answer 2
              </label>
              <input
                id="acct-a2"
                type="text"
                value={answer2}
                onChange={(e) => setAnswer2(e.target.value)}
                placeholder={hasSavedRecovery ? 'Enter new answer to update' : 'Your answer'}
                className="w-full"
              />
            </div>
          </div>

          {recoveryFormError && (
            <p role="alert" className="text-sm font-bold text-[var(--mh-be)]">
              {recoveryFormError}
            </p>
          )}

          <SaveButton
            type="submit"
            saving={savingRecovery}
            idleLabel="Save recovery details"
            savingLabel="Saving..."
          />
        </form>
      </GlassCard>

      {/* [7] Teacher / DOS / Admin Digital Signatory */}
      {isStaff && <SignatoryPadSection compact />}

      {/* [3] Low Data Use: Data Saver & Session Usage Counter */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Data saver &amp; session usage
            </h3>
          </div>
          <Pill tone="me" className="num">
            <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{sessionBytesLabel} used</span>
          </Pill>
        </div>

        <label className="min-h-[52px] rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5 flex items-center justify-between gap-4 cursor-pointer">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Data saver mode (recommended)
            </p>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Turns off autoplay, background fun-facts fetches, and heavy animations to protect mobile bundles.
            </p>
          </div>
          <input
            type="checkbox"
            checked={dataSaver}
            onChange={(e) => {
              setDataSaver(e.target.checked);
              showSuccess(e.target.checked ? 'Data saver turned on.' : 'Data saver turned off.');
            }}
            className="h-5 w-5 rounded accent-[#0029b7] shrink-0"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="font-semibold text-[var(--mh-muted)]">
            Data used this session: <strong className="num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{sessionBytesLabel}</strong>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                resetSessionCounter();
                showSuccess('Session data counter reset.');
              }}
              className="btn-tonal !min-h-[40px] !px-3 !text-xs inline-flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset counter</span>
            </button>

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('mh:open-profile-completion'));
              }}
              className="btn-tonal !min-h-[40px] !px-3 !text-xs inline-flex items-center gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isStaff ? 'Profile completion & onboarding' : 'KEMIS & onboarding info'}
              </span>
            </button>
          </div>
        </div>
      </GlassCard>

      {/* School-wide Theme Color (read-only; controlled by Head Teacher / Admin) */}
      <div className="space-y-2.5">
        <BrandCustomizerSection
          mode="school"
          readOnly
          readOnlyNote={
            isHeadTeacher(profile) || isPlatformAdmin
              ? 'Manage your school-wide theme colour in School Settings so it updates every account in your school.'
              : 'Set by your Head Teacher or Administrator and applied automatically across all accounts in your school.'
          }
        />
        {(isHeadTeacher(profile) || isPlatformAdmin) && (
          <div className="flex justify-end">
            <Link
              to="/teach/settings"
              className="btn-tonal !min-h-[42px] !px-4 text-xs inline-flex items-center gap-1.5"
            >
              <span>Open School Settings</span>
            </Link>
          </div>
        )}
      </div>

      {/* Email Notification Preferences (notification_preferences RLS) */}
      <GlassCard as="section" padding="md" className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Email notification preferences
            </h3>
          </div>
          {loadingNotifPrefs && (
            <span className="text-xs font-semibold text-[var(--mh-muted)]">Syncing...</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[
            {
              key: 'email_results' as const,
              title: 'Results & report cards',
              desc: 'Notifications from schools@mwalimuhubkenya.co.ke',
            },
            {
              key: 'email_announcements' as const,
              title: 'School announcements',
              desc: 'Term updates and important school notices',
            },
            {
              key: 'email_support' as const,
              title: 'Support & ticket updates',
              desc: 'Replies and status alerts from supportdesk@mwalimuhubkenya.co.ke',
            },
            {
              key: 'email_surveys' as const,
              title: 'Feedback surveys',
              desc: 'Optional satisfaction requests from feedback@mwalimuhubkenya.co.ke',
            },
          ].map((item) => (
            <label
              key={item.key}
              className="min-h-[52px] rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3 flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {item.title}
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)] leading-snug">
                  {item.desc}
                </p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs[item.key]}
                onChange={(e) =>
                  setNotifPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
                className="h-5 w-5 rounded accent-[#0029b7] shrink-0"
              />
            </label>
          ))}
        </div>

        <div className="flex justify-end">
          <SaveButton
            type="button"
            saving={savingNotifPrefs}
            onClick={() => void handleSaveNotifPrefs()}
            idleLabel="Save email preferences"
            savingLabel="Saving..."
            className="!min-h-[44px] !px-4 text-xs"
          />
        </div>
      </GlassCard>

      {/* Firebase Cloud Sync & Notes (lazy-loaded on Account Settings only) */}
      <Suspense
        fallback={
          <GlassCard as="section" padding="md">
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Loading cloud sync options…
            </p>
          </GlassCard>
        }
      >
        <FirebaseCloudSyncSection />
      </Suspense>

      {/* Appearance, Install, Always-Visible Update Now & Sign Out */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <p className="text-xs font-semibold text-[var(--mh-muted)]">
          Light mode is permanently active for optimal classroom readability. Use the Personal light theme panel above to pick your accent colour and dashboard tile style.
        </p>

        {/* Always-visible Update now control (Platform Admin only) */}
        {isPlatformAdmin && <AppUpdateButton variant="row" />}

        <div className="border-t border-[var(--mh-line)] pt-3">
          <button
            type="button"
            onClick={() => void signOut()}
            className="btn-tonal w-full sm:w-auto !min-h-[48px] !px-5 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-sm"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
