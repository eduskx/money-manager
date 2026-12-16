import type { Section } from "@prisma/client";
import type { EntryView } from "@/lib/month";
import { EntryRow } from "@/components/EntryRow";
import { AddEntry } from "@/components/AddEntry";

// Die Zeilen eines Abschnitts (Einnahmen oder Abzüge) mit „Neuer Eintrag".
// Ausgaben-Spalten nutzen das nicht mehr: Sie sind Kacheln, ihre Posten stehen
// im Sheet (`budget/ExpenseColumnTile`).
//
// `share`: Anteil an den Einnahmen in Prozent (0–100). Zeigt darüber einen
// Balken (bei den Abzügen).
export function BudgetColumn({
  section,
  entries,
  monthId,
  share,
}: {
  section: Section;
  entries: EntryView[];
  monthId: string;
  share?: number;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      {/* Anteilsbalken: nur die Zahl rechts daneben, ohne Beschriftung. */}
      {typeof share === "number" && (
        <div className="mt-2 mb-0.5 flex items-center gap-2">
          <span className="bar-track h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
            <span
              className="block h-full rounded-full bg-accent"
              style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
            />
          </span>
          <span className="shrink-0 text-[11px] font-bold text-muted tabular-nums">
            {Math.round(share)} %
          </span>
        </div>
      )}

      <div className="space-y-0.5">
        {entries.map((e) => (
          <EntryRow
            key={e.id}
            id={e.id}
            label={e.label}
            amount={e.amount}
            formula={e.formula}
          />
        ))}
      </div>
      <AddEntry monthId={monthId} section={section} />
    </div>
  );
}
