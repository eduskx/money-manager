"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode, type Ref } from "react";

import { parseMoney } from "@/lib/calc";
import type { SetupCategory } from "@/lib/first-plan";
import { finishSetup } from "@/lib/first-plan-actions";
import { formatAmountInput } from "@/lib/format";
import { CallbackToast } from "@/components/bank/BankSync";
import { ConnectSheet } from "@/components/bank/ConnectSheet";
import { IconBank, IconChevronLeft, IconList } from "@/components/icons";
import { Button, Card, cx, focusRing, TextField, Toast, useToast } from "@/components/ui";

import { CategoryList } from "./CategoryList";

type StepName = "bank" | "salary" | "categories";
type HeadingRef = { headingRef: Ref<HTMLHeadingElement> };

type SetupWizardProps = {
  /** null = this member can't use bank sync, so the step is left out. */
  bank: { connected: boolean; hasCredential: boolean; hasPasskey: boolean } | null;
  /** Salary found in the bookings, to prefill the field. */
  salary: number | null;
  /** Own categories still in the Monatsgrundlage. */
  categories: SetupCategory[];
};

/**
 * The guided setup, one question per screen (Edu's pick A, 2026-12-29):
 * connect the bank, enter the salary, add own categories. The bank and the
 * Monatsgrundlage can both be skipped. Nothing is saved before the end, except
 * the bank connection, which leaves the app and comes back to the next step.
 */
