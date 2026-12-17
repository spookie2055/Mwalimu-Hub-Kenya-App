import type { LucideIcon } from 'lucide-react';
import { EmptyState } from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';

export function LearnCardSkeleton({ rows = 3 }: { rows?: number }) {
  return <Skeleton variant="listRow" count={rows} />;
}

export function LearnEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return <EmptyState icon={icon} title={title} description={description} action={action} />;
}
