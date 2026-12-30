import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PALETTE_ORDER } from "@/lib/palette";

// WCAG 2.2 AA (1.4.3): text needs 4.5:1. Checked on the role values in
// globals.css, so a new color world can't bring pale text back.

type Rgb = [number, number, number];

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function roles(palette: string, dark: boolean): Record<string, Rgb> {
  const found: Record<string, Rgb> = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const applies = selectors.split(",").some((s) => {
      const selector = s.trim();
      const world = /data-palette="([^"]+)"\]/.exec(selector)?.[1];
      if (!/^(:root|\.dark |\[data-palette)/.test(selector) || (world && world !== palette)) return false;
      if (!/^[^ ]*$|^\.dark \[data-palette="[^"]+"\]$/.test(selector)) return false;
      return !selector.includes(".dark") || dark;
    });
    if (!applies) continue;
    for (const [, name, hex] of body.matchAll(/--([\w-]+):\s*#([0-9a-f]{6})/g)) {
      found[name] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
    }
  }
  return found;
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** `top` with this opacity over `below`. */
const over = (top: Rgb, below: Rgb, alpha: number) => top.map((v, i) => v * alpha + below[i] * (1 - alpha)) as Rgb;

describe.each(PALETTE_ORDER.flatMap((p) => [[p, "light"] as const, [p, "dark"] as const]))("%s, %s", (palette, mode) => {
  const c = roles(palette.toLowerCase(), mode === "dark");

  it.each([
    ["ink on canvas", c.ink, c.canvas],
    ["muted on canvas", c.muted, c.canvas],
    ["muted on sunken", c.muted, c.sunken],
    ["accent on canvas", c.accent, c.canvas],
    ["accent on sunken", c.accent, c.sunken],
    ["accent on its own tint", c.accent, over(c.accent, c.surface, 0.12)],
    ["accent on its own tint on the canvas", c.accent, over(c.accent, c.canvas, 0.12)],
    ["button text", c["on-accent"], c.accent],
    ["small text on the hero card", over(c["on-accent"], c.accent, 0.9), c.accent],
    ["positive on canvas", c.positive, c.canvas],
    ["warning on canvas", c.warning, c.canvas],
  ])("%s", (_, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });
});
