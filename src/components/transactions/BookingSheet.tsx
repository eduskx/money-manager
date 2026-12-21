"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";

import {
  KIND_LABEL,
  kindOf,
  placeInMonth,
  sameMonth,
  type BookingDetail,
  type DetailColumn,
  type YearMonth,
} from "@/lib/booking-detail";
import { deleteManualBooking, forgetBookingRule, loadBookingDetail } from "@/lib/booking-detail-actions";
import { cleanCustomTitle, MAX_CUSTOM_TITLE } from "@/lib/category-bookings";
import { renameTransaction, takeOutTransaction } from "@/lib/category-transaction-actions";
import { assignTransaction } from "@/lib/transaction-actions";
import type { ManualChoice } from "@/lib/transactions";
import { categoryIcon } from "@/components/budget/column-status";
import { IconCheck, IconChevronLeft, IconChevronRight } from "@/components/icons";
import { Button, cx, focusRing, Sheet, Skeleton, TextField } from "@/components/ui";

import { ASSIGN_FAILED, formatDay, formatMonth, formatSigned, SOURCE_LABEL } from "./labels";
import { merchantHref } from "./MerchantList";

/** What the row that opened the sheet already knows, shown while the rest loads. */
export type BookingHead = {
  id: string;
  title: string;
  /** Signed: negative = money out. */
  amount: number;
  currency: string;
  date: string;
};

type Step = "overview" | "kind" | "column" | "month" | "title";

/** What an open booking is assigned with; `columns` names the category in the toast. */
type PlaceOptions = { month: YearMonth; learn: boolean; columns: DetailColumn[] | null };

const GONE = "Das hat nicht geklappt. Lade die Seite neu und versuch es noch einmal.";

/**
 * One booking, the same sheet in every tab (T1, Edu's pick A, 2026-12-22):
 * what it is, where it counts, own title, rule, split, the merchant's other
 * bookings. Each row opens its choice inside the same sheet.
 *
 * An assigned booking saves every change at once and stays open. An open one
 * ("Zu prüfen") starts at its choice; picking a place hands over to the
 * inbox (`onPlace`), which closes the sheet and offers "Rückgängig".
 */
