"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import { formatEuro } from "@/lib/format";
import { movementCaption, type Movement, type MovementDirection, type MovementGroup } from "@/lib/savings-movements";
import { IconMinus, IconPlus } from "@/components/icons";
import { UndoDelete } from "@/components/UndoDelete";
import { Button, cx, focusRing } from "@/components/ui";

import { MovementSheet } from "./MovementSheet";

type Editing = { key: number; movement: Movement | null; direction: MovementDirection };
type Open = (movement: Movement | null, direction: MovementDirection) => void;

const EditorContext = createContext<Open | null>(null);

function useOpen(): Open {
  const open = useContext(EditorContext);
  if (!open) throw new Error("MovementEditor missing");
  return open;
}

/** "+200,00 €" / "−435,00 €" with a real minus sign. */
function signed(value: number): string {
  return value < 0 ? `−${formatEuro(-value)}` : `+${formatEuro(value)}`;
}

/**
 * The account as one list (simplify S4). This provider owns the sheet that
 * adds or changes a movement, so the buttons (in the balance card) and the
 * list further down open the same sheet.
 */
export function MovementEditor({
  accountId,
  today,
  children,
}: {
  accountId: string;
  /** "YYYY-MM-DD" in Berlin, the default day of a new movement. */
  today: string;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  // A fresh key per opening resets the sheet's fields.
  const open = useCallback<Open>((movement, direction) => setEditing({ key: Date.now(), movement, direction }), []);

  return (
    <EditorContext.Provider value={open}>
      {children}
      <UndoDelete>
        {editing && (
          <MovementSheet
            key={editing.key}
            open
            onClose={() => setEditing(null)}
            accountId={accountId}
            movement={editing.movement}
            direction={editing.direction}
            today={today}
          />
        )}
      </UndoDelete>
    </EditorContext.Provider>
  );
}

/** "Einzahlen" / "Abheben" (wording per account type). */
export function MovementButtons({ inLabel, outLabel }: { inLabel: string; outLabel: string }) {
  const open = useOpen();
  return (
    <div className="mt-4 grid grid-cols-2 gap-2.5">
      <Button onClick={() => open(null, "in")}>
        <IconPlus className="h-4 w-4" />
        {inLabel}
      </Button>
      <Button variant="outline" onClick={() => open(null, "out")}>
        <IconMinus className="h-4 w-4" />
        {outLabel}
      </Button>
    </div>
  );
}

/** Every movement grouped by month, newest first. A tap opens it for changes. */
export function MovementGroups({
  groups,
  emptyText = "Noch keine Bewegungen. Trag ein, was du einzahlst oder abhebst.",
}: {
  groups: MovementGroup[];
  emptyText?: string;
}) {
  const open = useOpen();
  const onOpen = (m: Movement) => open(m, m.amount < 0 ? "out" : "in");
  if (groups.length === 0) {
    return (
      <p className="mt-8 px-1 text-center text-callout text-muted">
        {emptyText}
      </p>
    );
  }
  return (
    <div data-movements className="mt-2">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} className="mt-5">
          <h3 className="mx-1 mb-2 flex items-baseline justify-between gap-3 text-micro font-bold tracking-[0.12em] text-muted uppercase">
            <span>{g.title}</span>
            <span className="tracking-normal normal-case tabular-nums">{signed(g.total)}</span>
          </h3>
          <ul className="rounded-card bg-surface px-3.5 shadow-sm">
            {g.movements.map((m) => {
              const caption = movementCaption(m);
              return (
                <li key={m.id} className="border-b border-line last:border-0">
                  {m.locked ? (
                    // From the bank: shown, never changed here.
                    <div className="flex w-full min-w-0 items-center gap-3 py-3">
                      <MovementRow movement={m} caption={caption} />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpen(m)}
                      aria-label={`${m.label}, ${signed(m.amount)}${caption ? `, ${caption}` : ""}. Ändern`}
                      className={cx("flex w-full min-w-0 items-center gap-3 py-3 text-left", focusRing)}
                    >
                      <MovementRow movement={m} caption={caption} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Icon, label with caption, and signed amount of one movement. */
function MovementRow({ movement: m, caption }: { movement: Movement; caption: string }) {
  const incoming = m.amount >= 0;
  return (
    <>
      <span
        aria-hidden
        className={cx(
          "grid h-8 w-8 shrink-0 place-items-center rounded-full",
          incoming ? "bg-positive/15 text-positive" : "bg-sunken text-muted",
        )}
      >
        {incoming ? <IconPlus className="h-4 w-4" /> : <IconMinus className="h-4 w-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body">{m.label}</span>
        {caption && <span className="block truncate text-caption text-muted">{caption}</span>}
      </span>
      <span className={cx("shrink-0 text-body font-semibold tabular-nums", incoming && "text-positive")}>
        {signed(m.amount)}
      </span>
    </>
  );
}
