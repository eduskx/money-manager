import { closeAutofillNote, switchToPreviousPlan } from "@/lib/month-autofill-actions";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { cx, focusRing } from "@/components/ui";

/**
 * Says that the app filled this month from the Monatsgrundlage (T4, Edu's
 * pick A, 2026-12-22), with a way back to last month's plan. Gone once
 * closed or once the other plan was taken.
 */
export function AutofillNote({
  monthId,
  monthName,
  carryFrom,
  previousName,
}: {
  monthId: string;
  monthName: string;
  /** Month whose rest carried in, if any. */
  carryFrom: string | null;
  /** Month whose plan can be taken instead, if there is one. */
  previousName: string | null;
}) {
  return (
    <aside className="relative mt-3.5 rounded-card bg-accent/12 py-3.5 pr-13 pl-4 text-callout">
      <p className="text-body font-bold">{monthName} ist schon ausgefüllt</p>
      <p className="mt-0.5">
        Alles aus deiner Monatsgrundlage{carryFrom ? `, dazu der Rest aus ${carryFrom}` : ""}.
      </p>
      {previousName && (
        <form action={switchToPreviousPlan}>
          <input type="hidden" name="monthId" value={monthId} />
          <ConfirmSubmit
            message={`Den Plan vom ${previousName} nehmen? Was du im ${monthName} schon am Plan geändert hast, wird ersetzt. Deine Umsätze bleiben.`}
            className={cx("-mb-1.5 min-h-11 rounded-field text-left font-bold text-accent", focusRing)}
          >
            Lieber den Plan vom {previousName} nehmen
          </ConfirmSubmit>
        </form>
      )}
      <form action={closeAutofillNote} className="absolute top-1 right-1">
        <input type="hidden" name="monthId" value={monthId} />
        <button
          type="submit"
          aria-label="Hinweis schließen"
          className={cx("grid h-11 w-11 place-items-center rounded-full text-lg text-muted hover:text-ink", focusRing)}
        >
          <span aria-hidden>✕</span>
        </button>
      </form>
    </aside>
  );
}
