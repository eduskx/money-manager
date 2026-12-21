// Browser bar colors (meta theme-color) = canvas of Morgen (light) and Abend
// (dark), so the bar blends into the page. Shared by the root layout's init
// script and ThemeToggle; the manifest uses the light one.
export const THEME_COLOR_LIGHT = "#f7f4ee";
export const THEME_COLOR_DARK = "#1c2128";

// Every color world has its own canvas, so the bar follows the world, not
// just light/dark (review 2026-12-21: on Android the status bar stood out
// in every world but Morgen/Abend). The bar takes the computed --canvas of
// <html>; call this after data-palette or the dark class changed. The same
// code runs as an inline script on a full page load.
const SYNC_BODY =
  'var c=getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();' +
  'if(c)document.querySelectorAll(\'meta[name="theme-color"]\').forEach(function(m){m.content=c})';

/** Inline-script form of `syncThemeColor`, for the first paint. */
export const SYNC_THEME_COLOR_JS = `(function(){try{${SYNC_BODY}}catch(e){}})()`;

export function syncThemeColor(): void {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
  if (!color) return;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = color;
  });
}
