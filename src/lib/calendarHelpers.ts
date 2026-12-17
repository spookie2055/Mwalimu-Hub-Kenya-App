export interface HolidayDraftItem {
  n: string;
  from: string;
  days: number;
  to: string;
  kind: 'holiday' | 'exam';
}

export interface TermCalendarStored {
  open?: string;
  close?: string;
  hs?: {
    from?: string;
    to?: string;
    days?: number;
  };
  hol?: Array<{
    n?: string;
    from?: string;
    to?: string;
    days?: number;
    kind?: 'holiday' | 'exam';
  }>;
  weekNotes?: Record<string, string>;
}

const MS_PER_DAY = 86_400_000;

export function parseIsoDateUtc(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isInteger(y) || !Number.isInteger(mo) || !Number.isInteger(d)) {
    return null;
  }
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

export function toIsoDateUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDaysIso(fromIso: string, deltaDays: number): string {
  const ms = parseIsoDateUtc(fromIso);
  if (ms === null) return '';
  return toIsoDateUtc(ms + deltaDays * MS_PER_DAY);
}

export function computeEndDateFromDays(fromIso: string, days: number): string {
  const safeDays = Number.isFinite(days) && days >= 1 ? Math.round(days) : 1;
  return addDaysIso(fromIso, safeDays - 1);
}

export function diffDaysInclusive(fromIso: string, toIso: string): number {
  const a = parseIsoDateUtc(fromIso);
  const b = parseIsoDateUtc(toIso);
  if (a === null || b === null || b < a) return 1;
  return Math.round((b - a) / MS_PER_DAY) + 1;
}

