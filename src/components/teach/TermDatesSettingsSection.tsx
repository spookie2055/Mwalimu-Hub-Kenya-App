import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, ExternalLink, Save } from 'lucide-react';
import { Link } from 'react-router';
import { QueryErrorBanner } from '../QueryErrorBanner';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { GlassCard, SaveButton } from '../ui';

const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;

interface TermCalEntry {
  open?: string;
  close?: string;
}

export function TermDatesSettingsSection() {
  const { showError, showSuccess } = useToast();
  const { docs: schoolDocs, loading, error, refetch } = useDocs('school');

  const currentYear = String(new Date().getFullYear());
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0],
    [schoolDocs]
  );

  const calRoot = useMemo(() => {
    const raw = settingsDoc?.body?.cal;
    return raw && typeof raw === 'object'
      ? (raw as Record<string, Record<string, TermCalEntry>>)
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
  const [openDate, setOpenDate] = useState('');
  const [closeDate, setCloseDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    const entry = calRoot[selectedYear]?.[selectedTerm];
    setOpenDate(typeof entry?.open === 'string' ? entry.open : '');
    setCloseDate(typeof entry?.close === 'string' ? entry.close : '');
    setSaveErr(null);
  }, [calRoot, selectedYear, selectedTerm]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaveErr(null);

    if (openDate && closeDate && closeDate < openDate) {
      showError('Closing date cannot be earlier than opening date.');
      return;
    }

    setSaving(true);
    try {
      // Read-merge-write keeps half-term, holidays, week notes, and all other terms intact
      await saveDoc('school/settings', {
        cal: {
          [selectedYear]: {
            [selectedTerm]: {
              open: openDate,
              close: closeDate,
            },
          },
        },
      });
      showSuccess(`${selectedTerm} ${selectedYear} dates saved.`);
      await refetch();
    } catch (err) {
      const msg = formatServerError(err);
      setSaveErr(msg);
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
            <span>Term dates</span>
          </h3>
          <p className="text-xs text-[var(--mh-muted)]">
            Set term opening and closing dates (stored in school/settings)
          </p>
        </div>

        <Link to="/teach/calendar" className="btn-tonal !min-h-[46px] !text-xs">
          <span>Full calendar & holidays</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {saveErr && <QueryErrorBanner error={saveErr} title="Could not save term dates" />}
      {error && (
        <QueryErrorBanner
          error={error}
          title="Could not load term dates"
          onRetry={() => void refetch()}
        />
      )}

      <form onSubmit={handleSave} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1.5 min-w-0">
            <label htmlFor="settings-term-year" className="mh-label block">
              Year
            </label>
            <select
              id="settings-term-year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              disabled={loading}
              className="w-full !text-sm font-mono tabular-nums"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label htmlFor="settings-term-select" className="mh-label block">
              Term
            </label>
            <select
              id="settings-term-select"
              value={selectedTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              disabled={loading}
              className="w-full !text-sm"
            >
              {TERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label htmlFor="settings-term-open" className="mh-label block">
              Opening date
            </label>
            <input
              id="settings-term-open"
              type="date"
              value={openDate}
              onChange={(e) => setOpenDate(e.target.value)}
              disabled={loading}
              className="w-full !text-sm"
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label htmlFor="settings-term-close" className="mh-label block">
              Closing date
            </label>
            <input
              id="settings-term-close"
              type="date"
              value={closeDate}
              onChange={(e) => setCloseDate(e.target.value)}
              disabled={loading}
              className="w-full !text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <SaveButton
            type="submit"
            saving={saving}
            disabled={loading}
            idleLabel="Save term dates"
            savingLabel="Saving..."
            icon={<Save className="h-4 w-4" aria-hidden="true" />}
            className="!min-h-[48px] !px-5 !text-xs sm:!text-sm"
          />
        </div>
      </form>
    </GlassCard>
  );
}
