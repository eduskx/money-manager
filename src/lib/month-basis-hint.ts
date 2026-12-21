/**
 * The Monatsgrundlage button in the Monat tab shows its label until the
 * person opened the Monatsgrundlage once (P3, Edu 2026-12-21). Back on the
 * Monat tab the label then slides away in front of their eyes, so they see
 * it become the icon; from then on only the icon shows. Remembered per
 * device in localStorage, like the background pattern: it is a hint, not a
 * setting.
 *
 * Two steps are stored because the animation must not get lost: a tap on the
 * button stores OPENED, and only the played animation stores COLLAPSED. The
 * root layout's MONTH_BASIS_INIT_SCRIPT hides the label before the first
 * paint for COLLAPSED only, so an app restarted in between still plays it.
 */
export const MONTH_BASIS_SEEN_KEY = "monthBasisSeen";
export const MONTH_BASIS_SEEN_ATTR = "data-month-basis-seen";
export const MONTH_BASIS_OPENED = "1";
export const MONTH_BASIS_COLLAPSED = "2";

/** Pause before the label slides away, so the eye finds the button first. */
export const MONTH_BASIS_COLLAPSE_DELAY_MS = 600;

export const MONTH_BASIS_INIT_SCRIPT = `(function(){try{if(localStorage.getItem("${MONTH_BASIS_SEEN_KEY}")==="${MONTH_BASIS_COLLAPSED}"){document.documentElement.setAttribute("${MONTH_BASIS_SEEN_ATTR}","")}}catch(e){}})()`;
