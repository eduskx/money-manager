// Own name and emoji of the two fixed sections, Einnahmen and Rücklagen.
// They belong to the household, so every month and every member sees the same.
// Pure and client-safe.

import { isSingleEmoji } from "@/lib/emoji";

export type LabeledSection = "INCOME" | "RUECKLAGE";

/** The columns on `Household`; null = the standard name or emoji. */
export type SectionLabelFields = {
  incomeName: string | null;
  incomeEmoji: string | null;
  reserveName: string | null;
  reserveEmoji: string | null;
};

export type SectionLabel = {
  /** The section as a whole: "Einnahmen". */
  name: string;
  /** What one booking in it is: "Einnahme". An own name serves for both. */
  one: string;
  emoji: string;
  /** False while the standard emoji shows. */
  ownEmoji: boolean;
};

export type SectionLabels = Record<LabeledSection, SectionLabel>;

export const STANDARD_SECTIONS = {
  INCOME: { name: "Einnahmen", one: "Einnahme", emoji: "💶" },
  RUECKLAGE: { name: "Rücklagen", one: "Rücklage", emoji: "🐷" },
} as const;

/** The Raten row keeps its name; only the emoji can be an own one. */
export const STANDARD_INSTALLMENT_EMOJI = "🧾";

export const MAX_SECTION_NAME = 40;

export function sectionLabels(fields: SectionLabelFields): SectionLabels {
  const label = (section: LabeledSection, name: string | null, emoji: string | null): SectionLabel => ({
    name: name ?? STANDARD_SECTIONS[section].name,
    one: name ?? STANDARD_SECTIONS[section].one,
    emoji: emoji ?? STANDARD_SECTIONS[section].emoji,
    ownEmoji: emoji !== null,
  });
  return {
    INCOME: label("INCOME", fields.incomeName, fields.incomeEmoji),
    RUECKLAGE: label("RUECKLAGE", fields.reserveName, fields.reserveEmoji),
  };
}

export const STANDARD_SECTION_LABELS = sectionLabels({
  incomeName: null,
  incomeEmoji: null,
  reserveName: null,
  reserveEmoji: null,
});

/** What a typed name is stored as: the standard name (or nothing) resets it. */
export function sectionNameToStore(section: LabeledSection, raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ").slice(0, MAX_SECTION_NAME).trim();
  return name === "" || name === STANDARD_SECTIONS[section].name ? null : name;
}

/** The emoji to store, null for the standard one, undefined if it is invalid. */
export function sectionEmojiToStore(raw: string): string | null | undefined {
  const emoji = raw.trim();
  if (emoji === "") return null;
  return isSingleEmoji(emoji) ? emoji : undefined;
}
