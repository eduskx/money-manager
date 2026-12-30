"use client";

/** What the app asks before something is deleted or can't be taken back. */
export type ConfirmRequest = {
  /** The question, with the name of the thing: "Kategorie „Urlaub“ löschen?" */
  title: string;
  /** What happens then, one or two short sentences. */
  text?: string;
  /** The button that does it, named after the action: "Löschen". */
  action: string;
  /** "danger" (default) = red, "normal" = a step that only needs a second look. */
  tone?: "danger" | "normal";
};

type Pending = ConfirmRequest & { answer: (yes: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();

function set(next: Pending | null) {
  pending = next;
  listeners.forEach((listener) => listener());
}

/**
 * Asks in the app's own dialog (`ConfirmDialog` in the dashboard layout) and
 * resolves with the answer. Replaces window.confirm(), which looks like the
 * browser and names its buttons "OK" and "Abbrechen".
 */
export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  pending?.answer(false);
  return new Promise((resolve) => {
    set({
      ...request,
      answer: (yes) => {
        set(null);
        resolve(yes);
      },
    });
  });
}

export const confirmStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  read: () => pending,
};
