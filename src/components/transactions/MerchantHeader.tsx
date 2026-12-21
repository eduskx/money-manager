"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatEuro } from "@/lib/format";
import type { CategoryChoice } from "@/lib/merchant-category";
import { confirmMerchantName } from "@/lib/merchant-name-actions";
import type { SearchMerchant } from "@/lib/transaction-search";
import { RenameSheet } from "@/components/transactions/MerchantList";
import { CategorySheet } from "@/components/transactions/SearchMerchantCard";
import { Button, Card, Toast, useToast } from "@/components/ui";
import { FAILED } from "@/lib/messages";

function Stat({ value, label }: { value: string; label: string }) {
  return (
    // Label first for screen readers, shown under the value.
    <div className="flex min-w-0 flex-col-reverse justify-end rounded-tile bg-sunken px-3 py-2.5">
      <dt className="truncate text-caption text-muted">{label}</dt>
      <dd className="line-clamp-2 text-callout font-bold break-words tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Head of the merchant page (S5, Edu's pick A): name, bank name, a few
 * numbers, "Umbenennen" and "Kategorie" (the sheets of the Händlernamen
 * list and the search card), and "Passt so" while the merchant is unchecked.
 */
export function MerchantHeader({
  merchant: m,
  categories,
  readOnly,
}: {
  merchant: SearchMerchant;
  categories: CategoryChoice[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"rename" | "category" | null>(null);
  const [busy, startBusy] = useTransition();
  const toast = useToast();
  const done = (text: string) => {
    setSheet(null);
    toast.show({ text });
  };
  const canSort = !readOnly && m.ruleKey !== null && categories.length > 0;

  function keep() {
    startBusy(async () => {
      if (!(await confirmMerchantName(m.key))) {
        toast.show({ text: FAILED });
        return;
      }
      toast.show({ text: `„${m.bankName}“ ist geprüft` });
      router.refresh();
    });
  }

  return (
    <>
      <Card padding="lg" className="mt-2">
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-accent/15 text-headline font-bold text-accent"
          >
            {m.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-headline font-bold break-words">{m.name}</h1>
            {m.own && <p className="text-caption text-muted break-words">Bei der Bank: {m.bankName}</p>}
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-2">
          <Stat value={String(m.count)} label={m.count === 1 ? "Umsatz" : "Umsätze"} />
          <Stat value={m.averageOut === null ? "–" : formatEuro(m.averageOut)} label="Ø Betrag" />
          <Stat value={m.mostlyIn ?? "–"} label="meist in" />
        </dl>

        {!readOnly && (
          <div className="mt-4 flex gap-3">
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

        {!readOnly && !m.checked && (
          <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold">Name prüfen</p>
              <p className="text-caption text-muted break-words">Passt „{m.bankName}“ so?</p>
            </div>
            <Button variant="secondary" size="sm" disabled={busy} onClick={keep}>
              Passt so
            </Button>
          </div>
        )}
      </Card>

      <RenameSheet
        // Fresh field on every open.
        key={sheet === "rename" ? "rename-open" : "rename-closed"}
        merchant={sheet === "rename" ? m : null}
        onClose={() => setSheet(null)}
        onDone={done}
      />
      {canSort && (
        <CategorySheet
          key={sheet === "category" ? "category-open" : "category-closed"}
          open={sheet === "category"}
          merchant={m}
          categories={categories}
          scope="merchant"
          onClose={() => setSheet(null)}
          onDone={done}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}
