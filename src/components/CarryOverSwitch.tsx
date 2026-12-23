"use client";

import { useState, useTransition } from "react";

import { setCarryOver } from "@/lib/actions";
import { cx, focusRing } from "@/components/ui";

// Chip for the carry-over (on/off) in the head of the Monatsgrundlage. The
// text says where the rest goes (Edu's pick, 2026-12-23).
//
// The chip flips at once and saving follows in a transition; otherwise it
// would hang in the old state for a moment although it was already tapped.
// `enabled` is the value from the DB and only the start value: from the first
// tap on, local state leads.
export function CarryOverSwitch({ enabled }: { enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !on;
    setOn(next);
    startTransition(() => {
      setCarryOver(next);
    });
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      disabled={pending}
      className={cx(
        "inline-flex min-h-11 items-center gap-2 rounded-full pr-4 pl-3 text-callout font-semibold text-ink",
        "transition-colors duration-(--motion-fast) ease-standard disabled:opacity-60",
        on ? "bg-sunken" : "bg-surface",
        focusRing,
      )}
    >
      {/* The track; its knob moves with translate-x. */}
      <span
        aria-hidden
        className={cx("relative h-4 w-7 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-line")}
      >
        <span
          className={cx(
            "absolute top-0.5 left-0.5 h-3 w-3 rounded-full bg-surface shadow-sm transition-transform motion-reduce:transition-none",
            on ? "translate-x-3" : "translate-x-0",
          )}
        />
      </span>
      Rest in Folgemonat mitnehmen
    </button>
  );
}
