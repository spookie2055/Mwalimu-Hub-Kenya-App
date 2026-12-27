import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Eye,
  GraduationCap,
  Lock,
  LogOut,
  Mail,
  MessageSquareText,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  MarketplaceFooter,
  ProductDetailMetaPanel,
} from '../components/library/MarketplaceSeoPanels';
import {
  MARKETPLACE_NAME,
  buildMarketplaceBreadcrumbJsonLd,
  buildProductCanonicalUrl,
  buildProductJsonLd,
  buildProductPath,
  buildProductSeoDescription,
  buildProductSeoTitle,
  getMarketplaceCategoryById,
  isMarketplaceCourse,
} from '../lib/marketplaceSeo';
import { applyCustomRouteSeo } from '../lib/seo';
import { CANONICAL_ORIGIN } from '../lib/seoConfig';
import { useAuth } from '../context/AuthContext';
import { invokeWalletTopup } from '../lib/walletBackend';
import type { PublicLibraryItem } from '../lib/wafulaApi';

const PUBLIC_LIB_SESSION_KEY = 'mh_public_lib_session';

interface ViewerData {
  title: string;
  authorOrPublisher: string;
  copyrightHolder: string;
  fileName: string;
  fileMimeType: string;
  fileUrl: string;
  videoEmbedUrl: string;
  contentText: string;
}

interface PublicReaderAccount {
  id: string;
  email: string;
  name: string;
}

interface PublicReaderPurchase {
  id: string;
  resourceId: string;
  resourceTitle: string;
  amountKes: number;
  status: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
  paymentMethod: 'stk_push' | 'sms_code';
  mpesaReceipt: string;
  createdAt: string;
  verifiedAt: string | null;
}

interface PaymentInstructions {
  darajaConfigured: boolean;
  manualConfigured: boolean;
  type: 'paybill' | 'till';
  paybillNumber: string;
  tillNumber: string;
  accountName: string;
  supportPhone: string;
  notice?: string;
}

function isFreeItem(item: Pick<PublicLibraryItem, 'accessModel' | 'priceKes'>): boolean {
  return item.accessModel === 'free' || item.priceKes <= 0;
}

function safeViewerUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('/api/public-library/')) return raw;
  try {
    const u = new URL(raw);
    if (
      u.protocol === 'https:' &&
      (u.hostname === 'www.youtube-nocookie.com' || u.hostname === 'www.youtube.com')
    ) {
      return u.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function PublicResourceDetailScreen({
  expectedType,
}: {
  expectedType: 'resource' | 'course';
}) {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile } = useAuth();
  const isSignedInSchool = Boolean(user && profile);
  const schoolLibraryTo = profile?.role === 'student' ? '/learn/library' : '/teach/library';

  const backTarget =
    (location.state as { from?: string } | null)?.from?.startsWith('/library')
      ? String((location.state as { from?: string }).from)
      : '';

  const [item, setItem] = useState<PublicLibraryItem | null>(null);
  const [relatedItems, setRelatedItems] = useState<PublicLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Separate Public Library email login state (never mixed with school login)
  const [pubSessionToken, setPubSessionToken] = useState<string>(() => {
    try {
      return localStorage.getItem(PUBLIC_LIB_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [pubAccount, setPubAccount] = useState<PublicReaderAccount | null>(null);
  const [pubPurchases, setPubPurchases] = useState<PublicReaderPurchase[]>([]);
  const [pubAuthOpen, setPubAuthOpen] = useState(false);
  const [pubAuthMode, setPubAuthMode] = useState<'login' | 'register'>('login');
  const [pubAuthName, setPubAuthName] = useState('');
  const [pubAuthEmail, setPubAuthEmail] = useState('');
  const [pubAuthPassword, setPubAuthPassword] = useState('');
  const [pubAuthBusy, setPubAuthBusy] = useState(false);
  const [pubAuthError, setPubAuthError] = useState('');

  // Protected view-only in-app reader state
  const [viewerData, setViewerData] = useState<ViewerData | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');

  // Payment instructions & dual checkout state (STK Push OR SMS confirmation code)
  const [paymentInstructions, setPaymentInstructions] = useState<PaymentInstructions | null>(null);
  const [payMethod, setPayMethod] = useState<'stk' | 'sms'>('stk');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [smsCodeInput, setSmsCodeInput] = useState('');
  const [lookupCodeInput, setLookupCodeInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [checkoutErr, setCheckoutErr] = useState('');
  const [pendingCheckoutId, setPendingCheckoutId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<
    'idle' | 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected'
  >('idle');

  const verifiedResourceIds = useMemo(() => {
    const s = new Set<string>();
    for (const p of pubPurchases) {
      if (p.status === 'verified') s.add(p.resourceId);
    }
    return s;
  }, [pubPurchases]);

  const refreshPublicSession = useCallback(async (token: string) => {
    if (!token) {
      setPubAccount(null);
      setPubPurchases([]);
      return;
    }
    try {
      const res = await fetch('/api/public-library/auth/me', {
        headers: { 'x-public-lib-token': token },
      });
      if (!res.ok) {
        localStorage.removeItem(PUBLIC_LIB_SESSION_KEY);
        setPubSessionToken('');
        setPubAccount(null);
        setPubPurchases([]);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        account?: PublicReaderAccount;
        purchases?: PublicReaderPurchase[];
      };
      if (data.ok && data.account) {
        setPubAccount(data.account);
        setPubPurchases(data.purchases ?? []);
      }
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    if (pubSessionToken) void refreshPublicSession(pubSessionToken);
  }, [pubSessionToken, refreshPublicSession]);

  useEffect(() => {
    fetch('/api/public-library/payment-instructions')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PaymentInstructions | null) => {
        if (d) setPaymentInstructions(d);
      })
      .catch(() => {});
  }, []);

  const loadProtectedViewer = useCallback(
    async (target: PublicLibraryItem, token?: string) => {
      setViewerLoading(true);
      setViewerError('');
      try {
        const qs = new URLSearchParams();
        if (token) qs.set('token', token);
        else if (pubSessionToken) qs.set('pubSession', pubSessionToken);
        const headers: Record<string, string> = {};
        if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
        const res = await fetch(
          `/api/public-library/resources/${encodeURIComponent(target.id)}/viewer${qs.toString() ? `?${qs.toString()}` : ''}`,
          { headers }
        );
        const data = (await res.json().catch(() => ({}))) as Partial<ViewerData> & {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not open this resource in view-only mode.');
        }
        setViewerData({
          title: data.title || target.title,
          authorOrPublisher: data.authorOrPublisher || target.authorOrPublisher,
          copyrightHolder: data.copyrightHolder || target.copyrightHolder,
          fileName: data.fileName || target.fileName,
          fileMimeType: data.fileMimeType || '',
          fileUrl: data.fileUrl || '',
          videoEmbedUrl: data.videoEmbedUrl || '',
          contentText: data.contentText || '',
        });
      } catch (err) {
        setViewerError(err instanceof Error ? err.message : 'Unable to open viewer.');
      } finally {
        setViewerLoading(false);
      }
    },
    [pubSessionToken]
  );

  // Fetch resource record directly by URL slug
  useEffect(() => {
    if (!slug) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setLoadError('');
    setViewerData(null);
    setViewerError('');
    setPreviewOpen(false);
    setCheckoutMsg('');
    setCheckoutErr('');
    setPendingCheckoutId('');
    setAccessToken('');
    setPaymentStatus('idle');

    fetch(`/api/public-library/resources/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (r.status === 404) return { missing: true as const };
        if (!r.ok) throw new Error('Could not load this resource right now.');
        const data = (await r.json()) as {
          ok?: boolean;
          canonicalPath?: string;
          redirectedFromSlug?: string;
          resource?: PublicLibraryItem;
          related?: PublicLibraryItem[];
        };
        return { missing: false as const, data };
      })
      .then((result) => {
        if (cancelled) return;
        if (result.missing || !result.data?.ok || !result.data.resource) {
          setItem(null);
          setRelatedItems([]);
          setNotFound(true);
          applyCustomRouteSeo({
            title: 'Resource Not Found | Mwalimu Hub Library',
            description: 'This educational resource is unavailable or has been removed.',
            canonicalUrl: `${CANONICAL_ORIGIN}/library`,
            robots: 'noindex, nofollow',
          });
          return;
        }

        const loaded = result.data.resource;
        const canonicalPath = buildProductPath(loaded);
        const courseMismatch = isMarketplaceCourse(loaded) !== (expectedType === 'course');
        if (result.data.redirectedFromSlug || courseMismatch || location.pathname !== canonicalPath) {
          navigate(canonicalPath, { replace: true, state: location.state });
        }

        setItem(loaded);
        setRelatedItems(result.data.related ?? []);

        const catConfig = getMarketplaceCategoryById(loaded.category);
        applyCustomRouteSeo({
          title: buildProductSeoTitle(loaded),
          description: buildProductSeoDescription(loaded),
          canonicalUrl: buildProductCanonicalUrl(loaded),
          robots: 'index, follow, max-image-preview:large',
          schemas: [
            buildProductJsonLd(loaded),
            buildMarketplaceBreadcrumbJsonLd(catConfig, loaded),
          ],
        });

        // Privacy-safe view tracking
        void fetch(`/api/public-library/resources/${encodeURIComponent(loaded.id)}/event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'view' }),
        }).catch(() => {});
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load resource.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, expectedType, navigate, location.pathname, location.state]);

  // Reflect owned purchase status when account purchases finish loading
  useEffect(() => {
    if (!item) return;
    if (verifiedResourceIds.has(item.id)) {
      setPaymentStatus('verified');
    }
  }, [item, verifiedResourceIds]);

  const handlePublicAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPubAuthBusy(true);
    setPubAuthError('');
    try {
      const endpoint =
        pubAuthMode === 'register'
          ? '/api/public-library/auth/register'
          : '/api/public-library/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: pubAuthName,
          email: pubAuthEmail,
          password: pubAuthPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        account?: PublicReaderAccount;
        purchases?: PublicReaderPurchase[];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token || !data.account) {
        throw new Error(data.error || 'Authentication failed.');
      }
      localStorage.setItem(PUBLIC_LIB_SESSION_KEY, data.token);
      setPubSessionToken(data.token);
      setPubAccount(data.account);
      setPubPurchases(data.purchases ?? []);
      setPubAuthPassword('');
      setPubAuthOpen(false);
    } catch (err) {
      setPubAuthError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      setPubAuthBusy(false);
    }
  };

  const handlePublicLogout = async () => {
    if (pubSessionToken) {
      await fetch('/api/public-library/auth/logout', {
        method: 'POST',
        headers: { 'x-public-lib-token': pubSessionToken },
      }).catch(() => {});
    }
    localStorage.removeItem(PUBLIC_LIB_SESSION_KEY);
    setPubSessionToken('');
    setPubAccount(null);
    setPubPurchases([]);
    setPubAuthOpen(false);
  };

  const handleShare = async () => {
    if (!item) return;
    const url = buildProductCanonicalUrl(item);
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, url });
        return;
      }
    } catch {
      /* fallback to clipboard */
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleOpenPreview = () => {
    if (!item) return;
    setPreviewOpen(true);
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'preview' }),
    }).catch(() => {});
  };

  const handleOpenFreeResource = () => {
    if (!item) return;
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'free_access' }),
    }).catch(() => {});
    void loadProtectedViewer(item);
  };

  const handleCheckout = async () => {
    if (!item) return;
    setCheckoutBusy(true);
    setCheckoutErr('');
    setCheckoutMsg('');
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: isMarketplaceCourse(item) ? 'enrol_initiated' : 'checkout_initiated',
      }),
    }).catch(() => {});
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
      const res = await fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/checkout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: checkoutPhone,
          buyerEmail: pubAccount?.email || checkoutEmail.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        checkoutRequestId?: string;
        accessToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        // Fallback to the in-app Teacher Wallet STK Push Edge Function when direct Worker Daraja secrets aren't configured
        if (res.status === 503 && user) {
          const walletRes = await invokeWalletTopup({
            amount: Math.max(1, Math.ceil(item.priceKes)),
            phone: checkoutPhone,
            school: profile?.school_id ?? null,
            account: 'teacher',
            targetUserId: user.id,
          });
          if (walletRes.ok) {
            setPendingCheckoutId(walletRes.checkoutRequestId || '');
            setPaymentStatus('pending');
            setCheckoutMsg(
              `${walletRes.message || 'Check your phone to enter your M-Pesa PIN.'} After payment completes, paste your M-Pesa transaction code below to confirm and unlock this resource.`
            );
            return;
          }
          throw new Error(walletRes.message || data.error || 'Could not initiate in-app STK Push.');
        }
        throw new Error(data.error || 'Could not initiate M-Pesa checkout.');
      }
      setPendingCheckoutId(data.checkoutRequestId || '');
      setAccessToken(data.accessToken || '');
      setPaymentStatus('pending');
      setCheckoutMsg(
        data.message || 'STK Push sent. Enter your M-Pesa PIN, then click Check Payment Status.'
      );
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleVerifySmsCode = async () => {
    if (!item) return;
    setCheckoutBusy(true);
    setCheckoutErr('');
    setCheckoutMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
      const res = await fetch(
        `/api/public-library/resources/${encodeURIComponent(item.id)}/verify-sms-code`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: checkoutPhone,
            mpesaCode: smsCodeInput,
            buyerEmail: pubAccount?.email || checkoutEmail.trim() || undefined,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: 'verified' | 'pending_verification';
        checkoutRequestId?: string;
        accessToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not verify SMS code.');
      }
      setPendingCheckoutId(data.checkoutRequestId || '');
      if (data.accessToken) setAccessToken(data.accessToken);
      if (data.status === 'verified') {
        setPaymentStatus('verified');
        setCheckoutMsg(data.message || 'Payment verified! Access unlocked.');
        if (pubSessionToken) void refreshPublicSession(pubSessionToken);
        await loadProtectedViewer(item, data.accessToken || accessToken);
      } else {
        setPaymentStatus('pending_verification');
        setCheckoutMsg(data.message || 'Code submitted for verification.');
        if (pubSessionToken) void refreshPublicSession(pubSessionToken);
      }
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'SMS verification failed.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleLookupPaymentCode = async () => {
    if (!item) return;
    const raw = lookupCodeInput.trim();
    if (!raw) {
      setCheckoutErr('Enter your 10-character M-Pesa transaction code to search.');
      return;
    }
    setLookupBusy(true);
    setCheckoutErr('');
    setCheckoutMsg('');
    try {
      const qs = new URLSearchParams({
        code: raw,
        resourceId: item.id,
      });
      if (checkoutPhone.trim()) qs.set('phone', checkoutPhone.trim());
      const headers: Record<string, string> = {};
      if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
      const res = await fetch(`/api/public-library/purchases/lookup?${qs.toString()}`, { headers });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        found?: boolean;
        unlocked?: boolean;
        status?: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
        checkoutRequestId?: string;
        accessToken?: string;
        code?: string;
        mpesaReceipt?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not look up that transaction code.');
      }
      if (data.checkoutRequestId) setPendingCheckoutId(data.checkoutRequestId);
      if (data.unlocked && data.accessToken) {
        setAccessToken(data.accessToken);
        setPaymentStatus('verified');
        setCheckoutMsg(data.message || 'Payment confirmed! Access unlocked.');
        if (pubSessionToken) void refreshPublicSession(pubSessionToken);
        await loadProtectedViewer(item, data.accessToken);
      } else if (data.found) {
        if (data.status) setPaymentStatus(data.status);
        setCheckoutMsg(data.message || 'Payment record found.');
      } else {
        setSmsCodeInput(data.code || raw);
        setPayMethod('sms');
        setCheckoutMsg(
          data.message || 'No payment record found yet. Submit the code below for quick verification.'
        );
      }
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Transaction code lookup failed.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!pendingCheckoutId || !item) return;
    setCheckoutBusy(true);
    setCheckoutErr('');
    try {
      const res = await fetch(
        `/api/public-library/purchases/${encodeURIComponent(pendingCheckoutId)}/status`
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
        resultDesc?: string;
      };
      if (data.status === 'verified') {
        setPaymentStatus('verified');
        setCheckoutMsg('Payment verified! Full view-only access unlocked inside Mwalimu Hub.');
        if (pubSessionToken) void refreshPublicSession(pubSessionToken);
        await loadProtectedViewer(item, accessToken);
      } else if (data.status === 'failed' || data.status === 'rejected') {
        setPaymentStatus(data.status);
        setCheckoutErr(data.resultDesc || 'Payment could not be verified. Please try again.');
      } else if (data.status === 'pending_verification') {
        setPaymentStatus('pending_verification');
        setCheckoutMsg(data.resultDesc || 'Your confirmation code is awaiting verification.');
      } else {
        setPaymentStatus('pending');
        setCheckoutMsg('Payment is still pending confirmation on your phone.');
      }
    } catch {
      setCheckoutErr('Could not verify payment status right now.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const catConfig = item ? getMarketplaceCategoryById(item.category) : null;
  const fallbackBack = backTarget || catConfig?.path || '/library';
  const free = item ? isFreeItem(item) : false;
  const isCourse = item ? isMarketplaceCourse(item) : expectedType === 'course';
  const owned = item ? verifiedResourceIds.has(item.id) || paymentStatus === 'verified' : false;
  const safePdfUrl = viewerData?.fileUrl ? safeViewerUrl(viewerData.fileUrl) : '';
  const safeVideoUrl = viewerData?.videoEmbedUrl ? safeViewerUrl(viewerData.videoEmbedUrl) : '';
  const isImageFile = Boolean(viewerData?.fileMimeType?.startsWith('image/'));
  const isPdfFile = Boolean(
    viewerData?.fileMimeType?.includes('pdf') || viewerData?.fileName?.toLowerCase().endsWith('.pdf')
  );

  return (
    <div className="min-h-dvh bg-[#f1f5f9] text-[#0f172a] flex flex-col">
      {/* Sticky Top Marketplace Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="mx-auto max-w-5xl px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to={fallbackBack}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1e40af] px-2.5 py-1.5 rounded-xl hover:bg-blue-50 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">
                {catConfig && !backTarget ? catConfig.label : `Back to ${MARKETPLACE_NAME}`}
              </span>
              <span className="sm:hidden">Back</span>
            </Link>
            <Link
              to="/library"
              className="hidden md:inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-600 hover:text-[#1e40af] truncate"
            >
              · {MARKETPLACE_NAME}
            </Link>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item && (
              <button
                type="button"
                onClick={() => void handleShare()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-[11px] font-extrabold hover:bg-slate-200 transition-colors"
                aria-label="Share permanent resource link"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? 'Link Copied' : 'Share'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPubAuthOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f766e] text-white text-[11px] font-extrabold hover:bg-[#0d9488] transition-colors whitespace-nowrap"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {pubAccount ? `Purchases (${pubPurchases.length})` : 'Sign In to Access'}
            </button>
            {isSignedInSchool ? (
              <Link
                to={schoolLibraryTo}
                className="hidden sm:inline-flex px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                School Library
              </Link>
            ) : (
              <Link
                to="/login"
                className="hidden sm:inline-flex px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                School Login
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-3 sm:px-5 py-5 sm:py-7 space-y-5">
        {loading ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm font-semibold text-slate-500">
            Loading {expectedType === 'course' ? 'course' : 'resource'} details…
          </div>
        ) : notFound ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-3">
            <h1 className="text-xl font-extrabold text-[#0f172a]">Resource Not Found</h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              This educational resource may be unpublished, pending verification, or removed. Browse currently available listings in {MARKETPLACE_NAME}.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Link
                to="/library"
                className="px-4 py-2 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold"
              >
                Browse Marketplace
              </Link>
              <Link
                to="/wafula"
                className="px-4 py-2 rounded-xl bg-blue-50 text-[#1e40af] text-xs font-extrabold inline-flex items-center gap-1"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Ask Wafula AI
              </Link>
            </div>
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white border border-rose-200 p-6 text-center text-sm font-semibold text-rose-700">
            {loadError}
          </div>
        ) : item ? (
          <article
            className="rounded-3xl bg-white border border-slate-200/90 shadow-xs p-5 sm:p-7 space-y-5 select-none"
            onContextMenu={(e) => e.preventDefault()}
          >
            {/* Header Block */}
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#0891b2]">
                  {isCourse ? (
                    <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {catConfig?.label || (isCourse ? 'Online Course' : 'Resource')} · Protected View-Only
                </p>
                <h1 className="text-xl sm:text-2xl font-extrabold text-[#0f172a] leading-tight">
                  {item.title}
                </h1>
                <p className="text-xs sm:text-sm font-semibold text-slate-600">
                  By {item.sellerName || item.authorOrPublisher}
                  {item.gradeLevel ? ` · ${item.gradeLevel}` : ''}
                  {item.learningArea ? ` · ${item.learningArea}` : ''}
                  {item.format ? ` · ${item.format}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap md:flex-col items-start md:items-end gap-2 shrink-0">
                <span className="text-lg font-extrabold text-[#0f172a]">
                  {free ? 'Free' : `KES ${item.priceKes.toLocaleString('en-KE')}`}
                </span>
                {free ? (
                  <button
                    type="button"
                    onClick={handleOpenFreeResource}
                    className="px-4 py-2 rounded-xl bg-[#0f766e] text-white text-xs font-extrabold hover:bg-[#0d9488]"
                  >
                    Get Free Resource
                  </button>
                ) : owned ? (
                  <button
                    type="button"
                    onClick={() => void loadProtectedViewer(item, accessToken)}
                    className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-extrabold hover:bg-emerald-800"
                  >
                    Open Purchased {isCourse ? 'Course' : 'Resource'}
                  </button>
                ) : (
                  <a
                    href="#access-panel"
                    className="px-4 py-2 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold hover:bg-[#1d4ed8]"
                  >
                    {isCourse ? 'Enrol in Course' : 'Purchase Resource'}
                  </a>
                )}
              </div>
            </div>

            <ProductDetailMetaPanel
              item={item}
              relatedItems={relatedItems}
              onSelectRelated={(rel) => navigate(buildProductPath(rel))}
            />

            {(item.fullDescription || item.shortDescription) && (
              <section className="space-y-1.5">
                <h2 className="text-sm font-extrabold text-[#0f172a]">About this {isCourse ? 'course' : 'resource'}</h2>
                <p className="text-sm font-medium text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {item.fullDescription || item.shortDescription}
                </p>
              </section>
            )}

            <div className="rounded-2xl bg-[#f4f7fb] p-4 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-extrabold text-[#0f172a]">
                <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Protection &amp; Licensing
              </div>
              <p className="font-semibold text-slate-600">
                Publisher: <span className="text-slate-900">{item.copyrightHolder || item.authorOrPublisher}</span>
                {item.licenseType ? (
                  <>
                    {' '}· <span className="text-slate-900">{item.licenseType}</span>
                  </>
                ) : null}
              </p>
              <p className="text-slate-500">
                View-only inside {MARKETPLACE_NAME}. Direct downloads and unauthorized external redistribution are disabled.
              </p>
            </div>

            {/* Authorised Free Preview */}
            {item.previewText && !viewerData && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleOpenPreview}
                  className="px-4 py-2 rounded-xl bg-[#eff6ff] text-[#1e40af] text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  {previewOpen ? 'Showing Free Preview' : 'Read Free Preview'}
                </button>
                {previewOpen && (
                  <div className="rounded-2xl border border-slate-200 bg-sky-50/40 p-4 text-xs font-medium leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto">
                    {item.previewText}
                  </div>
                )}
              </div>
            )}

            {/* Payment Gate for Paid Resources / Courses */}
            {!free && !owned && (
              <section
                id="access-panel"
                className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#0f172a]">
                    <Lock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    {isCourse ? 'Enrol in Course' : 'Unlock Full Access'} · KSh{' '}
                    {item.priceKes.toLocaleString('en-KE')}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPubAuthOpen(true)}
                    className="text-[11px] font-extrabold text-[#0f766e] hover:underline"
                  >
                    {pubAccount ? `Signed in as ${pubAccount.email}` : 'Already bought? Sign in with Email'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-amber-100/70 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPayMethod('stk');
                      setCheckoutErr('');
                      setCheckoutMsg('');
                    }}
                    className={`h-9 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                      payMethod === 'stk'
                        ? 'bg-white text-[#1e40af] shadow-sm'
                        : 'text-amber-900/75 hover:text-amber-950'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    M-Pesa STK Push
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayMethod('sms');
                      setCheckoutErr('');
                      setCheckoutMsg('');
                    }}
                    className={`h-9 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                      payMethod === 'sms'
                        ? 'bg-white text-[#0f766e] shadow-sm'
                        : 'text-amber-900/75 hover:text-amber-950'
                    }`}
                  >
                    <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                    {paymentInstructions?.type === 'paybill'
                      ? 'Paybill / SMS Code'
                      : `Till ${paymentInstructions?.tillNumber || '4374216'} / Code`}
                  </button>
                </div>

                {payMethod === 'stk' ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={checkoutPhone}
                        onChange={(e) => setCheckoutPhone(e.target.value)}
                        placeholder="M-Pesa number (e.g. 0712345678)"
                        className="h-11 px-3 text-sm rounded-xl bg-white border border-amber-200/80"
                        aria-label="M-Pesa phone number"
                      />
                      <input
                        type="email"
                        value={pubAccount?.email || checkoutEmail}
                        disabled={Boolean(pubAccount)}
                        onChange={(e) => setCheckoutEmail(e.target.value)}
                        placeholder="Email to keep access (optional)"
                        className="h-11 px-3 text-sm rounded-xl bg-white border border-amber-200/80 disabled:bg-slate-100"
                        aria-label="Buyer email address"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => void handleCheckout()}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {checkoutBusy
                        ? 'Sending STK prompt…'
                        : `${isCourse ? 'Enrol' : 'Pay'} KSh ${item.priceKes.toLocaleString('en-KE')} with STK Push`}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-white border border-teal-200 p-3.5 text-xs space-y-1.5">
                      <p className="font-extrabold text-[#0f766e]">
                        Payment Instructions (Lipa na M-Pesa)
                      </p>
                      {paymentInstructions?.manualConfigured ? (
                        <ol className="list-decimal list-inside space-y-1 text-slate-700 font-medium">
                          <li>
                            Open M-Pesa &rarr; <strong>Lipa na M-Pesa</strong> &rarr;{' '}
                            <strong>
                              {paymentInstructions.type === 'till'
                                ? 'Buy Goods and Services'
                                : 'Paybill'}
                            </strong>
                            .
                          </li>
                          <li>
                            Enter {paymentInstructions.type === 'till' ? 'Till Number' : 'Business Number'}:{' '}
                            <strong className="text-slate-900 select-all">
                              {paymentInstructions.type === 'till'
                                ? paymentInstructions.tillNumber
                                : paymentInstructions.paybillNumber}
                            </strong>
                          </li>
                          {paymentInstructions.type === 'paybill' && (
                            <li>
                              Enter Account Number:{' '}
                              <strong className="text-slate-900 select-all">
                                {`LIB-${item.id.slice(-6).toUpperCase()}`}
                              </strong>{' '}
                              ({paymentInstructions.accountName})
                            </li>
                          )}
                          <li>
                            Enter exact Amount:{' '}
                            <strong className="text-slate-900">
                              KSh {Math.ceil(item.priceKes).toLocaleString('en-KE')}
                            </strong>{' '}
                            and confirm with your PIN.
                          </li>
                          <li>Paste your M-Pesa confirmation SMS (or 10-character code) below.</li>
                        </ol>
                      ) : (
                        <p className="text-amber-800 font-semibold leading-relaxed">
                          {paymentInstructions?.notice ||
                            'Paybill/Till details are not configured on this server yet.'}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={checkoutPhone}
                        onChange={(e) => setCheckoutPhone(e.target.value)}
                        placeholder="M-Pesa number you paid from"
                        className="h-11 px-3 text-sm rounded-xl bg-white border border-teal-200"
                        aria-label="Phone number used for payment"
                      />
                      <input
                        type="email"
                        value={pubAccount?.email || checkoutEmail}
                        disabled={Boolean(pubAccount)}
                        onChange={(e) => setCheckoutEmail(e.target.value)}
                        placeholder="Email to link purchase (recommended)"
                        className="h-11 px-3 text-sm rounded-xl bg-white border border-teal-200 disabled:bg-slate-100"
                        aria-label="Buyer email address"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={smsCodeInput}
                      onChange={(e) => setSmsCodeInput(e.target.value)}
                      placeholder="Paste M-Pesa confirmation code (e.g. TJG8X2K9LM) or full confirmation SMS…"
                      className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-teal-200"
                      aria-label="M-Pesa SMS confirmation code"
                    />
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => void handleVerifySmsCode()}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0f766e] text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {checkoutBusy ? 'Checking code…' : 'Submit SMS Code for Verification'}
                    </button>
                  </div>
                )}

                {/* Delayed payment lookup by M-Pesa transaction code */}
                <div className="rounded-xl bg-white/90 border border-amber-200/80 p-3 space-y-2">
                  <p className="text-[11px] font-extrabold text-slate-700 inline-flex items-center gap-1.5">
                    <Search className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
                    Delayed payment? Search your M-Pesa transaction code
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={lookupCodeInput}
                      onChange={(e) => setLookupCodeInput(e.target.value)}
                      placeholder="Enter M-Pesa code (e.g. TJG8X2K9LM)"
                      className="flex-1 h-10 px-3 text-xs rounded-xl bg-white border border-slate-200"
                      aria-label="M-Pesa transaction code lookup"
                    />
                    <button
                      type="button"
                      disabled={lookupBusy}
                      onClick={() => void handleLookupPaymentCode()}
                      className="px-4 h-10 rounded-xl bg-slate-900 text-white text-xs font-extrabold shrink-0 disabled:opacity-60"
                    >
                      {lookupBusy ? 'Searching…' : 'Search Code'}
                    </button>
                  </div>
                </div>

                {(paymentStatus === 'pending' || paymentStatus === 'pending_verification') &&
                  pendingCheckoutId && (
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => void handleVerifyPayment()}
                      className="px-4 py-2 rounded-xl bg-white border border-blue-200 text-[#1e40af] text-xs font-extrabold"
                    >
                      Check Payment Status &amp; Unlock
                    </button>
                  )}
                {checkoutMsg && <p className="text-xs font-semibold text-emerald-700">{checkoutMsg}</p>}
                {checkoutErr && <p className="text-xs font-semibold text-rose-600">{checkoutErr}</p>}
              </section>
            )}

            {/* Protected In-App Viewer (free OR verified paid) */}
            {(free || owned) && (
              <section className="rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden">
                <div className="px-4 py-2.5 bg-[#1e40af] text-white flex items-center justify-between gap-2 text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    In-App View-Only Reader
                  </span>
                  <span className="text-[10.5px] text-blue-100">Mwalimu Hub · No Download</span>
                </div>

                {viewerLoading ? (
                  <div className="p-8 text-center text-xs font-semibold text-slate-500">
                    Loading protected reader…
                  </div>
                ) : viewerError ? (
                  <div className="p-6 text-center text-xs font-semibold text-rose-600">
                    {viewerError}
                  </div>
                ) : viewerData ? (
                  <div className="relative p-4 space-y-4">
                    {safeVideoUrl && (
                      <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-950">
                        <iframe
                          src={safeVideoUrl}
                          title={viewerData.title}
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                          referrerPolicy="strict-origin-when-cross-origin"
                        />
                      </div>
                    )}

                    {safePdfUrl && isPdfFile && (
                      <div className="w-full h-[60vh] rounded-xl overflow-hidden border border-slate-200 bg-white relative">
                        <iframe
                          src={`${safePdfUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                          title={`${viewerData.title} (View Only)`}
                          className="w-full h-full border-0"
                          sandbox="allow-same-origin"
                        />
                      </div>
                    )}

                    {safePdfUrl && isImageFile && (
                      <div className="flex justify-center bg-white rounded-xl border border-slate-200 p-2">
                        <img
                          src={safePdfUrl}
                          alt={viewerData.title}
                          draggable={false}
                          className="max-h-[60vh] w-auto object-contain rounded-lg pointer-events-none"
                        />
                      </div>
                    )}

                    {viewerData.contentText && (
                      <div className="rounded-xl bg-white border border-slate-200 p-5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap relative overflow-hidden">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.04] text-4xl font-black uppercase tracking-widest rotate-[-24deg]"
                        >
                          Mwalimu Hub · View Only
                        </div>
                        <div className="relative z-10">{viewerData.contentText}</div>
                      </div>
                    )}

                    {!safeVideoUrl && !safePdfUrl && !viewerData.contentText && (
                      <p className="text-xs font-semibold text-slate-500 text-center py-6">
                        Full content is not attached yet for this resource.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-6 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        free ? handleOpenFreeResource() : void loadProtectedViewer(item, accessToken)
                      }
                      className="px-4 py-2 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold"
                    >
                      {free ? 'Get Free Resource' : 'Open View-Only Reader'}
                    </button>
                  </div>
                )}
              </section>
            )}
          </article>
        ) : null}

        <MarketplaceFooter />
      </main>

      {/* Public Library Email Sign-In Modal */}
      {pubAuthOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Public Library Account"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPubAuthOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-[24px] bg-white border border-slate-100 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#0f172a]">
                  {pubAccount ? 'My Mwalimu Hub Library Account' : 'Library Email Sign-In'}
                </h2>
                <p className="text-[11px] font-semibold text-slate-500">
                  Separate from School Library username login
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPubAuthOpen(false)}
                aria-label="Close account modal"
                className="h-8 w-8 rounded-full text-slate-500 hover:bg-slate-100 inline-flex items-center justify-center"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {pubAccount ? (
                <>
                  <div className="rounded-2xl bg-teal-50 border border-teal-100 p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-teal-950 truncate">{pubAccount.name}</p>
                      <p className="text-xs font-semibold text-teal-700 truncate">{pubAccount.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePublicLogout()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-teal-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      Sign Out
                    </button>
                  </div>
                  <Link
                    to="/library"
                    onClick={() => setPubAuthOpen(false)}
                    className="block text-center px-4 py-2 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold"
                  >
                    Browse All Purchases ({pubPurchases.length})
                  </Link>
                </>
              ) : (
                <form onSubmit={(e) => void handlePublicAuthSubmit(e)} className="space-y-3">
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-extrabold">
                    <button
                      type="button"
                      onClick={() => setPubAuthMode('login')}
                      className={`h-8 rounded-lg ${pubAuthMode === 'login' ? 'bg-white text-[#1e40af] shadow-sm' : 'text-slate-600'}`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => setPubAuthMode('register')}
                      className={`h-8 rounded-lg ${pubAuthMode === 'register' ? 'bg-white text-[#0f766e] shadow-sm' : 'text-slate-600'}`}
                    >
                      Create Account
                    </button>
                  </div>
                  {pubAuthMode === 'register' && (
                    <input
                      value={pubAuthName}
                      onChange={(e) => setPubAuthName(e.target.value)}
                      placeholder="Full name"
                      className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200"
                    />
                  )}
                  <input
                    type="email"
                    required
                    value={pubAuthEmail}
                    onChange={(e) => setPubAuthEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200"
                  />
                  <input
                    type="password"
                    required
                    value={pubAuthPassword}
                    onChange={(e) => setPubAuthPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200"
                  />
                  {pubAuthError && <p className="text-xs font-semibold text-rose-600">{pubAuthError}</p>}
                  <button
                    type="submit"
                    disabled={pubAuthBusy}
                    className="w-full h-11 rounded-xl bg-[#0f766e] text-white text-sm font-extrabold disabled:opacity-60"
                  >
                    {pubAuthBusy
                      ? 'Please wait…'
                      : pubAuthMode === 'register'
                        ? 'Create Library Account'
                        : 'Sign In'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
