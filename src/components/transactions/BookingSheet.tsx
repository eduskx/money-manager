"use client";

import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from "react";

import {
  kindLabel,
  kindOf,
  placeInMonth,
  repeatText,
  sameMonth,
  type BookingDetail,
  type DetailColumn,
  type YearMonth,
} from "@/lib/booking-detail";
import { deleteManualBooking, forgetBookingRule, loadBookingDetail } from "@/lib/booking-detail-actions";
import { cleanCustomTitle, MAX_CUSTOM_TITLE } from "@/lib/category-bookings";
import { renameTransaction, takeOutTransaction } from "@/lib/category-transaction-actions";
import { merchantHref } from "@/lib/merchant-links";
import { assignTransaction } from "@/lib/transaction-actions";
import type { ManualChoice } from "@/lib/transactions";
import { useSectionLabels } from "@/components/SectionLabelsProvider";
import { categoryIcon } from "@/components/budget/column-status";
import { IconChevronLeft } from "@/components/icons";
import { askConfirm, Button, cx, focusRing, Sheet, Skeleton, TextField } from "@/components/ui";

import { BookingInstallment, NewBookingInstallment } from "./BookingInstallment";
import { BookingRepeat } from "./BookingRepeat";
import { Group, GroupLink, OptionRow, rowClass, SettingRow } from "./BookingRows";
import { ASSIGN_FAILED, formatDay, formatMonth, formatSigned, SOURCE_LABEL } from "./labels";

/** What the row that opened the sheet already knows, shown while the rest loads. */
export type BookingHead = {
  id: string;
  title: string;
  /** Signed: negative = money out. */
  amount: number;
  currency: string;
  /** `YYYY-MM-DD`; left out when the opener does not know it. */
  date?: string;
};

