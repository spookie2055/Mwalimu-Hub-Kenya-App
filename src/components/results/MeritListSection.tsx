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
import {
  SUB_LEVEL_ORDER,
  computeMeritTemplateData,
  type MeritTemplateRow,
} from '../../lib/meritTemplate';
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
  examTitle?: string;
  gradeLabel?: string;
  classTeacherName?: string;
  showSummaryAndChampions?: boolean;
}

function getMobileCardClasses(
  position: number | null,
  validCount: number,
  own: boolean
): {
  posBadge: string;
  cardBorder: string;
  cardBg: string;
} {
  const rankedPos = validCount > 0 ? position : null;
  if (rankedPos === 1) {
    return {
      posBadge:
        'bg-gradient-to-b from-[#f6c445] to-[#d9a21b] text-white shadow-[0_4px_10px_-4px_rgba(217,162,27,0.65)]',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#d9a21b]/35',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-[#fffdf5] dark:bg-[#251f11]',
    };
  }
  if (rankedPos === 2) {
    return {
      posBadge: 'bg-gradient-to-b from-[#94a3b8] to-[#64748b] text-white',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#94a3b8]/35',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-white dark:bg-[#141c2f]',
    };
  }
  if (rankedPos === 3) {
    return {
      posBadge: 'bg-gradient-to-b from-[#e09f67] to-[#b45309] text-white',
      cardBorder: own ? 'border-[#0038c7]/40' : 'border-[#d97706]/30',
      cardBg: own ? 'bg-[#eef4ff] dark:bg-[#19284f]' : 'bg-white dark:bg-[#141c2f]',
    };
  }
  if (own) {
    return {
      posBadge: 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white',
      cardBorder: 'border-[#0038c7]/40',
      cardBg: 'bg-[#eef4ff] dark:bg-[#162752]',
    };
  }
  return {
    posBadge: 'bg-[#e8effc] dark:bg-[#1d2a4d] text-[#0038c7] dark:text-[#8da2ff]',
    cardBorder: 'border-[rgba(13,27,94,0.06)] dark:border-white/10',
    cardBg: 'bg-white dark:bg-[#141c2f]',
  };
}

