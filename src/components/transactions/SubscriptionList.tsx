"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { parseAmount } from "@/lib/calc";
import { merchantHref } from "@/lib/merchant-links";
import {
  createOwnSubscription,
  editOwnSubscription,
  removeOwnSubscription,
  setSubscriptionHidden,
} from "@/lib/subscription-actions";
import type { Cadence, Subscription, SubscriptionList as List } from "@/lib/subscriptions";
import { IconChevronRight } from "@/components/icons";
import { askConfirm, AmountField, Button, Card, cx, focusRing, SegmentedControl, Sheet, TextField, Toast, useToast } from "@/components/ui";

import { Group, GroupLink } from "./BookingRows";
import { formatCents } from "./labels";
import { FAILED } from "@/lib/messages";

const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" });
const monthYearFormat = new Intl.DateTimeFormat("de-DE", { month: "short", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "short", timeZone: "UTC" });

const CADENCES = [
  { value: "monthly", label: "Monatlich" },
  { value: "yearly", label: "Jährlich" },
] as const;

function date(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function nextLabel(s: Subscription): string {
  const next = s.cadence === "monthly" ? dayFormat.format(date(s.next)) : monthYearFormat.format(date(s.next));
  return s.source === "own" ? `eigenes Abo · ${next}` : `nächste ca. ${next}`;
}

/** "Miete und 2 Raten", "Vonovia (Miete)"; null when nothing was left out. */
function excludedLabel(excluded: List["excluded"]): string | null {
  const rent = excluded.filter((x) => x.reason === "rent").length;
  const rates = excluded.length - rent;
  const parts = [rent > 0 ? "Miete" : null, rates === 1 ? "1 Rate" : rates > 1 ? `${rates} Raten` : null];
  const text = parts.filter(Boolean).join(" und ");
  return text || null;
}

type Form = { id: string | null; name: string; amount: string; cadence: Cadence; anchor: string };

function emptyForm(today: string): Form {
  return { id: null, name: "", amount: "", cadence: "monthly", anchor: today };
}

function formOf(s: Subscription): Form {
  return {
    id: s.key.slice("own:".length),
    name: s.name,
    amount: (s.cents / 100).toFixed(2).replace(".", ","),
    cadence: s.cadence,
    anchor: s.next,
  };
}

/**
 * "Abos & Verträge" (P6, Edu's pick A): a tap on a detected subscription
 * opens a sheet with its last charges and "Kein Abo"; an own one opens its
 * form. "+ Abo hinzufügen" adds one by hand. Below, what was left out (rent,
 * installments) and the hidden ones, which can come back.
 */
export function SubscriptionList({
  list,
  bookingCounts,
  today,
  readOnly,
}: {
  list: List;
  /** All bookings of a subscription's merchant, by its key. */
  bookingCounts: Record<string, number>;
  today: string;
  readOnly: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, startBusy] = useTransition();
  const [detail, setDetail] = useState<Subscription | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [showHidden, setShowHidden] = useState(false);

  function open(s: Subscription) {
    if (s.source === "own") {
      if (!readOnly) setForm(formOf(s));
    } else setDetail(s);
  }

  function setHidden(s: Subscription, hidden: boolean) {
    startBusy(async () => {
      if (!(await setSubscriptionHidden(s.key, hidden))) {
        toast.show({ text: FAILED });
        return;
      }
      setDetail(null);
      toast.show(
        hidden
          ? {
              text: `${s.name} ist ausgeblendet`,
              action: { label: "Rückgängig", onAction: () => void setSubscriptionHidden(s.key, false).then(() => router.refresh()) },
            }
          : { text: `${s.name} zählt wieder als Abo` },
      );
      router.refresh();
    });
  }

  const excluded = excludedLabel(list.excluded);

  return (
    <>
      {list.shown.length === 0 ? (
        <Card padding="lg" className="mt-4 text-callout text-muted">
          Noch keine Abos gefunden. Bucht ein Händler drei Monate hintereinander ungefähr gleich viel ab (oder zweimal im
          Abstand von einem Jahr), taucht er hier auf. Du kannst Abos auch selbst eintragen.
        </Card>
      ) : (
        <>
          <Rows title="Monatlich" subs={list.shown.filter((s) => s.cadence === "monthly")} onOpen={open} readOnly={readOnly} />
          <Rows title="Jährlich" subs={list.shown.filter((s) => s.cadence === "yearly")} onOpen={open} readOnly={readOnly} />
        </>
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => setForm(emptyForm(today))}
          className={cx(
            "mt-4 flex min-h-13 w-full items-center justify-center rounded-card bg-accent/10 text-body font-bold text-accent hover:bg-accent/15",
            focusRing,
          )}
        >
          + Abo hinzufügen
        </button>
      )}

      {(excluded || list.hidden.length > 0) && (
        <p className="mx-1.5 mt-4 text-caption text-muted">
          {excluded && <>Ohne {excluded}. Die {list.excluded.length === 1 ? "steht" : "stehen"} schon in deinem Plan. </>}
          {list.hidden.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden(true)}
              className={cx("min-h-11 rounded-field font-bold text-accent underline-offset-2 hover:underline", focusRing)}
            >
              {list.hidden.length} ausgeblendet
            </button>
          )}
        </p>
      )}
      <p className="mx-1.5 mt-2 text-caption text-muted">
        Die App findet Abos an regelmäßigen, ähnlichen Abbuchungen. Die Termine sind ungefähr, weil Banken am Wochenende
        nicht buchen.
      </p>

      <DetailSheet
        sub={detail}
        bookings={detail ? (bookingCounts[detail.key] ?? 0) : 0}
        busy={busy} readOnly={readOnly} onClose={() => setDetail(null)} onHide={(s) => setHidden(s, true)} />
      <HiddenSheet
        open={showHidden}
        subs={list.hidden}
        busy={busy}
        readOnly={readOnly}
        onClose={() => setShowHidden(false)}
        onShow={(s) => {
          if (list.hidden.length === 1) setShowHidden(false);
          setHidden(s, false);
        }}
      />
      <FormSheet
        form={form}
        onChange={setForm}
        onClose={() => setForm(null)}
        onDone={(text) => {
          setForm(null);
          toast.show({ text });
          router.refresh();
        }}
      />
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Rows({
  title,
  subs,
  onOpen,
  readOnly,
}: {
  title: string;
  subs: Subscription[];
  onOpen: (s: Subscription) => void;
  readOnly: boolean;
}) {
  if (subs.length === 0) return null;
  return (
    <section aria-label={title} className="mt-5">
      <h2 className="mx-1.5 mb-2 text-caption font-bold tracking-[0.12em] text-muted uppercase">{title}</h2>
      <Card padding="none" className="px-2 py-1.5">
        <ul>
          {subs.map((s) => {
            const tappable = s.source === "detected" || !readOnly;
            const content = (
              <>
                <Avatar name={s.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span className="truncate text-body font-semibold">{s.name}</span>
                    {s.change && (
                      <span className="rounded-full bg-warning/15 px-2 py-0.5 text-micro font-bold text-warning tabular-nums">
                        {s.change.deltaCents > 0 ? "+" : "−"}
                        {formatCents(Math.abs(s.change.deltaCents))} seit {monthFormat.format(date(s.change.since))}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-caption text-muted">{nextLabel(s)}</span>
                </span>
                <span className="shrink-0 text-body font-semibold tabular-nums">{formatCents(s.cents)}</span>
                {tappable && <IconChevronRight aria-hidden className="h-5 w-5 shrink-0 text-faint" />}
              </>
            );
            return (
              <li key={s.key}>
                {tappable ? (
                  <button
                    type="button"
                    onClick={() => onOpen(s)}
                    className={cx(
                      "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken/60",
                      focusRing,
                    )}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

function DetailSheet({
  sub,
  bookings,
  busy,
  readOnly,
  onClose,
  onHide,
}: {
  sub: Subscription | null;
  bookings: number;
  busy: boolean;
  readOnly: boolean;
  onClose: () => void;
  onHide: (s: Subscription) => void;
}) {
  return (
    <Sheet open={sub !== null} onClose={onClose} title={sub?.name ?? "Abo"}>
      {sub && (
        <>
          <p className="mx-1 -mt-1 text-callout text-muted tabular-nums">
            ca. {formatCents(sub.cents)} {sub.cadence === "monthly" ? "im Monat" : "im Jahr"} · erkannt an {sub.count}{" "}
            Abbuchungen
          </p>
          <h3 className="mx-1 mt-5 mb-2 text-callout font-bold text-muted">Letzte Abbuchungen</h3>
          <ul className="rounded-tile bg-sunken px-4 py-1">
            {sub.recent.map((c) => (
              <li
                key={c.date}
                className="flex min-h-12 items-center justify-between border-t border-line py-2 first:border-t-0"
              >
                <span>{(sub.cadence === "monthly" ? dayFormat : monthYearFormat).format(date(c.date))}</span>
                <span className="font-semibold tabular-nums">{formatCents(c.cents)}</span>
              </li>
            ))}
          </ul>
          {bookings > 0 && (
            <Group>
              <GroupLink
                href={merchantHref(sub.key, "abos")}
                label={`Alle Umsätze von ${sub.name}`}
                value={bookings}
                onClick={onClose}
              />
            </Group>
          )}
          {!readOnly && (
            <>
              <Button type="button" variant="outline" block className="mt-5" disabled={busy} onClick={() => onHide(sub)}>
                Kein Abo
              </Button>
              <p className="mx-1 mt-2 text-center text-caption text-muted">
                {sub.name} verschwindet aus der Liste. Unter „ausgeblendet“ holst du es zurück.
              </p>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function HiddenSheet({
  open,
  subs,
  busy,
  readOnly,
  onClose,
  onShow,
}: {
  open: boolean;
  subs: Subscription[];
  busy: boolean;
  readOnly: boolean;
  onClose: () => void;
  onShow: (s: Subscription) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Ausgeblendet">
      <p className="mx-1 -mt-1 text-callout text-muted">Zählen nicht als Abo.</p>
      <ul className="mt-4">
        {subs.map((s) => (
          <li key={s.key} className="flex min-h-14 items-center gap-3 border-t border-line py-2 first:border-t-0">
            <Avatar name={s.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-semibold">{s.name}</span>
              <span className="block text-caption text-muted tabular-nums">
                {formatCents(s.cents)} {s.cadence === "monthly" ? "im Monat" : "im Jahr"}
              </span>
            </span>
            {!readOnly && (
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => onShow(s)}>
                Wieder zeigen
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function FormSheet({
  form,
  onChange,
  onClose,
  onDone,
}: {
  form: Form | null;
  onChange: (f: Form) => void;
  onClose: () => void;
  onDone: (toast: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const amount = form ? parseAmount(form.amount) : null;
  const cents = amount !== null && amount > 0 ? Math.round(amount * 100) : null;
  const ready = !!form && form.name.trim().length > 0 && cents !== null && form.anchor.length === 10;

  function save() {
    if (!form || !ready || cents === null) return;
    setError(null);
    const input = { name: form.name, cents, cadence: form.cadence, anchor: form.anchor };
    startBusy(async () => {
      const ok = form.id ? await editOwnSubscription(form.id, input) : await createOwnSubscription(input);
      if (!ok) {
        setError(FAILED);
        return;
      }
      onDone(form.id ? "Gespeichert" : `${form.name.trim()} ist jetzt ein Abo`);
    });
  }

  async function remove() {
    if (!form?.id || !(await askConfirm({ title: `„${form.name}“ löschen?`, action: "Löschen" }))) return;
    const id = form.id;
    startBusy(async () => {
      if (!(await removeOwnSubscription(id))) {
        setError(FAILED);
        return;
      }
      onDone("Gelöscht");
    });
  }

  return (
    <Sheet
      open={form !== null}
      onClose={() => {
        setError(null);
        onClose();
      }}
      title={form?.id ? "Abo bearbeiten" : "Abo hinzufügen"}
    >
      {form && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <TextField
            label="Name"
            value={form.name}
            onChange={(e) => onChange({ ...form, name: e.target.value })}
            placeholder="z. B. Fitnessstudio"
            maxLength={60}
            autoComplete="off"
          />
          <AmountField
            label="Betrag"
            className="mt-4"
            value={form.amount}
            onChange={(e) => onChange({ ...form, amount: e.target.value })}
          />
          <p className="mx-1 mt-4 mb-2 text-callout font-bold text-muted">Wie oft?</p>
          <SegmentedControl
            label="Wie oft?"
            options={CADENCES}
            value={form.cadence}
            onChange={(cadence) => onChange({ ...form, cadence })}
          />
          <TextField
            label="Nächste Abbuchung"
            type="date"
            className="mt-4"
            value={form.anchor}
            onChange={(e) => onChange({ ...form, anchor: e.target.value })}
            error={error ?? undefined}
            hint="Bucht die Bank es ab, erkennt die App es am Namen wieder."
          />
          <Button type="submit" block className="mt-5" disabled={busy || !ready}>
            {form.id ? "Speichern" : "Hinzufügen"}
          </Button>
          {form.id && (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className={cx("mt-3 min-h-11 w-full rounded-full font-semibold text-red-700 dark:text-red-400", focusRing)}
            >
              Abo löschen
            </button>
          )}
        </form>
      )}
    </Sheet>
  );
}
