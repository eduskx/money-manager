"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";

import { Button } from "./Button";
import { confirmStore } from "./confirm";
import { cx } from "./cx";

/**
 * The one dialog behind `askConfirm`, mounted once per layout. A native modal
 * <dialog>: it opens above any open sheet, traps the focus and gives it back
 * to the button that asked. The focus starts on "Abbrechen", so a stray Enter
 * deletes nothing; Escape, Android back and a tap beside it mean no.
 */
export function ConfirmDialog() {
  const request = useSyncExternalStore(confirmStore.subscribe, confirmStore.read, () => null);
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (request && !dialog.open) {
      dialog.showModal();
      cancel.current?.focus();
    }
    if (!request && dialog.open) dialog.close();
  }, [request]);

  // Leaving the page while it asks counts as no.
  useEffect(() => () => confirmStore.read()?.answer(false), []);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={request?.text ? textId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        request?.answer(false);
      }}
      onClose={() => request?.answer(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) request?.answer(false);
      }}
      className={cx(
        "fixed inset-x-4 top-auto bottom-[max(1rem,env(safe-area-inset-bottom))] m-0 mx-auto w-auto max-w-sm sm:inset-0 sm:m-auto sm:h-fit",
        "rounded-sheet bg-surface p-0 font-ui text-ink outline-none",
        "backdrop:bg-black/50 open:animate-fade-in backdrop:animate-fade-in",
      )}
    >
      {request && (
        <div className="px-5 pt-6 pb-4 text-center">
          <h2 id={titleId} className="text-headline break-words">
            {request.title}
          </h2>
          {request.text && (
            <p id={textId} className="mt-2 text-body text-muted">
              {request.text}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-1.5">
            <Button
              size="lg"
              block
              className={request.tone === "normal" ? undefined : "bg-red-700! text-white! hover:bg-red-800!"}
              onClick={() => request.answer(true)}
            >
              {request.action}
            </Button>
            <Button ref={cancel} variant="ghost" size="lg" block onClick={() => request.answer(false)}>
              Abbrechen
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
