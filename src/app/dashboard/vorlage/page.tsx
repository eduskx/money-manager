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

// The standard plan (stored as the household's template month): same layout
// as a month. A new month copies the previous month's plan; the standard plan
// is only the source for the first month and when chosen on an empty month.
// Lives under Profil since S3 (simplify plan). Head = V2: explanation behind
// the ⓘ, the two functions as chips.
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
          backHref="/dashboard/profil?tab=budget"
          backLabel="Einstellungen"
          title="Standardplan"
          subtitle="Für den ersten Monat und Neustarts"
          action={
            <TemplateInfoButton>
              <p>
                Ein neuer Monat übernimmt normalerweise den Plan des Vormonats.
                Den Standardplan nimmst du, wenn es keinen Vormonat gibt oder
                du bei einem leeren Monat{" "}
                <strong className="text-ink">„Lieber mit dem Standardplan starten“</strong>{" "}
                wählst. Bestehende Monate bleiben unberührt: Änderungen hier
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
                <strong className="text-ink">Standardplan leeren</strong> löscht alle
                Einträge und Kategorien des Standardplans. Bestehende Monate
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
              message="Standardplan wirklich leeren? Alle Einträge UND alle Kategorien des Standardplans werden gelöscht. Bestehende Monate bleiben unberührt."
              className="inline-flex min-h-11 items-center rounded-full border border-red-300 px-3.5 text-callout font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              Standardplan leeren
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
