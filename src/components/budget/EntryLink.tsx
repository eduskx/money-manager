"use client";

// "Bezahlt durch" in an entry's sheet (S4, Edu's pick A, 2026-12-19): the
// bank bookings linked to the entry, "Umsatz auswählen" to link one by hand
// (the salary from "Muster GmbH" that names neither "Gehalt" nor the
// planned amount, a Rewe receipt for "Woche 2"), "Künftig automatisch
// erkennen" for entries that may learn the sender. Logic: entry-manual-link.ts.

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useOptimistic, useState, useTransition } from "react";

import { IconCheck, IconSearch } from "@/components/icons";
import { formatDay, formatMonthName, formatSigned } from "@/components/transactions/labels";
import { sheetFooter } from "@/components/styles";
import { Button, cx, focusRing, Sheet, Switch, Toast, useToast } from "@/components/ui";
import {
  linkBookings,
  loadEntryLinkPicker,
  setEntryAutoRecognition,
  undoLinkBookings,
  unlinkEntryBooking,
} from "@/lib/entry-link-actions";
import type { LinkPicker, PickerBooking } from "@/lib/entry-manual-link";
import { FAILED } from "@/lib/messages";

type LinkEntry = {
  id: string;
  label: string;
  section: string;
  dueDay: number | null;
  matchKey: string | null;
  matchName?: string | null;
};

/** At most this many bookings picked at once (the server refuses more). */
const MAX_PICK = 20;

/**
 * The linked bookings and the way to link more. Loads when its sheet opens
 * (`open`), so a month with forty entries does not load forty lists.
 */
export function EntryLinkSection({
  entry,
  open,
  recurring,
}: {
  entry: LinkEntry;
  /** The surrounding sheet is open. */
  open: boolean;
  /** A Fixkosten item: may learn the sender like a bill. */
  recurring: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<LinkPicker | null>(null);
  const [version, setVersion] = useState(0);
  const [picking, setPicking] = useState(false);
  const [pending, startTransition] = useTransition();
  const headingId = useId();

  useEffect(() => {
    if (!open) return;
    let live = true;
    loadEntryLinkPicker(entry.id).then((next) => {
      if (live) setData(next);
    });
    return () => {
      live = false;
    };
  }, [open, entry.id, version]);

  const reload = () => {
    setVersion((v) => v + 1);
    router.refresh();
  };
  const mayLearn = entry.section === "INCOME" || entry.dueDay !== null || recurring;
  // Both show at once: the switch, and a released booking leaving the list.
  const [learned, setLearned] = useOptimistic(entry.matchKey !== null);
  const [releasedId, setReleasedId] = useOptimistic<string | null>(null);
  const linked = (data?.linked ?? []).filter((b) => b.id !== releasedId);

  function link(ids: string[]) {
    startTransition(async () => {
      const result = await linkBookings(entry.id, ids);
      setPicking(false);
      if (!result.ok) {
        toast.show({ text: FAILED });
        return;
      }
      reload();
      toast.show({
        text: `Mit ${entry.label} verknüpft`,
        action: {
          label: "Rückgängig",
          onAction: () =>
            startTransition(async () => {
              await undoLinkBookings(entry.id, result.undo, result.learnedKey);
              reload();
            }),
        },
      });
    });
  }

  return (
    <section aria-labelledby={headingId} className="mt-4">
      <h3 id={headingId} className="mx-1 text-callout font-semibold text-muted">
        Bezahlt durch
      </h3>
      {data === null ? (
        <div className="mt-2 h-16 animate-pulse rounded-tile bg-sunken" />
      ) : linked.length === 0 ? (
        <p className="mt-2 rounded-tile bg-sunken px-3.5 py-3 text-callout text-muted">
          Noch kein Umsatz verknüpft. Findet die App ihn nicht selbst, such ihn hier aus.
        </p>
      ) : (
        <ul className="mt-2 rounded-tile bg-sunken px-3.5">
          {linked.map((b) => (
            <li key={b.id} className="flex min-w-0 items-center gap-3 border-line py-2.5 not-first:border-t">
              <BookingText booking={b} detail={formatDay(b.date)} />
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setReleasedId(b.id);
                    await unlinkEntryBooking(entry.id, b.id);
                    setData((d) => d && { ...d, linked: d.linked.filter((x) => x.id !== b.id) });
                    reload();
                  })
                }
                aria-label={`${b.title} lösen: zurück zu „Zu prüfen“`}
                className={cx("min-h-11 shrink-0 rounded-full px-3 text-caption font-semibold text-muted hover:text-ink", focusRing)}
              >
                Lösen
              </button>
            </li>
          ))}
        </ul>
      )}

      {mayLearn && linked.length > 0 && (
        <div className="mt-2 flex items-center gap-3 px-1">
          <div className="min-w-0 flex-1">
            <div className="text-body font-semibold" id={`${headingId}-learn`}>
              Künftig automatisch erkennen
            </div>
            <div className="text-caption text-muted break-words">
              {learned
                ? `Erkannt an ${entry.matchName ?? linked[0]?.title ?? entry.matchKey?.toUpperCase()}`
                : "Neue Umsätze von dort landen direkt hier"}
            </div>
          </div>
          <Switch
            aria-labelledby={`${headingId}-learn`}
            checked={learned}
            disabled={pending}
            onChange={(on) =>
              startTransition(async () => {
                setLearned(on);
                await setEntryAutoRecognition(entry.id, on);
                reload();
              })
            }
          />
        </div>
      )}

      <Button
        variant="outline"
        block
        className="mt-3"
        disabled={data === null || pending}
        onClick={() => setPicking(true)}
      >
        {linked.length === 0 ? "Umsatz auswählen" : "Weiteren Umsatz auswählen"}
      </Button>

      {data && (
        <PickerSheet
          key={version}
          open={picking}
          onClose={() => setPicking(false)}
          data={data}
          busy={pending}
          onLink={link}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </section>
  );
}

