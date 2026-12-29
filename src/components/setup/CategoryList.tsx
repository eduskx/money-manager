"use client";

import { useState, type ReactNode } from "react";

import { FIXED_EMOJI } from "@/lib/emoji";
import { EXAMPLE_CATEGORY, type SetupCategory } from "@/lib/first-plan";
import { formatEuroWhole } from "@/lib/format";
import { categoryIcon } from "@/components/budget/column-status";
import { IconChevronRight, IconPlus, LockMark } from "@/components/icons";
import { Button, cx, focusRing } from "@/components/ui";

import { CategorySheet } from "./CategorySheet";

/** Fixkosten (always there) and the own categories; a tap edits one. Nothing is saved here. */
export function CategoryList({
  categories,
  onChange,
}: {
  categories: SetupCategory[];
  onChange: (next: SetupCategory[]) => void;
}) {
  /** Index of the category being edited, "new", or null while the sheet is closed. */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const current = typeof editing === "number" ? categories[editing] : undefined;

  function apply(next: SetupCategory[]) {
    onChange(next);
    setEditing(null);
  }

  return (
    <>
      <ul className="mt-5 flex flex-col gap-2.5">
        <li className="flex items-center gap-3.5 rounded-card bg-surface p-4">
          <Emoji>{FIXED_EMOJI}</Emoji>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-body font-bold">
              <LockMark className="h-[0.9em] w-[0.9em]" />
              Fixkosten
            </span>
            <span className="block text-caption text-muted">Immer dabei. Miete und Strom trägst du später ein.</span>
          </span>
        </li>
        {categories.map((c, i) => (
          <li key={c.name}>
            <button
              type="button"
              onClick={() => setEditing(i)}
              aria-haspopup="dialog"
              className={cx("flex w-full items-center gap-3.5 rounded-card bg-surface p-4 text-left", focusRing)}
            >
              <Emoji>{categoryIcon({ emoji: c.emoji, fixed: false, budgetLimit: 0 })}</Emoji>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-bold">{c.name}</span>
                <span className="block text-caption text-muted">{amountText(c.estimate)}</span>
              </span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="outline" size="lg" block className="mt-2.5" aria-haspopup="dialog" onClick={() => setEditing("new")}>
        <IconPlus className="h-5 w-5" />
        Neue Kategorie
      </Button>
      {editing !== null && (
        <CategorySheet
          category={current}
          start={categories.length === 0 ? EXAMPLE_CATEGORY : undefined}
          taken={["Fixkosten", ...categories.filter((c) => c !== current).map((c) => c.name)]}
          onClose={() => setEditing(null)}
          onSave={(saved) => apply(current ? categories.map((c) => (c === current ? saved : c)) : [...categories, saved])}
          onRemove={() => apply(categories.filter((c) => c !== current))}
        />
      )}
    </>
  );
}

function amountText({ amount, per }: SetupCategory["estimate"]): string {
  if (amount === 0) return "Noch kein Betrag";
  return `etwa ${formatEuroWhole(amount)} ${per === "week" ? "in der Woche" : "im Monat"}`;
}

function Emoji({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-sunken text-[21px]">
      {children}
    </span>
  );
}
