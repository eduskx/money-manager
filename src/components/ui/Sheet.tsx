"use client";

import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from "react";

import { cx } from "./cx";
import { isOwnDialogEvent } from "./sheet-events";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Visible heading; also the dialog's accessible name. */
  title: string;
  /** Hide the heading visually (still announced), e.g. for the add sheet. */
  hideTitle?: boolean;
  children: ReactNode;
  className?: string;
};

/** Share of the sheet's height a drag must pass to close it. */
const DISMISS_DISTANCE = 0.25;
/** A flick faster than this (px per ms) closes it regardless of distance. */
const DISMISS_VELOCITY = 0.5;
/** Below this many px a release counts as a tap, never as a dismiss. */
const MIN_FLICK_DISTANCE = 24;
/** Duration of the slide out / snap back after a drag, in ms. */
const SETTLE_MS = 200;

type Drag = { pointerId: number; startY: number; startTime: number; dy: number };

/**
 * Bottom sheet on top of the native <dialog>. showModal() gives us focus
 * trapping, Escape to close, the inert background and the top layer for free,
 * so no portal and no focus-trap library are needed.
 * A tap on the dimmed backdrop closes it as well, and so does dragging the
 * grab handle or the heading down (past a quarter of the height, or a quick
 * flick). The page behind cannot scroll while a sheet is open: see the
 * `html:has(dialog[open])` rule in globals.css. At least 40 % of the screen
 * high, so short sheets don't look like a stray strip (Edu, 2026-12-17).
 */
export function Sheet({ open, onClose, title, hideTitle = false, children, className }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<Drag | null>(null);
  const titleId = useId();

  // The drag moves the dialog through inline styles, not React state: a
  // re-render per pointer move would be wasted work on a mid-range phone.
  function setOffset(dy: number, animate: boolean) {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.style.transition = animate ? `transform ${SETTLE_MS}ms var(--ease-standard)` : "none";
    dialog.style.transform = dy > 0 ? `translateY(${dy}px)` : "";
  }

  function onDragStart(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, startY: e.clientY, startTime: e.timeStamp, dy: 0 };
    setOffset(0, false);
  }

  function onDragMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    d.dy = Math.max(0, e.clientY - d.startY);
    setOffset(d.dy, false);
  }

  function onDragEnd(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const dialog = ref.current;
    if (!d || d.pointerId !== e.pointerId || !dialog) return;
    drag.current = null;
    const elapsed = Math.max(1, e.timeStamp - d.startTime);
    const fast = d.dy > MIN_FLICK_DISTANCE && d.dy / elapsed > DISMISS_VELOCITY;
    const far = d.dy > dialog.offsetHeight * DISMISS_DISTANCE;
    if (e.type === "pointerup" && (fast || far)) {
      setOffset(dialog.offsetHeight, true);
      window.setTimeout(() => {
        onClose();
        // If the parent keeps the sheet open (e.g. while saving), bring it back.
        window.setTimeout(() => {
          if (ref.current?.open) setOffset(0, true);
        }, 50);
      }, SETTLE_MS);
    } else {
      setOffset(0, true);
    }
  }

  // Clear any leftover drag offset whenever the sheet opens or closes, so the
  // next opening starts from the normal slide-in animation.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.style.transition = "";
    dialog.style.transform = "";
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      // showModal() focuses the first field, which pops up the keyboard on
      // phones before anyone asked for it. With `autofocus` on the dialog it
      // focuses the dialog itself (React's autoFocus prop would instead focus
      // on mount, hence the plain attribute); the check after it covers
      // browsers without that rule. Screen readers still land in the sheet
      // and hear its title, the keyboard waits for a tap into a field.
      dialog.setAttribute("autofocus", "");
      dialog.showModal();
      if (dialog.contains(document.activeElement) && document.activeElement !== dialog) {
        dialog.focus({ preventScroll: true });
      }
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      tabIndex={-1}
      // A nested sheet's close/cancel reaches this handler too (React
      // replays them up the component tree): only react to our own.
      onClose={(e) => {
        if (isOwnDialogEvent(e)) onClose();
      }}
      onCancel={(e) => {
        if (!isOwnDialogEvent(e)) return;
        // Escape or Android back: let the parent decide by closing through state.
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // The dialog element itself only receives clicks on the backdrop.
        if (isOwnDialogEvent(e)) onClose();
      }}
      className={cx(
        "fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-lg min-h-[40dvh] max-h-[90dvh] overflow-y-auto overscroll-contain",
        "rounded-t-sheet bg-surface outline-none px-5 pt-2.5 pb-[max(2rem,env(safe-area-inset-bottom))] font-ui text-ink",
        "backdrop:bg-black/50 open:animate-sheet-in backdrop:animate-fade-in",
        className,
      )}
    >
      {/* Drag zone: the grab handle and the heading. touch-none keeps the
          browser from scrolling or refreshing while the finger pulls down.
          Pointer only: keyboard and screen reader users close with Escape.
          Sticky, so a long sheet scrolls under it and the handle can close it
          from anywhere, without scrolling back up first. flow-root keeps the
          margins inside, so the band covers the gap below the handle too. */}
      <div
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        className="sticky -top-2.5 z-10 flow-root -mx-5 -mt-2.5 cursor-grab touch-none select-none bg-surface px-5 pt-2.5 active:cursor-grabbing"
      >
        <div aria-hidden className="mx-auto mb-3.5 h-[5px] w-10 rounded-full bg-line" />
        <h2 id={titleId} className={cx("mx-1 mb-2.5 text-xl font-extrabold", hideTitle && "sr-only")}>
          {title}
        </h2>
      </div>
      {children}
    </dialog>
  );
}
