"use client";

import { useEffect, useRef } from "react";
import { useOffline } from "next/offline";

import { IconOffline } from "@/components/icons";

/**
 * Says that the connection is gone while Next holds back navigations and
 * saves and sends them once it returns (`experimental.useOffline`). Without
 * these words the waiting page would look frozen.
 *
 * A popover, because an open sheet is a modal <dialog>: anything outside the
 * browser's top layer would sit behind its backdrop.
 */
export function OfflineNotice() {
  const offline = useOffline();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!offline || !el?.showPopover) return;
    el.showPopover();
    // A sheet opened later would cover the notice: put it back on top.
    const onToggle = (e: Event) => {
      if (!(e.target instanceof HTMLDialogElement) || !e.target.open) return;
      el.hidePopover();
      el.showPopover();
    };
    document.addEventListener("toggle", onToggle, true);
    return () => {
      document.removeEventListener("toggle", onToggle, true);
      if (el.matches(":popover-open")) el.hidePopover();
    };
  }, [offline]);

  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      className="pointer-events-none fixed inset-x-3 top-[max(0.5rem,env(safe-area-inset-top))] bottom-auto mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-tile bg-ink px-4 py-2.5 font-ui text-callout text-canvas shadow-float"
    >
      {offline && (
        <span className="flex items-center gap-3">
          <IconOffline className="h-5 w-5 shrink-0" />
          <span>
            <b className="font-bold">Kein Netz.</b> Lass die App offen, dann geht es von allein weiter.
          </span>
        </span>
      )}
    </div>
  );
}
