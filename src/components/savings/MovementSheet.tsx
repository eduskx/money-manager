"use client";

import { useState, useTransition } from "react";

import { deleteTagesgeldEntry } from "@/lib/actions";
import { addSavingsMovement, updateSavingsMovement } from "@/lib/savings-actions";
import { formatAmountInput } from "@/lib/format";
import type { Movement, MovementDirection } from "@/lib/savings-movements";
import { IconTrash } from "@/components/icons";
import { useOfferUndo } from "@/components/UndoDelete";
import { AmountField, Button, SegmentedControl, Sheet, TextField } from "@/components/ui";

const DIRECTIONS = [
  { value: "in", label: "Einzahlen" },
  { value: "out", label: "Abheben" },
] as const;

/**
 * Sheet to type in a deposit or withdrawal, or to change / delete one.
 * Fields are controlled: React empties a `<form action>` after each submit,
 * and the sheet stays mounted while it is closed.
 */
export function MovementSheet({
  open,
  onClose,
  accountId,
  movement = null,
  direction: initialDirection = "in",
  today,
}: {
  open: boolean;
  onClose: () => void;
  accountId: string;
  /** Set when changing an existing movement. */
  movement?: Movement | null;
  direction?: MovementDirection;
  /** "YYYY-MM-DD" in Berlin, the default day of a new movement. */
  today: string;
}) {
  const [pending, startTransition] = useTransition();
  const offerUndo = useOfferUndo();
  const [direction, setDirection] = useState<MovementDirection>(
    movement ? (movement.amount < 0 ? "out" : "in") : initialDirection,
  );
  const [amount, setAmount] = useState(
    movement ? (movement.formula ?? formatAmountInput(Math.abs(movement.amount))) : "",
  );
  const [label, setLabel] = useState(movement?.label ?? "");
  const [date, setDate] = useState(movement?.date ?? today);

  function save() {
    const fd = new FormData();
    if (movement) fd.set("id", movement.id);
    else fd.set("accountId", accountId);
    fd.set("direction", direction);
    fd.set("amount", amount);
    fd.set("label", label);
    fd.set("date", date);
    startTransition(async () => {
      await (movement ? updateSavingsMovement(fd) : addSavingsMovement(fd));
      onClose();
    });
  }

  function remove() {
    if (!movement) return;
    const fd = new FormData();
    fd.set("id", movement.id);
    startTransition(async () => {
      const deleted = await deleteTagesgeldEntry(fd);
      onClose();
      offerUndo(movement.label, deleted);
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title={movement ? "Bewegung ändern" : "Bewegung eintragen"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="space-y-4"
      >
        <SegmentedControl label="Richtung" options={DIRECTIONS} value={direction} onChange={setDirection} />
        <AmountField
          label="Betrag in Euro"
          allowFormula
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label="Wofür (optional)"
          value={label}
          maxLength={120}
          placeholder={direction === "in" ? "Einzahlung" : "Abhebung"}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField label="Datum" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <Button type="submit" block disabled={pending || !amount.trim()}>
          Speichern
        </Button>
        {movement && (
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="mx-auto flex min-h-11 items-center gap-2 rounded-field px-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <IconTrash className="h-4 w-4" />
            Löschen
          </button>
        )}
      </form>
    </Sheet>
  );
}
