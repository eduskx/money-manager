import type { Period } from "@/lib/analytics";
import { formatEuroWhole } from "@/lib/format";
import { cx } from "@/components/ui";

import { barLabel, isDense } from "./History";

/**
 * One bar per period for a single category, the Richtwert as a dashed
 * line. Bars above the Richtwert are amber (`warning`, never red); the
 * running period is lighter because it is not over yet.
 */
export function CategoryBars({
  periods,
  values,
  estimate,
  unit,
}: {
  periods: Period[];
  values: number[];
  estimate: number | null;
  unit: string;
}) {
  const max = Math.max(...values, estimate ?? 0, 1);
  const dense = isDense(periods);
  return (
    <figure className="mt-6">
      <figcaption className="sr-only">
        {periods.map((p, i) => `${p.label}: ${formatEuroWhole(values[i])}`).join(", ")}
        {estimate !== null && `. Richtwert ${formatEuroWhole(estimate)} ${unit}`}
      </figcaption>
      <div aria-hidden className={cx("relative flex h-40 items-end", dense ? "gap-1" : "gap-2")}>
        {estimate !== null && estimate > 0 && (
          <i
            className="absolute inset-x-0 z-10 block border-t-2 border-dashed border-ink/35"
            style={{ bottom: `${(estimate / max) * 100}%` }}
          />
        )}
        {periods.map((p, i) => {
          const over = estimate !== null && values[i] > estimate;
          return (
            <div key={p.key} className="flex h-full min-w-0 flex-1 items-end">
              <i
                className={cx(
                  "block w-full rounded-[10px]",
                  over ? "bg-warning" : "bg-accent",
                  p.running && "opacity-45",
                )}
                style={{ height: `${Math.max((values[i] / max) * 100, values[i] > 0 ? 3 : 0)}%` }}
              />
            </div>
          );
        })}
      </div>
      <div aria-hidden className={cx("mt-2 flex", dense ? "gap-1" : "gap-2")}>
        {periods.map((p) => (
          <span key={p.key} className="min-w-0 flex-1 text-center text-caption text-muted tabular-nums">
            {barLabel(p, dense)}
          </span>
        ))}
      </div>
      {estimate !== null && (
        <p className="mt-3 text-caption text-muted">
          <span aria-hidden>- - - </span>Richtwert {formatEuroWhole(estimate)} · darüber in Bernstein
        </p>
      )}
    </figure>
  );
}
