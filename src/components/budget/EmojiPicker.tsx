"use client";

import { useState, useTransition } from "react";

import { setColumnEmoji } from "@/lib/actions";
import { cx, focusRing } from "@/components/ui";

import { EmojiGrid } from "./EmojiGrid";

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
      {open && <EmojiGrid value={current} onChoose={choose} className="order-last mt-2" />}
    </>
  );
}