export function BookingSheet({
  head,
  open,
  busy: parentBusy,
  onClose,
  onPlace,
  onSplit,
  onChanged,
  onDone,
}: {
  head: BookingHead;
  /** Still in "Zu prüfen". */
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onPlace: (choice: ManualChoice, options: PlaceOptions) => void;
  onSplit: (target: YearMonth & { columns: DetailColumn[] | null }) => void;
  /** Saved, the sheet stays open. */
  onChanged: () => void;
  /** Saved and finished: close and say so. */
  onDone: (message: string) => void;
}) {
  const [detail, setDetail] = useState<BookingDetail | null>(null);
  const [step, setStep] = useState<Step>(open ? (head.amount > 0 ? "kind" : "column") : "overview");
  // Picked under "Zählt für" but not saved yet: the category comes next.
  const [pickedMonth, setPickedMonth] = useState<YearMonth | null>(null);
  // An open booking teaches the rule by default, like the inbox buttons do.
  const [learnOpen, setLearnOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const busy = parentBusy || saving;

  const load = useCallback(async () => {
    const next = await loadBookingDetail(head.id);
    if (next) setDetail(next);
    else setError(ASSIGN_FAILED["not-found"]);
  }, [head.id]);

  useEffect(() => {
    let stale = false;
    loadBookingDetail(head.id).then((next) => {
      if (stale) return;
      if (next) setDetail(next);
      else setError(ASSIGN_FAILED["not-found"]);
    });
    return () => {
      stale = true;
    };
  }, [head.id]);

  const month = pickedMonth ?? detail?.month ?? null;
  const columns = (month && detail?.months.find((m) => sameMonth(m, month))?.columns) ?? null;
  const place = detail?.place ?? null;
  const kind = kindOf(place);
  const column =
    place?.kind === "column"
      ? detail?.months.flatMap((m) => m.columns).find((c) => c.id === place.columnId)
      : undefined;
  const always = open ? learnOpen : (detail?.always ?? false);

  function go(next: Step) {
    setError(null);
    setStep(next);
  }

  function back() {
    // An unsaved month of an assigned booking is dropped with the way back.
    if (!open) setPickedMonth(null);
    go("overview");
  }

  /** Runs a change, then shows the booking as it is now. */
  function save(run: () => Promise<string | null>) {
    startSaving(async () => {
      const failed = await run();
      if (failed) {
        setError(failed);
        return;
      }
      await load();
      setPickedMonth(null);
      go("overview");
      onChanged();
    });
  }

  function put(choice: ManualChoice, to: YearMonth, learn: boolean) {
    save(async () => {
      const result = await assignTransaction({ transactionId: head.id, choice, month: to, learn });
      return result.ok ? null : (ASSIGN_FAILED[result.reason] ?? GONE);
    });
  }

  function choose(choice: ManualChoice) {
    if (!month) return;
    if (open) onPlace(choice, { month, learn: learnOpen, columns });
    // Ignoring one booking must not ignore the merchant from now on.
    else put(choice, month, always && choice.kind !== "ignore");
  }

  function chooseMonth(to: YearMonth) {
    if (!detail) return;
    if (open) {
      setPickedMonth(to);
      go("overview");
      return;
    }
    if (sameMonth(to, detail.month)) return back();
    const from = detail.months.find((m) => sameMonth(m, detail.month))?.columns ?? [];
    const target = detail.months.find((m) => sameMonth(m, to))?.columns ?? [];
    const there = place && placeInMonth(place, from, target);
    if (there) {
      put(there, to, false);
    } else {
      // That month has no category of this name: pick one there.
      setPickedMonth(to);
      go("column");
    }
  }

  function toggleAlways() {
    if (open) return setLearnOpen((on) => !on);
    if (!detail?.place) return;
    if (always) save(async () => ((await forgetBookingRule(head.id)) ? null : GONE));
    else put(detail.place, detail.month, true);
  }

  function finish(run: () => Promise<boolean>, message: string) {
    startSaving(async () => {
      if (await run()) onDone(message);
      else setError(GONE);
    });
  }

  const merchant = detail?.merchant ?? head.title;
  const title = detail?.customTitle ?? merchant;

  return (
    <Sheet open onClose={onClose} title={title} hideTitle>
      {step === "overview" ? (
        <div className="mx-1 flex min-w-0 items-start gap-3">
          <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-sunken text-xl font-bold">
            {column ? categoryIcon(column) : title.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-xl font-extrabold break-words">{title}</p>
            <p className="text-caption text-muted">
              {detail?.customTitle ? `${merchant} · ` : ""}
              {formatDay(head.date)} {head.date.slice(0, 4)}
              {detail ? ` · ${SOURCE_LABEL[detail.source]}` : ""}
            </p>
          </div>
          <p className={cx("shrink-0 pt-0.5 text-xl font-extrabold tabular-nums", head.amount > 0 && "text-positive")}>
            {formatSigned(head.amount, head.currency)}
          </p>
        </div>
      ) : (
        <StepHead
          key={step}
          title={STEP_TITLE[step]}
          subtitle={`${title} · ${formatSigned(head.amount, head.currency)}`}
          onBack={back}
        />
      )}

      {error && (
        <p role="alert" className="mx-1 mt-3 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}

      {!detail || !month ? (
        !error && (
          <div className="mt-4 space-y-3" aria-hidden>
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )
      ) : step === "kind" ? (
        <Group>
          {(["EXPENSE", "INCOME", "RUECKLAGE"] as const).map((k) => (
            <OptionRow
              key={k}
              label={KIND_LABEL[k]}
              selected={kind === k}
              more={k === "EXPENSE"}
              busy={busy}
              onClick={() => (k === "EXPENSE" ? go("column") : choose({ kind: "section", section: k }))}
            />
          ))}
        </Group>
      ) : step === "column" ? (
        columns?.length ? (
          <Group>
            {columns.map((c) => (
              <OptionRow
                key={c.id}
                icon={categoryIcon(c)}
                label={c.name}
                selected={place?.kind === "column" && place.columnId === c.id}
                busy={busy}
                onClick={() => choose({ kind: "column", columnId: c.id })}
              />
            ))}
          </Group>
        ) : (
          <p className="mx-1 mt-4 text-callout text-muted">
            {formatMonth(month.year, month.month)} hat noch keine Kategorien. Leg den Monat zuerst unter „Monat“ an
            {detail.months.length > 0 ? " oder wähl unter „Zählt für“ einen anderen." : "."}
          </p>
        )
      ) : step === "month" ? (
        <Group>
          {detail.months.map((m) => (
            <OptionRow
              key={`${m.year}-${m.month}`}
              label={formatMonth(m.year, m.month)}
              selected={sameMonth(m, month)}
              busy={busy}
              onClick={() => chooseMonth(m)}
            />
          ))}
        </Group>
      ) : step === "title" ? (
        <TitleForm
          detail={detail}
          busy={busy}
          onSave={(text) => save(async () => ((await renameTransaction(head.id, text)) ? null : GONE))}
        />
      ) : (
        <>
          <Group>
            <SettingRow label="Art" value={kind ? KIND_LABEL[kind] : "wählen"} busy={busy} onClick={() => go("kind")} />
            {(kind === "EXPENSE" || kind === null) && (
              <SettingRow
                label="Kategorie"
                value={column ? `${categoryIcon(column)} ${column.name}` : "wählen"}
                busy={busy}
                onClick={() => go("column")}
              />
            )}
            {kind !== "IGNORE" && (
              <SettingRow
                label="Zählt für"
                value={formatMonth(month.year, month.month)}
                busy={busy || detail.months.length === 0}
                onClick={() => go("month")}
              />
            )}
            {detail.entryLabel && (
              <div className={rowClass}>
                <span className="shrink-0 text-body font-semibold">Bezahlt den Eintrag</span>
                <span className="min-w-0 flex-1 truncate text-right text-body text-muted">{detail.entryLabel}</span>
              </div>
            )}
          </Group>

          <Group>
            <SettingRow
              label="Eigener Titel"
              value={detail.customTitle ?? "keiner"}
              busy={busy}
              onClick={() => go("title")}
            />
            {detail.canLearn && (
              <button
                type="button"
                role="switch"
                aria-checked={always}
                disabled={busy}
                onClick={toggleAlways}
                className={cx(rowClass, "text-left", focusRing)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">Immer so zuordnen</span>
                  <span className="block text-caption text-muted">Gilt für neue Umsätze von {merchant}</span>
                </span>
                <span className={cx("shrink-0 text-body font-bold", always ? "text-accent" : "text-muted")}>
                  {always ? "Ja" : "Nein"}
                </span>
              </button>
            )}
            {!detail.part && kind !== "IGNORE" && (
              <SettingRow
                label="Auf Kategorien aufteilen"
                busy={busy}
                onClick={() => onSplit({ ...month, columns })}
              />
            )}
          </Group>

          {detail.merchantPage && (
            <Group>
              <Link href={merchantHref(detail.merchantPage.key)} onClick={onClose} className={cx(rowClass, focusRing)}>
                <span className="min-w-0 flex-1 truncate text-body font-semibold">Alle Umsätze von {merchant}</span>
                <span className="shrink-0 text-body text-muted tabular-nums">{detail.merchantPage.count}</span>
                <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
              </Link>
            </Group>
          )}

          {detail.bankText && (
            <p className="mx-4 mt-3 line-clamp-3 text-caption break-words text-muted">
              Text der Buchung: {detail.bankText}
            </p>
          )}

          <div className="mt-4 space-y-1">
            {kind !== "IGNORE" && (
              <Button variant="outline" block disabled={busy} onClick={() => choose({ kind: "ignore" })}>
                Ignorieren
              </Button>
            )}
            {kind !== null && (
              <Button
                variant={kind === "IGNORE" ? "outline" : "ghost"}
                block
                disabled={busy}
                onClick={() =>
                  // A rule that sends the merchant here would put it straight back.
                  finish(() => takeOutTransaction(head.id, always), "Zurück bei „Zu prüfen“")
                }
              >
                {kind === "IGNORE" ? "Nicht mehr ignorieren" : "Zurück zu „Zu prüfen“"}
              </Button>
            )}
            {detail.source === "MANUAL" && (
              <Button
                variant="ghost"
                block
                disabled={busy}
                className="text-red-600 dark:text-red-400"
                onClick={() => {
                  if (window.confirm("Diesen Umsatz löschen? Du hast ihn selbst eingetragen.")) {
                    finish(() => deleteManualBooking(head.id), "Umsatz gelöscht");
                  }
                }}
              >
                Umsatz löschen
              </Button>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

const STEP_TITLE: Record<Exclude<Step, "overview">, string> = {
  kind: "Art",
  column: "Kategorie",
  month: "Zählt für",
  title: "Eigener Titel",
};

const rowClass = "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-field px-4 py-2";

function Group({ children }: { children: ReactNode }) {
  return <div className="mt-3 divide-y divide-line rounded-card bg-sunken">{children}</div>;
}

/** Name left, current value right; opens its choice. */
function SettingRow({
  label,
  value,
  busy,
  onClick,
}: {
  label: string;
  value?: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" disabled={busy} onClick={onClick} className={cx(rowClass, "text-left", focusRing)}>
      <span className="shrink-0 text-body font-semibold">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-body text-muted">{value}</span>
      <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </button>
  );
}

function OptionRow({
  icon,
  label,
  selected,
  more = false,
  busy,
  onClick,
}: {
  icon?: string;
  label: string;
  selected: boolean;
  /** Another choice follows. */
  more?: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={busy}
      onClick={onClick}
      className={cx(rowClass, "text-left", focusRing)}
    >
      {icon && (
        <span aria-hidden className="w-6 shrink-0 text-center text-lg">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-body font-semibold">{label}</span>
      {selected && <IconCheck className="h-5 w-5 shrink-0 text-accent [stroke-width:2.6]" />}
      {more && <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />}
    </button>
  );
}

function StepHead({ title, subtitle, onBack }: { title: string; subtitle: string; onBack: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // The row that was tapped is gone: keyboard and screen reader go on here.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="flex min-w-0 items-start gap-1">
      <button
        type="button"
        aria-label="Zurück zum Umsatz"
        onClick={onBack}
        className={cx("-mt-1.5 -ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-accent", focusRing)}
      >
        <IconChevronLeft className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1">
        <h3 ref={ref} tabIndex={-1} className="text-xl font-extrabold outline-none">
          {title}
        </h3>
        <p className="truncate text-caption text-muted tabular-nums">{subtitle}</p>
      </div>
    </div>
  );
}

function TitleForm({
  detail,
  busy,
  onSave,
}: {
  detail: BookingDetail;
  busy: boolean;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(detail.customTitle ?? "");
  return (
    <form
      className="mx-1 mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (cleanCustomTitle(text) !== undefined) onSave(text);
      }}
    >
      <TextField
        label="Titel"
        value={text}
        maxLength={MAX_CUSTOM_TITLE}
        placeholder={detail.merchant}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        hint="Nur für diesen Umsatz. Leer lassen zeigt den Händler."
      />
      <Button type="submit" block className="mt-4" disabled={busy}>
        Speichern
      </Button>
    </form>
  );
}
