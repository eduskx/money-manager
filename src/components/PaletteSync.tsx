"use client";

import { useLayoutEffect } from "react";

import { DEFAULT_PALETTE, paletteAttr } from "@/lib/palette";
import type { Palette } from "@prisma/client";
import { InlineScript } from "@/components/InlineScript";

// Puts the signed-in user's color world on <html>.
//
// Why not in the root layout: reading the session there made EVERY page
// dynamic, /login and /register included. Those pages are the first thing a
// visitor sees, and as dynamic pages each first visit after idle had to boot
// a whole serverless function (~2 s). Without the session read they are
// static and come straight from the CDN. The root layout now always renders
// the default world; only the dashboard (which needs the user anyway) swaps
// in the user's choice.
//
// Two paths, because there are two ways to arrive here:
// 1. Full page load: the inline script runs while the HTML is parsed, before
//    the dashboard content below it is painted, so nothing flashes.
// 2. Client-side navigation (e.g. right after login): React never runs
//    inline scripts it renders, so the layout effect sets the attribute
//    before the browser paints the new screen.
//
// Leaving the dashboard (sign out) restores the default, so /login looks
// the same for everyone.
export function PaletteSync({ palette }: { palette: Palette }) {
  const value = paletteAttr(palette);

  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-palette", value);
    return () => {
      document.documentElement.setAttribute(
        "data-palette",
        paletteAttr(DEFAULT_PALETTE),
      );
    };
  }, [value]);

  return (
    <InlineScript
      html={`document.documentElement.setAttribute("data-palette",${JSON.stringify(value)})`}
    />
  );
}
