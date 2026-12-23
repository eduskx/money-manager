import { formatEuroWhole } from "@/lib/format";
import { longMonth, type YearMonth } from "@/lib/installments";
import { SHORT_MONTHS } from "@/lib/recurrence";
import { Card, cx } from "@/components/ui";

/** "So viel zahlst du im Monat": one bar per month, this one dark, until nothing is left. */
export function InstallmentLoad({ months }: { months: (YearMonth & { total: number })[] }) {
  const max = Math.max(...months.map((m) => m.total), 1);
  return (
    <Card className="mt-4">
      <figure>
        <figcaption className="text-callout text-muted">
          So viel zahlst du im Monat
          <span className="sr-only">: {months.map((m) => `${longMonth(m)} ${formatEuroWhole(m.total)}`).join(", ")}</span>
        </figcaption>
        <div aria-hidden className="mt-4 flex gap-2">
          {months.map((m, i) => (
            <div key={`${m.year}-${m.month}`} className="min-w-0 flex-1 text-center">
              <div className="flex h-28 flex-col justify-end">
                <span className="mb-1 text-caption font-bold tabular-nums">{Math.round(m.total)}</span>
                <i
                  className={cx("block min-h-0.5 rounded-[9px] bg-accent", i > 0 && "opacity-50")}
                  style={{ height: `${(m.total / max) * 75}%` }}
                />
              </div>
              <span className={cx("mt-1.5 block text-caption", i === 0 ? "font-bold text-ink" : "text-muted")}>
                {SHORT_MONTHS[m.month - 1]}
              </span>
            </div>
          ))}
        </div>
      </figure>
    </Card>
  );
}