export function SetupWizard({ bank, salary, categories: known }: SetupWizardProps) {
  const steps: StepName[] = bank ? ["bank", "salary", "categories"] : ["salary", "categories"];
  const first = bank?.connected ? 1 : 0;
  const [index, setIndex] = useState(first);
  const [income, setIncome] = useState(salary === null ? "" : formatAmountInput(salary));
  const [incomeError, setIncomeError] = useState<string>();
  const [categories, setCategories] = useState(known);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const toast = useToast();
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(index);

  // A new step reads like a new page: start at the top, at its heading.
  useEffect(() => {
    if (shown.current === index) return;
    shown.current = index;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [index]);

  function go(to: number) {
    setError(null);
    setIndex(to);
  }

  function finish(amount: number | null) {
    setError(null);
    startSaving(async () => {
      const result = await finishSetup({ income: amount, categories });
      if (result?.error) setError(result.error);
    });
  }

  function saveIncome() {
    const amount = parseMoney(income);
    if (amount === null || amount <= 0) return setIncomeError("Trag ein, was im Monat reinkommt.");
    setIncomeError(undefined);
    go(index + 1);
  }

  const step = steps[index];
  const failure = error && (
    <p role="alert" className="mb-3 text-center text-callout font-semibold text-red-700 dark:text-red-400">
      {error}
    </p>
  );

  return (
    // Fills the screen, so the buttons sit in thumb reach. The negative margin
    // takes back the room the layout keeps for the tab bar, hidden here.
    <div className="mx-auto -mb-28 flex min-h-[calc(100dvh-3rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-[480px] flex-col lg:mb-0 lg:min-h-[640px]">
      <CallbackToast show={toast.show} />
      <div className="flex min-h-11 items-center gap-2">
        {index > first && (
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label="Zurück"
            className={cx(
              "-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-accent hover:bg-surface",
              focusRing,
            )}
          >
            <IconChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div role="img" aria-label={`Schritt ${index + 1} von ${steps.length}`} className="flex flex-1 gap-1.5">
          {steps.map((name, i) => (
            <span
              key={name}
              className={cx(
                "h-1 flex-1 rounded-full transition-colors duration-(--motion-base) ease-standard",
                i <= index ? "bg-accent" : "bg-line",
              )}
            />
          ))}
        </div>
      </div>

      {step === "bank" && bank && (
        <BankStep headingRef={heading} hasCredential={bank.hasCredential} hasPasskey={bank.hasPasskey} onSkip={() => go(index + 1)} />
      )}

      {step === "salary" && (
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            saveIncome();
          }}
        >
          <StepHead
            headingRef={heading}
            icon={<IconList className="h-7 w-7" />}
            title="Was kommt jeden Monat rein?"
            text="Das ist der Anfang deiner Monatsgrundlage. Mit ihr startet jeder neue Monat."
          />
          <Card className="mt-5">
            <TextField
              label="Gehalt im Monat"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00 €"
              value={income}
              error={incomeError}
              onChange={(e) => setIncome(e.target.value)}
            />
            {salary !== null && income === formatAmountInput(salary) && (
              <p className="mt-3 flex flex-wrap items-center gap-2 text-caption text-muted">
                <span className="rounded-full bg-accent/12 px-2.5 py-1 font-bold text-accent">Aus deinen Umsätzen</span>
                Stimmt das so?
              </p>
            )}
          </Card>
          <Actions>
            {failure}
            <Button type="submit" size="lg" block disabled={saving}>
              Weiter
            </Button>
            <Button variant="ghost" size="lg" block disabled={saving} onClick={() => finish(null)}>
              {saving ? "Einen Moment …" : "Ohne Monatsgrundlage starten"}
            </Button>
          </Actions>
        </form>
      )}

      {step === "categories" && (
        <>
          <StepHead
            headingRef={heading}
            title="Wofür gibst du Geld aus?"
            text="Leg an, was zu dir passt. Ändern kannst du alles auch später."
          />
          <CategoryList categories={categories} onChange={setCategories} />
          <Actions>
            {failure}
            <Button size="lg" block disabled={saving} onClick={() => finish(parseMoney(income))}>
              {saving ? "Einen Moment …" : "Fertig"}
            </Button>
          </Actions>
        </>
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </div>
  );
}

function StepHead({ headingRef, icon, title, text }: HeadingRef & { icon?: ReactNode; title: string; text: string }) {
  return (
    <header className="mt-4 px-1">
      {icon && (
        <span aria-hidden className="mb-4 grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-on-accent">
          {icon}
        </span>
      )}
      <h1 ref={headingRef} tabIndex={-1} className="text-title outline-none">
        {title}
      </h1>
      <p className="mt-1.5 text-body text-muted">{text}</p>
    </header>
  );
}

/** The buttons at the bottom of the screen. */
function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex flex-col gap-1 pt-8">{children}</div>;
}

const BANK_NEEDS = [
  "Ein kostenloses Konto bei Enable Banking. Darüber liest die App deine Umsätze.",
  "Etwa 5 Minuten, am besten am Computer. Wir führen dich durch.",
];

function BankStep({
  headingRef,
  hasCredential,
  hasPasskey,
  onSkip,
}: HeadingRef & { hasCredential: boolean; hasPasskey: boolean; onSkip: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <StepHead
        headingRef={headingRef}
        icon={<IconBank className="h-7 w-7" />}
        title="Verbinde zuerst deine Bank"
        text="Dann kommen deine Umsätze von selbst in die App. Sie kann nur lesen, nichts überweisen."
      />
      {!hasCredential && (
        <Card className="mt-5">
          <h2 className="text-section">Das brauchst du einmalig</h2>
          <ol className="mt-3 flex flex-col gap-3 text-callout">
            {BANK_NEEDS.map((text, i) => (
              <li key={text} className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent font-extrabold text-on-accent"
                >
                  {i + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
        </Card>
      )}
      <Actions>
        <Button size="lg" block onClick={() => setOpen(true)}>
          Bank verbinden
        </Button>
        <Button variant="ghost" size="lg" block onClick={onSkip}>
          Später verbinden
        </Button>
      </Actions>
      {open && (
        <ConnectSheet open onClose={() => setOpen(false)} hasCredential={hasCredential} hasPasskey={hasPasskey} />
      )}
    </>
  );
}
