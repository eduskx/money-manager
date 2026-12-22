"use client";

import { useState, useTransition } from "react";

import { addSavingsAccount } from "@/lib/actions";
import { parseMoney } from "@/lib/calc";
import {
  MAX_SAVINGS_TARGET,
  SAVINGS_ACCOUNT_TYPES,
  SAVINGS_TYPE_INFO,
  type SavingsAccountType,
} from "@/lib/savings-types";
import { IconChevronLeft, IconChevronRight, IconPlus } from "@/components/icons";
import { Button, cx, focusRing, Sheet, TextField } from "@/components/ui";

import { SavingsTypeIcon } from "./SavingsTypeIcon";

const NEW_TITLE: Record<SavingsAccountType, string> = {
  TAGESGELD: "Neues Tagesgeld",
  DEPOT: "Neues Depot",
  GOAL: "Neues Sparziel",
};

function isAmount(raw: string): boolean {
  const amount = parseMoney(raw);
  return amount !== null && amount >= 0 && amount <= MAX_SAVINGS_TARGET;
}

/**
 * The tinted "Neues Konto" tile at the end of the grid. Its sheet asks for
 * the type first; picking one slides to the details (T4, Edu 2026-12-22).
 */
export function NewAccountTile() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<SavingsAccountType | null>(null);
  const [returned, setReturned] = useState(false);

  function choose(next: SavingsAccountType | null) {
    setType(next);
    setReturned(next === null);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setType(null);
          setReturned(false);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        className={cx(
          "flex h-full min-h-40 w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-tile bg-ink/7 p-4 text-ink",
          "transition duration-(--motion-fast) ease-standard hover:bg-ink/12",
          focusRing,
        )}
      >
        <IconPlus className="h-6 w-6" />
        <span className="text-[15px] font-bold">Neues Konto</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={type ? NEW_TITLE[type] : "Neues Konto"}>
        {open &&
          (type ? (
            <div key={type} className="animate-step-in">
              <Details type={type} onBack={() => choose(null)} />
            </div>
          ) : (
            // Only a way back slides; the sheet itself just opened otherwise.
            <div key="types" className={cx(returned && "animate-step-back")}>
              <TypeList onChoose={choose} />
            </div>
          ))}
      </Sheet>
    </>
  );
}

function TypeList({ onChoose }: { onChoose: (type: SavingsAccountType) => void }) {
  return (
    <>
      <p className="mx-1 text-callout text-muted">Was für ein Konto ist es?</p>
      <ul className="mt-3 space-y-2">
        {SAVINGS_ACCOUNT_TYPES.map((type) => {
          const info = SAVINGS_TYPE_INFO[type];
          return (
            <li key={type}>
              <button
                type="button"
                onClick={() => onChoose(type)}
                className={cx(
                  "flex min-h-16 w-full min-w-0 items-center gap-3 rounded-tile bg-sunken px-3 py-3 text-left",
                  "transition-colors duration-(--motion-fast) ease-standard hover:bg-accent/10",
                  focusRing,
                )}
              >
                <SavingsTypeIcon type={type} />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-bold text-ink">{info.label}</span>
                  <span className="block text-[13px] text-muted">{info.description}</span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Step 2: name, target of a goal, what is on it already. All of it optional. */
function Details({ type, onBack }: { type: SavingsAccountType; onBack: () => void }) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [balance, setBalance] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function save() {
    const amounts = [balance, ...(type === "GOAL" ? [target] : [])].filter((raw) => raw.trim());
    if (amounts.some((raw) => !isAmount(raw))) return setError("Prüf bitte den Betrag.");
    setError(null);
    const fd = new FormData();
    fd.set("type", type);
    fd.set("name", name);
    fd.set("target", target);
    fd.set("balance", balance);
    // Opens the new account when it worked.
    startTransition(() => addSavingsAccount(fd));
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-4"
    >
      <button
        type="button"
        onClick={onBack}
        className={cx(
          "-mt-1 inline-flex min-h-11 items-center gap-1 rounded-field pr-3 text-callout font-semibold text-accent",
          focusRing,
        )}
      >
        <IconChevronLeft className="h-4 w-4" />
        Andere Art
      </button>
      <TextField
        label="Name"
        placeholder={SAVINGS_TYPE_INFO[type].defaultName}
        value={name}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
      />
      {type === "GOAL" && (
        <TextField
          label="Wie viel möchtest du sparen? (freiwillig)"
          placeholder="0,00 €"
          inputMode="decimal"
          autoComplete="off"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      )}
      <TextField
        label="Wie viel hast du schon? (freiwillig)"
        placeholder="0,00 €"
        inputMode="decimal"
        autoComplete="off"
        value={balance}
        onChange={(e) => setBalance(e.target.value)}
      />
      {error && (
        <p role="alert" className="mx-1 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={busy}>
        Konto anlegen
      </Button>
    </form>
  );
}
