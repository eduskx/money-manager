"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { cx } from "@/components/ui";

/**
 * The tappable tile of the Budget tab (expense columns, Einnahmen, Rücklagen).
 * A tap opens the tile's bottom sheet.
 *
 * It is an <a role="button">, not a <button>: viewers see the budget inside a
 * disabled <fieldset> (ReadOnlyScope), which disables every button in it. A
 * link is not a form control, so viewers can still open the sheet and read the
 * entries, while the fields in the sheet stay disabled for them.
 */
export function TileTrigger({
  anchor,
  label,
  onOpen,
  className,
  bare = false,
  describedBy,
  children,
}: {
  /** Fragment for the href, e.g. "spalte-abc". */
  anchor: string;
  /** Accessible name: what the tile says, plus what a tap does. */
  label: string;
  onOpen: () => void;
  className?: string;
  /** Only the link behavior, the caller styles it (Start rows). */
  bare?: boolean;
  /** Id of a hint, e.g. how to move the tile. */
  describedBy?: string;
  children: ReactNode;
}) {
  function open(e: MouseEvent | KeyboardEvent) {
    e.preventDefault();
    onOpen();
  }

  return (
    <a
      href={`#${anchor}`}
      role="button"
      aria-haspopup="dialog"
      aria-label={label}
      aria-describedby={describedBy}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === " ") open(e);
      }}
      className={bare ? className : cx(
        "flex min-w-0 flex-col rounded-tile border border-line bg-surface p-4 text-ink shadow-sm",
        "transition duration-(--motion-fast) ease-standard hover:border-accent/60",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        // Scaling is its press state; a lifted tile must not fade (globals.css).
        "active:scale-[0.98] active:opacity-100 motion-reduce:active:scale-100",
        className,
      )}
    >
      {children}
    </a>
  );
}
