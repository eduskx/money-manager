"use client";

import { useState, useTransition } from "react";

import { setCarryOverride } from "@/lib/actions";
import { parseAmount } from "@/lib/calc";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { IconChevronRight } from "@/components/icons";
import { AmountField, Button, cx, focusRing, Sheet, Toast, useToast } from "@/components/ui";

/** What a month passes on to the next existing month (Edu's pick B, 2026-12-21). */
export type CarryOut = {
  /** The receiving month: the value set by hand is stored there. */
  nextMonthId: string;
  /** "August" or "August 2027". */
  nextName: string;
  amount: number;
  /** The computed carry when `amount` was set by hand, else null. */
  computed: number | null;
};

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatEuro(Math.abs(n))}`;

/**
 * "Geht in den ‹Monat›" under the Budget head: what really carries into the
 * next month. A tap opens a sheet to set it by hand, a quick fix for months
 * whose bookings don't add up; the difference stays visible as a correction.
 */
export function CarryOutRow({ carryOut }: { carryOut: CarryOut }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const { amount, computed, nextName } = carryOut;
  const note =
    computed === null
      ? "antippen zum Korrigieren"
      : `Korrektur ${signed(amount - computed)} von Hand`;

  return (
    <div className="mt-3 border-t border-line pt-1">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-tile px-2 py-2.5 text-left",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken disabled:hover:bg-transparent",
          focusRing,
        )}
      >
        <span className="min-w-0 flex-1 text-callout font-semibold">
          Geht in den {nextName}
          <span className="block truncate text-caption font-normal text-muted">{note}</span>
        </span>
        <span className="text-callout font-semibold tabular-nums">{formatEuro(amount)}</span>
        <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
      </button>
      {open && (
        <CarryOutSheet
          carryOut={carryOut}
          onClose={() => setOpen(false)}
          onSaved={(text) => toast.show({ text })}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </div>
  );
}

function CarryOutSheet({
  carryOut,
  onClose,
  onSaved,
}: {
  carryOut: CarryOut;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const { nextMonthId, nextName, amount, computed } = carryOut;
  const calculated = computed ?? amount;
  const [input, setInput] = useState(() => formatAmountInput(amount));
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const value = parseAmount(input);

  function save(next: string | null, text: string) {
    startTransition(async () => {
      if (!(await setCarryOverride(nextMonthId, next))) {
        setFailed(true);
        return;
      }
      onSaved(text);
      onClose();
    });
  }

  return (
    <Sheet open onClose={onClose} title={`Geht in den ${nextName}`}>
      <p className="text-callout text-muted">
        Trag ein, was am Monatsende wirklich übrig war. Die App rechnet ab {nextName} damit weiter.
      </p>
      <AmountField
        className="mt-5"
        label="Übertrag"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <dl className="mt-3 text-callout tabular-nums">
        <div className="flex justify-between py-1.5">
          <dt className="text-muted">Laut App berechnet</dt>
          <dd className="font-semibold">{formatEuro(calculated)}</dd>
        </div>
        {value !== null && Math.round((value - calculated) * 100) !== 0 && (
          <div className="flex justify-between py-1.5">
            <dt className="text-muted">Korrektur</dt>
            <dd className="font-semibold">{signed(value - calculated)}</dd>
          </div>
        )}
      </dl>
      {failed && (
        <p role="alert" className="mt-4 text-callout text-red-700 dark:text-red-400">
          Das hat nicht geklappt. Bitte versuch es noch einmal.
        </p>
      )}
      <Button
        size="lg"
        block
        className="mt-5"
        disabled={pending || value === null}
        onClick={() => save(input, `Übertrag in den ${nextName} gesetzt`)}
      >
        {pending ? "Wird gespeichert …" : "Speichern"}
      </Button>
      {computed !== null && (
        <Button
          variant="secondary"
          size="lg"
          block
          className="mt-3"
          disabled={pending}
          onClick={() => save(null, "Übertrag wird wieder berechnet")}
        >
          Berechnung verwenden
        </Button>
      )}
    </Sheet>
  );
}
