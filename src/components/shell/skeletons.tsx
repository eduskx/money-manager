import { Skeleton, SkeletonScreen } from "@/components/ui";

// Skeleton screens for the loading.tsx files. They copy the rough shape of
// each page (header, title, cards), so the layout does not jump when the
// real content streams in. Mostly visible on the first load after idle.

/** Household name and avatar; the month chip has its own row on phones. */
function HeaderSkeleton({ monthChip = false }: { monthChip?: boolean }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-h-12 flex-1 items-center">
        <Skeleton className="h-7 w-32" />
      </div>
      {monthChip && <Skeleton className="order-last h-11 w-full rounded-full lg:order-none lg:w-[182px]" />}
      <Skeleton className="h-11 w-11 rounded-full" />
    </div>
  );
}

/** The Monat tab: hero card and inbox row, the "Monat" section, the category tiles. */
export function MonthSkeleton() {
  return (
    <SkeletonScreen className="mx-auto max-w-[1100px]">
      <HeaderSkeleton monthChip />
      <div className="mt-7 grid grid-cols-1 gap-x-6 gap-y-5 lg:mt-6 lg:grid-cols-2 lg:items-start">
        <div>
          <Skeleton className="h-[293px] rounded-[32px]" />
          <Skeleton className="mt-5 h-[63px] rounded-card" />
        </div>
        <div>
          <div className="mb-3 flex h-11 items-center justify-between gap-3">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-11 w-11 rounded-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-[198px]" />
            <Skeleton className="h-[198px]" />
          </div>
          <Skeleton className="mt-3 h-[78px]" />
        </div>
        <div className="mt-2 lg:col-span-2">
          <Skeleton className="h-5 w-24" />
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Skeleton className="h-[207px]" />
            <Skeleton className="h-[207px]" />
          </div>
        </div>
      </div>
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
