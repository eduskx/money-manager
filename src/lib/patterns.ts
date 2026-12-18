// Background patterns for the page canvas (Profil > Hintergrund).
//
// A device setting like light/dark: it lives in localStorage, not on the
// account. The pattern shapes live only in globals.css ([data-pattern="…"]),
// colored through the --line role, so this file holds no colors or SVG.

export const PATTERNS = [
  "ohne",
  "punkte",
  "karo",
  "wellen",
  "diagonal",
  "plus",
  "rauten",
  "kreise",
  "terrazzo",
  "sterne",
  "haeschen",
] as const;

export type Pattern = (typeof PATTERNS)[number];

/** No pattern: no data-pattern attribute on <html>. */
export const DEFAULT_PATTERN: Pattern = "ohne";

export const PATTERN_STORAGE_KEY = "pattern";

/** Where a pattern goes: the page canvas or the hero card on Start. */
export type PatternTarget = "canvas" | "card";

export const PATTERN_TARGETS: Record<PatternTarget, { attribute: string; storageKey: string }> = {
  canvas: { attribute: "data-pattern", storageKey: PATTERN_STORAGE_KEY },
  card: { attribute: "data-card-pattern", storageKey: "cardPattern" },
};

export const PATTERN_LABELS: Record<Pattern, string> = {
  ohne: "Ohne",
  punkte: "Punkte",
  karo: "Karo",
  wellen: "Wellen",
  diagonal: "Diagonal",
  plus: "Plus",
  rauten: "Rauten",
  kreise: "Kreise",
  terrazzo: "Terrazzo",
  sterne: "Sterne",
  haeschen: "Häschen",
};

export function isPattern(value: unknown): value is Pattern {
  return typeof value === "string" && (PATTERNS as readonly string[]).includes(value);
}

// Runs inline before the first paint (root layout), like the theme script.
// Only known values become the attribute: an unknown one would match
// html[data-pattern] without a mask and paint the whole canvas in --line.
export const patternInitScript = `(function(){try{var t=${JSON.stringify(
  Object.values(PATTERN_TARGETS),
)},v=${JSON.stringify(PATTERNS)};t.forEach(function(x){var p=localStorage.getItem(x.storageKey);if(p&&p!==${JSON.stringify(
  DEFAULT_PATTERN,
)}&&v.indexOf(p)>-1)document.documentElement.setAttribute(x.attribute,p);});}catch(e){}})()`;
