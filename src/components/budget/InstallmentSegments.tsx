import { cx } from "@/components/ui";

/** One segment per installment: earlier ones filled, the current one half until it is paid. */
export function InstallmentSegments({
  number,
  count,
  paid = false,
  className,
}: {
  number: number;
  count: number;
  /** The current one is paid already. */
  paid?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cx("flex", count > 36 ? "gap-px" : "gap-1", className)}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cx(
            "h-1.5 min-w-0 flex-1 rounded-full",
            i < number - 1 || (i === number - 1 && paid) ? "bg-accent" : i === number - 1 ? "bg-accent/45" : "bg-line",
          )}
        />
      ))}
    </span>
  );
}
