"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatEuro } from "@/lib/format";
import type { CategoryChoice } from "@/lib/merchant-category";
import { setMerchantCategoryAction } from "@/lib/merchant-category-actions";
import type { SearchMerchant } from "@/lib/transaction-search";
import { RenameSheet } from "@/components/transactions/MerchantList";
import { Button, Card, Chip, Sheet, Switch, Toast, useToast } from "@/components/ui";
import { FAILED } from "@/lib/messages";

function summaryLine(m: SearchMerchant): string {
  const parts = [m.count === 1 ? "1 Umsatz" : `${m.count} Umsätze`];
  if (m.averageOut !== null) parts.push(`Ø ${formatEuro(m.averageOut)}`);
  if (m.mostlyIn) parts.push(`meist in ${m.mostlyIn}`);
  return parts.join(" · ");
}

/**
 * The merchant above the search results when they are all one merchant
 * (L4, Edu's pick A): "Umbenennen" opens the Händlernamen sheet,
 * "Kategorie" puts the merchant into one category from now on and, if
 * wanted, moves the found bookings too.
 */
export function SearchMerchantCard({
  merchant: m,
  categories,
  readOnly,
}: {
  merchant: SearchMerchant;
  categories: CategoryChoice[];
  readOnly: boolean;
}) {
  const [sheet, setSheet] = useState<"rename" | "category" | null>(null);
  const toast = useToast();
  const done = (text: string) => {
    setSheet(null);
    toast.show({ text });
  };
  const canSort = !readOnly && m.ruleKey !== null && categories.length > 0;

  return (
    <>
      <Card className="mt-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
            {m.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold">{m.name}</p>
            <p className="text-caption text-muted tabular-nums">{summaryLine(m)}</p>
            {m.own && <p className="truncate text-caption text-muted">Bank: {m.bankName}</p>}
          </div>
        </div>
        {!readOnly && (
          <div className="mt-3.5 flex gap-3">
            <Button variant="secondary" block onClick={() => setSheet("rename")}>
              Umbenennen
            </Button>
            {canSort && (
              <Button block onClick={() => setSheet("category")}>
                Kategorie
              </Button>
            )}
          </div>
        )}
      </Card>

      <RenameSheet
        // Fresh field on every open.
        key={sheet === "rename" ? "rename-open" : "rename-closed"}
        merchant={sheet === "rename" ? m : null} onClose={() => setSheet(null)} onDone={done} />
      {canSort && (
        <CategorySheet
          key={sheet === "category" ? "category-open" : "category-closed"}
          open={sheet === "category"}
          merchant={m}
          categories={categories}
          onClose={() => setSheet(null)}
          onDone={done}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

/**
 * "‹Händler› immer in": learns the rule and, if wanted, moves the given
 * bookings too. Used by the search card and the merchant page (`scope`
 * only changes the wording of the switch).
 */
export function CategorySheet({
  open,
  merchant: m,
  categories,
  scope = "search",
  onClose,
  onDone,
}: {
  open: boolean;
  merchant: SearchMerchant;
  categories: CategoryChoice[];
  scope?: "search" | "merchant";
  onClose: () => void;
  onDone: (toast: string) => void;
}) {
  const router = useRouter();
  const [category, setCategory] = useState<string | null>(
    categories.find((c) => c.name === m.mostlyIn)?.name ?? null,
  );
  const [resort, setResort] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const found = m.transactionIds.length;

  function save() {
    if (!category || !m.ruleKey) return;
    const key = m.ruleKey;
    setError(null);
    startBusy(async () => {
      const result = await setMerchantCategoryAction({ key, category, transactionIds: m.transactionIds, resort });
      if (!result.ok) {
        setError(FAILED);
        return;
      }
      const moved = result.moved === 1 ? "1 Umsatz umsortiert" : `${result.moved} Umsätze umsortiert`;
      onDone(resort ? `${m.name} immer in ${result.category} · ${moved}` : `${m.name} immer in ${result.category}`);
      router.refresh();
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title={`${m.name} immer in`}>
      <p className="mx-1 -mt-1 text-callout text-muted">Gilt für neue Umsätze. Bestehende wählst du unten.</p>
      <fieldset className="mx-1 mt-4">
        <legend className="sr-only">Kategorie</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <Chip key={c.name} selected={c.name === category} onClick={() => setCategory(c.name)}>
              {c.emoji && (
                <span aria-hidden className="mr-1.5">
                  {c.emoji}
                </span>
              )}
              {c.name}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="mx-1 mt-5 flex items-center gap-3 border-t border-line pt-4">
        <div className="min-w-0 flex-1">
          <p id="resort-found" className="text-body font-semibold">
            {scope === "merchant"
              ? found === 1
                ? "Auch den bisherigen umsortieren"
                : `Auch die ${found} bisherigen umsortieren`
              : found === 1
                ? "Auch den gefundenen umsortieren"
                : `Auch die ${found} gefundenen umsortieren`}
          </p>
          <p className="text-caption text-muted">Von Hand zugeordnete bleiben, wo sie sind</p>
        </div>
        <Switch checked={resort} onChange={setResort} aria-labelledby="resort-found" />
      </div>

      {error && (
        <p role="alert" className="mx-1 mt-3 text-callout text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <Button block className="mt-5" disabled={busy || !category} onClick={save}>
        Übernehmen
      </Button>
    </Sheet>
  );
}
