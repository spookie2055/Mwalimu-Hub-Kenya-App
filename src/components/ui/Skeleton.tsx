type SkeletonVariant = 'listRow' | 'statTile' | 'subjectRow' | 'card';

interface SkeletonProps {
  variant?: SkeletonVariant;
  count?: number;
  className?: string;
}

export function Skeleton({
  variant = 'listRow',
  count = 4,
  className = '',
}: SkeletonProps) {
  if (variant === 'statTile') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading stats"
        className={`grid grid-cols-2 min-[760px]:grid-cols-4 gap-3 ${className}`.trim()}
      >
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="glass !rounded-[22px] p-4 space-y-3">
            <div className="skeleton h-10 w-10 !rounded-[14px]" />
            <div className="space-y-2">
              <div className="skeleton h-3 w-20" />
              <div className="skeleton h-8 w-16" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'subjectRow') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading subjects"
        className={`flex flex-col gap-[10px] ${className}`.trim()}
      >
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="glass !rounded-[20px] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <div className="skeleton h-4 w-36" />
                <div className="skeleton h-3 w-20" />
              </div>
              <div className="flex items-center gap-2">
                <div className="skeleton h-6 w-12" />
                <div className="skeleton h-6 w-14 !rounded-full" />
              </div>
            </div>
            <div className="skeleton h-1.5 w-full !rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div aria-busy="true" aria-label="Loading card" className={`space-y-3 ${className}`.trim()}>
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="glass !rounded-[24px] p-5 space-y-3 mh-pop-in"
            style={{ animationDelay: `${i * 70}ms` }}
          >
            <div className="skeleton h-4 w-1/3" />
            <div className="skeleton h-3 w-4/5" />
            <div className="skeleton h-3 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      aria-label="Loading list"
      className={`flex flex-col gap-[10px] ${className}`.trim()}
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="glass !rounded-[20px] min-h-[72px] px-3.5 py-2.5 flex items-center gap-3.5"
        >
          <div className="skeleton h-11 w-11 !rounded-full shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="skeleton h-4 w-2/5" />
            <div className="skeleton h-3 w-3/5" />
          </div>
          <div className="skeleton h-6 w-12 !rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}
