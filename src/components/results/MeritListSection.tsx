import { useMemo, useState } from 'react';
import {
  Award,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { CBC_CATEGORY_CLASSES } from '../../lib/cbc';
import type { ExamApprovalInfo, MeritRow } from '../../lib/resultsHelpers';
import { formatGradeLabel } from '../../lib/teachHelpers';
import { EmptyState, GlassCard, PaginationBar, Pill, levelToPillTone } from '../ui';

interface MeritListSectionProps {
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  levelsOnly: boolean;
  positionLast?: boolean;
  approval?: ExamApprovalInfo | null;
  isOwnRow?: (row: MeritRow) => boolean;
  pinnedRow?: MeritRow | null;
  showGradeColumn?: boolean;
  displayMode?: 'names' | 'adm';
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
}

function getRowSurfaceClass(
  position: number | null,
  validCount: number,
  own: boolean
): {
  rowBg: string;
  stickyBg: string;
  posBadge: string;
  cardBorder: string;
  cardBg: string;
} {
  const rankedPos = validCount > 0 ? position : null;
  if (rankedPos === 1) {
    return {
      rowBg: own
        ? 'bg-[#fef3c7] dark:bg-[#332707]'
        : 'bg-[#fffbeb] dark:bg-[#2a2109]',
      stickyBg: own
        ? 'bg-[#fef3c7] dark:bg-[#332707]'
        : 'bg-[#fffbeb] dark:bg-[#2a2109]',
      posBadge: 'bg-gradient-to-b from-[#f6c445] to-[#d9a21b] text-white shadow-[0_4px_10px_-4px_rgba(217,162,27,0.65)]',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#d9a21b]/35',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-[#fffdf5] dark:bg-[#251f11]',
    };
  }
  if (rankedPos === 2) {
    return {
      rowBg: own
        ? 'bg-[#e3ecfc] dark:bg-[#192746]'
        : 'bg-[#f4f7fd] dark:bg-[#19233c]',
      stickyBg: own
        ? 'bg-[#e3ecfc] dark:bg-[#192746]'
        : 'bg-[#f4f7fd] dark:bg-[#19233c]',
      posBadge: 'bg-gradient-to-b from-[#94a3b8] to-[#64748b] text-white',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#94a3b8]/35',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-white dark:bg-[#141c2f]',
    };
  }
  if (rankedPos === 3) {
    return {
      rowBg: own
        ? 'bg-[#fae9c3] dark:bg-[#36220e]'
        : 'bg-[#fef7eb] dark:bg-[#281b0f]',
      stickyBg: own
        ? 'bg-[#fae9c3] dark:bg-[#36220e]'
        : 'bg-[#fef7eb] dark:bg-[#281b0f]',
      posBadge: 'bg-gradient-to-b from-[#e09f67] to-[#b45309] text-white',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#d97706]/30',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-white dark:bg-[#141c2f]',
    };
  }
  if (own) {
    return {
      rowBg: 'bg-[#e6efff] dark:bg-[#162752]',
      stickyBg: 'bg-[#e6efff] dark:bg-[#162752]',
      posBadge: 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white',
      cardBorder: 'border-[#0038c7]/40',
      cardBg: 'bg-[#eef4ff] dark:bg-[#162752]',
    };
  }
  return {
    rowBg: 'bg-white dark:bg-[#141c2f]',
    stickyBg: 'bg-white dark:bg-[#141c2f]',
    posBadge: 'bg-[#e8effc] dark:bg-[#1d2a4d] text-[#0038c7] dark:text-[#8da2ff]',
    cardBorder: 'border-[rgba(13,27,94,0.06)] dark:border-white/10',
    cardBg: 'bg-white dark:bg-[#141c2f]',
  };
}

export function MeritListSection({
  rows,
  subjects,
  levelsOnly,
  positionLast = false,
  approval,
  isOwnRow,
  pinnedRow = null,
  showGradeColumn = false,
  displayMode = 'names',
  pageSize = 15,
  emptyTitle = 'No learners in this merit list',
  emptyDescription = 'Results will appear once marks are recorded for this grade.',
}: MeritListSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');
  const [expandAllScores, setExpandAllScores] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (displayMode === 'names' && r.learner.name.toLowerCase().includes(q)) ||
        r.learner.adm.toLowerCase().includes(q)
    );
  }, [rows, searchQuery, displayMode]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage, pageSize]
  );
  const visibleRows = useMemo(() => {
    if (!pinnedRow || searchQuery.trim()) return pagedRows;
    const withoutPinned = pagedRows.filter((r) => r.learner.id !== pinnedRow.learner.id);
    return [pinnedRow, ...withoutPinned];
  }, [pagedRows, pinnedRow, searchQuery]);

  const labelForRow = (row: MeritRow) =>
    displayMode === 'adm' ? `Adm ${row.learner.adm}` : row.learner.name;

  const toggleExpanded = (id: string) => {
    if (expandAllScores) {
      setExpandAllScores(false);
      setExpandedIds({ [id]: false });
      return;
    }
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="space-y-3.5">
      {/* Search + Compact View Controls */}
      <div className="no-print space-y-2.5">
        <div className="rounded-[18px] bg-white dark:bg-[#141c2f] border border-[rgba(13,27,94,0.06)] dark:border-white/10 shadow-[var(--mh-shadow-sm)] min-h-[50px] px-3.5 flex items-center gap-2.5 focus-within:ring-2 focus-within:ring-[var(--mh-primary)]">
          <Search className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search learner name or admission number..."
            aria-label="Search merit list"
            className="flex-1 min-w-0 !min-h-[44px] !border-0 !bg-transparent !px-0 !shadow-none !rounded-none py-2 text-sm text-[var(--mh-text)] placeholder:text-[var(--mh-muted)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-full text-[var(--mh-muted)] active:bg-[var(--mh-bg)] shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="text-xs font-bold text-[var(--mh-muted)] num">
            Showing {filteredRows.length} {filteredRows.length === 1 ? 'learner' : 'learners'}
          </span>

          <div className="flex items-center gap-1.5 min-[600px]:hidden">
            {mobileView === 'cards' && subjects.length > 0 && filteredRows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setExpandAllScores((v) => !v);
                  setExpandedIds({});
                }}
                className="!min-h-[34px] h-[34px] px-3 rounded-full bg-white dark:bg-[#18223a] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] text-[11.5px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-1"
              >
                {expandAllScores ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Compact</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>All scores</span>
                  </>
                )}
              </button>
            )}

            <div className="inline-flex rounded-full bg-white dark:bg-[#18223a] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] p-0.5">
              <button
                type="button"
                onClick={() => setMobileView('cards')}
                aria-pressed={mobileView === 'cards'}
                className={`!min-h-[30px] h-[30px] px-2.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors ${
                  mobileView === 'cards'
                    ? 'bg-[var(--mh-primary)] text-white'
                    : 'text-[var(--mh-muted)]'
                }`}
              >
                <LayoutGrid className="h-3 w-3" aria-hidden="true" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileView('table')}
                aria-pressed={mobileView === 'table'}
                className={`!min-h-[30px] h-[30px] px-2.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors ${
                  mobileView === 'table'
                    ? 'bg-[var(--mh-primary)] text-white'
                    : 'text-[var(--mh-muted)]'
                }`}
              >
                <Table2 className="h-3 w-3" aria-hidden="true" />
                <span>Table</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Empty / Filtered States */}
      {rows.length === 0 ? (
        <EmptyState
          icon={Award}
          title={emptyTitle}
          description={emptyDescription}
        />
      ) : filteredRows.length === 0 ? (
        <GlassCard padding="lg" className="text-center space-y-3">
          <p className="text-sm font-bold text-[var(--mh-text)]">
            No learners match “{searchQuery.trim()}”.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="btn-tonal !min-h-[44px] !px-4 text-xs"
          >
            Clear search
          </button>
        </GlassCard>
      ) : (
        <>
          {/* Mobile Phone Rank Cards (< 600px when mobileView === 'cards') */}
          {mobileView === 'cards' && (
            <div className="min-[600px]:hidden print:hidden space-y-2.5">
              {visibleRows.map((row) => {
                const own = isOwnRow ? isOwnRow(row) : false;
                const { posBadge, cardBorder, cardBg } = getRowSurfaceClass(
                  row.position,
                  row.validCount,
                  own
                );
                const isExpanded =
                  expandAllScores || (own && expandedIds[row.learner.id] !== false)
                    ? expandedIds[row.learner.id] !== false
                    : Boolean(expandedIds[row.learner.id]);

                return (
                  <article
                    key={row.learner.id}
                    className={`rounded-[18px] ${cardBg} border ${cardBorder} shadow-[0_6px_20px_-8px_rgba(13,27,94,0.1)] overflow-hidden transition-shadow`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(row.learner.id)}
                      aria-expanded={isExpanded}
                      className="w-full min-h-[68px] px-3.5 py-3 flex items-center gap-3 text-left active:bg-[var(--mh-bg)]/40 transition-colors"
                    >
                      <span
                        className={`h-10 w-10 rounded-full inline-flex items-center justify-center num text-sm font-extrabold font-[var(--font-head)] shrink-0 ${posBadge}`}
                      >
                        {row.position ?? '—'}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p
                            className={`font-[var(--font-head)] text-[15px] leading-snug font-extrabold line-clamp-2 break-words ${
                              own
                                ? 'text-[var(--mh-primary)]'
                                : 'text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                            }`}
                          >
                            {labelForRow(row)}
                          </p>
                          {own && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--mh-primary)] text-white text-[10px] font-extrabold shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5 num truncate">
                          {displayMode === 'names' ? `Adm ${row.learner.adm}` : ''}
                          {showGradeColumn ? `${displayMode === 'names' ? ' · ' : ''}${formatGradeLabel(row.learner.grade)}` : ''}
                          {!levelsOnly && row.validCount > 0 && row.totalMarks > 0
                            ? ` · ${row.totalMarks} marks`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p className="num font-[var(--font-head)] text-[15px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight">
                            {row.validCount > 0 ? `${row.totalPoints} pts` : '—'}
                          </p>
                          {row.meanLevel && (
                            <div className="mt-1 flex justify-end">
                              <Pill
                                tone={levelToPillTone(row.meanLevel)}
                                className="!h-[22px] !px-2 !text-[10.5px]"
                              >
                                {row.meanLevel}
                              </Pill>
                            </div>
                          )}
                        </div>

                        {subjects.length > 0 && (
                          <span className="text-[var(--mh-muted)] shrink-0">
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            )}
                          </span>
                        )}
                      </div>
                    </button>

                    {isExpanded && subjects.length > 0 && (
                      <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--mh-line)]">
                        <div className="grid grid-cols-3 min-[410px]:grid-cols-4 gap-1.5">
                          {subjects.map((subj) => {
                            const cell = row.scores[subj];
                            const cat = cell?.category
                              ? CBC_CATEGORY_CLASSES[cell.category]
                              : null;
                            return (
                              <div
                                key={subj}
                                className="rounded-[12px] bg-[#f4f7fd] dark:bg-white/5 px-2 py-1.5 min-w-0"
                              >
                                <p className="text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--mh-muted)] truncate">
                                  {subj}
                                </p>
                                {cell?.level && cat ? (
                                  <div className="flex items-baseline justify-between gap-1 mt-0.5">
                                    {!levelsOnly && cell.mark !== null && (
                                      <span className="num text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                        {cell.mark}
                                      </span>
                                    )}
                                    <span className={`text-[10.5px] font-extrabold ${cat.text} truncate`}>
                                      {cell.level}
                                    </span>
                                  </div>
                                ) : (
                                  <p className="text-[11px] font-bold text-[var(--mh-muted)] opacity-70 mt-0.5">
                                    {cell?.absent ? 'Absent' : '—'}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Full Scrollable Merit Table (Tablets/Desktop, Print, OR Phone Table Mode) */}
          <GlassCard
            padding="none"
            className={`${
              mobileView === 'table' ? 'block' : 'hidden min-[600px]:block print:block'
            } overflow-hidden print:!rounded-none`}
          >
            <div className="overflow-x-auto print-merit-scroll">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[var(--mh-line)] print:border-[#0d1b5e]/25 bg-[#f4f7fd] dark:bg-[#0e1730] text-[11px] uppercase tracking-[0.04em] text-[var(--mh-muted)]">
                    {!positionLast && (
                      <th className="sticky left-0 z-20 w-[52px] min-w-[52px] max-w-[52px] bg-[#f4f7fd] dark:bg-[#0e1730] print-merit-sticky py-3 px-2 font-extrabold text-center">
                        Pos
                      </th>
                    )}
                    <th
                      className={`sticky ${
                        positionLast ? 'left-0' : 'left-[52px]'
                      } z-20 min-w-[144px] sm:min-w-[184px] max-w-[208px] bg-[#f4f7fd] dark:bg-[#0e1730] print-merit-sticky py-3 px-2.5 font-extrabold shadow-[4px_0_10px_-6px_rgba(13,27,94,0.12)]`}
                    >
                      Name
                    </th>
                    {subjects.map((subj) => (
                      <th
                        key={subj}
                        className="py-3 px-2.5 font-extrabold text-center whitespace-nowrap"
                      >
                        {subj}
                      </th>
                    ))}
                    {!levelsOnly && (
                      <th className="py-3 px-3 font-extrabold text-right whitespace-nowrap">
                        Marks
                      </th>
                    )}
                    <th className="py-3 px-3 font-extrabold text-right whitespace-nowrap">
                      Points
                    </th>
                    <th className="py-3 px-3 font-extrabold text-center whitespace-nowrap">
                      Level
                    </th>
                    {positionLast && (
                      <th className="py-3 px-2.5 font-extrabold text-center whitespace-nowrap">
                        Pos
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mh-line)] print:divide-[#0d1b5e]/15">
                  {visibleRows.map((row) => {
                    const own = isOwnRow ? isOwnRow(row) : false;
                    const { rowBg, stickyBg, posBadge } = getRowSurfaceClass(
                      row.position,
                      row.validCount,
                      own
                    );

                    return (
                      <tr key={row.learner.id} className={rowBg}>
                        {!positionLast && (
                          <td
                            className={`sticky left-0 z-10 w-[52px] min-w-[52px] max-w-[52px] print-merit-sticky py-2.5 px-2 text-center ${stickyBg}`}
                          >
                            <span
                              className={`inline-flex items-center justify-center h-7 min-w-[28px] px-1.5 rounded-full num text-xs font-extrabold ${posBadge}`}
                            >
                              {row.position ?? '—'}
                            </span>
                          </td>
                        )}
                        <td
                          className={`sticky ${
                            positionLast ? 'left-0' : 'left-[52px]'
                          } z-10 min-w-[144px] sm:min-w-[184px] max-w-[208px] print-merit-sticky py-2.5 px-2.5 shadow-[4px_0_10px_-6px_rgba(13,27,94,0.12)] ${stickyBg}`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-xs sm:text-sm truncate font-[var(--font-head)] ${
                                own
                                  ? 'font-extrabold text-[var(--mh-primary)]'
                                  : 'font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] print:text-[#0d1b5e]'
                              }`}
                            >
                              {labelForRow(row)}
                              {own && (
                                <span className="ml-1.5 inline-block px-2 py-0.5 rounded-full bg-[var(--mh-primary)] text-white text-[10px] font-extrabold align-middle">
                                  You
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] num font-bold text-[var(--mh-muted)] truncate">
                              {displayMode === 'names' ? `Adm ${row.learner.adm}` : ''}
                              {showGradeColumn ? `${displayMode === 'names' ? ' · ' : ''}${formatGradeLabel(row.learner.grade)}` : ''}
                            </p>
                          </div>
                        </td>

                        {subjects.map((subj) => {
                          const cell = row.scores[subj];
                          const cat = cell?.category
                            ? CBC_CATEGORY_CLASSES[cell.category]
                            : null;
                          return (
                            <td
                              key={subj}
                              className="py-2.5 px-2.5 text-center num whitespace-nowrap"
                            >
                              {cell?.level && cat ? (
                                <div className="inline-flex items-center gap-1">
                                  {!levelsOnly && cell.mark !== null && (
                                    <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                      {cell.mark}
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded-md ${cat.bg} ${cat.text}`}
                                  >
                                    {cell.level}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-xs font-semibold text-[var(--mh-muted)] opacity-60">
                                  {cell?.absent ? 'A' : '—'}
                                </span>
                              )}
                            </td>
                          );
                        })}

                        {!levelsOnly && (
                          <td className="py-2.5 px-3 text-right num font-bold text-[var(--mh-text)]">
                            {row.validCount > 0 && row.totalMarks > 0
                              ? row.totalMarks
                              : '—'}
                          </td>
                        )}

                        <td className="py-2.5 px-3 text-right num font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {row.validCount > 0 ? row.totalPoints : '—'}
                        </td>

                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {row.meanLevel ? (
                            <Pill tone={levelToPillTone(row.meanLevel)}>
                              {row.meanLevel}
                            </Pill>
                          ) : (
                            <span className="text-xs text-[var(--mh-muted)] opacity-60">—</span>
                          )}
                        </td>

                        {positionLast && (
                          <td className="py-2.5 px-2.5 text-center">
                            <span
                              className={`inline-flex items-center justify-center h-7 min-w-[28px] px-1.5 rounded-full num text-xs font-extrabold ${posBadge}`}
                            >
                              {row.position ?? '—'}
                            </span>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {filteredRows.length > pageSize && (
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              onPageChange={setPage}
              itemLabel="learners"
            />
          )}
        </>
      )}

      {/* Signed Approval Stamp */}
      {approval && (
        <GlassCard padding="md" className="print-avoid-break flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="mh-label">Official approval</p>
            <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] print:text-[#0d1b5e]">
              Published by {approval.publishedBy}, {approval.publishedDateLabel}
            </p>
          </div>
          {approval.publishedSignature && (
            <div className="bg-white rounded-[14px] border border-[var(--mh-line)] px-3 py-1.5 shadow-[var(--mh-shadow-sm)]">
              <img
                src={approval.publishedSignature}
                alt={`Signature of ${approval.publishedBy}`}
                className="h-10 w-auto object-contain select-none"
              />
            </div>
          )}
        </GlassCard>
      )}
    </section>
  );
}
