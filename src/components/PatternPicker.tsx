"use client";

import { useState, useSyncExternalStore } from "react";

import { IconCheck, IconChevronRight } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";
import {
  DEFAULT_PATTERN,
  isPattern,
  PATTERN_LABELS,
  PATTERN_TARGETS,
  PATTERNS,
  type Pattern,
  type PatternTarget,
} from "@/lib/patterns";

// The pattern is external state (an attribute on <html>, set by the inline
// script before React runs), so it is read like the theme in ThemeToggle:
// useSyncExternalStore with a MutationObserver, no effect, no mismatch.
function store(target: PatternTarget) {
  const { attribute, storageKey } = PATTERN_TARGETS[target];
  return {
    subscribe(onChange: () => void) {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: [attribute] });
      return () => observer.disconnect();
    },
    getSnapshot(): Pattern {
      const value = document.documentElement.getAttribute(attribute);
      return isPattern(value) ? value : DEFAULT_PATTERN;
    },
    apply(next: Pattern) {
      const root = document.documentElement;
      if (next === DEFAULT_PATTERN) root.removeAttribute(attribute);
      else root.setAttribute(attribute, next);
      try {
        if (next === DEFAULT_PATTERN) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, next);
      } catch {
        // localStorage can be blocked: the choice then lasts for this page only.
      }
    },
  };
}

const STORES = { canvas: store("canvas"), card: store("card") };

function getServerSnapshot(): Pattern {
  return DEFAULT_PATTERN;
}

const COPY: Record<PatternTarget, { row: string; title: string; hint: string }> = {
  canvas: { row: "Hintergrund", title: "Hintergrund", hint: "Gilt nur auf diesem Gerät." },
  card: {
    row: "Muster der Karte",
    title: "Muster der Karte",
    hint: "Für die große Karte auf Start. Gilt nur auf diesem Gerät.",
  },
};

/** Profil row plus the sheet that picks a pattern for the canvas or the Start card. */
export function PatternPicker({ target = "canvas" }: { target?: PatternTarget }) {
  const { subscribe, getSnapshot, apply } = STORES[target];
  const copy = COPY[target];
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx("flex min-h-11 w-full items-center justify-between gap-3 text-left text-body", focusRing)}
      >
        <span>{copy.row}</span>
        <span className="flex items-center gap-1 text-muted">
          {PATTERN_LABELS[current]}
          <IconChevronRight className="h-4 w-4 text-faint" />
        </span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={copy.title}>
        <p className="mx-1 text-callout text-muted">{copy.hint}</p>
        <div role="radiogroup" aria-label={copy.title} className="mt-4 grid grid-cols-3 gap-3 pb-2">
          {PATTERNS.map((p) => {
            const active = p === current;
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => apply(p)}
                className={cx("group flex min-w-0 flex-col items-center gap-1.5 rounded-tile", focusRing)}
              >
                <span
                  className={cx(
                    "relative block aspect-square w-full overflow-hidden rounded-tile border transition-colors duration-(--motion-fast)",
                    target === "card" ? "bg-accent" : "bg-canvas",
                    active ? "border-accent ring-2 ring-accent" : "border-line group-hover:border-faint",
                  )}
                >
                  {p !== DEFAULT_PATTERN && (
                    <span
                      aria-hidden
                      data-pattern={p}
                      className={cx("pattern-swatch absolute inset-0", target === "card" && "pattern-swatch-card")}
                    />
                  )}
                  {active && (
                    <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-on-accent">
                      <IconCheck className="h-3.5 w-3.5" />
                    </span>
                  )}
                </span>
                <span className={cx("max-w-full truncate text-caption", active ? "font-bold text-ink" : "text-muted")}>
                  {PATTERN_LABELS[p]}
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
