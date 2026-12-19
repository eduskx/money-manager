"use client";

import { useState, useTransition } from "react";

import { setColumnEmoji } from "@/lib/actions";
import { CATEGORY_EMOJIS } from "@/lib/emoji";
import { cx, focusRing } from "@/components/ui";

/**
 * The category's emoji (Start rows, Budget tile). A tap on the icon opens
 * a grid of choices right below it; "Standard" goes back to the default icon.
 */
export function EmojiPicker({
  columnId,
  emoji,
  fallback,
}: {
  columnId: string;
  emoji: string | null;
  fallback: string;
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(emoji);
  const [, startTransition] = useTransition();

  function choose(next: string | null) {
    setCurrent(next);
    setOpen(false);
    const fd = new FormData();
    fd.set("id", columnId);
    fd.set("emoji", next ?? "");
    startTransition(() => setColumnEmoji(fd));
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Symbol ändern, jetzt ${current ?? "Standard"}`}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-[20px]",
          focusRing,
        )}
      >
        <span aria-hidden>{current ?? fallback}</span>
      </button>
      {open && (
        <div
          role="radiogroup"
          aria-label="Symbol"
          className="order-last mt-2 grid w-full grid-cols-6 gap-1.5 rounded-tile bg-sunken p-2"
        >
          {CATEGORY_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={e === current}
              aria-label={e}
              onClick={() => choose(e)}
              className={cx(
                "grid aspect-square min-h-11 place-items-center rounded-field text-[22px]",
                e === current
                  ? "bg-accent/20 ring-2 ring-accent"
                  : "hover:bg-surface",
                focusRing,
              )}
            >
              {e}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={current === null}
            onClick={() => choose(null)}
            className={cx(
              "col-span-6 min-h-11 rounded-field text-callout font-semibold text-accent hover:bg-surface",
              focusRing,
            )}
          >
            Standard
          </button>
        </div>
      )}
    </>
  );
}
