"use client";

import { useState } from "react";

import { parseMoney } from "@/lib/calc";
import type { SetupCategory } from "@/lib/first-plan";
import { formatAmountInput } from "@/lib/format";
import { EmojiGrid } from "@/components/budget/EmojiGrid";
import { categoryIcon } from "@/components/budget/column-status";
import { Button, cx, focusRing, SegmentedControl, Sheet, TextField } from "@/components/ui";

const PERIODS = [
  { value: "week", label: "pro Woche" },
  { value: "month", label: "pro Monat" },
] as const;

/** The choices one tap away; "…" opens all of them. */
const QUICK_EMOJIS: readonly string[] = ["🛒", "🚗", "🍕", "👕", "🎁"];

type CategorySheetProps = {
  /** The category to change; left out for a new one. */
  category?: SetupCategory;
  /** What a new one is prefilled with. */
  start?: SetupCategory;
  /** Names already in use. */
  taken: readonly string[];
  onClose: () => void;
  onSave: (category: SetupCategory) => void;
  onRemove: () => void;
};

/** "Neue Kategorie" of the setup: name, emoji, optional Richtwert. The full version is budget/NewCategoryTile. */
export function CategorySheet({ category, start, taken, onClose, onSave, onRemove }: CategorySheetProps) {
  const initial = category ?? start;
  const [name, setName] = useState(initial?.name ?? "");
  const [emoji, setEmoji] = useState<string | null>(initial?.emoji ?? null);
  const [choosing, setChoosing] = useState(false);
  const [amount, setAmount] = useState(initial?.estimate.amount ? formatAmountInput(initial.estimate.amount) : "");
  const [per, setPer] = useState<"week" | "month">(initial?.estimate.per ?? "month");
  const [error, setError] = useState<string | null>(null);
  const quick = emoji === null || QUICK_EMOJIS.includes(emoji) ? QUICK_EMOJIS : [emoji, ...QUICK_EMOJIS.slice(1)];

  function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError("Gib der Kategorie noch einen Namen.");
    if (taken.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      return setError("Eine Kategorie mit diesem Namen gibt es schon.");
    }
    const value = amount.trim() ? parseMoney(amount) : 0;
    if (value === null || value < 0) return setError("Prüf bitte den Betrag.");
    onSave({ name: trimmed, emoji, estimate: { amount: value, per } });
  }

  return (
    <Sheet open onClose={onClose} title={category ? "Kategorie bearbeiten" : "Neue Kategorie"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <div className="flex min-w-0 items-end gap-4">
            <span aria-hidden className="grid h-15 w-15 shrink-0 place-items-center rounded-tile bg-sunken text-[28px]">
              {categoryIcon({ emoji, fixed: false, budgetLimit: 0 })}
            </span>
            <TextField
              label="Name"
              className="flex-1"
              placeholder="z. B. Auto"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="mt-3 flex justify-between gap-1.5">
            {quick.map((e) => (
              <button
                key={e}
                type="button"
                aria-pressed={e === emoji}
                aria-label={`Symbol ${e}`}
                onClick={() => setEmoji(e)}
                className={cx(
                  "grid h-11 w-11 place-items-center rounded-field bg-sunken text-[20px]",
                  e === emoji && "ring-2 ring-accent",
                  focusRing,
                )}
              >
                {e}
              </button>
            ))}
            <button
              type="button"
              aria-expanded={choosing}
              aria-label="Alle Symbole"
              onClick={() => setChoosing((c) => !c)}
              className={cx("grid h-11 w-11 place-items-center rounded-field bg-sunken font-bold text-muted", focusRing)}
            >
              …
            </button>
          </div>
          {choosing && (
            <EmojiGrid
              value={emoji}
              onChoose={(next) => {
                setEmoji(next);
                setChoosing(false);
              }}
              className="mt-3"
            />
          )}
        </div>
        <div className="space-y-2">
          <TextField
            label="Wie viel ungefähr? (optional)"
            placeholder="0,00 €"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <SegmentedControl label="Zeitraum" options={PERIODS} value={per} onChange={setPer} />
        </div>
        {error && (
          <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" block>
          {category ? "Speichern" : "Hinzufügen"}
        </Button>
        {category && (
          <button
            type="button"
            onClick={onRemove}
            className={cx(
              "mx-auto block min-h-11 rounded-full px-4 text-callout font-semibold text-red-700 dark:text-red-400",
              focusRing,
            )}
          >
            Entfernen
          </button>
        )}
      </form>
    </Sheet>
  );
}
