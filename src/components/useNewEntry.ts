"use client";

import { useRef, useState, useTransition, type KeyboardEvent } from "react";
import type { Section } from "@prisma/client";

import { addEntry } from "@/lib/actions";
import { isNewEntryReady } from "@/lib/new-entry";

/**
 * State of a new typed entry (name + amount), shared by the inline row
 * (`AddEntry`) and the "+ Neu" sheet (`AddSheet`). Enter saves; with a field
 * still empty it moves there instead. `columnId` is only set for expenses:
 * each such entry belongs to one column.
 */
export function useNewEntry({
  monthId,
  section,
  columnId = null,
  onSaved,
}: {
  monthId: string;
  section: Section;
  columnId?: string | null;
  onSaved?: () => void;
}) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [pending, startTransition] = useTransition();
  const labelRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const ready = isNewEntryReady(label, amount);

  function save() {
    if (!ready || pending) return;
    const data = new FormData();
    data.set("monthId", monthId);
    data.set("section", section);
    if (columnId) data.set("columnId", columnId);
    data.set("label", label.trim());
    data.set("amount", amount);
    startTransition(async () => {
      await addEntry(data);
      // Fields are controlled, so they are cleared here. Focus deliberately
      // stays where it is: on a phone the keyboard should not jump back up.
      setLabel("");
      setAmount("");
      onSaved?.();
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (ready) return save();
    if (!label.trim()) labelRef.current?.focus();
    else amountRef.current?.focus();
  }

  return { label, setLabel, amount, setAmount, labelRef, amountRef, ready, pending, save, onKeyDown };
}
