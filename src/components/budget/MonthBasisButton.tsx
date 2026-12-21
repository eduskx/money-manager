"use client";

import Link from "next/link";
import { useEffect } from "react";

import { IconLayers } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";
import { MONTH_BASIS_SEEN_ATTR, MONTH_BASIS_SEEN_KEY } from "@/lib/month-basis-hint";

/**
 * Round button beside the "Monat" heading that opens the Monatsgrundlage
 * (the template, route /dashboard/vorlage). First it says what it is (icon +
 * "Monatsgrundlage"); once it was opened, the label slides away and only the
 * icon stays (P3, Edu's pick, 2026-12-21). See month-basis-hint.ts.
 */
export function MonthBasisButton() {
  useEffect(() => {
    // Back from the Monatsgrundlage by client navigation: collapse now, with
    // the transition. On a hard load the inline script already did it.
    try {
      if (localStorage.getItem(MONTH_BASIS_SEEN_KEY)) {
        document.documentElement.setAttribute(MONTH_BASIS_SEEN_ATTR, "");
      }
    } catch {
      // Storage blocked: the label simply stays.
    }
  }, []);

  function remember() {
    try {
      localStorage.setItem(MONTH_BASIS_SEEN_KEY, "1");
    } catch {
      // Storage blocked: nothing to remember.
    }
  }

  return (
    <Link
      href="/dashboard/vorlage"
      onClick={remember}
      aria-label="Monatsgrundlage"
      title="Monatsgrundlage: Grundlage für jeden neuen Monat"
      className={cx(
        "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-surface px-3 text-accent shadow-sm",
        "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
        focusRing,
      )}
    >
      <IconLayers className="h-5 w-5 shrink-0" />
      <span
        aria-hidden
        className={cx(
          "ml-2 max-w-40 overflow-hidden whitespace-nowrap text-callout font-bold opacity-100",
          "transition-[max-width,margin,opacity] duration-(--motion-slow) ease-standard",
          "in-data-month-basis-seen:ml-0 in-data-month-basis-seen:max-w-0 in-data-month-basis-seen:opacity-0",
        )}
      >
        Monatsgrundlage
      </span>
    </Link>
  );
}
