import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Lock,
  Menu,
  MessageSquare,
  Pin,
  Search,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';

export interface LibraryNavTab {
  id: string;
  label: string;
  icon: typeof BookOpen;
}

export interface LibraryGroupItem {
  id: string;
  label: string;
  count: number;
  icon: typeof BookOpen;
  accentBg: string;
  accentText: string;
}

export interface LibraryContributorItem {
  id: string;
  name: string;
  subtitle: string;
  active?: boolean;
  avatarUrl?: string;
}

export interface LibraryHighlightItem {
  id: string;
  label: string;
  initials: string;
  ringClass: string;
  bgClass: string;
  textClass: string;
}

export interface LibraryCardModel {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  /** Stacked turquoise tile text (matches MAY / 08 block in reference) */
  badgeTop: string;
  badgeBottom: string;
  /** Optional real cover image URL; falls back to curated studio backdrop */
  coverUrl?: string;
  coverTone: 'cyan' | 'sky' | 'cobalt' | 'teal' | 'indigo' | 'coral';
  formatLabel: string;
  authorName: string;
  authorRole: string;
  primaryCtaLabel: string;
  viewsCount?: number;
  downloadsCount?: number;
  metaRight?: string;
  metaRightIcon?: 'download' | 'view' | 'lock' | 'book';
  pinnedNote?: string;
  accessLabel?: string;
  isFeatured?: boolean;
  badgeSlot?: ReactNode;
  hideOpenIcon?: boolean;
}

interface LocalStudyNote {
  id: string;
  author: string;
  text: string;
  time: string;
}

const COVER_TONES: Record<LibraryCardModel['coverTone'], string> = {
  cyan: 'from-[#5bc8da] via-[#76d4e3] to-[#4ab8cf]',
  sky: 'from-[#60b9f0] via-[#7cc9f5] to-[#3f9de0]',
  cobalt: 'from-[#3b69d9] via-[#5380e6] to-[#274fb8]',
  teal: 'from-[#2db5a8] via-[#4cc9bd] to-[#1f988c]',
  indigo: 'from-[#5a6be0] via-[#7584ea] to-[#4353c4]',
  coral: 'from-[#f48b7b] via-[#f7a294] to-[#e46c5a]',
};

const AVATAR_BG = [
  'bg-[#1e40af] text-white',
  'bg-[#0891b2] text-white',
  'bg-[#0284c7] text-white',
  'bg-[#0d9488] text-white',
  'bg-[#4f46e5] text-white',
  'bg-[#e11d48] text-white',
];

