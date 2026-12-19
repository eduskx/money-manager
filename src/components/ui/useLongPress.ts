"use client";

import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";

/** How long a finger must rest before a press counts as long. */
const HOLD_MS = 450;
/** Moving further than this (px) is a scroll, not a press. */
const SLOP = 10;

/**
 * Long press for touch and mouse (e.g. to start selecting in a list). Spread
 * the returned handlers on the element; `consumeClick()` in its onClick
 * returns true once after a long press, so the click that ends the press
 * does not act a second time.
 */
export function useLongPress(onLongPress: () => void, enabled = true) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  useEffect(() => cancel, []);

  return {
    handlers: enabled
      ? {
          onPointerDown(e: PointerEvent) {
            if (e.button !== 0) return;
            fired.current = false;
            start.current = { x: e.clientX, y: e.clientY };
            timer.current = setTimeout(() => {
              fired.current = true;
              cancel();
              navigator.vibrate?.(10);
              onLongPress();
            }, HOLD_MS);
          },
          onPointerMove(e: PointerEvent) {
            const s = start.current;
            if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP) cancel();
          },
          onPointerUp: cancel,
          onPointerCancel: cancel,
          onPointerLeave: cancel,
          // Android opens a context menu on a long press; the press is ours.
          onContextMenu(e: MouseEvent) {
            e.preventDefault();
          },
        }
      : {},
    consumeClick(): boolean {
      if (!fired.current) return false;
      fired.current = false;
      return true;
    },
  };
}
