import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Eye,
  GraduationCap,
  Home,
  Layers,
  Lock,
  PlayCircle,
  ShieldCheck,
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
import { useAuth } from '../context/AuthContext';
import type { PublicLibraryCategory, PublicLibraryItem } from '../lib/wafulaApi';

const CATEGORIES: Array<{ id: PublicLibraryCategory | 'all'; label: string; short: string }> = [
  { id: 'all', label: 'All Resources', short: 'All' },
  { id: 'learner_revision', label: 'Revision & Study', short: 'Revision' },
  { id: 'digital_textbooks', label: 'Digital Textbooks', short: 'Textbooks' },
  { id: 'teacher_resources', label: 'Teacher Resources', short: 'Teachers' },
  { id: 'interactive_learning', label: 'Interactive Learning', short: 'Interactive' },
  { id: 'general_education', label: 'General Materials', short: 'General' },
];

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
  const navigate = useNavigate();
  const { user, profile, activeSchool } = useAuth();
  const isSignedInSchool = Boolean(user && profile);
  const schoolLibraryTo = profile?.role === 'student' ? '/learn/library' : '/teach/library';
  const schoolLibraryLabel =
    profile?.role === 'student' ? 'My School Library' : 'Teachers Lab';

  const exitHomeTo = isSignedInSchool
    ? schoolLibraryTo
    : '/login';
  const exitLabel = isSignedInSchool ? schoolLibraryLabel : 'Sign In';

  const [allItems, setAllItems] = useState<PublicLibraryItem[]>([]);
  const [items, setItems] = useState<PublicLibraryItem[]>([]);
  const [grades, setGrades] = useState<string[]>([]);
  const [areas, setAreas] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [category, setCategory] = useState<PublicLibraryCategory | 'all'>('all');
  const [navTab, setNavTab] = useState<string>('all');
  const [grade, setGrade] = useState('all');
  const [learningArea, setLearningArea] = useState('all');
  const [pricing, setPricing] = useState<'all' | 'free' | 'paid'>('all');
  const [contributor, setContributor] = useState('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalItem, setModalItem] = useState<PublicLibraryItem | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Protected view-only in-app reader state
  const [viewerData, setViewerData] = useState<ViewerData | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');

  // Real M-Pesa STK checkout state (money stays in-app in Seller Wallet)
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [checkoutErr, setCheckoutErr] = useState('');
  const [pendingCheckoutId, setPendingCheckoutId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'verified' | 'failed'>('idle');

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (category !== 'all') qs.set('category', category);
      if (grade !== 'all') qs.set('grade', grade);
      if (learningArea !== 'all') qs.set('learningArea', learningArea);
      if (pricing !== 'all') qs.set('pricing', pricing);
      qs.set('sort', 'featured');
      const res = await fetch(`/api/public-library/resources?${qs.toString()}`);
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        resources?: PublicLibraryItem[];
        facets?: { grades?: string[]; learningAreas?: string[] };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load public library.');
      const fetched = data.resources ?? [];
      setItems(fetched);
      if (!q.trim() && category === 'all' && grade === 'all' && learningArea === 'all' && pricing === 'all') {
        setAllItems(fetched);
      }
      setGrades(data.facets?.grades ?? []);
      setAreas(data.facets?.learningAreas ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load public library.');
    } finally {
      setLoading(false);
    }
  }, [q, category, grade, learningArea, pricing]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (!idOrSlug) {
      setModalItem(null);
      setViewerData(null);
      return;
    }
    fetch(`/api/public-library/resources/${encodeURIComponent(idOrSlug)}`)
      .then((r) => r.json())
      .then((d: { ok?: boolean; resource?: PublicLibraryItem }) => {
        if (d.ok && d.resource) {
          setModalItem(d.resource);
          setSelectedId(d.resource.id);
          setCheckoutMsg('');
          setCheckoutErr('');
          setPaymentStatus('idle');
          setPendingCheckoutId('');
          setAccessToken('');
          setViewerData(null);
          setViewerError('');
        }
      })
      .catch(() => {});
  }, [idOrSlug]);

  const loadProtectedViewer = async (item: PublicLibraryItem, token?: string) => {
    setViewerLoading(true);
    setViewerError('');
    try {
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const res = await fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/viewer${qs}`);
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
    setModalItem(item);
    setSelectedId(item.id);
    setPreviewOpen(false);
    setCheckoutMsg('');
    setCheckoutErr('');
    setPaymentStatus('idle');
    setPendingCheckoutId('');
    setAccessToken('');
    setViewerData(null);
    setViewerError('');
    void fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'view' }),
    }).catch(() => {});
    navigate(`/library/${encodeURIComponent(item.slug || item.id)}`);
    if (isFreeItem(item)) {
      void loadProtectedViewer(item);
    }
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
    try {
      const res = await fetch(`/api/public-library/resources/${encodeURIComponent(item.id)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: checkoutPhone }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        checkoutRequestId?: string;
        accessToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Payment checkout could not be started.');
      }
      setPendingCheckoutId(data.checkoutRequestId || '');
      setAccessToken(data.accessToken || '');
      setPaymentStatus('pending');
      setCheckoutMsg(data.message || 'Check your phone to complete M-Pesa payment.');
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'Checkout unavailable.');
    } finally {
      setCheckoutBusy(false);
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
        status?: 'pending' | 'verified' | 'failed';
        resultDesc?: string;
      };
      if (data.status === 'verified') {
        setPaymentStatus('verified');
        setCheckoutMsg('Payment verified! Full view-only access unlocked inside Mwalimu Hub.');
        await loadProtectedViewer(modalItem, accessToken);
      } else if (data.status === 'failed') {
        setPaymentStatus('failed');
        setCheckoutErr(data.resultDesc || 'Payment was not completed. Please try again.');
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
    { id: 'learner_revision', label: 'Revision', icon: GraduationCap },
    { id: 'digital_textbooks', label: 'Textbooks', icon: BookOpen },
    { id: 'teacher_resources', label: 'Teachers', icon: Users },
    { id: 'interactive_learning', label: 'Interactive', icon: PlayCircle },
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
    const counts = new Map<string, number>();
    for (const r of sourcePool) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
    return [
      { id: 'all', label: 'All Resources', count: sourcePool.length, icon: Layers, accentBg: 'bg-blue-50', accentText: 'text-[#1e40af]' },
      { id: 'learner_revision', label: 'Revision & Study', count: counts.get('learner_revision') ?? 0, icon: GraduationCap, accentBg: 'bg-cyan-50', accentText: 'text-[#0891b2]' },
      { id: 'digital_textbooks', label: 'Digital Textbooks', count: counts.get('digital_textbooks') ?? 0, icon: BookOpen, accentBg: 'bg-sky-50', accentText: 'text-[#0284c7]' },
      { id: 'teacher_resources', label: 'Teacher Packs', count: counts.get('teacher_resources') ?? 0, icon: Users, accentBg: 'bg-indigo-50', accentText: 'text-[#4338ca]' },
      { id: 'interactive_learning', label: 'Interactive Media', count: counts.get('interactive_learning') ?? 0, icon: PlayCircle, accentBg: 'bg-teal-50', accentText: 'text-[#0d9488]' },
    ];
  }, [sourcePool]);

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
        const badge = gradeBadgeParts(item.gradeLevel, free);
        return {
          id: item.id,
          title: item.title,
          subtitle: `${item.gradeLevel} · ${item.learningArea} · ${item.format}`,
          description: item.shortDescription || item.fullDescription,
          badgeTop: badge.top,
          badgeBottom: badge.bottom,
          coverUrl: item.thumbnailUrl,
          coverTone: toneForCategory(item.category, idx),
          formatLabel: `${CATEGORY_LABEL.get(item.category) || 'Resource'} · View Only`,
          authorName: item.sellerName || item.authorOrPublisher || 'Mwalimu Hub Educator',
          authorRole: free ? 'Verified Teacher · Free' : 'Verified Seller · Premium',
          primaryCtaLabel: free ? 'Read in Library' : `Unlock · KSh ${item.priceKes.toLocaleString('en-KE')}`,
          viewsCount: item.viewCount,
          metaRight: free ? 'Free View' : `KSh ${item.priceKes.toLocaleString('en-KE')}`,
          metaRightIcon: free ? 'view' : 'lock',
          pinnedNote: item.previewText || `${item.licenseType} · View-only inside Mwalimu Hub`,
          accessLabel: free ? 'Free View-Only · No Login' : `In-App Access · KSh ${item.priceKes.toLocaleString('en-KE')}`,
          isFeatured: item.isFeatured,
        };
      }),
    [visibleItems]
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
        brandTitle="Mwalimu Library"
        brandSubtitle="Hart Technologies"
        brandHomeTo="/library"
        searchQuery={q}
        onSearchChange={setQ}
        searchPlaceholder="Search guides, textbooks…"
        navTabs={navTabs}
        activeNavTab={navTab}
        onNavTabChange={handleNavChange}
        groupsTitle="Collections"
        groups={groups}
        activeGroupId={category}
        onGroupChange={(id) => {
          setCategory(id as PublicLibraryCategory | 'all');
          setNavTab(id === 'all' ? 'all' : id);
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
        emptyDescription="Only verified Mwalimu Hub teachers can publish here. Try clearing your filters."
        filterBookmarkedOnly={navTab === 'saved'}
        currentUserName={profile?.name || user?.email?.split('@')[0] || 'Guest Reader'}
        currentUserRole={
          isSignedInSchool
            ? `${activeSchool?.name || 'School Account'} · Signed in`
            : 'Public Reader'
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
              {isSignedInSchool ? (
                <>
                  <Link
                    to={schoolLibraryTo}
                    className="px-3 py-1.5 rounded-xl bg-[#1e40af] text-white text-[11px] font-extrabold hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0"
                  >
                    {schoolLibraryLabel}
                  </Link>
                  <Link
                    to={profile?.role === 'student' ? '/learn' : '/teach'}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    Dashboard
                  </Link>
                </>
              ) : (
                <Link
                  to="/login"
                  className="px-3 py-1.5 rounded-xl bg-[#1e40af] text-white text-[11px] font-extrabold hover:bg-[#1d4ed8] transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </Link>
              )}
            </div>
          </div>
        }
        topBanner={
          <div className="rounded-2xl bg-[#eff6ff] border border-blue-100 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1.5 text-[#1e40af] font-bold min-w-0">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              {isSignedInSchool
                ? `Signed in as ${profile?.name || user?.email?.split('@')[0] || 'Member'}${activeSchool?.name ? ` · ${activeSchool.name}` : ''}. Public resources are view-only.`
                : 'No login required to browse. All resources are view-only in-app and cannot be downloaded.'}
            </span>
            {isSignedInSchool ? (
              <Link
                to={schoolLibraryTo}
                className="text-[#1e40af] font-extrabold hover:underline whitespace-nowrap shrink-0"
              >
                Open {schoolLibraryLabel} →
              </Link>
            ) : (
              <Link
                to="/login"
                className="text-[#1e40af] font-extrabold hover:underline whitespace-nowrap shrink-0"
              >
                Sign in with school account →
              </Link>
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

              {/* Payment Gate for Premium Resources */}
              {!isFreeItem(modalItem) && paymentStatus !== 'verified' && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#0f172a]">
                      <Lock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                      Premium In-App Access · KSh {modalItem.priceKes.toLocaleString('en-KE')}
                    </div>
                    <span className="text-[11px] font-bold text-amber-800">
                      Paid directly into teacher&apos;s in-app Seller Wallet
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      placeholder="Enter M-Pesa number (e.g. 0712345678)"
                      className="flex-1 h-11 text-sm rounded-xl bg-white"
                      aria-label="M-Pesa phone number"
                    />
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => void handleCheckout(modalItem)}
                      className="px-5 py-2.5 rounded-xl bg-[#1e40af] text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {checkoutBusy ? 'Processing…' : `Pay KSh ${modalItem.priceKes.toLocaleString('en-KE')}`}
                    </button>
                  </div>
                  {paymentStatus === 'pending' && (
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => void handleVerifyPayment()}
                      className="px-4 py-2 rounded-xl bg-white border border-blue-200 text-[#1e40af] text-xs font-extrabold"
                    >
                      Verify M-Pesa Payment &amp; Unlock Viewer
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
    </>
  );
}
