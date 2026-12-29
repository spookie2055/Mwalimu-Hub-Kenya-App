import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  BookOpen,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router';
import classroomAvif360 from '../assets/images/opt/carousel_kenya_classroom-360.avif';
import classroomAvif600 from '../assets/images/opt/carousel_kenya_classroom-600.avif';
import classroomAvif760 from '../assets/images/opt/carousel_kenya_classroom-760.avif';
import classroomWebp360 from '../assets/images/opt/carousel_kenya_classroom-360.webp';
import classroomWebp600 from '../assets/images/opt/carousel_kenya_classroom-600.webp';
import classroomWebp760 from '../assets/images/opt/carousel_kenya_classroom-760.webp';
import classroomJpg600 from '../assets/images/opt/carousel_kenya_classroom-600.jpg';
import studyMaterialsAvif360 from '../assets/images/opt/carousel_study_materials-360.avif';
import studyMaterialsAvif600 from '../assets/images/opt/carousel_study_materials-600.avif';
import studyMaterialsAvif760 from '../assets/images/opt/carousel_study_materials-760.avif';
import studyMaterialsWebp360 from '../assets/images/opt/carousel_study_materials-360.webp';
import studyMaterialsWebp600 from '../assets/images/opt/carousel_study_materials-600.webp';
import studyMaterialsWebp760 from '../assets/images/opt/carousel_study_materials-760.webp';
import studyMaterialsJpg600 from '../assets/images/opt/carousel_study_materials-600.jpg';
import digitalLearningAvif360 from '../assets/images/opt/carousel_digital_learning-360.avif';
import digitalLearningAvif600 from '../assets/images/opt/carousel_digital_learning-600.avif';
import digitalLearningAvif760 from '../assets/images/opt/carousel_digital_learning-760.avif';
import digitalLearningWebp360 from '../assets/images/opt/carousel_digital_learning-360.webp';
import digitalLearningWebp600 from '../assets/images/opt/carousel_digital_learning-600.webp';
import digitalLearningWebp760 from '../assets/images/opt/carousel_digital_learning-760.webp';
import digitalLearningJpg600 from '../assets/images/opt/carousel_digital_learning-600.jpg';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  EMAIL_OTP_ELIGIBLE_SUMMARY,
  detectAndSendForgotPasswordOtp,
  verifyOtpAndResetPassword,
} from '../lib/otpAuth';
import { isSupabaseConfigured } from '../lib/supabase';

const CAROUSEL_SIZES = '(max-width: 1023px) calc(100vw - 64px), 300px';

interface CarouselSlide {
  avifSrcSet: string;
  webpSrcSet: string;
  fallbackSrc: string;
  width: number;
  height: number;
  alt: string;
  lead: string;
  brand: string;
  fallbackGradient: string;
}

const CAROUSEL_SLIDES: readonly CarouselSlide[] = [
  {
    avifSrcSet: `${classroomAvif360} 360w, ${classroomAvif600} 600w, ${classroomAvif760} 760w`,
    webpSrcSet: `${classroomWebp360} 360w, ${classroomWebp600} 600w, ${classroomWebp760} 760w`,
    fallbackSrc: classroomJpg600,
    width: 600,
    height: 800,
    alt: 'Kenyan primary school teacher guiding learners in a sunlit classroom',
    lead: 'Bring every Kenyan school\ntogether with',
    brand: 'Mwalimu Hub',
    fallbackGradient: 'linear-gradient(165deg, #2d425c 0%, #7d5f29 55%, #d9a441 100%)',
  },
  {
    avifSrcSet: `${studyMaterialsAvif360} 360w, ${studyMaterialsAvif600} 600w, ${studyMaterialsAvif760} 760w`,
    webpSrcSet: `${studyMaterialsWebp360} 360w, ${studyMaterialsWebp600} 600w, ${studyMaterialsWebp760} 760w`,
    fallbackSrc: studyMaterialsJpg600,
    width: 600,
    height: 800,
    alt: 'Open CBC curriculum textbooks and neatly arranged lesson plan notebooks on a sunlit desk',
    lead: 'Verified schemes, lesson plans\n& past papers in',
    brand: 'Public Library',
    fallbackGradient: 'linear-gradient(165deg, #3c3a2d 0%, #8a6c34 55%, #d9a441 100%)',
  },
  {
    avifSrcSet: `${digitalLearningAvif360} 360w, ${digitalLearningAvif600} 600w, ${digitalLearningAvif760} 760w`,
    webpSrcSet: `${digitalLearningWebp360} 360w, ${digitalLearningWebp600} 600w, ${digitalLearningWebp760} 760w`,
    fallbackSrc: digitalLearningJpg600,
    width: 600,
    height: 800,
    alt: 'Kenyan secondary school students collaborating over a tablet outdoors at golden hour',
    lead: 'Your warm CBC study\n& teaching buddy',
    brand: 'Wafula AI',
    fallbackGradient: 'linear-gradient(165deg, #214034 0%, #5c7542 55%, #c99a3e 100%)',
  },
];

