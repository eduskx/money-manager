import { closeAutofillNote } from "@/lib/month-autofill-actions";
import { SubmitButton } from "@/components/SubmitButton";
import { cx, focusRing } from "@/components/ui";

/**
 * Says that the app filled this month from the Monatsgrundlage (T4, Edu's
 * pick A, 2026-12-22). Gone once closed.
 */
export function AutofillNote({
  monthId,
  monthName,
  carryFrom,
}: {
  monthId: string;
  monthName: string;
  /** Month whose rest carried in, if any. */
  carryFrom: string | null;
}) {
  return (
    <aside className="relative mt-3.5 rounded-card bg-accent/12 py-3.5 pr-13 pl-4 text-callout">
      <p className="text-body font-bold">{monthName} ist schon ausgefüllt</p>
      <p className="mt-0.5">
        Alles aus deiner Monatsgrundlage{carryFrom ? `, dazu der Rest aus ${carryFrom}` : ""}.
      </p>
      <form action={closeAutofillNote} className="absolute top-1 right-1">
        <input type="hidden" name="monthId" value={monthId} />
        <SubmitButton
          aria-label="Hinweis schließen"
          className={cx("grid h-11 w-11 place-items-center rounded-full text-lg text-muted hover:text-ink", focusRing)}
        >
          <span aria-hidden>✕</span>
        </SubmitButton>
      </form>
    </aside>
  );
}
