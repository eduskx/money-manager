"use client";

import { useState, useTransition } from "react";

import { FAILED } from "@/lib/messages";
import { EmojiGrid } from "@/components/budget/EmojiGrid";
import { LockMark } from "@/components/icons";
import { Button, cx, Sheet, TextField } from "@/components/ui";

/** Thrown by an action for a reason the person can fix; its message is shown. */
export class EditRefused extends Error {}

type FormAction = (formData: FormData) => Promise<void>;

type Rename = {
  action: FormAction;
  /** Label of the field, e.g. "Name der Kategorie". */
  label: string;
  /** Has a standard name: an empty field brings it back. */
  standard?: string;
  maxLength?: number;
};

type Icon = {
  /** Own emoji, null = the standard one. */
  value: string | null;
  fallback: string;
  /** Left out when the emoji is only shown (a Rate has the one of all Raten). */
  action?: FormAction;
};

/**
 * A name, with its emoji if it has one, and the button "Bearbeiten" that
 * opens a sheet to change them (Edu's pick C, 2026-12-23: nobody saw that a
 * tap on the name or the emoji edits it). The one place for names in the whole app.
 *
 * Both actions get the field `id`, plus `name` or `emoji` (empty = standard).
 * Inside a disabled fieldset (viewers) the button is hidden.
 */
export function EditableHead({
  id,
  name,
  rename,
  icon,
  locked = false,
  className = "text-xl font-extrabold",
}: {
  id: string;
  name: string;
  /** Left out when the name is fixed. */
  rename?: Rename;
  icon?: Icon;
  /** Can't be deleted: a small lock before the name says so. */
  locked?: boolean;
  /** Type of the name. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-3">
      {icon && (
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-[20px]">
          {icon.value ?? icon.fallback}
        </span>
      )}
      <span className={cx("min-w-0 flex-1 text-ink wrap-anywhere", className)}>
        {locked && <LockMark className="mr-1.5 h-[0.85em] w-[0.85em]" />}
        {name}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        aria-label={`${name} bearbeiten`}
        onClick={() => setOpen(true)}
        className="shrink-0 disabled:hidden"
      >
        Bearbeiten
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Bearbeiten">
        {open && <EditForm id={id} name={name} rename={rename} icon={icon} onDone={() => setOpen(false)} />}
      </Sheet>
    </div>
  );
}

function EditForm({
  id,
  name,
  rename,
  icon,
  onDone,
}: {
  id: string;
  name: string;
  rename?: Rename;
  icon?: Icon;
  onDone: () => void;
}) {
  const [text, setText] = useState(name);
  const [emoji, setEmoji] = useState(icon?.value ?? null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const typed = text.trim();
  const missing = !!rename && !typed && rename.standard === undefined;

  function save() {
    if (missing) return;
    setFailed(null);
    const send = (action: FormAction, field: "name" | "emoji", value: string) => {
      const fd = new FormData();
      fd.set("id", id);
      fd.set(field, value);
      return action(fd);
    };
    startSaving(async () => {
      try {
        if (rename && typed !== name) await send(rename.action, "name", typed);
        if (icon?.action && emoji !== icon.value) await send(icon.action, "emoji", emoji ?? "");
        onDone();
      } catch (error) {
        setFailed(error instanceof EditRefused ? error.message : FAILED);
      }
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
      {rename && (
        <TextField
          label={rename.label}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={rename.standard}
          maxLength={rename.maxLength}
          autoComplete="off"
          enterKeyHint="done"
        />
      )}
      {icon?.action && (
        <div>
          <p className="mx-1 mb-1.5 text-callout font-semibold text-muted">Symbol</p>
          <EmojiGrid value={emoji} onChoose={setEmoji} />
        </div>
      )}
      {failed && (
        <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
          {failed}
        </p>
      )}
      <Button type="submit" block disabled={saving || missing}>
        {saving ? "Speichert …" : "Speichern"}
      </Button>
    </form>
  );
}