/**
 * Geometric Mwalimu Hub emblem crafted for the warm cream authentication card.
 */
function MwalimuCreamLogo({ className = 'h-7 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Mwalimu Hub logo"
      className={className}
    >
      <path d="M4 4L50 42V60L18 33V92H4V4Z" fill="#181510" />
      <path d="M36 92V47L90 4V23L50 55V92H36Z" fill="#f2a93b" />
      <path d="M102 4H116V92H102V54H72V92H58V54L74 41H102V4Z" fill="#0038c7" />
    </svg>
  );
}

/**
 * Subtle geometric constellation line-art backdrop matching the reference aesthetic.
 */
function ConstellationBackdrop() {
  return (
    <svg
      className="fixed inset-0 w-full h-full z-0 pointer-events-none select-none"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g stroke="#d9d2c2" strokeWidth="1" fill="none" opacity="0.9">
        <path d="M60 240 L220 90 L340 180 L520 60" />
        <path d="M980 70 L1160 150 L1330 60 L1420 210" />
        <path d="M40 620 L180 760 L360 700 L470 850" />
        <path d="M1020 800 L1180 700 L1360 780" />
        <path d="M720 30 L660 160 L820 120" />
        <path d="M90 420 L30 560" />
        <path d="M1400 420 L1300 520 L1420 620" />
      </g>
      <g fill="#c4bca9">
        <circle cx="60" cy="240" r="3" />
        <circle cx="220" cy="90" r="3" />
        <circle cx="340" cy="180" r="2.5" />
        <circle cx="520" cy="60" r="3" />
        <circle cx="980" cy="70" r="3" />
        <circle cx="1160" cy="150" r="2.5" />
        <circle cx="1330" cy="60" r="3" />
        <circle cx="1420" cy="210" r="2.5" />
        <circle cx="40" cy="620" r="3" />
        <circle cx="180" cy="760" r="2.5" />
        <circle cx="360" cy="700" r="3" />
        <circle cx="470" cy="850" r="2.5" />
        <circle cx="1020" cy="800" r="3" />
        <circle cx="1180" cy="700" r="2.5" />
        <circle cx="1360" cy="780" r="3" />
        <circle cx="720" cy="30" r="2.5" />
        <circle cx="660" cy="160" r="3" />
        <circle cx="820" cy="120" r="2.5" />
        <circle cx="90" cy="420" r="2.5" />
        <circle cx="30" cy="560" r="3" />
        <circle cx="1400" cy="420" r="2.5" />
        <circle cx="1300" cy="520" r="3" />
        <circle cx="1420" cy="620" r="2.5" />
      </g>
    </svg>
  );
}

const INPUT_CLASS =
  'w-full !h-[44px] !min-h-[44px] !rounded-full !border !border-[#e7e1d2] !bg-transparent dark:!bg-transparent hover:!border-[#d6cebc] focus:!border-[#c9c2ae] focus:!bg-white/70 dark:focus:!bg-white/70 !text-[#181510] dark:!text-[#181510] placeholder:!text-[#a69f8f] dark:placeholder:!text-[#a69f8f] !text-[13.5px] !font-medium !px-[18px] !shadow-none focus-visible:!outline-none focus-visible:!ring-4 focus-visible:!ring-[#141414]/5 transition-[border-color,box-shadow,background-color] duration-200';

const LABEL_CLASS = 'block text-[12.5px] font-bold text-[#2a2620] mb-1.5';

