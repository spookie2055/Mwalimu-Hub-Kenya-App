import { GlassCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';

interface WorkspaceSkeletonProps {
  title: string;
  subtitle: string;
}

export function WorkspaceSkeleton({ title, subtitle }: WorkspaceSkeletonProps) {
  const { profile } = useAuth();

  if (!profile) return null;

  const assignedGrades = profile.assign ? Object.keys(profile.assign) : [];

  return (
    <section className="space-y-6">
      <div className="border-b border-[var(--mh-line)] pb-5">
        <p className="mh-label !text-[var(--mh-primary)] mb-1">
          {profile.role === 'student' ? 'Learner Portal' : 'Educator Workspace'}
        </p>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)] text-balance">
          {title}
        </h2>
        <p className="mt-1.5 text-sm font-semibold text-[var(--mh-muted)] max-w-2xl">
          {subtitle}
        </p>
      </div>

      <GlassCard padding="lg" className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Signed in as {profile.name || profile.username}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
            <span>@{profile.username}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{profile.role}</span>
            {profile.trole && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{profile.trole} teacher</span>
              </>
            )}
            {profile.cgrade && (
              <>
                <span aria-hidden="true">·</span>
                <span>{profile.cgrade}</span>
              </>
            )}
            {assignedGrades.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{assignedGrades.length} assigned grade{assignedGrades.length === 1 ? '' : 's'}</span>
              </>
            )}
          </div>
        </div>

        <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed max-w-xl">
          This workspace shell is connected to your school account and ready for CBC modules.
        </p>
      </GlassCard>
    </section>
  );
}
