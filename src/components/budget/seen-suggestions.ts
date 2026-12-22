"use client";

import { useSyncExternalStore } from "react";

import type { ColumnSuggestion } from "@/lib/column-suggestions";

/**
 * Which suggested charges were already looked at on this device, by merchant
 * and amount. Only the "3 gefunden" pill on the tile depends on it, so it
 * lives in localStorage like the other hints, not in the database.
 */
const KEY = "seenSuggestions";
const EVENT = "seen-suggestions";
/** Oldest ones drop out, so the value never grows without end. */
const MAX_SEEN = 200;

const idOf = (s: ColumnSuggestion) => `${s.key}|${s.cents}`;

// Storage can be blocked (private mode): then nothing counts as seen.
function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useUnseenSuggestions(suggestions: readonly ColumnSuggestion[]) {
  // On the server nothing is known: no pill until the device answers.
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const seen = raw === null ? null : new Set(parse(raw));
  const unseen = seen ? suggestions.filter((s) => !seen.has(idOf(s))) : [];

  function markSeen() {
    if (unseen.length === 0) return;
    try {
      localStorage.setItem(KEY, JSON.stringify([...parse(read()), ...unseen.map(idOf)].slice(-MAX_SEEN)));
      window.dispatchEvent(new Event(EVENT));
    } catch {
      // Nothing to remember.
    }
  }

  return { unseen: unseen.length, markSeen };
}
