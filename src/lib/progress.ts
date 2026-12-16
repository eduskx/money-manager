// Pure math behind the progress ring and the progress bar.
// Client-safe: no Prisma, no React. Kept separate so it is unit-testable.

export type Progress = {
  /** value / max, clamped to 0..1 – what the bar or ring draws. */
  fraction: number;
  /** True when value exceeds max (overspent). Drawn in the warning color. */
  over: boolean;
  /** Whole percent of value / max, NOT clamped (e.g. 107 when overspent). */
  percent: number;
};

/**
 * Turns a value and its maximum into what a progress indicator needs.
 * A max of 0 (or less) counts as "nothing planned": empty, never over,
 * unless something was spent anyway.
 */
export function progress(value: number, max: number): Progress {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    const spent = Number.isFinite(value) && value > 0;
    return { fraction: spent ? 1 : 0, over: spent, percent: 0 };
  }
  const raw = value / max;
  return {
    fraction: Math.min(1, Math.max(0, raw)),
    over: raw > 1,
    percent: Math.round(raw * 100),
  };
}

/** Circumference of a circle with radius r. */
export function circumference(r: number): number {
  return 2 * Math.PI * r;
}

/**
 * stroke-dasharray for an SVG ring arc covering `fraction` of the circle.
 * The second value is the full circumference, so the gap never repeats.
 */
export function ringDash(fraction: number, r: number): string {
  const c = circumference(r);
  const f = Math.min(1, Math.max(0, fraction));
  return `${(f * c).toFixed(2)} ${c.toFixed(2)}`;
}
