"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { IconCheck } from "@/components/icons";

// A name or heading that turns into a field when tapped (S6, Edu's pick A:
// no pencil any more). The app rule: values (rows, amounts) and names are
// both edited by tapping them; this component is the one place for names, so
// the behavior stays the same everywhere, phone and desktop.
//
// While editing it is a filled field with an accent ring and a round check.
// The cursor jumps in and selects everything. Saved on blur, Enter or the
// check; Escape discards. Inside a disabled fieldset (viewers) the name is a
// disabled button, so it can't be edited.
export function EditableName({
  id,
  name,
  action,
  ariaLabel,
  className = "",
}: {
  id: string;
  name: string;
  action: (formData: FormData) => void;
  ariaLabel: string;
  className?: string; // type/color, shared by the text and the field
}) {
  const [editing, setEditing] = useState(false);
  const [display, setDisplay] = useState(name);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function startEdit() {
    setEditing(true);
    // The field exists only after the render.
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }

  function save() {
    const value = inputRef.current?.value.trim() ?? "";
    // Order matters: submit first (the field is still in the form), then
    // leave editing.
    if (value && value !== display) {
      setDisplay(value);
      formRef.current?.requestSubmit();
    }
    setEditing(false);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      // Don't let the sheet close too: Escape only ends editing.
      e.preventDefault();
      e.stopPropagation();
      if (inputRef.current) inputRef.current.value = display;
      setEditing(false);
    }
  }

  return (
    <form ref={formRef} action={action} className="min-w-0 flex-1">
      <input type="hidden" name="id" value={id} />
      {editing ? (
        <div className="m-0.5 flex min-w-0 items-center gap-2 rounded-field bg-sunken py-1 pr-1 pl-3 ring-2 ring-accent">
          <input
            ref={inputRef}
            name="name"
            defaultValue={display}
            onBlur={save}
            onKeyDown={onKey}
            aria-label={ariaLabel}
            enterKeyHint="done"
            className={`min-w-0 flex-1 bg-transparent py-1 outline-none ${className}`}
          />
          <button
            type="button"
            // Keep the focus in the field: blur would save first anyway.
            onPointerDown={(e) => e.preventDefault()}
            onClick={save}
            aria-label="Speichern"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <IconCheck className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={startEdit}
          title={display}
          aria-label={`${ariaLabel}: ${display}, zum Umbenennen tippen`}
          className={`-mx-1 block max-w-full min-w-0 cursor-text truncate rounded-field px-1 py-1 text-left transition hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-default disabled:hover:bg-transparent ${className}`}
        >
          {display}
        </button>
      )}
    </form>
  );
}
