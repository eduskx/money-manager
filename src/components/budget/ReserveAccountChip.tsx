"use client";

import { useOptimistic, useState, useTransition } from "react";

import { setReserveAccount } from "@/lib/savings-actions";
import type { SavingsAccountOption } from "@/lib/tagesgeld";
import { SavingsTypeIcon } from "@/components/savings/SavingsTypeIcon";
import { IconCheck } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";

/**
 * Under a reserve in Budget: the savings account it goes to ("→ Tagesgeld"),
 * or an invitation to pick one. A tap opens the picker; the choice also
 * applies to the Vorlage and every later month (simplify S4).
 */
export function ReserveAccountChip({
  entryId,
  label,
  accountId,
  accounts,
}: {
  entryId: string;
  label: string;
  accountId: string | null;
  accounts: SavingsAccountOption[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [chosenId, setChosenId] = useOptimistic(accountId);
  const current = accounts.find((a) => a.id === chosenId) ?? null;

  function choose(id: string | null) {
    const fd = new FormData();
    fd.set("entryId", entryId);
    fd.set("accountId", id ?? "");
    startTransition(async () => {
      setChosenId(id);
      await setReserveAccount(fd);
      setOpen(false);
    });
  }

  const options: {
    id: string | null;
    name: string;
    account: SavingsAccountOption | null;
  }[] = [
    ...accounts.map((a) => ({ id: a.id, name: a.name, account: a })),
    { id: null, name: "Kein Sparkonto", account: null },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${label}: ${current ? `geht auf ${current.name}` : "kein Sparkonto"}. Sparkonto wählen`}
        className={cx(
          "inline-flex min-h-6 max-w-40 items-center truncate rounded-full px-2 text-micro font-bold",
          current ? "bg-accent/12 text-accent" : "bg-sunken text-muted",
          focusRing,
        )}
      >
        <span className="truncate">
          {current ? `→ ${current.name}` : "Sparkonto wählen"}
        </span>
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Wohin geht „${label}“?`}
      >
        <p className="mx-1 text-callout text-muted">
          Gilt auch für spätere Monate und die Monatsgrundlage.
        </p>
        <ul className="mt-3">
          {options.map((o) => {
            const on = o.id === (current?.id ?? null);
            return (
              <li
                key={o.id ?? "none"}
                className="border-b border-line last:border-0"
              >
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={pending}
                  onClick={() => choose(o.id)}
                  className={cx(
                    "flex min-h-14 w-full min-w-0 items-center gap-3 px-1 text-left",
                    focusRing,
                  )}
                >
                  {o.account ? (
                    <SavingsTypeIcon type={o.account.type} />
                  ) : (
                    <span
                      aria-hidden
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-sunken text-muted"
                    >
                      –
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-body font-semibold">
                    {o.name}
                  </span>
                  {on && <IconCheck className="h-5 w-5 shrink-0 text-accent" />}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
