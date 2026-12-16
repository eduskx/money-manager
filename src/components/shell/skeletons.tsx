import { Skeleton, SkeletonScreen } from "@/components/ui";

// Skeleton screens for the loading.tsx files. They copy the rough shape of
// each page (header, title, cards), so the layout does not jump when the
// real content streams in. Mostly visible on the first load after idle.

function HeaderSkeleton() {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-8 w-14 rounded-full" />
        <Skeleton className="h-7 w-32" />
      </div>
      <Skeleton className="h-11 w-11 rounded-full" />
    </div>
  );
}

export function StartSkeleton() {
  return (
    <SkeletonScreen className="mx-auto max-w-[1100px]">
      <HeaderSkeleton />
      <Skeleton className="mx-auto mt-5 h-[240px] w-[240px] rounded-full" />
      <div className="mt-5 grid grid-cols-3 gap-2">
        <Skeleton className="h-[66px]" />
        <Skeleton className="h-[66px]" />
        <Skeleton className="h-[66px]" />
      </div>
      <Skeleton className="mt-6 h-6 w-24" />
      <Skeleton className="mt-3 h-48 rounded-card" />
    </SkeletonScreen>
  );
}

export function PageSkeleton({ wide = false }: { wide?: boolean }) {
  return (
    <SkeletonScreen className={wide ? "mx-auto max-w-[1600px]" : "mx-auto max-w-[1100px]"}>
      <HeaderSkeleton />
      <Skeleton className="mt-6 h-9 w-40" />
      <Skeleton className="mt-2 h-4 w-56" />
      <div className="mt-6 grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-40 rounded-card" />
        <Skeleton className="h-40 rounded-card" />
        <Skeleton className="h-40 rounded-card lg:col-span-2" />
      </div>
    </SkeletonScreen>
  );
}
