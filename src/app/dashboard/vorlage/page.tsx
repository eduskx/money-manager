import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { clearTemplate } from "@/lib/actions";
import {
  totalsOfView,
  getOrCreateTemplate,
  loadMonthView,
} from "@/lib/month";
import { getSessionUser } from "@/lib/user";
import { getActiveHousehold } from "@/lib/household";
import { loadAccountOptions } from "@/lib/tagesgeld";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { BudgetBoard } from "@/components/BudgetBoard";
import { CarryOverSwitch } from "@/components/CarryOverSwitch";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { TemplateInfoButton } from "@/components/budget/TemplateInfoButton";

// Die Vorlage: gleiche Struktur wie ein Monat, dient aber als Grundlage für
// jeden neuen Monat (übernommen bei „Vorlage importieren"). Kopf = Variante V2:
// Erklärung hinter dem ⓘ, die zwei Funktionen als Chips.
export default async function VorlagePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const [user, template] = await Promise.all([
    getSessionUser(),
    getOrCreateTemplate({ householdId: household.id, userId: session.user.id }),
  ]);
  if (!user) redirect("/login");

  const view = await loadMonthView(template.id);
  const totals = totalsOfView(view);

  return (
    <div className="mx-auto w-full max-w-[1600px]">
        <SubPageHeader
          backHref="/dashboard/budget"
          backLabel="Budget"
          title="Vorlage"
          subtitle="Grundlage für jeden neuen Monat"
          action={
            <TemplateInfoButton>
              <p>
                Ein neuer Monat übernimmt die Vorlage in dem Moment, in dem du
                ihn über <strong className="text-ink">„Vorlage importieren“</strong>{" "}
                anlegst. Bestehende Monate bleiben unberührt: Änderungen hier
                wirken nicht rückwirkend.
              </p>
              {/* Says what the switch currently does, so the text never
                  claims a rule that is switched off. */}
              {household.carryOver ? (
                <p>
                  <strong className="text-ink">Vormonat übertragen ist an:</strong>{" "}
                  Was in einem Monat übrig bleibt, zählt im nächsten als
                  Einnahme mit. Änderst du einen früheren Monat, ziehen alle
                  folgenden automatisch nach.
                </p>
              ) : (
                <p>
                  <strong className="text-ink">Vormonat übertragen ist aus:</strong>{" "}
                  Jeder Monat steht für sich. Es geht nichts verloren: Schaltest
                  du wieder ein, ist alles wie zuvor.
                </p>
              )}
              <p>
                <strong className="text-ink">Vorlage leeren</strong> löscht alle
                Einträge und Kategorien der Vorlage. Bestehende Monate
                bleiben auch dabei unberührt.
              </p>
            </TemplateInfoButton>
          }
        />

        <ReadOnlyScope readOnly={household.role === "VIEWER"}>
        <div className="mt-4 flex flex-wrap items-center gap-2 px-1">
          <CarryOverSwitch enabled={household.carryOver} />
          <form action={clearTemplate}>
            <ConfirmSubmit
              message="Vorlage wirklich leeren? Alle Einträge UND alle Kategorien der Vorlage werden gelöscht. Bestehende Monate bleiben unberührt."
              className="inline-flex min-h-11 items-center rounded-full border border-red-300 px-3.5 text-callout font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              Vorlage leeren
            </ConfirmSubmit>
          </form>
        </div>

        {/* Gleicher Aufbau wie ein Monat */}
        <div className="mt-6">
          <BudgetBoard
            monthId={template.id}
            view={view}
            totals={totals}
            savingsAccounts={await loadAccountOptions(household.id)}
          />
        </div>
        </ReadOnlyScope>
    </div>
  );
}
