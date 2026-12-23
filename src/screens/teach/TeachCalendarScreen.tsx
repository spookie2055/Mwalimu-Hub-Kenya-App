import './teachPrint.css';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Clock,
  Download,
  Flag,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  M3PullToRefresh,
} from '../../components/m3';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
  type PillTone,
} from '../../components/ui';
import { triggerPdfDownload } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import {
  buildTermWeeks,
  computeEndDateFromDays,
  diffDaysInclusive,
  formatCalendarDate,
  formatCompactDate,
  getKenyaPublicHolidays,
  parseIsoDateUtc,
  sortHolidayItems,
  suggestTermDatesFromOpening,
  type HolidayDraftItem,
  type TermCalendarStored,
  type TimelineEntry,
} from '../../lib/calendarHelpers';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { parseDateMs } from '../../lib/learnHelpers';
import { canEditSchoolCalendar } from '../../lib/teachHelpers';

const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;

const KIND_BADGE_TONE: Record<TimelineEntry['kindLabel'], PillTone> = {
  'Term date': 'me',
  'Half-term': 'ae',
  Holiday: 'ee',
  Exam: 'primary',
};

export function TeachCalendarScreen() {
  const { profile, isPlatformAdmin } = useAuth();
  const { showError, showSuccess } = useToast();
  const {
    docs: schoolDocs,
    loading: loadingSchool,
    error: schoolError,
    refetch,
  } = useDocs('school');
  const {
    docs: examDocs,
    loading: loadingExams,
    error: examsError,
    refetch: refetchExams,
  } = useDocs('exams');

  const brand = useSchoolBrandSettings(schoolDocs);
  const headTeacher = canEditSchoolCalendar(profile, isPlatformAdmin);
  const currentYear = String(new Date().getFullYear());

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0],
    [schoolDocs]
  );

  const calRoot = useMemo(() => {
    const raw = settingsDoc?.body?.cal;
    return raw && typeof raw === 'object'
      ? (raw as Record<string, Record<string, TermCalendarStored>>)
      : {};
  }, [settingsDoc]);

  const yearOptions = useMemo(() => {
    const set = new Set<string>([
      String(Number(currentYear) - 1),
      currentYear,
      String(Number(currentYear) + 1),
      ...Object.keys(calRoot),
    ]);
    return Array.from(set).sort();
  }, [calRoot, currentYear]);

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedTerm, setSelectedTerm] = useState<string>('Term 1');

  const storedTermData: TermCalendarStored = useMemo(() => {
    const yearObj = calRoot[selectedYear];
    if (!yearObj || typeof yearObj !== 'object') return {};
    return yearObj[selectedTerm] ?? {};
  }, [calRoot, selectedYear, selectedTerm]);

  // Editable draft state (populated from storedTermData for head teacher, or read-only for teachers)
  const [openDate, setOpenDate] = useState('');
  const [closeDate, setCloseDate] = useState('');
  const [hsFrom, setHsFrom] = useState('');
  const [hsDays, setHsDays] = useState<number>(4);
  const [holidays, setHolidays] = useState<HolidayDraftItem[]>([]);
  const [weekNotes, setWeekNotes] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // [UX] Term setup form starts collapsed in a modal Sheet
  const [editorOpen, setEditorOpen] = useState(false);

  useEffect(() => {
    setOpenDate(typeof storedTermData.open === 'string' ? storedTermData.open : '');
    setCloseDate(typeof storedTermData.close === 'string' ? storedTermData.close : '');

    const storedHsFrom =
      typeof storedTermData.hs?.from === 'string' ? storedTermData.hs.from : '';
    const storedHsTo =
      typeof storedTermData.hs?.to === 'string' ? storedTermData.hs.to : '';
    const storedHsDays = Number(storedTermData.hs?.days ?? 0);
    const derivedHsDays =
      Number.isFinite(storedHsDays) && storedHsDays >= 1
        ? Math.round(storedHsDays)
        : storedHsFrom && storedHsTo
        ? diffDaysInclusive(storedHsFrom, storedHsTo)
        : 4;

    setHsFrom(storedHsFrom);
    setHsDays(derivedHsDays);

    const parsedHol: HolidayDraftItem[] = Array.isArray(storedTermData.hol)
      ? storedTermData.hol.map((h) => {
          const from = typeof h?.from === 'string' ? h.from : '';
          const rawTo = typeof h?.to === 'string' ? h.to : '';
          const rawDays = Number(h?.days ?? 0);
          const days =
            Number.isFinite(rawDays) && rawDays >= 1
              ? Math.round(rawDays)
              : from && rawTo
              ? diffDaysInclusive(from, rawTo)
              : 1;
          const to = from ? computeEndDateFromDays(from, days) : rawTo;
          const kind: 'holiday' | 'exam' = h?.kind === 'exam' ? 'exam' : 'holiday';
          return {
            n: typeof h?.n === 'string' ? h.n : '',
            from,
            days,
            to,
            kind,
          };
        })
      : [];

    setHolidays(sortHolidayItems(parsedHol));

    const storedNotes =
      storedTermData.weekNotes && typeof storedTermData.weekNotes === 'object'
        ? storedTermData.weekNotes
        : {};
    const cleanNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(storedNotes)) {
      if (typeof v === 'string') cleanNotes[k] = v;
    }
    setWeekNotes(cleanNotes);
    setDirty(false);
    setSaveError(null);
  }, [storedTermData, selectedYear, selectedTerm]);

  const effectiveOpen = headTeacher ? openDate : storedTermData.open ?? '';
  const effectiveClose = headTeacher ? closeDate : storedTermData.close ?? '';
  const effectiveHsFrom = headTeacher ? hsFrom : storedTermData.hs?.from ?? '';
  const effectiveHsDays = headTeacher
    ? hsDays
    : Number(storedTermData.hs?.days ?? 0) ||
      (storedTermData.hs?.from && storedTermData.hs?.to
        ? diffDaysInclusive(storedTermData.hs.from, storedTermData.hs.to)
        : 1);
  const effectiveHsTo = effectiveHsFrom
    ? computeEndDateFromDays(effectiveHsFrom, effectiveHsDays)
    : '';

  const effectiveHolidays: HolidayDraftItem[] = useMemo(() => {
    if (headTeacher) return sortHolidayItems(holidays);
    if (!Array.isArray(storedTermData.hol)) return [];
    const list: HolidayDraftItem[] = storedTermData.hol
      .filter((h) => h?.n && h?.from)
      .map((h) => {
        const from = String(h.from);
        const days =
          Number.isFinite(Number(h.days)) && Number(h.days) >= 1
            ? Math.round(Number(h.days))
            : h.to
            ? diffDaysInclusive(from, String(h.to))
            : 1;
        return {
          n: String(h.n),
          from,
          days,
          to: computeEndDateFromDays(from, days),
          kind: h.kind === 'exam' ? 'exam' : 'holiday',
        };
      });
    return sortHolidayItems(list);
  }, [headTeacher, holidays, storedTermData.hol]);

  const effectiveNotes = headTeacher
    ? weekNotes
    : storedTermData.weekNotes && typeof storedTermData.weekNotes === 'object'
    ? storedTermData.weekNotes
    : {};

  // Unified chronological timeline ALWAYS sorted by date ascending (never grouped by type)
  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    const items: TimelineEntry[] = [];

    const openMs = parseIsoDateUtc(effectiveOpen);
    const closeMs = parseIsoDateUtc(effectiveClose);

    if (effectiveOpen && openMs !== null) {
      items.push({
        id: 'term-open',
        title: `${selectedTerm} opens`,
        kindLabel: 'Term date',
        from: effectiveOpen,
        days: 1,
        startMs: openMs,
        endMs: openMs,
      });
    }

    if (effectiveHsFrom) {
      const hsStart = parseIsoDateUtc(effectiveHsFrom);
      if (hsStart !== null) {
        const toIso = computeEndDateFromDays(effectiveHsFrom, effectiveHsDays);
        const hsEnd = parseIsoDateUtc(toIso) ?? hsStart;
        items.push({
          id: 'half-term',
          title: 'Half-term break',
          kindLabel: 'Half-term',
          from: effectiveHsFrom,
          to: toIso !== effectiveHsFrom ? toIso : undefined,
          days: effectiveHsDays,
          startMs: hsStart,
          endMs: hsEnd,
        });
      }
    }

    effectiveHolidays.forEach((h, idx) => {
      const startMs = parseIsoDateUtc(h.from);
      if (!h.n.trim() || startMs === null) return;
      const toIso = computeEndDateFromDays(h.from, h.days);
      const endMs = parseIsoDateUtc(toIso) ?? startMs;
      items.push({
        id: `hol-${idx}-${h.from}-${h.n}`,
        title: h.n.trim(),
        kindLabel: h.kind === 'exam' ? 'Exam' : 'Holiday',
        from: h.from,
        to: toIso !== h.from ? toIso : undefined,
        days: h.days,
        startMs,
        endMs,
      });
    });

    if (effectiveClose && closeMs !== null) {
      items.push({
        id: 'term-close',
        title: `${selectedTerm} closes`,
        kindLabel: 'Term date',
        from: effectiveClose,
        days: 1,
        startMs: closeMs,
        endMs: closeMs,
      });
    }

    // Also include exam docs from collection 'exams' falling within term range or matching year
    for (const exam of examDocs) {
      const b = exam.body ?? {};
      const dateRaw = b.date ?? b.from ?? b.start ?? b.created;
      const ms = parseDateMs(dateRaw);
      if (ms === null) continue;

      const iso = new Date(ms).toISOString().slice(0, 10);
      const normMs = parseIsoDateUtc(iso);
      if (normMs === null) continue;

      let belongsToTerm = false;
      if (openMs !== null && closeMs !== null) {
        belongsToTerm =
          normMs >= openMs - 86_400_000 && normMs <= closeMs + 86_400_000;
      } else {
        belongsToTerm = iso.slice(0, 4) === selectedYear;
      }

      if (belongsToTerm) {
        const examTitle = String(b.title ?? b.name ?? 'Exam');
        const toIso =
          typeof b.to === 'string' && parseIsoDateUtc(b.to) !== null ? b.to : undefined;
        const endMs = (toIso ? parseIsoDateUtc(toIso) : null) ?? normMs;
        const days = toIso ? diffDaysInclusive(iso, toIso) : 1;
        items.push({
          id: `exam-doc-${exam.path}`,
          title: `${examTitle}${b.closed === true ? ' (Published)' : ''}`,
          kindLabel: 'Exam',
          from: iso,
          to: toIso && toIso !== iso ? toIso : undefined,
          days,
          startMs: normMs,
          endMs,
        });
      }
    }

    return items.sort((a, b) => {
      if (a.startMs !== b.startMs) return a.startMs - b.startMs;
      return a.title.localeCompare(b.title);
    });
  }, [
    effectiveOpen,
    effectiveClose,
    effectiveHsFrom,
    effectiveHsDays,
    effectiveHolidays,
    examDocs,
    selectedTerm,
    selectedYear,
  ]);

  const weekRows = useMemo(
    () => buildTermWeeks(effectiveOpen, effectiveClose, timelineEntries),
    [effectiveOpen, effectiveClose, timelineEntries]
  );

  const handleSuggestFromOpening = () => {
    const yearNum = Number(selectedYear) || new Date().getFullYear();
    const suggested = suggestTermDatesFromOpening(openDate, selectedTerm, yearNum);

    setOpenDate(suggested.open);
    setCloseDate(suggested.close);
    setHsFrom(suggested.hsFrom);
    setHsDays(suggested.hsDays);

    setHolidays((prev) => {
      const existingKeys = new Set(
        prev.map((h) => `${h.from}::${h.n.trim().toLowerCase()}`)
      );
      const merged = [...prev];
      for (const item of suggested.suggestedExams) {
        const key = `${item.from}::${item.n.trim().toLowerCase()}`;
        if (!existingKeys.has(key)) {
          merged.push(item);
        }
      }
      return sortHolidayItems(merged);
    });

    setDirty(true);
    showSuccess('Suggested closing, half-term, and exam dates from opening date. Review and save.');
  };

  const handleAddKenyaHolidays = () => {
    const yearNum = Number(selectedYear) || new Date().getFullYear();
    const allHolidays = getKenyaPublicHolidays(yearNum);
    const openMs = parseIsoDateUtc(openDate);
    const closeMs = parseIsoDateUtc(closeDate);

    // Filter to term range (with 7-day buffer) if dates are set; otherwise use term month window
    const filtered = allHolidays.filter((kh) => {
      const ms = parseIsoDateUtc(kh.date);
      if (ms === null) return false;
      if (openMs !== null && closeMs !== null && closeMs >= openMs) {
        return ms >= openMs - 7 * 86_400_000 && ms <= closeMs + 7 * 86_400_000;
      }
      const month = Number(kh.date.slice(5, 7));
      if (selectedTerm === 'Term 1') return month >= 1 && month <= 4;
      if (selectedTerm === 'Term 2') return month >= 5 && month <= 8;
      return month >= 9 && month <= 12;
    });

    let addedCount = 0;
    setHolidays((prev) => {
      const existing = new Set(
        prev.map((h) => `${h.from}::${h.n.trim().toLowerCase()}`)
      );
      const next = [...prev];
      for (const kh of filtered) {
        const key = `${kh.date}::${kh.name.toLowerCase()}`;
        if (!existing.has(key)) {
          existing.add(key);
          next.push({
            n: kh.name,
            from: kh.date,
            days: 1,
            to: kh.date,
            kind: 'holiday',
          });
          addedCount += 1;
        }
      }
      return sortHolidayItems(next);
    });

    if (addedCount > 0) {
      setDirty(true);
      showSuccess(
        `Added ${addedCount} Kenya public holiday${addedCount === 1 ? '' : 's'}. Review and save.`
      );
    } else {
      showSuccess(`All Kenya public holidays for ${selectedTerm} ${selectedYear} are already listed.`);
    }
  };

  const addCustomHolidayRow = () => {
    setHolidays((prev) => [
      ...prev,
      {
        n: '',
        from: openDate || `${selectedYear}-01-15`,
        days: 1,
        to: openDate || `${selectedYear}-01-15`,
        kind: 'holiday',
      },
    ]);
    setDirty(true);
  };

  const updateHolidayRow = (index: number, patch: Partial<HolidayDraftItem>) => {
    setHolidays((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const next = { ...item, ...patch };
        const safeDays =
          Number.isFinite(Number(next.days)) && Number(next.days) >= 1
            ? Math.round(Number(next.days))
            : 1;
        next.days = safeDays;
        next.to = next.from ? computeEndDateFromDays(next.from, safeDays) : '';
        return next;
      })
    );
    setDirty(true);
  };

  const removeHolidayRow = (index: number) => {
    const removed = holidays[index];
    setHolidays((prev) => prev.filter((_, i) => i !== index));
    setDirty(true);
    if (removed) {
      showSuccess(`${removed.n.trim() || 'Holiday/exam item'} removed.`, {
        actionLabel: 'Undo',
        onAction: () => {
          setHolidays((prev) => {
            const next = [...prev];
            next.splice(Math.min(index, next.length), 0, removed);
            return next;
          });
          setDirty(true);
        },
      });
    }
  };

  const saveTermCalendar = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!headTeacher) return;
    setSaveError(null);

    if (openDate && closeDate && closeDate < openDate) {
      showError('Closing date cannot be earlier than opening date.');
      return;
    }

    setSaving(true);
    try {
      const cleanHol = sortHolidayItems(
        holidays
          .filter((h) => h.n.trim() && h.from)
          .map((h) => {
            const safeDays =
              Number.isFinite(Number(h.days)) && Number(h.days) >= 1
                ? Math.round(Number(h.days))
                : 1;
            return {
              n: h.n.trim(),
              from: h.from,
              days: safeDays,
              to: computeEndDateFromDays(h.from, safeDays),
              kind: h.kind,
            };
          })
      );

      const safeHsDays =
        Number.isFinite(Number(hsDays)) && Number(hsDays) >= 1
          ? Math.round(Number(hsDays))
          : 1;

      const cleanWeekNotes: Record<string, string> = {};
      const existingNoteKeys = Object.keys(storedTermData.weekNotes ?? {});
      const allNoteKeys = new Set([...existingNoteKeys, ...Object.keys(weekNotes)]);
      for (const wk of allNoteKeys) {
        const val = (weekNotes[wk] ?? '').trim();
        cleanWeekNotes[wk] = val;
      }

      const payload: TermCalendarStored = {
        open: openDate || '',
        close: closeDate || '',
        hs: hsFrom
          ? {
              from: hsFrom,
              days: safeHsDays,
              to: computeEndDateFromDays(hsFrom, safeHsDays),
            }
          : { from: '', to: '', days: 0 },
        hol: cleanHol,
        weekNotes: cleanWeekNotes,
      };

      // Save strictly via read-merge-write into school/settings body.cal[year][term]
      await saveDoc('school/settings', {
        cal: {
          [selectedYear]: {
            [selectedTerm]: payload,
          },
        },
      });

      setHolidays(cleanHol);
      setDirty(false);
      showSuccess(`${selectedTerm} ${selectedYear} calendar saved.`);
      await refetch();
    } catch (err) {
      const msg = formatServerError(err);
      setSaveError(msg);
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const loading = loadingSchool || loadingExams;

  return (
    <div className="space-y-4">
      <M3PullToRefresh
        onRefresh={async () => {
          await Promise.all([refetch(), refetchExams()]);
        }}
      >
        <div className="space-y-4">
          {/* Selector & Primary Actions */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <select
                aria-label="Select year"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-auto min-w-[96px] num shrink-0"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full pb-0.5">
                {TERMS.map((t) => (
                  <Chip
                    key={t}
                    selected={selectedTerm === t}
                    onClick={() => setSelectedTerm(t)}
                  >
                    {t}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => triggerPdfDownload(() => window.print())}
                className="btn-tonal min-h-[48px] px-4 text-xs sm:text-sm inline-flex items-center gap-2 active:scale-[0.99] transition-transform"
              >
                <Download className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>Download calendar PDF</span>
              </button>

              {headTeacher && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditorOpen(true)}
                    className="btn-primary !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-1.5"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>Edit term dates</span>
                  </button>
                  {dirty && (
                    <SaveButton
                      saving={saving}
                      disabled={loading}
                      idleLabel="Save changes"
                      savingLabel="Saving..."
                      icon={<Save className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => void saveTermCalendar()}
                      className="!min-h-[48px] !px-4 !text-xs sm:!text-sm"
                    />
                  )}
                </>
              )}
            </div>
          </div>

          {/* Summary Row */}
          <div className="no-print">
            <StatGrid>
              <StatTile
                icon={CalendarDays}
                label="Opening"
                value={effectiveOpen ? formatCompactDate(effectiveOpen) : 'Not set'}
              />
              <StatTile
                icon={Flag}
                label="Closing"
                value={effectiveClose ? formatCompactDate(effectiveClose) : 'Not set'}
                gradientClass="bg-gradient-to-b from-[#233a99] to-[#0d1b5e]"
              />
              <StatTile
                icon={Clock}
                label="Total weeks"
                value={weekRows.length || '—'}
                gradientClass="bg-gradient-to-b from-[#178b5c] to-[#0b6e47]"
              />
              <StatTile
                icon={Sparkles}
                label="Events"
                value={timelineEntries.length}
                gradientClass="bg-gradient-to-b from-[#e0a925] to-[#b37000]"
              />
            </StatGrid>
          </div>

          {headTeacher && (
            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSuggestFromOpening}
                className="btn-tonal min-h-[48px] px-4 text-xs inline-flex items-center gap-1.5"
              >
                <Sparkles className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>Suggest from opening date</span>
              </button>

              <button
                type="button"
                onClick={handleAddKenyaHolidays}
                className="min-h-[48px] px-4 rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)] text-xs font-bold text-[var(--mh-ee)] inline-flex items-center gap-1.5"
                style={{ fontFamily: 'var(--font-head)' }}
              >
                <Flag className="h-4 w-4" aria-hidden="true" />
                <span>Add Kenya public holidays</span>
              </button>
            </div>
          )}

          {saveError && (
            <div className="no-print">
              <QueryErrorBanner error={saveError} title="Could not save term calendar" />
            </div>
          )}

          {loading ? (
            <div className="no-print">
              <Skeleton variant="listRow" count={3} />
            </div>
          ) : schoolError || examsError ? (
            <div className="no-print">
              <QueryErrorBanner
                error={schoolError ?? examsError}
                title="Could not load term calendar"
                onRetry={() => {
                  void refetch();
                  void refetchExams();
                }}
              />
            </div>
          ) : (
        <div className="no-print space-y-4">
          {/* [UX] Collapsed Head Teacher Term Setup Sheet */}
          {headTeacher && (
            <Sheet
              open={editorOpen}
              onClose={() => {
                if (!saving) setEditorOpen(false);
              }}
              title={`${selectedTerm} ${selectedYear} setup`}
              subtitle="Set opening, closing, half-term, and holidays or exam windows"
            >
              <form
                onSubmit={(e) => {
                  void saveTermCalendar(e).then(() => setEditorOpen(false));
                }}
                noValidate
                className="space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="mh-label">Dates & breaks</span>
                  {dirty && <Pill tone="ae">Unsaved changes</Pill>}
                </div>

                {/* Opening, Closing & Half-term */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label htmlFor="cal-open-date" className="mh-label block">
                      Opening date
                    </label>
                    <input
                      id="cal-open-date"
                      type="date"
                      value={openDate}
                      onChange={(e) => {
                        setOpenDate(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cal-close-date" className="mh-label block">
                      Closing date
                    </label>
                    <input
                      id="cal-close-date"
                      type="date"
                      value={closeDate}
                      onChange={(e) => {
                        setCloseDate(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cal-hs-from" className="mh-label block">
                      Half-term begins
                    </label>
                    <input
                      id="cal-hs-from"
                      type="date"
                      value={hsFrom}
                      onChange={(e) => {
                        setHsFrom(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cal-hs-days" className="mh-label block">
                      Half-term days
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="cal-hs-days"
                        type="number"
                        min={1}
                        max={21}
                        value={hsDays}
                        onChange={(e) => {
                          setHsDays(Math.max(1, Number(e.target.value) || 1));
                          setDirty(true);
                        }}
                        className="w-24 num"
                      />
                      {effectiveHsTo && (
                        <span className="text-[11px] text-[var(--mh-muted)] truncate">
                          ends {formatCompactDate(effectiveHsTo)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Holidays / Exams */}
                <div className="pt-3.5 border-t border-[var(--mh-line)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="mh-label">
                      Holidays & exams ({holidays.length}) · sorted by date
                    </span>
                    <button
                      type="button"
                      onClick={addCustomHolidayRow}
                      className="btn-tonal min-h-[44px] px-3.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Add holiday or exam</span>
                    </button>
                  </div>

                  {holidays.length === 0 ? (
                    <p className="text-xs text-[var(--mh-muted)] rounded-[14px] border border-dashed border-[var(--mh-line)] px-4 py-3">
                      No holidays or exam blocks added yet. Click &ldquo;Add Kenya public holidays&rdquo; or &ldquo;Add holiday or exam&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {holidays.map((h, idx) => (
                          <div
                            key={`${idx}-${h.from}`}
                            className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                          >
                            <input
                              type="text"
                              value={h.n}
                              onChange={(e) => updateHolidayRow(idx, { n: e.target.value })}
                              placeholder="Name (e.g. Madaraka Day)"
                              aria-label="Holiday or exam name"
                              className="sm:col-span-5"
                            />

                            <select
                              value={h.kind}
                              onChange={(e) =>
                                updateHolidayRow(idx, {
                                  kind: e.target.value === 'exam' ? 'exam' : 'holiday',
                                })
                              }
                              aria-label="Event type"
                              className="sm:col-span-2 !text-xs font-semibold"
                            >
                              <option value="holiday">Holiday</option>
                              <option value="exam">Exam</option>
                            </select>

                            <input
                              type="date"
                              value={h.from}
                              onChange={(e) => updateHolidayRow(idx, { from: e.target.value })}
                              aria-label="Begins date"
                              className="sm:col-span-3 !text-xs"
                            />

                            <div className="sm:col-span-2 flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={h.days}
                                onChange={(e) =>
                                  updateHolidayRow(idx, {
                                    days: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                aria-label="Number of days"
                                title="Days"
                                className="w-full !text-xs num"
                              />
                              <button
                                type="button"
                                onClick={() => removeHolidayRow(idx)}
                                aria-label="Remove item"
                                className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)]"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--mh-line)]">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setEditorOpen(false)}
                    className="btn-tonal !min-h-[46px] !px-4 text-sm"
                  >
                    Close
                  </button>
                  <SaveButton
                    type="submit"
                    saving={saving}
                    idleLabel="Save calendar"
                    savingLabel="Saving..."
                    icon={<Save className="h-4 w-4" aria-hidden="true" />}
                    className="!min-h-[46px] !px-5 text-sm"
                  />
                </div>
              </form>
            </Sheet>
          )}

          {/* Chronological Timeline (ALWAYS sorted by date, never grouped by type) */}
          <GlassCard as="section" padding="none" className="overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[var(--mh-line)] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-[var(--font-head)] text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Chronological schedule
                </h3>
                <p className="text-xs text-[var(--mh-muted)]">
                  {selectedTerm} {selectedYear} · all dates sorted strictly by start date
                </p>
              </div>
              <span className="text-xs font-bold num text-[var(--mh-muted)]">
                {timelineEntries.length} {timelineEntries.length === 1 ? 'event' : 'events'}
              </span>
            </div>

            {timelineEntries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={CalendarDays}
                  title={`No dates set for ${selectedTerm} ${selectedYear}`}
                  description={
                    headTeacher
                      ? 'Enter an opening date above or click "Suggest from opening date" to populate the term.'
                      : 'The head teacher or school administrator has not published dates for this term yet.'
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--mh-line)]">
                {timelineEntries.map((entry) => {
                  const fromLabel = formatCalendarDate(entry.from);
                  const toLabel =
                    entry.to && entry.to !== entry.from
                      ? formatCalendarDate(entry.to)
                      : null;
                  return (
                    <div
                      key={entry.id}
                      className="min-h-[56px] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <Pill tone={KIND_BADGE_TONE[entry.kindLabel]}>
                          {entry.kindLabel}
                        </Pill>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[var(--mh-text)] break-words">
                            {entry.title}
                          </p>
                          {entry.days > 1 && (
                            <p className="text-[11px] text-[var(--mh-muted)]">
                              {entry.days} days
                            </p>
                          )}
                        </div>
                      </div>

                      <span className="text-xs font-bold num text-[var(--mh-text)] shrink-0 text-right">
                        {toLabel ? `${fromLabel} – ${toLabel}` : fromLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>

          {/* Weeks Table with Notes */}
          <GlassCard as="section" padding="none" className="overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3
                  className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  style={{ fontFamily: 'var(--font-head)' }}
                >
                  Term weeks & notes
                </h3>
                <p className="text-xs text-[var(--mh-muted)]">
                  {weekRows.length > 0
                    ? `${weekRows.length} weeks from ${formatCompactDate(effectiveOpen)} to ${formatCompactDate(effectiveClose)}`
                    : 'Set opening and closing dates to generate the weekly breakdown'}
                </p>
              </div>
            </div>

            {weekRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--mh-muted)]">
                Enter both opening and closing dates above to view the weekly calendar table.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[var(--mh-line)] bg-[var(--mh-bg)]/60 mh-label">
                      <th className="py-2.5 px-4 text-left w-24">Week</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">
                        Dates
                      </th>
                      <th className="py-2.5 px-3 text-left">
                        Half-term / Holidays / Exams
                      </th>
                      <th className="py-2.5 px-4 text-left min-w-[220px]">
                        Notes
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mh-line)]">
                    {weekRows.map((wk) => {
                      const wkKey = String(wk.week);
                      const noteVal = effectiveNotes[wkKey] ?? '';
                      return (
                        <tr key={wk.week}>
                          <td className="py-2.5 px-4 font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap">
                            Week {wk.week}
                          </td>
                          <td className="py-2.5 px-3 num text-xs text-[var(--mh-muted)] whitespace-nowrap">
                            {formatCompactDate(wk.start)} – {formatCompactDate(wk.end)}
                          </td>
                          <td className="py-2.5 px-3">
                            {wk.events.length === 0 ? (
                              <span className="text-xs text-[var(--mh-muted)]">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {wk.events.map((ev) => (
                                  <Pill
                                    key={ev.id}
                                    tone={KIND_BADGE_TONE[ev.kindLabel]}
                                  >
                                    {ev.title}
                                  </Pill>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-4">
                            {headTeacher ? (
                              <input
                                type="text"
                                value={noteVal}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setWeekNotes((prev) => ({ ...prev, [wkKey]: val }));
                                  setDirty(true);
                                }}
                                placeholder={`Add note for Week ${wk.week}...`}
                                aria-label={`Notes for Week ${wk.week}`}
                                className="w-full !min-h-[44px] !text-xs"
                              />
                            ) : (
                              <span className="text-xs text-[var(--mh-text)]">
                                {noteVal || '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      )}
        </div>
      </M3PullToRefresh>

      {/* PRINT VIEW: TERM CALENDAR PDF WITH SCHOOL LETTERHEAD, WATERMARK & FOOTER */}
      <section className="hidden print-only print-page-body text-slate-900 space-y-5">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

        <SchoolPrintLetterhead
          brand={brand}
          reportTitle="School Term Calendar"
          subtitle={`${selectedTerm} · ${selectedYear}`}
        />

        {/* Term Key Dates Summary */}
        <div className="grid grid-cols-4 gap-3 rounded-xl border border-slate-300 p-3 text-xs">
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Opening</span>
            <strong className="font-mono">
              {effectiveOpen ? formatCalendarDate(effectiveOpen) : '—'}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Closing</span>
            <strong className="font-mono">
              {effectiveClose ? formatCalendarDate(effectiveClose) : '—'}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Half-Term</span>
            <strong className="font-mono">
              {effectiveHsFrom
                ? `${formatCompactDate(effectiveHsFrom)} (${effectiveHsDays}d)`
                : '—'}
            </strong>
          </div>
          <div>
            <span className="block text-[10px] uppercase text-slate-500">Total Weeks</span>
            <strong className="font-mono">{weekRows.length || '—'}</strong>
          </div>
        </div>

        {/* Chronological Schedule Table */}
        <div className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Chronological Term Schedule
          </h2>
          {timelineEntries.length === 0 ? (
            <p className="text-xs text-slate-600">No dates recorded for {selectedTerm} {selectedYear}.</p>
          ) : (
            <table className="w-full text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="py-1.5 px-3 text-left font-bold">Date / Period</th>
                  <th className="py-1.5 px-3 text-left font-bold">Type</th>
                  <th className="py-1.5 px-3 text-left font-bold">Event / Activity</th>
                  <th className="py-1.5 px-3 text-right font-bold">Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {timelineEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-1.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      {entry.to && entry.to !== entry.from
                        ? `${formatCalendarDate(entry.from)} – ${formatCalendarDate(entry.to)}`
                        : formatCalendarDate(entry.from)}
                    </td>
                    <td className="py-1.5 px-3 font-semibold">{entry.kindLabel}</td>
                    <td className="py-1.5 px-3">{entry.title}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {entry.days}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Weeks Table with Notes */}
        {weekRows.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Weekly Term Breakdown
            </h2>
            <table className="w-full text-xs border border-slate-300">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300">
                  <th className="py-1.5 px-3 text-left font-bold w-16">Week</th>
                  <th className="py-1.5 px-3 text-left font-bold">Dates</th>
                  <th className="py-1.5 px-3 text-left font-bold">Events & Breaks</th>
                  <th className="py-1.5 px-3 text-left font-bold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {weekRows.map((wk) => (
                  <tr key={wk.week}>
                    <td className="py-1.5 px-3 font-bold">Wk {wk.week}</td>
                    <td className="py-1.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      {formatCompactDate(wk.start)} – {formatCompactDate(wk.end)}
                    </td>
                    <td className="py-1.5 px-3">
                      {wk.events.length > 0
                        ? wk.events.map((e) => e.title).join(', ')
                        : 'Regular classes'}
                    </td>
                    <td className="py-1.5 px-3">
                      {effectiveNotes[String(wk.week)] || ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <SchoolPrintFooter
          brand={brand}
          note={`${selectedTerm} ${selectedYear} Calendar`}
        />
      </section>
    </div>
  );
}
