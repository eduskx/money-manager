"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { IconLayers } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";
import {
  MONTH_BASIS_COLLAPSE_DELAY_MS,
  MONTH_BASIS_COLLAPSED,
  MONTH_BASIS_OPENED,
  MONTH_BASIS_SEEN_ATTR,
  MONTH_BASIS_SEEN_KEY,
} from "@/lib/month-basis-hint";

// Storage can be blocked (private mode): then the label simply stays.
function readHint(): string | null {
  try {
    return localStorage.getItem(MONTH_BASIS_SEEN_KEY);
  } catch {
    return null;
  }
}

function writeHint(value: string) {
  try {
    localStorage.setItem(MONTH_BASIS_SEEN_KEY, value);
  } catch {
    // Nothing to remember.
  }
}

/**
 * Round button beside the "Monat" heading that opens the Monatsgrundlage
 * (the template, route /dashboard/vorlage). First it says what it is (icon +
 * "Monatsgrundlage"); back from the first visit the label slides away and only
 * the icon stays (P3, Edu's pick, 2026-12-21). See month-basis-hint.ts.
 */
export function MonthBasisButton() {
  const ref = useRef<HTMLAnchorElement>(null);

  // Back from the first visit: collapse once the button is really on screen
  // (it can sit below the fold), after a short pause.
  useEffect(() => {
    const button = ref.current;
    if (!button || readHint() !== MONTH_BASIS_OPENED) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        window.clearTimeout(timer);
        if (!entry.isIntersecting) return;
        timer = window.setTimeout(() => {
          document.documentElement.setAttribute(MONTH_BASIS_SEEN_ATTR, "");
          writeHint(MONTH_BASIS_COLLAPSED);
          observer.disconnect();
        }, MONTH_BASIS_COLLAPSE_DELAY_MS);
      },
      { threshold: 1 },
    );
    observer.observe(button);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  function remember() {
    if (readHint() !== MONTH_BASIS_COLLAPSED) writeHint(MONTH_BASIS_OPENED);
  }

  return (
    <Link
      ref={ref}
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
