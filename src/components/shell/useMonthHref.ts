"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { isMonthPage, monthQuery, readMonthQuery, withMonth, type MonthRef } from "@/lib/month-params";

// The month chosen in the month chip, remembered while moving between tabs.
// sessionStorage, not localStorage: a fresh start of the app opens on today's
// month again. Kept as "?y=&m=" so it can be parsed like the URL itself.
const KEY = "monatsblick:month";
const listeners = new Set<() => void>();

function readStored(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null; // storage blocked (private mode): links simply stay plain
  }
}

function store(value: string | null) {
  try {
    if (value) sessionStorage.setItem(KEY, value);
    else sessionStorage.removeItem(KEY);
  } catch {
    // ignore, see readStored
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function parseStored(value: string | null): MonthRef | null {
  if (!value) return null;
  const sp = new URLSearchParams(value);
  return readMonthQuery({ y: sp.get("y"), m: sp.get("m") });
}

/**
 * Returns a function that adds the chosen month to links leading to a month
 * page (Start, Umsätze, Budget), so switching tabs keeps the month instead of
 * jumping back to today. On a month page the URL is the truth: a page without
 * ?y=&m= shows today's month and therefore forgets the stored one.
 */
export function useMonthHref(): (href: string) => string {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const stored = useSyncExternalStore(subscribe, readStored, () => null);

  const onMonthPage = isMonthPage(pathname);
  const fromUrl = readMonthQuery({ y: searchParams.get("y"), m: searchParams.get("m") });
  const fromUrlKey = fromUrl ? monthQuery(fromUrl) : null;

  useEffect(() => {
    if (onMonthPage) store(fromUrlKey);
  }, [onMonthPage, fromUrlKey]);

  const selected = onMonthPage ? fromUrl : parseStored(stored);
  const year = selected?.year;
  const month = selected?.month;

  return useCallback(
    (href: string) => withMonth(href, year && month ? { year, month } : null),
    [year, month],
  );
}
