import { FAILED } from "@/lib/messages";
import { longMonth, monthsBetween, type InstallmentItem, type YearMonth } from "@/lib/installments";
import { LONG_MONTHS } from "@/lib/recurrence";

const REFUSED: Record<string, string> = {
  "not-found": "Das gibt es nicht mehr. Lade die Seite neu.",
  "no-category": "In diesem Monat fehlt die Kategorie. Such eine andere aus.",
  "estimate-category": "Diese Kategorie hat einen Richtwert. Such eine mit festen Beträgen aus.",
  "name-taken": "Einen Eintrag mit diesem Namen gibt es dort schon. Nimm einen anderen.",
  "not-due": "In diesem Monat läuft die Rate nicht.",
  "no-month": "Diesen Monat gibt es noch nicht. Leg ihn zuerst unter „Monat“ an.",
  invalid: "Prüf bitte deine Angaben.",
  forbidden: "Du darfst hier nichts ändern.",
};

export const refusedText = (reason: string) => REFUSED[reason] ?? FAILED;

/** The pill of a Rate: "Rate 2 von 6", "ab Januar", "abbezahlt". */
export function installmentPill(i: InstallmentItem, running: YearMonth): string {
  if (i.number !== null) return `Rate ${i.number} von ${i.count}`;
  if (i.state === "done") return "abbezahlt";
  // Within the next twelve months the name alone is clear.
  return `ab ${monthsBetween(running, i.first) < 12 ? LONG_MONTHS[i.first.month - 1] : longMonth(i.first)}`;
}
