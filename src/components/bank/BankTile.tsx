import { cx } from "@/components/ui";

/**
 * The bank's initials on a rounded tile. No brand colors: the app only
 * knows color roles, and a bank logo would be someone else's trademark.
 */
export function BankTile({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-caption font-extrabold tracking-tight text-ink",
        className,
      )}
    >
      {initials}
    </span>
  );
}