export function formatCalendarDate(iso: string): string {
  const ms = parseIsoDateUtc(iso);
  if (ms === null) return iso;
  return new Date(ms).toLocaleDateString('en-KE', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatCompactDate(iso: string): string {
  const ms = parseIsoDateUtc(iso);
  if (ms === null) return iso;
  return new Date(ms).toLocaleDateString('en-KE', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
}

/**
 * Anonymous Gregorian Easter Computus algorithm (returns UTC month 1-12 and day).
 */
export function computeEasterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

export function getKenyaPublicHolidays(
  year: number
): Array<{ name: string; date: string }> {
  const easter = computeEasterSunday(year);
  const easterMs = Date.UTC(year, easter.month - 1, easter.day);
  const goodFriday = toIsoDateUtc(easterMs - 2 * MS_PER_DAY);
  const easterMonday = toIsoDateUtc(easterMs + 1 * MS_PER_DAY);

  const list = [
    { name: "New Year's Day", date: `${year}-01-01` },
    { name: 'Good Friday', date: goodFriday },
    { name: 'Easter Monday', date: easterMonday },
    { name: 'Labour Day', date: `${year}-05-01` },
    { name: 'Madaraka Day', date: `${year}-06-01` },
    { name: 'Mazingira Day', date: `${year}-10-10` },
    { name: 'Mashujaa Day', date: `${year}-10-20` },
    { name: 'Jamhuri Day', date: `${year}-12-12` },
    { name: 'Christmas Day', date: `${year}-12-25` },
    { name: 'Boxing Day', date: `${year}-12-26` },
  ];

  return list.sort((a, b) => a.date.localeCompare(b.date));
}

function findNextMondayOrSelf(year: number, month: number, day: number): string {
  const startMs = Date.UTC(year, month - 1, day);
  const dow = new Date(startMs).getUTCDay(); // 0 Sun .. 6 Sat
  const offset = dow === 1 ? 0 : dow === 0 ? 1 : 8 - dow;
  return toIsoDateUtc(startMs + offset * MS_PER_DAY);
}

export function suggestTermDatesFromOpening(
  existingOpen: string,
  term: string,
  year: number
): {
  open: string;
  close: string;
  hsFrom: string;
  hsDays: number;
  suggestedExams: HolidayDraftItem[];
} {
  let open = existingOpen;
  if (parseIsoDateUtc(open) === null) {
    if (term === 'Term 1') {
      open = findNextMondayOrSelf(year, 1, 5);
    } else if (term === 'Term 2') {
      open = findNextMondayOrSelf(year, 4, 27);
    } else {
      open = findNextMondayOrSelf(year, 8, 25);
    }
  }

  const openMs = parseIsoDateUtc(open)!;
  const openDow = new Date(openMs).getUTCDay(); // 0..6
  // Find Friday of opening week
  const daysToFriday = openDow <= 5 ? 5 - openDow : 6;
  const totalWeeks = term === 'Term 3' ? 10 : 13;
  const closeMs = openMs + (daysToFriday + (totalWeeks - 1) * 7) * MS_PER_DAY;
  const close = toIsoDateUtc(closeMs);

  // Find Monday of Week 1 (or opening date if Mon)
  const week1MonOffset = openDow === 0 ? 1 : 1 - openDow;
  const week1MonMs = openMs + week1MonOffset * MS_PER_DAY;

  // Half-term: Thursday of Week 7 (Term 1/2) or Week 5 (Term 3), 4 days (Thu–Sun)
  const hsWeekIndex = term === 'Term 3' ? 4 : 6; // 0-indexed -> Week 5 or 7
  const hsFromMs = week1MonMs + (hsWeekIndex * 7 + 3) * MS_PER_DAY;
  const hsFrom = toIsoDateUtc(hsFromMs);
  const hsDays = 4;

  // Suggested Mid-Term & End-of-Term exams
  const midExamWeekIdx = term === 'Term 3' ? 3 : 5;
  const midExamFrom = toIsoDateUtc(week1MonMs + midExamWeekIdx * 7 * MS_PER_DAY);
  const endExamWeekIdx = Math.max(1, totalWeeks - 2);
  const endExamFrom = toIsoDateUtc(week1MonMs + endExamWeekIdx * 7 * MS_PER_DAY);

  const suggestedExams: HolidayDraftItem[] = [
    {
      n: `${term} Mid-Term Exams`,
      from: midExamFrom,
      days: 5,
      to: computeEndDateFromDays(midExamFrom, 5),
      kind: 'exam',
    },
    {
      n: `${term} End-of-Term Exams`,
      from: endExamFrom,
      days: 5,
      to: computeEndDateFromDays(endExamFrom, 5),
      kind: 'exam',
    },
  ];

  return {
    open,
    close,
    hsFrom,
    hsDays,
    suggestedExams,
  };
}

export interface TimelineEntry {
  id: string;
  title: string;
  kindLabel: 'Term date' | 'Half-term' | 'Holiday' | 'Exam';
  from: string;
  to?: string;
  days: number;
  startMs: number;
  endMs: number;
}

export interface TermWeekRow {
  week: number;
  start: string;
  end: string;
  events: TimelineEntry[];
}

export function buildTermWeeks(
  openIso: string,
  closeIso: string,
  timelineEntries: ReadonlyArray<TimelineEntry>
): TermWeekRow[] {
  const openMs = parseIsoDateUtc(openIso);
  const closeMs = parseIsoDateUtc(closeIso);
  if (openMs === null || closeMs === null || closeMs < openMs) return [];

  const weeks: TermWeekRow[] = [];
  let cursorMs = openMs;
  let weekNum = 1;

  // Safety cap at 26 weeks
  while (cursorMs <= closeMs && weekNum <= 26) {
    const dow = new Date(cursorMs).getUTCDay(); // 0 Sun, 1 Mon..6 Sat
    const daysUntilSunday = dow === 0 ? 0 : 7 - dow;
    const weekEndMs = Math.min(closeMs, cursorMs + daysUntilSunday * MS_PER_DAY);

    const events = timelineEntries.filter((ev) => {
      if (ev.id === 'term-open' || ev.id === 'term-close') return false;
      return ev.startMs <= weekEndMs && ev.endMs >= cursorMs;
    });

    weeks.push({
      week: weekNum,
      start: toIsoDateUtc(cursorMs),
      end: toIsoDateUtc(weekEndMs),
      events,
    });

    cursorMs = weekEndMs + MS_PER_DAY;
    weekNum += 1;
  }

  return weeks;
}

export function sortHolidayItems(items: ReadonlyArray<HolidayDraftItem>): HolidayDraftItem[] {
  return [...items].sort((a, b) => {
    const fa = a.from || '9999-12-31';
    const fb = b.from || '9999-12-31';
    if (fa !== fb) return fa.localeCompare(fb);
    return a.n.localeCompare(b.n);
  });
}
