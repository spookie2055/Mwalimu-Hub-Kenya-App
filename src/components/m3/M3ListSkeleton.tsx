import { Skeleton } from '../ui/Skeleton';

export function M3ListSkeleton({
  rows = 5,
}: {
  rows?: number;
  showAvatar?: boolean;
}) {
  return <Skeleton variant="listRow" count={rows} />;
}

export function M3CardGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading items" className="m3-tile-grid">
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="glass p-4 space-y-3">
          <div className="skeleton h-2.5 w-16 !rounded-full" />
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-3 w-full" />
          <div className="skeleton h-3 w-2/3" />
          <div className="pt-2 flex gap-2">
            <div className="skeleton h-10 flex-1 !rounded-[14px]" />
            <div className="skeleton h-10 w-20 !rounded-[14px]" />
          </div>
        </div>
      ))}
    </div>
  );
}
