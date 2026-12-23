// Category emojis. Client-safe.

/** Standard emoji of the Fixkosten category. */
export const FIXED_EMOJI = "🏠";

/** The choices offered in the emoji sheet, roughly by how often budgets need them. */
export const CATEGORY_EMOJIS = [
  "🔒", "🏠", "🛒", "🍕", "☕", "🚗", "⛽", "🚆", "📱", "💡",
  "🛍️", "👕", "💊", "🏋️", "🎮", "🎬", "🎵", "📚", "✈️", "🏖️",
  "🎁", "🐶", "👶", "💄", "🍷", "🍔", "🧾", "💳", "🐷", "✨",
  "💶", "💼", "💰", "🏦", "📈", "🪙",
] as const;

const segmenter = new Intl.Segmenter("de", { granularity: "grapheme" });

/** Exactly one emoji (one grapheme with a pictographic code point). */
export function isSingleEmoji(value: string): boolean {
  const graphemes = Array.from(segmenter.segment(value));
  return graphemes.length === 1 && /\p{Extended_Pictographic}/u.test(value);
}
