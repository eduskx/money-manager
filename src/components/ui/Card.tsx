import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";

type CardProps = HTMLAttributes<HTMLDivElement> & {
  /** "md" = 18 px (default), "lg" = 24 px, "none" for edge-to-edge lists. */
  padding?: "none" | "md" | "lg";
};

const paddings = { none: "", md: "p-[18px]", lg: "p-6" } as const;

/**
 * The flat surface card of the design: 24 px radius, no border, no shadow.
 * Cards lie flat on the canvas; only floating elements get a shadow.
 */
export function Card({ padding = "md", className, ...rest }: CardProps) {
  return (
    <div
      className={cx(
        "min-w-0 rounded-card bg-surface text-ink",
        paddings[padding],
        className,
      )}
      {...rest}
    />
  );
}

type StatTileProps = {
  label: string;
  value: ReactNode;
  className?: string;
};

/** Small key-figure tile (Einnahmen · Ausgegeben · Verplant). */
export function StatTile({ label, value, className }: StatTileProps) {
  return (
    <div className={cx("min-w-0 rounded-tile bg-surface p-3", className)}>
      <div className="truncate text-caption text-muted">{label}</div>
      <div className="mt-1 truncate text-callout font-bold tabular-nums">
        {value}
      </div>
    </div>
  );
}
