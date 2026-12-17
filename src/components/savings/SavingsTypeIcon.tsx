import type { SavingsAccountType } from "@/lib/savings-types";
import { IconLeaf, IconShield, IconTrend } from "@/components/icons";
import { cx } from "@/components/ui";

const ICONS = {
  TAGESGELD: IconLeaf,
  DEPOT: IconTrend,
  GOAL: IconShield,
} as const;

/** The type's icon on a soft accent square (overview tiles, type picker). */
export function SavingsTypeIcon({
  type,
  className,
}: {
  type: SavingsAccountType;
  className?: string;
}) {
  const Icon = ICONS[type];
  return (
    <span
      aria-hidden
      className={cx(
        "grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent/12 text-accent",
        className,
      )}
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}
