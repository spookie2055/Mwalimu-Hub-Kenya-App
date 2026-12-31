import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  BookOpen,
  CheckSquare,
  ClipboardList,
  FileCheck2,
  FileText,
  GraduationCap,
  LayoutGrid,
  Library,
  Mail,
  Megaphone,
  NotebookPen,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import heroGlobeNavy from '../../assets/images/library_hero_globe_navy_1798710829414.jpg';
import coverSchemes from '../../assets/images/library_cover_schemes_1798710831410.jpg';
import coverNotes from '../../assets/images/library_cover_notes_1798710832156.jpg';
import coverDigital from '../../assets/images/library_cover_digital_1798710832911.jpg';
import {
  MARKETPLACE_NAME,
  getCategoriesForAudience,
} from '../../lib/marketplaceSeo';
import type { PublicLibraryCategory, PublicLibraryItem } from '../../lib/wafulaApi';

/**
 * Geometric Mwalimu Hub emblem adapted for light navigation bars.
 */
function MwalimuHubEmblem({ className = 'h-6 w-auto shrink-0' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Mwalimu Hub logo"
      className={className}
    >
      <path d="M4 4L50 42V60L18 33V92H4V4Z" fill="#0B1E5B" />
      <path d="M36 92V47L90 4V23L50 55V92H36Z" fill="#F2A93B" />
      <path d="M102 4H116V92H102V54H72V92H58V54L74 41H102V4Z" fill="#0038C7" />
    </svg>
  );
}

interface HeroSlide {
  id: string;
  kicker: string;
  headlineStart: string;
  headlineAccent: string;
  subtitle: string;
  primaryLabel: string;
  primaryAction: 'scroll' | 'teaching' | 'learning';
  secondaryLabel: string;
  secondaryTo: string;
  highlights: Array<{ label: string; icon: typeof BookOpen }>;
}

const HERO_SLIDES: readonly HeroSlide[] = [
  {
    id: 'hub',
    kicker: 'Mwalimu Hub Library · Hart Technologies',
    headlineStart: 'Study smarter, teach',
    headlineAccent: 'brighter.',
    subtitle:
      'Verified Kenyan CBC schemes of work, lesson plans, notes, textbooks and past papers — all in one organized place.',
    primaryLabel: 'Browse Materials',
    primaryAction: 'scroll',
    secondaryLabel: 'Ask Wafula AI',
    secondaryTo: '/wafula',
    highlights: [
      { label: 'Schemes of Work', icon: ClipboardList },
      { label: 'Lesson Plans', icon: FileText },
      { label: 'Past Papers', icon: FileCheck2 },
    ],
  },
  {
    id: 'teaching',
    kicker: 'For Kenyan Educators · CBC Ready',
    headlineStart: 'Plan faster, deliver',
    headlineAccent: 'better.',
    subtitle:
      'Classroom-tested schemes, daily lesson plans, records of work, and teacher guides from verified educators.',
    primaryLabel: 'Teaching Hub',
    primaryAction: 'teaching',
    secondaryLabel: 'Schemes of Work',
    secondaryTo: '/library/schemes-of-work',
    highlights: [
      { label: 'Termly Schemes', icon: ClipboardList },
      { label: 'Records of Work', icon: CheckSquare },
      { label: 'TPD Courses', icon: GraduationCap },
    ],
  },
  {
    id: 'learning',
    kicker: 'For Learners & Parents · View Only',
    headlineStart: 'Revise clearly, excel',
    headlineAccent: 'together.',
    subtitle:
      'Structured study notes, digital textbooks, set books, marking schemes, and past exam papers across all grades.',
    primaryLabel: 'Learning Hub',
    primaryAction: 'learning',
    secondaryLabel: 'Past Papers',
    secondaryTo: '/library/past-papers',
    highlights: [
      { label: 'Study Notes', icon: NotebookPen },
      { label: 'Marking Schemes', icon: CheckSquare },
      { label: 'Textbooks', icon: BookOpen },
    ],
  },
];

interface PopularTile {
  id: PublicLibraryCategory | 'more';
  label: string;
  path?: string;
  icon: typeof BookOpen;
}

const POPULAR_TILES: readonly PopularTile[] = [
  { id: 'schemes_of_work', label: 'Schemes of Work', path: '/library/schemes-of-work', icon: ClipboardList },
  { id: 'lesson_plans', label: 'Lesson Plans', path: '/library/lesson-plans', icon: FileText },
  { id: 'past_papers', label: 'Past Papers', path: '/library/past-papers', icon: FileCheck2 },
  { id: 'digital_textbooks', label: 'Textbooks', path: '/library/textbooks', icon: BookOpen },
  { id: 'study_notes', label: 'Study Notes', path: '/library/study-notes', icon: NotebookPen },
  { id: 'marking_schemes', label: 'Marking Schemes', path: '/library/marking-schemes', icon: CheckSquare },
  { id: 'set_books', label: 'Set Books', path: '/library/set-books', icon: Library },
  { id: 'more', label: 'More Subjects', icon: LayoutGrid },
];

