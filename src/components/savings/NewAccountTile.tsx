"use client";

import { useState } from "react";

import { addSavingsAccount } from "@/lib/actions";
import { SAVINGS_ACCOUNT_TYPES, SAVINGS_TYPE_INFO } from "@/lib/savings-types";
import { IconChevronRight, IconPlus } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";

import { SavingsTypeIcon } from "./SavingsTypeIcon";

/**
 * The dashed "Neues Konto" tile at the end of the grid. A tap opens a sheet
 * where the person picks the account type; picking one creates the account at
 * once and opens it (named later via the pencil, like everywhere else).
 */
export function NewAccountTile() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cx(
          "flex h-full min-h-40 w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-tile border-[1.5px] border-dashed border-line p-4 text-muted",
          "transition duration-(--motion-fast) ease-standard hover:border-accent/60 hover:text-accent",
          focusRing,
        )}
      >
        <IconPlus className="h-6 w-6" />
        <span className="text-[15px] font-bold">Neues Konto</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Neues Konto">
        <p className="mx-1 text-callout text-muted">Was für ein Konto ist es?</p>
        <ul className="mt-3 space-y-2">
          {SAVINGS_ACCOUNT_TYPES.map((type) => {
            const info = SAVINGS_TYPE_INFO[type];
            return (
              <li key={type}>
                <form action={addSavingsAccount}>
                  <input type="hidden" name="type" value={type} />
                  <button
                    type="submit"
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
                </form>
              </li>
            );
          })}
        </ul>
        <p className="mx-1 mt-3 text-[13px] text-faint">Name und Art kannst du später ändern.</p>
      </Sheet>
    </>
  );
}
