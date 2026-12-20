"use client";

import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";

import { moveItem } from "@/lib/column-order";
import { reorderColumns } from "@/lib/column-order-actions";
import { Toast, useToast } from "@/components/ui";

/** How long a finger must rest on a tile before it lifts. */
const HOLD_MS = 450;
/** Moving further than this (px) before the tile lifts is a scroll. */
const SLOP = 10;

/**
 * The event comes from the tile itself: not from its open sheet (a <dialog>
 * in the same React tree) and not inside a read-only scope.
 */
function isOwnTile(e: { target: EventTarget; currentTarget: HTMLElement }): boolean {
  const target = e.target instanceof Element ? e.target : null;
  return !target?.closest("dialog") && !e.currentTarget.closest("fieldset:disabled");
}

export type SortableTile = { id: string; name: string; tile: ReactNode };

type Drag = {
  id: string;
  pointerId: number;
  /** Where the pointer grabbed the tile, relative to its top-left corner. */
  grabX: number;
  grabY: number;
};

/**
 * The category tiles of the Budget tab, reorderable (S6, Edu's pick A):
 * hold a tile, it lifts, drag it to its new place, let go. The keyboard
 * alternative (WCAG 2.5.7): Alt + arrow keys on a focused tile. The order is
 * saved right away and applies to later months and the Standardplan too
 * (`reorderColumns`); a toast offers "Rückgängig".
 *
 * Viewers see the grid inside a disabled fieldset (ReadOnlyScope): a tile
 * there never lifts, a tap still opens its sheet.
 */
