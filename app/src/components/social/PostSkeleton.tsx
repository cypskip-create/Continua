import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";

export function PostSkeleton() {
  return (
    <div className="border-b border-border/60 px-4 py-3.5 space-y-2.5">
      {/* Header row: avatar + author/handle + Follow pill */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Skeleton className="h-9 w-9 rounded-full shrink-0" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-2.5 w-20" />
          </div>
        </div>
        <Skeleton className="h-6 w-16 rounded-full shrink-0" />
      </div>
      {/* Full-width stacked body */}
      <div className="space-y-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-11/12" />
      </div>
      {/* Topic/ticker pill */}
      <div className="flex items-center gap-2 pt-0.5">
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      {/* 5-icon action bar */}
      <div className="flex items-center justify-between pt-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-3.5 w-9 rounded" />
        ))}
      </div>
    </div>
  );
}

export function PostSkeletonList({ count = 5 }: { count?: number }) {
  return (
    <SkeletonRegion label="Loading posts">
      {Array.from({ length: count }).map((_, i) => (
        <PostSkeleton key={i} />
      ))}
    </SkeletonRegion>
  );
}
