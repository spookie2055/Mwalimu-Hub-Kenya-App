import { useMemo } from 'react';
import { Bell, CheckCircle2, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { isDosOrHeadApprover, type ProjectMoneyRequestDoc } from '../../lib/projectFees';
import { GlassCard } from '../ui';

export function ProjectRequestNoticeCard() {
  const { profile } = useAuth();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: rawRequestDocs } = useDocs<Record<string, unknown>>('project_requests');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const isApprover = isDosOrHeadApprover(profile, settingsDoc?.body);

  const requests = useMemo(
    () =>
      rawRequestDocs
        .map((d) => d.body as unknown as ProjectMoneyRequestDoc)
        .filter((r) => Boolean(r?.id && r?.title)),
    [rawRequestDocs]
  );

  const pendingCount = useMemo(
    () => (isApprover ? requests.filter((r) => r.status === 'pending').length : 0),
    [isApprover, requests]
  );

  const myApprovedReady = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.requestedById === profile?.id &&
          r.status === 'approved' &&
          !r.smsSentAt
      ),
    [requests, profile?.id]
  );

  if (pendingCount === 0 && myApprovedReady.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {pendingCount > 0 && (
        <Link to="/teach/projects" className="block">
          <GlassCard padding="sm" className="flex items-center justify-between gap-3 border border-[var(--mh-ae)]/35 hover:opacity-95 transition-opacity">
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-xl bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] inline-flex items-center justify-center shrink-0">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  {pendingCount} project money request{pendingCount === 1 ? '' : 's'} pending approval
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Review attachment and approve or decline.
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
          </GlassCard>
        </Link>
      )}

      {myApprovedReady.length > 0 && (
        <Link to="/teach/projects" className="block">
          <GlassCard padding="sm" className="flex items-center justify-between gap-3 border border-[var(--mh-ee)]/35 hover:opacity-95 transition-opacity">
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-xl bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] inline-flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Greenlight! {myApprovedReady.length} project request{myApprovedReady.length === 1 ? '' : 's'} approved
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                  Tap to send bulk SMS with the parent payment link.
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
          </GlassCard>
        </Link>
      )}
    </div>
  );
}
