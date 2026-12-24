import { useMemo, useState } from 'react';
import { CalendarDays, Clock, Download } from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { useSchoolBrandSettings } from '../../components/teach/SchoolPrintShell';
import { Chip, EmptyState, GlassCard, ListRow, ListStack, Pill, Skeleton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { getSubjectCoverTheme } from '../../lib/libraryHelpers';
import { getSubjectDisplayName } from '../../lib/schemes';
import { formatSubjectRoleLabel } from '../../lib/teacherRoleLabel';
import { formatGradeLabel, gradesMatch } from '../../lib/teachHelpers';
import {
  DAYS,
  DAY_SHORT_UPPER,
  getClubSpanRange,
  getLevelForGrade,
  getTodayDayKey,
  getVerticalBandLetter,
  isClubCell,
  isNonTeachingPeriod,
  normalizeClubConfig,
  normalizePeriodsByLevel,
  normalizeSlots,
  type DayKey,
  type TimetableSlotData,
} from '../../lib/timetableHelpers';
import { exportSingleClassTimetablePdf } from '../../lib/timetablePdf';

export function LearnTimetableScreen() {
  const { profile } = useAuth();
  const { docs: timetableDocs, loading, error, refetch } = useDocs('timetable');
  const { docs: schoolDocs } = useDocs('school');
  const brand = useSchoolBrandSettings(schoolDocs);
  const [selectedDay, setSelectedDay] = useState<DayKey>(() => getTodayDayKey());

  const myGrade = formatGradeLabel(profile?.cgrade) || '';

  const ttDoc = useMemo(
    () => timetableDocs.find((d) => d.path === 'timetable/main') ?? timetableDocs[0],
    [timetableDocs]
  );

  const periodsByLevel = useMemo(
    () => normalizePeriodsByLevel(ttDoc?.body),
    [ttDoc]
  );

  const clubConfig = useMemo(
    () =>
      normalizeClubConfig(ttDoc?.body?.club, [
        ...periodsByLevel.jss,
        ...periodsByLevel.upper,
      ]),
    [ttDoc, periodsByLevel]
  );

  const slotsMap = useMemo(
    () =>
      normalizeSlots(ttDoc?.body?.slots, [
        ...periodsByLevel.jss,
        ...periodsByLevel.upper,
      ]),
    [ttDoc, periodsByLevel]
  );

  const level = getLevelForGrade(myGrade || 'Grade 7');
  const periods = periodsByLevel[level];

  const getSlot = (day: DayKey, periodId: string): TimetableSlotData | null => {
    if (!myGrade) return null;
    const gKey = Object.keys(slotsMap).find((k) => gradesMatch(k, myGrade));
    if (!gKey) return null;
    return slotsMap[gKey]?.[day]?.[periodId] ?? null;
  };

  const hasAnyForMyGrade = useMemo(() => {
    if (!myGrade) return false;
    const gKey = Object.keys(slotsMap).find((k) => gradesMatch(k, myGrade));
    if (!gKey) return false;
    return DAYS.some((d) => Object.keys(slotsMap[gKey]?.[d] ?? {}).length > 0);
  }, [slotsMap, myGrade]);

  const handleDownloadPdf = () => {
    if (!myGrade) return;
    const slug = (brand.schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    exportSingleClassTimetablePdf({
      schoolName: brand.schoolName,
      grade: myGrade,
      periods,
      slotsMap,
      clubConfig,
      teachers: [],
      studentPrivacy: true,
      filename: `${slug}-${myGrade.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-timetable.pdf`,
    });
  };

  if (!myGrade) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="No class assigned yet"
        description="Your weekly timetable will appear here once your grade is linked to your account."
      />
    );
  }

  return (
    <M3PullToRefresh
      onRefresh={async () => {
        await refetch();
      }}
    >
      <div className="space-y-4 pb-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Pill tone="me">{myGrade}</Pill>
            <Pill tone="neutral">
              {level === 'jss' ? 'Junior Secondary' : 'Upper Primary'}
            </Pill>
          </div>
          {hasAnyForMyGrade && (
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="btn-tonal !min-h-[42px] !text-xs inline-flex items-center gap-1.5"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Download PDF</span>
            </button>
          )}
        </div>

        {error && (
          <QueryErrorBanner
            error={error}
            title="Could not load your timetable"
            onRetry={() => void refetch()}
          />
        )}

        {loading ? (
          <Skeleton variant="listRow" count={5} />
        ) : !hasAnyForMyGrade ? (
          <EmptyState
            icon={Clock}
            title="Timetable not published yet"
            description="Your school's Director of Studies (DOS) has not published lessons for your class yet."
          />
        ) : (
          <>
            {/* Desktop / Tablet Matrix matching school template */}
            <GlassCard
              padding="none"
              className="hidden sm:block overflow-hidden border border-[var(--mh-line)]"
            >
              <div className="relative bg-white dark:bg-[#0f172a] border-b-2 border-[var(--mh-navy)] px-5 pt-4 pb-3 text-center">
                <div className="absolute top-0 left-0 right-0 h-1 bg-[var(--mh-navy)]" />
                <div className="absolute top-0 left-0 w-24 h-1 bg-[#d9a21b]" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mh-muted)]">
                  {brand.schoolName}
                </p>
                <h2 className="font-[var(--font-head)] text-lg font-extrabold uppercase text-[var(--mh-navy)] dark:text-white mt-0.5">
                  {myGrade.toUpperCase()} CLASS TIMETABLE
                </h2>
              </div>

              <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
                <table className="w-full min-w-[880px] border-collapse text-center text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#17213a]">
                      <th className="w-[56px] border border-slate-400/70 dark:border-slate-600 py-2 font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
                        DAY
                      </th>
                      {periods.map((p) => (
                        <th
                          key={p.id}
                          className={`border border-slate-400/70 dark:border-slate-600 px-1 py-1.5 font-mono text-[10px] ${
                            isNonTeachingPeriod(p)
                              ? 'w-[34px] bg-slate-100/90 dark:bg-[#1e293b]'
                              : 'min-w-[66px]'
                          }`}
                        >
                          <div className="font-bold text-[var(--mh-navy)] dark:text-slate-100">
                            {p.start}
                          </div>
                          <div className="text-[var(--mh-muted)]">{p.end}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {DAYS.map((day, dayIdx) => {
                      const clubSpan = getClubSpanRange(periods, day, clubConfig, level);
                      return (
                        <tr key={day}>
                          <td className="border border-slate-400/80 dark:border-slate-600 py-4 font-extrabold text-[var(--mh-navy)] dark:text-slate-100 bg-slate-50/70 dark:bg-[#131d35]">
                            {DAY_SHORT_UPPER[day]}
                          </td>
                          {periods.map((period, pIdx) => {
                            if (
                              clubSpan &&
                              pIdx >= clubSpan.startIdx &&
                              pIdx <= clubSpan.endIdx
                            ) {
                              if (pIdx === clubSpan.startIdx) {
                                return (
                                  <td
                                    key={`club-${day}`}
                                    colSpan={clubSpan.endIdx - clubSpan.startIdx + 1}
                                    className="border border-slate-400/80 dark:border-slate-600 bg-emerald-50/75 dark:bg-emerald-950/35 font-extrabold tracking-[0.24em] text-xs text-[var(--mh-navy)] dark:text-emerald-200"
                                  >
                                    {(clubConfig.label || 'CLUBS').toUpperCase()}
                                  </td>
                                );
                              }
                              return null;
                            }
                            if (isNonTeachingPeriod(period)) {
                              return (
                                <td
                                  key={`band-${day}-${period.id}`}
                                  className="border border-slate-400/80 dark:border-slate-600 bg-slate-100/70 dark:bg-[#1a243d] font-extrabold text-xs text-[var(--mh-navy)] dark:text-slate-200"
                                >
                                  {getVerticalBandLetter(period, dayIdx)}
                                </td>
                              );
                            }
                            const slot = getSlot(day, period.id);
                            return (
                              <td
                                key={`${day}-${period.id}`}
                                className="border border-slate-400/70 dark:border-slate-600 p-1.5"
                              >
                                {slot ? (
                                  <div>
                                    <p className="font-extrabold text-slate-900 dark:text-slate-100">
                                      {slot.subj}
                                    </p>
                                    <p className="text-[9.5px] text-[var(--mh-muted)] truncate">
                                      {formatSubjectRoleLabel(slot.subj).replace(
                                        /\s+Teacher$/i,
                                        ' Tr.'
                                      )}
                                    </p>
                                    {slot.room && (
                                      <p className="text-[9px] text-[var(--mh-muted)] truncate">
                                        {slot.room}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-700">
                                    —
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </GlassCard>

            {/* Mobile Vertical Day Schedule */}
            <div className="space-y-3 sm:hidden">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {DAYS.map((day) => (
                  <Chip
                    key={day}
                    selected={selectedDay === day}
                    onClick={() => setSelectedDay(day)}
                  >
                    {day}
                  </Chip>
                ))}
              </div>
              <ListStack>
                {periods.map((period) => {
                  if (isNonTeachingPeriod(period)) {
                    return (
                      <div
                        key={period.id}
                        className="flex items-center justify-between rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ae)]"
                      >
                        <span className="num">
                          {period.start}–{period.end}
                        </span>
                        <span>{period.label}</span>
                      </div>
                    );
                  }
                  if (isClubCell(period, selectedDay, clubConfig, level)) {
                    return (
                      <div
                        key={period.id}
                        className="flex items-center justify-between rounded-[14px] bg-[var(--mh-ee-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ee)]"
                      >
                        <span className="num">
                          {period.start}–{period.end}
                        </span>
                        <span>{clubConfig.label}</span>
                      </div>
                    );
                  }
                  const slot = getSlot(selectedDay, period.id);
                  const theme = slot ? getSubjectCoverTheme(slot.subj) : null;
                  return (
                    <ListRow
                      key={period.id}
                      leading={
                        <div className="flex items-center gap-2">
                          <span
                            className={`block w-1.5 h-10 rounded-full ${
                              theme ? theme.stripClass : 'bg-[var(--mh-line)]'
                            }`}
                          />
                          <span className="w-[74px] text-xs font-extrabold num text-[var(--mh-navy)] dark:text-slate-100">
                            {period.start}
                          </span>
                        </div>
                      }
                      title={slot ? getSubjectDisplayName(slot.subj) : 'Free'}
                      subtitle={
                        slot
                          ? [
                              formatSubjectRoleLabel(slot.subj),
                              slot.room,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : `${period.start}–${period.end}`
                      }
                    />
                  );
                })}
              </ListStack>
            </div>
          </>
        )}
      </div>
    </M3PullToRefresh>
  );
}