function BookingText({ booking, detail }: { booking: PickerBooking; detail: string }) {
  return (
    <>
      <div className="min-w-0 flex-1">
        <div className="truncate text-body font-semibold">{booking.title}</div>
        <div className="truncate text-caption text-muted">{detail}</div>
      </div>
      <div className="shrink-0 text-body font-bold tabular-nums">{formatSigned(booking.amount, "EUR")}</div>
    </>
  );
}

/** "zu prüfen", "bei „Woche 1“ · November" … */
function placeLine(b: PickerBooking): string {
  const month = b.otherMonth ? ` · ${formatMonthName(b.otherMonth.month)}` : "";
  return `${formatDay(b.date)} · ${b.place}${month}`;
}

/** Matches the search: every word in the title, or the amount ("2371,04", "2.371"). */
function matches(b: PickerBooking, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const amount = Math.abs(b.amount).toFixed(2).replace(".", ",");
  const digits = q.replace(/\./g, "");
  if (/^[\d,]+$/.test(digits) && amount.startsWith(digits)) return true;
  const title = b.title.toLowerCase();
  return q.split(/\s+/).every((w) => title.includes(w));
}

/**
 * "Umsatz für ‹Eintrag›": the best fits first, then the rest of the right
 * direction (money in for income) around the month. Tap to pick one or
 * more, then "Verknüpfen".
 */
function PickerSheet({
  open,
  onClose,
  data,
  busy,
  onLink,
}: {
  open: boolean;
  onClose: () => void;
  data: LinkPicker;
  busy: boolean;
  onLink: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const searchId = useId();
  const suggested = useMemo(() => data.suggested.filter((b) => matches(b, query)), [data, query]);
  const others = useMemo(() => data.others.filter((b) => matches(b, query)), [data, query]);

  const toggle = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < MAX_PICK ? [...list, id] : list));

  return (
    <Sheet open={open} onClose={onClose} title={`Umsatz für „${data.entry.label}“`}>
      <p className="mx-1 -mt-1 text-caption text-muted">
        {data.entry.income ? "Geldeingänge" : "Ausgaben"} der letzten drei Monate. Der Umsatz zählt dann für{" "}
        {formatMonthName(data.entry.month)}.
      </p>
      <label htmlFor={searchId} className="sr-only">
        Suchen nach Name oder Betrag
      </label>
      <div className="mt-3 flex min-h-12 items-center gap-2 rounded-field bg-sunken px-3.5">
        <IconSearch className="h-5 w-5 shrink-0 text-faint" />
        <input
          id={searchId}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Suchen: Name oder Betrag"
          className="min-w-0 flex-1 bg-transparent py-3 text-body text-ink outline-none placeholder:text-faint"
        />
      </div>

      {suggested.length > 0 && (
        <BookingGroup title="Passt am besten" list={suggested} picked={picked} onToggle={toggle} />
      )}
      {others.length > 0 && (
        <BookingGroup
          title={suggested.length > 0 ? "Weitere Umsätze" : "Umsätze"}
          list={others}
          picked={picked}
          onToggle={toggle}
        />
      )}
      {suggested.length === 0 && others.length === 0 && (
        <p className="mx-1 mt-5 text-callout text-muted">Kein passender Umsatz gefunden.</p>
      )}

      <div className={sheetFooter}>
        <Button block disabled={picked.length === 0 || busy} onClick={() => onLink(picked)}>
          {picked.length > 1 ? `${picked.length} Umsätze verknüpfen` : "Verknüpfen"}
        </Button>
      </div>
    </Sheet>
  );
}

function BookingGroup({
  title,
  list,
  picked,
  onToggle,
}: {
  title: string;
  list: PickerBooking[];
  picked: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <>
      <h4 className="mx-1 mt-5 mb-1 text-callout font-semibold text-muted">{title}</h4>
      <ul>
        {list.map((b) => {
          const on = picked.includes(b.id);
          return (
            <li key={b.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(b.id)}
                className={cx(
                  "flex w-full min-w-0 items-center gap-3 rounded-tile px-2 py-2.5 text-left transition-colors duration-(--motion-fast)",
                  on ? "bg-accent/12" : "hover:bg-sunken",
                  focusRing,
                )}
              >
                <span
                  aria-hidden
                  className={cx(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full",
                    on ? "bg-accent text-on-accent" : "border-2 border-faint",
                  )}
                >
                  {on && <IconCheck className="h-3.5 w-3.5 [stroke-width:3]" />}
                </span>
                <BookingText booking={b} detail={placeLine(b)} />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
