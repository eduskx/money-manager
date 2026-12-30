"use client";

import { useCallback, useEffect, useState } from "react";

import { focusRing } from "./Button";
import { cx } from "./cx";

export type ToastMessage = {
  text: string;
  /** Optional action, e.g. "Rückgängig". */
  action?: { label: string; onAction: () => void };
  /** How long it stays, if longer than usual. */
  ms?: number;
};

/** How long a toast stays: long enough to reach "Rückgängig". */
const TOAST_MS = 4000;

/** State for one toast at a time; a new message replaces the old one. */
export function useToast() {
  const [message, setMessage] = useState<(ToastMessage & { at: number }) | null>(null);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.ms ?? TOAST_MS);
    return () => clearTimeout(t);
  }, [message]);

  const show = useCallback((next: ToastMessage) => setMessage({ ...next, at: Date.now() }), []);
  const hide = useCallback(() => setMessage(null), []);
  return { message, show, hide };
}

/**
 * Pill at the top of the screen (prototype C), announced politely. The
 * live region always exists, so screen readers pick up each new message.
 */
export function Toast({ message, onDismiss }: { message: ToastMessage | null; onDismiss: () => void }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-5 top-[max(1.5rem,env(safe-area-inset-top))] z-50 flex justify-center"
    >
      {message && (
        <div className="pointer-events-auto flex min-h-13 max-w-md items-center gap-2.5 rounded-full bg-ink py-1.5 pr-1.5 pl-5 font-ui text-body font-semibold text-canvas shadow-float animate-fade-in">
          <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
            <path d="m5 12 5 5 9-10" />
          </svg>
          <span className={cx("min-w-0 line-clamp-2 break-words", !message.action && "pr-3.5")}>{message.text}</span>
          {message.action && (
            <button
              type="button"
              onClick={() => {
                // Dismiss first: the action may show a toast of its own.
                onDismiss();
                message.action?.onAction();
              }}
              className={cx("min-h-10 shrink-0 rounded-full px-3.5 text-callout font-bold text-canvas underline-offset-2 hover:underline", focusRing)}
            >
              {message.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
