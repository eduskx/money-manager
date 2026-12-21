"use client";

import { useActionState } from "react";

import {
  deleteHousehold,
  leaveHousehold,
  type HouseholdActionState,
} from "@/lib/household-actions";
import { cx, focusRing } from "@/components/ui";

const dangerButton = cx(
  "min-h-11 w-full rounded-full px-4 text-callout font-semibold text-red-600 transition",
  "hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40",
  focusRing,
);

/** Leave and delete, red and behind a confirmation like every destructive step. */
export function HouseholdDangerZone({
  householdId,
  householdName,
  canLeave,
  canDelete,
}: {
  householdId: string;
  householdName: string;
  canLeave: boolean;
  canDelete: boolean;
}) {
  const [leaveState, leave] = useActionState<HouseholdActionState, FormData>(leaveHousehold, {});
  const [deleteState, remove] = useActionState<HouseholdActionState, FormData>(deleteHousehold, {});
  const error = leaveState.error ?? deleteState.error;

  if (!canLeave && !canDelete) return null;

  return (
    <div className="flex flex-col gap-1">
      {canLeave && (
        <form action={leave}>
          <input type="hidden" name="householdId" value={householdId} />
          <button
            type="submit"
            className={dangerButton}
            onClick={(e) => {
              if (!window.confirm(`„${householdName}“ wirklich verlassen? Du siehst die Daten danach nicht mehr, bis dich jemand neu einlädt.`)) e.preventDefault();
            }}
          >
            Haushalt verlassen
          </button>
        </form>
      )}
      {canDelete && (
        <form action={remove}>
          <input type="hidden" name="householdId" value={householdId} />
          <button
            type="submit"
            className={dangerButton}
            onClick={(e) => {
              if (!window.confirm(`„${householdName}“ wirklich löschen? Alle Monate, die Monatsgrundlage und alle Sparkonten gehen verloren, für alle Mitglieder.`)) e.preventDefault();
            }}
          >
            Haushalt löschen
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="px-4 text-center text-callout text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
