"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";

import {
  MAX_QUERY_LENGTH,
  PERIOD_LABEL,
  searchQuery,
  type SearchFilters,
  type SearchPeriod,
  type SearchType,
} from "@/lib/search-filters";
import { IconSearch } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

const TYPES: { value: SearchType; label: string }[] = [
  { value: "all", label: "Alle" },
  { value: "out", label: "Ausgaben" },
  { value: "in", label: "Einnahmen" },
];

/** Typing waits this long before the results update. */
const DEBOUNCE_MS = 300;

const pill = cx(
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-callout font-semibold",
  "transition-colors duration-(--motion-fast) ease-standard",
  focusRing,
);

/**
 * Search field and filters. They live in the URL (`?q=&typ=&kat=&zeit=`),
 * so the server renders the results and the back button keeps a search.
 */
export function SearchControls({ filters, categories }: { filters: SearchFilters; categories: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(filters.q);
  const go = useCallback(
    (next: SearchFilters) =>
      startTransition(() => router.replace(`/dashboard/umsaetze/suche${searchQuery(next)}`, { scroll: false })),
    [router],
  );

  useEffect(() => {
    if (text.trim() === filters.q) return;
    const timer = setTimeout(() => go({ ...filters, q: text.trim() }), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, filters, go]);

  return (
    <div role="search" aria-busy={pending}>
      <label
        className={cx(
          "flex min-h-13 items-center gap-2.5 rounded-field border border-line bg-surface px-3.5 text-ink",
          "focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25",
        )}
      >
        <IconSearch className="h-5 w-5 shrink-0 text-muted" />
        <span className="sr-only">Umsätze durchsuchen</span>
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          // The search field is why someone opens this page.
          autoFocus={!filters.q}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="Händler, Zweck oder Betrag"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go({ ...filters, q: text.trim() });
          }}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            aria-label="Suche leeren"
            onClick={() => {
              setText("");
              go({ ...filters, q: "" });
            }}
            className={cx("-mr-1.5 grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sunken", focusRing)}
          >
            ✕
          </button>
        )}
      </label>

      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <div role="group" aria-label="Art" className="flex gap-2">
          {TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={filters.type === t.value}
              onClick={() => go({ ...filters, type: t.value })}
              className={cx(
                pill,
                filters.type === t.value ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink hover:bg-sunken",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <select
          aria-label="Kategorie"
          value={filters.category ?? ""}
          onChange={(e) => go({ ...filters, category: e.target.value || null })}
          className={cx(pill, filters.category ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink")}
        >
          <option value="">Jede Kategorie</option>
          {categories.map((c) => (
            <option key={c} value={c.toLowerCase()}>
              {c}
            </option>
          ))}
          <option value="einnahme">Einnahme</option>
          <option value="ruecklage">Rücklage</option>
        </select>
        <select
          aria-label="Zeitraum"
          value={filters.period}
          onChange={(e) => go({ ...filters, period: e.target.value as SearchPeriod })}
          className={cx(pill, filters.period !== "all" ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink")}
        >
          {(Object.keys(PERIOD_LABEL) as SearchPeriod[]).map((p) => (
            <option key={p} value={p}>
              {PERIOD_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
