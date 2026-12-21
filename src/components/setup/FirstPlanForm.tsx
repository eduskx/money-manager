"use client";

import { useActionState, useState } from "react";

import { setupFirstPlan } from "@/lib/actions";
import { FIRST_PLAN_CATEGORIES, type FirstPlanState } from "@/lib/first-plan";
import { Button, Card, Switch, TextField, cx } from "@/components/ui";

const initial: FirstPlanState = { status: "idle" };

/**
 * The guided first plan: what comes in, which categories to start with.
 * One screen, three fields, one button. Everything else (more categories,
 * single fixed costs) happens later in the budget.
 */
export function FirstPlanForm() {
  const [state, action, pending] = useActionState(setupFirstPlan, initial);
  // Controlled, because React resets an uncontrolled <form action> after
  // every submit, and a validation error would wipe what was typed.
  const [income, setIncome] = useState("");
  const [chosen, setChosen] = useState<boolean[]>(() => FIRST_PLAN_CATEGORIES.map(() => true));
  const [limits, setLimits] = useState<string[]>(() => FIRST_PLAN_CATEGORIES.map(() => ""));
  const error = state.status === "error" ? state : null;

  return (
    <form action={action} className="mt-6 flex flex-col gap-4">
      <Card padding="lg">
        <h2 className="text-section">1 · Einnahmen</h2>
        <p className="mt-1 text-callout text-muted">Was kommt im Monat rein, nach Steuern?</p>
        <TextField
          className="mt-4"
          label="Netto-Einkommen pro Monat (€)"
          name="income"
          inputMode="decimal"
          autoComplete="off"
          placeholder="z. B. 2.400"
          value={income}
          onChange={(e) => setIncome(e.target.value)}
          error={error?.field === "income" ? error.message : undefined}
          hint="Mehrere Einkommen trägst du danach unter „Monat“ ein."
        />
      </Card>

      <Card padding="lg">
        <h2 className="text-section">2 · Kategorien</h2>
        <p className="mt-1 text-callout text-muted">Womit willst du starten? Umbenennen und ergänzen geht jederzeit.</p>
        <ul className="mt-3 flex flex-col">
          {FIRST_PLAN_CATEGORIES.map((category, i) => {
            const labelId = `first-plan-cat-${i}`;
            return (
              <li key={category.name} className="border-line py-3 not-first:border-t">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div id={labelId} className="text-body font-bold">
                      {category.name}
                    </div>
                    <div className="truncate text-caption text-muted">{category.hint}</div>
                  </div>
                  <Switch
                    aria-labelledby={labelId}
                    checked={chosen[i]}
                    onChange={(next) => setChosen((prev) => prev.map((v, j) => (j === i ? next : v)))}
                  />
                  {chosen[i] && <input type="hidden" name={`cat-${i}`} value="on" />}
                </div>
                {category.budget && chosen[i] && (
                  <TextField
                    className="mt-2"
                    label={`Budget für ${category.name} (€, optional)`}
                    name={`limit-${i}`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="z. B. 400"
                    value={limits[i]}
                    onChange={(e) => setLimits((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {(error?.field === "categories" || error?.field === "limit") && (
          <p role="alert" className="mt-2 text-caption text-red-700 dark:text-red-400">
            {error.message}
          </p>
        )}
      </Card>

      {error?.field === "form" && (
        <p role="alert" className="px-1 text-caption text-red-700 dark:text-red-400">
          {error.message}
        </p>
      )}

      <Button type="submit" size="lg" block disabled={pending} className={cx(pending && "opacity-70")}>
        {pending ? "Wird angelegt …" : "Plan anlegen"}
      </Button>
      <p className="px-1 text-center text-caption text-muted">
        Daraus entsteht dein Plan für diesen Monat. Jeder weitere Monat übernimmt den Plan des Vormonats.
      </p>
    </form>
  );
}
