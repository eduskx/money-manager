"use client";

import { useEffect, useState } from "react";
import type { Section } from "@prisma/client";
import { useNewEntry } from "@/components/useNewEntry";
import { IconCheck, IconPlus } from "@/components/icons";
import { Button } from "@/components/ui";

// New entry at the end of a list where only typed entries exist (a
// month without bank data; with bank data and in the Monatsgrundlage the
// sheet has "Neu", see budget/AddSheet). Starts as a small "+ Eintrag" button (S2,
// Edu 2026-12-21: typed entries should be the exception, bookings come
// first); a tap opens two fields "Name" and "0,00 €" (Edu's pick A,
// 2026-12-18). The round confirm check only appears once both are filled,
// because an always-visible "+" next to an empty row was tapped first and
// then again (seen in a real test). Enter saves too; with a field still empty
// it moves there instead. The fields stay open for the next entry.
//
// `columnId` is only set for expenses: each such entry belongs to one column.
export function AddEntry({
  monthId,
  section,
  columnId = null,
}: {
  monthId: string;
  section: Section;
  columnId?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const { label, setLabel, amount, setAmount, labelRef, amountRef, ready, pending, save, onKeyDown } = useNewEntry({
    monthId,
    section,
    columnId,
  });

  // The person asked for the fields, so the keyboard may come up here.
  useEffect(() => {
    if (expanded) labelRef.current?.focus();
  }, [expanded, labelRef]);

  const field =
    "min-w-0 rounded-field border border-transparent bg-sunken px-3 py-2.5 text-body text-ink outline-none transition-colors duration-(--motion-fast) placeholder:text-faint focus:border-accent focus:bg-surface";

  if (!expanded) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="mx-1 mt-2 self-start"
        onClick={() => setExpanded(true)}
      >
        <IconPlus className="h-4 w-4" />
        Eintrag
      </Button>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      aria-label="Neuer Eintrag"
      className="mt-2 flex min-w-0 items-center gap-2 border-t border-dashed border-line pt-3"
    >
      <input
        ref={labelRef}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Name"
        aria-label="Name des neuen Eintrags"
        enterKeyHint="next"
        className={`${field} flex-1`}
      />
      <input
        ref={amountRef}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        onKeyDown={onKeyDown}
        inputMode="text"
        placeholder="0,00 €"
        aria-label="Betrag des neuen Eintrags (Rechenformeln wie =60+30 erlaubt)"
        enterKeyHint="done"
        className={`${field} w-24 shrink-0 text-right tabular-nums`}
      />
      {ready && (
        <button
          type="submit"
          disabled={pending}
          aria-label="Eintrag anlegen"
          className="inline-flex h-11 w-11 shrink-0 animate-fade-in items-center justify-center rounded-full bg-accent text-on-accent shadow-float transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60"
        >
          <IconCheck className="h-5 w-5" />
        </button>
      )}
    </form>
  );
}
