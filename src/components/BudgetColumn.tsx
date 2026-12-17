import type { Section } from "@prisma/client";
import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import { EntryRow } from "@/components/EntryRow";
import { AddEntry } from "@/components/AddEntry";
import { EntryStatusPill } from "@/components/budget/EntryStatusPill";

// Die Zeilen eines Abschnitts (Einnahmen oder Rücklagen) mit „Neuer Eintrag".
// Steht im Sheet der jeweiligen Kachel (`budget/SectionTile`); Ausgaben-Spalten
// haben ihr eigenes Sheet (`budget/ExpenseColumnTile`).
export function BudgetColumn({
  section,
  entries,
  monthId,
  tracking = null,
}: {
  section: Section;
  entries: EntryView[];
  monthId: string;
  tracking?: EntryTracking;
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
            status={<EntryStatusPill entry={e} tracking={tracking} />}
          />
        ))}
      </div>
      <AddEntry monthId={monthId} section={section} />
    </div>
  );
}
