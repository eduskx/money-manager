"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";

import { setEntryDueDay, setEntryMarkedPaid, setEntryRecurrence } from "@/lib/actions";
import {
  entryStatusView,
  type EntryTracking,
  type StatusKind,
  type StatusTone,
} from "@/lib/entry-pill";
import { formatEuro } from "@/lib/format";
import {
  dueMonths,
  isDueIn,
  isMonthly,
  LONG_MONTHS,
  REPEAT_LABEL,
  repeatBadge,
  REPEAT_OPTIONS,
  SHORT_MONTHS,
  type RepeatMonths,
} from "@/lib/recurrence";
import {
  installmentBasisLabel,
  installmentLabel,
  installmentSpan,
  isInstallment,
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
  normalizeInstallment,
} from "@/lib/installments";
import { IconCalendar, IconCheck, IconRefresh } from "@/components/icons";
import { InstallmentSheet } from "@/components/installments/InstallmentSheet";
import { Button, Chip, cx, focusRing, Sheet, Stepper } from "@/components/ui";

import { DayGrid, DayPicker } from "./DayPicker";
import { EntryLinkSection } from "./EntryLink";
import { MonthPicker } from "./MonthPicker";

const TEXT_TONE: Record<StatusTone, string> = {
  positive: "text-muted",
  warning: "text-warning",
  muted: "text-muted",
};

export type StatusEntry = {
  id: string;
  label: string;
  section: string;
  amount: number;
  dueDay: number | null;
  repeatMonths: number | null;
  dueMonth: number | null;
  /** Its Rate: "Wie oft?" is then the sheet of that Rate. */
  installmentId?: string | null;
  installmentCount?: number | null;
  installmentFromYear?: number | null;
  installmentFromMonth?: number | null;
  matchKey: string | null;
  matchName?: string | null;
  paid: number;
  markedPaid: boolean;
};

/** The round mark itself: filled check = paid, ! = overdue, half = partly paid. */
function StatusMark({ kind }: { kind: StatusKind }) {
  const ring = "grid h-6 w-6 place-items-center rounded-full";
  switch (kind) {
    case "paid":
      return (
        <span className={cx(ring, "bg-positive text-surface")}>
          <IconCheck className="h-3.5 w-3.5 [stroke-width:3]" />
        </span>
      );
    case "overdue":
      return (
        <span
          className={cx(
            ring,
            "border-2 border-warning text-[13px] font-extrabold text-warning",
          )}
        >
          !
        </span>
      );
    case "partial":
      return (
        <span className={cx(ring, "overflow-hidden border-2 border-positive")}>
          <span className="h-full w-full bg-[linear-gradient(90deg,var(--positive)_50%,transparent_50%)]" />
        </span>
      );
    case "open":
      return <span className={cx(ring, "border-2 border-faint")} />;
    case "plan":
      return <IconCalendar className="h-5 w-5 text-faint" />;
  }
}

const thisMonth = () => {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
};

type MarkedPaid = { shown: StatusEntry; toggle: () => void };

/**
 * Ticking an entry as paid by hand, shown at once (optimistic) until the
 * server answers. One per row, shared by the icon and the status line.
 */
export function useMarkedPaid(entry: StatusEntry): MarkedPaid {
  const router = useRouter();
  const [marked, setMarked] = useOptimistic(entry.markedPaid);
  const [, startTransition] = useTransition();
  const shown =
    marked === entry.markedPaid ? entry : { ...entry, markedPaid: marked, paid: marked ? entry.amount : 0 };
  return {
    shown,
    toggle: () =>
      startTransition(async () => {
        const next = !entry.markedPaid;
        setMarked(next);
        await setEntryMarkedPaid(entry.id, next);
        // An open sheet keeps its props; fetch the month again so the
        // "Noch offen" line follows too.
        router.refresh();
      }),
  };
}

/**
 * Paid / open status of a plan entry as an icon left of its name (Edu's pick
 * 2026-12-18, replaces the pill). With bank data a tap ticks the entry as
 * paid by hand, or takes the tick back (Edu, 2026-12-19): for a booking the
 * app did not link. Paid by the bank stays paid. Without bank data (and for
 * items not due) the tap opens the due-day sheet, which the status line under
 * the name opens too (`EntryStatusText`).
 */
