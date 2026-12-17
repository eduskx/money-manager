import type { Palette } from "@prisma/client";

// Everything about the color worlds, client-safe on purpose (`import type`
// disappears at compile time), so the server layout and the PaletteToggle in
// the browser share the same logic.
//
// IMPORTANT: no colors here. They live only in globals.css. This file only
// says which worlds exist and in which order the menu lists them.

// The worlds offered in the menu, in menu order (picked by Edu, 2026-12-17).
//
// The DB enum still knows the retired worlds INDIGO, SALBEI, PFLAUME and SAND
// (expand/contract: a rollback to the old build must still read them). They
// are not offered any more, and `resolvePalette` maps them to the default.
// A later contract PR resets those rows to null and drops the enum values.
export const PALETTE_ORDER = [
  "MORGEN",
  "GRAPHIT",
  "MARINE",
  "ROSE",
  "LAVENDEL",
  "FJORD",
  "PFIRSICH",
] as const satisfies readonly Palette[];

/** A world the app still offers (the enum may hold retired ones). */
export type ActivePalette = (typeof PALETTE_ORDER)[number];

// Default for new users, guests and everyone who never picked one
// (User.palette is null). The login screen shows it too.
//
// The default lives ONLY here, not as a DB default: changing it here changes
// the start state for everyone who never chose, without a migration and
// without overwriting anyone's choice.
// Counterpart in globals.css: the :root block without data-palette.
export const DEFAULT_PALETTE: ActivePalette = "MORGEN";

export const PALETTE_LABELS: Record<ActivePalette, string> = {
  MORGEN: "Morgen",
  GRAPHIT: "Graphit",
  MARINE: "Marine",
  ROSE: "Rosé",
  LAVENDEL: "Lavendel",
  FJORD: "Fjord",
  PFIRSICH: "Pfirsich",
};

// The value that lands as data-palette on <html>: "FJORD" -> "fjord".
// globals.css hangs its selectors on [data-palette="fjord"].
export function paletteAttr(palette: ActivePalette): string {
  return palette.toLowerCase();
}

// Type guard: checks an unknown string from a form or the URL. Only offered
// worlds pass, so nobody can store a retired one again.
export function isPalette(value: unknown): value is ActivePalette {
  return (
    typeof value === "string" &&
    (PALETTE_ORDER as readonly string[]).includes(value)
  );
}

// The world to show for a stored value: never chosen (null) or a retired
// world falls back to the default.
export function resolvePalette(stored: Palette | null | undefined): ActivePalette {
  return isPalette(stored) ? stored : DEFAULT_PALETTE;
}