export function SignInScreen() {
  const { signIn, requestPasswordReset, returnToPath } = useAuth();
  const { showSuccess } = useToast();

  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [contactHeadNotice, setContactHeadNotice] = useState<string | null>(null);
  const [contactHeadTarget, setContactHeadTarget] = useState<{
    username: string;
    roleLabel: string;
  } | null>(null);
  const [headRequestSent, setHeadRequestSent] = useState(false);
  const [sendingHeadRequest, setSendingHeadRequest] = useState(false);
  const [otpResetNotice, setOtpResetNotice] = useState<string | null>(null);

  // Email / Username OTP state (validated server-side for eligible leadership roles)
  const [otpFlow, setOtpFlow] = useState<'username' | 'email'>('email');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpNewPassword, setOtpNewPassword] = useState('');
  const [otpConfirmPassword, setOtpConfirmPassword] = useState('');
  const [showOtpPassword, setShowOtpPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Carousel state — defer slides 1 & 2 until shortly before transition or user click
  const [slideIndex, setSlideIndex] = useState(0);
  const [mountedSlides, setMountedSlides] = useState<number[]>([0]);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [failedSlides, setFailedSlides] = useState<Record<number, boolean>>({});
  const [reducedMotion, setReducedMotion] = useState(false);

  // Height-lock state prevents vertical jump when switching Sign In <-> Reset Password
  const cardRef = useRef<HTMLElement | null>(null);
  const [lockedMinHeight, setLockedMinHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const ensureSlideMounted = useCallback((idx: number) => {
    setMountedSlides((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
  }, []);

  useEffect(() => {
    if (carouselPaused || tabHidden) return;
    const nextIdx = (slideIndex + 1) % CAROUSEL_SLIDES.length;
    const prefetchTimer = window.setTimeout(() => {
      ensureSlideMounted(nextIdx);
    }, 2400);
    const advanceTimer = window.setTimeout(() => {
      ensureSlideMounted(nextIdx);
      setSlideIndex(nextIdx);
    }, 4000);
    return () => {
      window.clearTimeout(prefetchTimer);
      window.clearTimeout(advanceTimer);
    };
  }, [slideIndex, carouselPaused, tabHidden, ensureSlideMounted]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!formError) return;
    const timer = window.setTimeout(() => {
      setFormError(null);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [formError]);

  const measureHeight = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    // Grow-only lock keeps the card height steady across Sign In <-> Reset toggles on desktop
    if (window.innerWidth < 1024) {
      setLockedMinHeight(undefined);
      return;
    }
    const natural = el.scrollHeight;
    setLockedMinHeight((prev) => (prev === undefined || natural > prev ? natural : prev));
  }, []);

  useLayoutEffect(() => {
    measureHeight();
  }, [measureHeight, mode, otpSent, contactHeadNotice]);

  useEffect(() => {
    let timer: number | undefined;
    const handleResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (window.innerWidth < 1024) {
          setLockedMinHeight(undefined);
        } else {
          setLockedMinHeight(undefined);
          window.requestAnimationFrame(measureHeight);
        }
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    if (document.fonts?.ready) {
      document.fonts.ready.then(measureHeight).catch(() => {});
    }
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [measureHeight]);

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setOtpResetNotice(null);
    const missingUser = !username.trim();
    const missingPass = !password;
    setUsernameError(missingUser ? 'Enter your username.' : null);
    setPasswordError(missingPass ? 'Enter your password.' : null);
    if (missingUser || missingPass) return;

    setSubmitting(true);
    try {
      await signIn(username, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnifiedForgotDetect = async (e?: FormEvent) => {
    e?.preventDefault();
    setFormError(null);
    setContactHeadNotice(null);
    setContactHeadTarget(null);
    setHeadRequestSent(false);

    const ident = otpFlow === 'email' ? (otpEmail || username).trim() : username.trim();
    if (!ident) {
      setFormError(
        otpFlow === 'email'
          ? 'Enter your registered recovery email address first.'
          : 'Enter your username first.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await detectAndSendForgotPasswordOtp(ident);
      if (res.username) {
        setUsername(res.username);
      }
      if (res.flow === 'otp') {
        setOtpChallengeId(res.challengeId);
        setOtpMaskedEmail(res.maskedEmail);
        setOtpSent(true);
        setResendCooldown(60);
        showSuccess(`6-digit OTP sent to ${res.maskedEmail}`);
      } else {
        setOtpChallengeId(null);
        setOtpSent(false);
        setContactHeadTarget({
          username: res.username || ident,
          roleLabel: res.roleLabel || 'User',
        });
        setContactHeadNotice(
          res.message || 'Please request a password reset through your Head Teacher account.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send OTP verification code.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestHeadTeacherReset = async () => {
    const targetUsername = (contactHeadTarget?.username || username).trim();
    if (!targetUsername) {
      setFormError('Enter your username first so your Head Teacher can identify your account.');
      return;
    }
    setFormError(null);
    setSendingHeadRequest(true);
    try {
      await requestPasswordReset(targetUsername);
      setHeadRequestSent(true);
      showSuccess('Password reset request sent to your Head Teacher.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not send request. Please contact your Head Teacher directly.';
      setFormError(msg);
    } finally {
      setSendingHeadRequest(false);
    }
  };

  const handleVerifyOtpReset = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!otpChallengeId) {
      setFormError('Request an OTP code first.');
      return;
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setFormError('Enter the 6-digit OTP code from your email.');
      return;
    }
    if (otpNewPassword.length < 6) {
      setFormError('New password must be at least 6 characters.');
      return;
    }
    if (otpNewPassword !== otpConfirmPassword) {
      setFormError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifyOtpAndResetPassword({
        challengeId: otpChallengeId,
        otp: otpCode.trim(),
        newPassword: otpNewPassword,
      });
      if (res.username) setUsername(res.username);

      setPassword('');
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setOtpNewPassword('');
      setOtpConfirmPassword('');
      setContactHeadNotice(null);
      setContactHeadTarget(null);
      setHeadRequestSent(false);
      setResendCooldown(0);
      setMode('signin');
      setOtpResetNotice('Password updated via email OTP. Sign in with your new password.');
      showSuccess('Password reset complete.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify OTP.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (next: 'signin' | 'forgot') => {
    if (next === mode) return;
    setMode(next);
    setFormError(null);
    setUsernameError(null);
    setPasswordError(null);
    setContactHeadNotice(null);
    setContactHeadTarget(null);
    setHeadRequestSent(false);
    if (next === 'signin') {
      setOtpChallengeId(null);
      setOtpSent(false);
      setOtpCode('');
      setResendCooldown(0);
    }
  };

  const activeSlide = CAROUSEL_SLIDES[slideIndex] ?? CAROUSEL_SLIDES[0];

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-4 sm:p-7 bg-[#f6f1e6] text-[#181510] relative overflow-x-hidden font-[var(--font-display)]">
      <ConstellationBackdrop />

      <main
        ref={cardRef}
        style={lockedMinHeight ? { minHeight: `${lockedMinHeight}px` } : undefined}
        className="relative z-10 w-full max-w-[560px] lg:max-w-[880px] bg-[#fcfaf5] rounded-[28px] grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-6 lg:gap-11 p-5 sm:p-9 shadow-[0_30px_70px_-25px_rgba(90,80,50,0.35)] rise"
      >
        {/* Left column: height-matched media carousel */}
        <section
          aria-label="Mwalimu Hub highlights"
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') setCarouselPaused(true);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setCarouselPaused(false);
          }}
          className="relative rounded-[24px] overflow-hidden min-h-[290px] sm:min-h-[340px] lg:min-h-[460px] h-full"
          style={{ background: activeSlide.fallbackGradient }}
        >
          {CAROUSEL_SLIDES.map((slide, idx) => {
            const isActive = idx === slideIndex;
            const isLcpSlide = idx === 0;
            const shouldMount = isLcpSlide || isActive || mountedSlides.includes(idx);
            const hasFailed = Boolean(failedSlides[idx]);
            return (
              <div
                key={slide.brand}
                aria-hidden={!isActive}
                className={`absolute inset-0 will-change-[opacity,transform] ${
                  reducedMotion
                    ? isActive
                      ? 'opacity-100 z-[1]'
                      : 'opacity-0 z-0 pointer-events-none'
                    : `transition-[opacity,transform] duration-700 ease-out ${
                        isActive
                          ? 'opacity-100 scale-100 z-[1]'
                          : 'opacity-0 scale-[1.05] z-0 pointer-events-none'
                      }`
                }`}
              >
                {shouldMount && !hasFailed ? (
                  <picture className="block w-full h-full">
                    <source type="image/avif" srcSet={slide.avifSrcSet} sizes={CAROUSEL_SIZES} />
                    <source type="image/webp" srcSet={slide.webpSrcSet} sizes={CAROUSEL_SIZES} />
                    <img
                      src={slide.fallbackSrc}
                      alt={slide.alt}
                      width={slide.width}
                      height={slide.height}
                      loading={isLcpSlide ? 'eager' : 'lazy'}
                      decoding={isLcpSlide ? 'sync' : 'async'}
                      fetchPriority={isLcpSlide ? 'high' : 'low'}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedSlides((prev) => ({
                          ...prev,
                          [idx]: true,
                        }))
                      }
                      className="w-full h-full object-cover object-center block"
                    />
                  </picture>
                ) : (
                  <div className="w-full h-full" style={{ background: slide.fallbackGradient }} />
                )}
              </div>
            );
          })}

          {/* Measured bottom contrast scrim */}
          <div className="absolute inset-0 z-[2] flex flex-col justify-end p-[22px] pb-[42px] bg-gradient-to-t from-[#161006]/82 via-[#161006]/28 to-transparent text-white">
            <p className="text-[15px] font-medium leading-[1.35] text-white/95 whitespace-pre-line">
              {activeSlide.lead}
            </p>
            <p className="text-[27px] font-extrabold tracking-[0.2px] leading-tight text-[#f2a93b] mt-2">
              {activeSlide.brand}
            </p>
          </div>

          {/* Slide dot indicators — compositor-only transform/opacity animation */}
          <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-[3] flex items-center gap-1.5">
            {CAROUSEL_SLIDES.map((slide, idx) => {
              const isActive = idx === slideIndex;
              return (
                <button
                  key={slide.brand}
                  type="button"
                  onMouseEnter={() => ensureSlideMounted(idx)}
                  onFocus={() => ensureSlideMounted(idx)}
                  onClick={() => {
                    ensureSlideMounted(idx);
                    setSlideIndex(idx);
                  }}
                  aria-label={`Slide ${idx + 1}: ${slide.brand}`}
                  aria-current={isActive ? 'true' : undefined}
                  className="!min-h-[24px] w-[20px] flex items-center justify-center bg-transparent border-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-1 rounded-full"
                >
                  <span className="relative block w-[18px] h-[6px] rounded-full overflow-hidden">
                    <span
                      className={`block w-full h-full rounded-full bg-white origin-center transition-[transform,opacity] duration-300 ease-out will-change-transform ${
                        isActive ? 'scale-x-100 opacity-100' : 'scale-x-[0.333] opacity-55 hover:opacity-80'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right column: height-locked authentication & public-access panel */}
        <section className="flex flex-col justify-center py-1 lg:py-2 lg:pr-3 max-w-[500px] w-full mx-auto">
          {/* Brand wordmark */}
          <div className="flex items-center justify-center gap-2.5">
            <MwalimuCreamLogo className="h-7 w-auto shrink-0 select-none" />
            <span className="text-[15.5px] font-extrabold tracking-tight text-[#181510]">
              Mwalimu Hub
            </span>
          </div>

          {/* Segmented mode switcher */}
          <div
            role="tablist"
            aria-label="Account access mode"
            className="mt-5 mx-auto w-max flex items-center gap-1 p-1 border border-[#e7e1d2] rounded-full bg-[#fcfaf5]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`!min-h-[36px] h-[36px] px-5 sm:px-6 rounded-full border-0 text-[12px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-[#141414] focus-visible:outline-offset-2 ${
                mode === 'signin'
                  ? 'bg-[#141414] text-white shadow-[0_6px_14px_-6px_rgba(0,0,0,0.45)]'
                  : 'bg-transparent text-[#181510] hover:bg-[#f0eadd]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'forgot'}
              onClick={() => switchMode('forgot')}
              className={`!min-h-[36px] h-[36px] px-5 sm:px-6 rounded-full border-0 text-[12px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-[#141414] focus-visible:outline-offset-2 ${
                mode === 'forgot'
                  ? 'bg-[#141414] text-white shadow-[0_6px_14px_-6px_rgba(0,0,0,0.45)]'
                  : 'bg-transparent text-[#181510] hover:bg-[#f0eadd]'
              }`}
            >
              Reset Password
            </button>
          </div>

          <h1 className="text-center text-[15.5px] font-bold text-[#181510] mt-5 mb-5 [text-wrap:balance]">
            {mode === 'signin'
              ? 'CBC school workspace, resources & Wafula AI'
              : 'Reset your school account password'}
          </h1>

          {/* Public access quick row (mirrors reference rounded icon-badge buttons) */}
          <p className="text-[12.5px] font-bold text-[#181510] mb-2.5">
            Explore without school login
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <Link
              to="/library"
              className="flex-1 min-w-0 !min-h-[46px] h-[46px] flex items-center justify-center gap-2.5 px-3 border border-[#e7e1d2] rounded-full bg-transparent text-[#181510] text-[12px] font-bold whitespace-nowrap hover:border-[#cfc8b4] hover:-translate-y-0.5 hover:shadow-[0_8px_18px_-10px_rgba(90,80,50,0.32)] transition-[border-color,transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-[#141414] focus-visible:outline-offset-2"
            >
              <span
                aria-hidden="true"
                className="w-[26px] h-[26px] rounded-full bg-[#141414] text-white grid place-items-center shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" />
              </span>
              <span>Public Library</span>
            </Link>
            <Link
              to="/wafula"
              className="flex-1 min-w-0 !min-h-[46px] h-[46px] flex items-center justify-center gap-2.5 px-3 border border-[#e7e1d2] rounded-full bg-transparent text-[#181510] text-[12px] font-bold whitespace-nowrap hover:border-[#cfc8b4] hover:-translate-y-0.5 hover:shadow-[0_8px_18px_-10px_rgba(90,80,50,0.32)] transition-[border-color,transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-[#141414] focus-visible:outline-offset-2"
            >
              <span
                aria-hidden="true"
                className="w-[26px] h-[26px] rounded-full bg-[#141414] text-white grid place-items-center shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" />
              </span>
              <span>Wafula AI</span>
            </Link>
          </div>

          {/* Unboxed teacher store quick links (separate from school login) */}
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11.5px] font-semibold text-[#6e675a]">
            <Link to="/library/schemes-of-work" className="!min-h-[28px] inline-flex items-center hover:text-[#181510] underline-offset-4 hover:underline whitespace-nowrap">
              CBC Schemes of Work
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/library/lesson-plans" className="!min-h-[28px] inline-flex items-center hover:text-[#181510] underline-offset-4 hover:underline whitespace-nowrap">
              CBC Lesson Plans
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/library/past-papers" className="!min-h-[28px] inline-flex items-center hover:text-[#181510] underline-offset-4 hover:underline whitespace-nowrap">
              Past Papers
            </Link>
          </div>
          <p className="text-center text-[10.5px] font-medium text-[#7b7466] mt-0.5">
            Public Library uses email sign-in with M-Pesa / SMS — separate from school login.
          </p>

          {/* Hairline OR divider */}
          <div className="relative border-t border-[#e7e1d2] my-5" role="separator">
            <span className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 bg-[#fcfaf5] px-3 text-[10.5px] font-bold tracking-[0.6px] text-[#5e584c] uppercase">
              Or school account
            </span>
          </div>

          {/* Status banners */}
          {!isSupabaseConfigured && (
            <div className="mb-3.5 rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 text-center">
              Set <code className="font-bold">VITE_SUPABASE_ANON_KEY</code> to connect to the live server.
            </div>
          )}

          {returnToPath && mode === 'signin' && (
            <div
              role="status"
              className="mb-3.5 rounded-2xl bg-[#f1ebde] border border-[#e2dac8] px-3.5 py-2 text-xs font-semibold text-[#2a2620] text-center"
            >
              Sign in again to return to your previous page.
            </div>
          )}

          {otpResetNotice && mode === 'signin' && (
            <div
              role="status"
              className="mb-3.5 rounded-2xl bg-[#eaf6ef] border border-[#b9dfc6] px-3.5 py-2 text-xs font-bold text-[#1f6b3e] text-center"
            >
              {otpResetNotice}
            </div>
          )}

          {/* Height-locked form area */}
          {mode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-3.5" noValidate>
              <div>
                <label htmlFor="signin-username" className={LABEL_CLASS}>
                  Username
                </label>
                <input
                  id="signin-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={Boolean(usernameError)}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (usernameError) setUsernameError(null);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Enter your school username"
                  className={`${INPUT_CLASS} ${usernameError ? '!border-[#b56a68]' : ''}`}
                />
                {usernameError && (
                  <p role="status" className="text-[11.5px] font-semibold text-[#8f413f] mt-1 ml-2">
                    {usernameError}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signin-password" className={LABEL_CLASS}>
                  Password
                </label>
                <div className="relative flex items-center">
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    aria-invalid={Boolean(passwordError)}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Enter your password"
                    className={`${INPUT_CLASS} !pr-11 ${passwordError ? '!border-[#b56a68]' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-1 !min-h-[38px] !w-[38px] !h-[38px] rounded-full bg-transparent border-0 inline-flex items-center justify-center text-[#7c7568] hover:text-[#181510] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#141414]"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {passwordError && (
                  <p role="status" className="text-[11.5px] font-semibold text-[#8f413f] mt-1 ml-2">
                    {passwordError}
                  </p>
                )}
              </div>

              {formError && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#f9efee] border border-[#e6ccca] px-3.5 py-2 text-xs font-semibold text-[#7d3b39] text-center"
                >
                  {formError}
                </div>
              )}

              <div className="pt-1 flex flex-col items-center gap-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-[168px] !min-h-[44px] h-[44px] rounded-full border-0 bg-[#141414] hover:bg-[#23201c] hover:-translate-y-0.5 hover:shadow-[0_12px_24px_-10px_rgba(0,0,0,0.5)] disabled:opacity-70 disabled:hover:translate-y-0 text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-[transform,box-shadow,background-color,opacity] duration-200 focus-visible:outline-2 focus-visible:outline-[#141414] focus-visible:outline-offset-2"
                >
                  {submitting && (
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 border-2 border-white/35 border-t-white rounded-full animate-spin"
                    />
                  )}
                  <span>{submitting ? 'Signing in...' : 'Login'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="!min-h-[32px] h-[32px] inline-flex items-center gap-1.5 text-xs font-bold text-[#5e584c] hover:text-[#181510] bg-transparent border-0 cursor-pointer px-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back to login</span>
                </button>
              </div>

              <p className="text-[11.5px] font-medium text-[#6e675a] leading-relaxed">
                {otpSent || otpChallengeId
                  ? 'Enter the 6-digit OTP code sent to your recovery email.'
                  : EMAIL_OTP_ELIGIBLE_SUMMARY}
              </p>

              {contactHeadNotice ? (
                <div className="space-y-3">
                  <div
                    role="status"
                    className="rounded-2xl bg-[#f1ebde] border border-[#e2dac8] px-3.5 py-3 text-xs text-[#2a2620] font-semibold leading-relaxed space-y-1"
                  >
                    <p>{contactHeadNotice}</p>
                    {contactHeadTarget?.username && (
                      <p className="text-[#6e675a] text-[11px]">
                        Account: @{contactHeadTarget.username} ({contactHeadTarget.roleLabel})
                      </p>
                    )}
                  </div>

                  {headRequestSent ? (
                    <div
                      role="status"
                      className="rounded-2xl bg-[#eaf6ef] border border-[#b9dfc6] px-3.5 py-2.5 text-xs font-bold text-[#1f6b3e] text-center"
                    >
                      Request sent! Your Head Teacher can approve it and share your temporary password.
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={sendingHeadRequest}
                      onClick={() => void handleRequestHeadTeacherReset()}
                      className="w-full !min-h-[44px] h-[44px] rounded-full border-0 bg-[#141414] hover:bg-[#23201c] disabled:opacity-70 text-white text-xs font-bold cursor-pointer"
                    >
                      {sendingHeadRequest ? 'Sending request...' : 'Request reset from Head Teacher'}
                    </button>
                  )}

                  {formError && (
                    <div
                      role="status"
                      className="rounded-2xl bg-[#f9efee] border border-[#e6ccca] px-3.5 py-2 text-xs font-semibold text-[#7d3b39] text-center"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setContactHeadNotice(null);
                        setContactHeadTarget(null);
                        setHeadRequestSent(false);
                        setFormError(null);
                      }}
                      className="flex-1 !min-h-[40px] h-[40px] rounded-full border border-[#e7e1d2] bg-transparent hover:bg-[#f0eadd] text-[#181510] text-xs font-bold cursor-pointer"
                    >
                      Try another account
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="flex-1 !min-h-[40px] h-[40px] rounded-full border-0 bg-[#141414] hover:bg-[#23201c] text-white text-xs font-bold cursor-pointer"
                    >
                      Back to Login
                    </button>
                  </div>
                </div>
              ) : !otpSent && !otpChallengeId ? (
                <form onSubmit={handleUnifiedForgotDetect} className="space-y-3" noValidate>
                  <div className="grid grid-cols-2 gap-1 rounded-full bg-[#f1ebde] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpFlow('email');
                        setFormError(null);
                      }}
                      className={`!min-h-[34px] h-[34px] rounded-full border-0 text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        otpFlow === 'email' ? 'bg-[#141414] text-white' : 'bg-transparent text-[#5e584c] hover:text-[#181510]'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Email OTP</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpFlow('username');
                        setFormError(null);
                      }}
                      className={`!min-h-[34px] h-[34px] rounded-full border-0 text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        otpFlow === 'username' ? 'bg-[#141414] text-white' : 'bg-transparent text-[#5e584c] hover:text-[#181510]'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Username</span>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor={otpFlow === 'email' ? 'reset-email' : 'reset-username'}
                      className={LABEL_CLASS}
                    >
                      {otpFlow === 'email' ? 'Recovery Email' : 'School Username'}
                    </label>
                    {otpFlow === 'email' ? (
                      <input
                        id="reset-email"
                        type="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={otpEmail}
                        onChange={(e) => {
                          setOtpEmail(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="name@school.ac.ke"
                        className={INPUT_CLASS}
                      />
                    ) : (
                      <input
                        id="reset-username"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="e.g. wanjiku.m"
                        className={INPUT_CLASS}
                      />
                    )}
                  </div>

                  {formError && (
                    <div
                      role="status"
                      className="rounded-2xl bg-[#f9efee] border border-[#e6ccca] px-3.5 py-2 text-xs font-semibold text-[#7d3b39] text-center"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="flex justify-center pt-1">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-w-[180px] px-6 !min-h-[44px] h-[44px] rounded-full border-0 bg-[#141414] hover:bg-[#23201c] disabled:opacity-70 text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-[transform,box-shadow,background-color] duration-200"
                    >
                      {submitting
                        ? 'Checking account...'
                        : otpFlow === 'email'
                          ? 'Send 6-digit OTP'
                          : 'Continue'}
                    </button>
                  </div>

                  <p className="text-[10.5px] font-medium text-[#7b7466] text-center leading-snug">
                    Learners, teachers, and staff: enter your username above to request a reset through your Head Teacher.
                  </p>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtpReset} className="space-y-3" noValidate>
                  <div className="rounded-2xl bg-[#f1ebde] px-3.5 py-2 text-[11px] font-semibold text-[#2a2620] flex items-center justify-between gap-2">
                    <span className="truncate">Code sent to {otpMaskedEmail}</span>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void handleUnifiedForgotDetect()}
                      className="!min-h-[28px] underline font-bold shrink-0 inline-flex items-center gap-1 disabled:opacity-50 bg-transparent border-0 cursor-pointer text-[#181510]"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>{resendCooldown > 0 ? `${resendCooldown}s` : 'Resend'}</span>
                    </button>
                  </div>

                  <input
                    id="signin-otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (formError) setFormError(null);
                    }}
                    placeholder="123456"
                    className={`${INPUT_CLASS} text-center tracking-[0.35em] !font-extrabold`}
                  />

                  <div className="relative flex items-center">
                    <input
                      id="signin-otp-pw"
                      type={showOtpPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={otpNewPassword}
                      onChange={(e) => {
                        setOtpNewPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="New password (min 6 chars)"
                      className={`${INPUT_CLASS} !pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowOtpPassword((p) => !p)}
                      aria-label={showOtpPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 !min-h-[38px] !w-[38px] !h-[38px] rounded-full bg-transparent border-0 inline-flex items-center justify-center text-[#7c7568] hover:text-[#181510] cursor-pointer"
                    >
                      {showOtpPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <input
                    id="signin-otp-confirm"
                    type={showOtpPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={otpConfirmPassword}
                    onChange={(e) => {
                      setOtpConfirmPassword(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Confirm new password"
                    className={INPUT_CLASS}
                  />

                  {formError && (
                    <div
                      role="status"
                      className="rounded-2xl bg-[#f9efee] border border-[#e6ccca] px-3.5 py-2 text-xs font-semibold text-[#7d3b39] text-center"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setOtpChallengeId(null);
                        setOtpSent(false);
                        setOtpCode('');
                        setFormError(null);
                        setResendCooldown(0);
                      }}
                      className="!min-h-[42px] h-[42px] px-4 rounded-full border border-[#e7e1d2] bg-transparent hover:bg-[#f0eadd] text-[#181510] text-xs font-bold cursor-pointer"
                    >
                      Change
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 !min-h-[42px] h-[42px] rounded-full border-0 bg-[#141414] hover:bg-[#23201c] disabled:opacity-70 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      <span>{submitting ? 'Resetting...' : 'Verify & reset'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Quiet legal & utility footer */}
          <footer
            aria-label="Mwalimu Hub information"
            className="mt-5 text-center text-[10.5px] font-medium text-[#7b7466] leading-relaxed"
          >
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
              <Link to="/about" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                About
              </Link>
              <span aria-hidden="true">·</span>
              <Link to="/contact" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                Contact
              </Link>
              <span aria-hidden="true">·</span>
              <Link to="/results" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                Results Portal
              </Link>
              <span aria-hidden="true">·</span>
              <Link to="/support" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                Support
              </Link>
              <span aria-hidden="true">·</span>
              <Link to="/privacy" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                Privacy Policy
              </Link>
              <span aria-hidden="true">·</span>
              <Link to="/terms" className="!min-h-[26px] inline-flex items-center text-[#5e584c] font-bold hover:text-[#181510] underline-offset-2 hover:underline">
                Terms
              </Link>
            </p>
            <p className="mt-0.5 text-[#8d867a]">
              &copy; {new Date().getFullYear()} Hart Technologies
            </p>
          </footer>
        </section>
      </main>
    </div>
  );
}
