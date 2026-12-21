/**
 * The Monatsgrundlage button in the Monat tab shows its label until the
 * person opened the Monatsgrundlage once (P3, Edu 2026-12-21); after that it
 * shrinks to the icon. Remembered per device in localStorage, like the
 * background pattern: it is a hint, not a setting.
 *
 * The root layout runs MONTH_BASIS_INIT_SCRIPT before the first paint, so a
 * hard load of a returning person never shows the label at all. The button
 * itself sets the attribute after a client navigation, which is when the
 * label visibly collapses.
 */
export const MONTH_BASIS_SEEN_KEY = "monthBasisSeen";
export const MONTH_BASIS_SEEN_ATTR = "data-month-basis-seen";

export const MONTH_BASIS_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("${MONTH_BASIS_SEEN_KEY}")){document.documentElement.setAttribute("${MONTH_BASIS_SEEN_ATTR}","")}}catch(e){}})()`;
