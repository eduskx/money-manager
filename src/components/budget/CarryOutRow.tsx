"use client";

import { useState, useTransition } from "react";

import { setCarryOverride } from "@/lib/actions";
import { parseAmount } from "@/lib/calc";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { AmountField, Button, cx, focusRing, Sheet, Toast, useToast } from "@/components/ui";
import { FAILED } from "@/lib/messages";

/** What a month passes on to the next existing month (Edu's pick B, 2026-12-21). */
export type CarryOut = {
  /** The receiving month: the value set by hand is stored there. */
  nextMonthId: string;
  /** "August" or "August 2027". */
  nextName: string;
  amount: number;
  /** The computed carry when `amount` was set by hand, else null. */
  computed: number | null;
  /** Running month with money still reserved: what the computed carry adds up to. */
  parts: CarryParts | null;
};

export type CarryParts = {
  /** The hero's "Wirklich übrig". */
  free: number;
  /** Richtwerte with money still set aside. */
  unspent: { id: string; icon: string; name: string; amount: number }[];
};

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatEuro(Math.abs(n))}`;

/**
 * "Geht in den ‹Monat›" as a tinted card under the Einnahmen and Rücklagen
 * tiles (S2 card, P3 Edu's pick A, 2026-12-21): what really carries into the
 * next month and an "Anpassen" pill. A tap opens a sheet to set it by hand, a
 * quick fix for months whose bookings don't add up; the difference stays
 * visible as a correction. While a Richtwert still reserves money, the card
 * shows why more carries over than the hero says is left (Edu's pick A,
 * 2026-12-30); a carry set by hand replaces that sum, so it is hidden then.
 */
export function CarryOutRow({ carryOut }: { carryOut: CarryOut }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const { amount, computed, nextName, parts } = carryOut;
  // Only a value set by hand needs a note; the card itself says it can be changed.
  const note = computed === null ? null : `Von dir angepasst: ${signed(amount - computed)}`;

  return (
    <div className="mt-4">
      {/* One button for the whole card: the "Anpassen" pill only shows that
          it can be tapped (Granola 2026-12-21: make the correction obvious). */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "min-h-16 w-full rounded-tile bg-accent/12 px-4 py-3 text-left",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-accent/18",
          focusRing,
        )}
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-caption font-bold text-accent">
              Geht in den {nextName}
            </span>
            <span className="block text-headline font-extrabold tabular-nums">
              {formatEuro(amount)}
            </span>
            {note && <span className="block truncate text-caption text-muted">{note}</span>}
          </span>
          <span className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-surface px-3.5 text-callout font-bold text-accent">
            Anpassen
          </span>
        </span>
        {parts && computed === null && (
          <span className="mt-3 block border-t border-ink/10 pt-2">
            <CarrySum parts={parts} />
            <span className="mt-1 block text-caption text-muted">
              Was du davon noch ausgibst, geht nicht mit.
            </span>
          </span>
        )}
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

/** "Wirklich übrig" plus one line per Richtwert. Spans: it also sits inside a button. */
function CarrySum({ parts }: { parts: CarryParts }) {
  return (
    <>
      <SumLine label="Wirklich übrig" value={formatEuro(parts.free)} />
      {parts.unspent.map((u) => (
        <SumLine
          key={u.id}
          icon={u.icon}
          label={`${u.name}, noch reserviert`}
          value={`+ ${formatEuro(u.amount)}`}
        />
      ))}
    </>
  );
}

function SumLine({ icon, label, value }: { icon?: string; label: string; value: string }) {
  return (
    <span className="flex justify-between gap-3 py-1 text-callout">
      <span className="min-w-0 break-words">
        {icon && <span aria-hidden>{icon} </span>}
        {label}
      </span>
      <span className="shrink-0 font-semibold tabular-nums">{value}</span>
    </span>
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
  const { nextMonthId, nextName, amount, computed, parts } = carryOut;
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
      {parts && (
        <div className="mt-4 border-b border-line pb-2">
          <CarrySum parts={parts} />
        </div>
      )}
      <dl className={cx("text-callout tabular-nums", parts ? "mt-1" : "mt-3")}>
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
          {FAILED}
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
          Wieder automatisch berechnen
        </Button>
      )}
    </Sheet>
  );
}
