/**
 * Whether a dialog event belongs to this dialog and not to a sheet nested
 * inside it. React replays `close` and `cancel` on every ancestor in the
 * component tree although the DOM events don't bubble, so without this check
 * closing the top sheet (Fertig, Escape, Android back) closed its parent too.
 */
export function isOwnDialogEvent(e: { target: EventTarget | null; currentTarget: EventTarget | null }): boolean {
  return e.target === e.currentTarget;
}
