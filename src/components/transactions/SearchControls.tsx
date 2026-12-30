"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import type { MonthRef } from "@/lib/month-params";
import { bookingsHref, MAX_QUERY_LENGTH, monthRangeLabel, type SearchFilters, type SearchType } from "@/lib/search-filters";
import { IconChevronDown, IconSearch } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";
import { usePendingNavigation } from "@/components/usePendingNavigation";

import { MonthRangePicker } from "./MonthRangePicker";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

const TYPES: { value: SearchType; label: string }[] = [
  { value: "all", label: "Art" },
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

const active = "border-accent bg-accent text-on-accent";
const idle = "border-line bg-surface text-ink hover:bg-sunken";

/**
 * Search field and filter chips of "Alle Umsätze" (T5, Edu's pick A). They
 * live in the URL (`?q=&typ=&kat=&von=&bis=`), so the server renders the
 * list and the back button keeps it.
 */
export function SearchControls({
  filters: loaded,
  categories,
  origin,
  focusField,
  today,
  max,
}: {
  filters: SearchFilters;
  categories: string[];
  /** `?aus=`: where the back link leads, kept while filtering. */
  origin?: string;
  /** Opened from the search field on the tab: type right away. */
  focusField: boolean;
  today: MonthRef;
  /** Latest month of the range picker. */
  max: MonthRef;
}) {
  const router = useRouter();
  const sections = useSectionLabels();
  const fixedCategories = [
    { value: "einnahme", label: sections.INCOME.one },
    { value: "ruecklage", label: sections.RUECKLAGE.one },
  ];
  // The tapped filter shows at once, the list follows.
  const { shown: filters, go: navigate, pendingProps } = usePendingNavigation(loaded);
  const [text, setText] = useState(loaded.q);
  const [picking, setPicking] = useState(false);
  const go = (next: SearchFilters) =>
    navigate(next, () => {
      const href = bookingsHref(next);
      const back = origin ? `${href.includes("?") ? "&" : "?"}aus=${encodeURIComponent(origin)}` : "";
      router.replace(`${href}${back}`, { scroll: false });
    });
  const categoryLabel =
    filters.category &&
    (fixedCategories.find((c) => c.value === filters.category)?.label ??
      categories.find((c) => c.toLowerCase() === filters.category) ??
      filters.category);

  const search = useEffectEvent((q: string) => {
    if (q !== filters.q) go({ ...filters, q });
  });
  useEffect(() => {
    const timer = setTimeout(() => search(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <div role="search" {...pendingProps}>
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
          autoFocus={focusField}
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
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setPicking(true)}
          className={cx(pill, "gap-1", filters.months ? active : idle)}
        >
          <span className="sr-only">Zeitraum: </span>
          {monthRangeLabel(filters.months)}
          <IconChevronDown className="h-4 w-4" />
        </button>
        {categoryLabel ? (
          <button
            type="button"
            aria-label={`Kategorie ${categoryLabel} entfernen`}
            onClick={() => go({ ...filters, category: null })}
            className={cx(pill, "gap-1.5", active)}
          >
            <span className="max-w-44 truncate">{categoryLabel}</span>
            <span aria-hidden>✕</span>
          </button>
        ) : (
          <PillSelect label="Kategorie" value="" isActive={false} onChange={(category) => go({ ...filters, category })}>
            <option value="">Kategorie</option>
            {categories.map((c) => (
              <option key={c} value={c.toLowerCase()}>
                {c}
              </option>
            ))}
            {fixedCategories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </PillSelect>
        )}
        <PillSelect
          label="Art"
          value={filters.type}
          isActive={filters.type !== "all"}
          onChange={(type) => go({ ...filters, type: type as SearchType })}
        >
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </PillSelect>
      </div>

      {picking && (
        <MonthRangePicker
          value={filters.months}
          today={today}
          max={max}
          onClose={() => setPicking(false)}
          onPick={(months) => {
            setPicking(false);
            go({ ...filters, months });
          }}
        />
      )}
    </div>
  );
}

/** A native select that looks like the chips beside it. */
function PillSelect({
  label,
  value,
  isActive,
  onChange,
  children,
}: {
  label: string;
  value: string;
  isActive: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className="relative shrink-0">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cx(pill, "appearance-none pr-9 [field-sizing:content]", isActive ? active : idle)}
      >
        {children}
      </select>
      <IconChevronDown
        className={cx(
          "pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2",
          isActive ? "text-on-accent" : "text-ink",
        )}
      />
    </span>
  );
}