const FALLBACK_COVERS: Record<'schemes' | 'notes' | 'digital', string> = {
  schemes: coverSchemes,
  notes: coverNotes,
  digital: coverDigital,
};

const FALLBACK_GRADIENTS = [
  'from-[#0D2263] via-[#173A8F] to-[#0B1E5B]',
  'from-[#102A72] via-[#1D4ED8] to-[#0F766E]',
  'from-[#0F2A56] via-[#1E40AF] to-[#334155]',
];

function fallbackCoverForCategory(cat: PublicLibraryCategory): string {
  if (
    cat === 'schemes_of_work' ||
    cat === 'lesson_plans' ||
    cat === 'records_of_work' ||
    cat === 'cbc_curriculum' ||
    cat === 'teacher_resources'
  ) {
    return FALLBACK_COVERS.schemes;
  }
  if (
    cat === 'study_notes' ||
    cat === 'teaching_notes' ||
    cat === 'past_papers' ||
    cat === 'examinations' ||
    cat === 'marking_schemes' ||
    cat === 'learner_revision'
  ) {
    return FALLBACK_COVERS.notes;
  }
  return FALLBACK_COVERS.digital;
}

function safeImageSrc(raw?: string): string | null {
  if (!raw) return null;
  try {
    if (raw.startsWith('/')) return raw;
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function loadBookmarks(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

interface PublicLibraryViewProps {
  /** Whether user is currently on the root /library hub (shows hero banner) vs audience/category SEO landing */
  isHubLanding: boolean;
  /** Optional custom landing panel for audience/category routes */
  landingPanel?: ReactNode;
  activeNavSection: 'explore' | 'teaching' | 'learning' | 'schemes';
  activeCategory: PublicLibraryCategory | 'all';
  activeAudience: 'all' | 'teaching' | 'learning';
  activeGrade: string;
  activeLearningArea: string;
  activeTerm: string;
  activeAcademicYear: string;
  activePricing: 'all' | 'free' | 'paid';
  activeContributor: string;
  searchQuery: string;
  grades: string[];
  areas: string[];
  terms: string[];
  academicYears: string[];
  categoryCounts: Record<string, number>;
  audienceCounts: { teaching: number; learning: number };
  contributors: Array<{ id: string; name: string; count: number }>;
  items: PublicLibraryItem[];
  verifiedResourceIds: Set<string>;
  categoryLabelMap: Map<string, string>;
  loading: boolean;
  error: string;
  isSignedInReader: boolean;
  readerPurchasesCount: number;
  isSignedInSchool: boolean;
  schoolLibraryTo: string;
  onSearchChange: (val: string) => void;
  onAudienceChange?: (val: 'all' | 'teaching' | 'learning') => void;
  onGradeChange: (val: string) => void;
  onLearningAreaChange: (val: string) => void;
  onTermChange: (val: string) => void;
  onAcademicYearChange: (val: string) => void;
  onPricingChange: (val: 'all' | 'free' | 'paid') => void;
  onContributorChange: (val: string) => void;
  onSelectCategory: (cat: PublicLibraryCategory | 'all', path?: string) => void;
  onResetFilters: () => void;
  onOpenItem: (item: PublicLibraryItem, focusPay?: boolean) => void;
  onOpenEmailAuth: () => void;
  bookmarksStorageKey?: string;
  sectionHeading?: string;
  footerSlot?: ReactNode;
}

export function PublicLibraryView({
  isHubLanding,
  landingPanel,
  activeNavSection,
  activeCategory,
  activeAudience,
  activeGrade,
  activeLearningArea,
  activeTerm,
  activeAcademicYear,
  activePricing,
  activeContributor,
  searchQuery,
  grades,
  areas,
  terms,
  academicYears,
  categoryCounts,
  audienceCounts,
  contributors,
  items,
  verifiedResourceIds,
  categoryLabelMap,
  loading,
  error,
  isSignedInReader,
  readerPurchasesCount,
  isSignedInSchool,
  schoolLibraryTo,
  onSearchChange,
  onAudienceChange,
  onGradeChange,
  onLearningAreaChange,
  onTermChange,
  onAcademicYearChange,
  onPricingChange,
  onContributorChange,
  onSelectCategory,
  onResetFilters,
  onOpenItem,
  onOpenEmailAuth,
  bookmarksStorageKey = 'mh_library_bookmarks_v1',
  sectionHeading,
  footerSlot,
}: PublicLibraryViewProps) {
  const navigate = useNavigate();
  const [heroIndex, setHeroIndex] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [allCategoriesOpen, setAllCategoriesOpen] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'newest'>('featured');
  const [showAllItems, setShowAllItems] = useState(false);
  const [bookmarks, setBookmarks] = useState<string[]>(() => loadBookmarks(bookmarksStorageKey));
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        window.localStorage.setItem(bookmarksStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      activeGrade !== 'all' ||
      activeLearningArea !== 'all' ||
      activeTerm !== 'all' ||
      activeAcademicYear !== 'all' ||
      activePricing !== 'all' ||
      activeContributor !== 'all' ||
      savedOnly
  );

  const activeFilterCount =
    (activeGrade !== 'all' ? 1 : 0) +
    (activeLearningArea !== 'all' ? 1 : 0) +
    (activeTerm !== 'all' ? 1 : 0) +
    (activeAcademicYear !== 'all' ? 1 : 0) +
    (activePricing !== 'all' ? 1 : 0) +
    (activeContributor !== 'all' ? 1 : 0) +
    (savedOnly ? 1 : 0);

  const displayedItems = useMemo(() => {
    const base = savedOnly
      ? items.filter((item) => bookmarks.includes(item.id))
      : [...items];
    if (sortBy === 'price_asc') {
      base.sort((a, b) => (a.priceKes || 0) - (b.priceKes || 0));
    } else if (sortBy === 'price_desc') {
      base.sort((a, b) => (b.priceKes || 0) - (a.priceKes || 0));
    } else if (sortBy === 'newest') {
      base.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    }
    return base;
  }, [items, savedOnly, bookmarks, sortBy]);

  const visibleItems = useMemo(() => {
    if (showAllItems || !isHubLanding || hasActiveFilters || displayedItems.length <= 8) {
      return displayedItems;
    }
    return displayedItems.slice(0, 8);
  }, [displayedItems, showAllItems, isHubLanding, hasActiveFilters]);

  const teachingCats = useMemo(() => getCategoriesForAudience('teaching'), []);
  const learningCats = useMemo(() => getCategoriesForAudience('learning'), []);

  const currentHero = HERO_SLIDES[heroIndex] ?? HERO_SLIDES[0];

  const handleHeroPrimary = () => {
    if (currentHero.primaryAction === 'teaching') {
      navigate('/library/teaching-resources');
      return;
    }
    if (currentHero.primaryAction === 'learning') {
      navigate('/library/learning-resources');
      return;
    }
    const el = document.getElementById('library-catalog');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleResetAll = () => {
    setSavedOnly(false);
    setShowAllItems(false);
    onResetFilters();
  };

  const catalogHeading =
    sectionHeading ||
    (savedOnly
      ? 'Saved for later'
      : isHubLanding && !hasActiveFilters
        ? 'Recommended for you'
        : activeCategory !== 'all'
          ? categoryLabelMap.get(activeCategory) || 'Resources'
          : activeAudience === 'teaching'
            ? 'Teaching Resources'
            : activeAudience === 'learning'
              ? 'Learning Resources'
              : 'Matching Resources');

  return (
    <div className="min-h-dvh w-full bg-[#F8FAFC] text-[#0F172A] font-[var(--font-display)] flex flex-col">
      {/* Top Navigation Bar — Clean 3-Zone Contract */}
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-sm border-b border-slate-200/75">
        <div className="mx-auto max-w-[1220px] h-[60px] px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <Link
            to="/library"
            className="inline-flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-[#0B1E5B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#102A72] focus-visible:outline-offset-2 rounded-lg"
          >
            <MwalimuHubEmblem className="h-[22px] w-auto shrink-0" />
            <span>Mwalimu Hub</span>
          </Link>

          {/* Zone 2: Clean single-line typography nav links */}
          <nav
            aria-label="Library navigation"
            className="hidden md:flex items-center gap-6 text-[13px] font-semibold text-slate-600"
          >
            <Link
              to="/library"
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeNavSection === 'explore'
                  ? 'text-[#0B1E5B] border-[#F2A93B] font-bold'
                  : 'border-transparent hover:text-[#0B1E5B]'
              }`}
            >
              Explore
            </Link>
            <Link
              to="/library/teaching-resources"
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeNavSection === 'teaching'
                  ? 'text-[#0B1E5B] border-[#F2A93B] font-bold'
                  : 'border-transparent hover:text-[#0B1E5B]'
              }`}
            >
              Teaching
            </Link>
            <Link
              to="/library/learning-resources"
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeNavSection === 'learning'
                  ? 'text-[#0B1E5B] border-[#F2A93B] font-bold'
                  : 'border-transparent hover:text-[#0B1E5B]'
              }`}
            >
              Learning
            </Link>
            <Link
              to="/library/schemes-of-work"
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeNavSection === 'schemes'
                  ? 'text-[#0B1E5B] border-[#F2A93B] font-bold'
                  : 'border-transparent hover:text-[#0B1E5B]'
              }`}
            >
              Schemes
            </Link>
            <Link
              to="/wafula"
              className="py-1 whitespace-nowrap shrink-0 border-b-2 border-transparent hover:text-[#0B1E5B] transition-colors"
            >
              Wafula AI
            </Link>
          </nav>

          {/* Zone 3: Single Sign In action */}
          <button
            type="button"
            onClick={onOpenEmailAuth}
            className="h-[38px] px-4 rounded-xl bg-[#102A72] hover:bg-[#0B1E5B] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#102A72] focus-visible:outline-offset-2"
          >
            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isSignedInReader ? `Purchases (${readerPurchasesCount})` : 'Sign In'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full mx-auto max-w-[1220px] px-4 sm:px-6 pt-4 sm:pt-5 pb-10 space-y-6 sm:space-y-7">
        {/* Search Bar + Filter Toggle (matches reference top bar) */}
        <section aria-label="Search library" className="space-y-3">
          <div className="flex items-center gap-2 rounded-2xl bg-[#F1F4F9] border border-slate-200/80 px-3 sm:px-4 h-[48px] sm:h-[52px] focus-within:bg-white focus-within:border-[#102A72]/40 focus-within:ring-4 focus-within:ring-[#102A72]/8 transition-[background-color,border-color,box-shadow] duration-200">
            <Search className="h-[18px] w-[18px] text-[#102A72] shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search for schemes, lesson plans, subjects or past papers…"
              aria-label="Search Mwalimu Hub Library"
              className="flex-1 min-w-0 !h-full !min-h-0 !border-0 !bg-transparent !shadow-none !px-1 !text-[13.5px] sm:!text-[14px] !font-medium !text-[#0F172A] placeholder:!text-slate-500 focus:!outline-none focus:!ring-0"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-200/70 hover:text-[#0F172A] cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              aria-label="Toggle more filters"
              className={`h-9 px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-[#102A72] text-white'
                  : 'text-[#0B1E5B] hover:bg-slate-200/70'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">More Filters</span>
              {activeFilterCount > 0 && (
                <span className="tabular-nums text-[11px] font-extrabold">({activeFilterCount})</span>
              )}
            </button>
          </div>

          {/* Always-visible Quick Filter Bar (easy to find Free / Paid / Teaching / Learning / Grade) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F1F4F9] p-1">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'teaching', label: 'Teaching' },
                  { id: 'learning', label: 'Learning' },
                ] as const).map((tab) => {
                  const active = activeAudience === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        if (onAudienceChange) {
                          onAudienceChange(tab.id);
                        } else if (tab.id === 'teaching') {
                          navigate('/library/teaching-resources');
                        } else if (tab.id === 'learning') {
                          navigate('/library/learning-resources');
                        } else {
                          navigate('/library');
                        }
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-white text-[#0B1E5B] shadow-xs'
                          : 'text-slate-600 hover:text-[#0B1E5B]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center gap-0.5 rounded-xl bg-[#F1F4F9] p-1">
                {([
                  { id: 'all', label: 'All Prices' },
                  { id: 'free', label: 'Free' },
                  { id: 'paid', label: 'Paid' },
                ] as const).map((tab) => {
                  const active = activePricing === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onPricingChange(tab.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-white text-[#0B1E5B] shadow-xs'
                          : 'text-slate-600 hover:text-[#0B1E5B]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {grades.length > 0 && (
                <select
                  aria-label="Filter by grade"
                  value={activeGrade}
                  onChange={(e) => onGradeChange(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  <option value="all">All Grades</option>
                  {grades.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Sort resources"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'featured' | 'price_asc' | 'price_desc' | 'newest')
                }
                className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                <option value="featured">Featured</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="newest">Newest</option>
              </select>
            </div>
          </div>

          {/* Expandable Organized Filter Drawer */}
          {filtersOpen && (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3.5 shadow-[0_8px_24px_-12px_rgba(11,30,91,0.12)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="block space-y-1">
                  <span className="block text-[11.5px] font-bold text-slate-600">Grade</span>
                  <select
                    value={activeGrade}
                    onChange={(e) => onGradeChange(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                  >
                    <option value="all">All Grades</option>
                    {grades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="block text-[11.5px] font-bold text-slate-600">Learning Area</span>
                  <select
                    value={activeLearningArea}
                    onChange={(e) => onLearningAreaChange(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                  >
                    <option value="all">All Subjects</option>
                    {areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="block text-[11.5px] font-bold text-slate-600">Access &amp; Price</span>
                  <select
                    value={activePricing}
                    onChange={(e) => onPricingChange(e.target.value as 'all' | 'free' | 'paid')}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                  >
                    <option value="all">Free &amp; Premium</option>
                    <option value="free">Free Only</option>
                    <option value="paid">Premium (Paid)</option>
                  </select>
                </label>

                {contributors.length > 0 && (
                  <label className="block space-y-1">
                    <span className="block text-[11.5px] font-bold text-slate-600">Educator / Source</span>
                    <select
                      value={activeContributor}
                      onChange={(e) => onContributorChange(e.target.value)}
                      className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                    >
                      <option value="all">All Educators</option>
                      {contributors.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.count})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {terms.length > 0 && (
                  <label className="block space-y-1">
                    <span className="block text-[11.5px] font-bold text-slate-600">Term</span>
                    <select
                      value={activeTerm}
                      onChange={(e) => onTermChange(e.target.value)}
                      className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                    >
                      <option value="all">All Terms</option>
                      {terms.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {academicYears.length > 0 && (
                  <label className="block space-y-1">
                    <span className="block text-[11.5px] font-bold text-slate-600">Academic Year</span>
                    <select
                      value={activeAcademicYear}
                      onChange={(e) => onAcademicYearChange(e.target.value)}
                      className="w-full h-10 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A]"
                    >
                      <option value="all">All Years</option>
                      {academicYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSavedOnly((prev) => !prev)}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      savedOnly
                        ? 'bg-[#102A72] text-white'
                        : 'bg-[#F1F4F9] text-[#0F172A] hover:bg-slate-200/80'
                    }`}
                  >
                    <Bookmark className={`h-3.5 w-3.5 ${savedOnly ? 'fill-current' : ''}`} aria-hidden="true" />
                    <span>Saved ({bookmarks.length})</span>
                  </button>
                  {isSignedInSchool && (
                    <Link
                      to={schoolLibraryTo}
                      className="h-9 px-3.5 rounded-xl bg-[#F1F4F9] hover:bg-slate-200/80 text-[#0B1E5B] text-xs font-bold inline-flex items-center whitespace-nowrap"
                    >
                      Open School Library
                    </Link>
                  )}
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="h-9 px-3 rounded-xl text-xs font-bold text-[#102A72] hover:bg-blue-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset filters</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Hero Banner (Hub) OR Audience/Category Landing Panel (SEO sub-routes) */}
        {isHubLanding ? (
          <section aria-label={MARKETPLACE_NAME} className="space-y-3">
            <div className="relative rounded-[24px] overflow-hidden bg-gradient-to-br from-[#0A1A4F] via-[#0D2263] to-[#132F85] text-white shadow-[0_18px_40px_-20px_rgba(11,30,91,0.45)]">
              <div className="grid grid-cols-1 md:grid-cols-[1.18fr_0.82fr] items-stretch">
                {/* Left content */}
                <div className="relative z-10 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <p className="text-[12px] sm:text-[13px] font-semibold text-blue-100/90 flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#F2A93B] shrink-0" aria-hidden="true" />
                      <span>{currentHero.kicker}</span>
                    </p>
                    <h1 className="text-[1.95rem] sm:text-[2.45rem] lg:text-[2.85rem] font-extrabold leading-[1.08] tracking-tight text-white [text-wrap:balance]">
                      {currentHero.headlineStart}{' '}
                      <span className="text-[#F2A93B]">{currentHero.headlineAccent}</span>
                    </h1>
                    <p className="text-[13px] sm:text-[14.5px] text-blue-100/90 leading-relaxed max-w-lg">
                      {currentHero.subtitle}
                    </p>

                    {/* Clean unboxed highlights row */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[12px] font-semibold text-white/90">
                      {currentHero.highlights.map((h) => {
                        const Icon = h.icon;
                        return (
                          <span key={h.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <Icon className="h-3.5 w-3.5 text-[#F2A93B] shrink-0" aria-hidden="true" />
                            <span>{h.label}</span>
                          </span>
                        );
                      })}
                      <span className="text-blue-200/80 whitespace-nowrap">+17 more</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleHeroPrimary}
                      className="h-[44px] px-5 sm:px-6 rounded-xl bg-[#FFF6E5] hover:bg-white text-[#0B1E5B] text-[13px] font-extrabold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{currentHero.primaryLabel}</span>
                    </button>
                    <Link
                      to={currentHero.secondaryTo}
                      className="h-[44px] px-5 sm:px-6 rounded-xl border border-white/35 bg-white/5 hover:bg-white/15 text-white text-[13px] font-bold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
                    >
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{currentHero.secondaryLabel}</span>
                    </Link>
                  </div>
                </div>

                {/* Right seamless royal-navy artwork */}
                <div className="relative min-h-[200px] sm:min-h-[230px] md:min-h-0 overflow-hidden bg-[#0D2263]">
                  {!heroImgFailed ? (
                    <img
                      src={heroGlobeNavy}
                      alt="Mwalimu Hub globe, graduation cap, textbooks and laptop"
                      loading="eager"
                      fetchPriority="high"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover object-center md:object-[center_45%] block"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#0D2263] to-[#173A8F]">
                      <GraduationCap className="h-24 w-24 text-[#F2A93B]/60" aria-hidden="true" />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D2263]/65 via-transparent to-transparent md:bg-gradient-to-r md:from-[#0D2263] md:via-[#0D2263]/20 md:to-transparent"
                  />
                </div>
              </div>
            </div>

            {/* Subtle manual-only 3-dot hero switcher (no autoplay) */}
            <div className="flex items-center justify-center gap-2">
              {HERO_SLIDES.map((s, idx) => {
                const active = idx === heroIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Show ${s.headlineStart} ${s.headlineAccent}`}
                    aria-current={active ? 'true' : undefined}
                    className="h-6 px-1 inline-flex items-center justify-center bg-transparent border-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#102A72] rounded-full"
                  >
                    <span
                      className={`block h-[6px] rounded-full transition-[width,background-color] duration-200 ${
                        active ? 'w-6 bg-[#102A72]' : 'w-[6px] bg-slate-300 hover:bg-slate-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          landingPanel
        )}

        {/* Popular Subjects / Resources Grid (matches reference 4x2 tile layout) */}
        <section aria-label="Popular subjects and resource types" className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[18px] sm:text-[20px] font-extrabold text-[#0F172A] tracking-tight">
              Popular Subjects
            </h2>
            <button
              type="button"
              onClick={() => setAllCategoriesOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[13px] font-bold text-[#102A72] hover:underline whitespace-nowrap shrink-0 cursor-pointer bg-transparent border-0"
            >
              <span>{allCategoriesOpen ? 'Show less' : 'See all'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {POPULAR_TILES.map((tile) => {
              const Icon = tile.icon;
              const isMore = tile.id === 'more';
              const isActive = isMore ? allCategoriesOpen : activeCategory === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => {
                    if (tile.id === 'more') {
                      setAllCategoriesOpen((prev) => !prev);
                      return;
                    }
                    onSelectCategory(tile.id, tile.path);
                  }}
                  className={`group rounded-2xl px-3 py-5 sm:py-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer transition-[background-color,box-shadow,transform] duration-200 focus-visible:outline-2 focus-visible:outline-[#102A72] focus-visible:outline-offset-2 ${
                    isActive
                      ? 'bg-white ring-2 ring-[#102A72] shadow-[0_8px_22px_-12px_rgba(16,42,114,0.28)]'
                      : 'bg-[#F1F4F9] hover:bg-white hover:shadow-[0_10px_24px_-14px_rgba(11,30,91,0.22)] hover:-translate-y-0.5'
                  }`}
                >
                  <Icon
                    className={`h-7 w-7 sm:h-8 sm:w-8 transition-colors ${
                      isActive ? 'text-[#102A72]' : 'text-[#0B1E5B] group-hover:text-[#102A72]'
                    }`}
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="text-[12.5px] sm:text-[13.5px] font-bold text-[#0F172A] leading-snug">
                    {tile.label}
                  </span>
                  {!isMore && (categoryCounts[tile.id] ?? 0) > 0 && (
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums -mt-1.5">
                      {categoryCounts[tile.id]} {categoryCounts[tile.id] === 1 ? 'item' : 'items'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Expandable Full Marketplace Category Directory */}
          {allCategoriesOpen && (
            <div className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-5 shadow-xs">
              <div className="space-y-2">
                <Link
                  to="/library/teaching-resources"
                  className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#102A72] hover:underline"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Teaching Resources</span>
                  <span className="text-xs font-semibold text-slate-400 tabular-nums">
                    ({audienceCounts.teaching})
                  </span>
                </Link>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                  {teachingCats.map((cat) => (
                    <Link
                      key={cat.slug}
                      to={cat.path}
                      className={`py-1.5 text-[12.5px] font-semibold flex items-center justify-between gap-2 border-b border-slate-100 hover:text-[#102A72] transition-colors ${
                        activeCategory === cat.id ? 'text-[#102A72] font-bold' : 'text-slate-700'
                      }`}
                    >
                      <span className="truncate">{cat.label}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {categoryCounts[cat.id] ?? 0}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Link
                  to="/library/learning-resources"
                  className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#0F766E] hover:underline"
                >
                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  <span>Learning Resources</span>
                  <span className="text-xs font-semibold text-slate-400 tabular-nums">
                    ({audienceCounts.learning})
                  </span>
                </Link>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                  {learningCats.map((cat) => (
                    <Link
                      key={cat.slug}
                      to={cat.path}
                      className={`py-1.5 text-[12.5px] font-semibold flex items-center justify-between gap-2 border-b border-slate-100 hover:text-[#0F766E] transition-colors ${
                        activeCategory === cat.id ? 'text-[#0F766E] font-bold' : 'text-slate-700'
                      }`}
                    >
                      <span className="truncate">{cat.label}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {categoryCounts[cat.id] ?? 0}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Recommended / Matching Resources Grid */}
        <section id="library-catalog" aria-label={catalogHeading} className="space-y-4 scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h2 className="text-[18px] sm:text-[20px] font-extrabold text-[#0F172A] tracking-tight truncate">
                {catalogHeading}
              </h2>
              {!loading && (
                <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                  {displayedItems.length} {displayedItems.length === 1 ? 'item' : 'items'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="text-xs font-bold text-slate-600 hover:text-[#102A72] cursor-pointer bg-transparent border-0"
                >
                  Clear filters
                </button>
              )}
              <button
                type="button"
                onClick={() => setSavedOnly((prev) => !prev)}
                className={`inline-flex items-center gap-1 text-xs font-bold cursor-pointer bg-transparent border-0 transition-colors whitespace-nowrap ${
                  savedOnly ? 'text-[#102A72]' : 'text-slate-600 hover:text-[#102A72]'
                }`}
              >
                <Bookmark className={`h-3.5 w-3.5 ${savedOnly ? 'fill-current' : ''}`} aria-hidden="true" />
                <span>Saved ({bookmarks.length})</span>
              </button>
              {isHubLanding && !hasActiveFilters && displayedItems.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllItems((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[13px] font-bold text-[#102A72] hover:underline cursor-pointer bg-transparent border-0 whitespace-nowrap"
                >
                  <span>{showAllItems ? 'Show less' : 'View all'}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {error ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-semibold text-rose-800">
              {error}
            </div>
          ) : loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-white border border-slate-200/70 overflow-hidden animate-pulse"
                >
                  <div className="aspect-[16/10] bg-slate-200/70" />
                  <div className="p-3.5 space-y-2.5">
                    <div className="h-4 w-4/5 rounded bg-slate-200/80" />
                    <div className="h-3 w-1/2 rounded bg-slate-100" />
                    <div className="flex items-center justify-between pt-2">
                      <div className="h-4 w-12 rounded bg-slate-200/70" />
                      <div className="h-8 w-16 rounded-xl bg-blue-100/80" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200/80 px-6 py-12 text-center space-y-2.5">
              <BookOpen className="h-9 w-9 mx-auto text-[#102A72]/55" aria-hidden="true" />
              <h3 className="text-[15px] font-extrabold text-[#0F172A]">
                {savedOnly ? 'No saved resources yet' : 'No published resources match yet'}
              </h3>
              <p className="text-xs sm:text-[13px] text-slate-500 max-w-md mx-auto leading-relaxed">
                {savedOnly
                  ? 'Tap the bookmark icon on any resource card to keep it handy for quick revision or lesson planning.'
                  : 'Only verified Mwalimu Hub educators publish here. Try clearing your filters or pick another category above.'}
              </p>
              {hasActiveFilters && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="h-9 px-4 rounded-xl bg-[#102A72] text-white text-xs font-bold cursor-pointer"
                  >
                    Show all resources
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleItems.map((item, idx) => {
                const isFree = item.accessModel === 'free' || item.priceKes <= 0;
                const isOwned = verifiedResourceIds.has(item.id);
                const isSaved = bookmarks.includes(item.id);
                const isVerified = item.verificationStatus === 'verified';
                const hasKicd = Boolean(item.kicdApproved && item.kicdApprovalRef?.trim());
                const adType =
                  item.adType && item.adType !== 'none'
                    ? item.adType
                    : item.isSponsored
                      ? 'sponsored'
                      : 'none';
                const realThumb = safeImageSrc(item.thumbnailUrl);
                const coverSrc = realThumb || fallbackCoverForCategory(item.category);
                const imgFailed = Boolean(failedImages[item.id]);
                const sourceName =
                  item.sellerName || item.authorOrPublisher || 'Mwalimu Hub';

                return (
                  <article
                    key={item.id}
                    onClick={() => onOpenItem(item)}
                    className="group cursor-pointer rounded-2xl bg-white border border-slate-200/80 hover:border-[#102A72]/35 hover:shadow-[0_14px_30px_-16px_rgba(11,30,91,0.22)] overflow-hidden flex flex-col transition-[border-color,box-shadow,transform] duration-200"
                  >
                    {/* Cover Image */}
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                      {!imgFailed ? (
                        <img
                          src={coverSrc}
                          alt={item.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({
                              ...prev,
                              [item.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300 ease-out"
                        />
                      ) : (
                        <div
                          className={`h-full w-full bg-gradient-to-br ${
                            FALLBACK_GRADIENTS[idx % FALLBACK_GRADIENTS.length]
                          } flex flex-col items-center justify-center p-4 text-white`}
                        >
                          <BookOpen className="h-9 w-9 text-[#F2A93B] mb-1.5" aria-hidden="true" />
                          <span className="text-[11px] font-bold text-white/90 text-center line-clamp-1">
                            {categoryLabelMap.get(item.category) || 'Resource'}
                          </span>
                        </div>
                      )}

                      {/* Top-left attribution tag */}
                      <span className="absolute top-2.5 left-2.5 max-w-[70%] truncate rounded-lg bg-white/92 backdrop-blur-xs px-2 py-1 text-[10.5px] font-bold text-[#0F172A] shadow-xs">
                        {sourceName}
                      </span>

                      {/* Top-right bookmark button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBookmark(item.id);
                        }}
                        aria-label={isSaved ? 'Remove bookmark' : 'Save resource'}
                        aria-pressed={isSaved}
                        className={`absolute top-2.5 right-2.5 h-8 w-8 rounded-lg inline-flex items-center justify-center backdrop-blur-xs cursor-pointer transition-colors ${
                          isSaved
                            ? 'bg-[#102A72] text-white'
                            : 'bg-white/90 text-[#0B1E5B] hover:bg-white'
                        }`}
                      >
                        <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                      </button>
                    </div>

                    {/* Card Details */}
                    <div className="p-3.5 flex-1 flex flex-col gap-1.5">
                      <h3 className="text-[14px] font-bold text-[#0F172A] leading-snug line-clamp-2 group-hover:text-[#102A72] transition-colors">
                        {item.title}
                      </h3>

                      {/* Clean unboxed metadata */}
                      <p className="text-[11.5px] font-medium text-slate-500 truncate">
                        {item.gradeLevel}
                        <span aria-hidden="true"> · </span>
                        {item.learningArea}
                      </p>

                      {/* Quiet secondary format + trust indicator (zero pill clutter) */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-slate-500 pt-0.5">
                        <span className="tabular-nums">{item.format || 'View only'}</span>
                        {isVerified && (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Verified</span>
                          </span>
                        )}
                        {hasKicd && (
                          <span className="inline-flex items-center gap-1 text-[#102A72]">
                            <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>KICD</span>
                          </span>
                        )}
                        {adType !== 'none' && (
                          <span className="inline-flex items-center gap-1 text-amber-800">
                            <Megaphone className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{adType === 'advertisement' ? 'Ad' : 'Sponsored'}</span>
                          </span>
                        )}
                      </div>

                      {/* Price & Primary View CTA */}
                      <div className="mt-auto pt-3 flex items-center justify-between gap-2 border-t border-slate-100">
                        <span
                          className={`text-[14px] font-extrabold tabular-nums ${
                            isFree || isOwned ? 'text-[#0F766E]' : 'text-[#0F172A]'
                          }`}
                        >
                          {isFree
                            ? 'Free'
                            : isOwned
                              ? 'Unlocked'
                              : `KSh ${item.priceKes.toLocaleString('en-KE')}`}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenItem(item, !isFree && !isOwned);
                          }}
                          className={`h-[34px] px-3.5 rounded-xl text-white text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                            isOwned || isFree
                              ? 'bg-[#0F766E] hover:bg-[#0D9488]'
                              : 'bg-[#102A72] hover:bg-[#0B1E5B]'
                          }`}
                        >
                          {isOwned ? 'Open' : isFree ? 'Read Free' : 'Pay & Unlock'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Quiet footer slot (preserves all SEO links & attribution) */}
        {footerSlot}
      </main>
    </div>
  );
}
