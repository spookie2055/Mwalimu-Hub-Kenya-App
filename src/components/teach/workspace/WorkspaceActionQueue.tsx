import { AlertTriangle, ArrowRight, CheckCircle2, Info, Sparkles } from 'lucide-react';
import { GlassCard, Pill } from '../../ui';
import type { ActionableIntelligenceItem } from '../../../lib/workspaceIntelligence';

interface WorkspaceActionQueueProps {
  items: ReadonlyArray<ActionableIntelligenceItem>;
  onAction: (item: ActionableIntelligenceItem) => void;
  onAskWafula: () => void;
}

export function WorkspaceActionQueue({
  items,
  onAction,
  onAskWafula,
}: WorkspaceActionQueueProps) {
  return (
    <section className="space-y-3" aria-label="Actionable intelligence queue">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Action Queue
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Identify · Understand · Recommend · Act · Follow up · Evaluate (teacher approval required)
          </p>
        </div>

        <button
          type="button"
          onClick={onAskWafula}
          className="btn-tonal !min-h-[42px] !px-3.5 text-xs shrink-0"
        >
          <Sparkles className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
          <span>Draft with Wafula</span>
        </button>
      </div>

      {items.length === 0 ? (
        <GlassCard padding="md" className="flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-[var(--mh-ee)] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              No urgent class alerts right now
            </p>
            <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
              All recorded assessments, marks, and planner dates look clear for this class.
            </p>
          </div>
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const tone =
              item.severity === 'high' ? 'be' : item.severity === 'medium' ? 'ae' : 'me';
            const Icon =
              item.severity === 'high' || item.severity === 'medium' ? AlertTriangle : Info;
            return (
              <GlassCard key={item.id} padding="md" className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className={`h-9 w-9 rounded-[12px] inline-flex items-center justify-center shrink-0 ${
                        item.severity === 'high'
                          ? 'bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                          : item.severity === 'medium'
                          ? 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]'
                          : 'bg-[var(--mh-me-bg)] text-[var(--mh-me)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug break-words">
                        {item.identify}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5">
                        Source: {item.sourceRef}
                      </p>
                    </div>
                  </div>
                  <Pill tone={tone}>
                    {item.severity === 'high' ? 'Priority' : item.severity === 'medium' ? 'Attention' : 'Info'}
                  </Pill>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-[12px] bg-[var(--mh-bg)]/80 px-3 py-2 border border-[var(--mh-line)]">
                    <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Understand:{' '}
                    </span>
                    <span className="font-semibold text-[var(--mh-muted)]">{item.understand}</span>
                  </div>
                  <div className="rounded-[12px] bg-[var(--mh-bg)]/80 px-3 py-2 border border-[var(--mh-line)]">
                    <span className="font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Recommend:{' '}
                    </span>
                    <span className="font-semibold text-[var(--mh-muted)]">{item.recommend}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] font-semibold text-[var(--mh-muted)] min-w-0 flex-1">
                    Follow up: {item.followUpHint} · Evaluate: {item.evaluateMetric}
                  </p>
                  <button
                    type="button"
                    onClick={() => onAction(item)}
                    className="btn-primary !min-h-[40px] !px-3.5 !text-xs !rounded-[12px] shrink-0"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </section>
  );
}
