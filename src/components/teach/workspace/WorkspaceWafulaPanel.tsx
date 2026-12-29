import { useMemo, useState } from 'react';
import { Copy, Check, Lock, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router';
import { GlassCard, Pill } from '../../ui';
import {
  buildWorkspaceWafulaPrompt,
  WORKSPACE_WAFULA_TASKS,
  type WorkspaceWafulaTask,
} from '../../../lib/workspaceWafula';
import type { ClassPerformanceSnapshot } from '../../../lib/workspaceIntelligence';

interface WorkspaceWafulaPanelProps {
  grade: string;
  schoolName: string;
  snapshot: ClassPerformanceSnapshot;
  openInterventionCount: number;
  tuesdaySessionCount: number;
  cocurricularActivity?: string;
}

export function WorkspaceWafulaPanel({
  grade,
  schoolName,
  snapshot,
  openInterventionCount,
  tuesdaySessionCount,
  cocurricularActivity,
}: WorkspaceWafulaPanelProps) {
  const navigate = useNavigate();
  const [task, setTask] = useState<WorkspaceWafulaTask>('weekly_report');
  const [extraNotes, setExtraNotes] = useState('');
  const [copied, setCopied] = useState(false);

  const envelope = useMemo(
    () =>
      buildWorkspaceWafulaPrompt({
        task,
        grade,
        schoolName,
        snapshot,
        openInterventionCount,
        tuesdaySessionCount,
        cocurricularActivity,
        extraNotes,
      }),
    [task, grade, schoolName, snapshot, openInterventionCount, tuesdaySessionCount, cocurricularActivity, extraNotes]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(envelope.prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <GlassCard padding="md" className="space-y-3.5 border border-[var(--mh-primary)]/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-me-bg)] text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h4 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Wafula AI Class Assistant
            </h4>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
              Distinguishes recorded facts vs recommendations · teacher approval required
            </p>
          </div>
        </div>
        <Pill tone="ee">
          <Lock className="h-3 w-3 mr-1 inline" aria-hidden="true" />
          Counselling excluded
        </Pill>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1 block">
          <span className="mh-label block">Assistant task</span>
          <select value={task} onChange={(e) => setTask(e.target.value as WorkspaceWafulaTask)} className="w-full">
            {WORKSPACE_WAFULA_TASKS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 block">
          <span className="mh-label block">Extra non-confidential context</span>
          <input
            type="text"
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
            placeholder="Optional focus area (no counselling notes)"
            className="w-full"
          />
        </label>
      </div>

      <div className="rounded-[12px] bg-[var(--mh-bg)] border border-[var(--mh-line)] p-3 space-y-1.5 text-xs">
        <p className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
          Source citations: {envelope.sourceCitations.length > 0 ? envelope.sourceCitations.join(' · ') : 'None yet'}
        </p>
        {envelope.missingDataFlags.length > 0 && (
          <p className="font-semibold text-[var(--mh-ae)]">
            Missing data flagged: {envelope.missingDataFlags.join(' ')}
          </p>
        )}
        <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
          {envelope.privacyGuarantee}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={() => void handleCopy()} className="btn-tonal !min-h-[42px] !px-3.5 !text-xs">
          {copied ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>{copied ? 'Prompt copied' : 'Copy prompt'}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate(`/teach/wafula?prompt=${encodeURIComponent(envelope.prompt)}`)}
          className="btn-primary !min-h-[42px] !px-4 !text-xs"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Open in Wafula AI</span>
        </button>
      </div>
    </GlassCard>
  );
}
