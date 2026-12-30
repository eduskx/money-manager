"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { parseMoney } from "@/lib/calc";
import { formatAmountInput, formatEuro } from "@/lib/format";
import { deleteInstallment, loadInstallmentDetail, payOffInstallment, updateInstallment } from "@/lib/installment-actions";
import type { InstallmentDetail, InstallmentInput } from "@/lib/installment-plans";
import { longMonth, MAX_INSTALLMENTS, payOffCount } from "@/lib/installments";
import { FAILED } from "@/lib/messages";
import { LONG_MONTHS } from "@/lib/recurrence";
import { STANDARD_INSTALLMENT_EMOJI } from "@/lib/section-labels";
import { categoryIcon } from "@/components/budget/column-status";
import { DayPicker } from "@/components/budget/DayPicker";
import { EntryLinkSection } from "@/components/budget/EntryLink";
import { GroupHeading } from "@/components/budget/GroupHeading";
import { InstallmentSegments } from "@/components/budget/InstallmentSegments";
import { MonthPicker } from "@/components/budget/MonthPicker";
import { EditableHead, EditRefused } from "@/components/EditableHead";
import { IconCheck, IconChevronLeft } from "@/components/icons";
import { Group, SettingRow } from "@/components/transactions/BookingRows";
import { formatDay } from "@/components/transactions/labels";
import { askConfirm, Button, cx, focusRing, Sheet, Skeleton, Stepper, TextField } from "@/components/ui";

import { CategoryChips } from "./CategoryChips";
import { refusedText } from "./labels";

type Field = "cents" | "count" | "first" | "dueDay" | "columnId";

const FIELD_TITLE: Record<Field, string> = {
  cents: "Betrag pro Rate",
  count: "Anzahl",
  first: "Erste Rate",
  dueDay: "Fällig",
  columnId: "Kategorie",
};

/** Payments shown before "Alle anzeigen". */
const LATEST = 2;

/**
 * One Rate: how far it is, what it costs, its payments (Edu's pick A,
 * 2026-12-23). Each row changes it everywhere at once: the running month,
 * later months and the Monatsgrundlage. Opened from the Raten page and from
 * its entry in a category; `entry` then adds "Bezahlt durch" of that month.
 * Mount it to open it.
 */
