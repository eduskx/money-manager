"use client";

import { useId, useState, useTransition } from "react";

import { setBankAccountRole } from "@/lib/bank/actions";
import type { AccountRole } from "@/lib/bank/roles";
import type { AccountView } from "@/lib/bank/view";
import { fieldClass } from "@/components/styles";
import { Button, cx, Sheet } from "@/components/ui";

const NEW = "new";

const OPTIONS: { role: AccountRole; title: string; text: string }[] = [
  { role: "BUDGET", title: "Budget", text: "Gehalt, Miete, Einkäufe. Umsätze landen in „Umsätze“ und zählen im Monat." },
  { role: "SAVINGS", title: "Sparkonto", text: "Zählt nicht im Budget. Kontostand und Bewegungen stehen unter Sparen." },
  { role: "UNUSED", title: "Nicht verwenden", text: "Wird nicht abgerufen." },
];

/**
 * "Wofür ist dieses Konto?" (Edu's pick A, 2026-12-18): three roles as
 * radio cards; a savings account picks the account under Sparen it feeds.
 */
export function AccountRoleSheet({
  account,
  savingsAccounts,
  onClose,
  onSaved,
}: {
  account: AccountView;
  savingsAccounts: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const name = useId();
  const [role, setRole] = useState<AccountRole>(account.role);
  const sameName = savingsAccounts.find((s) => s.name.toLowerCase() === account.label.toLowerCase());
  const [target, setTarget] = useState(account.savings?.id ?? sameName?.id ?? NEW);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function save() {
    startTransition(async () => {
      const ok = await setBankAccountRole({
        accountId: account.id,
        role,
        savingsAccountId: role === "SAVINGS" ? target : null,
      });
      if (!ok) {
        setFailed(true);
        return;
      }
      onSaved(role === "SAVINGS" ? "Steht jetzt unter Sparen" : role === "UNUSED" ? "Wird nicht mehr abgerufen" : "Zählt jetzt im Budget");
      onClose();
    });
  }

  return (
    <Sheet open onClose={onClose} title={account.iban ? `${account.label} · ${account.iban.slice(-4)}` : account.label}>
      <fieldset>
        <legend className="text-callout text-muted">Wofür ist dieses Konto?</legend>
        {OPTIONS.map((o) => (
          <label
            key={o.role}
            className={cx(
              "mt-3 flex cursor-pointer gap-3 rounded-tile border-[1.5px] p-4 transition-colors duration-(--motion-fast)",
              role === o.role ? "border-accent bg-sunken" : "border-line",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.role}
              checked={role === o.role}
              onChange={() => setRole(o.role)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-bold">{o.title}</span>
              <span className="mt-0.5 block text-callout text-muted">{o.text}</span>
              {o.role === "SAVINGS" && role === "SAVINGS" && (
                <span className="mt-3 block">
                  <span className="sr-only">Konto unter Sparen</span>
                  <select value={target} onChange={(e) => setTarget(e.target.value)} className={fieldClass}>
                    {savingsAccounts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    <option value={NEW}>Neues Konto „{account.label}“</option>
                  </select>
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      {account.bankSaysSavings && (
        <p className="mt-4 text-callout text-muted">Vorschlag der App: Die Bank meldet dieses Konto als Sparkonto.</p>
      )}
      {failed && (
        <p role="alert" className="mt-4 text-callout text-red-700 dark:text-red-400">
          Das hat nicht geklappt. Bitte versuch es noch einmal.
        </p>
      )}
      <Button size="lg" block className="mt-5" onClick={save} disabled={pending}>
        {pending ? "Wird gespeichert …" : "Speichern"}
      </Button>
    </Sheet>
  );
}
