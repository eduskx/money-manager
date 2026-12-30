"use client";

import { useCallback, useSyncExternalStore } from "react";

import type { SetupCategory } from "@/lib/first-plan";

/** What the person changed so far; a missing field still has its default. */
export type SetupDraft = { income?: string; categories?: SetupCategory[] };

const EMPTY: SetupDraft = {};
const storageKey = (householdId: string) => `setupDraft:${householdId}`;

// Module memory is the truth, sessionStorage only the copy that survives a
// reload. It ends with the tab, so no amounts stay behind on the device.
const drafts = new Map<string, SetupDraft>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function read(householdId: string): SetupDraft {
  const known = drafts.get(householdId);
  if (known) return known;
  let draft = EMPTY;
  try {
    draft = parseDraft(sessionStorage.getItem(storageKey(householdId)));
  } catch {
    // Storage blocked: the draft lives as long as the page.
  }
  drafts.set(householdId, draft);
  return draft;
}

/** Only this app writes the key, but an older build may have used another shape. */
function parseDraft(raw: string | null): SetupDraft {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as SetupDraft | null;
    if (typeof value !== "object" || value === null) return EMPTY;
    return {
      income: typeof value.income === "string" ? value.income : undefined,
      categories: Array.isArray(value.categories) ? value.categories : undefined,
    };
  } catch {
    return EMPTY;
  }
}

export function clearSetupDraft(householdId: string) {
  drafts.delete(householdId);
  try {
    sessionStorage.removeItem(storageKey(householdId));
  } catch {
    // Nothing was stored.
  }
}

/** The answers of the guided setup, kept while the person goes back, leaves or reloads. */
export function useSetupDraft(householdId: string) {
  const draft = useSyncExternalStore(
    subscribe,
    () => read(householdId),
    () => EMPTY,
  );
  const update = useCallback(
    (change: SetupDraft) => {
      const next = { ...read(householdId), ...change };
      drafts.set(householdId, next);
      try {
        sessionStorage.setItem(storageKey(householdId), JSON.stringify(next));
      } catch {
        // See read().
      }
      listeners.forEach((listener) => listener());
    },
    [householdId],
  );
  return [draft, update] as const;
}