export function InstallmentSheet({
  id,
  name,
  entry = null,
  onClose,
}: {
  id: string;
  /** Shown while the rest loads. */
  name: string;
  entry?: Parameters<typeof EntryLinkSection>[0]["entry"] | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<InstallmentDetail | null>(null);
  const [field, setField] = useState<Field | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const load = useCallback(async () => {
    const next = await loadInstallmentDetail(id);
    if (next) setDetail(next);
    else setError(refusedText("not-found"));
  }, [id]);
  useEffect(() => {
    let stale = false;
    loadInstallmentDetail(id).then(
      (next) => {
        if (stale) return;
        if (next) setDetail(next);
        else setError(refusedText("not-found"));
      },
      () => {
        if (!stale) setError(FAILED);
      },
    );
    return () => {
      stale = true;
    };
  }, [id]);

  const save = (patch: Partial<InstallmentInput>) => run(() => updateInstallment(id, patch));

  function run(change: () => ReturnType<typeof updateInstallment>) {
    setError(null);
    startSaving(async () => {
      try {
        const result = await change();
        if (!result.ok) return setError(refusedText(result.reason));
        await load();
        setField(null);
      } catch {
        setError(FAILED);
      }
    });
  }

  async function rename(fd: FormData) {
    const result = await updateInstallment(id, { label: String(fd.get("name") ?? "") });
    if (!result.ok) throw new EditRefused(refusedText(result.reason));
    await load();
  }

  async function remove() {
    if (!detail) return;
    const month = LONG_MONTHS[detail.running.month - 1];
    if (
      !(await askConfirm({
        title: `Rate „${detail.label}“ löschen?`,
        text: `Sie verschwindet ab ${month} und aus der Monatsgrundlage. Deine Umsätze bleiben.`,
        action: "Löschen",
      }))
    ) {
      return;
    }
    startSaving(async () => {
      try {
        const result = await deleteInstallment(id);
        if (result.ok) onClose();
        else setError(refusedText(result.reason));
      } catch {
        setError(FAILED);
      }
    });
  }

  const title = detail?.label ?? name;
  const column = detail?.columns.find((c) => c.id === detail.columnId);
  const canPayOff = detail !== null && payOffCount(detail, detail.running) !== null;
  const payments = detail?.bookings ?? [];

  return (
    <Sheet open onClose={onClose} title={title} hideTitle>
      {detail && field ? (
        <>
          <FieldHead
            title={FIELD_TITLE[field]}
            back={detail.label}
            onBack={() => {
              setError(null);
              setField(null);
            }}
          />
          <FieldForm detail={detail} field={field} saving={saving} error={error} onSave={save} />
        </>
      ) : (
        <>
          <EditableHead
            id={id}
            name={title}
            icon={{ value: detail?.emoji ?? null, fallback: STANDARD_INSTALLMENT_EMOJI }}
            rename={detail ? { action: rename, label: "Name der Rate", maxLength: 80 } : undefined}
          />
          {error && <ErrorText text={error} />}
          {!detail ? (
            !error && (
              <div className="mt-4 space-y-3" aria-hidden>
                <Skeleton className="h-20" />
                <Skeleton className="h-60" />
              </div>
            )
          ) : (
            <>
              <p className="mx-1 mt-3 text-title tabular-nums">
                {detail.remaining === 0 ? "abbezahlt" : `noch ${formatEuro(detail.remaining)}`}
              </p>
              <InstallmentSegments
                number={detail.state === "done" ? detail.count : (detail.number ?? 0)}
                count={detail.count}
                paid={detail.state === "done" || detail.paid}
                className="mx-1 mt-2.5"
              />
              <p className="mx-1 mt-2.5 text-callout text-muted tabular-nums">{progressText(detail)}</p>

              <Group>
                <SettingRow
                  label="Betrag pro Rate"
                  value={formatEuro(detail.amount)}
                  busy={saving}
                  onClick={() => setField("cents")}
                />
                <SettingRow
                  label="Anzahl"
                  value={detail.count === 1 ? "1 Rate" : `${detail.count} Raten`}
                  busy={saving}
                  onClick={() => setField("count")}
                />
                <SettingRow label="Erste Rate" value={longMonth(detail.first)} busy={saving} onClick={() => setField("first")} />
                <SettingRow
                  label="Fällig"
                  value={detail.dueDay === null ? "kein Termin" : `am ${detail.dueDay}.`}
                  busy={saving}
                  onClick={() => setField("dueDay")}
                />
                <SettingRow
                  label="Kategorie"
                  value={column ? `${categoryIcon(column)} ${column.name}` : "wählen"}
                  busy={saving}
                  onClick={() => setField("columnId")}
                />
              </Group>

              {entry && <EntryLinkSection entry={entry} open recurring />}

              {/* Beside "Bezahlt durch" an empty list says nothing new. */}
              {(!entry || payments.length > 0) && (
                <>
                  <div className="mt-5">
                    <GroupHeading label="Zahlungen" count={payments.length} />
                  </div>
                  {payments.length === 0 ? (
                    <p className="mx-1 mt-1.5 text-callout text-muted">
                      Noch keine. Kommt eine vom Konto, ordnet die App sie zu.
                    </p>
                  ) : (
                    <ul className="mx-1 mt-1">
                      {(showAll ? payments : payments.slice(0, LATEST)).map((b) => (
                        <li key={b.id} className="flex min-h-11 min-w-0 items-center gap-3">
                          <IconCheck className="h-4 w-4 shrink-0 text-accent [stroke-width:2.6]" />
                          <span className="min-w-0 flex-1 truncate text-body">
                            {formatDay(b.date)} <span className="text-muted">{b.title}</span>
                          </span>
                          <span className="shrink-0 text-body font-bold tabular-nums">{formatEuro(-b.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!showAll && payments.length > LATEST && (
                    <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                      Alle {payments.length} anzeigen
                    </Button>
                  )}
                </>
              )}

              <div className="mt-5 flex flex-wrap gap-2.5">
                {canPayOff && (
                  <Button
                    variant="outline"
                    className="flex-1"
                    disabled={saving}
                    onClick={async () => {
                      const month = LONG_MONTHS[detail.running.month - 1];
                      const yes = await askConfirm({
                        title: "Schon alles bezahlt?",
                        text: `Dann ist der ${month} der letzte Monat mit dieser Rate, und sie ist abgehakt.`,
                        action: "Ja, abbezahlt",
                        tone: "normal",
                      });
                      if (yes) run(() => payOffInstallment(id));
                    }}
                  >
                    Schon abbezahlt
                  </Button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={remove}
                  className="min-h-12 flex-1 rounded-full bg-red-600/10 px-5 text-body font-semibold text-red-700 transition hover:bg-red-600/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:opacity-50 dark:bg-red-400/15 dark:text-red-400 dark:hover:bg-red-400/20"
                >
                  Rate löschen
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function progressText(d: InstallmentDetail): string {
  if (d.state === "done") return `${d.count} Raten · letzte im ${longMonth(d.last)}`;
  if (d.number === null) return `${d.count} Raten · erste im ${longMonth(d.first)} · letzte im ${longMonth(d.last)}`;
  return `Rate ${d.number} von ${d.count} · ${d.done} bezahlt · letzte im ${longMonth(d.last)}`;
}

function ErrorText({ text }: { text: string }) {
  return (
    <p role="alert" className="mx-1 mt-3 text-callout font-semibold text-red-700 dark:text-red-400">
      {text}
    </p>
  );
}

function FieldHead({ title, back, onBack }: { title: string; back: string; onBack: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // The row that was tapped is gone: keyboard and screen reader go on here.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className={cx(
          "-mt-1 -ml-1 inline-flex min-h-11 max-w-full items-center gap-1 rounded-full pr-3 text-callout font-semibold text-accent",
          focusRing,
        )}
      >
        <IconChevronLeft className="h-5 w-5 shrink-0" />
        <span className="truncate">{back}</span>
      </button>
      <h3 ref={ref} tabIndex={-1} className="mx-1 text-xl font-extrabold outline-none">
        {title}
      </h3>
    </>
  );
}

function FieldForm({
  detail,
  field,
  saving,
  error,
  onSave,
}: {
  detail: InstallmentDetail;
  field: Field;
  saving: boolean;
  error: string | null;
  onSave: (patch: Partial<InstallmentInput>) => void;
}) {
  const [amount, setAmount] = useState(formatAmountInput(detail.amount));
  const [count, setCount] = useState(detail.count);
  const [first, setFirst] = useState(detail.first);
  const [dueDay, setDueDay] = useState(detail.dueDay);
  const [columnId, setColumnId] = useState(detail.columnId);
  const cents = Math.round((parseMoney(amount) ?? 0) * 100);
  const month = LONG_MONTHS[detail.running.month - 1];

  function save() {
    if (field === "cents") onSave({ cents });
    else if (field === "count") onSave({ count });
    else if (field === "first") onSave({ first });
    else if (field === "dueDay") onSave({ dueDay });
    else if (columnId) onSave({ columnId });
  }

  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {field === "cents" ? (
        <TextField
          label="Betrag"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      ) : field === "count" ? (
        <Stepper label="Wie viele Raten insgesamt?" value={count} min={1} max={MAX_INSTALLMENTS} onChange={setCount} />
      ) : field === "first" ? (
        <MonthPicker label="Monat der ersten Rate" value={first} onChange={setFirst} />
      ) : field === "dueDay" ? (
        <DayPicker value={dueDay} onChange={setDueDay} />
      ) : (
        <CategoryChips columns={detail.columns} value={columnId} onChange={setColumnId} />
      )}

      <div className="mt-4 rounded-tile bg-accent/10 px-4 py-3 text-callout text-ink">
        <p className="font-bold">Gilt überall ab {month}</p>
        <p className="mt-0.5">
          {month}, alle späteren Monate und die Monatsgrundlage. Was du schon bezahlt hast, bleibt, wie es war.
        </p>
      </div>
      {error && <ErrorText text={error} />}
      <Button
        type="submit"
        block
        className="mt-4"
        disabled={saving || (field === "cents" && cents <= 0) || (field === "columnId" && !columnId)}
      >
        {saving ? "Speichert …" : "Speichern"}
      </Button>
    </form>
  );
}