function initialsOf(name: string): string {
  const parts = String(name || 'M')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'MH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_BG[h % AVATAR_BG.length];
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

function loadNotes(resourceId: string): LocalStudyNote[] {
  try {
    const raw = window.localStorage.getItem(`mh_lib_notes_v1_${resourceId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LocalStudyNote[]) : [];
  } catch {
    return [];
  }
}

function saveNotes(resourceId: string, notes: LocalStudyNote[]) {
  try {
    window.localStorage.setItem(`mh_lib_notes_v1_${resourceId}`, JSON.stringify(notes.slice(-40)));
  } catch {
    // Ignore storage quota errors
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

interface LibraryHubLayoutProps {
  /** Standalone /library uses full-viewport sky frame; in-app routes fit cleanly in AppShell */
  standalone?: boolean;
  brandTitle: string;
  brandSubtitle: string;
  brandHomeTo?: string;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  navTabs: LibraryNavTab[];
  activeNavTab: string;
  onNavTabChange: (id: string) => void;
  groupsTitle?: string;
  groups: LibraryGroupItem[];
  activeGroupId: string;
  onGroupChange: (id: string) => void;
  contributorsTitle?: string;
  contributors: LibraryContributorItem[];
  activeContributorId?: string;
  onContributorChange?: (id: string) => void;
  highlights: LibraryHighlightItem[];
  activeHighlightId: string;
  onHighlightChange: (id: string) => void;
  items: LibraryCardModel[];
  selectedId: string | null;
  onSelectItem: (item: LibraryCardModel) => void;
  onOpenItem: (item: LibraryCardModel) => void;
  loading?: boolean;
  error?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  headerRight?: ReactNode;
  subHeaderSlot?: ReactNode;
  cardActionsExtra?: (item: LibraryCardModel) => ReactNode;
  rightPanelExtra?: (item: LibraryCardModel) => ReactNode;
  currentUserName?: string;
  currentUserRole?: string;
  bookmarksStorageKey?: string;
  /** Optional custom banner above feed cards */
  topBanner?: ReactNode;
  /** Hide default card feed when viewing e.g. My Revision Library */
  customCenterContent?: ReactNode;
  /** Controlled bookmark filter mode */
  filterBookmarkedOnly?: boolean;
  /** Clear Exit/Back button destination so users can always leave the library */
  exitTo?: string;
  exitLabel?: string;
  onExit?: () => void;
  /** Override share button label/action or hide download indicators */
  hideShareCount?: boolean;
}

export function LibraryHubLayout({
  standalone = false,
  brandTitle,
  brandSubtitle,
  brandHomeTo = '/library',
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search library…',
  navTabs,
  activeNavTab,
  onNavTabChange,
  groupsTitle = 'Collections',
  groups,
  activeGroupId,
  onGroupChange,
  contributorsTitle = 'Contributors',
  contributors,
  activeContributorId = 'all',
  onContributorChange,
  highlights,
  activeHighlightId,
  onHighlightChange,
  items,
  selectedId,
  onSelectItem,
  onOpenItem,
  loading = false,
  error = '',
  emptyTitle = 'No resources found',
  emptyDescription = 'Try clearing your search or selecting a different collection.',
  headerRight,
  subHeaderSlot,
  cardActionsExtra,
  rightPanelExtra,
  currentUserName = 'Reader',
  currentUserRole = 'Kenya CBC',
  bookmarksStorageKey = 'mh_library_bookmarks_v1',
  topBanner,
  customCenterContent,
  filterBookmarkedOnly = false,
  exitTo,
  exitLabel = 'Exit Library',
  onExit,
}: LibraryHubLayoutProps) {
  const navigate = useNavigate();
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);

  const handleExit = () => {
    if (onExit) {
      onExit();
      return;
    }
    if (exitTo) {
      navigate(exitTo);
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };
  const [bookmarks, setBookmarks] = useState<string[]>(() => loadBookmarks(bookmarksStorageKey));
  const [notesByRes, setNotesByRes] = useState<Record<string, LocalStudyNote[]>>({});
  const [noteInput, setNoteInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const displayedItems = useMemo(() => {
    if (!filterBookmarkedOnly) return items;
    const set = new Set(bookmarks);
    return items.filter((item) => set.has(item.id));
  }, [items, filterBookmarkedOnly, bookmarks]);

  const activeItem = useMemo(() => {
    if (selectedId) {
      const hit = items.find((i) => i.id === selectedId);
      if (hit) return hit;
    }
    return displayedItems[0] ?? items[0] ?? null;
  }, [items, displayedItems, selectedId]);

  useEffect(() => {
    if (!activeItem) return;
    setNotesByRes((prev) => {
      if (prev[activeItem.id]) return prev;
      return { ...prev, [activeItem.id]: loadNotes(activeItem.id) };
    });
  }, [activeItem?.id]);

  const toggleBookmark = (id: string) => {
    setBookmarks((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        window.localStorage.setItem(bookmarksStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleShare = (item: LibraryCardModel) => {
    try {
      const url = window.location.href;
      if (navigator.clipboard) void navigator.clipboard.writeText(url);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1800);
    } catch {
      // ignore
    }
  };

  const handlePostNote = (e: FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    const clean = noteInput.trim();
    if (!clean) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const newNote: LocalStudyNote = {
      id: `${Date.now()}`,
      author: currentUserName,
      text: clean.slice(0, 300),
      time: `${hh}:${mm}`,
    };
    const next = [...(notesByRes[activeItem.id] ?? []), newNote];
    setNotesByRes((prev) => ({ ...prev, [activeItem.id]: next }));
    saveNotes(activeItem.id, next);
    setNoteInput('');
  };

  const activeNotes = activeItem ? notesByRes[activeItem.id] ?? [] : [];

  const leftSidebarBody = (
    <div className="flex flex-col h-full p-4 gap-5 overflow-y-auto">
      {/* Brand mark + Search */}
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <Link to={brandHomeTo} className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-full border-2 border-[#1e293b] bg-white inline-flex items-center justify-center shrink-0">
              <BookOpen className="h-4 w-4 text-[#1e40af]" aria-hidden="true" />
            </span>
            <div className="min-w-0 leading-tight">
              <span className="block text-sm font-extrabold text-[#0f172a] truncate">{brandTitle}</span>
              <span className="block text-[10.5px] font-semibold text-slate-400 truncate">{brandSubtitle}</span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setLeftDrawerOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden h-8 w-8 rounded-full inline-flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Explicit Exit button inside sidebar */}
        <button
          type="button"
          onClick={() => {
            setLeftDrawerOpen(false);
            handleExit();
          }}
          className="w-full min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200/90 text-slate-800 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <ArrowLeft className="h-4 w-4 text-[#1e40af] shrink-0" aria-hidden="true" />
          <span>{exitLabel}</span>
        </button>

        <div className="relative">
          <Search
            className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-10 !pl-9 !pr-8 !rounded-xl !border-0 !bg-[#f1f5f9] text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:!bg-white focus:!ring-2 focus:!ring-[#22d3ee]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Collections / Your Groups */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1.5">
          {groupsTitle}
        </p>
        <div className="space-y-0.5">
          {groups.map((g) => {
            const Icon = g.icon;
            const active = activeGroupId === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  onGroupChange(g.id);
                  setLeftDrawerOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2 py-2 rounded-xl text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#eff6ff] text-[#1e40af] font-bold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-7 w-7 rounded-lg inline-flex items-center justify-center shrink-0 ${g.accentBg} ${g.accentText}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="truncate">{g.label}</span>
                </span>
                <span className="text-[10.5px] font-bold text-slate-400 tabular-nums shrink-0">
                  {g.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Contributors / Educators */}
      {contributors.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {contributorsTitle}
            </p>
            {activeContributorId !== 'all' && onContributorChange && (
              <button
                type="button"
                onClick={() => onContributorChange('all')}
                className="text-[10.5px] font-bold text-[#0891b2] hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {contributors.slice(0, 9).map((c) => {
              const active = activeContributorId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onContributorChange?.(active ? 'all' : c.id);
                    setLeftDrawerOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl text-left transition-colors ${
                    active ? 'bg-[#eff6ff]' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {c.avatarUrl ? (
                      <img
                        src={safeImageSrc(c.avatarUrl) ?? undefined}
                        alt={c.name}
                        className="h-8 w-8 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span
                        className={`h-8 w-8 rounded-full inline-flex items-center justify-center text-[11px] font-extrabold shrink-0 ${avatarColor(
                          c.name
                        )}`}
                      >
                        {initialsOf(c.name)}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-slate-700 truncate">{c.name}</span>
                  </span>
                  {c.active ? (
                    <span
                      className="h-2 w-2 rounded-full bg-[#22d3ee] shrink-0"
                      aria-label="Published resource"
                    />
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-400 shrink-0 tabular-nums">
                      {c.subtitle}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const rightPreviewBody = activeItem ? (
    <div className="flex flex-col h-full">
      {/* Top User Strip */}
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
        {headerRight ? (
          headerRight
        ) : (
          <div className="flex items-center gap-2.5 min-w-0 ml-auto">
            <div className="text-right min-w-0 leading-tight">
              <span className="block text-xs font-bold text-[#0f172a] truncate">{currentUserName}</span>
              <span className="block text-[10px] font-semibold text-slate-400 truncate">{currentUserRole}</span>
            </div>
            <span
              className={`h-9 w-9 rounded-full inline-flex items-center justify-center text-xs font-extrabold shrink-0 ${avatarColor(
                currentUserName
              )}`}
            >
              {initialsOf(currentUserName)}
            </span>
          </div>
        )}
      </div>

      {/* Live / Selected Preview Card */}
      <div className="relative h-52 w-full overflow-hidden shrink-0">
        {safeImageSrc(activeItem.coverUrl) ? (
          <img
            src={safeImageSrc(activeItem.coverUrl)!}
            alt={activeItem.title}
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div
            className={`h-full w-full bg-gradient-to-br ${COVER_TONES[activeItem.coverTone]} flex flex-col items-center justify-center p-5 text-white relative overflow-hidden`}
          >
            <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/15" />
            <div className="absolute -left-6 -bottom-10 h-28 w-28 rounded-full bg-white/10" />
            <BookOpen className="h-12 w-12 mb-2 drop-shadow-sm" aria-hidden="true" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-white/95">
              {activeItem.formatLabel}
            </span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />
        <div className="absolute top-3 left-3 flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-extrabold uppercase tracking-wide">
            {activeItem.isFeatured ? 'Featured' : activeItem.badgeTop}
          </span>
          {activeItem.viewsCount !== undefined && (
            <span className="px-2 py-0.5 rounded-md bg-slate-900/55 text-white text-[10px] font-bold inline-flex items-center gap-1 backdrop-blur-xs">
              <Eye className="h-3 w-3" aria-hidden="true" />
              {activeItem.viewsCount}
            </span>
          )}
        </div>
        <div className="absolute bottom-3 left-3 right-3 text-white">
          <p className="text-[11px] font-semibold text-white/85 truncate">{activeItem.subtitle}</p>
          <p className="text-sm font-extrabold leading-snug line-clamp-2">{activeItem.title}</p>
        </div>
      </div>

      {/* Attached Deep Cobalt Action Bar (matches "Live Chat" blue bar in upload) */}
      <div className="bg-[#1e40af] text-white px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 leading-tight">
          <span className="block text-xs font-extrabold truncate">
            {activeItem.accessLabel || 'Study Notes & Access'}
          </span>
          <span className="block text-[10.5px] text-blue-100 inline-flex items-center gap-1">
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            {activeNotes.length} note{activeNotes.length === 1 ? '' : 's'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onOpenItem(activeItem)}
          className="px-3 py-1.5 rounded-lg bg-white text-[#1e40af] text-[11px] font-extrabold hover:bg-blue-50 transition-colors shrink-0 inline-flex items-center gap-1"
        >
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
          Open
        </button>
      </div>

      {/* Pinned Takeaway / Description */}
      <div className="px-3.5 pt-3 shrink-0">
        <div className="rounded-xl bg-[#f4f7fb] p-3 flex items-start gap-2.5">
          <span className="h-6 w-6 rounded-full bg-[#1e40af]/10 text-[#1e40af] inline-flex items-center justify-center shrink-0 mt-0.5">
            <Pin className="h-3 w-3" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Pinned Summary
            </span>
            <p className="text-[11.5px] font-semibold text-slate-700 leading-snug line-clamp-3">
              {activeItem.pinnedNote || activeItem.description || 'Select Open above to read the full resource.'}
            </p>
          </div>
        </div>
      </div>

      {rightPanelExtra && (
        <div className="px-3.5 pt-2.5 shrink-0">{rightPanelExtra(activeItem)}</div>
      )}

      {/* Study Notes / Q&A Stream */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 min-h-[120px]">
        {activeNotes.length === 0 ? (
          <p className="text-[11.5px] font-medium text-slate-400 text-center py-6 px-2">
            Add your own study note, key formula, or question for this resource below.
          </p>
        ) : (
          activeNotes.map((n) => (
            <div key={n.id} className="flex items-start gap-2.5">
              <span
                className={`h-7 w-7 rounded-full inline-flex items-center justify-center text-[10px] font-extrabold shrink-0 ${avatarColor(
                  n.author
                )}`}
              >
                {initialsOf(n.author)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-bold text-[#0f172a] truncate">{n.author}</span>
                  <span className="text-[10px] font-medium text-slate-400 tabular-nums shrink-0">{n.time}</span>
                </div>
                <p className="text-[11.5px] text-slate-600 leading-snug break-words">{n.text}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Signature Bright Cyan Input Bar */}
      <form
        onSubmit={handlePostNote}
        className="bg-[#06b6d4] px-3 py-2.5 flex items-center gap-2 shrink-0"
      >
        <input
          value={noteInput}
          onChange={(e) => setNoteInput(e.target.value)}
          placeholder="Add your study note…"
          aria-label="Add your study note"
          className="flex-1 min-w-0 h-9 !border-0 !bg-transparent text-xs font-semibold text-white placeholder:text-cyan-50 focus:!ring-0"
        />
        <button
          type="submit"
          aria-label="Save note"
          className="h-8 w-8 rounded-lg bg-white/20 hover:bg-white/30 text-white inline-flex items-center justify-center shrink-0 transition-colors"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    </div>
  ) : (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-end gap-2">
        {headerRight}
      </div>
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2">
        <BookOpen className="h-9 w-9 text-[#22d3ee]" aria-hidden="true" />
        <p className="text-xs font-bold text-slate-700">Preview &amp; Study Notes</p>
        <p className="text-[11px] font-medium text-slate-400">
          Select any resource card to preview its details and jot down notes.
        </p>
      </div>
    </div>
  );

  return (
    <div
      className={
        standalone
          ? 'min-h-screen bg-gradient-to-br from-[#c9e4ff] via-[#e2f0ff] to-[#eef6ff] p-1.5 sm:p-3 lg:p-4'
          : 'w-full min-w-0'
      }
    >
      <div
        className={`mx-auto w-full bg-white text-slate-900 flex flex-col lg:flex-row overflow-hidden ${
          standalone
            ? 'max-w-[1600px] min-h-[calc(100vh-1.5rem)] sm:min-h-[calc(100vh-2rem)] rounded-[20px] sm:rounded-[24px] shadow-[0_18px_48px_rgba(30,64,175,0.10)] border border-white/80'
            : 'rounded-[20px] shadow-[0_10px_32px_rgba(30,64,175,0.07)] border border-slate-200/80 min-h-[70vh]'
        }`}
      >
        {/* LEFT SIDEBAR — Desktop */}
        <aside className="hidden lg:flex lg:flex-col lg:w-[248px] shrink-0 border-r border-slate-100 bg-white">
          {leftSidebarBody}
        </aside>

        {/* LEFT SIDEBAR — Mobile Drawer */}
        {leftDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
              onClick={() => setLeftDrawerOpen(false)}
            />
            <div className="relative z-10 w-[280px] max-w-[85vw] bg-white h-full shadow-2xl">
              {leftSidebarBody}
            </div>
          </div>
        )}

        {/* CENTER MAIN FEED */}
        <main className="flex-1 min-w-0 flex flex-col bg-[#f8fbff]/75">
          {/* Top Navigation Bar with explicit Exit button + labeled navigation tabs */}
          <div className="px-3 sm:px-6 pt-3 sm:pt-4 pb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExit}
                className="h-10 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 shadow-xs text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
              >
                <ArrowLeft className="h-4 w-4 text-[#1e40af] shrink-0" aria-hidden="true" />
                <span>{exitLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftDrawerOpen(true)}
                aria-label="Open collections menu"
                className="lg:hidden h-10 px-2.5 rounded-xl bg-white border border-slate-200 shadow-xs inline-flex items-center gap-1 text-xs font-bold text-slate-700 shrink-0"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Menu</span>
              </button>
            </div>

            <nav
              aria-label="Library sections"
              className="order-3 sm:order-2 w-full sm:w-auto sm:flex-1 flex items-center justify-center min-w-0"
            >
              <div className="inline-flex items-center gap-1 sm:gap-1.5 bg-white rounded-2xl px-2 py-1.5 border border-slate-100 shadow-[0_4px_16px_rgba(30,64,175,0.06)] max-w-full overflow-x-auto no-scrollbar">
                {navTabs.map((t) => {
                  const Icon = t.icon;
                  const active = activeNavTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={t.label}
                      aria-pressed={active}
                      onClick={() => onNavTabChange(t.id)}
                      className={`min-h-[42px] px-2.5 sm:px-3.5 py-1.5 rounded-xl inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[10.5px] sm:text-xs font-bold transition-all shrink-0 whitespace-nowrap ${
                        active
                          ? 'bg-[#1e40af] text-white shadow-sm'
                          : 'text-slate-600 hover:text-[#1e40af] hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Mobile right preview trigger */}
            <div className="order-2 sm:order-3 flex items-center gap-1.5 shrink-0">
              {activeItem && (
                <button
                  type="button"
                  onClick={() => setMobilePreviewOpen(true)}
                  aria-label="Open selected resource preview"
                  className="xl:hidden h-10 px-3 rounded-xl bg-[#1e40af] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Preview</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile Search Bar */}
          <div className="px-4 pb-2 lg:hidden">
            <div className="relative">
              <Search
                className="pointer-events-none h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-10 !pl-9 !pr-8 !rounded-xl !border-0 !bg-white shadow-sm text-xs font-medium"
              />
            </div>
          </div>

          {/* Circular Highlight Strip (matches story avatars row in reference) */}
          {highlights.length > 0 && (
            <div className="px-4 sm:px-6 py-3 flex items-center gap-3.5 overflow-x-auto no-scrollbar border-b border-slate-100/80">
              {highlights.map((h) => {
                const active = activeHighlightId === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onHighlightChange(active && h.id !== 'all' ? 'all' : h.id)}
                    className="flex flex-col items-center gap-1.5 shrink-0 group"
                  >
                    <span
                      className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full p-[2.5px] transition-transform ${
                        active ? 'scale-105 bg-[#1e40af]' : h.ringClass
                      }`}
                    >
                      <span
                        className={`h-full w-full rounded-full border-2 border-white inline-flex items-center justify-center text-xs font-black ${h.bgClass} ${h.textClass}`}
                      >
                        {h.initials}
                      </span>
                    </span>
                    <span
                      className={`text-[10.5px] font-bold max-w-[64px] truncate ${
                        active ? 'text-[#1e40af]' : 'text-slate-500 group-hover:text-slate-800'
                      }`}
                    >
                      {h.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {subHeaderSlot && <div className="px-4 sm:px-6 pt-3">{subHeaderSlot}</div>}
          {topBanner && <div className="px-4 sm:px-6 pt-3">{topBanner}</div>}

          {/* Feed Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
            {customCenterContent ? (
              customCenterContent
            ) : error ? (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-semibold text-rose-700">
                {error}
              </div>
            ) : loading ? (
              <div className="space-y-4">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-44 rounded-[20px] bg-white shadow-sm animate-pulse flex overflow-hidden"
                  >
                    <div className="hidden sm:block w-52 bg-sky-100/70" />
                    <div className="flex-1 p-5 space-y-3">
                      <div className="h-5 w-2/3 bg-slate-100 rounded" />
                      <div className="h-3 w-1/3 bg-slate-100 rounded" />
                      <div className="h-3 w-full bg-slate-100 rounded" />
                      <div className="h-8 w-32 bg-blue-100/60 rounded-xl mt-4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : displayedItems.length === 0 ? (
              <div className="rounded-[22px] bg-white p-10 text-center space-y-2 shadow-[0_4px_20px_rgba(15,23,42,0.04)]">
                <BookOpen className="h-9 w-9 mx-auto text-[#22d3ee]" aria-hidden="true" />
                <h2 className="text-sm font-extrabold text-[#0f172a]">{emptyTitle}</h2>
                <p className="text-xs font-medium text-slate-500 max-w-md mx-auto">
                  {filterBookmarkedOnly
                    ? 'Bookmark any resource card using the heart icon to save it here for quick revision.'
                    : emptyDescription}
                </p>
              </div>
            ) : (
              displayedItems.map((item) => {
                const isSelected = activeItem?.id === item.id;
                const isSaved = bookmarks.includes(item.id);
                const coverSrc = safeImageSrc(item.coverUrl);
                return (
                  <article
                    key={item.id}
                    onClick={() => onSelectItem(item)}
                    className={`cursor-pointer rounded-[20px] bg-white overflow-hidden transition-all flex flex-col sm:flex-row shadow-[0_6px_24px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_28px_rgba(30,64,175,0.10)] ${
                      isSelected ? 'ring-2 ring-[#1e40af]/30' : ''
                    }`}
                  >
                    {/* Left Visual Cover */}
                    <div className="relative w-full sm:w-[215px] h-40 sm:h-auto shrink-0 overflow-hidden">
                      {coverSrc ? (
                        <img
                          src={coverSrc}
                          alt={item.title}
                          className="h-full w-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div
                          className={`h-full w-full bg-gradient-to-br ${COVER_TONES[item.coverTone]} flex flex-col items-center justify-center p-4 text-white relative`}
                        >
                          <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/15" />
                          <div className="absolute -left-5 -bottom-6 h-20 w-20 rounded-full bg-white/10" />
                          <div className="h-14 w-14 rounded-2xl bg-white/20 backdrop-blur-xs inline-flex items-center justify-center mb-2">
                            <BookOpen className="h-7 w-7 text-white" aria-hidden="true" />
                          </div>
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-white/95">
                            {item.formatLabel}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Right Card Content */}
                    <div className="flex-1 min-w-0 p-4 sm:p-5 flex flex-col justify-between gap-3">
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-3">
                          {/* Signature Turquoise Stacked Badge (matches MAY 08 tile) */}
                          <div className="h-13 w-13 rounded-xl bg-[#22d3ee] text-white flex flex-col items-center justify-center shrink-0 leading-none shadow-xs">
                            <span className="text-[9.5px] font-extrabold uppercase tracking-wider opacity-95">
                              {item.badgeTop}
                            </span>
                            <span className="text-base font-black mt-0.5 tabular-nums">
                              {item.badgeBottom}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-[15px] font-extrabold text-[#0f172a] leading-snug line-clamp-2">
                              {item.title}
                            </h3>
                            <p className="text-[11.5px] font-medium text-slate-400 mt-0.5 truncate">
                              {item.subtitle}
                            </p>
                          </div>
                          {item.badgeSlot}
                        </div>

                        <p className="text-[12.5px] text-slate-500 leading-relaxed line-clamp-2">
                          {item.description}
                        </p>

                        {/* Author Attribution */}
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-7 w-7 rounded-full inline-flex items-center justify-center text-[10px] font-extrabold shrink-0 ${avatarColor(
                              item.authorName
                            )}`}
                          >
                            {initialsOf(item.authorName)}
                          </span>
                          <div className="min-w-0 leading-tight">
                            <span className="block text-xs font-bold text-[#0f172a] truncate">
                              {item.authorName}
                            </span>
                            <span className="block text-[10.5px] font-medium text-slate-400 truncate">
                              {item.authorRole}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Bottom CTA + Metrics */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenItem(item);
                            }}
                            className="px-4 py-2 rounded-xl bg-[#1e40af] hover:bg-[#1d4ed8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors shadow-xs"
                          >
                            <span>{item.primaryCtaLabel}</span>
                          </button>
                          {cardActionsExtra && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              {cardActionsExtra(item)}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-[11.5px] font-bold text-slate-500">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleBookmark(item.id);
                            }}
                            aria-label={isSaved ? 'Remove bookmark' : 'Bookmark resource'}
                            className={`inline-flex items-center gap-1 transition-colors ${
                              isSaved ? 'text-rose-500' : 'text-slate-400 hover:text-rose-500'
                            }`}
                          >
                            <Heart className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                            {item.viewsCount !== undefined && <span className="tabular-nums">{item.viewsCount}</span>}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleShare(item);
                            }}
                            aria-label="Share resource link"
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-[#0891b2] transition-colors"
                          >
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="tabular-nums">
                              {copiedId === item.id
                                ? 'Copied'
                                : item.downloadsCount !== undefined
                                ? item.downloadsCount
                                : ''}
                            </span>
                          </button>
                          {item.metaRight && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0891b2]">
                              {item.metaRightIcon === 'download' ? (
                                <Download className="h-3 w-3" aria-hidden="true" />
                              ) : item.metaRightIcon === 'lock' ? (
                                <Lock className="h-3 w-3" aria-hidden="true" />
                              ) : item.metaRightIcon === 'book' ? (
                                <BookOpen className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Eye className="h-3 w-3" aria-hidden="true" />
                              )}
                              {item.metaRight}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </main>

        {/* RIGHT PREVIEW & DISCUSSION RAIL — Desktop */}
        <aside className="hidden xl:flex xl:flex-col xl:w-[320px] shrink-0 border-l border-slate-100 bg-white">
          {rightPreviewBody}
        </aside>

        {/* RIGHT PREVIEW — Tablet/Mobile Modal */}
        {mobilePreviewOpen && (
          <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
            <div
              className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
              onClick={() => setMobilePreviewOpen(false)}
            />
            <div className="relative z-10 w-full max-w-sm bg-white h-full shadow-2xl flex flex-col">
              <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0f172a]">Resource Preview</span>
                <button
                  type="button"
                  onClick={() => setMobilePreviewOpen(false)}
                  aria-label="Close preview"
                  className="h-8 w-8 rounded-full inline-flex items-center justify-center text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{rightPreviewBody}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