export function MeritListSection({
  rows,
  subjects,
  levelsOnly,
  approval,
  isOwnRow,
  pinnedRow = null,
  showGradeColumn = false,
  displayMode = 'names',
  pageSize = 25,
  emptyTitle = 'No learners in this merit list',
  emptyDescription = 'Results will appear once marks are recorded for this grade.',
  examTitle = 'Examination',
  gradeLabel = '',
  classTeacherName = '',
  showSummaryAndChampions = true,
}: MeritListSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');
  const [expandAllScores, setExpandAllScores] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);

  const templateData = useMemo(
    () =>
      computeMeritTemplateData({
        rows,
        subjects,
        examTitle,
        gradeLabel,
        classTeacherName,
        levelsOnly,
        displayMode,
      }),
    [rows, subjects, examTitle, gradeLabel, classTeacherName, levelsOnly, displayMode]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return templateData.rows;
    return templateData.rows.filter(
      (r) =>
        (displayMode === 'names' && r.fullName.toLowerCase().includes(q)) ||
        r.idLabel.toLowerCase().includes(q)
    );
  }, [templateData.rows, searchQuery, displayMode]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage, pageSize]
  );

  const visibleRows: MeritTemplateRow[] = useMemo(() => {
    if (!pinnedRow || searchQuery.trim()) return pagedRows;
    const pinnedTemplate = templateData.rows.find(
      (r) => r.source.learner.id === pinnedRow.learner.id
    );
    if (!pinnedTemplate) return pagedRows;
    const withoutPinned = pagedRows.filter(
      (r) => r.source.learner.id !== pinnedRow.learner.id
    );
    return [pinnedTemplate, ...withoutPinned];
  }, [pagedRows, pinnedRow, searchQuery, templateData.rows]);

  const toggleExpanded = (id: string) => {
    if (expandAllScores) {
      setExpandAllScores(false);
      setExpandedIds({ [id]: false });
      return;
    }
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section className="space-y-4">
      {/* Search + Compact View Controls */}
      <div className="no-print space-y-2.5">
        <div className="rounded-[18px] bg-white dark:bg-[#141c2f] border border-[rgba(13,27,94,0.06)] dark:border-white/10 shadow-[var(--mh-shadow-sm)] min-h-[50px] px-3.5 flex items-center gap-2.5 focus-within:ring-2 focus-within:ring-[var(--mh-primary)]">
          <Search className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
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
            Showing {filteredRows.length}{' '}
            {filteredRows.length === 1 ? 'learner' : 'learners'}
          </span>

          <div className="flex items-center gap-1.5 min-[600px]:hidden">
            {mobileView === 'cards' &&
              templateData.subjects.length > 0 &&
              filteredRows.length > 0 && (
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
                const own = isOwnRow ? isOwnRow(row.source) : false;
                const { posBadge, cardBorder, cardBg } = getMobileCardClasses(
                  row.position,
                  row.source.validCount,
                  own
                );
                const isExpanded =
                  expandAllScores || (own && expandedIds[row.source.learner.id] !== false)
                    ? expandedIds[row.source.learner.id] !== false
                    : Boolean(expandedIds[row.source.learner.id]);

                return (
                  <article
                    key={row.source.learner.id}
                    className={`rounded-[18px] ${cardBg} border ${cardBorder} shadow-[0_6px_20px_-8px_rgba(13,27,94,0.1)] overflow-hidden transition-shadow`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(row.source.learner.id)}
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
                            {row.fullName}
                          </p>
                          {own && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--mh-primary)] text-white text-[10px] font-extrabold shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] font-semibold text-[var(--mh-muted)] mt-0.5 num truncate">
                          {displayMode === 'names' ? `ID ${row.idLabel}` : ''}
                          {showGradeColumn
                            ? `${displayMode === 'names' ? ' · ' : ''}${formatGradeLabel(
                                row.source.learner.grade
                              )}`
                            : ''}
                          {` · EE ${row.bandCounts.EE} · ME ${row.bandCounts.ME} · AE ${row.bandCounts.AE} · BE ${row.bandCounts.BE}`}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p className="num font-[var(--font-head)] text-[14.5px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight whitespace-nowrap">
                            {row.overallLabel}
                          </p>
                          {row.overallLevel && (
                            <div className="mt-1 flex justify-end">
                              <Pill
                                tone={levelToPillTone(row.overallLevel)}
                                className="!h-[22px] !px-2 !text-[10.5px]"
                              >
                                {row.overallLevel}
                              </Pill>
                            </div>
                          )}
                        </div>

                        {templateData.subjects.length > 0 && (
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

                    {isExpanded && templateData.subjects.length > 0 && (
                      <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--mh-line)]">
                        <div className="grid grid-cols-3 min-[410px]:grid-cols-4 gap-1.5">
                          {templateData.subjects.map((subj) => {
                            const cell = row.subjectCells[subj.key];
                            const cat = cell?.category
                              ? CBC_CATEGORY_CLASSES[cell.category]
                              : null;
                            return (
                              <div
                                key={subj.key}
                                className="rounded-[12px] bg-[#f4f7fd] dark:bg-white/5 px-2 py-1.5 min-w-0"
                              >
                                <p className="text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--mh-muted)] truncate">
                                  {subj.code}
                                </p>
                                {cell?.level && cat ? (
                                  <div className="flex items-baseline justify-between gap-1 mt-0.5">
                                    {!levelsOnly && cell.mark !== null && (
                                      <span className="num text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                        {cell.mark}
                                      </span>
                                    )}
                                    <span
                                      className={`text-[10.5px] font-extrabold ${cat.text} truncate`}
                                    >
                                      {cell.level}
                                    </span>
                                  </div>
                                ) : (
                                  <p className="text-[11px] font-bold text-[var(--mh-muted)] opacity-75 mt-0.5">
                                    {cell?.display ?? '-'}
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

          {/* Classic Serif Grouped Merit Table (Tablets/Desktop, Print, OR Phone Table Mode) */}
          <div
            className={`${
              mobileView === 'table' ? 'block' : 'hidden min-[600px]:block print:block'
            } bg-white dark:bg-[#141c2f] border border-[#222]/30 dark:border-white/15 rounded-[12px] print:!rounded-none print:!border-0 overflow-hidden shadow-[var(--mh-shadow-sm)] print:shadow-none`}
          >
            {/* Formal Print/Preview Heading */}
            <div className="text-center px-4 pt-4 pb-3 border-b-2 border-[#0d1b5e] font-serif">
              <p className="text-sm sm:text-base font-bold uppercase tracking-[0.02em] text-[#0d1b5e] dark:text-[#b6c6ff]">
                {templateData.examTitle}
              </p>
              {templateData.gradeLabel && (
                <p className="text-xs sm:text-[13px] font-medium text-[#111] dark:text-[var(--mh-text)] mt-0.5">
                  {templateData.gradeLabel} Merit List
                </p>
              )}
              {templateData.classTeacherName && (
                <p className="text-[11.5px] italic text-[#374151] dark:text-[var(--mh-muted)] mt-0.5">
                  Class teacher: {templateData.classTeacherName}
                </p>
              )}
            </div>

            <div className="overflow-x-auto print-merit-scroll">
              <table className="w-full border-collapse font-serif text-[12px] sm:text-[12.5px] text-[#111] dark:text-[var(--mh-text)]">
                <thead>
                  <tr className="bg-[#dcdcdc] dark:bg-[#1c2640] text-[#111] dark:text-white font-bold">
                    <th
                      colSpan={showGradeColumn ? 4 : 3}
                      className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center"
                    >
                      Learner
                    </th>
                    <th
                      colSpan={4}
                      className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center"
                    >
                      Band Counts
                    </th>
                    {templateData.subjects.length > 0 && (
                      <th
                        colSpan={templateData.subjects.length}
                        className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center"
                      >
                        {levelsOnly ? 'Subject Bands' : 'Subject Scores'}
                      </th>
                    )}
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center">
                      Overall
                    </th>
                  </tr>
                  <tr className="bg-[#dcdcdc] dark:bg-[#1c2640] text-[#111] dark:text-white font-bold text-[11px] sm:text-[11.5px]">
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center w-[42px] whitespace-nowrap">
                      Pos
                    </th>
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center w-[56px] whitespace-nowrap">
                      ID
                    </th>
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[155px] whitespace-nowrap">
                      Full Name
                    </th>
                    {showGradeColumn && (
                      <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center whitespace-nowrap">
                        Grade
                      </th>
                    )}
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center w-[34px]">
                      EE
                    </th>
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center w-[34px]">
                      ME
                    </th>
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center w-[34px]">
                      AE
                    </th>
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center w-[34px]">
                      BE
                    </th>
                    {templateData.subjects.map((subj) => (
                      <th
                        key={subj.key}
                        title={subj.name}
                        className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center whitespace-nowrap min-w-[46px]"
                      >
                        {subj.code}
                      </th>
                    ))}
                    <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-center whitespace-nowrap min-w-[82px]">
                      Points
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, idx) => {
                    const own = isOwnRow ? isOwnRow(row.source) : false;
                    const rowBg = own
                      ? 'bg-[#e6efff] dark:bg-[#162752]'
                      : idx % 2 === 1
                      ? 'bg-[#f4f4f4] dark:bg-white/[0.04]'
                      : 'bg-white dark:bg-[#141c2f]';
                    return (
                      <tr key={row.source.learner.id} className={rowBg}>
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num whitespace-nowrap">
                          {row.position !== null ? row.position : '-'}
                        </td>
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num whitespace-nowrap">
                          {row.idLabel}
                        </td>
                        <td
                          className={`border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left whitespace-nowrap ${
                            own ? 'font-bold text-[#0038c7] dark:text-[#93b4ff]' : ''
                          }`}
                        >
                          {row.fullName}
                          {own && (
                            <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-[var(--mh-primary)] text-white text-[9.5px] font-sans font-extrabold align-middle">
                              You
                            </span>
                          )}
                        </td>
                        {showGradeColumn && (
                          <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center whitespace-nowrap">
                            {formatGradeLabel(row.source.learner.grade)}
                          </td>
                        )}
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num">
                          {row.bandCounts.EE}
                        </td>
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num">
                          {row.bandCounts.ME}
                        </td>
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num">
                          {row.bandCounts.AE}
                        </td>
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num">
                          {row.bandCounts.BE}
                        </td>
                        {templateData.subjects.map((subj) => {
                          const cell = row.subjectCells[subj.key];
                          return (
                            <td
                              key={subj.key}
                              className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num whitespace-nowrap"
                            >
                              {cell?.display ?? '-'}
                            </td>
                          );
                        })}
                        <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-center num font-medium whitespace-nowrap">
                          {row.overallLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Template Footnote */}
            <p className="px-3.5 py-2.5 font-serif italic text-[11px] leading-relaxed text-[#222] dark:text-[var(--mh-muted)] border-t border-[#333]/20 dark:border-white/10">
              {templateData.footnoteText}
            </p>
          </div>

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

          {/* Page 2 Template: Summary & Subject Champions */}
          {showSummaryAndChampions && templateData.subjects.length > 0 && (
            <div className="space-y-4 print:break-before-page">
              {/* Summary */}
              <div className="bg-white dark:bg-[#141c2f] border border-[#222]/30 dark:border-white/15 rounded-[12px] print:!rounded-none print:!border-0 overflow-hidden shadow-[var(--mh-shadow-sm)] print:shadow-none">
                <div className="px-3.5 pt-3 pb-2 font-serif">
                  <p className="text-[11px] italic text-[#444] dark:text-[var(--mh-muted)] hidden print:block mb-1.5">
                    {templateData.runningHeader}
                  </p>
                  <h3 className="text-sm font-bold text-[#111] dark:text-white">Summary</h3>
                </div>
                <div className="overflow-x-auto print-merit-scroll">
                  <table className="w-full border-collapse font-serif text-[12px] text-[#111] dark:text-[var(--mh-text)]">
                    <thead>
                      <tr className="bg-[#dcdcdc] dark:bg-[#1c2640] text-[#111] dark:text-white font-bold text-[11.5px]">
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[165px]">
                          Subject
                        </th>
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center whitespace-nowrap">
                          Learners
                        </th>
                        {SUB_LEVEL_ORDER.map((lvl) => (
                          <th
                            key={lvl}
                            className="border border-[#333]/60 dark:border-white/20 py-1.5 px-1.5 text-center w-[42px]"
                          >
                            {lvl}
                          </th>
                        ))}
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2 text-center leading-tight">
                          Mean
                          <br />
                          points
                        </th>
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[180px]">
                          Level
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...templateData.summaryRows, templateData.allSubjectsSummary].map(
                        (sRow, idx, arr) => {
                          const isTotal = idx === arr.length - 1;
                          return (
                            <tr
                              key={sRow.subjectKey}
                              className={
                                isTotal
                                  ? 'bg-[#f4f4f4] dark:bg-[#1c2640]/80 font-bold'
                                  : idx % 2 === 1
                                  ? 'bg-[#f4f4f4] dark:bg-white/[0.04]'
                                  : 'bg-white dark:bg-[#141c2f]'
                              }
                            >
                              <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left whitespace-nowrap">
                                {sRow.subjectName}
                              </td>
                              <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num">
                                {sRow.learners}
                              </td>
                              {SUB_LEVEL_ORDER.map((lvl) => (
                                <td
                                  key={lvl}
                                  className="border border-[#333]/45 dark:border-white/15 py-1.5 px-1.5 text-center num"
                                >
                                  {sRow.counts[lvl]}
                                </td>
                              ))}
                              <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2 text-center num">
                                {sRow.meanPointsLabel}
                              </td>
                              <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left whitespace-nowrap">
                                {sRow.levelLabel}
                              </td>
                            </tr>
                          );
                        }
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Subject champions (top 3) */}
              <div className="bg-white dark:bg-[#141c2f] border border-[#222]/30 dark:border-white/15 rounded-[12px] print:!rounded-none print:!border-0 overflow-hidden shadow-[var(--mh-shadow-sm)] print:shadow-none">
                <div className="px-3.5 pt-3 pb-2 font-serif">
                  <h3 className="text-sm font-bold text-[#111] dark:text-white">
                    Subject champions (top 3)
                  </h3>
                </div>
                <div className="overflow-x-auto print-merit-scroll">
                  <table className="w-full border-collapse font-serif text-[12px] text-[#111] dark:text-[var(--mh-text)]">
                    <thead>
                      <tr className="bg-[#dcdcdc] dark:bg-[#1c2640] text-[#111] dark:text-white font-bold text-[11.5px]">
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[165px]">
                          Subject
                        </th>
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[190px]">
                          1st
                        </th>
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[190px]">
                          2nd
                        </th>
                        <th className="border border-[#333]/60 dark:border-white/20 py-1.5 px-2.5 text-left min-w-[190px]">
                          3rd
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {templateData.champions.map((ch, idx) => (
                        <tr
                          key={ch.subjectKey}
                          className={
                            idx % 2 === 1
                              ? 'bg-[#f4f4f4] dark:bg-white/[0.04]'
                              : 'bg-white dark:bg-[#141c2f]'
                          }
                        >
                          <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left whitespace-nowrap">
                            {ch.subjectName}
                          </td>
                          <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left">
                            {ch.first}
                          </td>
                          <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left">
                            {ch.second}
                          </td>
                          <td className="border border-[#333]/45 dark:border-white/15 py-1.5 px-2.5 text-left">
                            {ch.third}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Signed Approval Stamp */}
      {approval && (
        <GlassCard
          padding="md"
          className="print-avoid-break flex flex-wrap items-center justify-between gap-3"
        >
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
