"use client";

import { CATEGORY_EMOJIS } from "@/lib/emoji";
import { cx, focusRing } from "@/components/ui";

/** The emoji choices of a category; "Standard" (null) is the default icon. */
export function EmojiGrid({
  value,
  onChoose,
  className,
}: {
  value: string | null;
  onChoose: (next: string | null) => void;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Symbol"
      className={cx("grid w-full grid-cols-6 gap-1.5 rounded-tile bg-sunken p-2", className)}
    >
      {CATEGORY_EMOJIS.map((e) => (
        <button
          key={e}
          type="button"
          role="radio"
          aria-checked={e === value}
          aria-label={e}
          onClick={() => onChoose(e)}
          className={cx(
            "grid aspect-square min-h-11 place-items-center rounded-field text-[22px]",
            e === value ? "bg-accent/20 ring-2 ring-accent" : "hover:bg-surface",
            focusRing,
          )}
        >
          {e}
        </button>
      ))}
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        onClick={() => onChoose(null)}
        className={cx(
          "col-span-6 min-h-11 rounded-field text-callout font-semibold text-accent hover:bg-surface",
          focusRing,
        )}
      >
        Standard
      </button>
    </div>
  );
}
