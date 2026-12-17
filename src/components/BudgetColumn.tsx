import type { Section } from "@prisma/client";
import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import { EntryRow } from "@/components/EntryRow";
import { AddEntry } from "@/components/AddEntry";
import { EntryStatusPill } from "@/components/budget/EntryStatusPill";
import { ReserveAccountChip } from "@/components/budget/ReserveAccountChip";
import type { SavingsAccountOption } from "@/lib/tagesgeld";

// Die Zeilen eines Abschnitts (Einnahmen oder Rücklagen) mit „Neuer Eintrag".
// Steht im Sheet der jeweiligen Kachel (`budget/SectionTile`); Ausgaben-Spalten
// haben ihr eigenes Sheet (`budget/ExpenseColumnTile`).
export function BudgetColumn({
  section,
  entries,
  monthId,
  tracking = null,
  savingsAccounts = null,
}: {
  section: Section;
  entries: EntryView[];
  monthId: string;
  tracking?: EntryTracking;
  /** Rücklagen: the accounts a reserve can go to (chip under each row). */
  savingsAccounts?: SavingsAccountOption[] | null;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="space-y-0.5">
        {entries.map((e) => (
          <EntryRow
            key={e.id}
            id={e.id}
            label={e.label}
            amount={e.amount}
            formula={e.formula}
            status={
              savingsAccounts ? (
                <span className="flex flex-wrap justify-end gap-1">
                  <ReserveAccountChip
                    entryId={e.id}
                    label={e.label}
                    accountId={e.savingsAccountId}
                    accounts={savingsAccounts}
                  />
                  <EntryStatusPill entry={e} tracking={tracking} />
                </span>
              ) : (
                <EntryStatusPill entry={e} tracking={tracking} />
              )
            }
          />
        ))}
      </div>
      <AddEntry monthId={monthId} section={section} />
    </div>
  );
}
