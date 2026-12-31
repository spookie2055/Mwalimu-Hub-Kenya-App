import { CheckCircle2, Gift, ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { GlassCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { normalizeReferralCode } from '../lib/referrals';
import {
  savePendingReferralCode,
  trackReferralVisit,
  validateReferralCode,
} from '../lib/referralsApi';

export function ReferralRedirectScreen() {
  const { code: rawCode } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { session, profile } = useAuth();
  const [status, setStatus] = useState<'loading' | 'valid' | 'invalid'>('loading');
  const [referrerLabel, setReferrerLabel] = useState<string>('');
  const [windowDays, setWindowDays] = useState<number>(30);

  const cleanCode = normalizeReferralCode(rawCode || '');

  useEffect(() => {
    let active = true;
    if (!cleanCode) {
      setStatus('invalid');
      return;
    }

    void (async () => {
      try {
        const res = await validateReferralCode(cleanCode);
        if (!active) return;
        setWindowDays(res.attributionWindowDays || 30);
        if (res.valid) {
          setReferrerLabel(res.referrerLabel || 'a Mwalimu Hub educator');
          savePendingReferralCode(cleanCode, 'link');
          void trackReferralVisit(cleanCode).catch(() => {});
          setStatus('valid');
        } else {
          setStatus('invalid');
        }
      } catch {
        if (!active) return;
        // Still preserve code client-side so transient network issues don't drop a valid invite
        savePendingReferralCode(cleanCode, 'link');
        setReferrerLabel('a Mwalimu Hub educator');
        setStatus('valid');
      }
    })();

    return () => {
      active = false;
    };
  }, [cleanCode]);

  const handleContinue = () => {
    if (session && profile) {
      navigate(profile.role === 'student' ? '/learn/referrals' : '/teach/referrals', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--mh-bg)] px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center">
          <ProductLogo variant="wide" />
        </div>
        <GlassCard padding="lg" className="text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-[14px] bg-[#0038c7]/10 text-[#0038c7] flex items-center justify-center">
            {status === 'valid' ? (
              <CheckCircle2 className="h-6 w-6 text-[var(--mh-ee)]" aria-hidden="true" />
            ) : (
              <Gift className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          {status === 'loading' && (
            <div className="space-y-1.5">
              <h1 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
                Checking invitation link…
              </h1>
              <p className="text-sm font-semibold text-[var(--mh-muted)]">
                Preparing your Mwalimu Hub referral code.
              </p>
            </div>
          )}

          {status === 'valid' && (
            <div className="space-y-2">
              <h1 className="font-[var(--font-head)] text-xl font-extrabold text-[var(--mh-navy)]">
                You&apos;ve been invited to Mwalimu Hub
              </h1>
              <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
                Invitation from <span className="text-[var(--mh-navy)] font-extrabold">{referrerLabel}</span>{' '}
                saved with code <span className="font-mono font-extrabold text-[#0038c7]">{cleanCode}</span>{' '}
                for {windowDays} days. Complete sign in or registration to lock your referral.
              </p>
            </div>
          )}

          {status === 'invalid' && (
            <div className="space-y-2">
              <h1 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)]">
                Referral code not active
              </h1>
              <p className="text-sm font-semibold text-[var(--mh-muted)]">
                We could not verify this referral link, but you can still continue to Mwalimu Hub.
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleContinue}
            className="btn-primary w-full !min-h-[46px] inline-flex items-center justify-center gap-2"
          >
            <span>{session && profile ? 'Open Refer & Earn' : 'Continue to Mwalimu Hub'}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </GlassCard>
      </div>
    </div>
  );
}