export function EntryStatusIcon({
  entry,
  tracking,
  recurring = false,
  notDue = false,
  tick,
}: {
  entry: StatusEntry;
  tracking: EntryTracking;
  /** A Fixkosten item: the sheet asks "Wie oft?" (interval, month, day). */
  recurring?: boolean;
  /** Not due this month: an empty ring, no paid / open status. */
  notDue?: boolean;
  /** Shared tick state, so the status line follows at once (`useMarkedPaid`). */
  tick?: MarkedPaid;
}) {
  const [open, setOpen] = useState(false);
  const own = useMarkedPaid(entry);
  const { shown, toggle } = tick ?? own;
  const view = notDue
    ? { kind: "open" as const, text: "diesen Monat nicht fällig" }
    : entryStatusView(shown, tracking);
  const box = "grid h-11 w-11 shrink-0 place-items-center rounded-full";

  if (!notDue && tracking?.active) {
    // Paid by linked bookings: nothing to tick.
    if (view.kind === "paid" && !shown.markedPaid) {
      return (
        <span role="img" aria-label={`${entry.label}: ${view.text}`} className={box}>
          <StatusMark kind="paid" />
        </span>
      );
    }
    const next = !shown.markedPaid;
    return (
      <button
        type="button"
        aria-pressed={shown.markedPaid}
        onClick={toggle}
        aria-label={`${entry.label}: ${view.text}. ${next ? "Als bezahlt abhaken" : "Haken entfernen"}`}
        className={cx(box, "transition-transform duration-(--motion-fast) active:scale-90", focusRing)}
      >
        <StatusMark kind={view.kind} />
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${entry.label}: ${view.text}. Termin festlegen`}
        className={cx(box, focusRing)}
      >
        <StatusMark kind={view.kind} />
      </button>
      <DueSheet open={open} onClose={() => setOpen(false)} entry={entry} tracking={tracking} recurring={recurring} />
    </>
  );
}

/** The due day (or, for Fixkosten, "Wie oft?") of an entry. */
function DueSheet({
  open,
  onClose,
  entry,
  tracking,
  recurring,
}: {
  open: boolean;
  onClose: () => void;
  entry: StatusEntry;
  tracking: EntryTracking;
  recurring: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [dueDay, setDueDay] = useOptimistic(entry.dueDay);

  function choose(day: number | null) {
    const fd = new FormData();
    fd.set("id", entry.id);
    fd.set("day", day === null ? "" : String(day));
    startTransition(async () => {
      setDueDay(day);
      await setEntryDueDay(fd);
      onClose();
    });
  }

  if (entry.installmentId) {
    return open ? <InstallmentSheet id={entry.installmentId} name={entry.label} entry={tracking?.active ? entry : null} onClose={onClose} /> : null;
  }
  if (recurring) {
    return <RecurrenceSheet open={open} onClose={onClose} entry={entry} tracking={tracking} />;
  }
  return (
    <Sheet open={open} onClose={onClose} title={entry.label}>
      {tracking?.active && <EntryLinkSection entry={entry} open={open} recurring={false} />}
      <p className={cx("mx-1 text-callout text-muted", tracking?.active && "mt-5")}>
        Wann ist das jeden Monat fällig?
      </p>
      <DayGrid value={dueDay} disabled={pending} onChange={choose} />
      <p className="mx-1 mt-3 text-caption text-muted">
        Gilt auch für die Monatsgrundlage und spätere Monate.
      </p>
      {entry.matchKey && !tracking?.active && (
        <div className="mt-3 rounded-tile bg-sunken px-3.5 py-3">
          <div className="text-caption text-muted">Erkannt an</div>
          <MatchName entry={entry} />
        </div>
      )}
      {entry.dueDay !== null && (
        <Button
          variant="outline"
          block
          className="mt-4"
          disabled={pending}
          onClick={() => choose(null)}
        >
          Kein fester Termin
        </Button>
      )}
    </Sheet>
  );
}

/**
 * "Wie oft?" of an entry with a fixed amount (Edu's pick A, 2026-12-19):
 * every month, every 3 or 6 months or yearly, the due month and the day. An
 * item counts only in its due months and 0 in the others. "Als Rate" (P7):
 * n monthly installments from a first month, then it stops. Saved with
 * "Fertig" for this month, the Monatsgrundlage and every later month.
 */
function RecurrenceSheet({
  open,
  onClose,
  entry,
  tracking,
}: {
  open: boolean;
  onClose: () => void;
  entry: StatusEntry;
  /** Null in the Monatsgrundlage. */
  tracking: EntryTracking;
}) {
  const month = tracking?.month.month ?? null;
  const [pending, startTransition] = useTransition();
  const current = isInstallment(entry);
  const [repeat, setRepeat] = useState<RepeatMonths | "rate">(
    current ? "rate" : isMonthly(entry) ? 1 : (entry.repeatMonths as RepeatMonths),
  );
  const [dueMonth, setDueMonth] = useState<number>(entry.dueMonth ?? month ?? 1);
  const [day, setDay] = useState<number | null>(entry.dueDay);
  // The first installment: the entry's own, else the month shown (else today).
  const [count, setCount] = useState(entry.installmentCount ?? 6);
  const [from, setFrom] = useState(() => {
    if (current) return { year: entry.installmentFromYear as number, month: entry.installmentFromMonth as number };
    if (tracking) return tracking.month;
    return thisMonth();
  });

  const rate = repeat === "rate";
  const monthly = repeat === 1;
  const months = rate || monthly ? [] : dueMonths({ repeatMonths: repeat, dueMonth });
  const named =
    months.length === 1 ? LONG_MONTHS[months[0] - 1] : months.map((m) => SHORT_MONTHS[m - 1]).join(", ");
  const installment = { installmentCount: count, installmentFromYear: from.year, installmentFromMonth: from.month };
  const others = rate
    ? null
    : monthly
      ? null
      : `Die ${formatEuro(entry.amount)} zählen nur im ${named}. In den anderen Monaten sind es 0 €.`;

  function save() {
    const fd = new FormData();
    fd.set("id", entry.id);
    fd.set("repeat", rate ? "1" : String(repeat));
    fd.set("month", rate || monthly ? "" : String(dueMonth));
    fd.set("day", day === null ? "" : String(day));
    if (rate) {
      const clean = normalizeInstallment(count, from.year, from.month);
      fd.set("installments", String(clean.installmentCount ?? ""));
      fd.set("fromYear", String(clean.installmentFromYear ?? ""));
      fd.set("fromMonth", String(clean.installmentFromMonth ?? ""));
    }
    startTransition(async () => {
      await setEntryRecurrence(fd);
      onClose();
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title={entry.label}>
      <p className="mx-1 -mt-1 text-callout text-muted tabular-nums">{formatEuro(entry.amount)}</p>
      {tracking?.active && <EntryLinkSection entry={entry} open={open} recurring />}

      <p className="mx-1 mt-4 text-callout font-semibold text-muted">Wie oft?</p>
      <div role="group" aria-label="Wie oft" className="mt-2 flex flex-wrap gap-2">
        {REPEAT_OPTIONS.map((r) => (
          <Chip key={r} selected={repeat === r} onClick={() => setRepeat(r)}>
            {REPEAT_LABEL[r]}
          </Chip>
        ))}
        <Chip selected={rate} onClick={() => setRepeat("rate")}>
          Als Rate
        </Chip>
      </div>

      {rate && (
        <>
          <div className="mt-4">
            <Stepper
              label="Wie viele Raten insgesamt?"
              value={count}
              min={MIN_INSTALLMENTS}
              max={MAX_INSTALLMENTS}
              onChange={setCount}
            />
          </div>

          <p className="mx-1 mt-4 text-callout font-semibold text-muted">Erste Rate</p>
          <MonthPicker label="Monat der ersten Rate" value={from} onChange={setFrom} />
        </>
      )}

      {!rate && !monthly && (
        <>
          <p className="mx-1 mt-4 text-callout font-semibold text-muted">
            {repeat === 12 ? "In welchem Monat?" : "Einer der Monate"}
          </p>
          <div role="group" aria-label="Monat" className="mt-2 grid grid-cols-6 gap-1.5">
            {SHORT_MONTHS.map((name, i) => {
              const m = i + 1;
              const on = dueMonth === m;
              const also = !on && isDueIn({ repeatMonths: repeat, dueMonth }, m);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on || also}
                  aria-label={LONG_MONTHS[i]}
                  onClick={() => setDueMonth(m)}
                  className={cx(
                    "h-11 rounded-field text-callout font-semibold transition-colors duration-(--motion-fast)",
                    on
                      ? "bg-accent text-on-accent"
                      : also
                        ? "bg-accent/20 text-ink"
                        : "bg-sunken text-ink hover:bg-line",
                    focusRing,
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </>
      )}

      <p className="mx-1 mt-4 text-callout font-semibold text-muted">Am</p>
      <DayPicker value={day} onChange={setDay} />

      {rate && (
        <p className="mt-4 rounded-tile bg-accent/10 px-4 py-3 text-callout text-ink">
          <strong className="font-semibold">{installmentSpan(installment)}</strong>, {count} ×{" "}
          {formatEuro(entry.amount)} = {formatEuro(Math.round(count * entry.amount * 100) / 100)}. Danach
          ist alles abbezahlt und der Eintrag taucht in neuen Monaten nicht mehr auf.
        </p>
      )}
      {others && (
        <p className="mt-4 rounded-tile bg-accent/10 px-4 py-3 text-callout text-ink">{others}</p>
      )}
      {entry.matchKey && !tracking?.active && (
        <div className="mt-3 rounded-tile bg-sunken px-3.5 py-3">
          <div className="text-caption text-muted">Erkannt an</div>
          <MatchName entry={entry} />
        </div>
      )}
      <p className="mx-1 mt-3 text-caption text-muted">Gilt auch für die Monatsgrundlage und spätere Monate.</p>

      <Button block className="mt-4" disabled={pending} onClick={save}>
        Fertig
      </Button>
    </Sheet>
  );
}

/**
 * The line under the name: "bezahlt", "fällig am 20. · überfällig" …, and for
 * fixed amounts the rhythm as a button ("jeden Monat", "Rate 5 von 10"; T2).
 */
export function EntryStatusText({
  entry,
  tracking,
  recurring = false,
}: {
  entry: StatusEntry;
  tracking: EntryTracking;
  recurring?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const view = entryStatusView(entry, tracking);
  const rhythm =
    (tracking ? installmentLabel(entry, tracking.month) : installmentBasisLabel(entry, thisMonth())) ??
    repeatBadge(entry) ??
    "jeden Monat";
  return (
    <>
      {recurring && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`${entry.label} wiederholt sich: ${rhythm}. Ändern`}
          className={cx(
            // 32 px pill, the pseudo element makes the touch target 44 px high.
            "relative inline-flex min-h-8 items-center gap-1 rounded-full bg-accent/12 px-3 text-caption font-semibold text-accent",
            "after:absolute after:-inset-1.5 after:content-['']",
            focusRing,
          )}
        >
          {!entry.installmentId && <IconRefresh className="h-3.5 w-3.5" />}
          {rhythm}
        </button>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${view.text}. ${recurring ? "Wie oft und wann fällig" : "Termin festlegen"}`}
        className={cx(
          "-mx-1 inline-flex min-h-6 items-center rounded-full px-1 text-left text-caption hover:underline",
          TEXT_TONE[view.tone],
          focusRing,
        )}
      >
        {view.text}
      </button>
      <DueSheet open={open} onClose={() => setOpen(false)} entry={entry} tracking={tracking} recurring={recurring} />
    </>
  );
}

/** One line above the list: "NOCH OFFEN · 192,48 €". The list itself is not reordered. */
export function OpenTotalLine({ total }: { total: string }) {
  return (
    <p className="mx-1 mb-1 text-micro font-bold tracking-[0.12em] text-muted uppercase">
      Noch offen · <span className="tabular-nums">{total}</span>
    </p>
  );
}

/** "Erkannt an": the own merchant name, else the learned key in capitals. */
function MatchName({ entry }: { entry: { matchKey: string | null; matchName?: string | null } }) {
  return (
    <div className={cx("text-body font-bold break-words", !entry.matchName && "uppercase")}>
      {entry.matchName ?? entry.matchKey}
    </div>
  );
}
