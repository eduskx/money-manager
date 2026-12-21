"use client";

import { useState, type ReactNode } from "react";

import { IconInfo } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";

/**
 * The ⓘ next to the Vorlage title (variant V2): the explanation lives in a
 * sheet instead of a wall of text above the budget. Deliberately without a
 * background (Edu's wish), just the icon on the canvas.
 */
export function TemplateInfoButton({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Wie funktioniert die Monatsgrundlage?"
        onClick={() => setOpen(true)}
        className={cx(
          "grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted",
          "transition-colors duration-(--motion-fast) ease-standard hover:text-ink",
          focusRing,
        )}
      >
        <IconInfo className="h-6 w-6" />
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="So funktioniert die Monatsgrundlage"
      >
        <div className="mx-1 space-y-3 text-body text-muted">{children}</div>
      </Sheet>
    </>
  );
}
