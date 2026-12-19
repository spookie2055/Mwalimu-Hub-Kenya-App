import { useMemo, useState } from 'react';
import { BookMarked, RotateCcw, Save, SlidersHorizontal } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { saveDoc } from '../../lib/docs';
import {
  MINISTRY_KICD_DEFAULTS,
  getSchoolKicdAllocations,
  type KicdLevelKey,
} from '../../lib/kicdCurriculum';
import { Accordion, GlassCard, SaveButton } from '../ui';

interface ExtraSchoolSettingsCardProps {
  settingsBody: Record<string, unknown> | null | undefined;
  onSaved?: () => void;
}

export function ExtraSchoolSettingsCard({ settingsBody, onSaved }: ExtraSchoolSettingsCardProps) {
  const { showSuccess, showError } = useToast();
  const existingExamOpts = (settingsBody?.examOpts ?? {}) as Record<string, unknown>;
  const existingFeesOpts = (settingsBody?.feesOpts ?? {}) as Record<string, unknown>;

  const [meritDisplayMode, setMeritDisplayMode] = useState<'names' | 'adm'>(
    existingExamOpts.meritDisplayMode === 'adm' ? 'adm' : 'names'
  );
  const [learnersCanSeeFees, setLearnersCanSeeFees] = useState<boolean>(
    Boolean(existingFeesOpts.learnersCanSeeFees)
  );
  const [paymentInstructions, setPaymentInstructions] = useState<string>(
    String(existingFeesOpts.paymentInstructions ?? '')
  );

  const initialAlloc = useMemo(
    () => getSchoolKicdAllocations(settingsBody),
    [settingsBody]
  );
  const [allocations, setAllocations] = useState(initialAlloc);
  const [seniorSubjectInput, setSeniorSubjectInput] = useState('');
  const [seniorLessonsInput, setSeniorLessonsInput] = useState('4');
  const [saving, setSaving] = useState(false);

  const handleResetMinistry = () => {
    setAllocations({
      lower_primary: { ...MINISTRY_KICD_DEFAULTS.lower_primary, subjects: { ...MINISTRY_KICD_DEFAULTS.lower_primary.subjects } },
      upper_primary: { ...MINISTRY_KICD_DEFAULTS.upper_primary, subjects: { ...MINISTRY_KICD_DEFAULTS.upper_primary.subjects } },
      junior_school: { ...MINISTRY_KICD_DEFAULTS.junior_school, subjects: { ...MINISTRY_KICD_DEFAULTS.junior_school.subjects } },
      senior_school: { ...MINISTRY_KICD_DEFAULTS.senior_school, subjects: {} },
    });
    showSuccess('Reset allocations to Ministry/KICD defaults (save to apply).');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveDoc('school/settings', {
        kicdAllocations: allocations,
        examOpts: {
          ...existingExamOpts,
          meritDisplayMode,
        },
        feesOpts: {
          ...existingFeesOpts,
          learnersCanSeeFees,
          paymentInstructions: paymentInstructions.trim(),
        },
      });
      showSuccess('KICD, merit list & fees settings saved.');
      onSaved?.();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const renderLevelEditor = (key: KicdLevelKey) => {
    const lvl = allocations[key];
    const entries = Object.entries(lvl.subjects);
    return (
      <div key={key} className="space-y-2 rounded-[14px] border border-[var(--mh-line)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {lvl.label} ({lvl.grades})
            </p>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
              {key === 'senior_school' && !lvl.configured
                ? 'Set the senior school allocation in Settings'
                : `${lvl.lessonMinutes} min/lesson · ${entries.reduce((s, [, v]) => s + v, 0)} lessons/week incl. PPI`}
            </p>
          </div>
          <label className="text-[11px] font-bold flex items-center gap-1">
            Min/lesson:
            <input
              type="number"
              min={20}
              max={60}
              value={lvl.lessonMinutes}
              onChange={(e) =>
                setAllocations((prev) => ({
                  ...prev,
                  [key]: { ...prev[key], lessonMinutes: Number(e.target.value) || prev[key].lessonMinutes },
                }))
              }
              className="w-14 mh-input !min-h-[30px] text-center text-xs font-mono"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {entries.map(([subj, count]) => (
            <div key={subj} className="flex items-center justify-between gap-2 text-xs bg-[var(--mh-bg)]/55 rounded-[10px] px-2.5 py-1.5">
              <span className="font-semibold truncate">{subj}</span>
              <input
                type="number"
                min={1}
                max={12}
                value={count}
                onChange={(e) =>
                  setAllocations((prev) => ({
                    ...prev,
                    [key]: {
                      ...prev[key],
                      configured: true,
                      subjects: {
                        ...prev[key].subjects,
                        [subj]: Math.max(1, Number(e.target.value) || 1),
                      },
                    },
                  }))
                }
                className="w-12 mh-input !min-h-[28px] text-center text-xs font-mono"
              />
            </div>
          ))}
        </div>

        {key === 'senior_school' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              value={seniorSubjectInput}
              onChange={(e) => setSeniorSubjectInput(e.target.value)}
              placeholder="Add Senior School subject..."
              className="mh-input !min-h-[34px] text-xs flex-1 min-w-[140px]"
            />
            <input
              type="number"
              min={1}
              max={12}
              value={seniorLessonsInput}
              onChange={(e) => setSeniorLessonsInput(e.target.value)}
              className="mh-input !min-h-[34px] text-xs w-16 font-mono text-center"
            />
            <button
              type="button"
              onClick={() => {
                if (!seniorSubjectInput.trim()) return;
                setAllocations((prev) => ({
                  ...prev,
                  senior_school: {
                    ...prev.senior_school,
                    configured: true,
                    subjects: {
                      ...prev.senior_school.subjects,
                      [seniorSubjectInput.trim()]: Math.max(1, Number(seniorLessonsInput) || 4),
                    },
                  },
                }));
                setSeniorSubjectInput('');
              }}
              className="btn-tonal !min-h-[34px] !px-3 text-xs"
            >
              Add
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <GlassCard padding="md" className="space-y-3">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
        <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          KICD Lessons, Merit Display &amp; Fees Privacy
        </h3>
      </div>

      <Accordion
        items={[
          {
            id: 'merit-fees',
            title: 'Merit list display & learner fee balance',
            subtitle: 'Names vs admission numbers only · Learner fee visibility',
            content: (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="mh-label block mb-1">Merit list shows</label>
                  <select
                    value={meritDisplayMode}
                    onChange={(e) => setMeritDisplayMode(e.target.value === 'adm' ? 'adm' : 'names')}
                    className="mh-input w-full"
                  >
                    <option value="names">Names</option>
                    <option value="adm">Admission numbers only</option>
                  </select>
                </div>

                <label className="flex items-start justify-between gap-3 cursor-pointer py-2">
                  <div>
                    <p className="font-bold text-sm text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Learners can see their fee balance
                    </p>
                    <p className="text-[var(--mh-muted)] font-semibold">
                      When enabled, learners get a read-only view of their own balance and statement only.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={learnersCanSeeFees}
                    onChange={(e) => setLearnersCanSeeFees(e.target.checked)}
                    className="h-5 w-5 accent-[#0d1b5e] mt-0.5 shrink-0"
                  />
                </label>

                <div>
                  <label className="mh-label block mb-1">Fee payment instructions (used in reminders)</label>
                  <input
                    value={paymentInstructions}
                    onChange={(e) => setPaymentInstructions(e.target.value)}
                    placeholder="e.g. Paybill 522522, Account: Admission No."
                    className="mh-input w-full"
                  />
                </div>
              </div>
            ),
          },
          {
            id: 'kicd-alloc',
            title: 'KICD lessons per week & lesson length',
            subtitle: 'Lower Primary (30m/31) · Upper (35m/35) · Junior (40m/41) · Senior School',
            content: (
              <div className="space-y-3">
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleResetMinistry}
                    className="btn-tonal !min-h-[34px] !px-3 text-xs inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset to Ministry default
                  </button>
                </div>
                {(['lower_primary', 'upper_primary', 'junior_school', 'senior_school'] as KicdLevelKey[]).map(
                  renderLevelEditor
                )}
              </div>
            ),
          },
        ]}
      />

      <div className="flex justify-end pt-1">
        <SaveButton
          saving={saving}
          idleLabel="Save KICD & fees settings"
          savingLabel="Saving..."
          icon={<Save className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleSave()}
        />
      </div>
    </GlassCard>
  );
}