type Step = "overview" | "kind" | "column" | "month" | "title" | "repeat" | "rate" | "newRate";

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
  asRate = false,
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
  /** Opens at "Neue Rate", filled from the booking. */
  asRate?: boolean;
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
  const [step, setStep] = useState<Step>(
    asRate ? "newRate" : open ? (head.amount > 0 ? "kind" : "column") : "overview",
  );
  // Picked under "Zählt für" but not saved yet: the category comes next.
  const [pickedMonth, setPickedMonth] = useState<YearMonth | null>(null);
  // An open booking teaches the rule by default, like the inbox buttons do.
  const [learnOpen, setLearnOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const busy = parentBusy || saving;
  // The option just tapped carries the check while it saves, not the old one.
  const [tapped, setTapped] = useOptimistic<string | null>(null);
  const isPicked = (key: string, stored: boolean) => (tapped === null ? stored : tapped === key);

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
  const shownAlways = tapped === "always" || (tapped !== "not-always" && always);

  function go(next: Step) {
    setError(null);
    setStep(next);
  }

  function back() {
    // An unsaved month of an assigned booking is dropped with the way back.
    if (!open) setPickedMonth(null);
    go("overview");
  }

  /** Runs a change, then shows the booking as it is now. `tapped` = the option to mark meanwhile. */
  function save(run: () => Promise<string | null>, tapped: string | null = null) {
    startSaving(async () => {
      setTapped(tapped);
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

  function put(choice: ManualChoice, to: YearMonth, learn: boolean, tapped: string) {
    save(async () => {
      const result = await assignTransaction({ transactionId: head.id, choice, month: to, learn });
      return result.ok ? null : (ASSIGN_FAILED[result.reason] ?? GONE);
    }, tapped);
  }

  function choose(choice: ManualChoice) {
    if (!month) return;
    if (open) onPlace(choice, { month, learn: learnOpen, columns });
    // Ignoring one booking must not ignore the merchant from now on.
    else put(choice, month, always && choice.kind !== "ignore", choiceKey(choice));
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
      put(there, to, false, monthKey(to));
    } else {
      // That month has no category of this name: pick one there.
      setPickedMonth(to);
      go("column");
    }
  }

  function toggleAlways() {
    if (open) return setLearnOpen((on) => !on);
    if (!detail?.place) return;
    if (always) save(async () => ((await forgetBookingRule(head.id)) ? null : GONE), "not-always");
    else put(detail.place, detail.month, true, "always");
  }

  function finish(run: () => Promise<boolean>, message: string) {
    startSaving(async () => {
      if (await run()) onDone(message);
      else setError(GONE);
    });
  }

  /** From the inbox or the Raten page the job is done; else back to the details. */
  function saved(message: string) {
    if (open || asRate) return onDone(message);
    save(async () => null);
  }

  /** Without any Rate to choose from, straight to a new one. */
  const openRate = () => go(detail?.rates.length ? "rate" : "newRate");

  const sections = useSectionLabels();
  const merchant = detail?.merchant ?? head.title;
  const title = detail?.customTitle ?? merchant;
  const date = detail?.date ?? head.date;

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
              {date && `${formatDay(date)} ${date.slice(0, 4)}`}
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
          onBack={() => (step === "newRate" && detail?.rates.length ? go("rate") : back())}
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
              label={kindLabel(k, sections)}
              selected={isPicked(k, kind === k)}
              more={k === "EXPENSE"}
              busy={busy}
              onClick={() => (k === "EXPENSE" ? go("column") : choose({ kind: "section", section: k }))}
            />
          ))}
        </Group>
      ) : step === "column" ? (
        columns?.length ? (
          <>
            <Group>
              {columns.map((c) => (
                <OptionRow
                  key={c.id}
                  icon={categoryIcon(c)}
                  label={c.name}
                  selected={isPicked(c.id, place?.kind === "column" && place.columnId === c.id)}
                  busy={busy}
                  onClick={() => choose({ kind: "column", columnId: c.id })}
                />
              ))}
            </Group>
            {open && detail.canRepeat && (
              <Group accent>
                <SettingRow label="Rate" value="zuordnen" accent busy={busy} onClick={openRate} />
              </Group>
            )}
          </>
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
              selected={isPicked(monthKey(m), sameMonth(m, month))}
              busy={busy}
              onClick={() => chooseMonth(m)}
            />
          ))}
        </Group>
      ) : step === "repeat" ? (
        <BookingRepeat
          detail={detail}
          onSaved={saved}
        />
      ) : step === "rate" ? (
        <BookingInstallment detail={detail} onNew={() => go("newRate")} onSaved={saved} />
      ) : step === "newRate" ? (
        <NewBookingInstallment detail={detail} month={month} onSaved={saved} />
      ) : step === "title" ? (
        <TitleForm
          detail={detail}
          busy={busy}
          onSave={(text) => save(async () => ((await renameTransaction(head.id, text)) ? null : GONE))}
        />
      ) : (
        <>
          <Group>
            <SettingRow label="Art" value={kind ? kindLabel(kind, sections) : "wählen"} busy={busy} onClick={() => go("kind")} />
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

          {detail.canRepeat && (
            <Group accent>
              <SettingRow
                label="Rate"
                value={detail.rate ? `${detail.rate.number} von ${detail.rate.count}` : "keine"}
                accent
                busy={busy}
                onClick={openRate}
              />
              {/* A Rate repeats until it ends: one row says it all. */}
              {!detail.rate && (
                <SettingRow
                  label="Wiederholt sich"
                  value={repeatText(detail.repeat, detail.month)}
                  accent
                  busy={busy}
                  onClick={() => go("repeat")}
                />
              )}
            </Group>
          )}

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
                aria-checked={shownAlways}
                disabled={busy}
                onClick={toggleAlways}
                className={cx(rowClass, "text-left", focusRing)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">Immer so zuordnen</span>
                  <span className="block text-caption text-muted">Gilt für neue Umsätze von {merchant}</span>
                </span>
                <span className={cx("shrink-0 text-body font-bold", shownAlways ? "text-accent" : "text-muted")}>
                  {shownAlways ? "Ja" : "Nein"}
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
              <GroupLink
                href={merchantHref(detail.merchantPage.key)}
                label={`Alle Umsätze von ${merchant}`}
                value={detail.merchantPage.count}
                onClick={onClose}
              />
            </Group>
          )}

          {detail.bankText && (
            <p className="mx-4 mt-3 line-clamp-3 text-caption break-words text-muted">
              {detail.source === "MANUAL" ? "Text der Buchung" : "So steht es bei der Bank"}: {detail.bankText}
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
                className="text-red-700 dark:text-red-400"
                onClick={async () => {
                  const text = "Du hast ihn selbst eingetragen.";
                  if (await askConfirm({ title: "Diesen Umsatz löschen?", text, action: "Löschen" })) {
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

const monthKey = (m: YearMonth) => `${m.year}-${m.month}`;

const choiceKey = (choice: ManualChoice) =>
  choice.kind === "column" ? choice.columnId : choice.kind === "section" ? choice.section : choice.kind;

const STEP_TITLE: Record<Exclude<Step, "overview">, string> = {
  kind: "Art",
  column: "Kategorie",
  month: "Zählt für",
  title: "Eigener Titel",
  repeat: "Wiederholt sich",
  rate: "Zu welcher Rate?",
  newRate: "Neue Rate",
};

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
        hint="Gilt nur für diesen Umsatz. Ohne Titel steht hier der Händler."
      />
      <Button type="submit" block className="mt-4" disabled={busy}>
        Speichern
      </Button>
    </form>
  );
}
