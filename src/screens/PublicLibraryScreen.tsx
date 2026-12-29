import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ClipboardList,
  Eye,
  FileCheck2,
  FileText,
  GraduationCap,
  Home,
  Layers,
  Lock,
  LogOut,
  Mail,
  MessageSquareText,
  PlayCircle,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  LibraryHubLayout,
  type LibraryCardModel,
  type LibraryContributorItem,
  type LibraryGroupItem,
  type LibraryHighlightItem,
  type LibraryNavTab,
} from '../components/library/LibraryHubLayout';
import {
  AudienceLandingPanel,
  CategoryLandingPanel,
  MarketplaceFooter,
  MarketplaceHeroBanner,
  ProductDetailMetaPanel,
  ResourceTrustBadges,
} from '../components/library/MarketplaceSeoPanels';
import {
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_DESCRIPTION,
  MARKETPLACE_NAME,
  MARKETPLACE_TAGLINE,
  buildCategoryFaqJsonLd,
  buildCollectionPageJsonLd,
  buildMarketplaceAudienceBreadcrumbJsonLd,
  buildMarketplaceBreadcrumbJsonLd,
  buildProductCanonicalUrl,
  buildProductJsonLd,
  buildProductPath,
  buildProductSeoDescription,
  buildProductSeoTitle,
  getCategoriesForAudience,
  getMarketplaceAudienceBySlug,
  getMarketplaceCategoryById,
  getMarketplaceCategoryBySlug,
  isDuplicateFilterQuery,
} from '../lib/marketplaceSeo';
import { applyCustomRouteSeo } from '../lib/seo';
import { CANONICAL_ORIGIN } from '../lib/seoConfig';
import { useAuth } from '../context/AuthContext';
import { invokeWalletTopup } from '../lib/walletBackend';
import type { PublicLibraryCategory, PublicLibraryItem } from '../lib/wafulaApi';

const PUBLIC_LIB_SESSION_KEY = 'mh_public_lib_session';

const CATEGORIES: Array<{ id: PublicLibraryCategory | 'all'; label: string; short: string }> = [
  { id: 'all', label: 'All Resources', short: 'All' },
  { id: 'schemes_of_work', label: 'Schemes of Work', short: 'Schemes' },
  { id: 'lesson_plans', label: 'Lesson Plans', short: 'Lesson Plans' },
  { id: 'teaching_notes', label: 'Teaching Notes', short: 'Notes' },
  { id: 'records_of_work', label: 'Records of Work', short: 'Records' },
  { id: 'teaching_aids', label: 'Teaching & Learning Aids', short: 'Aids' },
  { id: 'cbc_curriculum', label: 'CBC Curriculum Resources', short: 'CBC Guides' },
  { id: 'teacher_development', label: 'Teacher Development', short: 'TPD' },
  { id: 'teacher_courses', label: 'Teacher E-Courses', short: 'Teacher Courses' },
  { id: 'online_courses', label: 'Online Courses', short: 'Courses' },
  { id: 'teacher_resources', label: 'Other Instructional Materials', short: 'Instructional' },
  { id: 'digital_textbooks', label: 'Textbooks', short: 'Textbooks' },
  { id: 'set_books', label: 'Set Books', short: 'Set Books' },
  { id: 'past_papers', label: 'Past Examination Papers', short: 'Past Papers' },
  { id: 'examinations', label: 'Termly Examinations', short: 'Exams' },
  { id: 'learner_revision', label: 'Revision Papers', short: 'Revision' },
  { id: 'marking_schemes', label: 'Marking Schemes', short: 'Marking Schemes' },
  { id: 'study_notes', label: 'Study Notes', short: 'Study Notes' },
  { id: 'ebooks', label: 'E-Books', short: 'E-Books' },
  { id: 'learner_courses', label: 'Learner E-Courses', short: 'Learner Courses' },
  { id: 'interactive_learning', label: 'Interactive Learning', short: 'Interactive' },
  { id: 'general_education', label: 'Other Learning Materials', short: 'Other Learning' },
];

const CATEGORY_IDS = new Set<PublicLibraryCategory | 'all'>(CATEGORIES.map((c) => c.id));

const CATEGORY_LABEL = new Map(CATEGORIES.map((c) => (c.id === 'all' ? [c.id, 'All'] : [c.id, c.label])));

const COVER_TONES: LibraryCardModel['coverTone'][] = ['cyan', 'sky', 'cobalt', 'teal', 'indigo', 'coral'];

const HIGHLIGHT_RINGS = [
  { ring: 'bg-gradient-to-tr from-[#22d3ee] to-[#3b82f6]', bg: 'bg-[#e0f2fe]', text: 'text-[#0369a1]' },
  { ring: 'bg-gradient-to-tr from-[#38bdf8] to-[#0ea5e9]', bg: 'bg-[#ecfeff]', text: 'text-[#0e7490]' },
  { ring: 'bg-gradient-to-tr from-[#fbbf24] to-[#f97316]', bg: 'bg-[#fef3c7]', text: 'text-[#b45309]' },
  { ring: 'bg-gradient-to-tr from-[#34d399] to-[#06b6d4]', bg: 'bg-[#d1fae5]', text: 'text-[#047857]' },
  { ring: 'bg-gradient-to-tr from-[#818cf8] to-[#3b82f6]', bg: 'bg-[#e0e7ff]', text: 'text-[#4338ca]' },
  { ring: 'bg-gradient-to-tr from-[#fb7185] to-[#f59e0b]', bg: 'bg-[#ffe4e6]', text: 'text-[#be123c]' },
];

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
  notice: string;
}

function isFreeItem(item: PublicLibraryItem): boolean {
  return item.accessModel === 'free' || item.priceKes <= 0;
}