export function SortableColumnGrid({
  monthId,
  isTemplate,
  tiles,
  className,
  children,
}: {
  monthId: string;
  isTemplate: boolean;
  tiles: SortableTile[];
  className: string;
  /** Rendered after the tiles, not sortable ("Neue Kategorie"). */
  children?: ReactNode;
}) {
  const serverOrder = tiles.map((t) => t.id);
  const serverKey = serverOrder.join("|");
  // Local order while dragging and until the server sends the new one.
  const [local, setLocal] = useState<{ key: string; order: string[] } | null>(null);
  if (local && local.key !== serverKey && local.order.join("|") === serverKey) {
    setLocal(null); // the server caught up
  }
  const order = local?.order ?? serverOrder;
  const byId = new Map(tiles.map((t) => [t.id, t]));

  const [drag, setDrag] = useState<Drag | null>(null);
  const [announce, setAnnounce] = useState("");
  const [, startTransition] = useTransition();
  const toast = useToast();

  const slots = useRef(new Map<string, HTMLDivElement>());
  const lifted = useRef<HTMLDivElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const press = useRef<{ id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const suppressClick = useRef(false);
  const dragging = useRef(false);
  const before = useRef<string[]>([]);

  function save(next: string[], previous: string[], movedId: string) {
    setLocal({ key: serverKey, order: next });
    const name = byId.get(movedId)?.name ?? "Kategorie";
    startTransition(() => reorderColumns({ monthId, ids: next }));
    toast.show({
      text: isTemplate ? `${name} verschoben` : `${name} verschoben · auch in Folgemonaten`,
      action: {
        label: "Rückgängig",
        onAction: () => {
          setLocal({ key: serverKey, order: previous });
          startTransition(() => reorderColumns({ monthId, ids: previous }));
        },
      },
    });
  }

  // While a tile is lifted, a finger must not scroll the page.
  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault();
    };
    window.addEventListener("touchmove", block, { passive: false });
    return () => window.removeEventListener("touchmove", block);
  }, []);

  // Keep the lifted tile under the pointer, also after its slot moved.
  useLayoutEffect(() => {
    if (!drag || !lifted.current) return;
    const slot = slots.current.get(drag.id)?.getBoundingClientRect();
    if (!slot) return;
    const dx = pointer.current.x - drag.grabX - slot.left;
    const dy = pointer.current.y - drag.grabY - slot.top;
    lifted.current.style.translate = `${dx}px ${dy}px`;
  });

  function cancelPress() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>, id: string) {
    if (e.button !== 0 || !isOwnTile(e)) return;
    const el = e.currentTarget;
    const { clientX: x, clientY: y, pointerId } = e;
    cancelPress();
    press.current = {
      id,
      x,
      y,
      timer: setTimeout(() => {
        press.current = null;
        const rect = el.getBoundingClientRect();
        pointer.current = { x, y };
        before.current = order;
        dragging.current = true;
        suppressClick.current = true;
        el.setPointerCapture?.(pointerId);
        navigator.vibrate?.(10);
        setDrag({ id, pointerId, grabX: x - rect.left, grabY: y - rect.top });
      }, HOLD_MS),
    };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) cancelPress();
    if (!drag || e.pointerId !== drag.pointerId) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    const over = order.findIndex((id) => {
      const r = slots.current.get(id)?.getBoundingClientRect();
      return r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    const from = order.indexOf(drag.id);
    if (over >= 0 && over !== from) {
      setLocal({ key: serverKey, order: moveItem(order, from, over) });
    } else if (lifted.current) {
      const slot = slots.current.get(drag.id)?.getBoundingClientRect();
      if (slot) {
        lifted.current.style.translate = `${e.clientX - drag.grabX - slot.left}px ${e.clientY - drag.grabY - slot.top}px`;
      }
    }
  }

  function endDrag() {
    cancelPress();
    if (!drag) return;
    dragging.current = false;
    if (lifted.current) lifted.current.style.translate = "";
    const moved = drag.id;
    setDrag(null);
    if (order.join("|") !== before.current.join("|")) save(order, before.current, moved);
  }

  function onClickCapture(e: MouseEvent) {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>, id: string) {
    if (!e.altKey || !isOwnTile(e)) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const from = order.indexOf(id);
    const to = Math.max(0, Math.min(order.length - 1, from + step));
    if (to === from) return;
    const next = moveItem(order, from, to);
    save(next, order, id);
    setAnnounce(`${byId.get(id)?.name ?? "Kategorie"}: Position ${to + 1} von ${order.length}`);
    // The tile re-mounts in its new place: keep the focus on it.
    requestAnimationFrame(() => {
      slots.current.get(id)?.querySelector<HTMLElement>("[role=button]")?.focus();
    });
  }

  return (
    <>
      <div className={className} onClickCapture={onClickCapture}>
        {order.map((id) => {
          const t = byId.get(id);
          if (!t) return null;
          const isLifted = drag?.id === id;
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) slots.current.set(id, el);
                else slots.current.delete(id);
              }}
              onPointerDown={(e) => onPointerDown(e, id)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onContextMenu={(e) => e.preventDefault()}
              // The tile is a link: a mouse would start the browser's own
              // link drag and cancel ours.
              onDragStart={(e) => e.preventDefault()}
              onKeyDown={(e) => onKeyDown(e, id)}
              className={
                isLifted
                  ? "flex min-w-0 rounded-tile border-2 border-dashed border-accent bg-accent/10"
                  : "flex min-w-0 select-none [-webkit-touch-callout:none]"
              }
            >
              <div
                ref={isLifted ? lifted : undefined}
                className={
                  isLifted
                    ? "relative z-20 flex min-w-0 flex-1 scale-105 -rotate-2 cursor-grabbing select-none rounded-tile shadow-float ring-2 ring-accent motion-reduce:rotate-0 [&>*]:flex-1"
                    : "flex min-w-0 flex-1 [&>*]:flex-1"
                }
              >
                {t.tile}
              </div>
            </div>
          );
        })}
        {children}
      </div>
      <p id="sortier-hinweis" className="sr-only">
        Gedrückt halten und ziehen oder Alt und Pfeiltasten, um die Kategorie zu verschieben.
      </p>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}
