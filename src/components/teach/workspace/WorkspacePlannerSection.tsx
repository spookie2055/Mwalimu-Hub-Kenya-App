import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CalendarDays, Plus } from 'lucide-react';
import { GlassCard, Pill, SaveButton } from '../../ui';
import { getKenyaPublicHolidays, type TermCalendarStored } from '../../../lib/calendarHelpers';
import {
  PLANNER_CATEGORY_LABELS,
  type PlannerEventCategory,
} from '../../../lib/workspaceConstants';
import { detectCalendarClashes } from '../../../lib/workspaceIntelligence';
import type { PlannerEventRecord } from '../../../lib/teacherWorkspaceStore';

interface WorkspacePlannerSectionProps {
  schoolId: string;
  grade: string;
  teacherId: string;
  events: ReadonlyArray<PlannerEventRecord>;
  schoolCalendarTerms?: Record<string, TermCalendarStored> | null;
  migrationPending: boolean;
  onCreate: (
    payload: Omit<PlannerEventRecord, 'id' | 'created_at'> & { created_by?: string | null }
  ) => Promise<void>;
}

const TERM_OPTIONS = ['Term 1', 'Term 2', 'Term 3'];

export function WorkspacePlannerSection({
  schoolId,
  grade,
  teacherId,
  events,
  schoolCalendarTerms,
  migrationPending,
  onCreate,
}: WorkspacePlannerSectionProps) {
  const [selectedTerm, setSelectedTerm] = useState('All');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PlannerEventCategory>('class_activity');
  const [termLabel, setTermLabel] = useState('Term 1');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [location, setLocation] = useState('');
  const [scopeGrade, setScopeGrade] = useState(grade);
  const [saving, setSaving] = useState(false);

  const clashCheck = useMemo(() => {
    if (!startDate) return { hasClash: false, reasons: [], suggestedAlternatives: [] };
    return detectCalendarClashes({
      startDate,
      endDate: endDate || startDate,
      existingEvents: events,
      schoolCalendarTerms,
    });
  }, [startDate, endDate, events, schoolCalendarTerms]);

  const currentYear = new Date().getFullYear();
  const holidays = useMemo(() => getKenyaPublicHolidays(currentYear), [currentYear]);

  const visibleEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          (selectedTerm === 'All' || e.term_label === selectedTerm) &&
          (e.grade === 'ALL' || e.grade.toLowerCase() === grade.toLowerCase())
      ),
    [events, selectedTerm, grade]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate) return;
    setSaving(true);
    try {
      await onCreate({
        school_id: schoolId,
        grade: scopeGrade,
        term_label: termLabel,
        category,
        title: title.trim(),
        description: '',
        start_date: startDate,
        end_date: endDate || startDate,
        location: location.trim(),
        status: 'planned',
        created_by: teacherId,
      });
      setTitle('');
      setStartDate('');
      setEndDate('');
      setLocation('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Annual Class Planner
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            3 terms, half-term, holidays, assessments, KJSEA milestones, co-curricular, GNC &amp; clash detection.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {['All', ...TERM_OPTIONS].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSelectedTerm(t)}
              className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold border ${
                selectedTerm === t
                  ? 'bg-[var(--mh-primary)] text-white border-transparent'
                  : 'bg-[var(--mh-surface-solid)] text-[var(--mh-muted)] border-[var(--mh-line)]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Add Planner Event with Live Clash Detection */}
      <GlassCard as="form" padding="md" className="space-y-3" onSubmit={handleSubmit}>
        <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-center gap-1.5">
          <Plus className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <span>Schedule class or school event</span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Event title</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Grade 8 KJSEA Math Mock"
              className="w-full"
            />
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PlannerEventCategory)}
              className="w-full"
            >
              {Object.entries(PLANNER_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Term</span>
            <select value={termLabel} onChange={(e) => setTermLabel(e.target.value)} className="w-full">
              {TERM_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Start date</span>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (!endDate || endDate < e.target.value) setEndDate(e.target.value);
              }}
              className="w-full"
            />
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">End date</span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full"
            />
          </label>

          <label className="space-y-1 block min-w-0">
            <span className="mh-label block">Applies to</span>
            <select value={scopeGrade} onChange={(e) => setScopeGrade(e.target.value)} className="w-full">
              <option value={grade}>{grade} only</option>
              <option value="ALL">Whole school</option>
            </select>
          </label>
        </div>

        <label className="space-y-1 block">
          <span className="mh-label block">Venue / Location (optional)</span>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. Main Hall, Class Room, Field"
            className="w-full"
          />
        </label>

        {clashCheck.hasClash && (
          <div className="rounded-[14px] border border-[var(--mh-ae)]/30 bg-[var(--mh-ae-bg)] p-3 space-y-2">
            <p className="text-xs font-extrabold text-[var(--mh-ae)] flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Schedule clash detected</span>
            </p>
            <ul className="text-xs font-semibold text-[var(--mh-navy)] space-y-0.5 list-disc pl-4">
              {clashCheck.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {clashCheck.suggestedAlternatives.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-[var(--mh-muted)]">Free weekday alternatives:</span>
                {clashCheck.suggestedAlternatives.map((alt) => (
                  <button
                    key={alt}
                    type="button"
                    onClick={() => {
                      setStartDate(alt);
                      setEndDate(alt);
                    }}
                    className="min-h-[34px] px-2.5 rounded-[10px] bg-white border border-[var(--mh-line-strong)] text-xs font-bold text-[var(--mh-primary)]"
                  >
                    Use {alt}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <SaveButton
            saving={saving}
            disabled={migrationPending}
            idleLabel="Add to planner"
            savingLabel="Saving..."
            className="!min-h-[42px] !text-xs"
          />
        </div>
      </GlassCard>

      {/* Events List */}
      <div className="space-y-2.5">
        {visibleEvents.length === 0 ? (
          <GlassCard padding="md" className="text-xs font-semibold text-[var(--mh-muted)]">
            No planner events added for this filter yet. School-defined term dates and county events should be entered by authorised staff — no unverified dates are invented.
          </GlassCard>
        ) : (
          visibleEvents.map((ev) => (
            <GlassCard key={ev.id} padding="sm" className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                    {ev.title}
                  </p>
                  <p className="text-xs font-semibold text-[var(--mh-muted)] break-words">
                    {ev.start_date}
                    {ev.end_date && ev.end_date !== ev.start_date ? ` → ${ev.end_date}` : ''} · {ev.term_label}
                    {ev.location ? ` · ${ev.location}` : ''}
                  </p>
                </div>
              </div>
              <Pill tone={ev.category === 'kjsea_milestone' || ev.category === 'assessment' ? 'ae' : 'me'}>
                {PLANNER_CATEGORY_LABELS[ev.category] ?? ev.category}
              </Pill>
            </GlassCard>
          ))
        )}
      </div>

      {/* Kenya Public Holidays Reference */}
      <GlassCard padding="md" className="space-y-2">
        <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Kenya national public holidays ({currentYear}) — auto-checked for clashes
        </p>
        <div className="flex flex-wrap gap-1.5">
          {holidays.map((h) => (
            <span
              key={h.date}
              className="px-2.5 py-1 rounded-[10px] bg-[var(--mh-bg)] border border-[var(--mh-line)] text-[11px] font-semibold text-[var(--mh-muted)]"
            >
              <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{h.name}</strong> · {h.date}
            </span>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