function gradeBadgeParts(gradeLevel: string, free: boolean): { top: string; bottom: string } {
  const num = String(gradeLevel || '').match(/\d+/)?.[0];
  if (num) return { top: 'GR', bottom: num.padStart(2, '0') };
  if (/pp/i.test(gradeLevel)) return { top: 'PRE', bottom: gradeLevel.replace(/\D/g, '') || '1' };
  return { top: free ? 'FREE' : 'KES', bottom: free ? 'VIEW' : 'PRO' };
}

function toneForCategory(cat: PublicLibraryCategory, idx: number): LibraryCardModel['coverTone'] {
  if (cat === 'schemes_of_work') return 'indigo';
  if (cat === 'lesson_plans') return 'teal';
  if (cat === 'teaching_notes') return 'sky';
  if (cat === 'past_papers') return 'coral';
  if (cat === 'examinations') return 'cobalt';
  if (cat === 'online_courses') return 'cyan';
  if (cat === 'learner_revision') return 'cyan';
  if (cat === 'digital_textbooks') return 'sky';
  if (cat === 'teacher_resources') return 'cobalt';
  if (cat === 'interactive_learning') return 'teal';
  return COVER_TONES[idx % COVER_TONES.length];
}

function safeViewerUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('/api/public-library/')) return raw;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && u.hostname === 'www.youtube-nocookie.com') {
      return u.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function PublicLibraryScreen() {
  const { idOrSlug } = useParams<{ idOrSlug?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile, activeSchool } = useAuth();
  const isSignedInSchool = Boolean(user && profile);
  const schoolLibraryTo = profile?.role === 'student' ? '/learn/library' : '/teach/library';
  const schoolLibraryLabel =
    profile?.role === 'student' ? 'My School Library' : 'Teachers Lab';

  const exitHomeTo = isSignedInSchool ? schoolLibraryTo : '/login';
  const exitLabel = isSignedInSchool ? schoolLibraryLabel : 'Sign In';

  const activeAudienceConfig = getMarketplaceAudienceBySlug(idOrSlug);
  const activeCategoryConfig = getMarketplaceCategoryBySlug(idOrSlug);
  const initialCatParam = (searchParams.get('category') || 'all') as PublicLibraryCategory | 'all';
  const initialCategory: PublicLibraryCategory | 'all' = activeCategoryConfig
    ? activeCategoryConfig.id
    : CATEGORY_IDS.has(initialCatParam)
      ? initialCatParam
      : 'all';

  const [allItems, setAllItems] = useState<PublicLibraryItem[]>([]);
  const [items, setItems] = useState<PublicLibraryItem[]>([]);
  const [relatedItems, setRelatedItems] = useState<PublicLibraryItem[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [audienceCounts, setAudienceCounts] = useState<{ teaching: number; learning: number }>({
    teaching: 0,
    learning: 0,
  });
  const [grades, setGrades] = useState<string[]>([]);
  const [areas, setAreas] = useState<string[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [academicYears, setAcademicYears] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState(searchParams.get('q') || '');
  const [audienceFilter, setAudienceFilter] = useState<'all' | 'teaching' | 'learning'>(
    activeAudienceConfig ? activeAudienceConfig.id : 'all'
  );
  const [category, setCategory] = useState<PublicLibraryCategory | 'all'>(initialCategory);
  const [navTab, setNavTab] = useState<string>(initialCategory === 'all' ? 'all' : initialCategory);
  const [grade, setGrade] = useState(searchParams.get('grade') || 'all');
  const [learningArea, setLearningArea] = useState(searchParams.get('learningArea') || 'all');
  const [term, setTerm] = useState(searchParams.get('term') || 'all');
  const [academicYear, setAcademicYear] = useState(searchParams.get('academicYear') || 'all');
  const [pricing, setPricing] = useState<'all' | 'free' | 'paid'>('all');
  const [contributor, setContributor] = useState('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalItem, setModalItem] = useState<PublicLibraryItem | null>(null);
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

  // Payment instructions & dual checkout state (M-Pesa STK Push OR SMS confirmation code)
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

  useEffect(() => {
    const matchedAud = getMarketplaceAudienceBySlug(idOrSlug);
    if (matchedAud) {
      setAudienceFilter(matchedAud.id);
      setCategory('all');
      setNavTab('all');
      setModalItem(null);
      void fetch('/api/public-library/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: 'category_view', category: matchedAud.slug }),
      }).catch(() => {});
      return;
    }
    const matched = getMarketplaceCategoryBySlug(idOrSlug);
    if (matched) {
      setAudienceFilter('all');
      setCategory(matched.id);
      setNavTab(matched.id);
      setModalItem(null);
      void fetch('/api/public-library/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: 'category_view', category: matched.id }),
      }).catch(() => {});
      return;
    }
    if (!idOrSlug) {
      setAudienceFilter('all');
    }
    const catParam = (searchParams.get('category') || 'all') as PublicLibraryCategory | 'all';
    if (CATEGORY_IDS.has(catParam)) {
      setCategory(catParam);
      setNavTab(catParam === 'all' ? 'all' : catParam);
    }
  }, [idOrSlug, searchParams]);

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
        setCheckoutEmail((prev) => prev || data.account!.email);
      }
    } catch {
      /* ignore transient network errors */
    }
  }, []);

  useEffect(() => {
    void refreshPublicSession(pubSessionToken);
  }, [pubSessionToken, refreshPublicSession]);

  useEffect(() => {
    fetch('/api/public-library/payment-instructions')
      .then((r) => r.json())
      .then((d: PaymentInstructions & { ok?: boolean }) => {
        if (d.ok) setPaymentInstructions(d);
      })
      .catch(() => {});
  }, []);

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
          name: pubAuthName.trim(),
          email: pubAuthEmail.trim(),
          password: pubAuthPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sessionToken?: string;
        account?: PublicReaderAccount;
        purchases?: PublicReaderPurchase[];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.sessionToken || !data.account) {
        throw new Error(data.error || 'Could not sign in to Public Library.');
      }
      localStorage.setItem(PUBLIC_LIB_SESSION_KEY, data.sessionToken);
      setPubSessionToken(data.sessionToken);
      setPubAccount(data.account);
      setPubPurchases(data.purchases ?? []);
      setCheckoutEmail(data.account.email);
      setPubAuthPassword('');
      setPubAuthError('');
    } catch (err) {
      setPubAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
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

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (audienceFilter !== 'all') qs.set('audience', audienceFilter);
      if (category !== 'all') qs.set('category', category);
      if (grade !== 'all') qs.set('grade', grade);
      if (learningArea !== 'all') qs.set('learningArea', learningArea);
      if (term !== 'all') qs.set('term', term);
      if (academicYear !== 'all') qs.set('academicYear', academicYear);
      if (pricing !== 'all') qs.set('pricing', pricing);
      qs.set('sort', 'featured');
      const res = await fetch(`/api/public-library/resources?${qs.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        resources?: PublicLibraryItem[];
        facets?: {
          grades?: string[];
          learningAreas?: string[];
          terms?: string[];
          academicYears?: string[];
          categoryCounts?: Record<string, number>;
          audienceCounts?: { teaching: number; learning: number };
        };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load Mwalimu Hub Library.');
      const fetched = data.resources ?? [];
      setItems(fetched);
      if (
        !q.trim() &&
        audienceFilter === 'all' &&
        category === 'all' &&
        grade === 'all' &&
        learningArea === 'all' &&
        term === 'all' &&
        academicYear === 'all' &&
        pricing === 'all'
      ) {
        setAllItems(fetched);
      }
      setGrades(data.facets?.grades ?? []);
      setAreas(data.facets?.learningAreas ?? []);
      setTerms(data.facets?.terms ?? []);
      setAcademicYears(data.facets?.academicYears ?? []);
      if (data.facets?.categoryCounts) setCategoryCounts(data.facets.categoryCounts);
      if (data.facets?.audienceCounts) setAudienceCounts(data.facets.audienceCounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Mwalimu Hub Library.');
    } finally {
      setLoading(false);
    }
  }, [q, audienceFilter, category, grade, learningArea, term, academicYear, pricing]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (!q.trim() || q.trim().length < 2) return;
    const timer = window.setTimeout(() => {
      void fetch('/api/public-library/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: 'search', query: q.trim(), category }),
      }).catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [q, category]);

  useEffect(() => {
    if (!idOrSlug || getMarketplaceCategoryBySlug(idOrSlug) || getMarketplaceAudienceBySlug(idOrSlug)) {
      setModalItem(null);
      setRelatedItems([]);
      setViewerData(null);
      return;
    }
    fetch(`/api/public-library/resources/${encodeURIComponent(idOrSlug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; canonicalPath?: string; resource?: PublicLibraryItem; related?: PublicLibraryItem[] } | null) => {
        if (d?.ok && d.resource) {
          // Redirect legacy flat /library/:slug URLs to canonical /library/resource/:slug or /library/course/:slug
          const canonicalPath = d.canonicalPath || buildProductPath(d.resource);
          navigate(canonicalPath, { replace: true });
        } else {
          setModalItem(null);
          setRelatedItems([]);
          applyCustomRouteSeo({
            title: 'Resource Not Found | Mwalimu Hub Kenya',
            description: 'This educational resource is unavailable or has been removed.',
            canonicalUrl: `${CANONICAL_ORIGIN}/library`,
            robots: 'noindex, nofollow',
          });
        }
      })
      .catch(() => {});
  }, [idOrSlug, navigate]);

  // Apply accurate Product/Course, Category/FAQ, and duplicate-query canonical SEO tags
  useEffect(() => {
    if (modalItem) {
      const catConfig = getMarketplaceCategoryById(modalItem.category);
      applyCustomRouteSeo({
        title: buildProductSeoTitle(modalItem),
        description: buildProductSeoDescription(modalItem),
        canonicalUrl: buildProductCanonicalUrl(modalItem),
        robots: 'index, follow, max-image-preview:large',
        schemas: [
          buildProductJsonLd(modalItem),
          buildMarketplaceBreadcrumbJsonLd(catConfig, modalItem),
        ],
      });
      return;
    }
    if (activeAudienceConfig) {
      const audCount = items.length;
      const hasNoisyQuery = isDuplicateFilterQuery(searchParams);
      applyCustomRouteSeo({
        title: activeAudienceConfig.seoTitle,
        description: activeAudienceConfig.seoDescription,
        canonicalUrl: `${CANONICAL_ORIGIN}${activeAudienceConfig.path}`,
        robots:
          audCount > 0 && !hasNoisyQuery
            ? 'index, follow, max-image-preview:large'
            : 'noindex, follow',
        schemas:
          audCount > 0
            ? [
                buildMarketplaceAudienceBreadcrumbJsonLd(activeAudienceConfig),
                buildCategoryFaqJsonLd(activeAudienceConfig),
              ]
            : [buildMarketplaceAudienceBreadcrumbJsonLd(activeAudienceConfig)],
      });
      return;
    }
    if (activeCategoryConfig) {
      const catCount = items.length;
      const hasNoisyQuery = isDuplicateFilterQuery(searchParams);
      const isIndexableCategory = Boolean(activeCategoryConfig.alwaysIndexable) || catCount > 0;
      const schemas: Array<Record<string, unknown>> = [
        buildCollectionPageJsonLd(activeCategoryConfig),
        buildMarketplaceBreadcrumbJsonLd(activeCategoryConfig),
      ];
      if (activeCategoryConfig.faqs.length > 0 && isIndexableCategory) {
        schemas.push(buildCategoryFaqJsonLd(activeCategoryConfig));
      }
      applyCustomRouteSeo({
        title: activeCategoryConfig.seoTitle,
        description: activeCategoryConfig.seoDescription,
        canonicalUrl: `${CANONICAL_ORIGIN}${activeCategoryConfig.path}`,
        robots:
          isIndexableCategory && !hasNoisyQuery
            ? 'index, follow, max-image-preview:large'
            : 'noindex, follow',
        schemas,
      });
      return;
    }
    if (!idOrSlug) {
      const hasNoisyQuery = isDuplicateFilterQuery(searchParams);
      applyCustomRouteSeo({
        title: `${MARKETPLACE_NAME} | ${MARKETPLACE_TAGLINE}`,
        description: MARKETPLACE_DESCRIPTION,
        canonicalUrl: `${CANONICAL_ORIGIN}/library`,
        robots: hasNoisyQuery
          ? 'noindex, follow'
          : 'index, follow, max-image-preview:large',
        schemas: [buildMarketplaceBreadcrumbJsonLd(null)],
      });
    }
  }, [modalItem, activeAudienceConfig, activeCategoryConfig, items.length, idOrSlug, searchParams]);

  // Privacy-safe impression tracking for visible sponsored / advertisement listings
  useEffect(() => {
    const promoted = items.filter((r) => r.isSponsored || (r.adType && r.adType !== 'none'));
    if (promoted.length === 0) return;
    for (const p of promoted.slice(0, 8)) {
      const ev = p.adType === 'advertisement' ? 'ad_impression' : 'sponsored_impression';
      void fetch(`/api/public-library/resources/${encodeURIComponent(p.id)}/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: ev }),
      }).catch(() => {});
    }
  }, [items]);

  const loadProtectedViewer = async (item: PublicLibraryItem, token?: string) => {
    setViewerLoading(true);
    setViewerError('');
    try {
      const qs = new URLSearchParams();
      if (token) qs.set('token', token);
      else if (pubSessionToken) qs.set('pubSession', pubSessionToken);
      const headers: Record<string, string> = {};
      if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
      const res = await fetch(
        `/api/public-library/resources/${encodeURIComponent(item.id)}/viewer${qs.toString() ? `?${qs.toString()}` : ''}`,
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
        title: data.title || item.title,
        authorOrPublisher: data.authorOrPublisher || item.authorOrPublisher,
        copyrightHolder: data.copyrightHolder || item.copyrightHolder,
        fileName: data.fileName || item.fileName,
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
  };

  const openModal = (item: PublicLibraryItem) => {
    setSelectedId(item.id);
    if (item.isSponsored || (item.adType && item.adType !== 'none')) {
      void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: item.adType === 'advertisement' ? 'ad_click' : 'sponsored_click',
        }),
      }).catch(() => {});
    }
    const from = `${window.location.pathname}${window.location.search}`;
    navigate(buildProductPath(item), { state: { from } });
  };

  const closeDetail = () => {
    setModalItem(null);
    setPreviewOpen(false);
    setViewerData(null);
    setViewerError('');
    navigate('/library');
  };

  const handleOpenPreview = (item: PublicLibraryItem) => {
    setPreviewOpen(true);
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'preview' }),
    }).catch(() => {});
  };

  const handleCheckout = async (item: PublicLibraryItem) => {
    setCheckoutBusy(true);
    setCheckoutErr('');
    setCheckoutMsg('');
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType:
          item.category === 'online_courses' || item.productType === 'online_course'
            ? 'enrol_initiated'
            : 'checkout_initiated',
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
        if (res.status === 503 && user) {
          const walletRes = await invokeWalletTopup({
            amount: Math.max(1, Math.ceil(item.priceKes)),
            phone: checkoutPhone,
            school: profile?.school_id ?? activeSchool?.id ?? null,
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
        throw new Error(data.error || 'Payment checkout could not be started.');
      }
      setPendingCheckoutId(data.checkoutRequestId || '');
      setAccessToken(data.accessToken || '');
      setPaymentStatus('pending');
      setCheckoutMsg(data.message || 'Check your phone to complete M-Pesa payment.');
      if (pubSessionToken) void refreshPublicSession(pubSessionToken);
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Checkout unavailable.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleVerifySmsCode = async (item: PublicLibraryItem) => {
    setCheckoutBusy(true);
    setCheckoutErr('');
    setCheckoutMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (pubSessionToken) headers['x-public-lib-token'] = pubSessionToken;
      const res = await fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/verify-sms-code`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mpesaCode: smsCodeInput,
          phone: checkoutPhone,
          buyerEmail: pubAccount?.email || checkoutEmail.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: 'verified' | 'pending_verification';
        checkoutRequestId?: string;
        accessToken?: string;
        mpesaReceipt?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not verify your M-Pesa confirmation code.');
      }
      if (data.accessToken) setAccessToken(data.accessToken);
      if (data.checkoutRequestId) setPendingCheckoutId(data.checkoutRequestId);
      if (data.status === 'verified') {
        setPaymentStatus('verified');
        setCheckoutMsg(data.message || 'Payment verified! Full access unlocked.');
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

  const handleLookupPaymentCode = async (item: PublicLibraryItem) => {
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
    if (!pendingCheckoutId || !modalItem) return;
    setCheckoutBusy(true);
    setCheckoutErr('');
    try {
      const res = await fetch(`/api/public-library/purchases/${encodeURIComponent(pendingCheckoutId)}/status`);
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
        resultDesc?: string;
      };
      if (data.status === 'verified') {
        setPaymentStatus('verified');
        setCheckoutMsg('Payment verified! Full view-only access unlocked inside Mwalimu Hub.');
        if (pubSessionToken) void refreshPublicSession(pubSessionToken);
        await loadProtectedViewer(modalItem, accessToken);
      } else if (data.status === 'failed' || data.status === 'rejected') {
        setPaymentStatus(data.status);
        setCheckoutErr(data.resultDesc || 'Payment could not be verified. Please check and try again.');
      } else if (data.status === 'pending_verification') {
        setPaymentStatus('pending_verification');
        setCheckoutMsg(data.resultDesc || 'Your M-Pesa confirmation code is still awaiting quick verification.');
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

  const sourcePool = allItems.length > 0 ? allItems : items;

  const navTabs: LibraryNavTab[] = [
    { id: 'all', label: 'All', icon: Home },
    { id: 'schemes_of_work', label: 'Schemes', icon: ClipboardList },
    { id: 'lesson_plans', label: 'Lessons', icon: FileText },
    { id: 'past_papers', label: 'Past Papers', icon: FileCheck2 },
    { id: 'learner_revision', label: 'Revision', icon: GraduationCap },
    { id: 'saved', label: 'Saved', icon: Bookmark },
  ];

  const handleNavChange = (tabId: string) => {
    setNavTab(tabId);
    if (tabId === 'saved' || tabId === 'all') {
      setCategory('all');
    } else {
      setCategory(tabId as PublicLibraryCategory);
    }
  };

  const groups: LibraryGroupItem[] = useMemo(() => {
    const teachingIds = new Set(getCategoriesForAudience('teaching').map((c) => c.id));
    const learningIds = new Set(getCategoriesForAudience('learning').map((c) => c.id));
    const counts = new Map<string, number>();
    for (const r of sourcePool) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
    const orderedIds = Array.from(new Set([...teachingIds, ...learningIds]));
    return [
      { id: 'all', label: 'All Resources', count: sourcePool.length, icon: Layers, accentBg: 'bg-blue-50', accentText: 'text-[#1e40af]' },
      { id: 'teaching_hub', label: 'Teaching Resources', count: audienceCounts.teaching, icon: BookOpen, accentBg: 'bg-blue-50', accentText: 'text-[#1e40af]' },
      { id: 'learning_hub', label: 'Learning Resources', count: audienceCounts.learning, icon: GraduationCap, accentBg: 'bg-teal-50', accentText: 'text-[#0f766e]' },
      ...orderedIds.map((id) => ({
        id,
        label: CATEGORY_LABEL.get(id) || id,
        count: categoryCounts[id] ?? counts.get(id) ?? 0,
        icon: teachingIds.has(id) ? FileText : FileCheck2,
        accentBg: teachingIds.has(id) ? 'bg-indigo-50' : 'bg-cyan-50',
        accentText: teachingIds.has(id) ? 'text-[#4338ca]' : 'text-[#0891b2]',
      })),
    ];
  }, [sourcePool, categoryCounts, audienceCounts]);

  const contributors: LibraryContributorItem[] = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of sourcePool) {
      const name = String(r.sellerName || r.authorOrPublisher || 'Mwalimu Hub Educator').trim();
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({
        id: name,
        name,
        subtitle: `${count} doc${count === 1 ? '' : 's'}`,
        active: count >= 2,
      }));
  }, [sourcePool]);

  const highlights: LibraryHighlightItem[] = useMemo(() => {
    const out: LibraryHighlightItem[] = [
      {
        id: 'all',
        label: 'All Grades',
        initials: 'ALL',
        ringClass: 'bg-gradient-to-tr from-[#22d3ee] to-[#1e40af]',
        bgClass: 'bg-blue-50',
        textClass: 'text-[#1e40af]',
      },
    ];
    grades.slice(0, 7).forEach((g, idx) => {
      const st = HIGHLIGHT_RINGS[idx % HIGHLIGHT_RINGS.length];
      const short = g.match(/\d+/)?.[0] ? `G${g.match(/\d+/)![0]}` : g.slice(0, 3).toUpperCase();
      out.push({ id: g, label: g, initials: short, ringClass: st.ring, bgClass: st.bg, textClass: st.text });
    });
    return out;
  }, [grades]);

  const visibleItems = useMemo(() => {
    if (contributor === 'all') return items;
    return items.filter(
      (r) => String(r.sellerName || r.authorOrPublisher || 'Mwalimu Hub Educator').trim() === contributor
    );
  }, [items, contributor]);

  const itemById = useMemo(() => new Map(visibleItems.map((i) => [i.id, i])), [visibleItems]);

  const cards: LibraryCardModel[] = useMemo(
    () =>
      visibleItems.map((item, idx) => {
        const free = isFreeItem(item);
        const owned = verifiedResourceIds.has(item.id);
        const isCourse =
          item.category === 'online_courses' ||
          item.category === 'teacher_courses' ||
          item.category === 'learner_courses' ||
          item.productType === 'online_course';
        const isVerified = item.verificationStatus === 'verified';
        const badge = gradeBadgeParts(item.gradeLevel, free);
        return {
          id: item.id,
          title: item.title,
          subtitle: `${item.gradeLevel} · ${item.learningArea} · ${item.format}`,
          description: item.shortDescription || item.fullDescription,
          badgeTop: badge.top,
          badgeBottom: badge.bottom,
          badgeSlot: <ResourceTrustBadges item={item} compact />,
          coverUrl: item.thumbnailUrl,
          coverTone: toneForCategory(item.category, idx),
          formatLabel: `${CATEGORY_LABEL.get(item.category) || 'Resource'} · View Only`,
          authorName: item.sellerName || item.authorOrPublisher || 'Mwalimu Hub Educator',
          authorRole: free
            ? `${isVerified ? 'Verified' : 'Community'} · Free`
            : owned
              ? 'Purchased · Unlocked'
              : `${isVerified ? 'Verified Seller' : 'Seller'} · Paid`,
          primaryCtaLabel: free
            ? 'Get Free Resource'
            : owned
              ? 'Open Purchased Resource'
              : isCourse
                ? `Join a Course · KSh ${item.priceKes.toLocaleString('en-KE')}`
                : `Purchase Resource · KSh ${item.priceKes.toLocaleString('en-KE')}`,
          viewsCount: item.viewCount,
          metaRight: free ? 'Free View' : owned ? 'Unlocked' : `KSh ${item.priceKes.toLocaleString('en-KE')}`,
          metaRightIcon: free || owned ? 'view' : 'lock',
          pinnedNote: item.previewText || `${item.licenseType} · View-only inside Mwalimu Hub Library`,
          accessLabel: free
            ? 'Free View-Only · Public'
            : owned
              ? 'Unlocked with your email'
              : `M-Pesa STK / SMS · KSh ${item.priceKes.toLocaleString('en-KE')}`,
          isFeatured: item.isFeatured,
        };
      }),
    [visibleItems, verifiedResourceIds]
  );

  const safePdfUrl = viewerData?.fileUrl ? safeViewerUrl(viewerData.fileUrl) : '';
  const safeVideoUrl = viewerData?.videoEmbedUrl ? safeViewerUrl(viewerData.videoEmbedUrl) : '';
  const isImageFile = Boolean(viewerData?.fileMimeType?.startsWith('image/'));
  const isPdfFile = Boolean(viewerData?.fileMimeType?.includes('pdf') || viewerData?.fileName?.toLowerCase().endsWith('.pdf'));

  return (
    <>
      <LibraryHubLayout
        standalone
        exitTo={exitHomeTo}
        exitLabel={exitLabel}
        brandTitle={MARKETPLACE_NAME}
        brandSubtitle="Verified Education Marketplace"
        brandHomeTo="/library"
        searchQuery={q}
        onSearchChange={setQ}
        searchPlaceholder="Search schemes, textbooks, set books, past papers…"
        navTabs={navTabs}
        activeNavTab={navTab}
        onNavTabChange={handleNavChange}
        groupsTitle="Marketplace"
        groups={groups}
        activeGroupId={
          activeAudienceConfig
            ? activeAudienceConfig.id === 'teaching'
              ? 'teaching_hub'
              : 'learning_hub'
            : category
        }
        onGroupChange={(id) => {
          if (id === 'teaching_hub') {
            navigate('/library/teaching-resources');
            return;
          }
          if (id === 'learning_hub') {
            navigate('/library/learning-resources');
            return;
          }
          setAudienceFilter('all');
          setCategory(id as PublicLibraryCategory | 'all');
          setNavTab(id === 'all' ? 'all' : id);
          const matched = MARKETPLACE_CATEGORIES.find((c) => c.id === id);
          if (matched) navigate(matched.path);
          else if (id === 'all') navigate('/library');
        }}
        contributorsTitle="Educators"
        contributors={contributors}
        activeContributorId={contributor}
        onContributorChange={setContributor}
        highlights={highlights}
        activeHighlightId={grade}
        onHighlightChange={setGrade}
        items={cards}
        selectedId={selectedId}
        onSelectItem={(c) => setSelectedId(c.id)}
        onOpenItem={(c) => {
          const hit = itemById.get(c.id);
          if (hit) openModal(hit);
        }}
        loading={loading}
        error={error}
        emptyTitle="No published resources match yet"
        emptyDescription="Only verified Mwalimu Hub educators publish here. Try clearing your filters or pick another category."
        filterBookmarkedOnly={navTab === 'saved'}
        currentUserName={pubAccount?.name || profile?.name || user?.email?.split('@')[0] || 'Public Reader'}
        currentUserRole={
          pubAccount
            ? `${pubAccount.email} · Public Account`
            : isSignedInSchool
              ? `${activeSchool?.name || 'School Account'} · Signed in`
              : 'Guest · Email Sign-In'
        }
        headerRight={
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            <Link
              to="/wafula"
              className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#1e40af] hover:underline whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Ask Wafula
            </Link>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setPubAuthOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f766e] text-white text-[11px] font-extrabold hover:bg-[#0d9488] transition-colors whitespace-nowrap shrink-0"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {pubAccount ? `Purchases (${pubPurchases.length})` : 'Email Sign-In'}
              </button>
              {isSignedInSchool ? (
                <Link
                  to={schoolLibraryTo}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                >
                  School Library
                </Link>
              ) : (
                <Link
                  to="/login"
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                >
                  School Login
                </Link>
              )}
            </div>
          </div>
        }
        topBanner={
          <div className="space-y-3">
            {activeAudienceConfig ? (
              <AudienceLandingPanel
                audience={activeAudienceConfig}
                categoryCounts={categoryCounts}
                itemCount={items.length}
              />
            ) : activeCategoryConfig ? (
              <CategoryLandingPanel category={activeCategoryConfig} itemCount={items.length} />
            ) : (
              <MarketplaceHeroBanner
                teachingCount={audienceCounts.teaching}
                learningCount={audienceCounts.learning}
                isSignedInReader={Boolean(pubAccount)}
                readerEmail={pubAccount?.email}
                onOpenEmailAuth={() => setPubAuthOpen(true)}
              />
            )}
          </div>
        }
        subHeaderSlot={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={learningArea}
              onChange={(e) => setLearningArea(e.target.value)}
              aria-label="Filter by learning area"
              className="h-9 !rounded-xl !border-0 !bg-white shadow-xs !text-xs font-semibold text-slate-700"
            >
              <option value="all">All Learning Areas</option>
              {areas.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            {terms.length > 0 && (
              <select
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                aria-label="Filter by term"
                className="h-9 !rounded-xl !border-0 !bg-white shadow-xs !text-xs font-semibold text-slate-700"
              >
                <option value="all">All Terms</option>
                {terms.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
            {academicYears.length > 0 && (
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                aria-label="Filter by academic year"
                className="h-9 !rounded-xl !border-0 !bg-white shadow-xs !text-xs font-semibold text-slate-700"
              >
                <option value="all">All Years</option>
                {academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}
            <select
              value={pricing}
              onChange={(e) => setPricing(e.target.value as 'all' | 'free' | 'paid')}
              aria-label="Filter by price"
              className="h-9 !rounded-xl !border-0 !bg-white shadow-xs !text-xs font-semibold text-slate-700"
            >
              <option value="all">Free &amp; Premium</option>
              <option value="free">Free Only</option>
              <option value="paid">Premium (Paid)</option>
            </select>
          </div>
        }
      />

      <div className="mx-auto max-w-[1380px] px-3 sm:px-5 pb-8">
        <MarketplaceFooter />
      </div>

      {/* Protected View-Only Reader & In-App Payment Modal */}
      {modalItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={modalItem.title}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 select-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetail();
          }}
        >
          <div className="w-full max-w-4xl max-h-[92dvh] rounded-[26px] bg-white border border-slate-100 shadow-2xl overflow-hidden flex flex-col">
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
              <button
                type="button"
                onClick={closeDetail}
                className="text-xs font-extrabold text-[#1e40af] inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg hover:bg-blue-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Exit to Library
              </button>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                <Lock className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
                Protected View-Only · Downloads Disabled
              </span>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Close reader"
                className="h-9 w-9 rounded-full text-slate-500 hover:bg-slate-100 inline-flex items-center justify-center"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
              <div className="space-y-1">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#0891b2]">
                  {CATEGORY_LABEL.get(modalItem.category) || modalItem.category} · View-Only Inside Library
                </div>
                <h2 className="text-xl font-extrabold text-[#0f172a]">{modalItem.title}</h2>
                <p className="text-xs font-semibold text-slate-500">
                  By {modalItem.sellerName || modalItem.authorOrPublisher} · {modalItem.gradeLevel} · {modalItem.learningArea}
                </p>
              </div>

              <ProductDetailMetaPanel
                item={modalItem}
                relatedItems={relatedItems}
                onSelectRelated={(rel) => openModal(rel)}
              />

              <p className="text-sm font-medium text-slate-700 leading-relaxed whitespace-pre-wrap">
                {modalItem.fullDescription || modalItem.shortDescription}
              </p>

              <div className="rounded-2xl bg-[#f4f7fb] p-3.5 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-extrabold text-[#0f172a]">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Protection &amp; Licensing
                </div>
                <p className="font-semibold text-slate-600">
                  Publisher: <span className="text-slate-900">{modalItem.copyrightHolder}</span> ·{' '}
                  <span className="text-slate-900">{modalItem.licenseType}</span>
                </p>
                <p className="text-slate-500">
                  Viewing only inside Mwalimu Hub. Downloading, external sharing, or uploading externally is disabled.
                </p>
              </div>

              {modalItem.previewText && !viewerData && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(modalItem)}
                    className="px-4 py-2 rounded-xl bg-[#eff6ff] text-[#1e40af] text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {previewOpen ? 'Showing Free Preview' : 'Read Free Preview'}
                  </button>
                  {previewOpen && (
                    <div className="rounded-2xl border border-slate-200 bg-sky-50/40 p-4 text-xs font-medium leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
                      {modalItem.previewText}
                    </div>
                  )}
                </div>
              )}

              {/* Payment Gate for Premium Resources (STK Push OR Manual SMS Confirmation Code) */}
              {!isFreeItem(modalItem) && paymentStatus !== 'verified' && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#0f172a]">
                      <Lock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                      Unlock Full Access · KSh {modalItem.priceKes.toLocaleString('en-KE')}
                    </div>
                    <span className="text-[11px] font-bold text-amber-800">
                      Pay directly via M-Pesa STK Push or SMS code
                    </span>
                  </div>

                  {/* Two payment options */}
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
                        onClick={() => void handleCheckout(modalItem)}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold disabled:opacity-60"
                      >
                        {checkoutBusy ? 'Sending STK prompt…' : `Pay KSh ${modalItem.priceKes.toLocaleString('en-KE')} with STK Push`}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Clear Step-by-Step Lipa na M-Pesa Payment Instructions */}
                      <div className="rounded-xl bg-white border border-teal-200 p-3.5 text-xs space-y-1.5">
                        <p className="font-extrabold text-[#0f766e]">
                          Payment Instructions (Lipa na M-Pesa)
                        </p>
                        {paymentInstructions?.manualConfigured ? (
                          <ol className="list-decimal list-inside space-y-1 text-slate-700 font-medium">
                            <li>Open M-Pesa on your phone &rarr; <strong>Lipa na M-Pesa</strong> &rarr;{' '}
                              <strong>{paymentInstructions.type === 'till' ? 'Buy Goods and Services' : 'Paybill'}</strong>.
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
                                  {`LIB-${modalItem.id.slice(-6).toUpperCase()}`}
                                </strong>{' '}
                                ({paymentInstructions.accountName})
                              </li>
                            )}
                            <li>
                              Enter exact Amount:{' '}
                              <strong className="text-slate-900">
                                KSh {Math.ceil(modalItem.priceKes).toLocaleString('en-KE')}
                              </strong>{' '}
                              and confirm with your PIN.
                            </li>
                            <li>Paste your M-Pesa confirmation SMS (or 10-character code) below to verify &amp; unlock.</li>
                          </ol>
                        ) : (
                          <p className="text-amber-800 font-semibold leading-relaxed">
                            {paymentInstructions?.notice ||
                              'Paybill/Till details are not configured yet on the server. Ask the administrator to set PUBLIC_LIBRARY_PAYBILL or PUBLIC_LIBRARY_TILL.'}
                          </p>
                        )}
                        {paymentInstructions?.supportPhone && (
                          <p className="text-[11px] text-slate-500 pt-0.5">
                            Need help? M-Pesa support: {paymentInstructions.supportPhone}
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
                        placeholder="Paste M-Pesa confirmation code (e.g. TJG8X2K9LM) or the full confirmation SMS…"
                        className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-teal-200"
                        aria-label="M-Pesa SMS confirmation code"
                      />
                      <button
                        type="button"
                        disabled={checkoutBusy}
                        onClick={() => void handleVerifySmsCode(modalItem)}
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
                        onClick={() => void handleLookupPaymentCode(modalItem)}
                        className="px-4 h-10 rounded-xl bg-slate-900 text-white text-xs font-extrabold shrink-0 disabled:opacity-60"
                      >
                        {lookupBusy ? 'Searching…' : 'Search Code'}
                      </button>
                    </div>
                  </div>

                  {(paymentStatus === 'pending' || paymentStatus === 'pending_verification') && pendingCheckoutId && (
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
                </div>
              )}

              {/* Protected In-App Viewer Body (free OR verified paid) */}
              {(isFreeItem(modalItem) || paymentStatus === 'verified') && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden">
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
                        <div className="w-full h-[58vh] rounded-xl overflow-hidden border border-slate-200 bg-white relative">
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
                        onClick={() => void loadProtectedViewer(modalItem, accessToken)}
                        className="px-4 py-2 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold"
                      >
                        Open View-Only Reader
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Separate Public Library Email Sign-In / My Purchases Modal */}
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
                  {pubAccount ? 'My Public Library Account' : 'Public Library Email Sign-In'}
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

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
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

                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      My Purchased Resources ({pubPurchases.length})
                    </h3>
                    {pubPurchases.length === 0 ? (
                      <p className="text-xs font-medium text-slate-500 rounded-xl bg-slate-50 p-3.5">
                        You haven&apos;t purchased any schemes, lesson plans, or past papers yet. Any item you buy while signed in appears here.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {pubPurchases.map((p) => {
                          const target = allItems.find((r) => r.id === p.resourceId);
                          const statusColor =
                            p.status === 'verified'
                              ? 'text-emerald-700 bg-emerald-50'
                              : p.status === 'pending_verification' || p.status === 'pending'
                                ? 'text-amber-800 bg-amber-50'
                                : 'text-rose-700 bg-rose-50';
                          return (
                            <div
                              key={p.id}
                              className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold text-slate-900 truncate">
                                  {p.resourceTitle}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  KSh {p.amountKes.toLocaleString('en-KE')} ·{' '}
                                  {p.paymentMethod === 'sms_code' ? `SMS ${p.mpesaReceipt}` : 'M-Pesa STK'}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${statusColor}`}>
                                  {p.status.replace('_', ' ')}
                                </span>
                                {p.status === 'verified' && target && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPubAuthOpen(false);
                                      openModal(target);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-[#1e40af] text-white text-[11px] font-bold"
                                  >
                                    Open
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPubAuthMode('login');
                        setPubAuthError('');
                      }}
                      className={`h-9 rounded-lg text-xs font-extrabold transition-all ${
                        pubAuthMode === 'login' ? 'bg-white text-[#0f172a] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPubAuthMode('register');
                        setPubAuthError('');
                      }}
                      className={`h-9 rounded-lg text-xs font-extrabold transition-all ${
                        pubAuthMode === 'register' ? 'bg-white text-[#0f172a] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Create Account
                    </button>
                  </div>

                  <form onSubmit={(e) => void handlePublicAuthSubmit(e)} className="space-y-3">
                    {pubAuthMode === 'register' && (
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Full Name</label>
                        <input
                          type="text"
                          value={pubAuthName}
                          onChange={(e) => setPubAuthName(e.target.value)}
                          placeholder="e.g. Jane Wanjiku"
                          className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        value={pubAuthEmail}
                        onChange={(e) => setPubAuthEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Password</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={pubAuthPassword}
                        onChange={(e) => setPubAuthPassword(e.target.value)}
                        placeholder={pubAuthMode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-200 bg-white"
                      />
                    </div>
                    {pubAuthError && (
                      <p className="text-xs font-semibold text-rose-600">{pubAuthError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={pubAuthBusy}
                      className="w-full h-11 rounded-xl bg-[#0f766e] hover:bg-[#0d9488] text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {pubAuthBusy
                        ? 'Please wait…'
                        : pubAuthMode === 'register'
                          ? 'Create Public Library Account'
                          : 'Sign In with Email'}
                    </button>
                  </form>
                  <p className="text-[11px] text-slate-500 text-center">
                    Use this email account to keep all purchased Schemes of Work, Lesson Plans &amp; Past Papers across visits.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
