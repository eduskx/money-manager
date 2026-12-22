"use client";

import { useId, useState, useTransition } from "react";

import { parseAmount } from "@/lib/calc";
import { createCategory } from "@/lib/category-create-actions";
import { CHECK_INPUT, FAILED } from "@/lib/messages";
import { IconPencil, IconPlus } from "@/components/icons";
import { Button, cx, focusRing, SegmentedControl, Sheet, Switch, TextField } from "@/components/ui";

import { categoryIcon } from "./column-status";
import { EmojiGrid } from "./EmojiGrid";

const KINDS = [
  { value: "sum", label: "Feste Beträge" },
  { value: "limit", label: "Richtwert" },
] as const;

const PERIODS = [
  { value: "week", label: "pro Woche" },
  { value: "month", label: "pro Monat" },
] as const;

const REFUSED = {
  "name-taken": "Eine Kategorie mit diesem Namen gibt es schon.",
  "too-many": "Mehr Kategorien gehen in diesem Monat nicht.",
  "not-found": FAILED,
  invalid: CHECK_INPUT,
  forbidden: "Du kannst in diesem Haushalt nichts anlegen.",
} as const;

/**
 * The tinted tile at the end of the category grid. It opens one sheet that
 * asks for everything at once: name, emoji, kind and, for a Richtwert, how
 * much (T4, Edu's pick D, 2026-12-22; replaced "create first, name later").
 */
export function NewCategoryTile({ monthId, isTemplate }: { monthId: string; isTemplate: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cx(
          "flex min-h-40 w-full min-w-0 flex-col items-center justify-center gap-2 rounded-tile bg-ink/7 text-sm font-semibold text-ink",
          "transition hover:bg-ink/12",
          focusRing,
        )}
      >
        <IconPlus className="h-5 w-5" />
        Neue Kategorie
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Neue Kategorie">
        {open && <NewCategoryForm monthId={monthId} isTemplate={isTemplate} onDone={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function NewCategoryForm({
  monthId,
  isTemplate,
  onDone,
}: {
  monthId: string;
  isTemplate: boolean;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [kind, setKind] = useState<"sum" | "limit">("sum");
  const [amount, setAmount] = useState("");
  const [per, setPer] = useState<"week" | "month">("week");
  const [everyMonth, setEveryMonth] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const everyMonthId = useId();
  const icon = categoryIcon({ emoji, fixed: false, budgetLimit: kind === "limit" ? 0 : null });

  function save() {
    if (!name.trim()) return setError("Gib der Kategorie noch einen Namen.");
    const value = amount.trim() ? parseAmount(amount) : 0;
    if (kind === "limit" && (value === null || value < 0)) return setError("Prüf bitte den Betrag.");
    setError(null);
    startTransition(async () => {
      const result = await createCategory({
        monthId,
        name: name.trim(),
        emoji,
        estimate: kind === "limit" ? { amount: value ?? 0, per } : null,
        everyMonth,
      });
      if (result.ok) onDone();
      else setError(REFUSED[result.reason]);
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-4"
    >
      <div>
        <div className="flex min-w-0 items-end gap-4">
          <button
            type="button"
            aria-expanded={choosing}
            aria-label={`Symbol wählen, jetzt ${emoji ?? "Standard"}`}
            onClick={() => setChoosing((c) => !c)}
            className={cx(
              "relative grid h-15 w-15 shrink-0 place-items-center rounded-tile bg-sunken text-[28px]",
              focusRing,
            )}
          >
            <span aria-hidden>{icon}</span>
            <span
              aria-hidden
              className="absolute -right-1 -bottom-1 grid h-6 w-6 place-items-center rounded-full bg-accent text-on-accent"
            >
              <IconPencil className="h-3.5 w-3.5" />
            </span>
          </button>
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

      <div>
        <SegmentedControl label="Art der Kategorie" options={KINDS} value={kind} onChange={setKind} />
        <p className="mx-1 mt-2 text-callout text-muted">
          {kind === "sum"
            ? "Für Beträge, die gleich bleiben, z. B. eine Versicherung. Die trägst du danach ein."
            : "Für Ausgaben, die schwanken, z. B. Einkäufe."}
        </p>
      </div>

      {kind === "limit" && (
        <div className="space-y-2">
          <TextField
            label="Wie viel ungefähr? (freiwillig)"
            placeholder="0,00 €"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <SegmentedControl label="Zeitraum" options={PERIODS} value={per} onChange={setPer} />
        </div>
      )}

      {!isTemplate && (
        <div className="mx-1 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div id={everyMonthId} className="text-body font-bold">
              Auch in neuen Monaten
            </div>
            <div className="text-caption text-muted">Kommt mit in die Monatsgrundlage</div>
          </div>
          <Switch checked={everyMonth} onChange={setEveryMonth} aria-labelledby={everyMonthId} />
        </div>
      )}

      {error && (
        <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={busy}>
        Kategorie anlegen
      </Button>
    </form>
  );
}
