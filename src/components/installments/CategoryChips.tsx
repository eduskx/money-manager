import type { InstallmentColumn } from "@/lib/installment-plans";
import { categoryIcon } from "@/components/budget/column-status";
import { Chip } from "@/components/ui";

/** The categories a Rate can live in (fixed amounts only). */
export function CategoryChips({
  columns,
  value,
  onChange,
}: {
  columns: Omit<InstallmentColumn, "budgetLimit">[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mx-1 text-callout font-semibold text-muted">Kategorie</legend>
      {columns.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {columns.map((c) => (
            <Chip key={c.id} selected={value === c.id} onClick={() => onChange(c.id)}>
              <span aria-hidden className="mr-1.5">
                {categoryIcon({ ...c, budgetLimit: null })}
              </span>
              {c.name}
            </Chip>
          ))}
        </div>
      ) : (
        <p className="mx-1 mt-1 text-callout text-muted">
          Für Raten brauchst du eine Kategorie mit festen Beträgen. Leg unter „Monat“ zuerst eine an.
        </p>
      )}
    </fieldset>
  );
}
