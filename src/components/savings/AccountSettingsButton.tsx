"use client";

import { useState } from "react";

import { deleteSavingsAccount, renameSavingsAccount } from "@/lib/actions";
import type { SavingsAccountType } from "@/lib/savings-types";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableHead } from "@/components/EditableHead";
import { IconGear, IconTrash } from "@/components/icons";
import { cx, focusRing, Sheet } from "@/components/ui";

import { SavingsTypeSwitch } from "./SavingsTypeSwitch";

/**
 * The gear next to the account's name (Edu's pick A, 2026-12-23): name, type
 * and delete live in a sheet, so nobody scrolls past every movement to reach
 * them. Same place for typed and bank-linked accounts.
 */
export function AccountSettingsButton({
  accountId,
  name,
  type,
  canDelete,
}: {
  accountId: string;
  name: string;
  type: SavingsAccountType;
  /** False for the last account: the overview must never be empty. */
  canDelete: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Konto-Einstellungen"
        onClick={() => setOpen(true)}
        className={cx(
          "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink/7 text-ink",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-ink/12",
          focusRing,
        )}
      >
        <IconGear className="h-[22px] w-[22px]" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Konto-Einstellungen">
        <div className="mt-2 space-y-5">
          <div>
            <p className="mx-1 text-caption font-semibold text-muted">Name</p>
            <div className="mt-0.5 px-1">
              <EditableHead
                id={accountId}
                name={name}
                rename={{ action: renameSavingsAccount, label: "Name des Kontos" }}
                className="text-body font-bold"
              />
            </div>
          </div>

          <SavingsTypeSwitch accountId={accountId} type={type} />

          {canDelete && (
            <form action={deleteSavingsAccount} className="border-t border-line pt-3">
              <input type="hidden" name="id" value={accountId} />
              <ConfirmSubmit
                confirm={{ title: `Konto „${name}“ löschen?`, text: "Alles, was du dort eingetragen hast, ist dann endgültig weg.", action: "Löschen" }}
                className="inline-flex min-h-11 items-center gap-2 rounded-field px-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <IconTrash className="h-4 w-4" />
                Konto löschen
              </ConfirmSubmit>
            </form>
          )}
        </div>
      </Sheet>
    </>
  );
}
